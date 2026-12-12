import { apiGetJson, apiPostJson, getAccessToken } from './apiClient';
import { syncGamificationSnapshot } from './progressInsightsEngine';
import type { PracticeFeedQuestion } from './smartPracticeSession';
import { topicsMatch } from './topicAliasMapper';
import { reconcileServerProgressSummary } from './userProgressStore';
import { getWonderlandDashboardState } from './wonderlandStudentState';
import {
  getActiveStorageUserId,
  readScopedItem,
  writeScopedItem,
} from './accountStorage';

export type SyncActivityMode = 'blitz' | 'smart' | 'custom' | 'cbt' | 'diagnostic';

export interface QueuedActivityEvent {
  clientEventId: string;
  eventType: 'question_attempt' | 'session_completed' | 'daily_login' | 'study_heartbeat';
  mode: SyncActivityMode;
  questionId?: string | null;
  subject: string;
  topic: string;
  selectedOption?: 'A' | 'B' | 'C' | 'D' | null;
  isCorrect?: boolean | null;
  elapsedSeconds: number;
  comboMultiplier?: number;
  skipStudySeconds?: boolean;
  occurredAt: string;
}

export interface ServerActivitySummaryPayload {
  timezone: string;
  todayWat: string;
  streakDays: number;
  longestStreak: number;
  lastActivityDate: string | null;
  totalXp: number;
  dailyXp: number;
  totalStudySeconds: number;
  dailyStudySeconds: number;
  dailyActivityLog: Record<
    string,
    {
      date: string;
      questionsPracticed: number;
      correctCount: number;
      xpEarned: number;
      studySeconds: number;
      sessionsCompleted: number;
      subjectsPracticed: string[];
    }
  >;
  subjectStats: Record<string, { solved: number; correct: number; rating: number }>;
  topicStats: Record<
    string,
    Record<
      string,
      { solved: number; correct: number; lastPracticedAt: string; lastMissedAt?: string }
    >
  >;
  source: 'supabase' | 'profile_fallback';
}

export interface LiveQuestionFeedItem extends PracticeFeedQuestion {
  year?: number;
  difficulty?: 'easy' | 'medium' | 'hard';
  source?: 'supabase' | 'curated' | 'seed';
}

export const OFFLINE_ACTIVITY_QUEUE_KEY = 'sabi_offline_activity_queue_v1';
export const QUESTION_BANK_CACHE_KEY = 'sabi_question_bank_cache_v1';
const MAX_QUEUED_EVENTS = 500;
const MAX_CACHED_QUESTIONS = 250;
const FLUSH_DEBOUNCE_MS = 1600;

let scheduledFlushTimer: ReturnType<typeof setTimeout> | null = null;
let activeFlushPromise: Promise<{ synced: number; remaining: number }> | null = null;

export function clearPendingActivitySync(): void {
  if (scheduledFlushTimer !== null) {
    clearTimeout(scheduledFlushTimer);
    scheduledFlushTimer = null;
  }
  activeFlushPromise = null;
}

function generateClientEventId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function loadOfflineActivityQueue(): QueuedActivityEvent[] {
  try {
    const raw = readScopedItem(OFFLINE_ACTIVITY_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedActivityEvent[]) : [];
  } catch {
    return [];
  }
}

function saveOfflineActivityQueue(queue: QueuedActivityEvent[]): void {
  try {
    writeScopedItem(
      OFFLINE_ACTIVITY_QUEUE_KEY,
      JSON.stringify(queue.slice(-MAX_QUEUED_EVENTS))
    );
  } catch {
    // ignore storage quota failures
  }
}

/**
 * Enqueues a real study attempt or session completion into the device's offline-safe
 * outbox and schedules an automatic debounced batch flush to Supabase (`/api/learning/activity/sync`).
 */
export function enqueueStudyActivityEvent(
  input: Omit<QueuedActivityEvent, 'clientEventId' | 'occurredAt'> & {
    clientEventId?: string;
    occurredAt?: string;
  }
): QueuedActivityEvent {
  const event: QueuedActivityEvent = {
    ...input,
    clientEventId: input.clientEventId || generateClientEventId(input.eventType),
    occurredAt: input.occurredAt || new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    const existing = loadOfflineActivityQueue();
    if (!existing.some((e) => e.clientEventId === event.clientEventId)) {
      saveOfflineActivityQueue([...existing, event]);
    }
    scheduleBackgroundActivityFlush();
  }

  return event;
}

