export type SharedLeagueTier =
  | 'unranked'
  | 'novice'
  | 'challenger'
  | 'contender'
  | 'master'
  | 'legend';
export type SharedPlacedLeagueTier = 'novice' | 'challenger' | 'contender' | 'master' | 'legend';
export type SharedLeagueMovement = 'entered' | 'promoted' | 'demoted' | 'stayed';
export type LeagueInactivityStatus = 'active' | 'warning_7d' | 'decay_10d' | 'demoted_14d';

export const CURRENT_LEAGUE_SEASON_KEY = 'utme-season-current';
export const LEAGUE_ROLLING_WINDOW_DAYS = 14;

export const PLACED_LEAGUE_TIERS: readonly SharedPlacedLeagueTier[] = [
  'novice',
  'challenger',
  'contender',
  'master',
  'legend',
] as const;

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
  /** Hysteresis floors & persisted inactivity rules */
  challengerDemoteBelowScore: 170,
  challengerDemoteBelowAccuracy: 40,
  contenderDemoteBelowScore: 460,
  contenderDemoteBelowAccuracy: 45,
  masterDemoteBelowScore: 850,
  masterDemoteBelowAccuracy: 55,
  legendDemoteBelowScore: 1450,
  legendDemoteBelowAccuracy: 65,
  inactivityWarningDays: 7,
  inactivityDecayDays: 10,
  inactivityDecayMultiplier: 0.85,
  inactivityDemoteDays: 14,
  inactivityDemoteDecayMultiplier: 0.7,
  minSampleForAccuracyDemotion: 10,
} as const;

export const LEAGUE_SCORE_WEIGHTS = {
  windowDays: LEAGUE_ROLLING_WINDOW_DAYS,
  xpAccuracyBaseMultiplier: 0.25,
  xpAccuracyScaleMultiplier: 1.35,
  lowAccuracyPenaltyMultiplier: 0.05,
  pointsPerWeightedCorrect: 6,
  pointsPerCorrectAnswer: 6,
  twinDifficultyMultipliers: {
    twin1: 0.85,
    twin2: 1.0,
    twin3: 1.2,
  },
  accuracyBonusMax: 150,
  pointsPerCbtMock: 45,
  pointsPerSessionCompleted: 20,
  sessionBonusCap: 400,
  pointsPerStreakDay: 20,
  pointsPerConsistentWeek: 80,
  pointsPerActiveDay: 10,
  consistencyBonusCap: 500,
} as const;

const TIER_RANK_ORDER: Record<SharedLeagueTier, number> = {
  unranked: 0,
  novice: 1,
  challenger: 2,
  contender: 3,
  master: 4,
  legend: 5,
};

export function normalizeSharedLeagueTier(raw?: string | null): SharedLeagueTier {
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
  if (value === 'blue') return 'novice';
  if (value === 'silver') return 'contender';
  if (value === 'gold') return 'legend';
  return 'unranked';
}

export function resolveLeagueInactivityState(daysSinceLastActiveInput: number): {
  inactivityDays: number;
  inactivityStatus: LeagueInactivityStatus;
  decayMultiplier: number;
  warningMessage: string | null;
} {
  const days = Math.max(0, Math.floor(Number(daysSinceLastActiveInput || 0)));
  if (days >= LEAGUE_THRESHOLDS.inactivityDemoteDays) {
    return {
      inactivityDays: days,
      inactivityStatus: 'demoted_14d',
      decayMultiplier: LEAGUE_THRESHOLDS.inactivityDemoteDecayMultiplier,
      warningMessage:
        '14+ days inactive: demoted one division (-30% Rolling 14-Day decay). Complete a session today to recover.',
    };
  }
  if (days >= LEAGUE_THRESHOLDS.inactivityDecayDays) {
    return {
      inactivityDays: days,
      inactivityStatus: 'decay_10d',
      decayMultiplier: LEAGUE_THRESHOLDS.inactivityDecayMultiplier,
      warningMessage:
        '10+ days inactive: -15% League Score decay applied. Practise today to avoid 14-day division demotion.',
    };
  }
  if (days >= LEAGUE_THRESHOLDS.inactivityWarningDays) {
    return {
      inactivityDays: days,
      inactivityStatus: 'warning_7d',
      decayMultiplier: 1.0,
      warningMessage:
        '7-day inactivity warning: practise before Day 10 to prevent League Score decay.',
    };
  }
  return {
    inactivityDays: days,
    inactivityStatus: 'active',
    decayMultiplier: 1.0,
    warningMessage: null,
  };
}

