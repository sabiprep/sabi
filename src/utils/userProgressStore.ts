import type { QuestionVariantType, SubjectName } from '../types';
import { apiFetch } from './apiClient';
import { topicsMatch } from './topicAliasMapper';
import { readScopedItem, writeScopedItem } from './accountStorage';
import {
  SCORE_PREDICTION_MIN_ATTEMPTS_PER_SUBJECT,
  SCORE_PREDICTION_MIN_SUBJECT_DAYS,
  aggregateWeightedAttempts,
  computeUnifiedBetaMastery,
  type WeightedScoreAttempt,
} from '../../shared/scorePrediction';

export interface SubjectProgressStat {
  solved: number;
  correct: number;
  levelsAttempted?: number;
  flawlessLevels?: number;
  /**
   * Real Subject Mastery Estimate (0 - 100%) computed via unified Beta(5,5)
   * weighted by difficulty, CBT mode (1.3x), and recency decay.
   */
  rating?: number;
  rawAccuracy?: number;
  activeDates?: string[];
  baseWeightedAttempted?: number;
  baseWeightedCorrect?: number;
  recentAttempts?: WeightedScoreAttempt[];
}

export interface TopicProgressStat {
  solved: number;
  correct: number;
  lastPracticedAt: string;
  lastMissedAt?: string;
  correctStreak?: number;
  intervalDays?: number;
  easeFactor?: number;
  nextReviewAt?: string | null;
  graduatedAt?: string | null;
}

/**
 * Determines whether a topic has proven recovery/mastery and graduated from the
 * active failure-first queue onto SM-2 spaced repetition review.
 */
export function isTopicGraduated(stat?: TopicProgressStat | null): boolean {
  if (!stat || stat.solved < 3) return false;
  if (stat.graduatedAt) {
    if (!stat.lastMissedAt || stat.graduatedAt >= stat.lastMissedAt) {
      return true;
    }
    // Relapsed after graduation — requires a fresh 3-streak recovery
    return (stat.correctStreak || 0) >= 3;
  }
  const accuracy = stat.correct / Math.max(1, stat.solved);
  const streak = stat.correctStreak || 0;
  if (stat.lastMissedAt) {
    return streak >= 3 && (accuracy >= 0.75 || streak >= 4);
  }
  return streak >= 2 && accuracy >= 0.75;
}

function findExistingTopicBucketKey(
  subjectKey: string,
  subjectTopics: Record<string, TopicProgressStat>,
  incomingTopic: string
): string {
  if (Object.prototype.hasOwnProperty.call(subjectTopics, incomingTopic)) {
    return incomingTopic;
  }
  const lower = incomingTopic.toLowerCase();
  for (const existingKey of Object.keys(subjectTopics)) {
    if (existingKey.toLowerCase() === lower) {
      return existingKey;
    }
  }
  for (const existingKey of Object.keys(subjectTopics)) {
    if (topicsMatch(subjectKey, existingKey, incomingTopic)) {
      return existingKey;
    }
  }
  return incomingTopic;
}

export interface DailyActivityEntry {
  date: string; // YYYY-MM-DD
  questionsPracticed: number;
  correctCount: number;
  levelsAttempted: number;
  flawlessLevelsCleared: number;
  subjectsPracticed: string[];
  xpEarned?: number;
  studySeconds?: number;
  loginXpAwarded?: boolean;
}

export interface DiamondSectionBreakdown {
  blitzUnlock: number;       // Paid subscription allocation
  smartRoadUnlock: number;   // Paid subscription allocation
  cbtSimulators: number;     // Paid subscription allocation
  aiVerifications: number;   // Paid subscription allocation
}

export interface UserRealProgress {
  /**
   * Total available diamonds (streakBonusDiamonds + mainDiamonds).
   * Always starts at 0 — never fake pre-populated diamonds.
   */
  diamonds: number;
  /**
   * Main purchased diamonds from the candidate's active subscription plan.
   * Subscription is the primary source of Diamonds / AI Credits.
   */
  mainDiamonds: number;
  /**
   * Limited Performance & XP Assistance Diamonds earned through consistent study.
   * Always consumed FIRST before `mainDiamonds` is touched!
   */
  streakBonusDiamonds: number;
  diamondSections: DiamondSectionBreakdown;
  subscriptionPlan: 'free' | 'scholar_pass' | 'citadel_pro';
  streakDays: number;
  longestStreak: number;
  lastActiveDate: string | null;
  /**
   * Real cumulative XP calculated strictly from School-System XP ledger rules.
   * Starts at 0 until the student earns login or study XP.
   */
  totalXp: number;
  dailyXp: number;
  dailyXpDate: string | null;
  totalStudySeconds: number;
  dailyStudySeconds: number;
  /** School-System XP Ledger tracking */
  lastLoginXpDate?: string | null;
  dailyMiniXp?: number;
  dailyMiniXpDate?: string | null;
  daily3hRewardClaimedXp?: number;
  daily3hRewardDate?: string | null;
  weeklyConsistencyClaimedWeeks?: string[];
  /** Tracks how much XP has already been converted into limited Assistance Diamonds */
  xpConvertedToDiamonds: number;
  dailyAssistanceDiamondsEarned: number;
  dailyAssistanceDiamondsDate: string | null;
  dailyBlitzSolved: number;
  dailySmartLevelsCleared: number;
  dailyDiagnosticsCompleted: number;
  blitzUnlockedLevel: number;
  blitzStarsByLevel: Record<number, number>;
  blitzSet1GeneralTestPassed?: boolean;
  smartUnlockedLevel: number;
  smartStarsByLevel: Record<number, number>;
  smartSet1GeneralTestPassed?: boolean;
  subjectStats: Record<string, SubjectProgressStat>;
  topicStats: Record<string, Record<string, TopicProgressStat>>;
  dailyActivityLog: Record<string, DailyActivityEntry>;
}

/**
 * School-System Economy & XP Ledger Constants:
 * - Daily Login: +10 XP once per WAT day (does NOT advance study streak by itself).
 * - Mini-Activities (< 3 hours active study): capped at <= 15 XP per WAT day.
 * - 3-Hour Deep Study Tier (>= 10,800s active foreground study):
 *     - Poor accuracy (< 50%): capped at <= 30 XP.
 *     - Solid performance (>= 50% accuracy): 50–100 XP scaled by accuracy.
 * - Weekly Consistency Bonus: +50 XP once per ISO week for >= 5 qualifying study days.
 * - Limited Assistance Diamonds: 1 diamond per 250 real XP, capped at 3/day.
 */
export const XP_PER_ASSISTANCE_DIAMOND = 250;
export const DAILY_ASSISTANCE_DIAMOND_CAP = 3;
export const XP_PER_ACTIVE_MINUTE = 6;
export const DAILY_LOGIN_XP = 0;
export const MINI_ACTIVITY_DAILY_XP_CAP = 15;
export const THREE_HOUR_STUDY_SECONDS = 10_800; // 3 hours = 180 mins
export const THREE_HOUR_POOR_XP_CAP = 30;
export const THREE_HOUR_MIN_XP = 50;
export const THREE_HOUR_MAX_XP = 100;
export const WEEKLY_CONSISTENCY_XP = 50;
export const WEEKLY_CONSISTENCY_MIN_DAYS = 5;
export const SUBJECT_EVIDENCE_MIN_ATTEMPTS = SCORE_PREDICTION_MIN_ATTEMPTS_PER_SUBJECT;
export const SUBJECT_EVIDENCE_MIN_ACTIVE_DAYS = SCORE_PREDICTION_MIN_SUBJECT_DAYS;

const STORAGE_KEY = 'sabi_real_user_progress_v1';

const DEFAULT_SECTIONS: DiamondSectionBreakdown = {
  blitzUnlock: 0,
  smartRoadUnlock: 0,
  cbtSimulators: 0,
  aiVerifications: 0,
};

const DEFAULT_PROGRESS: UserRealProgress = {
  diamonds: 0,
  mainDiamonds: 0,
  streakBonusDiamonds: 0,
  diamondSections: DEFAULT_SECTIONS,
  subscriptionPlan: 'free',
  streakDays: 0,
  longestStreak: 0,
  lastActiveDate: null,
  totalXp: 0,
  dailyXp: 0,
  dailyXpDate: null,
  totalStudySeconds: 0,
  dailyStudySeconds: 0,
  lastLoginXpDate: null,
  dailyMiniXp: 0,
  dailyMiniXpDate: null,
  daily3hRewardClaimedXp: 0,
  daily3hRewardDate: null,
  weeklyConsistencyClaimedWeeks: [],
  xpConvertedToDiamonds: 0,
  dailyAssistanceDiamondsEarned: 0,
  dailyAssistanceDiamondsDate: null,
  dailyBlitzSolved: 0,
  dailySmartLevelsCleared: 0,
  dailyDiagnosticsCompleted: 0,
  blitzUnlockedLevel: 1,
  blitzStarsByLevel: {},
  blitzSet1GeneralTestPassed: false,
  smartUnlockedLevel: 1,
  smartStarsByLevel: {},
  smartSet1GeneralTestPassed: false,
  subjectStats: {},
  topicStats: {},
  dailyActivityLog: {},
};