export function scheduleBackgroundActivityFlush(delayMs = FLUSH_DEBOUNCE_MS): void {
  if (typeof window === 'undefined') return;
  if (scheduledFlushTimer) {
    clearTimeout(scheduledFlushTimer);
  }
  scheduledFlushTimer = setTimeout(() => {
    scheduledFlushTimer = null;
    void flushOfflineActivityQueue();
  }, delayMs);
}

/**
 * Flushes all pending offline activity events to `/api/learning/activity/sync` in batches of 100.
 * Idempotent: acknowledged `syncedEventIds` are removed from local queue and the server's
 * authoritative WAT streak, daily usage, XP, and topic mastery are reconciled into local cache.
 */
export async function flushOfflineActivityQueue(): Promise<{
  synced: number;
  remaining: number;
}> {
  if (typeof window === 'undefined') return { synced: 0, remaining: 0 };
  if (activeFlushPromise) return activeFlushPromise;

  const userIdAtStart = getActiveStorageUserId();
  activeFlushPromise = (async () => {
    const pending = loadOfflineActivityQueue();
    if (pending.length === 0) return { synced: 0, remaining: 0 };

    // Skip network request cleanly if offline or unauthenticated
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { synced: 0, remaining: pending.length };
    }

    const token = await getAccessToken();
    if (!token || getActiveStorageUserId() !== userIdAtStart) {
      return { synced: 0, remaining: pending.length };
    }

    let totalSynced = 0;
    let remaining = pending;

    while (remaining.length > 0) {
      if (getActiveStorageUserId() !== userIdAtStart) {
        return { synced: totalSynced, remaining: remaining.length };
      }
      const batch = remaining.slice(0, 100);
      const res = await apiPostJson<{
        status?: string;
        syncedEventIds?: string[];
        summary?: ServerActivitySummaryPayload;
      }>('/api/learning/activity/sync', { events: batch });

      if (getActiveStorageUserId() !== userIdAtStart) {
        return { synced: totalSynced, remaining: remaining.length };
      }

      if (!res.ok || !res.data) {
        break;
      }

      const acked = new Set(
        Array.isArray(res.data.syncedEventIds) ? res.data.syncedEventIds : []
      );

      if (acked.size > 0) {
        const latestQueue = loadOfflineActivityQueue();
        remaining = latestQueue.filter((item) => !acked.has(item.clientEventId));
        saveOfflineActivityQueue(remaining);
      }

      if (res.data.summary && res.data.summary.source === 'supabase') {
        reconcileServerProgressSummary(res.data.summary);
      }

      if (acked.size === 0) {
        // Server responded with fallback_local (e.g. migration not yet applied); keep queue safe for next retry
        break;
      }

      totalSynced += acked.size;

      if (batch.length < 100) break;
    }

    if (totalSynced > 0 && getActiveStorageUserId() === userIdAtStart) {
      const dash = getWonderlandDashboardState();
      const targetTier = dash.leagueTier === 'unranked' ? 'novice' : dash.leagueTier;
      void syncGamificationSnapshot(targetTier).catch(() => {});
    }

    return { synced: totalSynced, remaining: remaining.length };
  })().finally(() => {
    activeFlushPromise = null;
  });

  return activeFlushPromise;
}

/**
 * Hydrates authoritative Supabase streak, XP, daily usage calendar, and subject/topic mastery
 * into the device cache (called on sign-in, session restore, and cross-device app resume).
 */
export async function hydrateProgressFromServer(): Promise<{
  source: 'supabase' | 'local';
  summary: ServerActivitySummaryPayload | null;
}> {
  if (typeof window === 'undefined') return { source: 'local', summary: null };

  const userIdAtStart = getActiveStorageUserId();
  // First flush any unsynced local events so the server summary reflects offline work too
  await flushOfflineActivityQueue();
  if (getActiveStorageUserId() !== userIdAtStart) {
    return { source: 'local', summary: null };
  }

  try {
    const token = await getAccessToken();
    if (!token || getActiveStorageUserId() !== userIdAtStart) {
      return { source: 'local', summary: null };
    }

    const res = await apiGetJson<ServerActivitySummaryPayload>('/api/learning/activity/summary');
    if (getActiveStorageUserId() !== userIdAtStart) {
      return { source: 'local', summary: null };
    }
    if (!res.ok || !res.data || res.data.source !== 'supabase') {
      return { source: 'local', summary: null };
    }

    reconcileServerProgressSummary(res.data);
    const dash = getWonderlandDashboardState();
    const targetTier = dash.leagueTier === 'unranked' ? 'novice' : dash.leagueTier;
    void syncGamificationSnapshot(targetTier).catch(() => {});
    return { source: 'supabase', summary: res.data };
  } catch {
    return { source: 'local', summary: null };
  }
}