export function resolveQuestionVariantScoreWeight(input?: {
  variant?: string | null;
  difficulty?: string | null;
}): number {
  const variant = String(input?.variant || '').trim().toLowerCase();
  if (variant === 'twin1') return LEAGUE_SCORE_WEIGHTS.twinDifficultyMultipliers.twin1;
  if (variant === 'twin3') return LEAGUE_SCORE_WEIGHTS.twinDifficultyMultipliers.twin3;
  if (variant === 'twin2' || variant === 'original') {
    if (!input?.difficulty) return LEAGUE_SCORE_WEIGHTS.twinDifficultyMultipliers.twin2;
  }
  const diff = String(input?.difficulty || '').trim().toLowerCase();
  if (diff === 'easy') return LEAGUE_SCORE_WEIGHTS.twinDifficultyMultipliers.twin1;
  if (diff === 'hard') return LEAGUE_SCORE_WEIGHTS.twinDifficultyMultipliers.twin3;
  return LEAGUE_SCORE_WEIGHTS.twinDifficultyMultipliers.twin2;
}

export interface Rolling14dLeagueScoreInput {
  /** Verified XP earned in the Rolling 14-Day window */
  rolling14dXp?: number;
  /** Backwards-compatible fallback XP when 14d split isn't supplied separately */
  totalXp?: number;
  /** Verified questions answered in Rolling 14-Day window */
  rolling14dSolved?: number;
  questionsSolved?: number;
  /** Verified correct answers in Rolling 14-Day window */
  rolling14dCorrect?: number;
  correctCount?: number;
  /** Difficulty-weighted correct sum (twin1=0.85, twin2=1.0, twin3=1.2) */
  difficultyWeightedCorrect?: number;
  accuracyPercent?: number;
  rolling14dCbtMocks?: number;
  sessionsCompleted?: number;
  streakDays?: number;
  consistentWeeks?: number;
  rolling14dActiveDays?: number;
  activeDaysCount?: number;
  daysSinceLastActive?: number;
}

/**
 * Computes the Stage 3 Server-Authoritative Rolling 14-Day League Score:
 * Ties points directly to Rolling 14-Day Verified XP × Accuracy, difficulty-weighted
 * verified answers (`twin1`/`twin2`/`twin3`), completed CBT mocks/sessions, multi-week
 * consistency, and persisted 10-day / 14-day inactivity decay.
 */
