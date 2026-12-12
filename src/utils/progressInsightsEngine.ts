import { CALIBRATION_MIN_SOLVED, type MasteryStage } from './adaptiveTwinEngine';
import { apiFetch } from './apiClient';
import {
  loadDiagnosticBaseline,
  loadMistakesVault,
  type MistakeVaultEntry,
} from './cbtAndCustomEngine';
import { getEvidenceGateState, getRealUserProgress } from './userProgressStore';
import { readScopedItem, writeScopedItem } from './accountStorage';
import {
  getWonderlandDashboardState,
  normalizeClientLeagueTier,
  type LeagueRow,
  type LeagueTierId,
  type SubjectMasteryItem,
} from './wonderlandStudentState';
import type { LeagueInactivityStatus } from '../../shared/leagueScoring';

export type PlacedLeagueTier = 'novice' | 'challenger' | 'contender' | 'master' | 'legend';
export type LeagueMovement = 'entered' | 'promoted' | 'demoted' | 'stayed';

export const PLACED_LEAGUE_TIERS: readonly PlacedLeagueTier[] = [
  'novice',
  'challenger',
  'contender',
  'master',
  'legend',
] as const;

export interface LeagueTierMeta {
  id: PlacedLeagueTier;
  name: string;
  shortLabel: string;
  minScore: number;
  minConsistentWeeks: number;
  minAccuracyPercent: number;
  demoteBelowScore: number | null;
  demoteBelowAccuracy: number | null;
  promoteTarget: string | null;
  demoteTarget: string | null;
  tagline: string;
  bannerBg: string;
  bannerShadow: string;
  badgeBg: string;
  badgeText: string;
}

export interface MultiTierLeagueSnapshot {
  currentTier: LeagueTierId;
  previousTier: LeagueTierId;
  movement: LeagueMovement;
  isPlaced: boolean;
  leagueScore: number;
  xpBalance: number;
  streakDays: number;
  sessionsCompleted: number;
  activeDaysCount: number;
  consistentWeeks: number;
  activeDaysThisWeek: number;
  accuracyPercent: number;
  daysSinceLastActive: number;
  inactivityStatus: LeagueInactivityStatus;
  inactivityWarning: string | null;
  decayMultiplier: number;
  promotionBlockReason: string | null;
  currentRank: number | null;
  currentZone: 'promote' | 'safe' | 'demote' | null;
  daysLeftInWeek: number;
  scoreToNextTier: number;
  /** @deprecated Kept for backwards compatibility — reflects scoreToNextTier */
  xpToNextTier: number;
  nextTierName: string | null;
  tables: Record<PlacedLeagueTier, LeagueRow[]>;
  syncSource: 'local' | 'supabase';
}

export interface TopicInsightRow {
  topicLabel: string;
  solved: number;
  correct: number;
  missed: number;
  accuracy: number;
  status: 'critical' | 'needs-work' | 'strong';
  missedInVault: number;
  lastPracticedAt?: string;
}

export interface SubjectRatingInsight {
  subject: SubjectMasteryItem;
  readinessLabel:
    | 'Not Started'
    | 'Gathering Evidence'
    | 'Calibrating'
    | 'Needs Urgent Focus'
    | 'Building Momentum'
    | 'Exam Ready'
    | 'Distinction Track';
  readinessTone: 'neutral' | 'danger' | 'amber' | 'emerald' | 'purple';
  topics: TopicInsightRow[];
  weakTopics: TopicInsightRow[];
  strongTopics: TopicInsightRow[];
  mistakes: MistakeVaultEntry[];
  aiSummary: string;
  recommendedAction: string;
  primaryWeakTopic: string | null;
}

export interface SubjectRatingsDashboardSnapshot {
  averageMastery: number;
  attemptedSubjectsCount: number;
  totalSolved: number;
  totalCorrect: number;
  totalMissedVault: number;
  activePracticeDays: number;
  requiredPracticeDays: number;
  daysRemainingForEvidence: number;
  isEvidenceUnlocked: boolean;
  evidenceStatusLabel: string;
  evidencePromptMessage: string;
  weakestSubject: SubjectRatingInsight | null;
  subjects: SubjectRatingInsight[];
}

const LAST_LEAGUE_TIER_KEY = 'sabi_league_last_tier_v1';
export const REMOTE_LEAGUE_CACHE_KEY = 'sabi_remote_league_cache_v1';