const OFFLINE_QUEUE_KEY = 'sabi_offline_activity_queue_v1';
const MAX_OFFLINE_QUEUE = 500;
let profileSyncTimer: ReturnType<typeof setTimeout> | null = null;

export function clearPendingProgressSync(): void {
  if (profileSyncTimer) {
    clearTimeout(profileSyncTimer);
    profileSyncTimer = null;
  }
}

function formatLagosDate(date: Date): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // Fallback to local clock if Intl timeZone is unavailable
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayIsoDate(): string {
  return formatLagosDate(new Date());
}

export function getYesterdayIsoDate(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return formatLagosDate(d);
}

/**
 * Computes deterministic ISO week key (`YYYY-Www`) from any `YYYY-MM-DD` WAT date string.
 */
export function getIsoWeekKeyForDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function isQualifyingStudyDayEntry(entry?: DailyActivityEntry | null): boolean {
  if (!entry) return false;
  return (
    (entry.questionsPracticed || 0) > 0 ||
    (entry.studySeconds || 0) >= 60 ||
    (entry.levelsAttempted || 0) > 0
  );
}

/**
 * Computes consistent active weeks (`>= 5` real study days per ISO week), active days in current week,
 * and days since last real study activity for league promotion/demotion & weekly consistency bonus.
 */
export function computeWeeklyConsistencyFromLog(
  dailyActivityLog: Record<string, DailyActivityEntry>,
  todayIso: string = getTodayIsoDate()
): {
  currentWeekKey: string;
  activeDaysThisWeek: number;
  consistentWeeks: number;
  daysSinceLastActive: number;
} {
  const currentWeekKey = getIsoWeekKeyForDate(todayIso);
  const daysPerWeek = new Map<string, number>();
  let latestActiveIso: string | null = null;

  for (const [dateKey, entry] of Object.entries(dailyActivityLog || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    if (!isQualifyingStudyDayEntry(entry)) continue;
    const wk = getIsoWeekKeyForDate(dateKey);
    daysPerWeek.set(wk, (daysPerWeek.get(wk) || 0) + 1);
    if (!latestActiveIso || dateKey > latestActiveIso) {
      latestActiveIso = dateKey;
    }
  }

  const activeDaysThisWeek = daysPerWeek.get(currentWeekKey) || 0;
  let consistentWeeks = 0;
  for (const count of daysPerWeek.values()) {
    if (count >= WEEKLY_CONSISTENCY_MIN_DAYS) consistentWeeks += 1;
  }

  let daysSinceLastActive = 0;
  if (latestActiveIso) {
    const [ty, tm, td] = todayIso.split('-').map(Number);
    const [ly, lm, ld] = latestActiveIso.split('-').map(Number);
    const todayUtc = Date.UTC(ty || 2026, (tm || 1) - 1, td || 1);
    const lastUtc = Date.UTC(ly || 2026, (lm || 1) - 1, ld || 1);
    daysSinceLastActive = Math.max(0, Math.round((todayUtc - lastUtc) / 86400000));
  }

  return {
    currentWeekKey,
    activeDaysThisWeek,
    consistentWeeks,
    daysSinceLastActive,
  };
}

/**
 * Computes the School-System 3-Hour Deep Study performance XP tier (monotonically):
 * - Under 3 hours (< 10,800s): 0 XP
 * - 3+ hours with poor accuracy (< 50%): capped strictly at <= 30 XP
 * - 3+ hours with solid performance (>= 50% accuracy): 50–100 XP scaled by accuracy
 */
export function computeThreeHourPerformanceXp(
  studySeconds: number,
  questionsPracticed: number,
  correctCount: number
): number {
  if (studySeconds < THREE_HOUR_STUDY_SECONDS) return 0;
  if (questionsPracticed <= 0) return 0;
  const accuracyPct = (correctCount / Math.max(1, questionsPracticed)) * 100;
  if (accuracyPct < 50) {
    return Math.min(
      THREE_HOUR_POOR_XP_CAP,
      Math.round((accuracyPct / 50) * THREE_HOUR_POOR_XP_CAP)
    );
  }
  return Math.min(THREE_HOUR_MAX_XP, Math.max(THREE_HOUR_MIN_XP, Math.round(accuracyPct)));
}

function appendOfflineActivityOutbox(event: {
  clientEventId?: string;
  eventType: 'question_attempt' | 'session_completed' | 'daily_login' | 'study_heartbeat';
  mode: 'blitz' | 'smart' | 'custom' | 'cbt' | 'diagnostic';
  questionId?: string | null;
  subject: string;
  topic: string;
  selectedOption?: 'A' | 'B' | 'C' | 'D' | null;
  isCorrect?: boolean | null;
  elapsedSeconds: number;
  comboMultiplier?: number;
  variant?: QuestionVariantType;
  difficulty?: 'easy' | 'medium' | 'hard';
  skipStudySeconds?: boolean;
}): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = readScopedItem(OFFLINE_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const queue = Array.isArray(parsed) ? parsed : [];
    const rand = Math.random().toString(36).slice(2, 10);
    const id = event.clientEventId || `${event.eventType}-${Date.now()}-${rand}`;
    if (queue.some((q: any) => q?.clientEventId === id)) return;
    queue.push({
      ...event,
      clientEventId: id,
      occurredAt: new Date().toISOString(),
    });
    writeScopedItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue.slice(-MAX_OFFLINE_QUEUE)));
    if (typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event('sabi-activity-queued'));
    }
  } catch {
    // ignore storage quota errors
  }
}

function computeNextStreak(current: UserRealProgress, today: string): {
  streakDays: number;
  longestStreak: number;
} {
  if (current.lastActiveDate === today) {
    const days = Math.max(1, current.streakDays);
    return {
      streakDays: days,
      longestStreak: Math.max(current.longestStreak || 0, days),
    };
  }
  const yesterday = getYesterdayIsoDate();
  const nextStreak =
    current.lastActiveDate === yesterday ? Math.max(1, current.streakDays) + 1 : 1;
  return {
    streakDays: nextStreak,
    longestStreak: Math.max(current.longestStreak || 0, nextStreak),
  };
}

function applyXpToLimitedDiamonds(progress: UserRealProgress, today: string): UserRealProgress {
  const dailyCount =
    progress.dailyAssistanceDiamondsDate === today
      ? progress.dailyAssistanceDiamondsEarned || 0
      : 0;
  const remainingToday = Math.max(0, DAILY_ASSISTANCE_DIAMOND_CAP - dailyCount);
  const unconvertedXp = Math.max(0, progress.totalXp - (progress.xpConvertedToDiamonds || 0));
  const rawConvertible = Math.floor(unconvertedXp / XP_PER_ASSISTANCE_DIAMOND);
  const awardedNow = Math.min(remainingToday, rawConvertible);

  if (awardedNow <= 0) {
    return {
      ...progress,
      dailyAssistanceDiamondsEarned: dailyCount,
      dailyAssistanceDiamondsDate: today,
    };
  }

  return {
    ...progress,
    streakBonusDiamonds: progress.streakBonusDiamonds + awardedNow,
    xpConvertedToDiamonds:
      (progress.xpConvertedToDiamonds || 0) + awardedNow * XP_PER_ASSISTANCE_DIAMOND,
    dailyAssistanceDiamondsEarned: dailyCount + awardedNow,
    dailyAssistanceDiamondsDate: today,
  };
}

