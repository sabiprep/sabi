import { Router, type Request } from 'express';
import { z } from 'zod';
import { SEED_QUESTIONS } from '../../src/data/questions';
import {
  getCuratedStarterQuestions,
  getShortSubjectLabel,
} from '../../src/data/curatedStarterQuestions';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { validateBody } from '../middleware/validate';
import { recordStudyActivity as recordServerStreakRpc } from '../gamification/service';
import {
  computeLeagueMetricsFromUsageRows,
  getCurrentIsoWeekKey,
  getIsoWeekKeyForIsoDate,
  sanitizeDisplayFirstName,
  upsertLiveUserLeaguePerformance,
} from '../gamification/leagueService';
import type {
  QuestionMediaPayload,
  QuestionMediaType,
  QuestionVariantType,
} from '../../src/types';
import {
  computePassageGroupId,
  computeQuestionContentHash,
  inferQuestionMediaType,
  isQuestionMissingRequiredMedia,
  toSubjectSlug,
} from '../../src/utils/questionFingerprinting';
import {
  CANONICAL_TOPIC_DEFINITIONS,
  normalizeTopicToken,
  resolveCanonicalTopic,
  topicsMatch,
} from '../../src/utils/topicAliasMapper';
import {
  aggregateMasteryRowsByCanonicalTopic,
  canonicalSubjectName,
  canonicalTopicKey,
  isTopicMasteryGraduated,
  isTopicMasteryWeak,
  type MasteryPolicyRow,
} from './masteryPolicy';
import { fetchUnifiedRecentQuestionIds } from './unifiedEvidence';
import { computeUnifiedBetaMastery } from '../../shared/scorePrediction';

export const LAGOS_TIMEZONE = 'Africa/Lagos';
const XP_PER_ACTIVE_MINUTE = 6;
const MAX_EVENTS_PER_SYNC = 100;

export const SCHOOL_XP_RULES = {
  dailyLoginXp: 0,
  miniActivityDailyXpCap: 15,
  threeHourStudySeconds: 10800,
  threeHourPoorXpCap: 30,
  threeHourMinXp: 50,
  threeHourMaxXp: 100,
  weeklyConsistencyXp: 50,
  weeklyConsistencyMinDays: 5,
} as const;

const DAILY_LOGIN_TOPIC_MARKER = '__daily_login__';
const STUDY_HEARTBEAT_TOPIC_MARKER = '__study_heartbeat__';
const THREE_HOUR_BONUS_TOPIC_MARKER = '__three_hour_bonus__';
const WEEKLY_CONSISTENCY_TOPIC_MARKER = '__weekly_consistency__';

export const questionReportSchema = z.strictObject({
  reason: z.enum([
    'wrong_answer',
    'broken_math',
    'missing_diagram',
    'missing_passage',
    'typo',
    'other',
  ]),
  details: z.string().trim().max(400).optional(),
});

export const activityEventSchema = z.strictObject({
  clientEventId: z.string().trim().min(4).max(120),
  eventType: z.enum(['question_attempt', 'session_completed', 'daily_login', 'study_heartbeat']),
  mode: z.enum(['blitz', 'smart', 'custom', 'cbt', 'diagnostic']).default('smart'),
  questionId: z.string().trim().max(120).optional().nullable(),
  subject: z.string().trim().min(1).max(100).default('JAMB UTME'),
  topic: z.string().trim().min(1).max(180).default('Core Syllabus'),
  selectedOption: z.enum(['A', 'B', 'C', 'D']).optional().nullable(),
  isCorrect: z.boolean().optional().nullable(),
  elapsedSeconds: z.number().int().min(0).max(7200).default(12),
  comboMultiplier: z.number().int().min(1).max(3).optional(),
  variant: z.enum(['original', 'twin1', 'twin2', 'twin3']).optional(),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
  skipStudySeconds: z.boolean().optional(),
  occurredAt: z.string().trim().max(64).optional(),
});

export const batchActivitySyncSchema = z.strictObject({
  events: z.array(activityEventSchema).min(1).max(MAX_EVENTS_PER_SYNC),
});

export type ValidatedActivityEvent = z.infer<typeof activityEventSchema>;

export interface LiveFeedQuestionDto {
  id: string;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  section?: string | null;
  passageGroupId?: string | null;
  imageUrl?: string | null;
  mediaType?: QuestionMediaType;
  mediaPayload?: QuestionMediaPayload | null;
  variant?: QuestionVariantType;
  parentQuestionId?: string | null;
  contentHash?: string | null;
  appearedYears?: number[];
  year?: number;
  difficulty?: 'easy' | 'medium' | 'hard';
  question: string;
  options: Record<'A' | 'B' | 'C' | 'D', string>;
  answer: 'A' | 'B' | 'C' | 'D';
  explanationShort: string;
  explanationFull: string;
  explanationPidgin: string;
  source: 'supabase' | 'curated' | 'seed';
}

export interface ServerDailyUsageRow {
  date: string;
  questionsPracticed: number;
  correctCount: number;
  xpEarned: number;
  studySeconds: number;
  sessionsCompleted: number;
  subjectsPracticed: string[];
}

export interface ServerActivitySummary {
  timezone: string;
  todayWat: string;
  streakDays: number;
  longestStreak: number;
  lastActivityDate: string | null;
  totalXp: number;
  dailyXp: number;
  totalStudySeconds: number;
  dailyStudySeconds: number;
  dailyActivityLog: Record<string, ServerDailyUsageRow>;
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
  source: 'supabase' | 'profile_fallback';
}

/**
 * Formats any Date/ISO timestamp as `YYYY-MM-DD` in Nigeria West Africa Time (Africa/Lagos).
 * Using a single server-authoritative timezone prevents device clock manipulation and keeps
 * Android APK and Desktop WebApp streaks aligned to midnight WAT.
 */
export function getLagosIsoDate(input?: Date | string | null): string {
  const date =
    input instanceof Date
      ? input
      : typeof input === 'string' && input.trim()
      ? new Date(input)
      : new Date();
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;

  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: LAGOS_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(safeDate);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback to UTC+1 offset arithmetic if Intl timezone data is unavailable
  }

  const watMs = safeDate.getTime() + 60 * 60 * 1000;
  const wat = new Date(watMs);
  const y = wat.getUTCFullYear();
  const m = String(wat.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wat.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Computes bounded School-System XP for an individual activity event prior to applying
 * the daily <= 15 XP mini-activity cap and 3-hour study tier evaluation.
 */
export function computeServerXpForEvent(event: ValidatedActivityEvent): {
  clampedSeconds: number;
  xpAwarded: number;
} {
  if (event.eventType === 'daily_login') {
    return {
      clampedSeconds: 0,
      xpAwarded: SCHOOL_XP_RULES.dailyLoginXp,
    };
  }

  if (event.eventType === 'study_heartbeat') {
    const clampedSeconds = Math.max(0, Math.min(300, Math.round(event.elapsedSeconds || 0)));
    return {
      clampedSeconds,
      xpAwarded: 0,
    };
  }

  if (event.eventType === 'session_completed') {
    const clampedSeconds = Math.max(0, Math.min(7200, Math.round(event.elapsedSeconds || 0)));
    if (clampedSeconds < 30) {
      return {
        clampedSeconds,
        xpAwarded: 0,
      };
    }
    const timeBonusXp = Math.min(10, Math.round((clampedSeconds / 60) * XP_PER_ACTIVE_MINUTE));
    const completionBase = event.mode === 'cbt' ? 5 : 2;
    return {
      clampedSeconds,
      xpAwarded: Math.min(SCHOOL_XP_RULES.miniActivityDailyXpCap, timeBonusXp + completionBase),
    };
  }

  const clampedSeconds = Math.max(2, Math.min(180, Math.round(event.elapsedSeconds || 12)));
  if (event.isCorrect !== true) {
    return {
      clampedSeconds,
      xpAwarded: 0,
    };
  }
  const timeXp = Math.max(1, Math.round((clampedSeconds / 60) * XP_PER_ACTIVE_MINUTE));
  const multiplier = Math.max(1, Math.min(3, Math.round(event.comboMultiplier || 1)));
  const baseAccuracyXp = 6 * multiplier;
  return {
    clampedSeconds,
    xpAwarded: Math.min(SCHOOL_XP_RULES.miniActivityDailyXpCap, baseAccuracyXp + Math.floor(timeXp / 2)),
  };
}

export function computeServerThreeHourPerformanceXp(
  studySeconds: number,
  questionsPracticed: number,
  correctCount: number
): number {
  if (studySeconds < SCHOOL_XP_RULES.threeHourStudySeconds) return 0;
  if (questionsPracticed <= 0) return 0;
  const accuracy = Math.max(0, Math.min(1, correctCount / questionsPracticed));
  if (accuracy < 0.5) {
    return Math.min(
      SCHOOL_XP_RULES.threeHourPoorXpCap,
      Math.round((accuracy / 0.5) * SCHOOL_XP_RULES.threeHourPoorXpCap)
    );
  }
  return Math.max(
    SCHOOL_XP_RULES.threeHourMinXp,
    Math.min(SCHOOL_XP_RULES.threeHourMaxXp, Math.round(50 + accuracy * 50))
  );
}

/**
 * Computes authoritative current streak and longest streak from a sorted set of
 * `YYYY-MM-DD` (Africa/Lagos) active dates.
 */
export function computeAuthoritativeStreak(
  activeDatesInput: string[],
  todayWat: string = getLagosIsoDate()
): {
  streakDays: number;
  longestStreak: number;
  lastActivityDate: string | null;
} {
  const uniqueSortedDesc = Array.from(
    new Set(activeDatesInput.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))
  ).sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));

  if (uniqueSortedDesc.length === 0) {
    return { streakDays: 0, longestStreak: 0, lastActivityDate: null };
  }

  const yesterdayWat = shiftIsoDate(todayWat, -1);
  const lastActivityDate = uniqueSortedDesc[0];
  const dateSet = new Set(uniqueSortedDesc);

  // Current streak is alive only if the student studied today (WAT) or yesterday (WAT)
  let streakDays = 0;
  if (lastActivityDate === todayWat || lastActivityDate === yesterdayWat) {
    let cursor = lastActivityDate;
    while (dateSet.has(cursor)) {
      streakDays += 1;
      cursor = shiftIsoDate(cursor, -1);
    }
  }

  // Compute longest consecutive run across recorded history
  const asc = [...uniqueSortedDesc].reverse();
  let longestStreak = 1;
  let running = 1;
  for (let i = 1; i < asc.length; i += 1) {
    if (shiftIsoDate(asc[i - 1], 1) === asc[i]) {
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 1;
    }
  }

  return {
    streakDays,
    longestStreak: Math.max(longestStreak, streakDays),
    lastActivityDate,
  };
}