export const LEAGUE_TIER_META: Record<PlacedLeagueTier, LeagueTierMeta> = {
  novice: {
    id: 'novice',
    name: 'Novice League',
    shortLabel: 'Novice',
    minScore: 1,
    minConsistentWeeks: 0,
    minAccuracyPercent: 0,
    demoteBelowScore: null,
    demoteBelowAccuracy: null,
    promoteTarget: 'Challenger League',
    demoteTarget: null,
    tagline: 'Entry division — reach 220+ League Score & >= 45% accuracy to advance to Challenger.',
    bannerBg: '#3B0D91',
    bannerShadow: '#23055B',
    badgeBg: '#EFE6FF',
    badgeText: '#6C19E5',
  },
  challenger: {
    id: 'challenger',
    name: 'Challenger League',
    shortLabel: 'Challenger',
    minScore: 220,
    minConsistentWeeks: 0,
    minAccuracyPercent: 45,
    demoteBelowScore: 170,
    demoteBelowAccuracy: 40,
    promoteTarget: 'Contender League',
    demoteTarget: 'Novice League',
    tagline: '550+ Score, 1 consistent week & >= 55% accuracy promotes to Contender.',
    bannerBg: '#4F1DC9',
    bannerShadow: '#370F9E',
    badgeBg: '#F3EAFF',
    badgeText: '#4F1DC9',
  },
  contender: {
    id: 'contender',
    name: 'Contender League',
    shortLabel: 'Contender',
    minScore: 550,
    minConsistentWeeks: 1,
    minAccuracyPercent: 55,
    demoteBelowScore: 460,
    demoteBelowAccuracy: 45,
    promoteTarget: 'Master League',
    demoteTarget: 'Challenger League',
    tagline: '1,000+ Score, 2 consistent weeks & >= 65% accuracy promotes to Master.',
    bannerBg: '#260559',
    bannerShadow: '#170338',
    badgeBg: '#F4EFFC',
    badgeText: '#3B0D91',
  },
  master: {
    id: 'master',
    name: 'Master League',
    shortLabel: 'Master',
    minScore: 1000,
    minConsistentWeeks: 2,
    minAccuracyPercent: 65,
    demoteBelowScore: 850,
    demoteBelowAccuracy: 55,
    promoteTarget: 'Legend League',
    demoteTarget: 'Contender League',
    tagline: '1,650+ Score, 3 consistent weeks & >= 75% accuracy unlocks Legend League.',
    bannerBg: '#047857',
    bannerShadow: '#065F46',
    badgeBg: '#D1FAE5',
    badgeText: '#065F46',
  },
  legend: {
    id: 'legend',
    name: 'Legend League',
    shortLabel: 'Legend',
    minScore: 1650,
    minConsistentWeeks: 3,
    minAccuracyPercent: 75,
    demoteBelowScore: 1450,
    demoteBelowAccuracy: 65,
    promoteTarget: null,
    demoteTarget: 'Master League',
    tagline: 'Apex JAMB mastery tier — hold >= 65% accuracy & stay active (< 14d gap) to keep Legend.',
    bannerBg: '#C2410C',
    bannerShadow: '#9A3412',
    badgeBg: '#FEF3C7',
    badgeText: '#92400E',
  },
};

const TIER_ORDER: Record<LeagueTierId, number> = {
  unranked: 0,
  novice: 1,
  challenger: 2,
  contender: 3,
  master: 4,
  legend: 5,
};

function computeDaysLeftInWeek(): number {
  const now = new Date();
  const jsDay = now.getDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 1 : 8 - jsDay;
}

export interface RemoteLeagueCachedMeta {
  inactivityStatus?: LeagueInactivityStatus;
  inactivityDays?: number;
  inactivityWarning?: string | null;
  decayMultiplier?: number;
  currentUserTier?: LeagueTierId;
  currentUserScore?: number;
}

export function loadCachedRemoteLeagueTables(): {
  tables: Partial<Record<PlacedLeagueTier, LeagueRow[]>>;
  source: 'supabase' | 'local';
  meta?: RemoteLeagueCachedMeta;
} {
  try {
    const raw = readScopedItem(REMOTE_LEAGUE_CACHE_KEY);
    if (!raw) return { tables: {}, source: 'local' };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.tables) {
      return { tables: {}, source: 'local' };
    }
    const rawTables = parsed.tables as Record<string, LeagueRow[]>;
    const normalized: Partial<Record<PlacedLeagueTier, LeagueRow[]>> = {};
    for (const [key, list] of Object.entries(rawTables)) {
      const mappedKey = normalizeClientLeagueTier(key);
      if (mappedKey && mappedKey !== 'unranked' && Array.isArray(list)) {
        normalized[mappedKey] = list;
      }
    }
    return {
      tables: normalized,
      source: parsed.source === 'supabase' ? 'supabase' : 'local',
      meta: parsed.meta && typeof parsed.meta === 'object' ? (parsed.meta as RemoteLeagueCachedMeta) : undefined,
    };
  } catch {
    return { tables: {}, source: 'local' };
  }
}