export function computeRolling14dLeagueScore(params: Rolling14dLeagueScoreInput): number {
  const solved = Math.max(
    0,
    Math.round(params.rolling14dSolved ?? params.questionsSolved ?? 0)
  );
  const sessions = Math.max(0, Math.round(params.sessionsCompleted ?? 0));
  const cbtMocks = Math.max(
    0,
    Math.min(sessions || 1000, Math.round(params.rolling14dCbtMocks ?? 0))
  );
  const nonCbtSessions = Math.max(0, sessions - cbtMocks);
  const rollingXp = Math.max(
    0,
    Math.round(params.rolling14dXp ?? params.totalXp ?? 0)
  );

  if (solved <= 0 && sessions <= 0 && rollingXp <= 0) {
    return 0;
  }

  const rawCorrect = Math.max(
    0,
    Math.round(params.rolling14dCorrect ?? params.correctCount ?? 0)
  );
  const correct = solved > 0 ? Math.min(solved, rawCorrect) : rawCorrect;
  const accuracy =
    typeof params.accuracyPercent === 'number' && Number.isFinite(params.accuracyPercent)
      ? Math.max(0, Math.min(100, Math.round(params.accuracyPercent)))
      : solved > 0
      ? Math.max(0, Math.min(100, Math.round((correct / solved) * 100)))
      : 0;

  const accuracyRatio = accuracy / 100;
  const xpMultiplier =
    solved >= 5 && accuracy < 20
      ? LEAGUE_SCORE_WEIGHTS.lowAccuracyPenaltyMultiplier
      : LEAGUE_SCORE_WEIGHTS.xpAccuracyBaseMultiplier +
        LEAGUE_SCORE_WEIGHTS.xpAccuracyScaleMultiplier * Math.pow(accuracyRatio, 1.25);

  // 1. Rolling 14-Day Verified XP × Accuracy
  const xpAccuracyPoints = Math.round(rollingXp * xpMultiplier);

  // 2. Difficulty-weighted verified correct answers (0 pts for wrong answers)
  const diffWeightedCorrect =
    typeof params.difficultyWeightedCorrect === 'number' &&
    Number.isFinite(params.difficultyWeightedCorrect) &&
    params.difficultyWeightedCorrect >= 0
      ? params.difficultyWeightedCorrect
      : correct;
  const difficultyCorrectPoints = Math.round(
    diffWeightedCorrect * LEAGUE_SCORE_WEIGHTS.pointsPerWeightedCorrect
  );

  // 3. Confidence-scaled accuracy quality bonus (unlocked after >= 5 verified questions)
  const accuracyQualityBonus =
    solved >= 5
      ? Math.round(
          (Math.max(0, accuracy - 35) / 65) *
            LEAGUE_SCORE_WEIGHTS.accuracyBonusMax *
            Math.min(1, solved / 20)
        )
      : 0;

  // 4. Full CBT Mocks & completed practice sessions
  const cbtAndSessionBonus = Math.min(
    LEAGUE_SCORE_WEIGHTS.sessionBonusCap,
    cbtMocks * LEAGUE_SCORE_WEIGHTS.pointsPerCbtMock +
      nonCbtSessions * LEAGUE_SCORE_WEIGHTS.pointsPerSessionCompleted
  );

  // 5. Multi-day / multi-week study consistency
  const streak = Math.max(0, Math.round(params.streakDays ?? 0));
  const weeks = Math.max(0, Math.floor(params.consistentWeeks ?? 0));
  const activeDays14d = Math.max(
    0,
    Math.min(
      LEAGUE_ROLLING_WINDOW_DAYS,
      Math.floor(params.rolling14dActiveDays ?? params.activeDaysCount ?? 0)
    )
  );
  const consistencyBonus = Math.min(
    LEAGUE_SCORE_WEIGHTS.consistencyBonusCap,
    streak * LEAGUE_SCORE_WEIGHTS.pointsPerStreakDay +
      weeks * LEAGUE_SCORE_WEIGHTS.pointsPerConsistentWeek +
      activeDays14d * LEAGUE_SCORE_WEIGHTS.pointsPerActiveDay
  );

  const rawScore =
    xpAccuracyPoints +
    difficultyCorrectPoints +
    accuracyQualityBonus +
    cbtAndSessionBonus +
    consistencyBonus;

  const { decayMultiplier } = resolveLeagueInactivityState(params.daysSinceLastActive ?? 0);
  return Math.max(1, Math.round(rawScore * decayMultiplier));
}