export type ServerAdaptiveTwinTier = 'twin1' | 'twin2' | 'twin3';

export interface Sm2TopicMasteryInput {
  prevAttempted?: number | null;
  prevCorrect?: number | null;
  prevStreak?: number | null;
  prevEaseFactor?: number | null;
  prevIntervalDays?: number | null;
  outcomes: boolean[];
  lastAttemptAt: string;
  nowMs?: number;
}

export interface Sm2TopicMasteryResult {
  attemptedCount: number;
  correctCount: number;
  masteryScore: number;
  correctStreak: number;
  easeFactor: number;
  intervalDays: number;
  lastResult: 'correct' | 'incorrect';
  lastAttemptAt: string;
  nextReviewAt: string;
}

export function deriveTargetTwinTierFromScore(
  masteryScore: number | null | undefined,
  attemptedCount = 0
): {
  targetTier: ServerAdaptiveTwinTier;
  targetDifficulty: 'easy' | 'medium' | 'hard';
  label: 'Foundation' | 'Standard' | 'Challenge';
} {
  const safeScore = typeof masteryScore === 'number' && Number.isFinite(masteryScore) ? masteryScore : 50;
  const safeAttempts = Math.max(0, Math.floor(attemptedCount || 0));

  if (safeAttempts >= 3 && safeScore < 48) {
    return { targetTier: 'twin1', targetDifficulty: 'easy', label: 'Foundation' };
  }
  if (safeAttempts >= 5 && safeScore >= 80) {
    return { targetTier: 'twin3', targetDifficulty: 'hard', label: 'Challenge' };
  }
  return { targetTier: 'twin2', targetDifficulty: 'medium', label: 'Standard' };
}

/**
 * Computes SM-2 spaced repetition state and Bayesian-smoothed mastery for a topic.
 * Replays every attempt in chronological order so mixed batches (e.g. wrong then lucky right)
 * cannot falsely inflate `correct_streak` or double `interval_days`.
 */
export function computeSm2TopicMasteryUpdate(input: Sm2TopicMasteryInput): Sm2TopicMasteryResult {
  let attempted = Math.max(0, Math.floor(Number(input.prevAttempted || 0)));
  let correct = Math.max(0, Math.min(attempted, Math.floor(Number(input.prevCorrect || 0))));
  let streak = Math.max(0, Math.floor(Number(input.prevStreak || 0)));
  const rawEase = Number(input.prevEaseFactor);
  let ease = Number.isFinite(rawEase) && rawEase >= 1.3 && rawEase <= 2.8 ? rawEase : 2.5;
  let interval = Math.max(1, Math.min(90, Math.floor(Number(input.prevIntervalDays || 1))));
  let lastResult: 'correct' | 'incorrect' = streak > 0 ? 'correct' : 'incorrect';

  for (const isCorrect of input.outcomes) {
    attempted += 1;
    if (isCorrect) {
      correct += 1;
      ease = Math.max(1.3, Math.min(2.8, Number((ease + 0.05).toFixed(2))));
      if (streak === 0) {
        interval = 1;
      } else if (streak === 1) {
        interval = 3;
      } else {
        interval = Math.min(90, Math.max(interval + 1, Math.round(interval * ease)));
      }
      streak += 1;
      lastResult = 'correct';
    } else {
      ease = Math.max(1.3, Math.min(2.8, Number((ease - 0.2).toFixed(2))));
      streak = 0;
      interval = 1;
      lastResult = 'incorrect';
    }
  }

  // Bayesian Beta(2,2) prior aligned with SQL `submit_learning_answer` so 1/1 never claims 100% mastery
  const masteryScore = Math.round(((correct + 2) / (attempted + 4)) * 100);
  const nowMs = typeof input.nowMs === 'number' ? input.nowMs : Date.now();
  const nextReviewAt =
    lastResult === 'incorrect'
      ? new Date(nowMs).toISOString()
      : new Date(nowMs + interval * 24 * 60 * 60 * 1000).toISOString();

  return {
    attemptedCount: attempted,
    correctCount: correct,
    masteryScore,
    correctStreak: streak,
    easeFactor: ease,
    intervalDays: interval,
    lastResult,
    lastAttemptAt: input.lastAttemptAt,
    nextReviewAt,
  };
}

function normalizeSubjectNameForQuery(raw: string): string {
  const trimmed = raw.trim();
  if (/^use of english$/i.test(trimmed)) return 'English Language';
  return trimmed;
}

function normalizeAnswerLetter(raw: unknown): 'A' | 'B' | 'C' | 'D' | null {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'A' || upper === 'B' || upper === 'C' || upper === 'D') return upper;
  return null;
}

function shuffleItems<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function mapSupabaseBankRow(row: any): LiveFeedQuestionDto | null {
  const answer = normalizeAnswerLetter(row.answer);
  if (!answer || !row.question || !row.option_a || !row.option_b || !row.option_c || !row.option_d) {
    return null;
  }
  const canonicalSubject = normalizeSubjectNameForQuery(String(row.subject || 'JAMB UTME'));
  const topicLabel = String(row.topic || row.subtopic || 'Core Syllabus').trim() || 'Core Syllabus';
  const section =
    typeof row.section === 'string' && row.section.trim().length > 0 ? row.section.trim() : null;
  const imageUrl =
    typeof row.image_url === 'string' && row.image_url.trim().length > 0
      ? row.image_url.trim()
      : null;
  const mediaPayload =
    row.media_payload && typeof row.media_payload === 'object'
      ? (row.media_payload as QuestionMediaPayload)
      : null;

  if (isQuestionMissingRequiredMedia(String(row.question), imageUrl, mediaPayload)) {
    return null;
  }

  const options = {
    A: String(row.option_a),
    B: String(row.option_b),
    C: String(row.option_c),
    D: String(row.option_d),
  };
  const year = typeof row.year === 'number' ? row.year : undefined;
  const subjectSlug = String(row.subject_slug || toSubjectSlug(canonicalSubject));
  const variant: QuestionVariantType =
    row.variant_type === 'twin1' ||
    row.variant_type === 'twin2' ||
    row.variant_type === 'twin3'
      ? row.variant_type
      : 'original';
  const contentHash =
    (typeof row.content_hash === 'string' && row.content_hash.trim()) ||
    computeQuestionContentHash(canonicalSubject, String(row.question), options);
  const passageGroupId =
    (typeof row.passage_group_id === 'string' && row.passage_group_id.trim()) ||
    computePassageGroupId(subjectSlug, year, section);
  const appearedYears = Array.isArray(row.appeared_years)
    ? row.appeared_years.filter((y: unknown) => typeof y === 'number' && Number.isInteger(y))
    : year
    ? [year]
    : [];

  const explanationShort =
    String(row.explanation_short || '').trim() ||
    `Option ${answer} is correct based on the official JAMB ${canonicalSubject} syllabus.`;
  const explanationFull = String(row.explanation || '').trim() || explanationShort;
  const explanationPidgin =
    String(row.explanation_pidgin || '').trim() ||
    `Na Option ${answer} be the correct answer for dis ${canonicalSubject} (${topicLabel}) question. ${explanationShort}`;

  return {
    id: String(row.id),
    subjectCanonical: canonicalSubject,
    subjectLabel: getShortSubjectLabel(canonicalSubject),
    topicLabel,
    section,
    passageGroupId,
    imageUrl,
    mediaType: inferQuestionMediaType({
      image_url: imageUrl,
      media_type: row.media_type,
      media_payload: mediaPayload,
    }),
    mediaPayload,
    variant,
    parentQuestionId:
      typeof row.parent_question_id === 'string' && row.parent_question_id.trim()
        ? row.parent_question_id.trim()
        : null,
    contentHash,
    appearedYears,
    year,
    difficulty:
      row.difficulty === 'easy' || row.difficulty === 'medium' || row.difficulty === 'hard'
        ? row.difficulty
        : 'medium',
    question: String(row.question),
    options,
    answer,
    explanationShort,
    explanationFull,
    explanationPidgin,
    source: 'supabase',
  };
}

function getAuthenticatedUserId(req: Request): string | null {
  return (req as AuthenticatedRequest).user?.id || null;
}