export function getRealUserProgress(): UserRealProgress {
  if (typeof window === 'undefined') return DEFAULT_PROGRESS;
  try {
    const raw = readScopedItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PROGRESS;
    const parsed = JSON.parse(raw) as Partial<UserRealProgress>;
    const today = getTodayIsoDate();
    const yesterday = getYesterdayIsoDate();
    const isSameDay = parsed.lastActiveDate === today;
    const isStreakAlive = parsed.lastActiveDate === today || parsed.lastActiveDate === yesterday;

    const mainDiamonds =
      typeof parsed.mainDiamonds === 'number' && parsed.mainDiamonds >= 0
        ? parsed.mainDiamonds
        : 0;
    const streakBonusDiamonds =
      typeof parsed.streakBonusDiamonds === 'number' && parsed.streakBonusDiamonds >= 0
        ? parsed.streakBonusDiamonds
        : 0;
    const totalDiamonds = mainDiamonds + streakBonusDiamonds;

    // Preserve real earned streak only if active today or yesterday
    const rawStreak = typeof parsed.streakDays === 'number' ? Math.max(0, parsed.streakDays) : 0;
    const liveStreak = isStreakAlive ? rawStreak : 0;
    const longestStreak = Math.max(
      typeof parsed.longestStreak === 'number' ? parsed.longestStreak : 0,
      rawStreak
    );

    const totalXp = typeof parsed.totalXp === 'number' && parsed.totalXp >= 0 ? parsed.totalXp : 0;
    const dailyXp = parsed.dailyXpDate === today && typeof parsed.dailyXp === 'number' ? parsed.dailyXp : 0;
    const dailyStudySeconds =
      parsed.dailyXpDate === today && typeof parsed.dailyStudySeconds === 'number'
        ? parsed.dailyStudySeconds
        : 0;
    const dailyMiniXp =
      parsed.dailyMiniXpDate === today && typeof parsed.dailyMiniXp === 'number'
        ? Math.max(0, Math.min(MINI_ACTIVITY_DAILY_XP_CAP, parsed.dailyMiniXp))
        : 0;
    const daily3hRewardClaimedXp =
      parsed.daily3hRewardDate === today && typeof parsed.daily3hRewardClaimedXp === 'number'
        ? Math.max(0, Math.min(THREE_HOUR_MAX_XP, parsed.daily3hRewardClaimedXp))
        : 0;
    const weeklyConsistencyClaimedWeeks = Array.isArray(parsed.weeklyConsistencyClaimedWeeks)
      ? parsed.weeklyConsistencyClaimedWeeks.filter((w): w is string => typeof w === 'string')
      : [];
    const dailyAssistanceDiamondsEarned =
      parsed.dailyAssistanceDiamondsDate === today &&
      typeof parsed.dailyAssistanceDiamondsEarned === 'number'
        ? parsed.dailyAssistanceDiamondsEarned
        : 0;

    return {
      ...DEFAULT_PROGRESS,
      ...parsed,
      mainDiamonds,
      streakBonusDiamonds,
      diamonds: totalDiamonds,
      streakDays: liveStreak,
      longestStreak,
      totalXp,
      dailyXp,
      dailyXpDate: parsed.dailyXpDate === today ? today : null,
      totalStudySeconds:
        typeof parsed.totalStudySeconds === 'number' && parsed.totalStudySeconds >= 0
          ? parsed.totalStudySeconds
          : 0,
      dailyStudySeconds,
      lastLoginXpDate: typeof parsed.lastLoginXpDate === 'string' ? parsed.lastLoginXpDate : null,
      dailyMiniXp,
      dailyMiniXpDate: parsed.dailyMiniXpDate === today ? today : null,
      daily3hRewardClaimedXp,
      daily3hRewardDate: parsed.daily3hRewardDate === today ? today : null,
      weeklyConsistencyClaimedWeeks,
      xpConvertedToDiamonds:
        typeof parsed.xpConvertedToDiamonds === 'number' && parsed.xpConvertedToDiamonds >= 0
          ? parsed.xpConvertedToDiamonds
          : 0,
      dailyAssistanceDiamondsEarned,
      dailyAssistanceDiamondsDate:
        parsed.dailyAssistanceDiamondsDate === today ? today : null,
      diamondSections: {
        ...DEFAULT_SECTIONS,
        ...(parsed.diamondSections || {}),
      },
      dailyBlitzSolved: isSameDay ? (parsed.dailyBlitzSolved || 0) : 0,
      dailySmartLevelsCleared: isSameDay ? (parsed.dailySmartLevelsCleared || 0) : 0,
      dailyDiagnosticsCompleted: isSameDay ? (parsed.dailyDiagnosticsCompleted || 0) : 0,
      subjectStats: {
        ...(parsed.subjectStats || {}),
      },
      topicStats: {
        ...(parsed.topicStats || {}),
      },
      dailyActivityLog: parsed.dailyActivityLog || {},
    };
  } catch {
    return DEFAULT_PROGRESS;
  }
}

