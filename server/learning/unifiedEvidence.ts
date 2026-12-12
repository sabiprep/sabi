import { getLagosIsoDate } from './activitySync';
import { canonicalSubjectName } from './masteryPolicy';

export interface UnifiedAttemptRecord {
  id: string;
  sessionId: string | null;
  questionId: string | null;
  subject: string;
  topic: string;
  selectedOption: string | null;
  isCorrect: boolean;
  elapsedMs: number | null;
  answeredAt: string;
  mode?: string | null;
  difficulty?: string | null;
  variant?: string | null;
  source: 'learning_session_items' | 'student_activity_events';
}

function normalizeQuestionIdForDedup(raw: unknown): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  return s.replace(/-cbt-\d+$/, '');
}

/**
 * Safely unwraps a PostgREST relation that may be returned as a single object or 1-element array.
 */
function unwrapRelation<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] || null;
  return value || null;
}

/**
 * Merges authoritative answered question attempts across BOTH:
 * 1. `learning_session_items` (session-based API routes)
 * 2. `student_activity_events` (`event_type = 'question_attempt'` — Smart Practice, Blitz, CBT, Custom, Diagnostic)
 *
 * Includes `mode`, `difficulty`, and `variant` metadata so weighted Beta(5,5) mastery &
 * 0–400 score predictions evaluate CBT weighting (1.3x), twin difficulty, and 14–21d decay consistently.
 */
