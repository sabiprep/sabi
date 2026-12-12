import {
  CURRENT_LEAGUE_SEASON_KEY,
  LEAGUE_ROLLING_WINDOW_DAYS,
  LEAGUE_SCORE_WEIGHTS,
  LEAGUE_THRESHOLDS,
  PLACED_LEAGUE_TIERS,
  computeRolling14dLeagueScore,
  normalizeSharedLeagueTier,
  resolveLeagueInactivityState,
  resolveQuestionVariantScoreWeight,
  resolveSharedAuthoritativeLeagueTier,
  type LeagueInactivityStatus,
  type Rolling14dLeagueScoreInput,
  type SharedLeagueMovement,
  type SharedLeagueTier,
  type SharedPlacedLeagueTier,
} from '../../shared/leagueScoring';

export type ServerLeagueTier = SharedLeagueTier;
export type PlacedLeagueTier = SharedPlacedLeagueTier;
export type LeagueMovement = SharedLeagueMovement;

export {
  CURRENT_LEAGUE_SEASON_KEY,
  LEAGUE_ROLLING_WINDOW_DAYS,
  LEAGUE_SCORE_WEIGHTS,
  LEAGUE_THRESHOLDS,
  PLACED_LEAGUE_TIERS,
  resolveLeagueInactivityState,
  resolveQuestionVariantScoreWeight,
  type LeagueInactivityStatus,
};

export interface LeagueStandingEntry {
  userId: string;
  displayName: string;
  initial: string;
  avatarColor: string;
  leagueTier: PlacedLeagueTier;
  leagueScore: number;
  xp: number;
  rolling14dXp: number;
  rolling14dSolved: number;
  rolling14dCorrect: number;
  rolling14dAccuracy: number;
  difficultyWeightedCorrect: number;
  rolling14dActiveDays: number;
  rolling14dCbtMocks: number;
  streakDays: number;
  questionsSolved: number;
  correctCount: number;
  sessionsCompleted: number;
  accuracyPercent: number;
  consistentWeeks: number;
  activeDaysCount: number;
  daysSinceLastActive: number;
  inactivityStatus: LeagueInactivityStatus;
  decayMultiplier: number;
  rank: number;
  zone: 'promote' | 'safe' | 'demote';
  isCurrentUser: boolean;
}

export interface RawLeagueStandingRow {
  userId: string;
  displayName: string;
  avatarColor: string;
  leagueTier: PlacedLeagueTier;
  leagueScore?: number;
  xp: number;
  rolling14dXp?: number;
  rolling14dSolved?: number;
  rolling14dCorrect?: number;
  rolling14dAccuracy?: number;
  difficultyWeightedCorrect?: number;
  rolling14dActiveDays?: number;
  rolling14dCbtMocks?: number;
  streakDays: number;
  questionsSolved?: number;
  correctCount?: number;
  sessionsCompleted?: number;
  accuracyPercent?: number;
  consistentWeeks?: number;
  activeDaysCount?: number;
  daysSinceLastActive?: number;
  inactivityStatus?: LeagueInactivityStatus;
  decayMultiplier?: number;
  lastActiveDate?: string | null;
}

export interface LiveUserLeagueRecord {
  seasonKey: string;
  userId: string;
  displayName: string;
  avatarColor: string;
  leagueTier: PlacedLeagueTier;
  previousTier: ServerLeagueTier;
  movement: LeagueMovement;
  leagueScore: number;
  xp: number;
  weeklyXp: number;
  rolling14dXp: number;
  rolling14dSolved: number;
  rolling14dCorrect: number;
  rolling14dAccuracy: number;
  difficultyWeightedCorrect: number;
  rolling14dActiveDays: number;
  rolling14dCbtMocks: number;
  streakDays: number;
  questionsSolved: number;
  correctCount: number;
  sessionsCompleted: number;
  accuracyPercent: number;
  consistentWeeks: number;
  activeDaysCount: number;
  daysSinceLastActive: number;
  inactivityStatus: LeagueInactivityStatus;
  decayMultiplier: number;
  lastActiveDate: string | null;
  weekKey: string;
  updatedAt: string;
}