export function saveRealUserProgress(
  next: UserRealProgress,
  options?: { skipRemoteSync?: boolean }
): UserRealProgress {
  const normalized: UserRealProgress = {
    ...next,
    mainDiamonds: Math.max(0, next.mainDiamonds || 0),
    streakBonusDiamonds: Math.max(0, next.streakBonusDiamonds || 0),
    diamonds: Math.max(0, (next.mainDiamonds || 0) + (next.streakBonusDiamonds || 0)),
    totalXp: Math.max(0, Math.round(next.totalXp || 0)),
    dailyXp: Math.max(0, Math.round(next.dailyXp || 0)),
    totalStudySeconds: Math.max(0, Math.round(next.totalStudySeconds || 0)),
    dailyStudySeconds: Math.max(0, Math.round(next.dailyStudySeconds || 0)),
    longestStreak: Math.max(next.longestStreak || 0, next.streakDays || 0),
  };

  if (typeof window === 'undefined') return normalized;
  try {
    writeScopedItem(STORAGE_KEY, JSON.stringify(normalized));
    if (typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event('sabi-progress-updated'));
    }

    if (!options?.skipRemoteSync) {
      if (profileSyncTimer) clearTimeout(profileSyncTimer);
      profileSyncTimer = setTimeout(() => {
        profileSyncTimer = null;
        // Signed-out callers receive 401 which is ignored silently.
        apiFetch('/api/profile/progress', {
          method: 'POST',
          body: JSON.stringify({ progress: normalized }),
        }).catch(() => {});
      }, 1500);
    }
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export interface ServerProgressReconciliationInput {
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
      {
        solved: number;
        correct: number;
        lastPracticedAt: string;
        lastMissedAt?: string;
        correctStreak?: number;
        intervalDays?: number;
        easeFactor?: number;
        nextReviewAt?: string | null;
        graduatedAt?: string | null;
      }
    >
  >;
}

export function reconcileServerProgressSummary(
  server: ServerProgressReconciliationInput
): UserRealProgress {
  const local = getRealUserProgress();
  const today = server.todayWat || getTodayIsoDate();

  let hasPendingOfflineEvents = false;
  if (typeof window !== 'undefined') {
    try {
      const rawQueue = readScopedItem(OFFLINE_QUEUE_KEY);
      const parsedQueue = rawQueue ? JSON.parse(rawQueue) : [];
      hasPendingOfflineEvents = Array.isArray(parsedQueue) && parsedQueue.length > 0;
    } catch {
      hasPendingOfflineEvents = false;
    }
  }

  const mergedDailyLog: Record<string, DailyActivityEntry> = { ...local.dailyActivityLog };
  for (const [dateKey, row] of Object.entries(server.dailyActivityLog || {})) {
    const prev = mergedDailyLog[dateKey];
    mergedDailyLog[dateKey] = {
      date: dateKey,
      questionsPracticed: hasPendingOfflineEvents
        ? Math.max(prev?.questionsPracticed || 0, row.questionsPracticed || 0)
        : row.questionsPracticed || 0,
      correctCount: hasPendingOfflineEvents
        ? Math.max(prev?.correctCount || 0, row.correctCount || 0)
        : row.correctCount || 0,
      levelsAttempted: hasPendingOfflineEvents
        ? Math.max(prev?.levelsAttempted || 0, row.sessionsCompleted || 0)
        : row.sessionsCompleted || 0,
      flawlessLevelsCleared: prev?.flawlessLevelsCleared || 0,
      subjectsPracticed: Array.from(
        new Set([...(prev?.subjectsPracticed || []), ...(row.subjectsPracticed || [])])
      ),
      xpEarned: hasPendingOfflineEvents
        ? Math.max(prev?.xpEarned || 0, row.xpEarned || 0)
        : row.xpEarned || 0,
      studySeconds: hasPendingOfflineEvents
        ? Math.max(prev?.studySeconds || 0, row.studySeconds || 0)
        : row.studySeconds || 0,
      ...(prev?.loginXpAwarded ? { loginXpAwarded: true } : {}),
    };
  }

  const mergedSubjectStats: Record<string, SubjectProgressStat> = { ...local.subjectStats };
  for (const [subj, stat] of Object.entries(server.subjectStats || {})) {
    const prev = mergedSubjectStats[subj];
    if (!hasPendingOfflineEvents || !prev || stat.solved >= prev.solved) {
      const logDates = Object.entries(mergedDailyLog)
        .filter(
          ([dKey, entry]) =>
            /^\d{4}-\d{2}-\d{2}$/.test(dKey) &&
            isQualifyingStudyDayEntry(entry) &&
            (entry.subjectsPracticed || []).some(
              (s) => s.trim().toLowerCase() === subj.trim().toLowerCase()
            )
        )
        .map(([dKey]) => dKey);
      const activeDates = Array.from(new Set([...(prev?.activeDates || []), ...logDates]));
      const beta = computeUnifiedBetaMastery({
        attempted: stat.solved,
        correct: stat.correct,
      });

      mergedSubjectStats[subj] = {
        ...prev,
        solved: stat.solved,
        correct: stat.correct,
        rating: beta.percent,
        rawAccuracy: beta.rawAccuracy ?? 0,
        activeDates,
      };
    }
  }

  const mergedTopicStats: Record<string, Record<string, TopicProgressStat>> = {
    ...local.topicStats,
  };
  for (const [subj, topics] of Object.entries(server.topicStats || {})) {
    const currentSubjTopics = { ...(mergedTopicStats[subj] || {}) };
    for (const [topicName, tStat] of Object.entries(topics)) {
      const resolvedKey = findExistingTopicBucketKey(subj, currentSubjTopics, topicName);
      const prev = currentSubjTopics[resolvedKey];
      if (!prev || tStat.solved >= prev.solved) {
        const candidate: TopicProgressStat = {
          solved: tStat.solved,
          correct: tStat.correct,
          lastPracticedAt: tStat.lastPracticedAt,
          ...(tStat.lastMissedAt ? { lastMissedAt: tStat.lastMissedAt } : {}),
          ...(typeof tStat.correctStreak === 'number' ? { correctStreak: tStat.correctStreak } : {}),
          ...(typeof tStat.intervalDays === 'number' ? { intervalDays: tStat.intervalDays } : {}),
          ...(typeof tStat.easeFactor === 'number' ? { easeFactor: tStat.easeFactor } : {}),
          ...(tStat.nextReviewAt !== undefined ? { nextReviewAt: tStat.nextReviewAt } : {}),
          ...(tStat.graduatedAt !== undefined ? { graduatedAt: tStat.graduatedAt } : {}),
        };
        if (candidate.graduatedAt === undefined && isTopicGraduated(candidate)) {
          candidate.graduatedAt = tStat.lastPracticedAt;
        }
        currentSubjTopics[resolvedKey] = candidate;
      }
    }
    mergedTopicStats[subj] = currentSubjTopics;
  }

  const mergedLastActive =
    server.lastActivityDate && (!local.lastActiveDate || server.lastActivityDate >= local.lastActiveDate)
      ? server.lastActivityDate
      : local.lastActiveDate;

  const authoritativeTotalXp = hasPendingOfflineEvents
    ? Math.max(local.totalXp, server.totalXp)
    : Math.max(0, Math.round(server.totalXp || 0));
  const authoritativeDailyXp = hasPendingOfflineEvents
    ? Math.max(local.dailyXpDate === today ? local.dailyXp : 0, server.dailyXp)
    : Math.max(0, Math.round(server.dailyXp || 0));
  const authoritativeTotalStudy = hasPendingOfflineEvents
    ? Math.max(local.totalStudySeconds, server.totalStudySeconds)
    : Math.max(0, Math.round(server.totalStudySeconds || 0));
  const authoritativeDailyStudy = hasPendingOfflineEvents
    ? Math.max(local.dailyXpDate === today ? local.dailyStudySeconds : 0, server.dailyStudySeconds)
    : Math.max(0, Math.round(server.dailyStudySeconds || 0));

  const mergedDraft: UserRealProgress = {
    ...local,
    streakDays: hasPendingOfflineEvents
      ? Math.max(local.streakDays, server.streakDays)
      : Math.max(0, server.streakDays || 0),
    longestStreak: hasPendingOfflineEvents
      ? Math.max(local.longestStreak, server.longestStreak, server.streakDays)
      : Math.max(0, server.longestStreak || 0, server.streakDays || 0),
    lastActiveDate: hasPendingOfflineEvents
      ? mergedLastActive
      : server.lastActivityDate || null,
    totalXp: authoritativeTotalXp,
    dailyXp: authoritativeDailyXp,
    dailyXpDate:
      authoritativeDailyXp > 0
        ? today
        : hasPendingOfflineEvents
        ? local.dailyXpDate
        : today,
    dailyMiniXp: hasPendingOfflineEvents
      ? Math.min(MINI_ACTIVITY_DAILY_XP_CAP, local.dailyMiniXp || 0)
      : Math.min(MINI_ACTIVITY_DAILY_XP_CAP, authoritativeDailyXp),
    totalStudySeconds: authoritativeTotalStudy,
    dailyStudySeconds: authoritativeDailyStudy,
    dailyActivityLog: mergedDailyLog,
    subjectStats: mergedSubjectStats,
    topicStats: mergedTopicStats,
  };

  return saveRealUserProgress(applyXpToLimitedDiamonds(mergedDraft, today), {
    skipRemoteSync: true,
  });
}

export interface EconomySnapshot {
  totalXp: number;
  dailyXp: number;
  dailyStudyMinutes: number;
  totalStudyMinutes: number;
  subscriptionDiamonds: number;
  assistanceDiamonds: number;
  totalDiamonds: number;
  aiCreditsAvailable: number;
  xpPerAssistanceDiamond: number;
  xpTowardNextDiamond: number;
  xpNeededForNextDiamond: number;
  dailyAssistanceDiamondsEarned: number;
  dailyAssistanceDiamondCap: number;
  subscriptionPlan: 'free' | 'scholar_pass' | 'citadel_pro';
}

export function getEconomySnapshot(): EconomySnapshot {
  const progress = getRealUserProgress();
  const unconverted = Math.max(0, progress.totalXp - (progress.xpConvertedToDiamonds || 0));
  const xpTowardNextDiamond = unconverted % XP_PER_ASSISTANCE_DIAMOND;
  const xpNeededForNextDiamond = XP_PER_ASSISTANCE_DIAMOND - xpTowardNextDiamond;

  return {
    totalXp: progress.totalXp,
    dailyXp: progress.dailyXp,
    dailyStudyMinutes: Math.floor((progress.dailyStudySeconds || 0) / 60),
    totalStudyMinutes: Math.floor((progress.totalStudySeconds || 0) / 60),
    subscriptionDiamonds: progress.mainDiamonds,
    assistanceDiamonds: progress.streakBonusDiamonds,
    totalDiamonds: progress.diamonds,
    // 1 Diamond = 1 AI Credit unit; Subscription vault is the main source, XP Assistance Diamonds provide limited backup.
    aiCreditsAvailable: progress.diamonds,
    xpPerAssistanceDiamond: XP_PER_ASSISTANCE_DIAMOND,
    xpTowardNextDiamond,
    xpNeededForNextDiamond,
    dailyAssistanceDiamondsEarned: progress.dailyAssistanceDiamondsEarned || 0,
    dailyAssistanceDiamondCap: DAILY_ASSISTANCE_DIAMOND_CAP,
    subscriptionPlan: progress.subscriptionPlan,
  };
}

/**
 * Consumes diamonds by ALWAYS deducting from `streakBonusDiamonds` (limited assistance bonus)
 * first before touching the user's paid `mainDiamonds` subscription vault.
 */
export function spendUserDiamonds(amount: number): {
  success: boolean;
  usedStreakBonus: number;
  usedMainDiamonds: number;
  progress: UserRealProgress;
} {
  const current = getRealUserProgress();
  if (amount <= 0) {
    return { success: true, usedStreakBonus: 0, usedMainDiamonds: 0, progress: current };
  }
  const totalAvailable = current.streakBonusDiamonds + current.mainDiamonds;
  if (totalAvailable < amount) {
    return { success: false, usedStreakBonus: 0, usedMainDiamonds: 0, progress: current };
  }

  const usedStreakBonus = Math.min(current.streakBonusDiamonds, amount);
  const remainingToDeduct = amount - usedStreakBonus;
  const usedMainDiamonds = remainingToDeduct;

  const next = saveRealUserProgress({
    ...current,
    streakBonusDiamonds: current.streakBonusDiamonds - usedStreakBonus,
    mainDiamonds: current.mainDiamonds - usedMainDiamonds,
  });

  return {
    success: true,
    usedStreakBonus,
    usedMainDiamonds,
    progress: next,
  };
}

function applyMiniActivityXpCap(
  progress: UserRealProgress,
  rawXpGain: number,
  today: string
): { grantedXp: number; nextDailyMiniXp: number } {
  const existingMini =
    progress.dailyMiniXpDate === today ? Math.max(0, progress.dailyMiniXp || 0) : 0;
  const remaining = Math.max(0, MINI_ACTIVITY_DAILY_XP_CAP - existingMini);
  const grantedXp = Math.max(0, Math.min(remaining, Math.round(rawXpGain)));
  return {
    grantedXp,
    nextDailyMiniXp: existingMini + grantedXp,
  };
}

function evaluateThreeHourAndWeeklyXp(
  draft: UserRealProgress,
  today: string
): UserRealProgress {
  const todayEntry = draft.dailyActivityLog[today] || {
    date: today,
    questionsPracticed: 0,
    correctCount: 0,
    levelsAttempted: 0,
    flawlessLevelsCleared: 0,
    subjectsPracticed: [],
    xpEarned: 0,
    studySeconds: 0,
  };

  const todayStudySeconds = Math.max(
    draft.dailyXpDate === today ? draft.dailyStudySeconds || 0 : 0,
    todayEntry.studySeconds || 0
  );
  const target3hXp = computeThreeHourPerformanceXp(
    todayStudySeconds,
    todayEntry.questionsPracticed || 0,
    todayEntry.correctCount || 0
  );
  const claimed3h =
    draft.daily3hRewardDate === today ? Math.max(0, draft.daily3hRewardClaimedXp || 0) : 0;
  const delta3h = Math.max(0, target3hXp - claimed3h);

  const consistency = computeWeeklyConsistencyFromLog(draft.dailyActivityLog, today);
  const claimedWeeks = Array.isArray(draft.weeklyConsistencyClaimedWeeks)
    ? draft.weeklyConsistencyClaimedWeeks
    : [];
  const shouldAwardWeekly =
    consistency.activeDaysThisWeek >= WEEKLY_CONSISTENCY_MIN_DAYS &&
    !claimedWeeks.includes(consistency.currentWeekKey);
  const deltaWeekly = shouldAwardWeekly ? WEEKLY_CONSISTENCY_XP : 0;

  const extraXp = delta3h + deltaWeekly;
  if (extraXp === 0 && draft.daily3hRewardDate === today) {
    return draft;
  }

  const nextClaimed3h = delta3h > 0 ? claimed3h + delta3h : claimed3h;
  const nextClaimedWeeks = shouldAwardWeekly
    ? [...claimedWeeks, consistency.currentWeekKey]
    : claimedWeeks;

  const nextDailyXp = (draft.dailyXpDate === today ? draft.dailyXp : 0) + extraXp;

  return {
    ...draft,
    totalXp: draft.totalXp + extraXp,
    dailyXp: nextDailyXp,
    dailyXpDate: today,
    daily3hRewardClaimedXp: nextClaimed3h,
    daily3hRewardDate: todayStudySeconds >= THREE_HOUR_STUDY_SECONDS ? today : draft.daily3hRewardDate ?? null,
    weeklyConsistencyClaimedWeeks: nextClaimedWeeks,
    dailyActivityLog: {
      ...draft.dailyActivityLog,
      [today]: {
        ...todayEntry,
        xpEarned: (todayEntry.xpEarned || 0) + extraXp,
      },
    },
  };
}

/**
 * Logs daily check-in idempotently once per Africa/Lagos day without awarding free login XP,
 * advancing study streaks, or inflating 5-day evidence days.
 */
export function claimDailyLoginXp(): {
  awarded: boolean;
  xpAwarded: number;
  progress: UserRealProgress;
} {
  const current = getRealUserProgress();
  const today = getTodayIsoDate();
  const prevDaily = current.dailyActivityLog[today];

  if (current.lastLoginXpDate === today || prevDaily?.loginXpAwarded) {
    return { awarded: false, xpAwarded: 0, progress: current };
  }

  const todayEntry: DailyActivityEntry = prevDaily || {
    date: today,
    questionsPracticed: 0,
    correctCount: 0,
    levelsAttempted: 0,
    flawlessLevelsCleared: 0,
    subjectsPracticed: [],
    xpEarned: 0,
    studySeconds: 0,
  };

  const draft: UserRealProgress = {
    ...current,
    lastLoginXpDate: today,
    dailyActivityLog: {
      ...current.dailyActivityLog,
      [today]: {
        ...todayEntry,
        loginXpAwarded: true,
      },
    },
  };

  appendOfflineActivityOutbox({
    clientEventId: `daily_login-${today}`,
    eventType: 'daily_login',
    mode: 'smart',
    subject: 'Daily Login',
    topic: 'Daily Check-In',
    elapsedSeconds: 0,
  });

  const saved = saveRealUserProgress(draft);
  return { awarded: false, xpAwarded: DAILY_LOGIN_XP, progress: saved };
}

/**
 * Credits foreground active study seconds (from Smart Practice, Custom Practice, or CBT Exam)
 * without double-counting per-question timestamps, and unlocks 3-Hour Performance Tier XP
 * + Weekly Consistency Bonus automatically.
 */
export function recordActiveStudySeconds(
  deltaSeconds: number,
  mode: 'smart' | 'custom' | 'cbt' = 'smart'
): UserRealProgress {
  const clamped = Math.max(0, Math.min(300, Math.round(deltaSeconds || 0)));
  const current = getRealUserProgress();
  if (clamped <= 0) return current;

  const today = getTodayIsoDate();
  const prevDaily = current.dailyActivityLog[today] || {
    date: today,
    questionsPracticed: 0,
    correctCount: 0,
    levelsAttempted: 0,
    flawlessLevelsCleared: 0,
    subjectsPracticed: [],
    xpEarned: 0,
    studySeconds: 0,
  };

  const nextDailySeconds =
    (current.dailyXpDate === today ? current.dailyStudySeconds : 0) + clamped;
  const nextEntrySeconds = (prevDaily.studySeconds || 0) + clamped;
  const qualifiesStreak = nextEntrySeconds >= 60 || (prevDaily.questionsPracticed || 0) > 0;
  const streakOutcome = qualifiesStreak
    ? computeNextStreak(current, today)
    : { streakDays: current.streakDays, longestStreak: current.longestStreak };

  const draft: UserRealProgress = {
    ...current,
    streakDays: streakOutcome.streakDays,
    longestStreak: streakOutcome.longestStreak,
    lastActiveDate: qualifiesStreak ? today : current.lastActiveDate,
    dailyXpDate: today,
    totalStudySeconds: current.totalStudySeconds + clamped,
    dailyStudySeconds: nextDailySeconds,
    dailyActivityLog: {
      ...current.dailyActivityLog,
      [today]: {
        ...prevDaily,
        studySeconds: nextEntrySeconds,
      },
    },
  };

  const withTierAndWeekly = evaluateThreeHourAndWeeklyXp(draft, today);
  const withLimitedDiamonds = applyXpToLimitedDiamonds(withTierAndWeekly, today);

  appendOfflineActivityOutbox({
    eventType: 'study_heartbeat',
    mode,
    subject: 'Active Study',
    topic: `${mode.toUpperCase()} Study Time`,
    elapsedSeconds: clamped,
  });

  return saveRealUserProgress(withLimitedDiamonds);
}

export interface SchoolXpLedgerSnapshot {
  todayWat: string;
  loginXpEarnedToday: number;
  miniActivityXpToday: number;
  miniActivityXpCap: number;
  dailyStudySeconds: number;
  dailyStudyMinutes: number;
  threeHourTargetSeconds: number;
  threeHourUnlocked: boolean;
  threeHourXpAwardedToday: number;
  activeDaysThisWeek: number;
  weeklyConsistencyMinDays: number;
  weeklyConsistencyClaimedThisWeek: boolean;
  consistentWeeks: number;
  daysSinceLastActive: number;
  dailyXpTotal: number;
  totalXp: number;
}

export function getSchoolXpLedgerSnapshot(
  progress?: UserRealProgress
): SchoolXpLedgerSnapshot {
  const cur = progress || getRealUserProgress();
  const today = getTodayIsoDate();
  const todayEntry = cur.dailyActivityLog[today];
  const loginXpEarnedToday =
    cur.lastLoginXpDate === today || todayEntry?.loginXpAwarded ? DAILY_LOGIN_XP : 0;
  const miniActivityXpToday =
    cur.dailyMiniXpDate === today ? Math.max(0, cur.dailyMiniXp || 0) : 0;
  const dailyStudySeconds =
    cur.dailyXpDate === today ? Math.max(0, cur.dailyStudySeconds || 0) : 0;
  const threeHourXpAwardedToday =
    cur.daily3hRewardDate === today ? Math.max(0, cur.daily3hRewardClaimedXp || 0) : 0;
  const consistency = computeWeeklyConsistencyFromLog(cur.dailyActivityLog, today);
  const claimedWeeks = cur.weeklyConsistencyClaimedWeeks || [];

  return {
    todayWat: today,
    loginXpEarnedToday,
    miniActivityXpToday,
    miniActivityXpCap: MINI_ACTIVITY_DAILY_XP_CAP,
    dailyStudySeconds,
    dailyStudyMinutes: Math.floor(dailyStudySeconds / 60),
    threeHourTargetSeconds: THREE_HOUR_STUDY_SECONDS,
    threeHourUnlocked: dailyStudySeconds >= THREE_HOUR_STUDY_SECONDS,
    threeHourXpAwardedToday,
    activeDaysThisWeek: consistency.activeDaysThisWeek,
    weeklyConsistencyMinDays: WEEKLY_CONSISTENCY_MIN_DAYS,
    weeklyConsistencyClaimedThisWeek: claimedWeeks.includes(consistency.currentWeekKey),
    consistentWeeks: consistency.consistentWeeks,
    daysSinceLastActive: consistency.daysSinceLastActive,
    dailyXpTotal: cur.dailyXpDate === today ? cur.dailyXp : 0,
    totalXp: cur.totalXp,
  };
}

/**
 * Records a single real question attempt across Smart Practice, Blitz, Custom, Diagnostic, or CBT.
 * Computes empirical Subject Mastery %, Topic-level breakdown, School-System capped XP, daily streak,
 * and limited XP -> Assistance Diamond conversion.
 */
export function recordStudyActivity(params: {
  subject: SubjectName | string;
  topic?: string;
  isCorrect: boolean;
  mode: 'blitz' | 'smart' | 'custom' | 'cbt' | 'diagnostic';
  elapsedSeconds?: number;
  /** @deprecated Ignored under Stage 2 anti-farm XP ledger */
  xpOverride?: number;
  questionId?: string;
  selectedOption?: 'A' | 'B' | 'C' | 'D';
  comboMultiplier?: number;
  variant?: QuestionVariantType;
  difficulty?: 'easy' | 'medium' | 'hard';
  skipStudySeconds?: boolean;
}): UserRealProgress {
  const current = getRealUserProgress();
  const today = getTodayIsoDate();
  const { streakDays, longestStreak } = computeNextStreak(current, today);

  const clampedSeconds = params.skipStudySeconds
    ? 0
    : Math.max(2, Math.min(180, Math.round(params.elapsedSeconds || 12)));
  const xpSecondsBase = Math.max(2, Math.min(180, Math.round(params.elapsedSeconds || 12)));
  const timeXp = Math.max(1, Math.round((xpSecondsBase / 60) * XP_PER_ACTIVE_MINUTE));
  const multiplier = Math.max(1, Math.min(3, Math.round(params.comboMultiplier || 1)));
  // Anti-farm rule: wrong answers earn strictly 0 XP
  const rawMiniXp = params.isCorrect === true ? 6 * multiplier + Math.floor(timeXp / 2) : 0;

  const { grantedXp: xpGain, nextDailyMiniXp } =
    rawMiniXp > 0
      ? applyMiniActivityXpCap(current, rawMiniXp, today)
      : {
          grantedXp: 0,
          nextDailyMiniXp:
            current.dailyMiniXpDate === today ? Math.max(0, current.dailyMiniXp || 0) : 0,
        };

  const subjectKey = String(params.subject);
  const nowIso = new Date().toISOString();
  const prevSub = current.subjectStats[subjectKey] || {
    solved: 0,
    correct: 0,
    levelsAttempted: 0,
    flawlessLevels: 0,
    rating: 0,
  };
  const nextSolved = prevSub.solved + 1;
  const nextCorrect = prevSub.correct + (params.isCorrect ? 1 : 0);

  const prevRecentAttempts = Array.isArray(prevSub.recentAttempts) ? prevSub.recentAttempts : [];
  let baseWeightedAttempted =
    typeof prevSub.baseWeightedAttempted === 'number' && Number.isFinite(prevSub.baseWeightedAttempted)
      ? Math.max(0, prevSub.baseWeightedAttempted)
      : Math.max(0, prevSub.solved - prevRecentAttempts.length);
  let baseWeightedCorrect =
    typeof prevSub.baseWeightedCorrect === 'number' && Number.isFinite(prevSub.baseWeightedCorrect)
      ? Math.max(0, Math.min(baseWeightedAttempted, prevSub.baseWeightedCorrect))
      : Math.max(
          0,
          Math.min(
            baseWeightedAttempted,
            prevSub.correct - prevRecentAttempts.filter((a) => a.isCorrect).length
          )
        );

  const nextAttemptEntry: WeightedScoreAttempt = {
    isCorrect: Boolean(params.isCorrect),
    mode: params.mode,
    variant: params.variant || 'original',
    difficulty: params.difficulty || 'medium',
    answeredAt: nowIso,
  };
  let nextRecentAttempts = [...prevRecentAttempts, nextAttemptEntry];
  if (nextRecentAttempts.length > 200) {
    const overflow = nextRecentAttempts.slice(0, nextRecentAttempts.length - 200);
    nextRecentAttempts = nextRecentAttempts.slice(-200);
    const aggOverflow = aggregateWeightedAttempts(overflow, Date.now());
    baseWeightedAttempted = Number((baseWeightedAttempted + aggOverflow.weightedAttempted).toFixed(4));
    baseWeightedCorrect = Number((baseWeightedCorrect + aggOverflow.weightedCorrect).toFixed(4));
  }

  const liveWeighted = aggregateWeightedAttempts(nextRecentAttempts, Date.now());
  const totalWeightedAttempted = Number((baseWeightedAttempted + liveWeighted.weightedAttempted).toFixed(4));
  const totalWeightedCorrect = Number((baseWeightedCorrect + liveWeighted.weightedCorrect).toFixed(4));

  const beta = computeUnifiedBetaMastery({
    attempted: nextSolved,
    correct: nextCorrect,
    weightedAttempted: totalWeightedAttempted,
    weightedCorrect: totalWeightedCorrect,
  });

  const existingSubjectLogDates = Object.entries(current.dailyActivityLog || {})
    .filter(
      ([dKey, entry]) =>
        /^\d{4}-\d{2}-\d{2}$/.test(dKey) &&
        isQualifyingStudyDayEntry(entry) &&
        (entry.subjectsPracticed || []).some(
          (s) => s.trim().toLowerCase() === subjectKey.trim().toLowerCase()
        )
    )
    .map(([dKey]) => dKey);
  const nextActiveDates = Array.from(
    new Set([...(prevSub.activeDates || []), ...existingSubjectLogDates, today])
  ).sort();

  const updatedSub: SubjectProgressStat = {
    ...prevSub,
    solved: nextSolved,
    correct: nextCorrect,
    rating: beta.percent,
    rawAccuracy: beta.rawAccuracy ?? 0,
    activeDates: nextActiveDates,
    baseWeightedAttempted,
    baseWeightedCorrect,
    recentAttempts: nextRecentAttempts,
  };

  // Topic-level real mastery + SM-2 graduation tracking (collapse canonical alias variants)
  const rawTopicName = (params.topic || 'Core Syllabus').trim() || 'Core Syllabus';
  const prevSubjectTopics = current.topicStats[subjectKey] || {};
  const topicName = findExistingTopicBucketKey(subjectKey, prevSubjectTopics, rawTopicName);
  const prevTopic: TopicProgressStat = prevSubjectTopics[topicName] || {
    solved: 0,
    correct: 0,
    lastPracticedAt: nowIso,
    correctStreak: 0,
    intervalDays: 1,
    easeFactor: 2.3,
    nextReviewAt: null,
    graduatedAt: null,
  };

  const nextTopicSolved = prevTopic.solved + 1;
  const nextTopicCorrect = prevTopic.correct + (params.isCorrect ? 1 : 0);
  const prevEase = typeof prevTopic.easeFactor === 'number' ? prevTopic.easeFactor : 2.3;
  const prevInterval = typeof prevTopic.intervalDays === 'number' ? prevTopic.intervalDays : 1;

  let nextStreak = 0;
  let nextEase = prevEase;
  let nextInterval = 1;
  let nextGraduatedAt: string | null = prevTopic.graduatedAt ?? null;
  let nextReviewAt: string | null = null;

  if (params.isCorrect) {
    nextStreak = (prevTopic.correctStreak || 0) + 1;
    nextEase = Math.min(2.6, Math.max(1.3, Number((prevEase + 0.08).toFixed(2))));
    nextInterval =
      nextStreak <= 1
        ? 1
        : nextStreak === 2
        ? 3
        : Math.min(30, Math.max(3, Math.round(prevInterval * nextEase)));

    const candidateStat: TopicProgressStat = {
      solved: nextTopicSolved,
      correct: nextTopicCorrect,
      lastPracticedAt: nowIso,
      lastMissedAt: prevTopic.lastMissedAt,
      correctStreak: nextStreak,
      intervalDays: nextInterval,
      easeFactor: nextEase,
      graduatedAt: prevTopic.graduatedAt ?? null,
    };
    const graduatedNow = isTopicGraduated(candidateStat);
    nextGraduatedAt = graduatedNow ? prevTopic.graduatedAt || nowIso : null;
    if (graduatedNow) {
      nextReviewAt = new Date(Date.now() + nextInterval * 24 * 60 * 60 * 1000).toISOString();
    }
  } else {
    nextStreak = 0;
    nextEase = Math.max(1.3, Number((prevEase - 0.2).toFixed(2)));
    nextInterval = 1;
    nextGraduatedAt = null;
    nextReviewAt = nowIso;
  }

  const updatedTopic: TopicProgressStat = {
    solved: nextTopicSolved,
    correct: nextTopicCorrect,
    lastPracticedAt: nowIso,
    lastMissedAt: params.isCorrect ? prevTopic.lastMissedAt : nowIso,
    correctStreak: nextStreak,
    intervalDays: nextInterval,
    easeFactor: nextEase,
    nextReviewAt,
    graduatedAt: nextGraduatedAt,
  };

  const prevDaily = current.dailyActivityLog[today] || {
    date: today,
    questionsPracticed: 0,
    correctCount: 0,
    levelsAttempted: 0,
    flawlessLevelsCleared: 0,
    subjectsPracticed: [],
    xpEarned: 0,
    studySeconds: 0,
  };

  const updatedSubjectsPracticed = Array.from(
    new Set([...(prevDaily.subjectsPracticed || []), subjectKey])
  );

  const nextDailyXp = (current.dailyXpDate === today ? current.dailyXp : 0) + xpGain;
  const nextDailySeconds =
    (current.dailyXpDate === today ? current.dailyStudySeconds : 0) + clampedSeconds;

  const draft: UserRealProgress = {
    ...current,
    streakDays,
    longestStreak,
    lastActiveDate: today,
    totalXp: current.totalXp + xpGain,
    dailyXp: nextDailyXp,
    dailyXpDate: today,
    dailyMiniXp: nextDailyMiniXp,
    dailyMiniXpDate: today,
    totalStudySeconds: current.totalStudySeconds + clampedSeconds,
    dailyStudySeconds: nextDailySeconds,
    dailyBlitzSolved:
      params.mode === 'blitz' ? current.dailyBlitzSolved + 1 : current.dailyBlitzSolved,
    subjectStats: {
      ...current.subjectStats,
      [subjectKey]: updatedSub,
    },
    topicStats: {
      ...current.topicStats,
      [subjectKey]: {
        ...prevSubjectTopics,
        [topicName]: updatedTopic,
      },
    },
    dailyActivityLog: {
      ...current.dailyActivityLog,
      [today]: {
        ...prevDaily,
        questionsPracticed: prevDaily.questionsPracticed + 1,
        correctCount: prevDaily.correctCount + (params.isCorrect ? 1 : 0),
        subjectsPracticed: updatedSubjectsPracticed,
        xpEarned: (prevDaily.xpEarned || 0) + xpGain,
        studySeconds: (prevDaily.studySeconds || 0) + clampedSeconds,
      },
    },
  };

  const withTierAndWeekly = evaluateThreeHourAndWeeklyXp(draft, today);
  const withLimitedDiamonds = applyXpToLimitedDiamonds(withTierAndWeekly, today);
  appendOfflineActivityOutbox({
    eventType: 'question_attempt',
    mode: params.mode,
    questionId: params.questionId || null,
    subject: subjectKey,
    topic: topicName,
    selectedOption: params.selectedOption || null,
    isCorrect: params.isCorrect,
    elapsedSeconds: xpSecondsBase,
    comboMultiplier: params.comboMultiplier,
    variant: params.variant,
    difficulty: params.difficulty,
    skipStudySeconds: params.skipStudySeconds,
  });
  return saveRealUserProgress(withLimitedDiamonds);
}

/**
 * Credits session completion without double-counting active timer study seconds and
 * enforcing the School-System <= 15 XP daily mini-activity cap under 3h.
 */
export function recordSessionDurationBonus(params: {
  mode: 'blitz' | 'smart' | 'custom' | 'cbt' | 'diagnostic';
  durationSeconds: number;
  /** @deprecated Ignored under Stage 2 anti-farm XP ledger */
  completionBonusXp?: number;
  skipStudySeconds?: boolean;
}): UserRealProgress {
  const current = getRealUserProgress();
  const today = getTodayIsoDate();
  const { streakDays, longestStreak } = computeNextStreak(current, today);

  const clampedDuration = Math.max(0, Math.min(7200, Math.round(params.durationSeconds || 0)));
  const addedDuration = params.skipStudySeconds ? 0 : clampedDuration;
  const timeBonusXp = Math.min(10, Math.round((clampedDuration / 60) * XP_PER_ACTIVE_MINUTE));
  const completionBase = params.mode === 'cbt' ? 5 : 2;
  const rawXpGain = clampedDuration >= 30 ? timeBonusXp + completionBase : 0;
  const { grantedXp: xpGain, nextDailyMiniXp } =
    rawXpGain > 0
      ? applyMiniActivityXpCap(current, rawXpGain, today)
      : {
          grantedXp: 0,
          nextDailyMiniXp:
            current.dailyMiniXpDate === today ? Math.max(0, current.dailyMiniXp || 0) : 0,
        };

  const prevDaily = current.dailyActivityLog[today] || {
    date: today,
    questionsPracticed: 0,
    correctCount: 0,
    levelsAttempted: 0,
    flawlessLevelsCleared: 0,
    subjectsPracticed: [],
    xpEarned: 0,
    studySeconds: 0,
  };

  const draft: UserRealProgress = {
    ...current,
    streakDays,
    longestStreak,
    lastActiveDate: today,
    totalXp: current.totalXp + xpGain,
    dailyXp: (current.dailyXpDate === today ? current.dailyXp : 0) + xpGain,
    dailyXpDate: today,
    dailyMiniXp: nextDailyMiniXp,
    dailyMiniXpDate: today,
    totalStudySeconds: current.totalStudySeconds + addedDuration,
    dailyStudySeconds:
      (current.dailyXpDate === today ? current.dailyStudySeconds : 0) + addedDuration,
    dailyDiagnosticsCompleted:
      params.mode === 'diagnostic'
        ? current.dailyDiagnosticsCompleted + 1
        : current.dailyDiagnosticsCompleted,
    dailyActivityLog: {
      ...current.dailyActivityLog,
      [today]: {
        ...prevDaily,
        levelsAttempted: prevDaily.levelsAttempted + 1,
        xpEarned: (prevDaily.xpEarned || 0) + xpGain,
        studySeconds: (prevDaily.studySeconds || 0) + addedDuration,
      },
    },
  };

  const withTierAndWeekly = evaluateThreeHourAndWeeklyXp(draft, today);
  const withLimitedDiamonds = applyXpToLimitedDiamonds(withTierAndWeekly, today);
  appendOfflineActivityOutbox({
    eventType: 'session_completed',
    mode: params.mode,
    subject: 'JAMB UTME',
    topic: `${params.mode.toUpperCase()} Session`,
    elapsedSeconds: clampedDuration,
    skipStudySeconds: params.skipStudySeconds,
  });
  return saveRealUserProgress(withLimitedDiamonds);
}

/**
 * Legacy-compatible single-attempt wrapper kept for backwards compatibility.
 */
export function recordQuestionAttempt(
  subject: SubjectName | string,
  isCorrect: boolean,
  mode: 'blitz' | 'smart' | 'cbt' | 'diagnostic',
  topic?: string,
  elapsedSeconds?: number
): UserRealProgress {
  return recordStudyActivity({
    subject,
    topic,
    isCorrect,
    mode,
    elapsedSeconds,
  });
}

/**
 * Legacy-compatible level completion recorder (updated to enforce School-System XP cap & empirical rating).
 */
export function recordLevelCompletion(
  mode: 'blitz' | 'smart',
  levelId: number,
  starsEarned: number,
  levelResult?: {
    subject: SubjectName | string;
    correctCount: number;
    totalQuestions: number;
    isGeneralTest?: boolean;
  }
): UserRealProgress {
  const current = getRealUserProgress();
  const today = getTodayIsoDate();
  const { streakDays, longestStreak } = computeNextStreak(current, today);

  const isFlawless =
    levelResult !== undefined &&
    levelResult.totalQuestions > 0 &&
    levelResult.correctCount === levelResult.totalQuestions;

  const updatedSubjectStats = { ...current.subjectStats };
  if (levelResult?.subject) {
    const subj = String(levelResult.subject);
    const prevSub = updatedSubjectStats[subj] || {
      solved: 0,
      correct: 0,
      levelsAttempted: 0,
      flawlessLevels: 0,
      rating: 0,
    };
    const nextSolved = prevSub.solved + (levelResult.totalQuestions || 0);
    const nextCorrect = prevSub.correct + (levelResult.correctCount || 0);
    const beta = computeUnifiedBetaMastery({ attempted: nextSolved, correct: nextCorrect });

    updatedSubjectStats[subj] = {
      ...prevSub,
      solved: nextSolved,
      correct: nextCorrect,
      levelsAttempted: (prevSub.levelsAttempted || 0) + 1,
      flawlessLevels: (prevSub.flawlessLevels || 0) + (isFlawless ? 1 : 0),
      rating: beta.percent,
      rawAccuracy: beta.rawAccuracy ?? 0,
    };
  }

  const rawCompletionXp = isFlawless ? 15 : 10;
  const { grantedXp: completionXp, nextDailyMiniXp } = applyMiniActivityXpCap(
    current,
    rawCompletionXp,
    today
  );
  const prevDaily = current.dailyActivityLog[today] || {
    date: today,
    questionsPracticed: 0,
    correctCount: 0,
    levelsAttempted: 0,
    flawlessLevelsCleared: 0,
    subjectsPracticed: [],
    xpEarned: 0,
    studySeconds: 0,
  };

  const updatedDailyLog = {
    ...current.dailyActivityLog,
    [today]: {
      ...prevDaily,
      levelsAttempted: prevDaily.levelsAttempted + 1,
      flawlessLevelsCleared: prevDaily.flawlessLevelsCleared + (isFlawless ? 1 : 0),
      xpEarned: (prevDaily.xpEarned || 0) + completionXp,
    },
  };

  const baseDraft = evaluateThreeHourAndWeeklyXp(
    {
      ...current,
      streakDays,
      longestStreak,
      lastActiveDate: today,
      totalXp: current.totalXp + completionXp,
      dailyXp: (current.dailyXpDate === today ? current.dailyXp : 0) + completionXp,
      dailyXpDate: today,
      dailyMiniXp: nextDailyMiniXp,
      dailyMiniXpDate: today,
      subjectStats: updatedSubjectStats,
      dailyActivityLog: updatedDailyLog,
    },
    today
  );

  if (mode === 'blitz') {
    const prevStars = current.blitzStarsByLevel[levelId] || 0;
    const passedGeneral =
      current.blitzSet1GeneralTestPassed ||
      Boolean(
        levelResult?.isGeneralTest &&
          levelResult.correctCount / Math.max(1, levelResult.totalQuestions) >= 0.7
      );
    return saveRealUserProgress(
      applyXpToLimitedDiamonds(
        {
          ...baseDraft,
          blitzUnlockedLevel: Math.max(current.blitzUnlockedLevel, levelId + 1),
          blitzStarsByLevel: {
            ...current.blitzStarsByLevel,
            [levelId]: Math.max(prevStars, starsEarned),
          },
          blitzSet1GeneralTestPassed: passedGeneral,
        },
        today
      )
    );
  }

  const prevStars = current.smartStarsByLevel[levelId] || 0;
  const passedGeneral =
    current.smartSet1GeneralTestPassed ||
    Boolean(
      levelResult?.isGeneralTest &&
        levelResult.correctCount / Math.max(1, levelResult.totalQuestions) >= 0.7
    );
  return saveRealUserProgress(
    applyXpToLimitedDiamonds(
      {
        ...baseDraft,
        dailySmartLevelsCleared: current.dailySmartLevelsCleared + 1,
        smartUnlockedLevel: Math.max(current.smartUnlockedLevel, levelId + 1),
        smartStarsByLevel: {
          ...current.smartStarsByLevel,
          [levelId]: Math.max(prevStars, starsEarned),
        },
        smartSet1GeneralTestPassed: passedGeneral,
      },
      today
    )
  );
}

/**
 * 5-Day Evidence Gate:
 * SABI requires at least 5 active days of practice before unlocking official Subject Gradings
 * and the 0–400 UTME Score Estimate, ensuring projections are grounded in real multi-day evidence
 * rather than Day 1 or Day 2 sample noise.
 */
export const EVIDENCE_MIN_ACTIVE_DAYS = 5;

export interface EvidenceGateState {
  activePracticeDays: number;
  requiredPracticeDays: number;
  daysRemaining: number;
  isEvidenceUnlocked: boolean;
  progressPercent: number;
  statusLabel: string;
  promptMessage: string;
}

export interface SubjectEvidenceGateState {
  subject: string;
  attempted: number;
  activeDays: number;
  requiredAttempts: number;
  requiredDays: number;
  attemptsRemaining: number;
  daysRemaining: number;
  isSubjectReady: boolean;
}

function isSameSubjectName(a: string, b: string): boolean {
  const norm = (v: string) =>
    /^use of english$/i.test(v.trim()) ? 'english language' : v.trim().toLowerCase();
  return norm(a) === norm(b);
}

export function getActivePracticeDaysCount(progress?: UserRealProgress): number {
  const current = progress || getRealUserProgress();
  const logEntries = Object.entries(current.dailyActivityLog || {});
  const distinctActiveDates = new Set<string>();

  for (const [dateIso, entry] of logEntries) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateIso) && isQualifyingStudyDayEntry(entry)) {
      distinctActiveDates.add(dateIso);
    }
  }

  const hasAnySolved = Object.values(current.subjectStats || {}).some(
    (s) => (s?.solved || 0) > 0
  );

  return Math.max(distinctActiveDates.size, hasAnySolved ? 1 : 0);
}