export async function fetchUnifiedAttemptHistory(
  db: any,
  userId: string,
  options?: {
    limit?: number;
    onlyIncorrect?: boolean;
  }
): Promise<{
  attempts: UnifiedAttemptRecord[];
  sessionItemsCount: number;
  activityEventsCount: number;
  error: { message?: string } | null;
}> {
  const limit = Math.max(1, Math.min(5000, Math.floor(options?.limit ?? 5000)));
  const onlyIncorrect = Boolean(options?.onlyIncorrect);

  const runSessionQuery = async () => {
    try {
      let sessionQuery = db
        .from('learning_session_items')
        .select(
          'id, session_id, question_id, selected_option, is_correct, elapsed_ms, answered_at, question_bank(subject, topic, difficulty, variant_type), learning_sessions(mode)'
        )
        .eq('user_id', userId);
      if (typeof sessionQuery.not === 'function') {
        sessionQuery = sessionQuery.not('answered_at', 'is', null);
      }
      if (onlyIncorrect && typeof sessionQuery.eq === 'function') {
        sessionQuery = sessionQuery.eq('is_correct', false);
      }
      if (typeof sessionQuery.order === 'function') {
        sessionQuery = sessionQuery.order('answered_at', { ascending: false });
      }
      if (typeof sessionQuery.limit === 'function') {
        sessionQuery = sessionQuery.limit(limit);
      }
      return await Promise.resolve(sessionQuery);
    } catch (err: any) {
      return { data: null, error: { message: err?.message || 'session_items_lookup_failed' } };
    }
  };

  const runActivityQuery = async () => {
    try {
      let activityQuery = db
        .from('student_activity_events')
        .select(
          'id, client_event_id, mode, question_id, subject, topic, selected_option, is_correct, elapsed_seconds, occurred_at'
        )
        .eq('user_id', userId)
        .eq('event_type', 'question_attempt');
      if (onlyIncorrect && typeof activityQuery.eq === 'function') {
        activityQuery = activityQuery.eq('is_correct', false);
      }
      if (typeof activityQuery.order === 'function') {
        activityQuery = activityQuery.order('occurred_at', { ascending: false });
      }
      if (typeof activityQuery.limit === 'function') {
        activityQuery = activityQuery.limit(limit);
      }
      return await Promise.resolve(activityQuery);
    } catch {
      return { data: null, error: null };
    }
  };

  const [sessionRes, activityRes] = await Promise.all([
    runSessionQuery(),
    runActivityQuery(),
  ]);

  if (sessionRes?.error && activityRes?.error) {
    return {
      attempts: [],
      sessionItemsCount: 0,
      activityEventsCount: 0,
      error: sessionRes.error,
    };
  }

  const sessionRows = Array.isArray(sessionRes?.data) ? sessionRes.data : [];
  const activityRows = !activityRes?.error && Array.isArray(activityRes?.data) ? activityRes.data : [];

  // Best-effort lookup of question difficulty & variant_type for activity events
  const qbMetaById = new Map<string, { difficulty?: string | null; variant?: string | null }>();
  const activityQuestionIds = Array.from(
    new Set(
      activityRows
        .map((r: any) => normalizeQuestionIdForDedup(r?.question_id))
        .filter((id): id is string => Boolean(id && /^[0-9a-f-]{8,}$/i.test(id)))
    )
  ).slice(0, 500);

  if (activityQuestionIds.length > 0) {
    try {
      let qbQuery = db
        .from('question_bank')
        .select('id, difficulty, variant_type')
        .in('id', activityQuestionIds);
      const qbRes = await Promise.resolve(qbQuery);
      if (!qbRes?.error && Array.isArray(qbRes?.data)) {
        for (const qbRow of qbRes.data) {
          if (qbRow?.id) {
            qbMetaById.set(String(qbRow.id), {
              difficulty: qbRow.difficulty || null,
              variant: qbRow.variant_type || null,
            });
          }
        }
      }
    } catch {
      // Non-fatal: defaults to medium / standard weighting when metadata lookup is mocked/unavailable
    }
  }

  const merged: UnifiedAttemptRecord[] = [];
  const seenKey = new Set<string>();

  for (const row of sessionRows) {
    if (typeof row?.is_correct !== 'boolean') continue;
    if (onlyIncorrect && row.is_correct !== false) continue;
    const qb = unwrapRelation(row.question_bank) as {
      subject?: string | null;
      topic?: string | null;
      difficulty?: string | null;
      variant_type?: string | null;
    } | null;
    const ls = unwrapRelation((row as any).learning_sessions) as { mode?: string | null } | null;
    const subject = canonicalSubjectName(qb?.subject || 'Unmapped');
    const topic = String(qb?.topic || 'Core Syllabus').trim() || 'Core Syllabus';
    const answeredAt = String(row.answered_at || new Date().toISOString());
    const qId = row.question_id ? String(row.question_id).trim() : null;
    const dedupKey = qId ? `${qId}::${answeredAt.slice(0, 19)}` : `lsi:${row.id}`;
    seenKey.add(dedupKey);
    merged.push({
      id: String(row.id || dedupKey),
      sessionId: row.session_id ? String(row.session_id) : null,
      questionId: qId,
      subject,
      topic,
      selectedOption: row.selected_option ? String(row.selected_option).trim().toUpperCase() : null,
      isCorrect: row.is_correct,
      elapsedMs:
        typeof row.elapsed_ms === 'number' && Number.isFinite(row.elapsed_ms) && row.elapsed_ms >= 0
          ? row.elapsed_ms
          : null,
      answeredAt,
      mode: ls?.mode || null,
      difficulty: qb?.difficulty || null,
      variant: qb?.variant_type || null,
      source: 'learning_session_items',
    });
  }

  for (const row of activityRows) {
    if (typeof row?.is_correct !== 'boolean') continue;
    if (onlyIncorrect && row.is_correct !== false) continue;
    const answeredAt = String(row.occurred_at || new Date().toISOString());
    const qId = row.question_id ? String(row.question_id).trim() : null;
    const dedupKey = qId ? `${qId}::${answeredAt.slice(0, 19)}` : `sae:${row.id || row.client_event_id}`;
    if (seenKey.has(dedupKey)) continue;
    seenKey.add(dedupKey);
    const elapsedSec = Number(row.elapsed_seconds);
    const baseQId = normalizeQuestionIdForDedup(qId);
    const qbMeta = baseQId ? qbMetaById.get(baseQId) : undefined;
    merged.push({
      id: String(row.id || row.client_event_id || dedupKey),
      sessionId: null,
      questionId: qId,
      subject: canonicalSubjectName(row.subject || 'JAMB UTME'),
      topic: String(row.topic || 'Core Syllabus').trim() || 'Core Syllabus',
      selectedOption: row.selected_option ? String(row.selected_option).trim().toUpperCase() : null,
      isCorrect: row.is_correct,
      elapsedMs:
        Number.isFinite(elapsedSec) && elapsedSec >= 0 ? Math.round(elapsedSec * 1000) : null,
      answeredAt,
      mode: row.mode ? String(row.mode) : null,
      difficulty: qbMeta?.difficulty || (row.difficulty ? String(row.difficulty) : null),
      variant: qbMeta?.variant || (row.variant ? String(row.variant) : null),
      source: 'student_activity_events',
    });
  }

  merged.sort((a, b) => b.answeredAt.localeCompare(a.answeredAt));

  return {
    attempts: merged.slice(0, limit),
    sessionItemsCount: sessionRows.length,
    activityEventsCount: activityRows.length,
    error: null,
  };
}

