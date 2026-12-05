import { CALIBRATION_MIN_SOLVED, type MasteryStage } from './adaptiveTwinEngine';
import { apiFetch } from './apiClient';
import {
  loadDiagnosticBaseline,
  loadMistakesVault,
  type MistakeVaultEntry,
} from './cbtAndCustomEngine';
import { getEvidenceGateState, getRealUserProgress } from './userProgressStore';
import {
  getWonderlandDashboardState,
  type LeagueRow,
  type LeagueTierId,
  type SubjectMasteryItem,
} from './wonderlandStudentState';

export type PlacedLeagueTier = 'blue' | 'silver' | 'gold';
export type LeagueMovement = 'entered' | 'promoted' | 'demoted' | 'stayed';

export interface LeagueTierMeta {
  id: PlacedLeagueTier;
  name: string;
  shortLabel: string;
  minXp: number;
  minConsistentWeeks: number;
  minAccuracyPercent: number;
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
  xpBalance: number;
  streakDays: number;
  consistentWeeks: number;
  activeDaysThisWeek: number;
  accuracyPercent: number;
  daysSinceLastActive: number;
  promotionBlockReason: string | null;
  currentRank: number | null;
  currentZone: 'promote' | 'safe' | 'demote' | null;
  daysLeftInWeek: number;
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
  blue: {
    id: 'blue',
    name: 'Blue League',
    shortLabel: 'Blue',
    minXp: 1,
    minConsistentWeeks: 0,
    minAccuracyPercent: 0,
    demoteBelowAccuracy: null,
    promoteTarget: 'Silver League',
    demoteTarget: null,
    tagline: 'Entry division — 450+ XP, 2 consistent weeks & >= 55% accuracy promotes to Silver.',
    bannerBg: '#3B0D91',
    bannerShadow: '#23055B',
    badgeBg: '#EFE6FF',
    badgeText: '#6C19E5',
  },
  silver: {
    id: 'silver',
    name: 'Silver League',
    shortLabel: 'Silver',
    minXp: 450,
    minConsistentWeeks: 2,
    minAccuracyPercent: 55,
    demoteBelowAccuracy: 45,
    promoteTarget: 'Gold League',
    demoteTarget: 'Blue League',
    tagline: '1,200+ XP, 3 consistent weeks & >= 70% accuracy promotes to Gold; < 45% or 14d inactive drops to Blue.',
    bannerBg: '#260559',
    bannerShadow: '#170338',
    badgeBg: '#F4EFFC',
    badgeText: '#3B0D91',
  },
  gold: {
    id: 'gold',
    name: 'Gold League',
    shortLabel: 'Gold',
    minXp: 1200,
    minConsistentWeeks: 3,
    minAccuracyPercent: 70,
    demoteBelowAccuracy: 55,
    promoteTarget: null,
    demoteTarget: 'Silver League',
    tagline: 'Elite JAMB division — hold >= 55% accuracy & stay active (< 14d gap) or risk demotion to Silver.',
    bannerBg: '#C2410C',
    bannerShadow: '#9A3412',
    badgeBg: '#FEF3C7',
    badgeText: '#92400E',
  },
};

const TIER_ORDER: Record<LeagueTierId, number> = {
  unranked: 0,
  blue: 1,
  silver: 2,
  gold: 3,
};

function computeDaysLeftInWeek(): number {
  const now = new Date();
  const jsDay = now.getDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 1 : 8 - jsDay;
}

export function loadCachedRemoteLeagueTables(): {
  tables: Partial<Record<PlacedLeagueTier, LeagueRow[]>>;
  source: 'supabase' | 'local';
} {
  if (typeof window === 'undefined') {
    return { tables: {}, source: 'local' };
  }
  try {
    const raw = localStorage.getItem(REMOTE_LEAGUE_CACHE_KEY);
    if (!raw) return { tables: {}, source: 'local' };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.tables) {
      return { tables: {}, source: 'local' };
    }
    return {
      tables: parsed.tables as Partial<Record<PlacedLeagueTier, LeagueRow[]>>,
      source: parsed.source === 'supabase' ? 'supabase' : 'local',
    };
  } catch {
    return { tables: {}, source: 'local' };
  }
}

export function saveCachedRemoteLeagueTables(
  tables: Partial<Record<PlacedLeagueTier, LeagueRow[]>>,
  source: 'supabase' | 'local' = 'supabase'
): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = loadCachedRemoteLeagueTables();
    const merged: Partial<Record<PlacedLeagueTier, LeagueRow[]>> = {
      ...existing.tables,
      ...tables,
    };
    localStorage.setItem(
      REMOTE_LEAGUE_CACHE_KEY,
      JSON.stringify({
        tables: merged,
        source,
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
  xpBalance: number,
  questionsSolved: number,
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
      xp: xpBalance,
      questionsSolved,
      accuracyPercent,
      streakDays,
      consistentWeeks,
      isCurrentUser: true,
      zone: 'safe',
    },
  ];
}

