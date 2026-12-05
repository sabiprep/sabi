export type ServerLeagueTier = 'unranked' | 'blue' | 'silver' | 'gold';
export type PlacedLeagueTier = 'blue' | 'silver' | 'gold';
export type LeagueMovement = 'entered' | 'promoted' | 'demoted' | 'stayed';

export interface LeagueStandingEntry {
  userId: string;
  displayName: string;
  initial: string;
  avatarColor: string;
  leagueTier: PlacedLeagueTier;
  xp: number;
  streakDays: number;
  questionsSolved: number;
  accuracyPercent: number;
  consistentWeeks: number;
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
  xp: number;
  streakDays: number;
  questionsSolved?: number;
  accuracyPercent?: number;
  consistentWeeks?: number;
  daysSinceLastActive?: number;
}

export interface LiveUserLeagueRecord {
  userId: string;
  displayName: string;
  avatarColor: string;
  leagueTier: PlacedLeagueTier;
  previousTier: ServerLeagueTier;
  movement: LeagueMovement;
  xp: number;
  weeklyXp: number;
  streakDays: number;
  questionsSolved: number;
  correctCount: number;
  accuracyPercent: number;
  consistentWeeks: number;
  daysSinceLastActive: number;
  weekKey: string;
  updatedAt: string;
}

export const LEAGUE_THRESHOLDS = {
  silverMinXp: 450,
  silverMinConsistentWeeks: 2,
  silverMinAccuracy: 55,
  goldMinXp: 1200,
  goldMinConsistentWeeks: 3,
  goldMinAccuracy: 70,
  /** Hysteresis, accuracy, and inactivity demotion thresholds */
  silverDemoteBelowXp: 380,
  silverDemoteBelowAccuracy: 45,
  goldDemoteBelowXp: 1050,
  goldDemoteBelowAccuracy: 55,
  inactivityDemoteDays: 14,
  minSampleForAccuracyDemotion: 10,
} as const;