// =============================================================================
// LIVE SUPABASE QUESTION BANK FEED & OFFLINE DEVICE PACK CACHE
// =============================================================================

export function loadCachedLiveQuestions(): LiveQuestionFeedItem[] {
  try {
    const raw = readScopedItem(QUESTION_BANK_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LiveQuestionFeedItem[]) : [];
  } catch {
    return [];
  }
}

function saveCachedLiveQuestions(questions: LiveQuestionFeedItem[]): void {
  if (questions.length === 0) return;
  try {
    const existing = loadCachedLiveQuestions();
    const byId = new Map<string, LiveQuestionFeedItem>();
    for (const q of questions) {
      byId.set(q.id, q);
    }
    for (const q of existing) {
      if (!byId.has(q.id)) byId.set(q.id, q);
    }
    const merged = Array.from(byId.values()).slice(0, MAX_CACHED_QUESTIONS);
    writeScopedItem(QUESTION_BANK_CACHE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Fetches live questions from Supabase (`GET /api/learning/question-feed`) for Blitz,
 * Smart Practice, Custom, or CBT, caches them on-device for offline Android replay,
 * and falls back gracefully to cached questions when offline.
 */
export async function fetchLiveQuestionFeed(params: {
  subjects: string[];
  focusSubject?: string;
  scope?: 'merged' | 'single';
  limit?: number;
  year?: number | null;
  difficulty?: 'mix' | 'easy' | 'medium' | 'hard';
  targetTier?: 'twin1' | 'twin2' | 'twin3';
  topic?: string;
  topicLock?: boolean;
  pool?: 'original' | 'twin' | 'all';
  excludeIds?: string[];
}): Promise<{
  source: 'supabase' | 'verified_catalog' | 'device_cache';
  poolFallbackUsed?: boolean;
  adaptiveMeta?: {
    targetTier: 'twin1' | 'twin2' | 'twin3';
    targetDifficulty: 'easy' | 'medium' | 'hard';
    reason: string;
    dueTopicsCount: number;
    weakTopicsCount: number;
    requestedTopic: string | null;
    topicLock?: boolean;
  };
  questions: LiveQuestionFeedItem[];
}> {
  const qs = new URLSearchParams();
  if (params.subjects.length > 0) qs.set('subjects', params.subjects.slice(0, 4).join(','));
  if (params.focusSubject) qs.set('focus', params.focusSubject);
  if (params.scope) qs.set('scope', params.scope);
  if (params.limit) qs.set('limit', String(Math.max(1, Math.min(80, params.limit))));
  if (typeof params.year === 'number' && params.year >= 1978) qs.set('year', String(params.year));
  if (params.difficulty && params.difficulty !== 'mix') qs.set('difficulty', params.difficulty);
  if (params.targetTier) qs.set('targetTier', params.targetTier);
  if (params.topic?.trim()) qs.set('topic', params.topic.trim().slice(0, 120));
  if (params.topicLock && params.topic?.trim()) qs.set('topicLock', '1');
  else if (params.topicLock === false) qs.set('topicLock', '0');
  if (params.pool && params.pool !== 'all') qs.set('pool', params.pool);
  if (Array.isArray(params.excludeIds) && params.excludeIds.length > 0) {
    const cleanIds = params.excludeIds
      .map((id) => String(id || '').trim())
      .filter((id) => id.length > 0 && id.length <= 120)
      .slice(0, 80);
    if (cleanIds.length > 0) qs.set('excludeIds', cleanIds.join(','));
  }

  try {
    const token = await getAccessToken();
    if (token) {
      const res = await apiGetJson<{
        source?: 'supabase' | 'verified_catalog';
        poolFallbackUsed?: boolean;
        adaptiveMeta?: {
          targetTier: 'twin1' | 'twin2' | 'twin3';
          targetDifficulty: 'easy' | 'medium' | 'hard';
          reason: string;
          dueTopicsCount: number;
          weakTopicsCount: number;
          requestedTopic: string | null;
          topicLock?: boolean;
        };
        questions?: LiveQuestionFeedItem[];
      }>(`/api/learning/question-feed?${qs.toString()}`);

      if (res.ok && Array.isArray(res.data?.questions) && res.data.questions.length > 0) {
        saveCachedLiveQuestions(res.data.questions);
        return {
          source: res.data.source || 'verified_catalog',
          poolFallbackUsed: Boolean(res.data.poolFallbackUsed),
          adaptiveMeta: res.data.adaptiveMeta,
          questions: res.data.questions,
        };
      }
    }
  } catch {
    // Fall back cleanly to on-device cache below
  }

  const cached = loadCachedLiveQuestions();
  const excludedSet = new Set(params.excludeIds || []);
  const targetLower = new Set(
    ((params.scope === 'single' || params.topicLock) && params.focusSubject
      ? [params.focusSubject]
      : params.subjects
    ).map((s) => s.toLowerCase())
  );
  const subjectMatched =
    targetLower.size > 0
      ? cached.filter((q) => targetLower.has(q.subjectCanonical.toLowerCase()))
      : cached;
  const topicFiltered =
    params.topicLock && params.topic?.trim()
      ? subjectMatched.filter((q) =>
          topicsMatch(q.subjectCanonical, q.topicLabel, params.topic!, q.question)
        )
      : subjectMatched;
  const poolFiltered =
    params.pool === 'original'
      ? topicFiltered.filter((q) => !q.variant || q.variant === 'original')
      : topicFiltered;
  const unseenCache = poolFiltered.filter((q) => !excludedSet.has(q.id));
  const finalCache = unseenCache.length > 0 ? unseenCache : poolFiltered;

  return {
    source: 'device_cache',
    questions: finalCache.slice(0, params.limit || 30),
  };
}

export type ClientQuestionReportReason =
  | 'wrong_answer'
  | 'broken_math'
  | 'missing_diagram'
  | 'missing_passage'
  | 'typo'
  | 'other';

const LOCAL_REPORTED_QUESTIONS_KEY = 'sabi_reported_questions_v1';

/**
 * Submits a one-tap broken question report to `POST /api/learning/questions/:id/report`,
 * feeding straight into Supabase `question_reports` + `question_bank.flag_count`
 * (with automatic quarantine after 3 unique student reports).
 */
export async function reportQuestionIssue(input: {
  questionId: string;
  reason: ClientQuestionReportReason;
  details?: string;
}): Promise<{
  ok: boolean;
  quarantined: boolean;
  message: string;
}> {
  const cleanId = String(input.questionId || '').trim();
  if (!cleanId) {
    return { ok: false, quarantined: false, message: 'Invalid question ID.' };
  }

  try {
    const token = await getAccessToken();
    if (token) {
      const res = await apiPostJson<{
        status?: string;
        quarantined?: boolean;
        message?: string;
        error?: string;
      }>(`/api/learning/questions/${encodeURIComponent(cleanId)}/report`, {
        reason: input.reason,
        ...(input.details?.trim() ? { details: input.details.trim().slice(0, 400) } : {}),
      });

      if (res.ok && res.data) {
        return {
          ok: true,
          quarantined: Boolean(res.data.quarantined),
          message:
            res.data.message || 'Question flagged for SABI content review. Thank you!',
        };
      }
    }
  } catch {
    // Save local record below when offline
  }

  try {
    const raw = readScopedItem(LOCAL_REPORTED_QUESTIONS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const next = Array.isArray(list) ? list : [];
    next.push({
      questionId: cleanId,
      reason: input.reason,
      details: input.details?.trim().slice(0, 400) || '',
      reportedAt: new Date().toISOString(),
    });
    writeScopedItem(LOCAL_REPORTED_QUESTIONS_KEY, JSON.stringify(next.slice(-100)));
  } catch {
    // ignore storage failure
  }

  return {
    ok: true,
    quarantined: false,
    message: 'Report saved! Sign in or reconnect to sync it directly with SABI review.',
  };
}