function readPreviousTier(): LeagueTierId {
  if (typeof window === 'undefined') return 'unranked';
  try {
    const raw = localStorage.getItem(LAST_LEAGUE_TIER_KEY);
    if (raw === 'blue' || raw === 'silver' || raw === 'gold' || raw === 'unranked') {
      return raw;
    }
    return 'unranked';
  } catch {
    return 'unranked';
  }
}

function writePreviousTier(tier: LeagueTierId): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LAST_LEAGUE_TIER_KEY, tier);
  } catch {
    // ignore
  }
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
    blue: buildTierTable(
      'blue',
      currentTier,
      dashboard.firstName,
      dashboard.xpBalance,
      totalSolved,
      accuracyPercent,
      dashboard.streakDays,
      dashboard.consistentWeeks,
      effectiveRemoteTables.blue
    ),
    silver: buildTierTable(
      'silver',
      currentTier,
      dashboard.firstName,
      dashboard.xpBalance,
      totalSolved,
      accuracyPercent,
      dashboard.streakDays,
      dashboard.consistentWeeks,
      effectiveRemoteTables.silver
    ),
    gold: buildTierTable(
      'gold',
      currentTier,
      dashboard.firstName,
      dashboard.xpBalance,
      totalSolved,
      accuracyPercent,
      dashboard.streakDays,
      dashboard.consistentWeeks,
      effectiveRemoteTables.gold
    ),
  };

  let currentRank: number | null = null;
  let currentZone: 'promote' | 'safe' | 'demote' | null = null;
  if (currentTier !== 'unranked') {
    const myRow = tables[currentTier].find(r => r.isCurrentUser);
    currentRank = myRow?.rank ?? null;
    currentZone = myRow?.zone ?? null;
  }

  let xpToNextTier = 0;
  let nextTierName: string | null = null;
  let promotionBlockReason: string | null = null;
  if (currentTier === 'unranked') {
    xpToNextTier = 1;
    nextTierName = 'Blue League';
  } else if (currentTier === 'blue') {
    xpToNextTier = Math.max(0, LEAGUE_TIER_META.silver.minXp - dashboard.xpBalance);
    nextTierName = 'Silver League';
    if (dashboard.daysSinceLastActive >= 14) {
      promotionBlockReason = 'Inactive for 14+ days — complete a session today to reactivate promotion';
    } else if (dashboard.consistentWeeks < LEAGUE_TIER_META.silver.minConsistentWeeks) {
      promotionBlockReason = `Needs ${LEAGUE_TIER_META.silver.minConsistentWeeks - dashboard.consistentWeeks} more consistent week(s) (5+ study days/week)`;
    } else if (accuracyPercent < LEAGUE_TIER_META.silver.minAccuracyPercent) {
      promotionBlockReason = `Needs ${LEAGUE_TIER_META.silver.minAccuracyPercent}%+ overall accuracy (currently ${accuracyPercent}%)`;
    }
  } else if (currentTier === 'silver') {
    xpToNextTier = Math.max(0, LEAGUE_TIER_META.gold.minXp - dashboard.xpBalance);
    nextTierName = 'Gold League';
    if (dashboard.daysSinceLastActive >= 14) {
      promotionBlockReason = 'Inactive for 14+ days — study today to unlock Gold promotion';
    } else if (dashboard.consistentWeeks < LEAGUE_TIER_META.gold.minConsistentWeeks) {
      promotionBlockReason = `Needs ${LEAGUE_TIER_META.gold.minConsistentWeeks - dashboard.consistentWeeks} more consistent week(s) (5+ study days/week)`;
    } else if (accuracyPercent < LEAGUE_TIER_META.gold.minAccuracyPercent) {
      promotionBlockReason = `Needs ${LEAGUE_TIER_META.gold.minAccuracyPercent}%+ overall accuracy (currently ${accuracyPercent}%)`;
    }
  }

  const effectiveSource: 'local' | 'supabase' =
    options?.syncSource === 'supabase' || cachedRemote.source === 'supabase'
      ? 'supabase'
      : 'local';

  return {
    currentTier,
    previousTier,
    movement,
    isPlaced: currentTier !== 'unranked',
    xpBalance: dashboard.xpBalance,
    streakDays: dashboard.streakDays,
    consistentWeeks: dashboard.consistentWeeks,
    activeDaysThisWeek: dashboard.activeDaysThisWeek,
    accuracyPercent,
    daysSinceLastActive: dashboard.daysSinceLastActive,
    promotionBlockReason,
    currentRank,
    currentZone,
    daysLeftInWeek: computeDaysLeftInWeek(),
    xpToNextTier,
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
  xp: number;
  streakDays?: number;
  questionsSolved?: number;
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
    xp: row.xp,
    questionsSolved: typeof row.questionsSolved === 'number' ? row.questionsSolved : undefined,
    accuracyPercent: typeof row.accuracyPercent === 'number' ? row.accuracyPercent : undefined,
    streakDays: typeof row.streakDays === 'number' ? row.streakDays : undefined,
    consistentWeeks: typeof row.consistentWeeks === 'number' ? row.consistentWeeks : undefined,
    isCurrentUser: row.isCurrentUser,
    zone: row.zone,
  };
}