export function getSubjectActiveDaysCount(
  subject: string,
  progress?: UserRealProgress
): number {
  const current = progress || getRealUserProgress();
  const stat = current.subjectStats?.[subject];
  const dates = new Set<string>();

  if (Array.isArray(stat?.activeDates)) {
    for (const d of stat.activeDates) {
      if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
        dates.add(d);
      }
    }
  }

  if (Array.isArray(stat?.recentAttempts)) {
    for (const att of stat.recentAttempts) {
      if (!att?.answeredAt) continue;
      const dt = new Date(att.answeredAt);
      if (!Number.isNaN(dt.getTime())) {
        dates.add(formatLagosDate(dt));
      }
    }
  }

  for (const [dateIso, entry] of Object.entries(current.dailyActivityLog || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) continue;
    if (!isQualifyingStudyDayEntry(entry)) continue;
    if ((entry.subjectsPracticed || []).some((s) => isSameSubjectName(s, subject))) {
      dates.add(dateIso);
    }
  }

  if (dates.size === 0 && (stat?.solved || 0) > 0) {
    return 1;
  }
  return dates.size;
}

export function getSubjectEvidenceGateState(
  subject: string,
  progress?: UserRealProgress
): SubjectEvidenceGateState {
  const current = progress || getRealUserProgress();
  const stat = current.subjectStats?.[subject];
  const attempted = Math.max(0, stat?.solved || 0);
  const activeDays = getSubjectActiveDaysCount(subject, current);
  const requiredAttempts = SUBJECT_EVIDENCE_MIN_ATTEMPTS;
  const requiredDays = SUBJECT_EVIDENCE_MIN_ACTIVE_DAYS;
  const attemptsRemaining = Math.max(0, requiredAttempts - attempted);
  const daysRemaining = Math.max(0, requiredDays - activeDays);

  return {
    subject,
    attempted,
    activeDays,
    requiredAttempts,
    requiredDays,
    attemptsRemaining,
    daysRemaining,
    isSubjectReady: attempted >= requiredAttempts && activeDays >= requiredDays,
  };
}