export function saveCachedRemoteLeagueTables(
  tables: Partial<Record<PlacedLeagueTier | 'blue' | 'silver' | 'gold', LeagueRow[]>>,
  source: 'supabase' | 'local' = 'supabase',
  meta?: RemoteLeagueCachedMeta
): void {
  try {
    const existing = loadCachedRemoteLeagueTables();
    const incomingNormalized: Partial<Record<PlacedLeagueTier, LeagueRow[]>> = {};
    for (const [key, list] of Object.entries(tables)) {
      const mappedKey = normalizeClientLeagueTier(key);
      if (mappedKey && mappedKey !== 'unranked' && Array.isArray(list)) {
        incomingNormalized[mappedKey] = list;
      }
    }
    const merged: Partial<Record<PlacedLeagueTier, LeagueRow[]>> = {
      ...existing.tables,
      ...incomingNormalized,
    };
    const mergedMeta: RemoteLeagueCachedMeta | undefined =
      meta || existing.meta ? { ...(existing.meta || {}), ...(meta || {}) } : undefined;
    writeScopedItem(
      REMOTE_LEAGUE_CACHE_KEY,
      JSON.stringify({
        tables: merged,
        source,
        ...(mergedMeta ? { meta: mergedMeta } : {}),
        updatedAt: new Date().toISOString(),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

function buildTierTable(
  tier: PlacedLeagueTier,
  currentUserTier: LeagueTierId,
  firstName: string,
  leagueScore: number,
  xpBalance: number,
  questionsSolved: number,
  correctCount: number,
  sessionsCompleted: number,
  accuracyPercent: number,
  streakDays: number,
  consistentWeeks: number,
  remoteRows?: LeagueRow[]
): LeagueRow[] {
  if (remoteRows && remoteRows.length >= 1) {
    return remoteRows;
  }

  // Zero fake peer bots: offline/solo state displays only the real placed student row (or empty cohort).
  if (currentUserTier !== tier) {
    return [];
  }

  const initial = firstName.charAt(0).toUpperCase() || 'S';
  return [
    {
      rank: 1,
      name: `${firstName} (You)`,
      initial,
      avatarBg: '#711AE3',
      leagueScore,
      xp: xpBalance,
      questionsSolved,
      correctCount,
      sessionsCompleted,
      accuracyPercent,
      streakDays,
      consistentWeeks,
      isCurrentUser: true,
      zone: 'safe',
    },
  ];
}

function readPreviousTier(): LeagueTierId {
  return normalizeClientLeagueTier(readScopedItem(LAST_LEAGUE_TIER_KEY)) || 'unranked';
}

function writePreviousTier(tier: LeagueTierId): void {
  writeScopedItem(LAST_LEAGUE_TIER_KEY, tier);
}

export function getMultiTierLeagueSnapshot(options?: {
  remoteTables?: Partial<Record<PlacedLeagueTier, LeagueRow[]>>;
  syncSource?: 'local' | 'supabase';
}): MultiTierLeagueSnapshot {
  const dashboard = getWonderlandDashboardState();
  const realProgress = getRealUserProgress();
  const cachedRemote = loadCachedRemoteLeagueTables();
  const effectiveRemoteTables: Partial<Record<PlacedLeagueTier, LeagueRow[]>> = {
    ...cachedRemote.tables,
    ...(options?.remoteTables || {}),
  };

  const totalSolved = Object.values(realProgress.subjectStats).reduce(
    (sum, s) => sum + (s?.solved || 0),
    0
  );
  const totalCorrect = Object.values(realProgress.subjectStats).reduce(
    (sum, s) => sum + (s?.correct || 0),
    0
  );
  const accuracyPercent =
    totalSolved > 0 ? Math.max(0, Math.min(100, Math.round((totalCorrect / totalSolved) * 100))) : 0;

  const currentTier = dashboard.leagueTier;
  const previousTier = readPreviousTier();

  let movement: LeagueMovement = 'stayed';
  if (previousTier === 'unranked' && currentTier !== 'unranked') {
    movement = 'entered';
  } else if (TIER_ORDER[currentTier] > TIER_ORDER[previousTier]) {
    movement = 'promoted';
  } else if (TIER_ORDER[currentTier] < TIER_ORDER[previousTier] && currentTier !== 'unranked') {
    movement = 'demoted';
  }

  if (currentTier !== previousTier) {
    writePreviousTier(currentTier);
  }

  const tables: Record<PlacedLeagueTier, LeagueRow[]> = {
    novice: buildTierTable(
      'novice',
      currentTier,
      dashboard.firstName,
      dashboard.leagueScore,
      dashboard.xpBalance,
      totalSolved,
      totalCorrect,
      dashboard.sessionsCompleted,
      accuracyPercent,
      dashboard.streakDays,
      dashboard.consistentWeeks,
      effectiveRemoteTables.novice
    ),
    challenger: buildTierTable(
      'challenger',
      currentTier,
      dashboard.firstName,
      dashboard.leagueScore,
      dashboard.xpBalance,
      totalSolved,
      totalCorrect,
      dashboard.sessionsCompleted,
      accuracyPercent,
      dashboard.streakDays,
      dashboard.consistentWeeks,
      effectiveRemoteTables.challenger
    ),
    contender: buildTierTable(
      'contender',
      currentTier,
      dashboard.firstName,
      dashboard.leagueScore,
      dashboard.xpBalance,
      totalSolved,
      totalCorrect,
      dashboard.sessionsCompleted,
      accuracyPercent,
      dashboard.streakDays,
      dashboard.consistentWeeks,
      effectiveRemoteTables.contender
    ),
    master: buildTierTable(
      'master',
      currentTier,
      dashboard.firstName,
      dashboard.leagueScore,
      dashboard.xpBalance,
      totalSolved,
      totalCorrect,
      dashboard.sessionsCompleted,
      accuracyPercent,
      dashboard.streakDays,
      dashboard.consistentWeeks,
      effectiveRemoteTables.master
    ),
    legend: buildTierTable(
      'legend',
      currentTier,
      dashboard.firstName,
      dashboard.leagueScore,
      dashboard.xpBalance,
      totalSolved,
      totalCorrect,
      dashboard.sessionsCompleted,
      accuracyPercent,
      dashboard.streakDays,
      dashboard.consistentWeeks,
      effectiveRemoteTables.legend
    ),
  };

  let currentRank: number | null = null;
  let currentZone: 'promote' | 'safe' | 'demote' | null = null;
  if (currentTier !== 'unranked') {
    const myRow = tables[currentTier].find(r => r.isCurrentUser);
    currentRank = myRow?.rank ?? null;
    currentZone = myRow?.zone ?? null;
  }

  let scoreToNextTier = 0;
  let nextTierName: string | null = null;
  let promotionBlockReason: string | null = null;

  const checkNextTierRequirements = (nextId: PlacedLeagueTier) => {
    const meta = LEAGUE_TIER_META[nextId];
    scoreToNextTier = Math.max(0, meta.minScore - dashboard.leagueScore);
    nextTierName = meta.name;
    if (dashboard.daysSinceLastActive >= 14) {
      promotionBlockReason = `Inactive for 14+ days — complete a session today to unlock ${meta.shortLabel}`;
    } else if (dashboard.consistentWeeks < meta.minConsistentWeeks) {
      promotionBlockReason = `Needs ${meta.minConsistentWeeks - dashboard.consistentWeeks} more consistent week(s) (5+ study days/week)`;
    } else if (
      (nextId !== 'challenger' || totalSolved >= 10) &&
      accuracyPercent < meta.minAccuracyPercent
    ) {
      promotionBlockReason = `Needs ${meta.minAccuracyPercent}%+ overall accuracy (currently ${accuracyPercent}%)`;
    }
  };

  if (currentTier === 'unranked') {
    scoreToNextTier = 1;
    nextTierName = 'Novice League';
  } else if (currentTier === 'novice') {
    checkNextTierRequirements('challenger');
  } else if (currentTier === 'challenger') {
    checkNextTierRequirements('contender');
  } else if (currentTier === 'contender') {
    checkNextTierRequirements('master');
  } else if (currentTier === 'master') {
    checkNextTierRequirements('legend');
  }

  const effectiveSource: 'local' | 'supabase' =
    options?.syncSource === 'supabase' || cachedRemote.source === 'supabase'
      ? 'supabase'
      : 'local';

  const remoteMeta = cachedRemote.meta;
  const inactivityStatus =
    (effectiveSource === 'supabase' && remoteMeta?.inactivityStatus) ||
    dashboard.inactivityStatus;
  const daysSinceLastActive =
    effectiveSource === 'supabase' && typeof remoteMeta?.inactivityDays === 'number'
      ? remoteMeta.inactivityDays
      : dashboard.daysSinceLastActive;
  const inactivityWarning =
    effectiveSource === 'supabase' && remoteMeta?.inactivityWarning !== undefined
      ? remoteMeta.inactivityWarning
      : dashboard.inactivityWarning;
  const decayMultiplier =
    effectiveSource === 'supabase' && typeof remoteMeta?.decayMultiplier === 'number'
      ? remoteMeta.decayMultiplier
      : dashboard.decayMultiplier;
  const authoritativeLeagueScore =
    effectiveSource === 'supabase' && typeof remoteMeta?.currentUserScore === 'number'
      ? remoteMeta.currentUserScore
      : dashboard.leagueScore;

  return {
    currentTier,
    previousTier,
    movement,
    isPlaced: currentTier !== 'unranked',
    leagueScore: authoritativeLeagueScore,
    xpBalance: dashboard.xpBalance,
    streakDays: dashboard.streakDays,
    sessionsCompleted: dashboard.sessionsCompleted,
    activeDaysCount: dashboard.activeDaysCount,
    consistentWeeks: dashboard.consistentWeeks,
    activeDaysThisWeek: dashboard.activeDaysThisWeek,
    accuracyPercent,
    daysSinceLastActive,
    inactivityStatus,
    inactivityWarning,
    decayMultiplier,
    promotionBlockReason,
    currentRank,
    currentZone,
    daysLeftInWeek: computeDaysLeftInWeek(),
    scoreToNextTier,
    xpToNextTier: scoreToNextTier,
    nextTierName,
    tables,
    syncSource: effectiveSource,
  };
}

interface RemoteStandingRowDto {
  rank: number;
  displayName: string;
  initial: string;
  avatarColor: string;
  leagueScore?: number;
  xp: number;
  streakDays?: number;
  questionsSolved?: number;
  correctCount?: number;
  sessionsCompleted?: number;
  accuracyPercent?: number;
  consistentWeeks?: number;
  isCurrentUser?: boolean;
  zone?: 'promote' | 'safe' | 'demote';
}

function mapRemoteStandingRow(row: RemoteStandingRowDto): LeagueRow {
  return {
    rank: row.rank,
    name: row.displayName,
    initial: row.initial,
    avatarBg: row.avatarColor,
    leagueScore: typeof row.leagueScore === 'number' ? row.leagueScore : undefined,
    xp: row.xp,
    questionsSolved: typeof row.questionsSolved === 'number' ? row.questionsSolved : undefined,
    correctCount: typeof row.correctCount === 'number' ? row.correctCount : undefined,
    sessionsCompleted:
      typeof row.sessionsCompleted === 'number' ? row.sessionsCompleted : undefined,
    accuracyPercent: typeof row.accuracyPercent === 'number' ? row.accuracyPercent : undefined,
    streakDays: typeof row.streakDays === 'number' ? row.streakDays : undefined,
    consistentWeeks: typeof row.consistentWeeks === 'number' ? row.consistentWeeks : undefined,
    isCurrentUser: row.isCurrentUser,
    zone: row.zone,
  };
}

/**
 * Automatically synchronizes the signed-in student's real performance snapshot
 * (verified correct answers, accuracy %, session completions, streak, consistency)
 * to `/api/gamification/league/sync`, refreshes all 5 cross-user tiers from `/api/gamification/league`,
 * caches standings locally, and notifies active League / Progress listeners.
 */
export async function syncGamificationSnapshot(
  tier?: PlacedLeagueTier
): Promise<{
  standings: LeagueRow[];
  allTiers?: Partial<Record<PlacedLeagueTier, LeagueRow[]>>;
  currentTier?: LeagueTierId;
  currentScore?: number;
  source: 'supabase' | 'local';
}> {
  const dashboard = getWonderlandDashboardState();
  const realProgress = getRealUserProgress();
  const targetTier: PlacedLeagueTier =
    tier || (dashboard.leagueTier === 'unranked' ? 'novice' : dashboard.leagueTier);

  const totalSolved = Object.values(realProgress.subjectStats).reduce(
    (sum, s) => sum + (s?.solved || 0),
    0
  );
  const totalCorrect = Object.values(realProgress.subjectStats).reduce(
    (sum, s) => sum + (s?.correct || 0),
    0
  );
  const accuracyPercent =
    totalSolved > 0
      ? Math.max(0, Math.min(100, Math.round((totalCorrect / totalSolved) * 100)))
      : 0;

  try {
    if (
      dashboard.xpBalance > 0 ||
      dashboard.totalQuestionsSolved > 0 ||
      dashboard.sessionsCompleted > 0
    ) {
      await apiFetch('/api/gamification/league/sync', {
        method: 'POST',
        body: JSON.stringify({
          totalXp: dashboard.xpBalance,
          weeklyXp: dashboard.xpBalance,
          streakDays: dashboard.streakDays,
          questionsSolved: dashboard.totalQuestionsSolved,
          correctCount: totalCorrect,
          sessionsCompleted: dashboard.sessionsCompleted,
          accuracyPercent,
          consistentWeeks: dashboard.consistentWeeks,
          activeDaysCount: dashboard.activeDaysCount,
          daysSinceLastActive: dashboard.daysSinceLastActive,
          displayName: dashboard.firstName,
        }),
      }).catch(() => {});
    }

    const res = await apiFetch(`/api/gamification/league?tier=${targetTier}`, {
      method: 'GET',
    });
    if (!res.ok) {
      return { standings: [], source: 'local' };
    }
    const payload = (await res.json()) as {
      source?: string;
      currentUserTier?: string;
      currentUserScore?: number;
      inactivityStatus?: LeagueInactivityStatus;
      inactivityDays?: number;
      inactivityWarning?: string | null;
      decayMultiplier?: number;
      standings?: RemoteStandingRowDto[];
      allTiers?: Partial<Record<PlacedLeagueTier, RemoteStandingRowDto[]>>;
    };

    if (payload.source === 'supabase') {
      const mappedStandings: LeagueRow[] = Array.isArray(payload.standings)
        ? payload.standings.map(mapRemoteStandingRow)
        : [];

      const mappedAllTiers: Partial<Record<PlacedLeagueTier, LeagueRow[]>> = {};
      if (payload.allTiers && typeof payload.allTiers === 'object') {
        PLACED_LEAGUE_TIERS.forEach(t => {
          const rawList = payload.allTiers?.[t];
          if (Array.isArray(rawList)) {
            mappedAllTiers[t] = rawList.map(mapRemoteStandingRow);
          }
        });
      }
      if (!mappedAllTiers[targetTier] && mappedStandings.length > 0) {
        mappedAllTiers[targetTier] = mappedStandings;
      }

      if (
        mappedStandings.length > 0 ||
        Object.values(mappedAllTiers).some(list => Array.isArray(list) && list.length > 0)
      ) {
        saveCachedRemoteLeagueTables(mappedAllTiers, 'supabase', {
          inactivityStatus: payload.inactivityStatus,
          inactivityDays: payload.inactivityDays,
          inactivityWarning: payload.inactivityWarning ?? null,
          decayMultiplier: payload.decayMultiplier,
          currentUserTier: normalizeClientLeagueTier(payload.currentUserTier),
          currentUserScore:
            typeof payload.currentUserScore === 'number' ? payload.currentUserScore : undefined,
        });
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new Event('sabi-league-updated'));
        }
        return {
          standings: mappedStandings,
          allTiers: mappedAllTiers,
          currentTier: normalizeClientLeagueTier(payload.currentUserTier),
          currentScore:
            typeof payload.currentUserScore === 'number' ? payload.currentUserScore : undefined,
          source: 'supabase',
        };
      }
    }
  } catch {
    // Offline or unauthenticated — keep seamless local state
  }

  return { standings: [], source: 'local' };
}

/**
 * Alias kept for backwards compatibility with existing imports.
 */
export const syncAndFetchRemoteLeague = syncGamificationSnapshot;

function classifyReadiness(
  percent: number,
  hasRealData: boolean,
  masteryStage: MasteryStage,
  isEvidenceUnlocked = true
): {
  label: SubjectRatingInsight['readinessLabel'];
  tone: SubjectRatingInsight['readinessTone'];
} {
  if (!hasRealData || masteryStage === 'unassessed') return { label: 'Not Started', tone: 'neutral' };
  if (!isEvidenceUnlocked || masteryStage === 'calibrating') return { label: 'Calibrating', tone: 'amber' };
  if (percent >= 82) return { label: 'Distinction Track', tone: 'purple' };
  if (percent >= 68) return { label: 'Exam Ready', tone: 'emerald' };
  if (percent >= 50) return { label: 'Building Momentum', tone: 'amber' };
  return { label: 'Needs Urgent Focus', tone: 'danger' };
}

/**
 * Computes real Subject Performance Ratings & tap-to-inspect Topic Weakness Insights
 * directly from userProgressStore.subjectStats, userProgressStore.topicStats, and Mistakes Vault.
 */
export function getSubjectRatingsSnapshot(): SubjectRatingsDashboardSnapshot {
  const dashboard = getWonderlandDashboardState();
  const progress = getRealUserProgress();
  const evidenceGate = getEvidenceGateState(progress);
  const mistakes = loadMistakesVault();
  const diagnostic = loadDiagnosticBaseline();

  const insights: SubjectRatingInsight[] = dashboard.subjects.map(subj => {
    const rawTopics = progress.topicStats[subj.canonicalName] || {};
    const subjMistakes = mistakes.filter(
      m => m.subjectCanonical.toLowerCase() === subj.canonicalName.toLowerCase()
    );

    const vaultCountByTopic = new Map<string, number>();
    subjMistakes.forEach(m => {
      const key = (m.topicLabel || 'Core Syllabus').trim();
      vaultCountByTopic.set(key, (vaultCountByTopic.get(key) || 0) + (m.missedCount || 1));
    });

    const topicMap = new Map<string, TopicInsightRow>();

    Object.entries(rawTopics).forEach(([topicLabel, stat]) => {
      const solved = stat?.solved || 0;
      const correct = stat?.correct || 0;
      const missed = Math.max(0, solved - correct);
      const accuracy = solved > 0 ? Math.round((correct / solved) * 100) : 0;
      const missedInVault = vaultCountByTopic.get(topicLabel) || 0;
      const status: TopicInsightRow['status'] =
        accuracy < 55 || missedInVault >= 2
          ? 'critical'
          : accuracy < 75 || missed > 0
          ? 'needs-work'
          : 'strong';

      topicMap.set(topicLabel, {
        topicLabel,
        solved,
        correct,
        missed,
        accuracy,
        status,
        missedInVault,
        lastPracticedAt: stat?.lastPracticedAt,
      });
    });

    // Include any Mistakes Vault topics not yet in topicStats
    subjMistakes.forEach(m => {
      const topicLabel = (m.topicLabel || 'Core Syllabus').trim();
      if (!topicMap.has(topicLabel)) {
        topicMap.set(topicLabel, {
          topicLabel,
          solved: Math.max(1, m.missedCount || 1),
          correct: 0,
          missed: Math.max(1, m.missedCount || 1),
          accuracy: 0,
          status: 'critical',
          missedInVault: m.missedCount || 1,
          lastPracticedAt: m.lastMissedAt,
        });
      }
    });

    const topics = Array.from(topicMap.values()).sort(
      (a, b) => a.accuracy - b.accuracy || b.missedInVault - a.missedInVault || b.missed - a.missed
    );
    const weakTopics = topics.filter(t => t.status !== 'strong');
    const strongTopics = topics.filter(t => t.status === 'strong');
    const primaryWeakTopic = weakTopics[0]?.topicLabel || null;

    const readiness = classifyReadiness(
      subj.percent,
      subj.hasRealData,
      subj.masteryStage,
      evidenceGate.isEvidenceUnlocked
    );

    let aiSummary = '';
    let recommendedAction = '';

    if (!subj.hasRealData) {
      aiSummary = `You haven't solved any ${subj.displayLabel} questions yet. Practise consistently across ${evidenceGate.requiredPracticeDays} active days and complete ${CALIBRATION_MIN_SOLVED} questions so SABI can gather real evidence and grade your true JAMB level.`;
      recommendedAction = `Start a ${subj.displayLabel} baseline drill`;
    } else if (!evidenceGate.isEvidenceUnlocked) {
      const weakNote =
        weakTopics.length > 0
          ? ` Early topic friction logged in ${weakTopics[0].topicLabel} (${weakTopics[0].correct}/${weakTopics[0].solved} right).`
          : '';
      aiSummary = `5-Day Evidence Gate (Day ${evidenceGate.activePracticeDays} of ${evidenceGate.requiredPracticeDays}): SABI has recorded ${subj.correct}/${subj.attempts} correct in ${subj.displayLabel} so far.${weakNote} Keep practising on SABI for ${evidenceGate.daysRemaining} more active day${
        evidenceGate.daysRemaining === 1 ? '' : 's'
      } so SABI can gather solid multi-day evidence before issuing your official Subject Grading and 0–400 UTME Score Estimate.`;
      recommendedAction =
        weakTopics.length > 0
          ? `Practise ${weakTopics[0].topicLabel} (Day ${evidenceGate.activePracticeDays}/${evidenceGate.requiredPracticeDays})`
          : `Continue ${subj.displayLabel} evidence gathering`;
    } else if (subj.masteryStage === 'calibrating') {
      const rangeText =
        typeof subj.rangeLow === 'number' && typeof subj.rangeHigh === 'number'
          ? ` (estimated band ${subj.rangeLow}–${subj.rangeHigh}%)`
          : '';
      const subjActiveDays = subj.activeDays ?? (subj.attempts > 0 ? 1 : 0);
      const reqDays = subj.requiredDays ?? 2;
      const dayRequirementNote =
        subjActiveDays < reqDays
          ? ` across ${subjActiveDays}/${reqDays} subject active day${reqDays === 1 ? '' : 's'} (needs at least ${reqDays} active days)`
          : '';
      if (weakTopics.length > 0) {
        const topWeak = weakTopics[0];
        aiSummary = `Calibrating your true ${subj.displayLabel} level (${subj.attempts}/${CALIBRATION_MIN_SOLVED} questions solved${dayRequirementNote}${rangeText}). Early friction noticed in ${topWeak.topicLabel} (${topWeak.correct}/${topWeak.solved} right) — keep practising across ${reqDays}+ active days to lock in your verified rating.`;
        recommendedAction = `Continue ${topWeak.topicLabel} calibration`;
      } else {
        aiSummary = `Calibrating your true ${subj.displayLabel} level (${subj.attempts}/${CALIBRATION_MIN_SOLVED} questions solved${dayRequirementNote} · provisional mastery ${subj.percent}%${rangeText}). Practise at least ${CALIBRATION_MIN_SOLVED} questions across ${reqDays}+ active days to finalize your JAMB rating.`;
        recommendedAction = `Complete ${subj.displayLabel} calibration`;
      }
    } else if (weakTopics.length > 0) {
      const topWeak = weakTopics[0];
      aiSummary = `SABI detected friction in ${topWeak.topicLabel} (${topWeak.accuracy}% accuracy across ${topWeak.solved} attempt${topWeak.solved === 1 ? '' : 's'}${
        subjMistakes.length > 0 ? `, with ${subjMistakes.length} logged mistake${subjMistakes.length === 1 ? '' : 's'}` : ''
      }). Fixing this topic first gives your fastest ${subj.displayLabel} score lift.`;
      recommendedAction = `Drill ${topWeak.topicLabel} in ${subj.displayLabel}`;
    } else if (topics.length > 0) {
      aiSummary = `Strong control across ${topics.length} tracked ${subj.displayLabel} topic${topics.length === 1 ? '' : 's'} (${subj.percent}% calibrated mastery). Keep pushing harder JAMB past questions to lock in 80+ UTME points.`;
      recommendedAction = `Take a timed ${subj.displayLabel} challenge`;
    } else if (typeof diagnostic?.subjectMastery?.[subj.canonicalName] === 'number') {
      aiSummary = `Baseline estimated at ${subj.percent}% from your Diagnostic check. Practise individual ${subj.displayLabel} sets to unlock full topic-by-topic tracking.`;
      recommendedAction = `Unlock topic tracking in ${subj.displayLabel}`;
    } else {
      aiSummary = `Calibrated ${subj.displayLabel} mastery sits at ${subj.percent}%. Keep solving questions to deepen SABI's topic diagnostics.`;
      recommendedAction = `Practise ${subj.displayLabel}`;
    }

    return {
      subject: subj,
      readinessLabel: readiness.label,
      readinessTone: readiness.tone,
      topics,
      weakTopics,
      strongTopics,
      mistakes: subjMistakes,
      aiSummary,
      recommendedAction,
      primaryWeakTopic,
    };
  });

  const attempted = insights.filter(i => i.subject.hasRealData);
  const averageMastery =
    attempted.length > 0
      ? Math.round(
          attempted.reduce((sum, item) => sum + item.subject.percent, 0) / attempted.length
        )
      : 0;

  const totalSolved = insights.reduce((sum, item) => sum + item.subject.attempts, 0);
  const totalCorrect = insights.reduce((sum, item) => sum + item.subject.correct, 0);
  const weakestSubject =
    [...attempted].sort((a, b) => a.subject.percent - b.subject.percent)[0] ||
    insights[0] ||
    null;

  return {
    averageMastery,
    attemptedSubjectsCount: attempted.length,
    totalSolved,
    totalCorrect,
    totalMissedVault: mistakes.length,
    activePracticeDays: evidenceGate.activePracticeDays,
    requiredPracticeDays: evidenceGate.requiredPracticeDays,
    daysRemainingForEvidence: evidenceGate.daysRemaining,
    isEvidenceUnlocked: evidenceGate.isEvidenceUnlocked,
    evidenceStatusLabel: evidenceGate.statusLabel,
    evidencePromptMessage: evidenceGate.promptMessage,
    weakestSubject,
    subjects: insights,
  };
}
