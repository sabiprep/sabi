import { timingSafeEqual } from 'node:crypto';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { executeEngineRequest } from './engineExecution';

export type AnswerSample = {
  is_correct: boolean | null;
  elapsed_ms: number | null;
};

export type LearningSignalObservation = {
  user_id: string;
  signal_key: 'learning.answer_accuracy' | 'learning.answer_time_ms' | 'learning.mastery_score';
  schema_version: 1;
  source_key: 'learning-event-stream';
  source_event_id: string;
  value: number;
  confidence: number;
  purpose_key: 'personalized_learning';
  provenance: {
    method: 'rolling_answer_window' | 'phase2_mastery_state';
    sample_size: number;
    subject?: string;
    topic?: string;
  };
  observed_at: string;
  idempotency_key: string;
};

export type SignalOutboxItem = {
  id: string;
  event_kind: 'learning_event_received' | 'signal_observed' | 'signal_recomputed' | 'engine_requested';
  user_id: string | null;
  signal_key?: string | null;
  observation_id?: string | null;
  engine_key?: string | null;
  payload?: Record<string, any> | null;
  idempotency_key: string;
  processing_status?: string;
  attempt_count?: number;
};

function timingSafeTokenMatch(received: string | undefined, expected: string | undefined): boolean {
  if (!received || !expected) return false;
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Verifies internal signal worker requests using timing-safe comparison against
 * `SIGNAL_WORKER_SECRET` (used by `.github/workflows/signal-worker.yml`) or
 * `SABI_INTERNAL_JOB_TOKEN` (Manager Spec WP-03).
 * Accepts either `Authorization: Bearer <token>` or `X-Sabi-Signal-Secret: <token>`.
 */
export function verifySignalWorkerCredentials(headers: {
  authorization?: string;
  signalSecretHeader?: string;
}): boolean {
  const configuredSecrets = [
    process.env.SIGNAL_WORKER_SECRET?.trim(),
    process.env.SABI_INTERNAL_JOB_TOKEN?.trim(),
  ].filter((secret): secret is string => Boolean(secret && secret.length > 0));

  if (configuredSecrets.length === 0) {
    return false;
  }

  let bearerToken: string | undefined;
  const authHeader = headers.authorization?.trim();
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  }

  const candidateTokens = [bearerToken, headers.signalSecretHeader?.trim()].filter(
    (token): token is string => Boolean(token && token.length > 0)
  );

  for (const candidate of candidateTokens) {
    for (const secret of configuredSecrets) {
      if (timingSafeTokenMatch(candidate, secret)) {
        return true;
      }
    }
  }
  return false;
}

export function buildAnswerSignalObservations(input: {
  userId: string;
  eventId: string;
  observedAt: string;
  samples: AnswerSample[];
}): LearningSignalObservation[] {
  const answers = input.samples.filter(
    (sample): sample is { is_correct: boolean; elapsed_ms: number | null } =>
      typeof sample.is_correct === 'boolean'
  );
  if (!answers.length) return [];

  const accuracy = answers.filter((sample) => sample.is_correct).length / answers.length;
  const confidence = Math.min(1, answers.length / 20);
  const base = {
    user_id: input.userId,
    schema_version: 1 as const,
    source_key: 'learning-event-stream' as const,
    source_event_id: input.eventId,
    confidence,
    purpose_key: 'personalized_learning' as const,
    provenance: { method: 'rolling_answer_window' as const, sample_size: answers.length },
    observed_at: input.observedAt,
  };

  const observations: LearningSignalObservation[] = [{
    ...base,
    signal_key: 'learning.answer_accuracy',
    value: Number(accuracy.toFixed(4)),
    idempotency_key: `learning-event:${input.eventId}:answer-accuracy`,
  }];

  const timedAnswers = answers.filter(
    (sample): sample is { is_correct: boolean; elapsed_ms: number } =>
      typeof sample.elapsed_ms === 'number' && Number.isFinite(sample.elapsed_ms) && sample.elapsed_ms >= 0
  );
  if (timedAnswers.length) {
    const averageMs = timedAnswers.reduce((sum, sample) => sum + sample.elapsed_ms, 0) / timedAnswers.length;
    observations.push({
      ...base,
      signal_key: 'learning.answer_time_ms',
      value: Math.round(averageMs),
      confidence: Math.min(1, timedAnswers.length / 20),
      provenance: { method: 'rolling_answer_window', sample_size: timedAnswers.length },
      idempotency_key: `learning-event:${input.eventId}:answer-time`,
    });
  }

  return observations;
}

