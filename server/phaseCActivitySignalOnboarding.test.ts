import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFrom = vi.fn();
const mockRpc = vi.fn();
const mockGetUser = vi.fn();

vi.mock('./lib/supabaseAdmin', () => ({
  hasServiceRoleKey: true,
  SUPABASE_ADMIN_ERROR: null,
  MISSING_CONFIG_VARIABLES: [],
  supabaseAdmin: {
    from: (...args: any[]) => mockFrom(...args),
    rpc: (...args: any[]) => mockRpc(...args),
    auth: {
      getUser: (...args: any[]) => mockGetUser(...args),
    },
  },
}));

vi.mock('./middleware/requireAuth', () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = {
      id: '11111111-2222-4333-8444-555555555555',
      email: 'phasec@sabi.ng',
    };
    next();
  },
}));

import { registerStage3LearningRoutes, getLagosIsoDate } from './learning/activitySync';
import {
  dispatchSignalOutboxBatch,
  verifySignalWorkerCredentials,
} from './learning/signalWorker';
import { app as mainServerApp } from '../server';

function createChain(result: any = { data: [], error: null }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    gte: vi.fn(() => chain),
    lte: vi.fn(() => chain),
    not: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    single: vi.fn(() => Promise.resolve(result)),
    insert: vi.fn(() => Promise.resolve({ data: null, error: null })),
    upsert: vi.fn(() => Promise.resolve({ data: null, error: null })),
    update: vi.fn(() => chain),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

describe('Phase C — Atomic Activity Sync, Signal Worker Route & Onboarding Projections', () => {
  beforeEach(() => {
    mockFrom.mockReset();
    mockRpc.mockReset();
    mockGetUser.mockReset();
  });

  it('defines the atomic sync_student_activity_batch RPC migration with service_role ACL hardening', () => {
    const migrationPath = path.join(
      process.cwd(),
      'supabase/migrations/20261205160000_phase_c_atomic_activity_sync_rpc.sql'
    );
    expect(fs.existsSync(migrationPath)).toBe(true);
    const sql = fs.readFileSync(migrationPath, 'utf8');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.sync_student_activity_batch');
    expect(sql).toContain('SECURITY DEFINER');
    expect(sql).toContain('SET search_path = public, pg_temp');
    expect(sql).toContain(
      'REVOKE ALL ON FUNCTION public.sync_student_activity_batch(uuid, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;'
    );
    expect(sql).toContain(
      'GRANT EXECUTE ON FUNCTION public.sync_student_activity_batch(uuid, jsonb, jsonb, jsonb) TO service_role;'
    );
  });

  it('never marks student_activity_events as stored if student_daily_usage or student_topic_mastery fails, allowing a clean retry', async () => {
    const syncApp = express();
    syncApp.use(express.json());
    const learningSubRouter = express.Router();
    registerStage3LearningRoutes(learningSubRouter);
    syncApp.use('/api/learning', learningSubRouter);

    const storedEventIds = new Set<string>();
    const dailyRows: any[] = [];
    const masteryRows: any[] = [];
    let shouldFailMasteryOnce = true;

    mockRpc.mockResolvedValue({ data: null, error: { message: 'function does not exist' } });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'student_activity_events') {
        const chain = createChain({
          data: Array.from(storedEventIds).map((id) => ({ client_event_id: id })),
          error: null,
        });
        chain.upsert = vi.fn((rows: any[]) => {
          for (const r of rows) {
            storedEventIds.add(r.client_event_id);
          }
          return Promise.resolve({ data: rows, error: null });
        });
        return chain;
      }

      if (table === 'student_daily_usage') {
        const chain = createChain({ data: [], error: null });
        chain.upsert = vi.fn((rows: any[]) => {
          dailyRows.push(...rows);
          return Promise.resolve({ data: rows, error: null });
        });
        return chain;
      }

      if (table === 'student_topic_mastery') {
        const chain = createChain({ data: [], error: null });
        chain.upsert = vi.fn((rows: any[]) => {
          if (shouldFailMasteryOnce) {
            shouldFailMasteryOnce = false;
            return Promise.resolve({
              data: null,
              error: { message: 'transient connection reset on student_topic_mastery' },
            });
          }
          masteryRows.push(...rows);
          return Promise.resolve({ data: rows, error: null });
        });
        return chain;
      }

      return createChain({ data: [], error: null });
    });

    const payload = {
      events: [
        {
          clientEventId: 'phasec-retry-evt-1',
          eventType: 'question_attempt',
          mode: 'smart',
          questionId: 'SABI-PHY-101',
          subject: 'Physics',
          topic: 'Waves',
          selectedOption: 'B',
          isCorrect: true,
          elapsedSeconds: 22,
          occurredAt: new Date().toISOString(),
        },
      ],
    };

    // 1st attempt: mastery upsert fails transiently -> must return 503 and NOT record client_event_id
    const firstAttempt = await request(syncApp)
      .post('/api/learning/activity/sync')
      .send(payload);
    expect(firstAttempt.status).toBe(503);
    expect(firstAttempt.body.code).toBe('ACTIVITY_SYNC_RETRY');
    expect(storedEventIds.has('phasec-retry-evt-1')).toBe(false);
    expect(masteryRows).toHaveLength(0);

    // 2nd attempt (client retry): because client_event_id was not stranded in student_activity_events,
    // the retry runs all projections and updates student_topic_mastery + student_activity_events!
    const secondAttempt = await request(syncApp)
      .post('/api/learning/activity/sync')
      .send(payload);
    expect(secondAttempt.status).toBe(200);
    expect(secondAttempt.body.status).toBe('synced');
    expect(secondAttempt.body.freshCount).toBe(1);
    expect(storedEventIds.has('phasec-retry-evt-1')).toBe(true);
    expect(masteryRows).toHaveLength(1);
    expect(masteryRows[0].subject).toBe('Physics');
    expect(masteryRows[0].topic).toBe('Waves');
    expect(dailyRows.length).toBeGreaterThanOrEqual(1);
    expect(dailyRows[dailyRows.length - 1].activity_date).toBe(getLagosIsoDate());
  });

  it('authenticates POST /api/internal/dispatch-signals with SIGNAL_WORKER_SECRET / SABI_INTERNAL_JOB_TOKEN and processes outbox items', async () => {
    const prevSignalSecret = process.env.SIGNAL_WORKER_SECRET;
    const prevJobToken = process.env.SABI_INTERNAL_JOB_TOKEN;
    process.env.SIGNAL_WORKER_SECRET = 'phasec-worker-secret-999';
    process.env.SABI_INTERNAL_JOB_TOKEN = 'phasec-job-token-888';

    try {
      expect(
        verifySignalWorkerCredentials({
          authorization: 'Bearer wrong-secret',
        })
      ).toBe(false);
      expect(
        verifySignalWorkerCredentials({
          authorization: 'Bearer phasec-worker-secret-999',
        })
      ).toBe(true);
      expect(
        verifySignalWorkerCredentials({
          signalSecretHeader: 'phasec-job-token-888',
        })
      ).toBe(true);

      // Unauthenticated request to /api/internal/dispatch-signals must return 401
      const unauthRes = await request(mainServerApp)
        .post('/api/internal/dispatch-signals')
        .send({ limit: 10 });
      expect(unauthRes.status).toBe(401);

      // Mock outbox items for learning_event_received and signal_observed
      const upsertedSignals: any[] = [];
      const outboxUpdates: any[] = [];

      mockRpc.mockImplementation((fnName: string, args: any) => {
        if (fnName === 'claim_signal_outbox') {
          return Promise.resolve({
            data: [
              {
                id: 'outbox-sig-1',
                event_kind: 'signal_observed',
                user_id: '11111111-2222-4333-8444-555555555555',
                observation_id: 'obs-uuid-1',
                idempotency_key: 'signal-observed:obs-uuid-1',
                attempt_count: 1,
              },
            ],
            error: null,
          });
        }
        if (fnName === 'dispatch_signal_observation_to_engines') {
          expect(args.p_observation_id).toBe('obs-uuid-1');
          return Promise.resolve({ data: 2, error: null });
        }
        return Promise.resolve({ data: null, error: null });
      });

      mockFrom.mockImplementation((table: string) => {
        if (table === 'signal_processing_outbox') {
          const chain = createChain({
            data: [
              {
                id: 'outbox-evt-1',
                event_kind: 'learning_event_received',
                user_id: '11111111-2222-4333-8444-555555555555',
                payload: { learning_event_id: 'le-1' },
                idempotency_key: 'learning-event:le-1',
                processing_status: 'pending',
                attempt_count: 0,
              },
            ],
            error: null,
          });
          chain.update = vi.fn((patch: any) => {
            outboxUpdates.push(patch);
            return chain;
          });
          return chain;
        }
        if (table === 'learning_session_items') {
          return createChain({
            data: [
              { is_correct: true, elapsed_ms: 12000 },
              { is_correct: true, elapsed_ms: 15000 },
            ],
            error: null,
          });
        }
        if (table === 'student_topic_mastery') {
          return createChain({
            data: [
              {
                subject: 'Chemistry',
                topic: 'Atomic Structure',
                mastery_score: 78.5,
                attempted_count: 6,
              },
            ],
            error: null,
          });
        }
        if (table === 'student_signal_observations') {
          const chain = createChain({ data: [], error: null });
          chain.upsert = vi.fn((rows: any[]) => {
            upsertedSignals.push(...rows);
            return Promise.resolve({ data: rows, error: null });
          });
          return chain;
        }
        return createChain({ data: [], error: null });
      });

      const workerRes = await request(mainServerApp)
        .post('/api/internal/dispatch-signals')
        .set('Authorization', 'Bearer phasec-worker-secret-999')
        .send({ limit: 10 });

      expect(workerRes.status).toBe(200);
      expect(workerRes.body.ok).toBe(true);
      expect(workerRes.body.claimed).toBe(2);
      expect(workerRes.body.completed).toBe(2);
      expect(workerRes.body.signalsGenerated).toBe(3); // accuracy + time + mastery
      expect(workerRes.body.enginesDispatched).toBe(2);
      expect(upsertedSignals).toHaveLength(3);
    } finally {
      if (prevSignalSecret === undefined) delete process.env.SIGNAL_WORKER_SECRET;
      else process.env.SIGNAL_WORKER_SECRET = prevSignalSecret;
      if (prevJobToken === undefined) delete process.env.SABI_INTERNAL_JOB_TOKEN;
      else process.env.SABI_INTERNAL_JOB_TOKEN = prevJobToken;
    }
  });

  it('projects POST /api/profile/onboarding into structured onboarding tables (save_student_onboarding_profile, student_goals, student_learning_preferences, student_onboarding_submissions, student_consent_history)', async () => {
    const profileUpdates: any[] = [];
    const goalsInserted: any[] = [];
    const prefsUpserted: any[] = [];
    const submissionsInserted: any[] = [];
    const consentsInserted: any[] = [];
    const rpcCalls: Array<{ fn: string; args: any }> = [];

    mockRpc.mockImplementation((fn: string, args: any) => {
      rpcCalls.push({ fn, args });
      return Promise.resolve({ data: null, error: null });
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'profiles') {
        const chain = createChain({ data: null, error: null });
        chain.update = vi.fn((patch: any) => {
          profileUpdates.push(patch);
          return chain;
        });
        return chain;
      }
      if (table === 'student_goals') {
        const chain = createChain({ data: null, error: null });
        chain.insert = vi.fn((row: any) => {
          goalsInserted.push(row);
          return Promise.resolve({ data: row, error: null });
        });
        return chain;
      }
      if (table === 'student_learning_preferences') {
        const chain = createChain({ data: null, error: null });
        chain.upsert = vi.fn((row: any) => {
          prefsUpserted.push(row);
          return Promise.resolve({ data: row, error: null });
        });
        return chain;
      }
      if (table === 'student_onboarding_question_versions') {
        return createChain({
          data: { id: '22222222-3333-4444-8555-666666666666' },
          error: null,
        });
      }
      if (table === 'student_onboarding_submissions') {
        const chain = createChain({ data: null, error: null });
        chain.insert = vi.fn((row: any) => {
          submissionsInserted.push(row);
          return Promise.resolve({ data: row, error: null });
        });
        return chain;
      }
      if (table === 'student_consent_history') {
        const chain = createChain({ data: [], error: null });
        chain.insert = vi.fn((rows: any) => {
          consentsInserted.push(...(Array.isArray(rows) ? rows : [rows]));
          return Promise.resolve({ data: rows, error: null });
        });
        return chain;
      }
      return createChain({ data: [], error: null });
    });

    const submissionKey = '33333333-4444-4555-8666-777777777777';
    const res = await request(mainServerApp)
      .post('/api/profile/onboarding')
      .send({
        questionSetVersion: 'v3',
        submissionKey,
        targetScore: 340,
        registeredSubjects: ['Use of English', 'Mathematics', 'Physics', 'Chemistry'],
        onboardingAnswers: {
          fullName: 'Chinedu Okafor',
          currentClass: 'SS3',
          attempts: 'First time',
          targetCourse: 'Computer Engineering',
          targetUniversity: 'University of Lagos (UNILAG)',
          prioritySubject: 'Physics',
          struggleType: 'Running out of time',
          troubleTopic: 'Electromagnetism',
          studyStyle: 'Practice questions first',
          dailyStudyHours: '1 - 2 hours daily',
          explanationPreference: 'Detailed step-by-step breakdown',
          subjectConfidence: {
            'Use of English': 4,
            Mathematics: 4,
            Physics: 3,
            Chemistry: 3,
          },
          motivation: 'I want to gain admission on merit this year.',
        },
      });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('saved');

    // 1. Authoritative profiles update
    expect(profileUpdates).toHaveLength(1);
    expect(profileUpdates[0].onboarding_completed).toBe(true);
    expect(profileUpdates[0].target_score).toBe(340);

    // 2. Structured onboarding RPC call
    expect(
      rpcCalls.some((call) => call.fn === 'save_student_onboarding_profile')
    ).toBe(true);

    // 3. Direct projections into student_goals, student_learning_preferences, student_onboarding_submissions, student_consent_history
    expect(goalsInserted).toHaveLength(1);
    expect(goalsInserted[0]).toMatchObject({
      target_score: 340,
      target_course: 'Computer Engineering',
      target_institution: 'University of Lagos (UNILAG)',
      status: 'active',
    });

    expect(prefsUpserted).toHaveLength(1);
    expect(prefsUpserted[0]).toMatchObject({
      daily_goal_minutes: 90,
      preferred_session_minutes: 30,
      explanation_style: 'detailed',
    });

    expect(submissionsInserted).toHaveLength(1);
    expect(submissionsInserted[0]).toMatchObject({
      question_version_id: '22222222-3333-4444-8555-666666666666',
      submission_status: 'submitted',
      submission_key: submissionKey,
    });

    expect(consentsInserted).toHaveLength(3);
    expect(consentsInserted.map((c) => c.consent_type)).toEqual([
      'personalization',
      'learning_analytics',
      'ai_tutor',
    ]);
  });
});