/**
 * Collects recently answered question IDs across BOTH `student_activity_events` and
 * `learning_session_items` so Smart Practice and session-based modes never repeat
 * each other's recently answered questions.
 */
export async function fetchUnifiedRecentQuestionIds(
  db: any,
  userId: string,
  limit = 1000
): Promise<string[]> {
  const boundedLimit = Math.max(1, Math.min(2000, Math.floor(limit)));
  const runActivityIds = async () => {
    try {
      let q = db
        .from('student_activity_events')
        .select('question_id')
        .eq('user_id', userId)
        .eq('event_type', 'question_attempt');
      if (typeof q.order === 'function') q = q.order('occurred_at', { ascending: false });
      if (typeof q.limit === 'function') q = q.limit(boundedLimit);
      return await Promise.resolve(q);
    } catch {
      return { data: null, error: null };
    }
  };
  const runSessionIds = async () => {
    try {
      let q = db
        .from('learning_session_items')
        .select('question_id')
        .eq('user_id', userId);
      if (typeof q.not === 'function') q = q.not('answered_at', 'is', null);
      if (typeof q.order === 'function') q = q.order('answered_at', { ascending: false });
      if (typeof q.limit === 'function') q = q.limit(boundedLimit);
      return await Promise.resolve(q);
    } catch {
      return { data: null, error: null };
    }
  };

  const [activityRes, sessionRes] = await Promise.all([runActivityIds(), runSessionIds()]);

  const ids = new Set<string>();
  const addId = (raw: unknown) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    ids.add(clean);
    const stripped = normalizeQuestionIdForDedup(clean);
    if (stripped) ids.add(stripped);
  };

  if (!activityRes?.error && Array.isArray(activityRes?.data)) {
    for (const row of activityRes.data) addId(row?.question_id);
  }
  if (!sessionRes?.error && Array.isArray(sessionRes?.data)) {
    for (const row of sessionRes.data) addId(row?.question_id);
  }

  return Array.from(ids);
}

/**
 * Computes the server-authoritative count of distinct Africa/Lagos (WAT) qualifying
 * active study days globally AND per canonical subject across `student_daily_usage`,
 * `student_activity_events`, and `learning_session_items`.
 *
 * Strictly ignores login-only days (zero questions, < 60s study, zero sessions) and
 * NEVER accepts client-supplied `?activeDays=` query overrides.
 */