const PEER_AVATAR_PALETTE = [
  '#2563EB',
  '#059669',
  '#EA580C',
  '#0D9488',
  '#D97706',
  '#4F46E5',
] as const;

export function normalizeLeagueTier(raw?: string | null): ServerLeagueTier {
  return normalizeSharedLeagueTier(raw);
}

export function normalizePlacedLeagueTier(raw?: string | null): PlacedLeagueTier | null {
  const normalized = normalizeLeagueTier(raw);
  return normalized === 'unranked' ? null : normalized;
}

/**
 * Computes the Rolling 14-Day Verified Performance-Weighted League Score.
 */
export function computePerformanceWeightedLeagueScore(
  params: Rolling14dLeagueScoreInput
): number {
  return computeRolling14dLeagueScore(params);
}

export function pickAvatarColorForUser(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i += 1) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return PEER_AVATAR_PALETTE[hash % PEER_AVATAR_PALETTE.length];
}

export function getIsoWeekKeyForIsoDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getCurrentIsoWeekKey(now = new Date()): string {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function diffIsoDaysUtc(todayIso: string, pastIso: string): number {
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const [py, pm, pd] = pastIso.split('-').map(Number);
  const todayMs = Date.UTC(ty || 2026, (tm || 1) - 1, td || 1);
  const pastMs = Date.UTC(py || 2026, (pm || 1) - 1, pd || 1);
  return Math.max(0, Math.floor((todayMs - pastMs) / 86_400_000));
}

export function computeLeagueMetricsFromUsageRows(
  rows: Array<{
    activityDate: string;
    questionsPracticed?: number;
    correctCount?: number;
    xpEarned?: number;
    studySeconds?: number;
    sessionsCompleted?: number;
  }>,
  todayWat: string
): {
  consistentWeeks: number;
  activeDaysThisWeek: number;
  activeDaysCount: number;
  daysSinceLastActive: number;
  lastActiveDate: string | null;
  totalSolved: number;
  totalCorrect: number;
  totalXp: number;
  totalSessionsCompleted: number;
  accuracyPercent: number;
  rolling14dXp: number;
  rolling14dSolved: number;
  rolling14dCorrect: number;
  rolling14dAccuracy: number;
  rolling14dActiveDays: number;
  rolling14dSessionsCompleted: number;
} {
  const weekDates = new Map<string, Set<string>>();
  const activeDates = new Set<string>();
  const rollingActiveDates = new Set<string>();
  let latestActiveDate: string | null = null;
  let totalSolved = 0;
  let totalCorrect = 0;
  let totalXp = 0;
  let totalSessionsCompleted = 0;

  let rolling14dXp = 0;
  let rolling14dSolved = 0;
  let rolling14dCorrect = 0;
  let rolling14dSessionsCompleted = 0;

  for (const row of rows) {
    const dateKey = String(row.activityDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    const solved = Math.max(0, Number(row.questionsPracticed || 0));
    const correct = Math.max(0, Math.min(solved, Number(row.correctCount || 0)));
    const xpEarned = Math.max(0, Number(row.xpEarned || 0));
    const studySecs = Math.max(0, Number(row.studySeconds || 0));
    const sessions = Math.max(0, Number(row.sessionsCompleted || 0));

    totalSolved += solved;
    totalCorrect += correct;
    totalXp += xpEarned;
    totalSessionsCompleted += sessions;

    const inRolling14d =
      /^\d{4}-\d{2}-\d{2}$/.test(todayWat) &&
      dateKey <= todayWat &&
      diffIsoDaysUtc(todayWat, dateKey) < LEAGUE_ROLLING_WINDOW_DAYS;

    if (inRolling14d) {
      rolling14dXp += xpEarned;
      rolling14dSolved += solved;
      rolling14dCorrect += correct;
      rolling14dSessionsCompleted += sessions;
    }

    // Login-only days (0 questions, < 60s study, 0 sessions) never count toward consistency or active streak
    if (solved > 0 || studySecs >= 60 || sessions > 0) {
      activeDates.add(dateKey);
      if (inRolling14d) {
        rollingActiveDates.add(dateKey);
      }
      const wk = getIsoWeekKeyForIsoDate(dateKey);
      const set = weekDates.get(wk) || new Set<string>();
      set.add(dateKey);
      weekDates.set(wk, set);
      if (!latestActiveDate || dateKey > latestActiveDate) {
        latestActiveDate = dateKey;
      }
    }
  }

  let consistentWeeks = 0;
  for (const dates of weekDates.values()) {
    if (dates.size >= 5) consistentWeeks += 1;
  }

  const currentWk = getIsoWeekKeyForIsoDate(todayWat);
  const activeDaysThisWeek = weekDates.get(currentWk)?.size || 0;

  let daysSinceLastActive = 0;
  if (latestActiveDate && /^\d{4}-\d{2}-\d{2}$/.test(todayWat)) {
    daysSinceLastActive = diffIsoDaysUtc(todayWat, latestActiveDate);
  }

  const accuracyPercent =
    totalSolved > 0 ? Math.max(0, Math.min(100, Math.round((totalCorrect / totalSolved) * 100))) : 0;
  const rolling14dAccuracy =
    rolling14dSolved > 0
      ? Math.max(0, Math.min(100, Math.round((rolling14dCorrect / rolling14dSolved) * 100)))
      : 0;

  return {
    consistentWeeks,
    activeDaysThisWeek,
    activeDaysCount: activeDates.size,
    daysSinceLastActive,
    lastActiveDate: latestActiveDate,
    totalSolved,
    totalCorrect,
    totalXp,
    totalSessionsCompleted,
    accuracyPercent,
    rolling14dXp,
    rolling14dSolved,
    rolling14dCorrect,
    rolling14dAccuracy,
    rolling14dActiveDays: Math.min(LEAGUE_ROLLING_WINDOW_DAYS, rollingActiveDates.size),
    rolling14dSessionsCompleted,
  };
}

export interface Rolling14dEventSignals {
  rolling14dSolved: number;
  rolling14dCorrect: number;
  rolling14dAccuracy: number;
  difficultyWeightedCorrect: number;
  rolling14dCbtMocks: number;
  rolling14dEventXp: number;
}

/**
 * Computes difficulty-weighted answers (`twin1`=0.85, `twin2`/orig=1.0, `twin3`=1.2)
 * and CBT mock completion counts strictly within the Rolling 14-Day window.
 */
export function computeRolling14dEventSignals(
  events: Array<{
    event_type?: string | null;
    mode?: string | null;
    is_correct?: boolean | null;
    variant?: string | null;
    difficulty?: string | null;
    xp_awarded?: number | null;
    activity_date_wat?: string | null;
    occurred_at?: string | null;
  }>,
  todayWat: string
): Rolling14dEventSignals {
  let rolling14dSolved = 0;
  let rolling14dCorrect = 0;
  let difficultyWeightedCorrect = 0;
  let rolling14dCbtMocks = 0;
  let rolling14dEventXp = 0;

  for (const ev of events) {
    const dateKey = String(ev.activity_date_wat || ev.occurred_at || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    if (dateKey > todayWat || diffIsoDaysUtc(todayWat, dateKey) >= LEAGUE_ROLLING_WINDOW_DAYS) {
      continue;
    }

    rolling14dEventXp += Math.max(0, Number(ev.xp_awarded || 0));
    if (ev.event_type === 'question_attempt') {
      rolling14dSolved += 1;
      if (ev.is_correct === true) {
        rolling14dCorrect += 1;
        difficultyWeightedCorrect += resolveQuestionVariantScoreWeight({
          variant: ev.variant,
          difficulty: ev.difficulty,
        });
      }
    } else if (ev.event_type === 'session_completed' && ev.mode === 'cbt') {
      rolling14dCbtMocks += 1;
    }
  }

  return {
    rolling14dSolved,
    rolling14dCorrect,
    rolling14dAccuracy:
      rolling14dSolved > 0
        ? Math.max(0, Math.min(100, Math.round((rolling14dCorrect / rolling14dSolved) * 100)))
        : 0,
    difficultyWeightedCorrect: Number(difficultyWeightedCorrect.toFixed(2)),
    rolling14dCbtMocks,
    rolling14dEventXp,
  };
}

export function resolveAuthoritativeLeagueTier(params: {
  rolling14dXp?: number;
  totalXp: number;
  rolling14dSolved?: number;
  questionsSolved: number;
  rolling14dCorrect?: number;
  correctCount?: number;
  difficultyWeightedCorrect?: number;
  rolling14dCbtMocks?: number;
  sessionsCompleted?: number;
  streakDays?: number;
  rolling14dActiveDays?: number;
  activeDaysCount?: number;
  leagueScore?: number;
  previousTier?: ServerLeagueTier | string | null;
  consistentWeeks?: number;
  accuracyPercent?: number;
  daysSinceLastActive?: number;
}): {
  tier: ServerLeagueTier;
  movement: LeagueMovement;
  leagueScore: number;
  inactivityStatus: LeagueInactivityStatus;
  inactivityDays: number;
  decayMultiplier: number;
} {
  return resolveSharedAuthoritativeLeagueTier(params);
}

export function sanitizeDisplayFirstName(raw?: string | null): string {
  const withoutTags = String(raw || '').replace(/<[^>]*>/g, ' ');
  const cleaned = withoutTags
    .replace(/[^a-zA-Z0-9\s'-]/g, '')
    .trim()
    .split(/\s+/)[0];
  if (!cleaned || cleaned.toLowerCase() === 'candidate') return 'Scholar';
  return cleaned.slice(0, 20);
}

/**
 * Pure stateless builder for a student's server-authoritative `league_season_standings` record.
 * Does NOT retain or mutate any in-memory cross-user Map.
 */
export function buildAuthoritativeLeagueRecord(params: {
  seasonKey?: string;
  userId: string;
  displayName?: string | null;
  avatarColor?: string | null;
  totalXp: number;
  weeklyXp?: number;
  rolling14dXp?: number;
  streakDays: number;
  questionsSolved: number;
  correctCount?: number;
  rolling14dSolved?: number;
  rolling14dCorrect?: number;
  rolling14dAccuracy?: number;
  difficultyWeightedCorrect?: number;
  rolling14dActiveDays?: number;
  rolling14dCbtMocks?: number;
  sessionsCompleted?: number;
  accuracyPercent?: number;
  consistentWeeks?: number;
  activeDaysCount?: number;
  daysSinceLastActive?: number;
  lastActiveDate?: string | null;
  previousTierOverride?: ServerLeagueTier | string | null;
}): LiveUserLeagueRecord | null {
  const previousTier: ServerLeagueTier = normalizeLeagueTier(
    params.previousTierOverride || 'unranked'
  );
  const totalXp = Math.max(0, Math.round(params.totalXp || 0));
  const rolling14dXp = Math.max(0, Math.round(params.rolling14dXp ?? totalXp));
  const questionsSolved = Math.max(0, Math.round(params.questionsSolved || 0));
  const rolling14dSolved = Math.max(0, Math.round(params.rolling14dSolved ?? questionsSolved));
  const sessionsCompleted = Math.max(0, Math.round(params.sessionsCompleted || 0));

  const correctCount =
    typeof params.correctCount === 'number'
      ? Math.max(0, Math.min(questionsSolved || 100000, Math.round(params.correctCount)))
      : 0;
  const rolling14dCorrect =
    typeof params.rolling14dCorrect === 'number'
      ? Math.max(0, Math.min(rolling14dSolved || 100000, Math.round(params.rolling14dCorrect)))
      : correctCount;

  const accuracyPercent =
    typeof params.rolling14dAccuracy === 'number' && Number.isFinite(params.rolling14dAccuracy)
      ? Math.max(0, Math.min(100, Math.round(params.rolling14dAccuracy)))
      : typeof params.accuracyPercent === 'number' && Number.isFinite(params.accuracyPercent)
      ? Math.max(0, Math.min(100, Math.round(params.accuracyPercent)))
      : rolling14dSolved > 0
      ? Math.max(0, Math.min(100, Math.round((rolling14dCorrect / rolling14dSolved) * 100)))
      : 0;

  const consistentWeeks = Math.max(0, Math.floor(params.consistentWeeks || 0));
  const activeDaysCount = Math.max(
    0,
    Math.floor(params.activeDaysCount ?? (questionsSolved > 0 ? 1 : 0))
  );
  const rolling14dActiveDays = Math.max(
    0,
    Math.min(
      LEAGUE_ROLLING_WINDOW_DAYS,
      Math.floor(params.rolling14dActiveDays ?? activeDaysCount)
    )
  );
  const rolling14dCbtMocks = Math.max(0, Math.floor(params.rolling14dCbtMocks || 0));
  const difficultyWeightedCorrect =
    typeof params.difficultyWeightedCorrect === 'number' &&
    Number.isFinite(params.difficultyWeightedCorrect)
      ? Math.max(0, Number(params.difficultyWeightedCorrect.toFixed(2)))
      : rolling14dCorrect;
  const daysSinceLastActive = Math.max(0, Math.floor(params.daysSinceLastActive || 0));

  const derived = resolveAuthoritativeLeagueTier({
    rolling14dXp,
    totalXp,
    rolling14dSolved,
    questionsSolved,
    rolling14dCorrect,
    correctCount,
    difficultyWeightedCorrect,
    rolling14dCbtMocks,
    sessionsCompleted,
    streakDays: Math.max(0, Math.round(params.streakDays || 0)),
    rolling14dActiveDays,
    activeDaysCount,
    previousTier,
    consistentWeeks,
    accuracyPercent,
    daysSinceLastActive,
  });

  if (derived.tier === 'unranked') {
    return null;
  }

  const safeName = sanitizeDisplayFirstName(params.displayName || 'Scholar');

  return {
    seasonKey: params.seasonKey || CURRENT_LEAGUE_SEASON_KEY,
    userId: params.userId,
    displayName: safeName,
    avatarColor: params.avatarColor || pickAvatarColorForUser(params.userId),
    leagueTier: derived.tier,
    previousTier,
    movement: derived.movement,
    leagueScore: derived.leagueScore,
    xp: totalXp,
    weeklyXp: Math.max(0, Math.round(params.weeklyXp ?? rolling14dXp)),
    rolling14dXp,
    rolling14dSolved,
    rolling14dCorrect,
    rolling14dAccuracy: accuracyPercent,
    difficultyWeightedCorrect,
    rolling14dActiveDays,
    rolling14dCbtMocks,
    streakDays: Math.max(0, Math.round(params.streakDays || 0)),
    questionsSolved,
    correctCount,
    sessionsCompleted,
    accuracyPercent,
    consistentWeeks,
    activeDaysCount,
    daysSinceLastActive: derived.inactivityDays,
    inactivityStatus: derived.inactivityStatus,
    decayMultiplier: derived.decayMultiplier,
    lastActiveDate: params.lastActiveDate || null,
    weekKey: getCurrentIsoWeekKey(),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Pure helper alias for backwards compatibility in unit tests (zero in-memory Map side effects).
 */
export const upsertLiveUserLeaguePerformance = buildAuthoritativeLeagueRecord;

export function mapLeagueSeasonRowToRawStanding(
  row: Record<string, unknown>,
  todayWat?: string
): RawLeagueStandingRow | null {
  const uid = String(row.user_id || '');
  const tier = normalizePlacedLeagueTier(
    typeof row.league_tier === 'string' ? row.league_tier : null
  );
  if (!uid || !tier) return null;

  const xp = Math.max(0, Number(row.total_xp || 0));
  const rolling14dXp = Math.max(
    0,
    Number(row.rolling_14d_xp !== undefined ? row.rolling_14d_xp : row.weekly_xp ?? xp)
  );
  const solved = Math.max(
    0,
    Number(row.rolling_14d_solved !== undefined ? row.rolling_14d_solved : row.questions_solved ?? 0)
  );
  const correct = Math.max(
    0,
    Number(row.rolling_14d_correct !== undefined ? row.rolling_14d_correct : row.correct_count ?? 0)
  );
  const accuracyPercent =
    typeof row.rolling_14d_accuracy === 'number'
      ? Math.max(0, Math.min(100, Math.round(row.rolling_14d_accuracy)))
      : typeof row.accuracy_percent === 'number'
      ? Math.max(0, Math.min(100, Math.round(row.accuracy_percent)))
      : solved > 0
      ? Math.max(0, Math.min(100, Math.round((correct / solved) * 100)))
      : 0;

  const lastActiveDate =
    typeof row.last_active_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.last_active_date)
      ? row.last_active_date
      : null;

  const computedFromDate =
    lastActiveDate && todayWat && /^\d{4}-\d{2}-\d{2}$/.test(todayWat)
      ? diffIsoDaysUtc(todayWat, lastActiveDate)
      : 0;
  const persistedInactivityDays =
    typeof row.inactivity_days === 'number' && Number.isFinite(row.inactivity_days)
      ? Math.max(0, Math.floor(row.inactivity_days))
      : 0;
  const daysSinceLastActive = Math.max(persistedInactivityDays, computedFromDate);

  const inactivity = resolveLeagueInactivityState(daysSinceLastActive);
  const storedScore = typeof row.league_score === 'number' ? Math.max(0, row.league_score) : undefined;

  return {
    userId: uid,
    displayName: sanitizeDisplayFirstName(
      typeof row.display_name === 'string' ? row.display_name : null
    ),
    avatarColor: String(row.avatar_color || pickAvatarColorForUser(uid)),
    leagueTier: tier,
    leagueScore: storedScore,
    xp,
    rolling14dXp,
    rolling14dSolved: solved,
    rolling14dCorrect: correct,
    rolling14dAccuracy: accuracyPercent,
    difficultyWeightedCorrect:
      typeof row.difficulty_weighted_correct === 'number'
        ? Math.max(0, Number(row.difficulty_weighted_correct))
        : correct,
    rolling14dActiveDays: Math.max(
      0,
      Math.min(
        LEAGUE_ROLLING_WINDOW_DAYS,
        Number(row.rolling_14d_active_days ?? row.active_days_count ?? 0)
      )
    ),
    rolling14dCbtMocks: Math.max(0, Number(row.rolling_14d_cbt_mocks || 0)),
    streakDays: Math.max(0, Number(row.streak_days || 0)),
    questionsSolved: solved,
    correctCount: correct,
    sessionsCompleted: Math.max(0, Number(row.sessions_completed || 0)),
    accuracyPercent,
    consistentWeeks: Math.max(0, Number(row.consistent_weeks || 0)),
    activeDaysCount: Math.max(0, Number(row.rolling_14d_active_days ?? row.active_days_count ?? 0)),
    daysSinceLastActive: inactivity.inactivityDays,
    inactivityStatus: inactivity.inactivityStatus,
    decayMultiplier:
      typeof row.decay_multiplier === 'number' && Number.isFinite(row.decay_multiplier)
        ? Number(row.decay_multiplier)
        : inactivity.decayMultiplier,
    lastActiveDate,
  };
}

function normalizeStandingRowScore(row: RawLeagueStandingRow): number {
  if (typeof row.leagueScore === 'number' && Number.isFinite(row.leagueScore) && row.leagueScore > 0) {
    return Math.round(row.leagueScore);
  }
  const solved = Math.max(0, Math.round(row.rolling14dSolved ?? row.questionsSolved ?? 0));
  const accuracy = Math.max(
    0,
    Math.min(100, Math.round(row.rolling14dAccuracy ?? row.accuracyPercent ?? 0))
  );
  const correct =
    typeof (row.rolling14dCorrect ?? row.correctCount) === 'number'
      ? Math.max(0, Math.min(solved || 100000, Math.round(row.rolling14dCorrect ?? row.correctCount ?? 0)))
      : Math.round((accuracy / 100) * solved);

  return computePerformanceWeightedLeagueScore({
    rolling14dXp: row.rolling14dXp ?? row.xp ?? 0,
    totalXp: row.xp || 0,
    rolling14dSolved: solved,
    rolling14dCorrect: correct,
    difficultyWeightedCorrect: row.difficultyWeightedCorrect,
    accuracyPercent: accuracy,
    rolling14dCbtMocks: row.rolling14dCbtMocks || 0,
    sessionsCompleted: row.sessionsCompleted || 0,
    streakDays: row.streakDays || 0,
    consistentWeeks: row.consistentWeeks || 0,
    rolling14dActiveDays: row.rolling14dActiveDays ?? row.activeDaysCount ?? (solved > 0 ? 1 : 0),
    daysSinceLastActive: row.daysSinceLastActive || 0,
  });
}

/**
 * Normalizes and deduplicates Supabase `league_season_standings` rows for a single division
 * purely from database inputs (zero in-memory cross-user Map).
 */
export function mergeCrossUserLeagueRowsForTier(
  tier: PlacedLeagueTier,
  dbRows: RawLeagueStandingRow[]
): RawLeagueStandingRow[] {
  const byUser = new Map<string, RawLeagueStandingRow>();

  for (const row of dbRows) {
    if (!row.userId) continue;
    const rowTier = normalizePlacedLeagueTier(row.leagueTier);
    if (rowTier !== tier) continue;
    if (
      (row.xp || 0) <= 0 &&
      (row.rolling14dXp || 0) <= 0 &&
      (row.questionsSolved || 0) <= 0 &&
      (row.sessionsCompleted || 0) <= 0 &&
      !(row.leagueScore && row.leagueScore > 0)
    ) {
      continue;
    }

    const inactivity = resolveLeagueInactivityState(row.daysSinceLastActive || 0);
    const normalizedRow: RawLeagueStandingRow = {
      userId: row.userId,
      displayName: sanitizeDisplayFirstName(row.displayName),
      avatarColor: row.avatarColor || pickAvatarColorForUser(row.userId),
      leagueTier: tier,
      xp: Math.max(0, Math.round(row.xp || 0)),
      rolling14dXp: Math.max(0, Math.round(row.rolling14dXp ?? row.xp ?? 0)),
      rolling14dSolved: Math.max(0, Math.round(row.rolling14dSolved ?? row.questionsSolved ?? 0)),
      rolling14dCorrect: Math.max(0, Math.round(row.rolling14dCorrect ?? row.correctCount ?? 0)),
      rolling14dAccuracy: Math.max(
        0,
        Math.min(100, Math.round(row.rolling14dAccuracy ?? row.accuracyPercent ?? 0))
      ),
      difficultyWeightedCorrect: Math.max(
        0,
        Number(row.difficultyWeightedCorrect ?? row.rolling14dCorrect ?? row.correctCount ?? 0)
      ),
      rolling14dActiveDays: Math.max(
        0,
        Math.min(
          LEAGUE_ROLLING_WINDOW_DAYS,
          Math.floor(row.rolling14dActiveDays ?? row.activeDaysCount ?? 0)
        )
      ),
      rolling14dCbtMocks: Math.max(0, Math.floor(row.rolling14dCbtMocks || 0)),
      streakDays: Math.max(0, Math.round(row.streakDays || 0)),
      questionsSolved: Math.max(0, Math.round(row.questionsSolved ?? row.rolling14dSolved ?? 0)),
      correctCount: Math.max(0, Math.round(row.correctCount ?? row.rolling14dCorrect ?? 0)),
      sessionsCompleted: Math.max(0, Math.round(row.sessionsCompleted || 0)),
      accuracyPercent: Math.max(
        0,
        Math.min(100, Math.round(row.accuracyPercent ?? row.rolling14dAccuracy ?? 0))
      ),
      consistentWeeks: Math.max(0, Math.floor(row.consistentWeeks || 0)),
      activeDaysCount: Math.max(
        0,
        Math.floor(row.activeDaysCount ?? row.rolling14dActiveDays ?? 0)
      ),
      daysSinceLastActive: inactivity.inactivityDays,
      inactivityStatus: row.inactivityStatus || inactivity.inactivityStatus,
      decayMultiplier: row.decayMultiplier ?? inactivity.decayMultiplier,
      lastActiveDate: row.lastActiveDate || null,
      leagueScore: row.leagueScore,
    };
    normalizedRow.leagueScore = normalizeStandingRowScore(normalizedRow);
    byUser.set(row.userId, normalizedRow);
  }

  return Array.from(byUser.values());
}

export function annotateStandingsWithZones(
  rows: RawLeagueStandingRow[],
  tier: PlacedLeagueTier,
  currentUserId: string
): LeagueStandingEntry[] {
  const withScores = rows.map((row) => ({
    row,
    leagueScore: normalizeStandingRowScore(row),
  }));

  const sorted = withScores.sort(
    (a, b) =>
      b.leagueScore - a.leagueScore ||
      (b.row.rolling14dAccuracy ?? b.row.accuracyPercent ?? 0) -
        (a.row.rolling14dAccuracy ?? a.row.accuracyPercent ?? 0) ||
      (b.row.correctCount || 0) - (a.row.correctCount || 0) ||
      b.row.xp - a.row.xp ||
      b.row.streakDays - a.row.streakDays
  );

  const total = sorted.length;
  const promoteSlots = tier === 'legend' ? 0 : Math.min(5, Math.max(1, Math.ceil(total * 0.35)));
  const demoteSlots = tier === 'novice' || total < 4 ? 0 : Math.min(3, Math.floor(total * 0.25));

  return sorted.map(({ row, leagueScore }, idx) => {
    const rank = idx + 1;
    let zone: 'promote' | 'safe' | 'demote' = 'safe';
    if (promoteSlots > 0 && rank <= promoteSlots) {
      zone = 'promote';
    } else if (demoteSlots > 0 && rank > total - demoteSlots) {
      zone = 'demote';
    }

    const safeName = sanitizeDisplayFirstName(row.displayName);
    const isCurrentUser = row.userId === currentUserId;
    const solved = Math.max(0, Math.round(row.rolling14dSolved ?? row.questionsSolved ?? 0));
    const accuracy = Math.max(
      0,
      Math.min(100, Math.round(row.rolling14dAccuracy ?? row.accuracyPercent ?? 0))
    );
    const correctCount =
      typeof (row.rolling14dCorrect ?? row.correctCount) === 'number'
        ? Math.max(0, Math.min(solved || 100000, Math.round(row.rolling14dCorrect ?? row.correctCount ?? 0)))
        : Math.round((accuracy / 100) * solved);
    const inactivity = resolveLeagueInactivityState(row.daysSinceLastActive || 0);

    return {
      userId: isCurrentUser ? row.userId : `peer_${idx + 1}`,
      displayName: isCurrentUser ? `${safeName} (You)` : safeName,
      initial: safeName.charAt(0).toUpperCase() || 'S',
      avatarColor: isCurrentUser
        ? '#711AE3'
        : row.avatarColor || pickAvatarColorForUser(row.userId),
      leagueTier: tier,
      leagueScore,
      xp: Math.max(0, Math.round(row.xp || 0)),
      rolling14dXp: Math.max(0, Math.round(row.rolling14dXp ?? row.xp ?? 0)),
      rolling14dSolved: solved,
      rolling14dCorrect: correctCount,
      rolling14dAccuracy: accuracy,
      difficultyWeightedCorrect: Math.max(
        0,
        Number(row.difficultyWeightedCorrect ?? correctCount)
      ),
      rolling14dActiveDays: Math.max(
        0,
        Math.min(LEAGUE_ROLLING_WINDOW_DAYS, Math.floor(row.rolling14dActiveDays ?? row.activeDaysCount ?? 0))
      ),
      rolling14dCbtMocks: Math.max(0, Math.floor(row.rolling14dCbtMocks || 0)),
      streakDays: Math.max(0, Math.round(row.streakDays || 0)),
      questionsSolved: solved,
      correctCount,
      sessionsCompleted: Math.max(0, Math.round(row.sessionsCompleted || 0)),
      accuracyPercent: accuracy,
      consistentWeeks: Math.max(0, Math.floor(row.consistentWeeks || 0)),
      activeDaysCount: Math.max(0, Math.floor(row.activeDaysCount ?? row.rolling14dActiveDays ?? 0)),
      daysSinceLastActive: inactivity.inactivityDays,
      inactivityStatus: row.inactivityStatus || inactivity.inactivityStatus,
      decayMultiplier: row.decayMultiplier ?? inactivity.decayMultiplier,
      rank,
      zone,
      isCurrentUser,
    };
  });
}
