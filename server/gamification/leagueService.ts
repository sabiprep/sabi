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
  weekKey: string;
  updatedAt: string;
}

export const LEAGUE_THRESHOLDS = {
  silverMinXp: 450,
  goldMinXp: 1200,
  /** Hysteresis buffer so minor fluctuations don't flicker tiers unfairly */
  silverDemoteBelowXp: 380,
  goldDemoteBelowXp: 1050,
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

export function getCurrentIsoWeekKey(now = new Date()): string {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Derives a candidate's authoritative league tier strictly from verified activity & XP.
 * Supports Unranked -> Blue -> Silver -> Gold promotion AND Gold -> Silver -> Blue demotion
 * if performance drops below tier maintenance thresholds.
 */
export function resolveAuthoritativeLeagueTier(params: {
  totalXp: number;
  questionsSolved: number;
  previousTier?: ServerLeagueTier | null;
}): { tier: ServerLeagueTier; movement: LeagueMovement } {
  const xp = Math.max(0, Math.round(params.totalXp || 0));
  const solved = Math.max(0, Math.round(params.questionsSolved || 0));
  const prev: ServerLeagueTier = params.previousTier || 'unranked';

  if (xp <= 0 && solved <= 0) {
    return { tier: 'unranked', movement: 'stayed' };
  }

  let nextTier: PlacedLeagueTier = 'blue';
  if (xp >= LEAGUE_THRESHOLDS.goldMinXp) {
    nextTier = 'gold';
  } else if (prev === 'gold' && xp >= LEAGUE_THRESHOLDS.goldDemoteBelowXp) {
    nextTier = 'gold';
  } else if (xp >= LEAGUE_THRESHOLDS.silverMinXp) {
    nextTier = 'silver';
  } else if (prev === 'silver' && xp >= LEAGUE_THRESHOLDS.silverDemoteBelowXp) {
    nextTier = 'silver';
  } else {
    nextTier = 'blue';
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
  previousTierOverride?: ServerLeagueTier | null;
}): LiveUserLeagueRecord | null {
  const existing = liveCrossUserLeagueRegistry.get(params.userId);
  const previousTier: ServerLeagueTier =
    params.previousTierOverride || existing?.leagueTier || 'unranked';
  const totalXp = Math.max(0, Math.round(params.totalXp || 0));
  const questionsSolved = Math.max(0, Math.round(params.questionsSolved || 0));

  const derived = resolveAuthoritativeLeagueTier({
    totalXp,
    questionsSolved,
    previousTier,
  });

  if (derived.tier === 'unranked') {
    liveCrossUserLeagueRegistry.delete(params.userId);
    return null;
  }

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
    });
  }

  for (const live of liveCrossUserLeagueRegistry.values()) {
    if (live.leagueTier !== tier) {
      // If a user promoted or demoted out of this tier in the live registry, remove stale DB row from old tier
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
      rank,
      zone,
      isCurrentUser,
    };
  });
}