async function buildAuthoritativeSummaryForUser(userId: string): Promise<ServerActivitySummary> {
  const todayWat = getLagosIsoDate();

  const [usageRes, masteryRes, streakRes] = await Promise.all([
    supabaseAdmin
      .from('student_daily_usage')
      .select(
        'activity_date, questions_practiced, correct_count, xp_earned, study_seconds, sessions_completed, subjects_practiced'
      )
      .eq('user_id', userId)
      .order('activity_date', { ascending: false })
      .limit(90),
    supabaseAdmin
      .from('student_topic_mastery')
      .select('subject, topic, attempted_count, correct_count, mastery_score, last_attempt_at, last_result, correct_streak, interval_days, ease_factor, next_review_at')
      .eq('user_id', userId)
      .limit(500),
    supabaseAdmin
      .from('student_streak_state')
      .select('current_streak, longest_streak, last_activity_date')
      .eq('user_id', userId)
      .maybeSingle(),
  ]);

  if (usageRes.error) {
    // Graceful fallback if Stage 3 migration hasn't been applied on this environment yet
    return {
      timezone: LAGOS_TIMEZONE,
      todayWat,
      streakDays: Number(streakRes.data?.current_streak || 0),
      longestStreak: Number(streakRes.data?.longest_streak || 0),
      lastActivityDate: streakRes.data?.last_activity_date || null,
      totalXp: 0,
      dailyXp: 0,
      totalStudySeconds: 0,
      dailyStudySeconds: 0,
      dailyActivityLog: {},
      subjectStats: {},
      topicStats: {},
      source: 'profile_fallback',
    };
  }

  const usageRows = usageRes.data || [];
  const dailyActivityLog: Record<string, ServerDailyUsageRow> = {};
  const activeDates: string[] = [];
  let totalXp = 0;
  let dailyXp = 0;
  let totalStudySeconds = 0;
  let dailyStudySeconds = 0;

  for (const row of usageRows) {
    const dateKey = String(row.activity_date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    const questionsPracticed = Number(row.questions_practiced || 0);
    const correctCount = Number(row.correct_count || 0);
    const xpEarned = Number(row.xp_earned || 0);
    const studySeconds = Number(row.study_seconds || 0);
    const sessionsCompleted = Number(row.sessions_completed || 0);
    const subjectsPracticed = Array.isArray(row.subjects_practiced)
      ? row.subjects_practiced.map(String)
      : [];

    dailyActivityLog[dateKey] = {
      date: dateKey,
      questionsPracticed,
      correctCount,
      xpEarned,
      studySeconds,
      sessionsCompleted,
      subjectsPracticed,
    };

    // Login-only days (only +10 XP without questions/sessions/active study) never qualify for streaks
    if (questionsPracticed > 0 || studySeconds >= 60 || sessionsCompleted > 0) {
      activeDates.push(dateKey);
    }

    totalXp += xpEarned;
    totalStudySeconds += studySeconds;
    if (dateKey === todayWat) {
      dailyXp = xpEarned;
      dailyStudySeconds = studySeconds;
    }
  }

  const computedStreak = computeAuthoritativeStreak(activeDates, todayWat);
  const rpcCurrent = Number(streakRes.data?.current_streak || 0);
  const rpcLongest = Number(streakRes.data?.longest_streak || 0);

  const subjectStats: Record<string, { solved: number; correct: number; rating: number }> = {};
  const topicStats: ServerActivitySummary['topicStats'] = {};
  const aggregatedMastery = aggregateMasteryRowsByCanonicalTopic(
    (masteryRes.data || []) as MasteryPolicyRow[]
  );

  for (const m of aggregatedMastery) {
    const subj = canonicalSubjectName(String(m.subject || 'JAMB UTME'));
    const topic = String(m.topic || 'Core Syllabus').trim() || 'Core Syllabus';
    const solved = Number(m.attempted_count || 0);
    const correct = Number(m.correct_count || 0);
    if (solved <= 0) continue;

    if (!subjectStats[subj]) {
      subjectStats[subj] = { solved: 0, correct: 0, rating: 0 };
    }
    subjectStats[subj].solved += solved;
    subjectStats[subj].correct += correct;
    subjectStats[subj].rating = computeUnifiedBetaMastery({
      attempted: subjectStats[subj].solved,
      correct: subjectStats[subj].correct,
    }).percent;

    if (!topicStats[subj]) topicStats[subj] = {};
    const lastAttemptAt = String(m.last_attempt_at || new Date().toISOString());
    const streak = Number(m.correct_streak || 0);
    const intervalDays = Number(m.interval_days || 1);
    const easeFactor = Number(m.ease_factor || 2.3);
    const graduatedAt = isTopicMasteryGraduated(m) ? lastAttemptAt : null;
    topicStats[subj][topic] = {
      solved,
      correct,
      lastPracticedAt: lastAttemptAt,
      ...(m.last_result === 'incorrect' ? { lastMissedAt: lastAttemptAt } : {}),
      correctStreak: streak,
      intervalDays,
      easeFactor,
      nextReviewAt: m.next_review_at || null,
      graduatedAt,
    };
  }

  return {
    timezone: LAGOS_TIMEZONE,
    todayWat,
    streakDays: Math.max(computedStreak.streakDays, rpcCurrent),
    longestStreak: Math.max(computedStreak.longestStreak, rpcLongest),
    lastActivityDate: computedStreak.lastActivityDate || streakRes.data?.last_activity_date || null,
    totalXp,
    dailyXp,
    totalStudySeconds,
    dailyStudySeconds,
    dailyActivityLog,
    subjectStats,
    topicStats,
    source: 'supabase',
  };
}

/**
 * Automatically synchronizes the user's real performance into both the live cross-user
 * league registry and Supabase `student_league_standings` whenever activity is synced
 * or summarized, so real users are always synced for the league by their performance.
 */
async function syncUserLeagueStandingFromSummary(params: {
  userId: string;
  email?: string | null;
  summary: ServerActivitySummary;
  fallbackEvents?: ValidatedActivityEvent[];
}): Promise<void> {
  const { userId, email, summary, fallbackEvents = [] } = params;

  let subjectSolved = 0;
  let subjectCorrect = 0;
  for (const stat of Object.values(summary.subjectStats || {})) {
    subjectSolved += Math.max(0, Number(stat?.solved || 0));
    subjectCorrect += Math.max(0, Number(stat?.correct || 0));
  }

  let dailySolved = 0;
  let dailyCorrect = 0;
  let dailySessions = 0;
  for (const row of Object.values(summary.dailyActivityLog || {})) {
    dailySolved += Math.max(0, Number(row?.questionsPracticed || 0));
    dailyCorrect += Math.max(0, Number(row?.correctCount || 0));
    dailySessions += Math.max(0, Number(row?.sessionsCompleted || 0));
  }

  let eventXp = 0;
  let eventSolved = 0;
  let eventCorrect = 0;
  let eventSessions = 0;
  for (const ev of fallbackEvents) {
    const { xpAwarded } = computeServerXpForEvent(ev);
    eventXp += xpAwarded;
    if (ev.eventType === 'question_attempt') {
      eventSolved += 1;
      if (ev.isCorrect) eventCorrect += 1;
    } else if (ev.eventType === 'session_completed') {
      eventSessions += 1;
    }
  }

  const totalXp = Math.max(summary.totalXp || 0, eventXp);
  const questionsSolved = Math.max(subjectSolved, dailySolved, eventSolved);
  const sessionsCompleted = Math.max(dailySessions, eventSessions);
  const correctCount =
    questionsSolved === subjectSolved && subjectSolved > 0
      ? subjectCorrect
      : questionsSolved === dailySolved && dailySolved > 0
      ? dailyCorrect
      : eventCorrect;
  const accuracyPercent =
    questionsSolved > 0
      ? Math.max(0, Math.min(100, Math.round((correctCount / questionsSolved) * 100)))
      : 0;

  if (totalXp <= 0 && questionsSolved <= 0 && sessionsCompleted <= 0) {
    return;
  }

  let displayName = sanitizeDisplayFirstName(email ? email.split('@')[0] : 'Scholar');
  try {
    const profileRes = await Promise.resolve(
      supabaseAdmin.from('profiles').select('full_name').eq('id', userId).maybeSingle()
    ).catch(() => ({ data: null, error: null }));
    if (profileRes?.data?.full_name) {
      displayName = sanitizeDisplayFirstName(profileRes.data.full_name);
    }
  } catch {
    // Keep email-derived first name
  }

  const leagueMetrics = computeLeagueMetricsFromUsageRows(
    Object.values(summary.dailyActivityLog || {}).map((row) => ({
      activityDate: row.date,
      questionsPracticed: row.questionsPracticed,
      correctCount: row.correctCount,
      studySeconds: row.studySeconds,
      sessionsCompleted: row.sessionsCompleted,
    })),
    summary.todayWat || getLagosIsoDate()
  );

  const liveRecord = upsertLiveUserLeaguePerformance({
    userId,
    displayName,
    totalXp,
    weeklyXp: totalXp,
    streakDays: Math.max(0, summary.streakDays || 0),
    questionsSolved,
    correctCount,
    sessionsCompleted: Math.max(sessionsCompleted, leagueMetrics.totalSessionsCompleted),
    accuracyPercent,
    consistentWeeks: leagueMetrics.consistentWeeks,
    activeDaysCount: leagueMetrics.activeDaysCount || (questionsSolved > 0 ? 1 : 0),
    daysSinceLastActive: leagueMetrics.daysSinceLastActive,
  });

  if (!liveRecord) return;

  try {
    await Promise.resolve(
      supabaseAdmin.from('student_league_standings').upsert(
        {
          user_id: userId,
          display_name: liveRecord.displayName,
          avatar_color: liveRecord.avatarColor,
          league_tier: liveRecord.leagueTier,
          previous_tier: liveRecord.previousTier,
          movement: liveRecord.movement,
          league_score: liveRecord.leagueScore,
          correct_count: liveRecord.correctCount,
          accuracy_percent: liveRecord.accuracyPercent,
          sessions_completed: liveRecord.sessionsCompleted,
          active_days_count: liveRecord.activeDaysCount,
          consistent_weeks: liveRecord.consistentWeeks,
          weekly_xp: liveRecord.weeklyXp,
          total_xp: liveRecord.xp,
          streak_days: liveRecord.streakDays,
          questions_solved: liveRecord.questionsSolved,
          week_key: getCurrentIsoWeekKey(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      )
    ).catch(() => {});
  } catch {
    // Non-blocking: liveCrossUserLeagueRegistry already holds the authoritative update
  }
}

/**
 * Registers Stage 3 live Question Bank delivery & Authoritative Activity Sync endpoints
 * onto the existing `/api/learning` router.
 */
export function registerStage3LearningRoutes(router: Router): void {
  /**
   * GET /api/learning/question-feed
   * Serves real published JAMB questions from Supabase `question_bank` prioritized by
   * the student's weak topics in `student_topic_mastery`, with seamless verified catalog
   * backfill when a subject needs more rows so practice never stalls.
   */
  router.get('/question-feed', requireAuth, async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const rawSubjects =
      typeof req.query.subjects === 'string'
        ? req.query.subjects
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 4)
        : [];
    const focusSubject =
      typeof req.query.focus === 'string' && req.query.focus.trim()
        ? req.query.focus.trim().slice(0, 80)
        : rawSubjects[0] || '';
    const scope = req.query.scope === 'single' ? 'single' : 'merged';
    const rawLimit = req.query.limit === undefined ? 30 : Number(req.query.limit);
    const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(80, rawLimit)) : 30;
    const rawYear = req.query.year !== undefined ? Number(req.query.year) : undefined;
    const yearFilter =
      rawYear !== undefined && Number.isInteger(rawYear) && rawYear >= 1978 && rawYear <= 2100
        ? rawYear
        : undefined;
    const difficultyFilter =
      req.query.difficulty === 'easy' ||
      req.query.difficulty === 'medium' ||
      req.query.difficulty === 'hard'
        ? req.query.difficulty
        : undefined;
    const requestedTargetTier: ServerAdaptiveTwinTier | undefined =
      req.query.targetTier === 'twin1' ||
      req.query.targetTier === 'twin2' ||
      req.query.targetTier === 'twin3'
        ? req.query.targetTier
        : undefined;
    const requestedTopic =
      typeof req.query.topic === 'string' && req.query.topic.trim()
        ? req.query.topic.trim().slice(0, 120)
        : undefined;
    const topicLock =
      Boolean(requestedTopic) &&
      (req.query.topicLock === '1' || req.query.topicLock === 'true');
    const poolFilter =
      req.query.pool === 'original' || req.query.pool === 'twin'
        ? req.query.pool
        : 'all';
    const rawExcludeIds =
      typeof req.query.excludeIds === 'string'
        ? req.query.excludeIds
            .split(',')
            .map((s) => s.trim())
            .filter((s) => s.length > 0 && s.length <= 120 && /^[a-zA-Z0-9_.:-]+$/.test(s))
            .slice(0, 100)
        : [];

    const targetSubjects =
      (scope === 'single' || topicLock) && focusSubject
        ? [focusSubject]
        : rawSubjects.length > 0
        ? rawSubjects
        : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

    // Match both "English Language" and "Use of English" in Supabase question_bank
    const dbSubjects = Array.from(
      new Set(
        targetSubjects.flatMap((s) =>
          /^english language$/i.test(s)
            ? ['English Language', 'Use of English']
            : /^use of english$/i.test(s)
            ? ['Use of English', 'English Language']
            : [s]
        )
      )
    );
    const dbSubjectsLower = new Set(dbSubjects.map((s) => s.toLowerCase()));

    const buildTopicSearchTerms = (topicQuery: string): string[] => {
      const slug = toSubjectSlug(focusSubject || targetSubjects[0] || '');
      const canonical = resolveCanonicalTopic(focusSubject || targetSubjects[0] || '', topicQuery);
      const defs = CANONICAL_TOPIC_DEFINITIONS[slug] || [];
      const matchedDef = defs.find(
        (d) => normalizeTopicToken(d.canonicalTopic) === normalizeTopicToken(canonical)
      );
      const rawTerms = [
        topicQuery,
        canonical,
        ...(matchedDef ? matchedDef.aliases.slice(0, 3) : []),
        ...(matchedDef ? matchedDef.keywords.slice(0, 4) : []),
      ];
      const stopWords = new Set(['and', 'the', 'of', 'in', 'core', 'syllabus']);
      return Array.from(
        new Set(
          rawTerms.flatMap((entry) => {
            const sanitized = String(entry || '')
              .replace(/[^a-zA-Z0-9\s-]/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
            if (!sanitized || sanitized.length < 3 || stopWords.has(sanitized.toLowerCase())) {
              return [];
            }
            return [sanitized];
          })
        )
      ).slice(0, 8);
    };

    const topicSearchTerms =
      topicLock && requestedTopic ? buildTopicSearchTerms(requestedTopic) : [];
    const topicOrFilter =
      topicSearchTerms.length > 0
        ? [
            ...topicSearchTerms.flatMap((term) => [
              `topic.ilike.%${term}%`,
              `subtopic.ilike.%${term}%`,
            ]),
            ...topicSearchTerms.slice(0, 3).map((term) => `question.ilike.%${term}%`),
          ].join(',')
        : null;

    const supabaseQuestions: LiveFeedQuestionDto[] = [];
    const weakTopicsSet = new Set<string>();
    const dueTopicsSet = new Set<string>();
    let weakTopicsCanonicalCount = 0;
    let dueTopicsCanonicalCount = 0;
    const previouslyAttemptedIds = new Set<string>(rawExcludeIds);
    let poolFallbackUsed = false;
    let inferredTargetTier: ServerAdaptiveTwinTier = requestedTargetTier || 'twin2';
    let adaptiveReason = requestedTargetTier
      ? 'client_target_tier'
      : 'default_standard_calibration';

    try {
      const v2Columns =
        'id, subject, subject_slug, topic, subtopic, year, variant_type, parent_question_id, section, passage_group_id, image_url, media_type, media_payload, difficulty, question, option_a, option_b, option_c, option_d, answer, explanation, explanation_short, explanation_pidgin, content_hash, appeared_years, flag_count';
      const v1Columns =
        'id, subject, topic, subtopic, year, difficulty, question, option_a, option_b, option_c, option_d, answer, explanation, explanation_short';

      // 1. Hydrate authoritative topic mastery + unified recently-answered IDs across BOTH
      // `student_activity_events` and `learning_session_items` before fetching the question pool.
      const [masteryRes, unifiedRecentIds] = await Promise.all([
        Promise.resolve(
          supabaseAdmin
            .from('student_topic_mastery')
            .select(
              'subject, topic, attempted_count, correct_count, mastery_score, correct_streak, interval_days, last_result, next_review_at'
            )
            .eq('user_id', userId)
            .limit(250)
        ).catch(() => ({ data: null, error: null })),
        fetchUnifiedRecentQuestionIds(supabaseAdmin, userId, 1500),
      ]);

      for (const recentId of unifiedRecentIds) {
        previouslyAttemptedIds.add(recentId);
      }

      if (!masteryRes.error && Array.isArray(masteryRes.data)) {
        const nowMs = Date.now();
        let focusAttempted = 0;
        let focusCorrect = 0;
        let focusScoreSum = 0;
        let focusScoreCount = 0;
        const aggregatedMastery = aggregateMasteryRowsByCanonicalTopic(
          masteryRes.data as MasteryPolicyRow[]
        );

        for (const m of aggregatedMastery) {
          const score = Number(m.mastery_score ?? 50);
          const attempts = Number(m.attempted_count ?? 0);
          const correct = Number(m.correct_count ?? 0);
          if (m.topic && isTopicMasteryWeak(m)) {
            weakTopicsSet.add(m.canonicalKey);
            weakTopicsSet.add(String(m.topic).toLowerCase());
            weakTopicsCanonicalCount += 1;
          }
          if (m.topic && m.next_review_at && Date.parse(String(m.next_review_at)) <= nowMs) {
            dueTopicsSet.add(m.canonicalKey);
            dueTopicsSet.add(String(m.topic).toLowerCase());
            dueTopicsCanonicalCount += 1;
          }
          if (dbSubjectsLower.has(canonicalSubjectName(String(m.subject || '')).toLowerCase())) {
            focusAttempted += attempts;
            focusCorrect += correct;
            focusScoreSum += score;
            focusScoreCount += 1;
          }
        }

        if (!requestedTargetTier) {
          if (difficultyFilter) {
            inferredTargetTier =
              difficultyFilter === 'easy'
                ? 'twin1'
                : difficultyFilter === 'hard'
                ? 'twin3'
                : 'twin2';
            adaptiveReason = 'explicit_difficulty_filter';
          } else if (focusAttempted > 0) {
            const empiricalPct = Math.round((focusCorrect / Math.max(1, focusAttempted)) * 100);
            const derived = deriveTargetTwinTierFromScore(empiricalPct, focusAttempted);
            inferredTargetTier = derived.targetTier;
            adaptiveReason = `server_mastery_${derived.label.toLowerCase()}`;
          } else if (focusScoreCount > 0) {
            const avgScore = Math.round(focusScoreSum / focusScoreCount);
            const derived = deriveTargetTwinTierFromScore(avgScore, 5);
            inferredTargetTier = derived.targetTier;
            adaptiveReason = `server_topic_mastery_${derived.label.toLowerCase()}`;
          }
        }
      }

      // 2. Prefer server-side `fetch_unseen_question_feed` Postgres RPC (Stage 3 migration) so
      // unseen rows across large question banks are selected directly in SQL without heap-order starvation.
      let bankRes: { data: any[] | null; error: { message?: string } | null } = {
        data: null,
        error: null,
      };
      let loadedFromRpc = false;

      if (typeof (supabaseAdmin as any).rpc === 'function') {
        try {
          const rpcRes = await supabaseAdmin.rpc('fetch_unseen_question_feed', {
            p_user_id: userId,
            p_subjects: dbSubjects,
            p_pool: poolFilter,
            p_year: yearFilter ?? null,
            p_difficulty: difficultyFilter && !requestedTargetTier ? difficultyFilter : null,
            p_target_tier: inferredTargetTier,
            p_topic_terms: topicLock && topicSearchTerms.length > 0 ? topicSearchTerms : null,
            p_exclude_ids: rawExcludeIds,
            p_limit: topicLock ? 320 : 240,
          });
          if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
            bankRes = { data: rpcRes.data, error: null };
            loadedFromRpc = true;
          }
        } catch {
          // Fall back cleanly to PostgREST query below if RPC is not yet deployed or mocked
        }
      }

      const safePostgrestExcludeIds = Array.from(previouslyAttemptedIds)
        .filter((id) => id.length > 0 && id.length <= 120 && /^[a-zA-Z0-9_.:-]+$/.test(id))
        .slice(0, 150);

      const buildV2Query = (
        overridePool: 'original' | 'twin' | 'all',
        opts?: { rangeFrom?: number; rangeTo?: number; excludeSeen?: boolean }
      ) => {
        let q: any = supabaseAdmin
          .from('question_bank')
          .select(v2Columns)
          .eq('status', 'published')
          .lt('flag_count', 3)
          .in('subject', dbSubjects);
        if (overridePool === 'original') q = q.eq('variant_type', 'original');
        else if (overridePool === 'twin') q = q.in('variant_type', ['twin1', 'twin2', 'twin3']);
        if (yearFilter) q = q.eq('year', yearFilter);
        if (difficultyFilter && !requestedTargetTier) q = q.ilike('difficulty', difficultyFilter);
        if (topicOrFilter && typeof q.or === 'function') {
          q = q.or(topicOrFilter);
        }
        if (
          opts?.excludeSeen &&
          !topicLock &&
          safePostgrestExcludeIds.length > 0 &&
          typeof q.not === 'function'
        ) {
          q = q.not('id', 'in', `(${safePostgrestExcludeIds.join(',')})`);
        }
        if (
          typeof opts?.rangeFrom === 'number' &&
          typeof opts?.rangeTo === 'number' &&
          typeof q.range === 'function'
        ) {
          return q.range(opts.rangeFrom, opts.rangeTo);
        }
        return q.limit(topicLock ? 400 : 600);
      };

      if (!loadedFromRpc) {
        const v2BankRes = await buildV2Query(poolFilter, { excludeSeen: true });
        bankRes = v2BankRes;

        // If unseen-filtered query returned fewer rows than requested, also pull a broader window
        // (and one overflow page when range() is available) so repeat-review fallback still works.
        if (
          !bankRes.error &&
          Array.isArray(bankRes.data) &&
          bankRes.data.length < limit &&
          safePostgrestExcludeIds.length > 0 &&
          !topicLock
        ) {
          const fallbackUnfiltered = await buildV2Query(poolFilter, { excludeSeen: false });
          if (!fallbackUnfiltered.error && Array.isArray(fallbackUnfiltered.data)) {
            const seenRowIds = new Set(bankRes.data.map((r: any) => String(r.id)));
            const mergedRows = [...bankRes.data];
            for (const row of fallbackUnfiltered.data) {
              if (!seenRowIds.has(String(row.id))) {
                seenRowIds.add(String(row.id));
                mergedRows.push(row);
              }
            }
            bankRes = { data: mergedRows, error: null };
          }
        } else if (
          !bankRes.error &&
          Array.isArray(bankRes.data) &&
          bankRes.data.length >= 240 &&
          bankRes.data.every((r: any) => previouslyAttemptedIds.has(String(r.id)))
        ) {
          const secondPage = await buildV2Query(poolFilter, {
            rangeFrom: 600,
            rangeTo: 1199,
            excludeSeen: false,
          });
          if (!secondPage.error && Array.isArray(secondPage.data) && secondPage.data.length > 0) {
            bankRes = { data: [...bankRes.data, ...secondPage.data], error: null };
          }
        }
      }

      if (bankRes.error && /column|schema cache/i.test(bankRes.error.message || '')) {
        // Graceful fallback if Question Bank v2 migration has not been applied on this environment yet
        let fallbackQ = supabaseAdmin
          .from('question_bank')
          .select(v1Columns)
          .eq('status', 'published')
          .in('subject', dbSubjects);
        if (yearFilter) fallbackQ = fallbackQ.eq('year', yearFilter);
        if (difficultyFilter && !requestedTargetTier) fallbackQ = fallbackQ.ilike('difficulty', difficultyFilter);
        if (topicOrFilter && typeof (fallbackQ as any).or === 'function') {
          fallbackQ = (fallbackQ as any).or(topicOrFilter);
        }
        bankRes = await fallbackQ.limit(topicLock ? 400 : 600);
      } else if (
        !bankRes.error &&
        poolFilter === 'twin' &&
        (!Array.isArray(bankRes.data) || bankRes.data.length < Math.min(limit, 10))
      ) {
        // Transparent fallback to originals if twin variants have not yet been generated for these subjects
        const fallbackAllRes = await buildV2Query('original');
        if (!fallbackAllRes.error && Array.isArray(fallbackAllRes.data)) {
          poolFallbackUsed = true;
          bankRes = {
            data: [...(bankRes.data || []), ...fallbackAllRes.data],
            error: null,
          };
        }
      }

      if (!bankRes.error && Array.isArray(bankRes.data)) {
        for (const row of bankRes.data) {
          const mapped = mapSupabaseBankRow(row);
          if (!mapped) continue;
          if (!dbSubjectsLower.has(mapped.subjectCanonical.toLowerCase())) {
            continue;
          }
          if (
            topicLock &&
            requestedTopic &&
            !topicsMatch(mapped.subjectCanonical, mapped.topicLabel, requestedTopic, mapped.question)
          ) {
            continue;
          }
          supabaseQuestions.push(mapped);
        }
      }
    } catch {
      // Keep practice flowing smoothly via verified catalog below
    }

    const effectiveTargetDifficulty: 'easy' | 'medium' | 'hard' =
      inferredTargetTier === 'twin1'
        ? 'easy'
        : inferredTargetTier === 'twin3'
        ? 'hard'
        : 'medium';

    // Partition Supabase results:
    // Priority topic (requestedTopic) -> SM-2 due review -> weak topic -> rest,
    // preferring exact adaptive twin tier -> target difficulty -> adjacent twins -> originals.
    const isTwinItem = (q: LiveFeedQuestionDto) =>
      q.variant === 'twin1' || q.variant === 'twin2' || q.variant === 'twin3';
    const isUnseen = (q: LiveFeedQuestionDto) => !previouslyAttemptedIds.has(q.id);

    const getTopicMatchRank = (q: LiveFeedQuestionDto): number => {
      if (requestedTopic && topicsMatch(q.subjectCanonical, q.topicLabel, requestedTopic, q.question)) {
        return 0;
      }
      const cKey = canonicalTopicKey(q.subjectCanonical, q.topicLabel);
      const t = q.topicLabel.toLowerCase();
      if (dueTopicsSet.has(cKey) || dueTopicsSet.has(t)) return 1;
      if (weakTopicsSet.has(cKey) || weakTopicsSet.has(t)) return 2;
      return 3;
    };

    const getTierFitRank = (q: LiveFeedQuestionDto): number => {
      if (poolFilter === 'original') {
        return q.difficulty === effectiveTargetDifficulty ? 0 : 1;
      }
      if (q.variant === inferredTargetTier) return 0;
      if (isTwinItem(q) && q.difficulty === effectiveTargetDifficulty) return 1;
      if (isTwinItem(q)) return 2;
      if (q.difficulty === effectiveTargetDifficulty) return 3;
      return 4;
    };

    const orderBucket = (list: LiveFeedQuestionDto[]) => {
      const shuffled = shuffleItems(list);
      return shuffled.sort((a, b) => {
        const topicDiff = getTopicMatchRank(a) - getTopicMatchRank(b);
        if (topicDiff !== 0) return topicDiff;
        return getTierFitRank(a) - getTierFitRank(b);
      });
    };

    const unseenLive = supabaseQuestions.filter(isUnseen);
    const seenLive = supabaseQuestions.filter((q) => !isUnseen(q));
    const prioritizedLive = [...orderBucket(unseenLive), ...orderBucket(seenLive)];

    const seenIds = new Set<string>();
    const seenHashes = new Set<string>();
    const combined: LiveFeedQuestionDto[] = [];
    const pushDeduped = (q: LiveFeedQuestionDto) => {
      if (combined.length >= limit) return;
      if (seenIds.has(q.id)) return;
      if (q.contentHash && seenHashes.has(q.contentHash)) return;
      seenIds.add(q.id);
      if (q.contentHash) seenHashes.add(q.contentHash);
      combined.push(q);
    };

    for (const q of prioritizedLive) {
      if (combined.length >= limit) break;
      pushDeduped(q);
    }

    // Seamless verified catalog backfill if Supabase question_bank has fewer rows than requested
    if (combined.length < limit) {
      const subjectLowerSet = new Set(targetSubjects.map((s) => s.toLowerCase()));
      const curatedBackfill: LiveFeedQuestionDto[] = getCuratedStarterQuestions()
        .filter((q) => {
          if (!subjectLowerSet.has(q.subjectCanonical.toLowerCase())) return false;
          if (
            topicLock &&
            requestedTopic &&
            !topicsMatch(q.subjectCanonical, q.topicLabel, requestedTopic, q.question)
          ) {
            return false;
          }
          return true;
        })
        .map((q) => ({
          ...q,
          variant: q.variant || 'twin2',
          contentHash: computeQuestionContentHash(q.subjectCanonical, q.question, q.options),
          appearedYears: q.year ? [q.year] : [],
          source: 'curated' as const,
        }));
      const seedBackfill: LiveFeedQuestionDto[] = SEED_QUESTIONS.filter((q) => {
        if (!subjectLowerSet.has(q.subject.toLowerCase())) return false;
        if (yearFilter && q.year !== yearFilter) return false;
        if (difficultyFilter && !requestedTargetTier && q.difficulty !== difficultyFilter) return false;
        if (poolFilter === 'original' && q.variant && q.variant !== 'original') return false;
        if (isQuestionMissingRequiredMedia(q.question, q.image_url, q.media_payload)) return false;
        if (
          topicLock &&
          requestedTopic &&
          !topicsMatch(q.subject, q.subtopic || q.topic, requestedTopic, q.question)
        ) {
          return false;
        }
        return true;
      }).map((q) => ({
        id: q.id,
        subjectCanonical: q.subject,
        subjectLabel: getShortSubjectLabel(q.subject),
        topicLabel: q.subtopic || q.topic || 'Core Syllabus',
        section: q.section || null,
        passageGroupId: q.passage_group_id || null,
        imageUrl: q.image_url || null,
        mediaType: q.media_type || (q.image_url ? 'image' : 'none'),
        mediaPayload: q.media_payload || null,
        variant: q.variant || 'original',
        parentQuestionId: q.parent_question_id || null,
        contentHash:
          q.content_hash || computeQuestionContentHash(q.subject, q.question, q.options),
        appearedYears: q.appeared_years || (q.year ? [q.year] : []),
        year: q.year,
        difficulty: q.difficulty,
        question: q.question,
        options: q.options,
        answer: q.answer,
        explanationShort:
          q.explanation_short ||
          `Option ${q.answer} is correct based on the official JAMB ${q.subject} syllabus.`,
        explanationFull: q.explanation || q.explanation_short || '',
        explanationPidgin:
          q.explanation_pidgin ||
          `Na Option ${q.answer} be the correct answer for dis ${q.subject} question.`,
        source: 'seed' as const,
      }));

      const allBackfill = [...curatedBackfill, ...seedBackfill];
      const unseenBackfill = allBackfill.filter(isUnseen);
      const seenBackfill = allBackfill.filter((q) => !isUnseen(q));

      for (const item of [...orderBucket(unseenBackfill), ...orderBucket(seenBackfill)]) {
        if (combined.length >= limit) break;
        pushDeduped(item);
      }
    }

    const supabaseCount = combined.filter((q) => q.source === 'supabase').length;
    res.set('Cache-Control', 'no-store');
    return res.json({
      source: supabaseCount > 0 ? 'supabase' : 'verified_catalog',
      poolFallbackUsed,
      supabaseCount,
      total: combined.length,
      adaptiveMeta: {
        targetTier: inferredTargetTier,
        targetDifficulty: effectiveTargetDifficulty,
        reason: adaptiveReason,
        dueTopicsCount: dueTopicsCanonicalCount,
        weakTopicsCount: weakTopicsCanonicalCount,
        requestedTopic: requestedTopic || null,
        topicLock,
      },
      questions: combined,
    });
  });

  /**
   * POST /api/learning/activity/sync
   * Authoritative, idempotent batch sync endpoint for Android APK & Desktop WebApp.
   * Replays offline-queued attempts & sessions, enforces server-side WAT streak and
   * anti-cheat XP caps, updates `student_daily_usage` and `student_topic_mastery`,
   * and returns the authoritative cross-device summary.
   */
  router.post(
    '/activity/sync',
    requireAuth,
    validateBody(batchActivitySyncSchema),
    async (req, res) => {
      const userId = getAuthenticatedUserId(req);
      if (!userId) return res.status(401).json({ error: 'Authentication required.' });

      const { events } = req.body as z.infer<typeof batchActivitySyncSchema>;
      const syncedEventIds: string[] = [];

      // Deduplicate within the incoming payload by clientEventId
      const uniqueEventsMap = new Map<string, ValidatedActivityEvent>();
      for (const ev of events) {
        if (!uniqueEventsMap.has(ev.clientEventId)) {
          uniqueEventsMap.set(ev.clientEventId, ev);
        }
      }
      const uniqueEvents = Array.from(uniqueEventsMap.values());
      const clientIds = uniqueEvents.map((e) => e.clientEventId);

      try {
        // 1. Check which clientEventIds were already persisted (strict idempotency)
        const { data: existingRows, error: existingErr } = await supabaseAdmin
          .from('student_activity_events')
          .select('client_event_id')
          .eq('user_id', userId)
          .in('client_event_id', clientIds);

        if (existingErr) {
          // If the new migration hasn't been applied yet, still update streak RPC safely
          try {
            await recordServerStreakRpc(supabaseAdmin, userId, LAGOS_TIMEZONE);
          } catch {
            // ignore
          }
          const fallbackSummary = await buildAuthoritativeSummaryForUser(userId);
          return res.status(200).json({
            status: 'fallback_local',
            syncedEventIds: [],
            summary: fallbackSummary,
          });
        }

        const alreadyStored = new Set(
          (existingRows || []).map((r: any) => String(r.client_event_id))
        );
        for (const id of alreadyStored) {
          syncedEventIds.push(id);
        }

        const freshEvents = uniqueEvents.filter((e) => !alreadyStored.has(e.clientEventId));

        if (freshEvents.length > 0) {
          const batchDateSet = new Set<string>();
          const normalizedBatch = freshEvents.map((ev) => {
            const occurredIso =
              ev.occurredAt && !Number.isNaN(new Date(ev.occurredAt).getTime())
                ? new Date(ev.occurredAt).toISOString()
                : new Date().toISOString();
            const activityDateWat = getLagosIsoDate(occurredIso);
            batchDateSet.add(activityDateWat);
            return { ev, occurredIso, activityDateWat };
          });
          const affectedDates = Array.from(batchDateSet);

          const [existingDailyRes, priorEventsRes, recentUsageRes] = await Promise.all([
            Promise.resolve(
              supabaseAdmin
                .from('student_daily_usage')
                .select(
                  'activity_date, questions_practiced, correct_count, xp_earned, study_seconds, sessions_completed, subjects_practiced'
                )
                .eq('user_id', userId)
                .in('activity_date', affectedDates)
            ).catch(() => ({ data: null, error: null })),
            Promise.resolve(
              supabaseAdmin
                .from('student_activity_events')
                .select('activity_date_wat, event_type, topic, xp_awarded, client_event_id')
                .eq('user_id', userId)
                .in('activity_date_wat', affectedDates)
            ).catch(() => ({ data: null, error: null })),
            Promise.resolve(
              supabaseAdmin
                .from('student_daily_usage')
                .select('activity_date, questions_practiced, study_seconds, sessions_completed')
                .eq('user_id', userId)
                .order('activity_date', { ascending: false })
                .limit(45)
            ).catch(() => ({ data: null, error: null })),
          ]);

          const existingByDate = new Map<string, any>(
            ((existingDailyRes.data || []) as any[]).map((r: any) => [
              String(r.activity_date).slice(0, 10),
              r,
            ])
          );

          const loginClaimedDates = new Set<string>();
          const miniXpUsedByDate = new Map<string, number>();
          const threeHourClaimedByDate = new Map<string, number>();
          const weeklyClaimedWeeks = new Set<string>();

          for (const pe of priorEventsRes.data || []) {
            const dKey = String(pe.activity_date_wat || '').slice(0, 10);
            const topic = String(pe.topic || '');
            const ceid = String(pe.client_event_id || '');
            const xp = Math.max(0, Number(pe.xp_awarded || 0));
            if (topic === DAILY_LOGIN_TOPIC_MARKER || ceid.startsWith('daily_login-')) {
              loginClaimedDates.add(dKey);
            } else if (topic === THREE_HOUR_BONUS_TOPIC_MARKER || ceid.startsWith('3h_tier-')) {
              threeHourClaimedByDate.set(dKey, (threeHourClaimedByDate.get(dKey) || 0) + xp);
            } else if (
              topic === WEEKLY_CONSISTENCY_TOPIC_MARKER ||
              ceid.startsWith('weekly_consistency-')
            ) {
              if (dKey) weeklyClaimedWeeks.add(getIsoWeekKeyForIsoDate(dKey));
            } else if (topic !== STUDY_HEARTBEAT_TOPIC_MARKER) {
              miniXpUsedByDate.set(dKey, (miniXpUsedByDate.get(dKey) || 0) + xp);
            }
          }

          // Fallback baseline if historical events table wasn't returned by a mock/read
          for (const dateKey of affectedDates) {
            if (!miniXpUsedByDate.has(dateKey)) {
              const prevRow = existingByDate.get(dateKey);
              if (prevRow) {
                const prevXp = Math.max(0, Number(prevRow.xp_earned || 0));
                const prevStudy = Math.max(0, Number(prevRow.study_seconds || 0));
                if (prevStudy >= SCHOOL_XP_RULES.threeHourStudySeconds && !threeHourClaimedByDate.has(dateKey)) {
                  const inferred3h = computeServerThreeHourPerformanceXp(
                    prevStudy,
                    Number(prevRow.questions_practiced || 0),
                    Number(prevRow.correct_count || 0)
                  );
                  threeHourClaimedByDate.set(dateKey, inferred3h);
                }
                if (prevXp > 0 && (Number(prevRow.questions_practiced || 0) > 0 || Number(prevRow.sessions_completed || 0) > 0)) {
                  miniXpUsedByDate.set(
                    dateKey,
                    Math.min(SCHOOL_XP_RULES.miniActivityDailyXpCap, prevXp)
                  );
                }
              }
            }
          }

          const deltasByDate = new Map<
            string,
            {
              questionsPracticed: number;
              correctCount: number;
              xpEarned: number;
              studySeconds: number;
              sessionsCompleted: number;
              subjects: Set<string>;
              hasQualifyingWork: boolean;
            }
          >();

          const topicDeltas = new Map<
            string,
            {
              subject: string;
              topic: string;
              outcomes: Array<{ isCorrect: boolean; occurredAt: string }>;
              lastAttemptAt: string;
            }
          >();

          const eventInsertRows: Array<{
            user_id: string;
            client_event_id: string;
            event_type: 'question_attempt' | 'session_completed';
            mode: ValidatedActivityEvent['mode'];
            question_id: string | null;
            subject: string;
            topic: string;
            selected_option: 'A' | 'B' | 'C' | 'D' | null;
            is_correct: boolean | null;
            elapsed_seconds: number;
            xp_awarded: number;
            activity_date_wat: string;
            occurred_at: string;
          }> = [];

          for (const { ev, occurredIso, activityDateWat } of normalizedBatch) {
            const { clampedSeconds, xpAwarded: rawXp } = computeServerXpForEvent(ev);
            const bucket = deltasByDate.get(activityDateWat) || {
              questionsPracticed: 0,
              correctCount: 0,
              xpEarned: 0,
              studySeconds: 0,
              sessionsCompleted: 0,
              subjects: new Set<string>(),
              hasQualifyingWork: false,
            };

            let grantedXp = 0;
            let addedStudySeconds = ev.skipStudySeconds ? 0 : clampedSeconds;
            let dbEventType: 'question_attempt' | 'session_completed' = 'session_completed';
            let dbTopic = ev.topic || 'Core Syllabus';
            const normalizedSubj = normalizeSubjectNameForQuery(ev.subject || 'JAMB UTME');

            if (ev.eventType === 'daily_login') {
              addedStudySeconds = 0;
              dbTopic = DAILY_LOGIN_TOPIC_MARKER;
              grantedXp = 0;
              loginClaimedDates.add(activityDateWat);
            } else if (ev.eventType === 'study_heartbeat') {
              dbTopic = STUDY_HEARTBEAT_TOPIC_MARKER;
              grantedXp = 0;
              addedStudySeconds = clampedSeconds;
              const prevStudy = Number(existingByDate.get(activityDateWat)?.study_seconds || 0);
              if (prevStudy + bucket.studySeconds + addedStudySeconds >= 60) {
                bucket.hasQualifyingWork = true;
              }
            } else if (ev.eventType === 'question_attempt') {
              dbEventType = 'question_attempt';
              if (rawXp > 0) {
                const usedMini = miniXpUsedByDate.get(activityDateWat) || 0;
                const remaining = Math.max(0, SCHOOL_XP_RULES.miniActivityDailyXpCap - usedMini);
                grantedXp = Math.min(remaining, rawXp);
                miniXpUsedByDate.set(activityDateWat, usedMini + grantedXp);
              } else {
                grantedXp = 0;
              }
              bucket.questionsPracticed += 1;
              if (ev.isCorrect) bucket.correctCount += 1;
              if (ev.subject) bucket.subjects.add(normalizedSubj);
              bucket.hasQualifyingWork = true;

              const tKey = canonicalTopicKey(normalizedSubj, dbTopic);
              const tBucket = topicDeltas.get(tKey) || {
                subject: normalizedSubj,
                topic: dbTopic,
                outcomes: [],
                lastAttemptAt: occurredIso,
              };
              tBucket.outcomes.push({
                isCorrect: Boolean(ev.isCorrect),
                occurredAt: occurredIso,
              });
              if (occurredIso > tBucket.lastAttemptAt) {
                tBucket.lastAttemptAt = occurredIso;
              }
              topicDeltas.set(tKey, tBucket);
            } else {
              // Regular session_completed
              const usedMini = miniXpUsedByDate.get(activityDateWat) || 0;
              const remaining = Math.max(0, SCHOOL_XP_RULES.miniActivityDailyXpCap - usedMini);
              grantedXp = Math.min(remaining, rawXp);
              miniXpUsedByDate.set(activityDateWat, usedMini + grantedXp);
              bucket.sessionsCompleted += 1;
              if (ev.subject) bucket.subjects.add(normalizedSubj);
              bucket.hasQualifyingWork = true;
            }

            bucket.xpEarned += grantedXp;
            bucket.studySeconds += addedStudySeconds;
            deltasByDate.set(activityDateWat, bucket);

            eventInsertRows.push({
              user_id: userId,
              client_event_id: ev.clientEventId,
              event_type: dbEventType,
              mode: ev.mode,
              question_id: ev.questionId || null,
              subject: normalizedSubj,
              topic: dbTopic,
              selected_option: ev.selectedOption || null,
              is_correct: typeof ev.isCorrect === 'boolean' ? ev.isCorrect : null,
              elapsed_seconds: addedStudySeconds,
              xp_awarded: grantedXp,
              activity_date_wat: activityDateWat,
              occurred_at: occurredIso,
            });
          }

          // Evaluate 3-Hour Performance Tier XP top-ups per affected WAT day
          for (const dateKey of affectedDates) {
            const prev = existingByDate.get(dateKey);
            const delta = deltasByDate.get(dateKey)!;
            const totalStudy = Number(prev?.study_seconds || 0) + delta.studySeconds;
            const totalQ = Number(prev?.questions_practiced || 0) + delta.questionsPracticed;
            const totalC = Number(prev?.correct_count || 0) + delta.correctCount;

            if (totalStudy >= 60 || totalQ > 0 || Number(prev?.sessions_completed || 0) + delta.sessionsCompleted > 0) {
              delta.hasQualifyingWork = true;
            }

            const target3h = computeServerThreeHourPerformanceXp(totalStudy, totalQ, totalC);
            const prev3h = threeHourClaimedByDate.get(dateKey) || 0;
            const bonus3h = Math.max(0, target3h - prev3h);
            if (bonus3h > 0) {
              delta.xpEarned += bonus3h;
              threeHourClaimedByDate.set(dateKey, prev3h + bonus3h);
              eventInsertRows.push({
                user_id: userId,
                client_event_id: `3h_tier-${dateKey}-${prev3h + bonus3h}`,
                event_type: 'session_completed',
                mode: 'smart',
                question_id: null,
                subject: 'JAMB UTME',
                topic: THREE_HOUR_BONUS_TOPIC_MARKER,
                selected_option: null,
                is_correct: null,
                elapsed_seconds: 0,
                xp_awarded: bonus3h,
                activity_date_wat: dateKey,
                occurred_at: new Date().toISOString(),
              });
            }
          }

          // Evaluate Weekly Consistency Bonus (+50 XP once per ISO week at >= 5 qualifying study days)
          const qualifyingDatesByWeek = new Map<string, Set<string>>();
          for (const r of recentUsageRes.data || []) {
            const dKey = String(r.activity_date || '').slice(0, 10);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dKey)) continue;
            if (
              Number(r.questions_practiced || 0) > 0 ||
              Number(r.study_seconds || 0) >= 60 ||
              Number(r.sessions_completed || 0) > 0
            ) {
              const wk = getIsoWeekKeyForIsoDate(dKey);
              const set = qualifyingDatesByWeek.get(wk) || new Set<string>();
              set.add(dKey);
              qualifyingDatesByWeek.set(wk, set);
            }
          }
          for (const dateKey of affectedDates) {
            const prev = existingByDate.get(dateKey);
            const delta = deltasByDate.get(dateKey)!;
            const totalQ = Number(prev?.questions_practiced || 0) + delta.questionsPracticed;
            const totalS = Number(prev?.study_seconds || 0) + delta.studySeconds;
            const totalSess = Number(prev?.sessions_completed || 0) + delta.sessionsCompleted;
            if (totalQ > 0 || totalS >= 60 || totalSess > 0) {
              const wk = getIsoWeekKeyForIsoDate(dateKey);
              const set = qualifyingDatesByWeek.get(wk) || new Set<string>();
              set.add(dateKey);
              qualifyingDatesByWeek.set(wk, set);

              if (
                set.size >= SCHOOL_XP_RULES.weeklyConsistencyMinDays &&
                !weeklyClaimedWeeks.has(wk)
              ) {
                weeklyClaimedWeeks.add(wk);
                delta.xpEarned += SCHOOL_XP_RULES.weeklyConsistencyXp;
                eventInsertRows.push({
                  user_id: userId,
                  client_event_id: `weekly_consistency-${wk}`,
                  event_type: 'session_completed',
                  mode: 'smart',
                  question_id: null,
                  subject: 'JAMB UTME',
                  topic: WEEKLY_CONSISTENCY_TOPIC_MARKER,
                  selected_option: null,
                  is_correct: null,
                  elapsed_seconds: 0,
                  xp_awarded: SCHOOL_XP_RULES.weeklyConsistencyXp,
                  activity_date_wat: dateKey,
                  occurred_at: new Date().toISOString(),
                });
              }
            }
          }

          // 1. Build Africa/Lagos (`student_daily_usage`) rollups and SM-2 (`student_topic_mastery`) updates
          // BEFORE committing `student_activity_events` so partial failures never strand `client_event_id`
          // in the idempotency ledger without its daily usage and topic mastery projections.
          const dailyUpserts = affectedDates.map((dateKey) => {
            const prev = existingByDate.get(dateKey);
            const delta = deltasByDate.get(dateKey)!;
            const mergedSubjects = Array.from(
              new Set([
                ...(Array.isArray(prev?.subjects_practiced) ? prev.subjects_practiced : []),
                ...Array.from(delta.subjects),
              ])
            );
            return {
              user_id: userId,
              activity_date: dateKey,
              questions_practiced: Number(prev?.questions_practiced || 0) + delta.questionsPracticed,
              correct_count: Number(prev?.correct_count || 0) + delta.correctCount,
              xp_earned: Number(prev?.xp_earned || 0) + delta.xpEarned,
              study_seconds: Number(prev?.study_seconds || 0) + delta.studySeconds,
              sessions_completed: Number(prev?.sessions_completed || 0) + delta.sessionsCompleted,
              subjects_practiced: mergedSubjects,
              updated_at: new Date().toISOString(),
            };
          });

          let masteryUpserts: Array<Record<string, unknown>> = [];
          if (topicDeltas.size > 0) {
            const { data: existingMastery } = await supabaseAdmin
              .from('student_topic_mastery')
              .select('subject, topic, attempted_count, correct_count, mastery_score, correct_streak, ease_factor, interval_days, last_attempt_at, last_result, next_review_at')
              .eq('user_id', userId);

            const aggregatedExisting = aggregateMasteryRowsByCanonicalTopic(
              (existingMastery || []) as MasteryPolicyRow[]
            );
            const masteryMap = new Map(
              aggregatedExisting.map((m) => [m.canonicalKey, m])
            );

            masteryUpserts = Array.from(topicDeltas.entries()).map(([canonKey, delta]) => {
              const prev = masteryMap.get(canonKey);
              const orderedOutcomes = [...delta.outcomes]
                .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
                .map((o) => o.isCorrect);
              const sm2 = computeSm2TopicMasteryUpdate({
                prevAttempted: prev?.attempted_count,
                prevCorrect: prev?.correct_count,
                prevStreak: prev?.correct_streak,
                prevEaseFactor: prev?.ease_factor,
                prevIntervalDays: prev?.interval_days,
                outcomes: orderedOutcomes,
                lastAttemptAt: delta.lastAttemptAt,
              });

              // Reuse existing stored (subject, topic) key when a canonical alias already exists
              // so alias variants converge into a single row; otherwise preserve incoming label.
              return {
                user_id: userId,
                subject: prev?.subject ? String(prev.subject) : delta.subject,
                topic: prev?.topic ? String(prev.topic) : delta.topic,
                attempted_count: sm2.attemptedCount,
                correct_count: sm2.correctCount,
                mastery_score: sm2.masteryScore,
                correct_streak: sm2.correctStreak,
                ease_factor: sm2.easeFactor,
                interval_days: sm2.intervalDays,
                last_result: sm2.lastResult,
                last_attempt_at: sm2.lastAttemptAt,
                next_review_at: sm2.nextReviewAt,
                updated_at: new Date().toISOString(),
              };
            });
          }

          // 2. Attempt single-transaction Postgres RPC (`sync_student_activity_batch`) first;
          // fall back to projection-first ordered PostgREST writes when running against
          // unmigrated databases or PostgREST unit-test mocks.
          let committedViaAtomicRpc = false;
          if (typeof (supabaseAdmin as any).rpc === 'function') {
            try {
              const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc(
                'sync_student_activity_batch',
                {
                  p_user_id: userId,
                  p_events: eventInsertRows,
                  p_daily_upserts: dailyUpserts,
                  p_mastery_upserts: masteryUpserts,
                }
              );
              if (rpcErr) {
                const msg = String(rpcErr.message || '');
                const isMissingRpc =
                  /could not find the function|function(?:\s+.*)?\s+does not exist|schema cache|PGRST202/i.test(
                    msg
                  );
                if (!isMissingRpc) {
                  return res.status(503).json({
                    error:
                      'Could not atomically persist activity batch right now. Events remain queued on your device.',
                    code: 'ACTIVITY_SYNC_RETRY',
                  });
                }
              } else if (
                rpcData &&
                typeof rpcData === 'object' &&
                (rpcData as Record<string, unknown>).atomic_sync === true
              ) {
                committedViaAtomicRpc = true;
              }
            } catch {
              // Fall back to ordered projection-first PostgREST writes below
            }
          }

          if (!committedViaAtomicRpc) {
            if (dailyUpserts.length > 0) {
              const { error: dailyErr } = await supabaseAdmin
                .from('student_daily_usage')
                .upsert(dailyUpserts, { onConflict: 'user_id,activity_date' });

              if (dailyErr) {
                return res.status(503).json({
                  error:
                    'Could not persist daily study usage right now. Events remain queued on your device.',
                  code: 'ACTIVITY_SYNC_RETRY',
                });
              }
            }

            if (masteryUpserts.length > 0) {
              const { error: masteryErr } = await supabaseAdmin
                .from('student_topic_mastery')
                .upsert(masteryUpserts, { onConflict: 'user_id,subject,topic' });

              if (masteryErr) {
                return res.status(503).json({
                  error:
                    'Could not persist topic mastery updates right now. Events remain queued on your device.',
                  code: 'ACTIVITY_SYNC_RETRY',
                });
              }
            }

            const { error: insertErr } = await supabaseAdmin
              .from('student_activity_events')
              .upsert(eventInsertRows, {
                onConflict: 'user_id,client_event_id',
                ignoreDuplicates: true,
              });

            if (insertErr) {
              return res.status(503).json({
                error:
                  'Could not persist activity events right now. They remain queued on your device.',
                code: 'ACTIVITY_SYNC_RETRY',
              });
            }
          }

          for (const ev of freshEvents) {
            syncedEventIds.push(ev.clientEventId);
          }

          // 4. Advance server-side daily streak RPC in Africa/Lagos timezone ONLY on qualifying study days
          const anyQualifyingStudy = Array.from(deltasByDate.values()).some(
            (d) => d.hasQualifyingWork
          );
          if (anyQualifyingStudy) {
            try {
              await recordServerStreakRpc(supabaseAdmin, userId, LAGOS_TIMEZONE);
            } catch {
              // Summary also derives streak deterministically from student_daily_usage
            }
          }

          // 5. Enqueue a non-blocking signal outbox event so background adaptive workers
          // (`signalWorker.ts`) also process Smart Practice / Blitz / CBT attempts.
          const freshQuestionAttempts = freshEvents.filter(
            (ev) => ev.eventType === 'question_attempt'
          );
          if (freshQuestionAttempts.length > 0) {
            try {
              const outboxTable = supabaseAdmin.from('signal_processing_outbox') as any;
              if (outboxTable && typeof outboxTable.upsert === 'function') {
                await Promise.resolve(
                  outboxTable.upsert(
                    {
                      user_id: userId,
                      event_kind: 'learning_event_received',
                      idempotency_key: `activity-sync:${userId}:${freshQuestionAttempts[0].clientEventId}`,
                      payload: {
                        source: 'activity_sync',
                        learning_event_id: freshQuestionAttempts[0].clientEventId,
                        attempts_count: freshQuestionAttempts.length,
                        subjects: Array.from(
                          new Set(
                            freshQuestionAttempts.map((e) =>
                              canonicalSubjectName(e.subject || 'JAMB UTME')
                            )
                          )
                        ),
                      },
                      processing_status: 'pending',
                    },
                    { onConflict: 'idempotency_key', ignoreDuplicates: true }
                  )
                ).catch(() => {});
              }
            } catch {
              // Non-blocking: signal outbox table is optional in minimal mock environments
            }
          }
        }

        const summary = await buildAuthoritativeSummaryForUser(userId);
        const authUser = (req as AuthenticatedRequest).user;
        await syncUserLeagueStandingFromSummary({
          userId,
          email: authUser?.email,
          summary,
          fallbackEvents: uniqueEvents,
        });
        res.set('Cache-Control', 'no-store');
        return res.status(200).json({
          status: 'synced',
          syncedEventIds: Array.from(new Set(syncedEventIds)),
          freshCount: freshEvents.length,
          summary,
        });
      } catch (err) {
        console.error(
          '[SABI] Activity sync error:',
          err instanceof Error ? err.message : 'unknown_error'
        );
        return res.status(503).json({
          error: 'Activity sync is temporarily unavailable. Your progress stays safely queued on-device.',
          code: 'ACTIVITY_SYNC_RETRY',
        });
      }
    }
  );

  /**
   * GET /api/learning/activity/summary
   * Hydrates the authenticated student's authoritative cross-device streak, XP,
   * Nigeria-time daily usage calendar, and subject/topic mastery from Supabase.
   */
  router.get('/activity/summary', requireAuth, async (req, res) => {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    try {
      const summary = await buildAuthoritativeSummaryForUser(userId);
      const authUser = (req as AuthenticatedRequest).user;
      await syncUserLeagueStandingFromSummary({
        userId,
        email: authUser?.email,
        summary,
      });
      res.set('Cache-Control', 'no-store');
      return res.json(summary);
    } catch {
      return res.status(503).json({
        error: 'Could not load your study activity summary right now.',
        code: 'ACTIVITY_SUMMARY_UNAVAILABLE',
      });
    }
  });

  /**
   * POST /api/learning/questions/:questionId/report
   * Records a student-submitted broken question report (wrong answer, broken math,
   * missing diagram/passage, typo) in Supabase `question_reports`, updates
   * `question_bank.flag_count`, and auto-quarantines heavily flagged questions (>= 3 unique reports).
   */
  router.post(
    '/questions/:questionId/report',
    requireAuth,
    validateBody(questionReportSchema),
    async (req, res) => {
      const userId = getAuthenticatedUserId(req);
      if (!userId) return res.status(401).json({ error: 'Authentication required.' });

      const rawQuestionId = String(req.params.questionId || '').trim();
      if (!rawQuestionId || rawQuestionId.length > 120 || !/^[A-Za-z0-9._:-]+$/.test(rawQuestionId)) {
        return res.status(400).json({ error: 'Invalid question identifier.' });
      }

      const { reason, details } = req.body as z.infer<typeof questionReportSchema>;

      try {
        const { data, error } = await supabaseAdmin.rpc('report_question_issue', {
          p_question_id: rawQuestionId,
          p_user_id: userId,
          p_reason: reason,
          p_details: details || null,
        });

        if (!error && data) {
          const payload = typeof data === 'object' ? (data as Record<string, any>) : {};
          return res.status(201).json({
            status: 'recorded',
            questionId: rawQuestionId,
            flagCount: Number(payload.flag_count || 1),
            quarantined: Boolean(payload.quarantined),
            alreadyReported: Boolean(payload.already_reported),
            message: Boolean(payload.quarantined)
              ? 'Thanks! This question has been quarantined for SABI content review.'
              : 'Question flagged for SABI content review. Thank you!',
          });
        }

        // Graceful fallback if migration RPC isn't applied on this environment yet
        if (error && /function|does not exist|schema cache/i.test(error.message || '')) {
          return res.status(202).json({
            status: 'queued_for_review',
            questionId: rawQuestionId,
            flagCount: 1,
            quarantined: false,
            alreadyReported: false,
            message: 'Report received! Our team will review this question shortly.',
          });
        }

        return res.status(503).json({
          error: 'Could not save your question report right now. Please try again.',
        });
      } catch {
        return res.status(503).json({
          error: 'Could not save your question report right now. Please try again.',
        });
      }
    }
  );
}