export function resolveSharedAuthoritativeLeagueTier(params: {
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
  previousTier?: SharedLeagueTier | string | null;
  consistentWeeks?: number;
  accuracyPercent?: number;
  daysSinceLastActive?: number;
}): {
  tier: SharedLeagueTier;
  movement: SharedLeagueMovement;
  leagueScore: number;
  inactivityStatus: LeagueInactivityStatus;
  inactivityDays: number;
  decayMultiplier: number;
} {
  const rollingXp = Math.max(0, Math.round(params.rolling14dXp ?? params.totalXp ?? 0));
  const lifetimeXp = Math.max(0, Math.round(params.totalXp || 0));
  const solved = Math.max(0, Math.round(params.rolling14dSolved ?? params.questionsSolved ?? 0));
  const sessions = Math.max(0, Math.round(params.sessionsCompleted || 0));
  const prev: SharedLeagueTier = normalizeSharedLeagueTier(params.previousTier);
  const consistentWeeks = Math.max(0, Math.floor(params.consistentWeeks ?? 0));
  const hasAccuracy =
    typeof params.accuracyPercent === 'number' && Number.isFinite(params.accuracyPercent);
  const accuracy = hasAccuracy
    ? Math.max(0, Math.min(100, Math.round(params.accuracyPercent!)))
    : solved > 0 && typeof (params.rolling14dCorrect ?? params.correctCount) === 'number'
    ? Math.max(
        0,
        Math.min(
          100,
          Math.round(((params.rolling14dCorrect ?? params.correctCount ?? 0) / solved) * 100)
        )
      )
    : 0;
  const correctCount =
    typeof (params.rolling14dCorrect ?? params.correctCount) === 'number'
      ? Math.max(
          0,
          Math.min(solved || 100000, Math.round(params.rolling14dCorrect ?? params.correctCount ?? 0))
        )
      : Math.round((accuracy / 100) * solved);

  const inactivity = resolveLeagueInactivityState(params.daysSinceLastActive ?? 0);

  if (
    rollingXp <= 0 &&
    lifetimeXp <= 0 &&
    solved <= 0 &&
    sessions <= 0 &&
    prev === 'unranked'
  ) {
    return {
      tier: 'unranked',
      movement: 'stayed',
      leagueScore: 0,
      inactivityStatus: inactivity.inactivityStatus,
      inactivityDays: inactivity.inactivityDays,
      decayMultiplier: inactivity.decayMultiplier,
    };
  }

  const leagueScore =
    typeof params.leagueScore === 'number' && Number.isFinite(params.leagueScore)
      ? Math.max(1, Math.round(params.leagueScore))
      : computeRolling14dLeagueScore({
          rolling14dXp: rollingXp,
          totalXp: lifetimeXp,
          rolling14dSolved: solved,
          rolling14dCorrect: correctCount,
          difficultyWeightedCorrect: params.difficultyWeightedCorrect,
          accuracyPercent: accuracy,
          rolling14dCbtMocks: params.rolling14dCbtMocks,
          sessionsCompleted: sessions,
          streakDays: params.streakDays,
          consistentWeeks,
          rolling14dActiveDays: params.rolling14dActiveDays,
          activeDaysCount: params.activeDaysCount,
          daysSinceLastActive: inactivity.inactivityDays,
        }) || (prev !== 'unranked' ? 1 : 0);

  const isInactiveDemote = inactivity.inactivityDays >= LEAGUE_THRESHOLDS.inactivityDemoteDays;
  const hasAccuracySample = solved >= LEAGUE_THRESHOLDS.minSampleForAccuracyDemotion;
  const poorLegendAccuracy =
    hasAccuracy && hasAccuracySample && accuracy < LEAGUE_THRESHOLDS.legendDemoteBelowAccuracy;
  const poorMasterAccuracy =
    hasAccuracy && hasAccuracySample && accuracy < LEAGUE_THRESHOLDS.masterDemoteBelowAccuracy;
  const poorContenderAccuracy =
    hasAccuracy && hasAccuracySample && accuracy < LEAGUE_THRESHOLDS.contenderDemoteBelowAccuracy;
  const poorChallengerAccuracy =
    hasAccuracy && hasAccuracySample && accuracy < LEAGUE_THRESHOLDS.challengerDemoteBelowAccuracy;

  let nextTier: SharedPlacedLeagueTier = 'novice';

  if (isInactiveDemote) {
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

  let movement: SharedLeagueMovement = 'stayed';
  if (prev === 'unranked') movement = 'entered';
  else if (TIER_RANK_ORDER[nextTier] > TIER_RANK_ORDER[prev]) movement = 'promoted';
  else if (TIER_RANK_ORDER[nextTier] < TIER_RANK_ORDER[prev]) movement = 'demoted';

  return {
    tier: nextTier,
    movement,
    leagueScore,
    inactivityStatus: inactivity.inactivityStatus,
    inactivityDays: inactivity.inactivityDays,
    decayMultiplier: inactivity.decayMultiplier,
  };
}