/**
 * Syncs the student's current real XP/streak/accuracy/consistency/solved performance to the Express + Supabase
 * league backend and fetches live cross-user standings for the chosen tier (plus allTiers).
 * Gracefully falls back when signed out or offline.
 */
export async function syncAndFetchRemoteLeague(
  tier: PlacedLeagueTier
): Promise<{
  standings: LeagueRow[];
  allTiers?: Partial<Record<PlacedLeagueTier, LeagueRow[]>>;
  source: 'supabase' | 'local';
}> {
  const dashboard = getWonderlandDashboardState();
  const realProgress = getRealUserProgress();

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
    if (dashboard.xpBalance > 0 || dashboard.totalQuestionsSolved > 0) {
      await apiFetch('/api/gamification/leagues/sync', {
        method: 'POST',
        body: JSON.stringify({
          totalXp: dashboard.xpBalance,
          weeklyXp: dashboard.xpBalance,
          streakDays: dashboard.streakDays,
          questionsSolved: dashboard.totalQuestionsSolved,
          correctCount: totalCorrect,
          accuracyPercent,
          consistentWeeks: dashboard.consistentWeeks,
          daysSinceLastActive: dashboard.daysSinceLastActive,
          displayName: dashboard.firstName,
        }),
      }).catch(() => {});
    }

    const res = await apiFetch(`/api/gamification/leagues?tier=${tier}`, {
      method: 'GET',
    });
    if (!res.ok) {
      return { standings: [], source: 'local' };
    }
    const payload = (await res.json()) as {
      source?: string;
      standings?: RemoteStandingRowDto[];
      allTiers?: Partial<Record<PlacedLeagueTier, RemoteStandingRowDto[]>>;
    };

    if (payload.source === 'supabase') {
      const mappedStandings: LeagueRow[] = Array.isArray(payload.standings)
        ? payload.standings.map(mapRemoteStandingRow)
        : [];

      const mappedAllTiers: Partial<Record<PlacedLeagueTier, LeagueRow[]>> = {};
      if (payload.allTiers && typeof payload.allTiers === 'object') {
        (['blue', 'silver', 'gold'] as PlacedLeagueTier[]).forEach(t => {
          const rawList = payload.allTiers?.[t];
          if (Array.isArray(rawList)) {
            mappedAllTiers[t] = rawList.map(mapRemoteStandingRow);
          }
        });
      }
      if (!mappedAllTiers[tier] && mappedStandings.length > 0) {
        mappedAllTiers[tier] = mappedStandings;
      }

      if (
        mappedStandings.length > 0 ||
        Object.values(mappedAllTiers).some(list => Array.isArray(list) && list.length > 0)
      ) {
        saveCachedRemoteLeagueTables(mappedAllTiers, 'supabase');
        return {
          standings: mappedStandings,
          allTiers: mappedAllTiers,
          source: 'supabase',
        };
      }
    }
  } catch {
    // Offline or unauthenticated — keep seamless local state
  }

  return { standings: [], source: 'local' };
}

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
      if (weakTopics.length > 0) {
        const topWeak = weakTopics[0];
        aiSummary = `Calibrating your true ${subj.displayLabel} level (${subj.attempts}/${CALIBRATION_MIN_SOLVED} questions solved${rangeText}). Early friction noticed in ${topWeak.topicLabel} (${topWeak.correct}/${topWeak.solved} right) — solve ${Math.max(1, CALIBRATION_MIN_SOLVED - subj.attempts)} more to lock in your verified rating.`;
        recommendedAction = `Continue ${topWeak.topicLabel} calibration`;
      } else {
        aiSummary = `Calibrating your true ${subj.displayLabel} level (${subj.attempts}/${CALIBRATION_MIN_SOLVED} questions solved · provisional mastery ${subj.percent}%${rangeText}). Solve ${Math.max(1, CALIBRATION_MIN_SOLVED - subj.attempts)} more questions to finalize your JAMB rating.`;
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
