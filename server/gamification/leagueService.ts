export type ServerLeagueTier =
  | 'unranked'
  | 'novice'
  | 'challenger'
  | 'contender'
  | 'master'
  | 'legend';
export type PlacedLeagueTier = 'novice' | 'challenger' | 'contender' | 'master' | 'legend';
export type LeagueMovement = 'entered' | 'promoted' | 'demoted' | 'stayed';

export const PLACED_LEAGUE_TIERS: readonly PlacedLeagueTier[] = [
  'novice',
  'challenger',
  'contender',
  'master',
  'legend',
] as const;

export interface LeagueStandingEntry {
  userId: string;
  displayName: string;
  initial: string;
  avatarColor: string;
  leagueTier: PlacedLeagueTier;
  leagueScore: number;
  xp: number;
  streakDays: number;
  questionsSolved: number;
  correctCount: number;
  sessionsCompleted: number;
  accuracyPercent: number;
  consistentWeeks: number;
  activeDaysCount: number;
  daysSinceLastActive: number;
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
  streakDays: number;
  questionsSolved?: number;
  correctCount?: number;
  sessionsCompleted?: number;
  accuracyPercent?: number;
  consistentWeeks?: number;
  activeDaysCount?: number;
  daysSinceLastActive?: number;
}

export interface LiveUserLeagueRecord {
  userId: string;
  displayName: string;
  avatarColor: string;
  leagueTier: PlacedLeagueTier;
  previousTier: ServerLeagueTier;
  movement: LeagueMovement;
  leagueScore: number;
  xp: number;
  weeklyXp: number;
  streakDays: number;
  questionsSolved: number;
  correctCount: number;
  sessionsCompleted: number;
  accuracyPercent: number;
  consistentWeeks: number;
  activeDaysCount: number;
  daysSinceLastActive: number;
  weekKey: string;
  updatedAt: string;
}

export const LEAGUE_THRESHOLDS = {
  challengerMinScore: 220,
  challengerMinAccuracy: 45,
  contenderMinScore: 550,
  contenderMinConsistentWeeks: 1,
  contenderMinAccuracy: 55,
  masterMinScore: 1000,
  masterMinConsistentWeeks: 2,
  masterMinAccuracy: 65,
  legendMinScore: 1650,
  legendMinConsistentWeeks: 3,
  legendMinAccuracy: 75,
  /** Hysteresis floors & inactivity rules */
  challengerDemoteBelowScore: 170,
  challengerDemoteBelowAccuracy: 40,
  contenderDemoteBelowScore: 460,
  contenderDemoteBelowAccuracy: 45,
  masterDemoteBelowScore: 850,
  masterDemoteBelowAccuracy: 55,
  legendDemoteBelowScore: 1450,
  legendDemoteBelowAccuracy: 65,
  inactivityDemoteDays: 14,
  minSampleForAccuracyDemotion: 10,
} as const;

export const LEAGUE_SCORE_WEIGHTS = {
  pointsPerCorrectAnswer: 10,
  accuracyBonusMax: 150,
  pointsPerSessionCompleted: 25,
  sessionBonusCap: 400,
  pointsPerStreakDay: 20,
  pointsPerConsistentWeek: 80,
  pointsPerActiveDay: 5,
  consistencyBonusCap: 500,
} as const;

const TIER_RANK_ORDER: Record<ServerLeagueTier, number> = {
  unranked: 0,
  novice: 1,
  challenger: 2,
  contender: 3,
  master: 4,
  legend: 5,
};

const PEER_AVATAR_PALETTE = [
  '#2563EB',
  '#059669',
  '#EA580C',
  '#0D9488',
  '#D97706',
  '#4F46E5',
] as const;

/**
 * In-memory authoritative cross-user performance registry so every real user who syncs
 * study activity or opens the league is immediately synchronized across all real users
 * even if optional Supabase columns or migrations are still rolling out.
 */
const liveCrossUserLeagueRegistry = new Map<string, LiveUserLeagueRecord>();