export async function fetchUnifiedActivePracticeDays(
  db: any,
  userId: string,
  options?: {
    sessionAttemptTimestamps?: Array<string | null | undefined>;
    subjectAttemptTimestamps?: Array<{ subject: string; answeredAt?: string | null }>;
    maxMasteryIntervalDays?: number;
  }
): Promise<{
  activePracticeDays: number;
  qualifyingDates: string[];
  activeDaysBySubject: Record<string, number>;
  hasDailyUsageTableData: boolean;
  isLegacyMasteryFallback: boolean;
}> {
  const [usageRes, activityDatesRes] = await Promise.all([
    Promise.resolve(
      db
        .from('student_daily_usage')
        .select('activity_date, questions_practiced, study_seconds, sessions_completed, subjects_practiced')
        .eq('user_id', userId)
        .order('activity_date', { ascending: false })
        .limit(365)
    ).catch(() => ({ data: null, error: null })),
    Promise.resolve(
      db
        .from('student_activity_events')
        .select('activity_date_wat, occurred_at, subject')
        .eq('user_id', userId)
        .eq('event_type', 'question_attempt')
        .order('occurred_at', { ascending: false })
        .limit(1000)
    ).catch(() => ({ data: null, error: null })),
  ]);

  const qualifyingDates = new Set<string>();
  const subjectDates = new Map<string, Set<string>>();
  const addSubjectDate = (rawSubj: unknown, dateKey: string) => {
    if (!rawSubj || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
    const subj = canonicalSubjectName(String(rawSubj));
    if (!subj || subj === 'Unmapped' || subj === 'JAMB UTME') return;
    const existing = subjectDates.get(subj) || new Set<string>();
    existing.add(dateKey);
    subjectDates.set(subj, existing);
  };

  const usageRows = !usageRes?.error && Array.isArray(usageRes?.data) ? usageRes.data : [];

  for (const row of usageRows) {
    const dateKey = String(row?.activity_date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    const q = Number(row?.questions_practiced || 0);
    const s = Number(row?.study_seconds || 0);
    const sess = Number(row?.sessions_completed || 0);
    if (q > 0 || s >= 60 || sess > 0) {
      qualifyingDates.add(dateKey);
      if (Array.isArray(row?.subjects_practiced)) {
        for (const subj of row.subjects_practiced) {
          addSubjectDate(subj, dateKey);
        }
      }
    }
  }

  const activityRows = !activityDatesRes?.error && Array.isArray(activityDatesRes?.data) ? activityDatesRes.data : [];
  for (const row of activityRows) {
    const rawDate = row?.activity_date_wat
      ? String(row.activity_date_wat).slice(0, 10)
      : row?.occurred_at
      ? getLagosIsoDate(String(row.occurred_at))
      : '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      qualifyingDates.add(rawDate);
      addSubjectDate(row?.subject, rawDate);
    }
  }

  for (const ts of options?.sessionAttemptTimestamps || []) {
    if (typeof ts === 'string' && ts.trim()) {
      const dateKey = getLagosIsoDate(ts);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
        qualifyingDates.add(dateKey);
      }
    }
  }

  for (const item of options?.subjectAttemptTimestamps || []) {
    if (typeof item?.answeredAt === 'string' && item.answeredAt.trim()) {
      const dateKey = getLagosIsoDate(item.answeredAt);
      addSubjectDate(item.subject, dateKey);
    }
  }

  const hasDailyUsageTableData = usageRows.length > 0;
  let activePracticeDays = qualifyingDates.size;
  let isLegacyMasteryFallback = false;

  // Legacy fallback ONLY when `student_daily_usage` has zero rows AND SM-2 interval_days >= 5
  // proves genuine multi-day spaced repetition progression (never allows a 1-day cram bypass).
  if (
    !hasDailyUsageTableData &&
    activePracticeDays < 5 &&
    Number(options?.maxMasteryIntervalDays || 0) >= 5
  ) {
    activePracticeDays = 5;
    isLegacyMasteryFallback = true;
  }

  const activeDaysBySubject: Record<string, number> = {};
  for (const [subj, dates] of subjectDates.entries()) {
    activeDaysBySubject[subj] = dates.size;
  }

  return {
    activePracticeDays,
    qualifyingDates: Array.from(qualifyingDates).sort(),
    activeDaysBySubject,
    hasDailyUsageTableData,
    isLegacyMasteryFallback,
  };
}