export function getWeightedSubjectTotals(
  subject: string,
  progress?: UserRealProgress,
  nowMs: number = Date.now()
): {
  attempted: number;
  correct: number;
  weightedAttempted: number;
  weightedCorrect: number;
} {
  const current = progress || getRealUserProgress();
  const stat = current.subjectStats?.[subject];
  const solved = Math.max(0, stat?.solved || 0);
  const correct = Math.max(0, Math.min(solved, stat?.correct || 0));

  if (solved === 0) {
    return {
      attempted: 0,
      correct: 0,
      weightedAttempted: 0,
      weightedCorrect: 0,
    };
  }

  const recent = Array.isArray(stat?.recentAttempts) ? stat.recentAttempts : [];
  if (recent.length === 0 && typeof stat?.baseWeightedAttempted !== 'number') {
    return {
      attempted: solved,
      correct,
      weightedAttempted: solved,
      weightedCorrect: correct,
    };
  }

  const baseAttempted =
    typeof stat?.baseWeightedAttempted === 'number' && Number.isFinite(stat.baseWeightedAttempted)
      ? Math.max(0, stat.baseWeightedAttempted)
      : Math.max(0, solved - recent.length);
  const baseCorrect =
    typeof stat?.baseWeightedCorrect === 'number' && Number.isFinite(stat.baseWeightedCorrect)
      ? Math.max(0, Math.min(baseAttempted, stat.baseWeightedCorrect))
      : Math.max(0, Math.min(baseAttempted, correct - recent.filter((a) => a.isCorrect).length));

  const recentAgg = aggregateWeightedAttempts(recent, nowMs);
  return {
    attempted: solved,
    correct,
    weightedAttempted: Number((baseAttempted + recentAgg.weightedAttempted).toFixed(4)),
    weightedCorrect: Number((baseCorrect + recentAgg.weightedCorrect).toFixed(4)),
  };
}