export function normalizeLeagueTier(raw?: string | null): ServerLeagueTier {
  const value = String(raw || '').trim().toLowerCase();
  if (
    value === 'novice' ||
    value === 'challenger' ||
    value === 'contender' ||
    value === 'master' ||
    value === 'legend' ||
    value === 'unranked'
  ) {
    return value;
  }
  // Legacy Stage 3/4 compatibility mapping
  if (value === 'blue') return 'novice';
  if (value === 'silver') return 'contender';
  if (value === 'gold') return 'legend';
  return 'unranked';
}

export function normalizePlacedLeagueTier(raw?: string | null): PlacedLeagueTier | null {
  const normalized = normalizeLeagueTier(raw);
  return normalized === 'unranked' ? null : normalized;
}

/**
 * Computes the Performance-Weighted League Score designed to reward verified understanding,
 * session completion, and sustained multi-day study habits while preventing raw click grinding.
 */
export function computePerformanceWeightedLeagueScore(params: {
  correctCount: number;
  questionsSolved: number;
  accuracyPercent?: number;
  sessionsCompleted?: number;
  streakDays?: number;
  consistentWeeks?: number;
  activeDaysCount?: number;
  totalXp?: number;
}): number {
  const solved = Math.max(0, Math.round(params.questionsSolved || 0));
  const sessions = Math.max(0, Math.round(params.sessionsCompleted || 0));
  const xp = Math.max(0, Math.round(params.totalXp || 0));

  if (solved <= 0 && sessions <= 0 && xp <= 0) {
    return 0;
  }

  const rawCorrect = Math.max(0, Math.round(params.correctCount || 0));
  const correct = solved > 0 ? Math.min(solved, rawCorrect) : rawCorrect;
  const accuracy =
    typeof params.accuracyPercent === 'number' && Number.isFinite(params.accuracyPercent)
      ? Math.max(0, Math.min(100, Math.round(params.accuracyPercent)))
      : solved > 0
      ? Math.max(0, Math.min(100, Math.round((correct / solved) * 100)))
      : 0;
  const streak = Math.max(0, Math.round(params.streakDays || 0));
  const weeks = Math.max(0, Math.floor(params.consistentWeeks || 0));
  const activeDays = Math.max(0, Math.min(30, Math.floor(params.activeDaysCount || 0)));

  // 1. Verified correct answers (wrong clicks earn 0 points)
  const correctPoints = correct * LEAGUE_SCORE_WEIGHTS.pointsPerCorrectAnswer;

  // 2. Confidence-scaled accuracy quality bonus (requires >= 5 questions solved)
  const accuracyQualityBonus =
    solved >= 5
      ? Math.round(
          (Math.max(0, accuracy - 35) / 65) *
            LEAGUE_SCORE_WEIGHTS.accuracyBonusMax *
            Math.min(1, solved / 20)
        )
      : 0;

  // 3. Practice / CBT session completion bonus
  const examCompletionBonus = Math.min(
    LEAGUE_SCORE_WEIGHTS.sessionBonusCap,
    sessions * LEAGUE_SCORE_WEIGHTS.pointsPerSessionCompleted
  );

  // 4. Multi-day consistency bonus
  const consistencyBonus = Math.min(
    LEAGUE_SCORE_WEIGHTS.consistencyBonusCap,
    streak * LEAGUE_SCORE_WEIGHTS.pointsPerStreakDay +
      weeks * LEAGUE_SCORE_WEIGHTS.pointsPerConsistentWeek +
      activeDays * LEAGUE_SCORE_WEIGHTS.pointsPerActiveDay
  );

  return Math.max(
    1,
    correctPoints + accuracyQualityBonus + examCompletionBonus + consistencyBonus
  );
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

export function computeLeagueMetricsFromUsageRows(
  rows: Array<{
    activityDate: string;
    questionsPracticed?: number;
    correctCount?: number;
    studySeconds?: number;
    sessionsCompleted?: number;
  }>,
  todayWat: string
): {
  consistentWeeks: number;
  activeDaysThisWeek: number;
  activeDaysCount: number;
  daysSinceLastActive: number;
  totalSolved: number;
  totalCorrect: number;
  totalSessionsCompleted: number;
  accuracyPercent: number;
} {
  const weekDates = new Map<string, Set<string>>();
  const activeDates = new Set<string>();
  let latestActiveDate: string | null = null;
  let totalSolved = 0;
  let totalCorrect = 0;
  let totalSessionsCompleted = 0;

  for (const row of rows) {
    const dateKey = String(row.activityDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    const solved = Math.max(0, Number(row.questionsPracticed || 0));
    const correct = Math.max(0, Math.min(solved, Number(row.correctCount || 0)));
    const studySecs = Math.max(0, Number(row.studySeconds || 0));
    const sessions = Math.max(0, Number(row.sessionsCompleted || 0));
    totalSolved += solved;
    totalCorrect += correct;
    totalSessionsCompleted += sessions;

    // Login-only days (0 questions, < 60s study, 0 sessions) never count toward consistency
    if (solved > 0 || studySecs >= 60 || sessions > 0) {
      activeDates.add(dateKey);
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
    const [ty, tm, td] = todayWat.split('-').map(Number);
    const [ly, lm, ld] = latestActiveDate.split('-').map(Number);
    const todayMs = Date.UTC(ty, (tm || 1) - 1, td || 1);
    const lastMs = Date.UTC(ly, (lm || 1) - 1, ld || 1);
    daysSinceLastActive = Math.max(0, Math.floor((todayMs - lastMs) / 86400000));
  }

  const accuracyPercent =
    totalSolved > 0 ? Math.max(0, Math.min(100, Math.round((totalCorrect / totalSolved) * 100))) : 0;

  return {
    consistentWeeks,
    activeDaysThisWeek,
    activeDaysCount: activeDates.size,
    daysSinceLastActive,
    totalSolved,
    totalCorrect,
    totalSessionsCompleted,
    accuracyPercent,
  };
}

/**
 * Derives a candidate's authoritative 5-tier league placement strictly from verified
 * performance-weighted score, consistency, accuracy %, and recency.
 * Supports Unranked -> Novice -> Challenger -> Contender -> Master -> Legend AND real demotion
 * for inactivity (>= 14 days) or falling below division floors.
 */
export function resolveAuthoritativeLeagueTier(params: {
  totalXp: number;
  questionsSolved: number;
  correctCount?: number;
  sessionsCompleted?: number;
  streakDays?: number;
  activeDaysCount?: number;
  leagueScore?: number;
  previousTier?: ServerLeagueTier | string | null;
  consistentWeeks?: number;
  accuracyPercent?: number;
  daysSinceLastActive?: number;
}): { tier: ServerLeagueTier; movement: LeagueMovement; leagueScore: number } {
  const xp = Math.max(0, Math.round(params.totalXp || 0));
  const solved = Math.max(0, Math.round(params.questionsSolved || 0));
  const sessions = Math.max(0, Math.round(params.sessionsCompleted || 0));
  const prev: ServerLeagueTier = normalizeLeagueTier(params.previousTier);
  const consistentWeeks = Math.max(0, Math.floor(params.consistentWeeks ?? 0));
  const hasAccuracy =
    typeof params.accuracyPercent === 'number' && Number.isFinite(params.accuracyPercent);
  const accuracy = hasAccuracy
    ? Math.max(0, Math.min(100, Math.round(params.accuracyPercent!)))
    : solved > 0 && typeof params.correctCount === 'number'
    ? Math.max(0, Math.min(100, Math.round((params.correctCount / solved) * 100)))
    : 0;
  const correctCount =
    typeof params.correctCount === 'number'
      ? Math.max(0, Math.min(solved || 100000, Math.round(params.correctCount)))
      : Math.round((accuracy / 100) * solved);
  const daysSinceLastActive = Math.max(0, Math.floor(params.daysSinceLastActive ?? 0));

  if (xp <= 0 && solved <= 0 && sessions <= 0) {
    return { tier: 'unranked', movement: 'stayed', leagueScore: 0 };
  }

  const leagueScore =
    typeof params.leagueScore === 'number' && Number.isFinite(params.leagueScore)
      ? Math.max(1, Math.round(params.leagueScore))
      : computePerformanceWeightedLeagueScore({
          correctCount,
          questionsSolved: solved,
          accuracyPercent: accuracy,
          sessionsCompleted: sessions,
          streakDays: params.streakDays,
          consistentWeeks,
          activeDaysCount: params.activeDaysCount,
          totalXp: xp,
        });

  const isInactive = daysSinceLastActive >= LEAGUE_THRESHOLDS.inactivityDemoteDays;
  const hasAccuracySample = solved >= LEAGUE_THRESHOLDS.minSampleForAccuracyDemotion;
  const poorLegendAccuracy =
    hasAccuracy && hasAccuracySample && accuracy < LEAGUE_THRESHOLDS.legendDemoteBelowAccuracy;
  const poorMasterAccuracy =
    hasAccuracy && hasAccuracySample && accuracy < LEAGUE_THRESHOLDS.masterDemoteBelowAccuracy;
  const poorContenderAccuracy =
    hasAccuracy && hasAccuracySample && accuracy < LEAGUE_THRESHOLDS.contenderDemoteBelowAccuracy;
  const poorChallengerAccuracy =
    hasAccuracy && hasAccuracySample && accuracy < LEAGUE_THRESHOLDS.challengerDemoteBelowAccuracy;

  let nextTier: PlacedLeagueTier = 'novice';

  if (isInactive) {
    if (prev === 'legend') {
      nextTier =
        leagueScore >= LEAGUE_THRESHOLDS.masterDemoteBelowScore && !poorMasterAccuracy
          ? 'master'
          : 'contender';
    } else if (prev === 'master') {
      nextTier =
        leagueScore >= LEAGUE_THRESHOLDS.contenderDemoteBelowScore && !poorContenderAccuracy
          ? 'contender'
          : 'challenger';
    } else if (prev === 'contender') {
      nextTier =
        leagueScore >= LEAGUE_THRESHOLDS.challengerDemoteBelowScore && !poorChallengerAccuracy
          ? 'challenger'
          : 'novice';
    } else {
      nextTier = 'novice';
    }
  } else {
    const qualifiesLegend =
      leagueScore >= LEAGUE_THRESHOLDS.legendMinScore &&
      consistentWeeks >= LEAGUE_THRESHOLDS.legendMinConsistentWeeks &&
      accuracy >= LEAGUE_THRESHOLDS.legendMinAccuracy;
    const keepsLegend =
      prev === 'legend' &&
      leagueScore >= LEAGUE_THRESHOLDS.legendDemoteBelowScore &&
      !poorLegendAccuracy &&
      consistentWeeks >= 2;

    const qualifiesMaster =
      leagueScore >= LEAGUE_THRESHOLDS.masterMinScore &&
      consistentWeeks >= LEAGUE_THRESHOLDS.masterMinConsistentWeeks &&
      accuracy >= LEAGUE_THRESHOLDS.masterMinAccuracy;
    const keepsMaster =
      (prev === 'master' || prev === 'legend') &&
      leagueScore >= LEAGUE_THRESHOLDS.masterDemoteBelowScore &&
      !poorMasterAccuracy &&
      consistentWeeks >= 1;

    const qualifiesContender =
      leagueScore >= LEAGUE_THRESHOLDS.contenderMinScore &&
      consistentWeeks >= LEAGUE_THRESHOLDS.contenderMinConsistentWeeks &&
      accuracy >= LEAGUE_THRESHOLDS.contenderMinAccuracy;
    const keepsContender =
      (prev === 'contender' || prev === 'master' || prev === 'legend') &&
      leagueScore >= LEAGUE_THRESHOLDS.contenderDemoteBelowScore &&
      !poorContenderAccuracy;

    const qualifiesChallenger =
      leagueScore >= LEAGUE_THRESHOLDS.challengerMinScore &&
      (!hasAccuracySample || accuracy >= LEAGUE_THRESHOLDS.challengerMinAccuracy);
    const keepsChallenger =
      TIER_RANK_ORDER[prev] >= TIER_RANK_ORDER.challenger &&
      leagueScore >= LEAGUE_THRESHOLDS.challengerDemoteBelowScore &&
      !poorChallengerAccuracy;

    if (qualifiesLegend || keepsLegend) {
      nextTier = 'legend';
    } else if (qualifiesMaster || keepsMaster) {
      nextTier = 'master';
    } else if (qualifiesContender || keepsContender) {
      nextTier = 'contender';
    } else if (qualifiesChallenger || keepsChallenger) {
      nextTier = 'challenger';
    } else {
      nextTier = 'novice';
    }
  }

  if (prev === 'unranked') {
    return { tier: nextTier, movement: 'entered', leagueScore };
  }
  if (TIER_RANK_ORDER[nextTier] > TIER_RANK_ORDER[prev]) {
    return { tier: nextTier, movement: 'promoted', leagueScore };
  }
  if (TIER_RANK_ORDER[nextTier] < TIER_RANK_ORDER[prev]) {
    return { tier: nextTier, movement: 'demoted', leagueScore };
  }
  return { tier: nextTier, movement: 'stayed', leagueScore };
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
 * Registers or updates a real user's performance in the live cross-user league registry.
 * Returns null if the user has zero XP, zero solved questions, and zero completed sessions.
 */
export function upsertLiveUserLeaguePerformance(params: {
  userId: string;
  displayName?: string | null;
  totalXp: number;
  weeklyXp?: number;
  streakDays: number;
  questionsSolved: number;
  correctCount?: number;
  sessionsCompleted?: number;
  accuracyPercent?: number;
  consistentWeeks?: number;
  activeDaysCount?: number;
  daysSinceLastActive?: number;
  previousTierOverride?: ServerLeagueTier | string | null;
}): LiveUserLeagueRecord | null {
  const existing = liveCrossUserLeagueRegistry.get(params.userId);
  const previousTier: ServerLeagueTier = normalizeLeagueTier(
    params.previousTierOverride || existing?.leagueTier || 'unranked'
  );
  const totalXp = Math.max(0, Math.round(params.totalXp || 0));
  const questionsSolved = Math.max(0, Math.round(params.questionsSolved || 0));
  const sessionsCompleted =
    typeof params.sessionsCompleted === 'number' && Number.isFinite(params.sessionsCompleted)
      ? Math.max(0, Math.round(params.sessionsCompleted))
      : existing?.sessionsCompleted || 0;

  const correctCount =
    typeof params.correctCount === 'number'
      ? Math.max(0, Math.min(questionsSolved || 100000, Math.round(params.correctCount)))
      : existing?.correctCount || 0;

  const accuracyPercent =
    typeof params.accuracyPercent === 'number' && Number.isFinite(params.accuracyPercent)
      ? Math.max(0, Math.min(100, Math.round(params.accuracyPercent)))
      : questionsSolved > 0
      ? Math.max(0, Math.min(100, Math.round((correctCount / questionsSolved) * 100)))
      : existing?.accuracyPercent || 0;

  const consistentWeeks =
    typeof params.consistentWeeks === 'number' && Number.isFinite(params.consistentWeeks)
      ? Math.max(0, Math.floor(params.consistentWeeks))
      : existing?.consistentWeeks || 0;

  const activeDaysCount =
    typeof params.activeDaysCount === 'number' && Number.isFinite(params.activeDaysCount)
      ? Math.max(0, Math.floor(params.activeDaysCount))
      : existing?.activeDaysCount || (questionsSolved > 0 ? 1 : 0);

  const daysSinceLastActive =
    typeof params.daysSinceLastActive === 'number' && Number.isFinite(params.daysSinceLastActive)
      ? Math.max(0, Math.floor(params.daysSinceLastActive))
      : existing?.daysSinceLastActive || 0;

  const derived = resolveAuthoritativeLeagueTier({
    totalXp,
    questionsSolved,
    correctCount,
    sessionsCompleted,
    streakDays: Math.max(0, Math.round(params.streakDays || 0)),
    activeDaysCount,
    previousTier,
    consistentWeeks,
    accuracyPercent,
    daysSinceLastActive,
  });

  if (derived.tier === 'unranked') {
    liveCrossUserLeagueRegistry.delete(params.userId);
    return null;
  }

  const safeName = sanitizeDisplayFirstName(
    params.displayName || existing?.displayName || 'Scholar'
  );

  const record: LiveUserLeagueRecord = {
    userId: params.userId,
    displayName: safeName,
    avatarColor: existing?.avatarColor || pickAvatarColorForUser(params.userId),
    leagueTier: derived.tier,
    previousTier,
    movement: derived.movement,
    leagueScore: derived.leagueScore,
    xp: totalXp,
    weeklyXp: Math.max(0, Math.round(params.weeklyXp ?? totalXp)),
    streakDays: Math.max(0, Math.round(params.streakDays || 0)),
    questionsSolved,
    correctCount,
    sessionsCompleted,
    accuracyPercent,
    consistentWeeks,
    activeDaysCount,
    daysSinceLastActive,
    weekKey: getCurrentIsoWeekKey(),
    updatedAt: new Date().toISOString(),
  };

  liveCrossUserLeagueRegistry.set(params.userId, record);
  return record;
}

export function getLiveUserLeagueRecord(userId: string): LiveUserLeagueRecord | null {
  return liveCrossUserLeagueRegistry.get(userId) || null;
}

export function clearLiveLeagueRegistryForTests(): void {
  liveCrossUserLeagueRegistry.clear();
}

function normalizeStandingRowScore(row: RawLeagueStandingRow): number {
  if (typeof row.leagueScore === 'number' && Number.isFinite(row.leagueScore) && row.leagueScore > 0) {
    return Math.round(row.leagueScore);
  }
  const solved = Math.max(0, Math.round(row.questionsSolved || 0));
  const accuracy = Math.max(0, Math.min(100, Math.round(row.accuracyPercent || 0)));
  const correct =
    typeof row.correctCount === 'number'
      ? Math.max(0, Math.min(solved || 100000, Math.round(row.correctCount)))
      : Math.round((accuracy / 100) * solved);

  return computePerformanceWeightedLeagueScore({
    correctCount: correct,
    questionsSolved: solved,
    accuracyPercent: accuracy,
    sessionsCompleted: row.sessionsCompleted || 0,
    streakDays: row.streakDays || 0,
    consistentWeeks: row.consistentWeeks || 0,
    activeDaysCount: row.activeDaysCount || (solved > 0 ? 1 : 0),
    totalXp: row.xp || 0,
  });
}

/**
 * Merges database rows from `student_league_standings` and `student_daily_usage`
 * with the live cross-user performance registry for a given tier, deduplicating by `userId`
 * and taking the freshest/highest performance metrics for each real user.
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
    if ((row.xp || 0) <= 0 && (row.questionsSolved || 0) <= 0 && (row.sessionsCompleted || 0) <= 0) {
      continue;
    }

    const normalizedRow: RawLeagueStandingRow = {
      userId: row.userId,
      displayName: sanitizeDisplayFirstName(row.displayName),
      avatarColor: row.avatarColor || pickAvatarColorForUser(row.userId),
      leagueTier: tier,
      xp: Math.max(0, Math.round(row.xp || 0)),
      streakDays: Math.max(0, Math.round(row.streakDays || 0)),
      questionsSolved: Math.max(0, Math.round(row.questionsSolved || 0)),
      correctCount: Math.max(0, Math.round(row.correctCount || 0)),
      sessionsCompleted: Math.max(0, Math.round(row.sessionsCompleted || 0)),
      accuracyPercent: Math.max(0, Math.min(100, Math.round(row.accuracyPercent || 0))),
      consistentWeeks: Math.max(0, Math.floor(row.consistentWeeks || 0)),
      activeDaysCount: Math.max(0, Math.floor(row.activeDaysCount || 0)),
      daysSinceLastActive: Math.max(0, Math.floor(row.daysSinceLastActive || 0)),
      leagueScore: row.leagueScore,
    };
    normalizedRow.leagueScore = normalizeStandingRowScore(normalizedRow);
    byUser.set(row.userId, normalizedRow);
  }

  for (const live of liveCrossUserLeagueRegistry.values()) {
    if (live.leagueTier !== tier) {
      if (byUser.has(live.userId)) {
        byUser.delete(live.userId);
      }
      continue;
    }

    const prev = byUser.get(live.userId);
    const merged: RawLeagueStandingRow = {
      userId: live.userId,
      displayName: sanitizeDisplayFirstName(
        live.displayName !== 'Scholar' ? live.displayName : prev?.displayName || live.displayName
      ),
      avatarColor: prev?.avatarColor || live.avatarColor,
      leagueTier: tier,
      leagueScore: Math.max(prev?.leagueScore || 0, live.leagueScore),
      xp: Math.max(prev?.xp || 0, live.xp),
      streakDays: Math.max(prev?.streakDays || 0, live.streakDays),
      questionsSolved: Math.max(prev?.questionsSolved || 0, live.questionsSolved),
      correctCount: Math.max(prev?.correctCount || 0, live.correctCount),
      sessionsCompleted: Math.max(prev?.sessionsCompleted || 0, live.sessionsCompleted),
      accuracyPercent:
        live.accuracyPercent > 0 ? live.accuracyPercent : prev?.accuracyPercent || 0,
      consistentWeeks: Math.max(prev?.consistentWeeks || 0, live.consistentWeeks),
      activeDaysCount: Math.max(prev?.activeDaysCount || 0, live.activeDaysCount),
      daysSinceLastActive: Math.min(
        prev?.daysSinceLastActive ?? live.daysSinceLastActive,
        live.daysSinceLastActive
      ),
    };
    merged.leagueScore = normalizeStandingRowScore(merged);
    byUser.set(live.userId, merged);
  }

  return Array.from(byUser.values());
}

export function annotateStandingsWithZones(
  rows: RawLeagueStandingRow[],
  tier: PlacedLeagueTier,
  currentUserId: string
): LeagueStandingEntry[] {
  const withScores = rows.map(row => ({
    row,
    leagueScore: normalizeStandingRowScore(row),
  }));

  const sorted = withScores.sort(
    (a, b) =>
      b.leagueScore - a.leagueScore ||
      (b.row.accuracyPercent || 0) - (a.row.accuracyPercent || 0) ||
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
    const solved = Math.max(0, Math.round(row.questionsSolved || 0));
    const accuracy = Math.max(0, Math.min(100, Math.round(row.accuracyPercent || 0)));
    const correctCount =
      typeof row.correctCount === 'number'
        ? Math.max(0, Math.min(solved || 100000, Math.round(row.correctCount)))
        : Math.round((accuracy / 100) * solved);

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
      streakDays: Math.max(0, Math.round(row.streakDays || 0)),
      questionsSolved: solved,
      correctCount,
      sessionsCompleted: Math.max(0, Math.round(row.sessionsCompleted || 0)),
      accuracyPercent: accuracy,
      consistentWeeks: Math.max(0, Math.floor(row.consistentWeeks || 0)),
      activeDaysCount: Math.max(0, Math.floor(row.activeDaysCount || 0)),
      daysSinceLastActive: Math.max(0, Math.floor(row.daysSinceLastActive || 0)),
      rank,
      zone,
      isCurrentUser,
    };
  });
}