export function buildMasterySignalObservation(input: {
  userId: string;
  eventId: string;
  observedAt: string;
  subject: string;
  topic: string;
  masteryScore: number;
  attemptedCount: number;
}): LearningSignalObservation {
  const attempts = Math.max(0, Math.trunc(input.attemptedCount));
  return {
    user_id: input.userId,
    signal_key: 'learning.mastery_score',
    schema_version: 1,
    source_key: 'learning-event-stream',
    source_event_id: input.eventId,
    value: Number(Math.max(0, Math.min(100, input.masteryScore)).toFixed(2)),
    confidence: Math.min(1, attempts / 10),
    purpose_key: 'personalized_learning',
    provenance: {
      method: 'phase2_mastery_state',
      sample_size: attempts,
      subject: input.subject,
      topic: input.topic,
    },
    observed_at: input.observedAt,
    idempotency_key: `learning-event:${input.eventId}:mastery:${input.subject.toLowerCase()}:${input.topic.toLowerCase()}`,
  };
}

/**
 * Claims and processes a batch of `signal_processing_outbox` records across
 * all three pipeline stages:
 *   1. `learning_event_received` -> derives rolling accuracy/time & mastery signals
 *   2. `signal_observed` -> dispatches observations to subscribed active engines
 *   3. `engine_requested` -> executes engine adapters (`executeEngineRequest`)
 */