export function getEvidenceGateState(progress?: UserRealProgress): EvidenceGateState {
  const activePracticeDays = getActivePracticeDaysCount(progress);
  const requiredPracticeDays = EVIDENCE_MIN_ACTIVE_DAYS;
  const daysRemaining = Math.max(0, requiredPracticeDays - activePracticeDays);
  const isEvidenceUnlocked = activePracticeDays >= requiredPracticeDays;
  const progressPercent = Math.min(
    100,
    Math.round((activePracticeDays / requiredPracticeDays) * 100)
  );

  const statusLabel = isEvidenceUnlocked
    ? `5-Day Evidence Unlocked (${activePracticeDays} active days)`
    : activePracticeDays === 0
    ? `Day 0 of ${requiredPracticeDays} · Start Gathering Evidence`
    : `Evidence Day ${activePracticeDays} of ${requiredPracticeDays} · ${daysRemaining} more day${
        daysRemaining === 1 ? '' : 's'
      } to unlock`;

  const promptMessage = isEvidenceUnlocked
    ? `You have practised across ${activePracticeDays} active days. SABI has gathered enough real multi-day evidence to unlock your verified Subject Gradings and 0–400 UTME Score Estimate.`
    : activePracticeDays === 0
    ? `Score estimates & official subject gradings unlock after ${requiredPracticeDays} active days of using SABI. Start practising today (Day 1 of ${requiredPracticeDays}) so SABI can gather real evidence on your performance.`
    : `You are on Active Day ${activePracticeDays} of ${requiredPracticeDays}. Keep making good use of SABI for ${daysRemaining} more active day${
        daysRemaining === 1 ? '' : 's'
      } so SABI can gather solid evidence before unlocking your real Subject Gradings & 0–400 UTME Score Estimate.`;

  return {
    activePracticeDays,
    requiredPracticeDays,
    daysRemaining,
    isEvidenceUnlocked,
    progressPercent,
    statusLabel,
    promptMessage,
  };
}