const TIER_RANK_ORDER: Record<ServerLeagueTier, number> = {
  unranked: 0,
  blue: 1,
  silver: 2,
  gold: 3,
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
 * even if the Supabase `student_league_standings` table is sparse or lacks optional columns.
 */
const liveCrossUserLeagueRegistry = new Map<string, LiveUserLeagueRecord>();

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
  daysSinceLastActive: number;
  totalSolved: number;
  totalCorrect: number;
  accuracyPercent: number;
} {
  const weekDates = new Map<string, Set<string>>();
  let latestActiveDate: string | null = null;
  let totalSolved = 0;
  let totalCorrect = 0;

  for (const row of rows) {
    const dateKey = String(row.activityDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    const solved = Math.max(0, Number(row.questionsPracticed || 0));
    const correct = Math.max(0, Math.min(solved, Number(row.correctCount || 0)));
    const studySecs = Math.max(0, Number(row.studySeconds || 0));
    const sessions = Math.max(0, Number(row.sessionsCompleted || 0));
    totalSolved += solved;
    totalCorrect += correct;

    // Login-only days (0 questions, < 60s study, 0 sessions) never count toward consistency
    if (solved > 0 || studySecs >= 60 || sessions > 0) {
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
    daysSinceLastActive,
    totalSolved,
    totalCorrect,
    accuracyPercent,
  };
}

/**
 * Derives a candidate's authoritative league tier strictly from verified activity, XP,
 * multi-week study consistency, accuracy %, and recency.
 * Supports Unranked -> Blue -> Silver -> Gold promotion AND Gold -> Silver -> Blue demotion
 * when a candidate becomes inactive (>= 14 days) or drops below accuracy/XP thresholds.
 */
export function resolveAuthoritativeLeagueTier(params: {
  totalXp: number;
  questionsSolved: number;
  previousTier?: ServerLeagueTier | null;
  consistentWeeks?: number;
  accuracyPercent?: number;
  daysSinceLastActive?: number;
}): { tier: ServerLeagueTier; movement: LeagueMovement } {
  const xp = Math.max(0, Math.round(params.totalXp || 0));
  const solved = Math.max(0, Math.round(params.questionsSolved || 0));
  const prev: ServerLeagueTier = params.previousTier || 'unranked';
  const consistentWeeks = Math.max(0, Math.floor(params.consistentWeeks ?? 0));
  const hasAccuracy =
    typeof params.accuracyPercent === 'number' && Number.isFinite(params.accuracyPercent);
  const accuracy = hasAccuracy
    ? Math.max(0, Math.min(100, Math.round(params.accuracyPercent!)))
    : 0;
  const daysSinceLastActive = Math.max(0, Math.floor(params.daysSinceLastActive ?? 0));

  if (xp <= 0 && solved <= 0) {
    return { tier: 'unranked', movement: 'stayed' };
  }

  const isInactive = daysSinceLastActive >= LEAGUE_THRESHOLDS.inactivityDemoteDays;
  const hasAccuracySample = solved >= LEAGUE_THRESHOLDS.minSampleForAccuracyDemotion;
  const poorGoldAccuracy =
    hasAccuracy && hasAccuracySample && accuracy < LEAGUE_THRESHOLDS.goldDemoteBelowAccuracy;
  const poorSilverAccuracy =
    hasAccuracy && hasAccuracySample && accuracy < LEAGUE_THRESHOLDS.silverDemoteBelowAccuracy;

  let nextTier: PlacedLeagueTier = 'blue';

  if (isInactive) {
    if (prev === 'gold') {
      nextTier = xp >= LEAGUE_THRESHOLDS.silverDemoteBelowXp && !poorSilverAccuracy ? 'silver' : 'blue';
    } else {
      nextTier = 'blue';
    }
  } else {
    const qualifiesGoldPromotion =
      xp >= LEAGUE_THRESHOLDS.goldMinXp &&
      consistentWeeks >= LEAGUE_THRESHOLDS.goldMinConsistentWeeks &&
      accuracy >= LEAGUE_THRESHOLDS.goldMinAccuracy;
    const keepsGold =
      prev === 'gold' &&
      xp >= LEAGUE_THRESHOLDS.goldDemoteBelowXp &&
      !poorGoldAccuracy &&
      consistentWeeks >= 2;

    const qualifiesSilverPromotion =
      xp >= LEAGUE_THRESHOLDS.silverMinXp &&
      consistentWeeks >= LEAGUE_THRESHOLDS.silverMinConsistentWeeks &&
      accuracy >= LEAGUE_THRESHOLDS.silverMinAccuracy;
    const keepsSilver =
      (prev === 'silver' || prev === 'gold') &&
      xp >= LEAGUE_THRESHOLDS.silverDemoteBelowXp &&
      !poorSilverAccuracy;

    if (qualifiesGoldPromotion || keepsGold) {
      nextTier = 'gold';
    } else if (qualifiesSilverPromotion || keepsSilver) {
      nextTier = 'silver';
    } else {
      nextTier = 'blue';
    }
  }

  if (prev === 'unranked') {
    return { tier: nextTier, movement: 'entered' };
  }
  if (TIER_RANK_ORDER[nextTier] > TIER_RANK_ORDER[prev]) {
    return { tier: nextTier, movement: 'promoted' };
  }
  if (TIER_RANK_ORDER[nextTier] < TIER_RANK_ORDER[prev]) {
    return { tier: nextTier, movement: 'demoted' };
  }
  return { tier: nextTier, movement: 'stayed' };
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
 * Returns null if the user has zero XP and zero solved questions (unranked).
 */
export function upsertLiveUserLeaguePerformance(params: {
  userId: string;
  displayName?: string | null;
  totalXp: number;
  weeklyXp?: number;
  streakDays: number;
  questionsSolved: number;
  correctCount?: number;
  accuracyPercent?: number;
  consistentWeeks?: number;
  daysSinceLastActive?: number;
  previousTierOverride?: ServerLeagueTier | null;
}): LiveUserLeagueRecord | null {
  const existing = liveCrossUserLeagueRegistry.get(params.userId);
  const previousTier: ServerLeagueTier =
    params.previousTierOverride || existing?.leagueTier || 'unranked';
  const totalXp = Math.max(0, Math.round(params.totalXp || 0));
  const questionsSolved = Math.max(0, Math.round(params.questionsSolved || 0));

  const correctCount =
    typeof params.correctCount === 'number'
      ? Math.max(0, Math.min(questionsSolved, Math.round(params.correctCount)))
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

  const daysSinceLastActive =
    typeof params.daysSinceLastActive === 'number' && Number.isFinite(params.daysSinceLastActive)
      ? Math.max(0, Math.floor(params.daysSinceLastActive))
      : existing?.daysSinceLastActive || 0;

  const derived = resolveAuthoritativeLeagueTier({
    totalXp,
    questionsSolved,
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
    xp: totalXp,
    weeklyXp: Math.max(0, Math.round(params.weeklyXp ?? totalXp)),
    streakDays: Math.max(0, Math.round(params.streakDays || 0)),
    questionsSolved,
    correctCount,
    accuracyPercent,
    consistentWeeks,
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

/**
 * Merges database rows from `student_league_standings` (and any aggregated `student_daily_usage` rows)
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
    if (row.leagueTier !== tier) continue;
    if ((row.xp || 0) <= 0 && (row.questionsSolved || 0) <= 0) continue;

    byUser.set(row.userId, {
      userId: row.userId,
      displayName: sanitizeDisplayFirstName(row.displayName),
      avatarColor: row.avatarColor || pickAvatarColorForUser(row.userId),
      leagueTier: tier,
      xp: Math.max(0, Math.round(row.xp || 0)),
      streakDays: Math.max(0, Math.round(row.streakDays || 0)),
      questionsSolved: Math.max(0, Math.round(row.questionsSolved || 0)),
      accuracyPercent: Math.max(0, Math.min(100, Math.round(row.accuracyPercent || 0))),
      consistentWeeks: Math.max(0, Math.floor(row.consistentWeeks || 0)),
      daysSinceLastActive: Math.max(0, Math.floor(row.daysSinceLastActive || 0)),
    });
  }

  for (const live of liveCrossUserLeagueRegistry.values()) {
    if (live.leagueTier !== tier) {
      if (byUser.has(live.userId)) {
        byUser.delete(live.userId);
      }
      continue;
    }

    const prev = byUser.get(live.userId);
    byUser.set(live.userId, {
      userId: live.userId,
      displayName: sanitizeDisplayFirstName(
        live.displayName !== 'Scholar' ? live.displayName : prev?.displayName || live.displayName
      ),
      avatarColor: prev?.avatarColor || live.avatarColor,
      leagueTier: tier,
      xp: Math.max(prev?.xp || 0, live.xp),
      streakDays: Math.max(prev?.streakDays || 0, live.streakDays),
      questionsSolved: Math.max(prev?.questionsSolved || 0, live.questionsSolved),
      accuracyPercent:
        live.accuracyPercent > 0 ? live.accuracyPercent : prev?.accuracyPercent || 0,
      consistentWeeks: Math.max(prev?.consistentWeeks || 0, live.consistentWeeks),
      daysSinceLastActive: Math.min(
        prev?.daysSinceLastActive ?? live.daysSinceLastActive,
        live.daysSinceLastActive
      ),
    });
  }

  return Array.from(byUser.values());
}

export function annotateStandingsWithZones(
  rows: RawLeagueStandingRow[],
  tier: PlacedLeagueTier,
  currentUserId: string
): LeagueStandingEntry[] {
  const sorted = [...rows].sort(
    (a, b) =>
      b.xp - a.xp ||
      (b.accuracyPercent || 0) - (a.accuracyPercent || 0) ||
      (b.questionsSolved || 0) - (a.questionsSolved || 0) ||
      b.streakDays - a.streakDays
  );
  const total = sorted.length;
  const promoteSlots = tier === 'gold' ? 0 : Math.min(5, Math.max(1, Math.ceil(total * 0.35)));
  const demoteSlots = tier === 'blue' || total < 4 ? 0 : Math.min(3, Math.floor(total * 0.25));

  return sorted.map((row, idx) => {
    const rank = idx + 1;
    let zone: 'promote' | 'safe' | 'demote' = 'safe';
    if (promoteSlots > 0 && rank <= promoteSlots) {
      zone = 'promote';
    } else if (demoteSlots > 0 && rank > total - demoteSlots) {
      zone = 'demote';
    }

    const safeName = sanitizeDisplayFirstName(row.displayName);
    const isCurrentUser = row.userId === currentUserId;

    return {
      userId: isCurrentUser ? row.userId : `peer_${idx + 1}`,
      displayName: isCurrentUser ? `${safeName} (You)` : safeName,
      initial: safeName.charAt(0).toUpperCase() || 'S',
      avatarColor: isCurrentUser ? '#711AE3' : row.avatarColor || pickAvatarColorForUser(row.userId),
      leagueTier: tier,
      xp: Math.max(0, Math.round(row.xp || 0)),
      streakDays: Math.max(0, Math.round(row.streakDays || 0)),
      questionsSolved: Math.max(0, Math.round(row.questionsSolved || 0)),
      accuracyPercent: Math.max(0, Math.min(100, Math.round(row.accuracyPercent || 0))),
      consistentWeeks: Math.max(0, Math.floor(row.consistentWeeks || 0)),
      daysSinceLastActive: Math.max(0, Math.floor(row.daysSinceLastActive || 0)),
      rank,
      zone,
      isCurrentUser,
    };
  });
}