export async function dispatchSignalOutboxBatch(
  db: any = supabaseAdmin,
  limit = 50
): Promise<{
  claimed: number;
  completed: number;
  failed: number;
  deadLettered: number;
  signalsGenerated: number;
  enginesDispatched: number;
  enginesExecuted: number;
}> {
  const boundedLimit = Math.max(1, Math.min(100, Math.trunc(Number(limit) || 50)));
  const claimedById = new Map<string, SignalOutboxItem>();

  // 1. Claim `signal_observed` items via atomic Postgres RPC (`FOR UPDATE SKIP LOCKED`) if available
  if (typeof db.rpc === 'function') {
    try {
      const { data: rpcClaimed, error: rpcErr } = await db.rpc('claim_signal_outbox', {
        p_limit: boundedLimit,
      });
      if (!rpcErr && Array.isArray(rpcClaimed)) {
        for (const item of rpcClaimed as SignalOutboxItem[]) {
          if (item && typeof item.id === 'string') {
            claimedById.set(item.id, item);
          }
        }
      }
    } catch {
      // Fall through to general outbox query
    }
  }

  // 2. Also claim pending/failed `learning_event_received`, `signal_observed`, and `engine_requested` items
  const remainingSlots = Math.max(0, boundedLimit - claimedById.size);
  if (remainingSlots > 0 && typeof db.from === 'function') {
    try {
      const { data: readyRows, error: queryErr } = await db
        .from('signal_processing_outbox')
        .select(
          'id, event_kind, user_id, signal_key, observation_id, engine_key, payload, idempotency_key, processing_status, attempt_count'
        )
        .in('processing_status', ['pending', 'failed'])
        .lte('available_at', new Date().toISOString())
        .order('created_at', { ascending: true })
        .limit(remainingSlots);

      if (!queryErr && Array.isArray(readyRows)) {
        for (const row of readyRows as SignalOutboxItem[]) {
          if (row && typeof row.id === 'string' && !claimedById.has(row.id)) {
            const nextAttempts = Number(row.attempt_count || 0) + 1;
            await db
              .from('signal_processing_outbox')
              .update({
                processing_status: 'processing',
                attempt_count: nextAttempts,
                locked_at: new Date().toISOString(),
              })
              .eq('id', row.id);
            claimedById.set(row.id, { ...row, attempt_count: nextAttempts });
          }
        }
      }
    } catch {
      // Outbox table may not exist in minimal unit-test mocks
    }
  }

  let completed = 0;
  let failed = 0;
  let deadLettered = 0;
  let signalsGenerated = 0;
  let enginesDispatched = 0;
  let enginesExecuted = 0;

  for (const item of claimedById.values()) {
    try {
      if (item.event_kind === 'learning_event_received') {
        if (item.user_id) {
          const eventId = String(item.payload?.learning_event_id || item.id);
          const observedAt = new Date().toISOString();

          const [sessionAnswersRes, activityAnswersRes] = await Promise.all([
            Promise.resolve(
              db
                .from('learning_session_items')
                .select('is_correct, elapsed_ms, answered_at')
                .eq('user_id', item.user_id)
                .not('answered_at', 'is', null)
                .order('answered_at', { ascending: false })
                .limit(20)
            ).catch(() => ({ data: [], error: null })),
            Promise.resolve(
              db
                .from('student_activity_events')
                .select('is_correct, elapsed_seconds, occurred_at')
                .eq('user_id', item.user_id)
                .eq('event_type', 'question_attempt')
                .order('occurred_at', { ascending: false })
                .limit(20)
            ).catch(() => ({ data: [], error: null })),
          ]);

          const combinedSamples: Array<AnswerSample & { ts: string }> = [
            ...((sessionAnswersRes?.data || []) as Array<any>).map((row) => ({
              is_correct: typeof row?.is_correct === 'boolean' ? row.is_correct : null,
              elapsed_ms: typeof row?.elapsed_ms === 'number' ? row.elapsed_ms : null,
              ts: String(row?.answered_at || ''),
            })),
            ...((activityAnswersRes?.data || []) as Array<any>).map((row) => ({
              is_correct: typeof row?.is_correct === 'boolean' ? row.is_correct : null,
              elapsed_ms:
                typeof row?.elapsed_seconds === 'number' && Number.isFinite(row.elapsed_seconds)
                  ? Math.round(row.elapsed_seconds * 1000)
                  : null,
              ts: String(row?.occurred_at || ''),
            })),
          ]
            .sort((a, b) => b.ts.localeCompare(a.ts))
            .slice(0, 20);

          const answerSignals = buildAnswerSignalObservations({
            userId: item.user_id,
            eventId,
            observedAt,
            samples: combinedSamples,
          });

          const { data: masteryRows } = await db
            .from('student_topic_mastery')
            .select('subject, topic, mastery_score, attempted_count')
            .eq('user_id', item.user_id)
            .order('updated_at', { ascending: false })
            .limit(5);

          const masterySignals = ((masteryRows || []) as Array<Record<string, any>>)
            .filter((row) => typeof row.subject === 'string' && typeof row.topic === 'string')
            .map((row) =>
              buildMasterySignalObservation({
                userId: item.user_id!,
                eventId,
                observedAt,
                subject: String(row.subject),
                topic: String(row.topic),
                masteryScore: Number(row.mastery_score ?? 50),
                attemptedCount: Number(row.attempted_count ?? 1),
              })
            );

          const allSignals = [...answerSignals, ...masterySignals];
          if (allSignals.length > 0) {
            const { error: obsErr } = await db
              .from('student_signal_observations')
              .upsert(allSignals, {
                onConflict: 'user_id,idempotency_key',
                ignoreDuplicates: true,
              });
            if (obsErr) throw obsErr;
            signalsGenerated += allSignals.length;
          }
        }
      } else if (item.event_kind === 'signal_observed') {
        if (item.observation_id && typeof db.rpc === 'function') {
          const { data: dispatchedCount, error: dispatchErr } = await db.rpc(
            'dispatch_signal_observation_to_engines',
            { p_observation_id: item.observation_id }
          );
          if (dispatchErr) throw dispatchErr;
          enginesDispatched += Number(dispatchedCount || 0);
        }
      } else if (item.event_kind === 'engine_requested') {
        if (!item.user_id || !item.engine_key) {
          throw new Error('engine_request_missing_user_or_engine_key');
        }
        await executeEngineRequest(db, {
          id: item.id,
          user_id: item.user_id,
          engine_key: item.engine_key,
          payload: (item.payload as Record<string, any>) || {},
          idempotency_key: item.idempotency_key,
          attempt_count: Number(item.attempt_count || 1),
        });
        enginesExecuted += 1;
      }

      await db
        .from('signal_processing_outbox')
        .update({
          processing_status: 'completed',
          completed_at: new Date().toISOString(),
          locked_at: null,
          last_error_code: null,
        })
        .eq('id', item.id);
      completed += 1;
    } catch (err: any) {
      const attempts = Number(item.attempt_count || 1);
      const isDeadLetter = attempts >= 5;
      const errorCode = String(err?.code || err?.message || 'signal_worker_error').slice(0, 120);
      await db
        .from('signal_processing_outbox')
        .update({
          processing_status: isDeadLetter ? 'dead_letter' : 'failed',
          locked_at: null,
          last_error_code: errorCode,
        })
        .eq('id', item.id);
      if (isDeadLetter) {
        deadLettered += 1;
      } else {
        failed += 1;
      }
    }
  }

  return {
    claimed: claimedById.size,
    completed,
    failed,
    deadLettered,
    signalsGenerated,
    enginesDispatched,
    enginesExecuted,
  };
}

