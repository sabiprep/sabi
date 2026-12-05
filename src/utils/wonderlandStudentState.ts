import {
  DAILY_ASSISTANCE_DIAMOND_CAP,
  XP_PER_ASSISTANCE_DIAMOND,
  computeWeeklyConsistencyFromLog,
  getEconomySnapshot,
  getEvidenceGateState,
  getRealUserProgress,
  getTodayIsoDate,
  isQualifyingStudyDayEntry,
} from './userProgressStore';
import { loadPracticeAiConfig } from './sabiAiPracticeConfig';
import {
  getDailyFailureDrillPlan,
  isTopicRecoveredAfterMiss,
  loadDiagnosticBaseline,
} from './dailyFailurePlan';
import {
  CALIBRATION_MIN_SOLVED,
  computeBayesianSubjectMastery,
  type MasteryStage,
} from './adaptiveTwinEngine';

export interface SubjectMasteryItem {
  canonicalName: string;
  shortCode: string;
  displayLabel: string;
  percent: number;
  rawAccuracy?: number | null;
  rangeLow?: number;
  rangeHigh?: number;
  calibrationTarget?: number;
  attempts: number;
  correct: number;
  hasRealData: boolean;
  masteryStage: MasteryStage;
  ringColor: string;
  textColor: string;
}

export type LeagueTierId = 'unranked' | 'blue' | 'silver' | 'gold';

export interface LeagueRow {
  rank: number;
  name: string;
  initial: string;
  avatarBg: string;
  xp: number;
  questionsSolved?: number;
  accuracyPercent?: number;
  streakDays?: number;
  consistentWeeks?: number;
  isCurrentUser?: boolean;
  zone?: 'promote' | 'safe' | 'demote';
}

export interface WonderlandDashboardState {
  firstName: string;
  fullName: string;
  level: number;
  streakDays: number;
  longestStreak: number;
  practicedToday: boolean;
  activePracticeDays: number;
  requiredPracticeDays: number;
  evidenceDaysRemaining: number;
  isEvidenceUnlocked: boolean;
  evidenceStatusLabel: string;
  evidencePromptMessage: string;
  xpBalance: number;
  diamondsBalance: number;
  subscriptionDiamonds: number;
  assistanceDiamonds: number;
  xpPerAssistanceDiamond: number;
  xpTowardNextDiamond: number;
  dailyAssistanceDiamondsEarned: number;
  dailyAssistanceDiamondCap: number;
  dailyStudyMinutes: number;
  totalQuestionsSolved: number;
  dailyGoalDone: number;
  dailyGoalTarget: number;
  daysToJamb: number;
  subjects: SubjectMasteryItem[];
  recommendedSubject: string;
  recommendedSubjectCanonical: string;
  recommendedTopic: string;
  recommendedEvidence: string;
  recommendedMinutes: number;
  dailyDrillIsFailureDriven: boolean;
  dailyDrillIsSpacedReview: boolean;
  dailyDrillQueueStage: 'failure_recovery' | 'spaced_review' | 'syllabus_advance';
  graduatedTopicsCount: number;
  totalSyllabusTopicsCount: number;
  dailyDrillMissedCount: number;
  dailyDrillWeakTopicsCount: number;
  weeklyDays: { label: string; status: 'done' | 'today' | 'upcoming' }[];
  calendarMonth: string;
  calendarTodayDay: number;
  calendarDays: {
    day: number;
    status: 'practised' | 'today' | 'missed' | 'upcoming';
    xpEarned?: number;
  }[];
  leagueTier: LeagueTierId;
  leagueName: string;
  leagueMeta: string;
  leagueRows: LeagueRow[];
  consistentWeeks: number;
  activeDaysThisWeek: number;
  daysSinceLastActive: number;
  overallAccuracyPercent: number;
}

const SUBJECT_SHORT_CODES: Record<string, { code: string; shortName: string }> = {
  'English Language': { code: 'ENG', shortName: 'English' },
  Mathematics: { code: 'MATH', shortName: 'Mathematics' },
  Physics: { code: 'PHY', shortName: 'Physics' },
  Chemistry: { code: 'CHM', shortName: 'Chemistry' },
  Biology: { code: 'BIO', shortName: 'Biology' },
  Economics: { code: 'ECON', shortName: 'Economics' },
  Government: { code: 'GOVT', shortName: 'Government' },
  'Literature-in-English': { code: 'LIT', shortName: 'Literature' },
  Commerce: { code: 'COMM', shortName: 'Commerce' },
  Geography: { code: 'GEO', shortName: 'Geography' },
  'Agricultural Science': { code: 'AGRI', shortName: 'Agric Science' },
  'Christian Religious Studies': { code: 'CRS', shortName: 'CRS' },
  'Islamic Religious Studies': { code: 'IRS', shortName: 'IRS' },
  'Financial Accounting': { code: 'ACCT', shortName: 'Accounting' },
};

const SUBJECT_RING_PALETTE = [
  { ringColor: '#711AE3', textColor: '#6C19E5' }, // Primary Purple
  { ringColor: '#260559', textColor: '#260559' }, // Deep Ink Purple
  { ringColor: '#059669', textColor: '#047857' }, // Emerald
  { ringColor: '#EA580C', textColor: '#C2410C' }, // Orange
];

const SUBJECT_TOPIC_DEFAULTS: Record<string, string> = {
  Chemistry: 'Periodic table trends',
  Physics: 'Projectile motion & vectors',
  Mathematics: 'Quadratic equations & roots',
  'English Language': 'Oral stress & concord',
  Biology: 'Genetics & variation',
  Economics: 'Elasticity of demand',
  Government: 'Nigerian federalism',
  'Literature-in-English': 'Literary devices & prose',
  Commerce: 'Money & banking systems',
  Geography: 'Map reading & climate',
  'Agricultural Science': 'Soil fertility & crops',
  'Christian Religious Studies': 'Synoptic Gospels',
  'Islamic Religious Studies': 'Hadith & Fiqh',
  'Financial Accounting': 'Control accounts',
};

function readStoredOnboarding(): Record<string, any> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      localStorage.getItem('sabi_onboarding_v3_answers') ||
      localStorage.getItem('sabi_onboarding_wonderland_v3_draft') ||
      localStorage.getItem('sabi_onboarding_v2_answers');
    const base = raw ? JSON.parse(raw) : {};
    const profileRaw = localStorage.getItem('sabi_onboarding_profile_v1');
    const profileOverride = profileRaw ? JSON.parse(profileRaw) : {};
    return { ...base, ...profileOverride };
  } catch {
    return null;
  }
}

function computeDaysToNextJamb(): number {
  const now = new Date();
  const year = now.getFullYear();
  // JAMB UTME sitting window is typically late April (April 20)
  let target = new Date(year, 3, 20);
  if (target.getTime() <= now.getTime()) {
    target = new Date(year + 1, 3, 20);
  }
  const diffMs = target.getTime() - now.getTime();
  return Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
}

function readStoredPreviousLeagueTier(): LeagueTierId | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = localStorage.getItem('sabi_league_last_tier_v1');
    if (raw === 'unranked' || raw === 'blue' || raw === 'silver' || raw === 'gold') {
      return raw;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function resolveLeagueTier(params: {
  xpBalance: number;
  totalQuestionsSolved: number;
  accuracyPercent: number;
  consistentWeeks: number;
  daysSinceLastActive: number;
  previousTier?: LeagueTierId;
}): LeagueTierId {
  const {
    xpBalance,
    totalQuestionsSolved,
    accuracyPercent,
    consistentWeeks,
    daysSinceLastActive,
    previousTier,
  } = params;

  if (xpBalance <= 0 && totalQuestionsSolved <= 0) return 'unranked';

  const isInactive = daysSinceLastActive >= 14;
  const hasAccuracySample = totalQuestionsSolved >= 10;
  const poorGoldAccuracy = hasAccuracySample && accuracyPercent < 55;
  const poorSilverAccuracy = hasAccuracySample && accuracyPercent < 45;

  if (isInactive) {
    if (previousTier === 'gold') {
      return xpBalance >= 380 && !poorSilverAccuracy ? 'silver' : 'blue';
    }
    return 'blue';
  }

  const qualifiesGold = xpBalance >= 1200 && consistentWeeks >= 3 && accuracyPercent >= 70;
  const holdsGold =
    previousTier === 'gold' && xpBalance >= 1050 && consistentWeeks >= 2 && !poorGoldAccuracy;

  if (qualifiesGold || holdsGold) return 'gold';

  const qualifiesSilver = xpBalance >= 450 && consistentWeeks >= 2 && accuracyPercent >= 55;
  const holdsSilver =
    (previousTier === 'silver' || previousTier === 'gold') &&
    xpBalance >= 380 &&
    !poorSilverAccuracy;

  if (qualifiesSilver || holdsSilver) return 'silver';
  return 'blue';
}

function readCachedRemoteLeagueRowsForTier(
  tier: LeagueTierId
): LeagueRow[] | null {
  if (typeof window === 'undefined' || tier === 'unranked') return null;
  try {
    const raw = localStorage.getItem('sabi_remote_league_cache_v1');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const rows = parsed?.tables?.[tier];
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return rows as LeagueRow[];
  } catch {
    return null;
  }
}

function parseIsoDateUtc(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

function formatUtcIsoDate(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildCurrentWeekDays(
  dailyActivityLog: Record<
    string,
    { questionsPracticed?: number; xpEarned?: number; studySeconds?: number; levelsAttempted?: number }
  >,
  todayIso: string
): { label: string; status: 'done' | 'today' | 'upcoming' }[] {
  const labels = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const anchor = parseIsoDateUtc(todayIso);
  const jsDay = anchor.getUTCDay(); // 0=Sun..6=Sat
  const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;

  return labels.map((label, idx) => {
    const d = new Date(anchor.getTime());
    d.setUTCDate(anchor.getUTCDate() + mondayOffset + idx);
    const iso = formatUtcIsoDate(d);
    const entry = dailyActivityLog[iso];
    const hasActivity = Boolean(entry && isQualifyingStudyDayEntry(entry as any));

    if (hasActivity) return { label, status: 'done' as const };
    if (iso === todayIso) return { label, status: 'today' as const };
    return { label, status: 'upcoming' as const };
  });
}

function buildCurrentMonthCalendar(
  dailyActivityLog: Record<
    string,
    { questionsPracticed?: number; xpEarned?: number; studySeconds?: number; levelsAttempted?: number }
  >,
  dailyGoalDone: number,
  todayIso: string
): {
  monthLabel: string;
  todayDay: number;
  days: { day: number; status: 'practised' | 'today' | 'missed' | 'upcoming'; xpEarned?: number }[];
} {
  const anchor = parseIsoDateUtc(todayIso);
  const year = anchor.getUTCFullYear();
  const monthIdx = anchor.getUTCMonth();
  const todayDay = anchor.getUTCDate();
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const monthLabel = anchor.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });

  const days = Array.from({ length: daysInMonth }, (_, idx) => {
    const day = idx + 1;
    const iso = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const entry = dailyActivityLog[iso];
    const xp = entry?.xpEarned || 0;
    const practised = Boolean(entry && isQualifyingStudyDayEntry(entry as any));

    if (day === todayDay) {
      return { day, status: 'today' as const, xpEarned: dailyGoalDone };
    }
    if (day > todayDay) {
      return { day, status: 'upcoming' as const };
    }
    if (practised) {
      return { day, status: 'practised' as const, xpEarned: xp };
    }
    return { day, status: 'missed' as const };
  });

  return { monthLabel, todayDay, days };
}

export function getWonderlandDashboardState(): WonderlandDashboardState {
  const onboarding = readStoredOnboarding();
  const realProgress = getRealUserProgress();
  const evidenceGate = getEvidenceGateState(realProgress);
  const economy = getEconomySnapshot();
  const todayIso = getTodayIsoDate();

  const rawFullName =
    (typeof window !== 'undefined' && localStorage.getItem('sabi_user_name')) ||
    onboarding?.fullName ||
    'Scholar';
  const cleanedFullName =
    rawFullName && rawFullName.trim() && rawFullName.trim().toLowerCase() !== 'candidate'
      ? rawFullName.trim()
      : 'Scholar';
  const firstName = cleanedFullName.split(/\s+/)[0] || 'Scholar';

  const rawSubjects: string[] =
    Array.isArray(onboarding?.chosenSubjects) && onboarding.chosenSubjects.length === 4
      ? onboarding.chosenSubjects
      : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

  const diagnosticBaseline = loadDiagnosticBaseline();

  // Strictly real Mastery Estimates — starts at 0% and remains in calibrating/evidence-gathering stage until 5 active practice days + calibration threshold.
  const subjects: SubjectMasteryItem[] = rawSubjects.slice(0, 4).map((canonicalName, index) => {
    const meta = SUBJECT_SHORT_CODES[canonicalName] || {
      code: canonicalName.slice(0, 4).toUpperCase(),
      shortName: canonicalName,
    };
    const palette = SUBJECT_RING_PALETTE[index % SUBJECT_RING_PALETTE.length];
    const stat = realProgress.subjectStats[canonicalName];
    const diagPct = diagnosticBaseline?.subjectMastery?.[canonicalName];
    const solved = stat?.solved || 0;
    const correct = stat?.correct || 0;

    const bayesian = computeBayesianSubjectMastery(
      correct,
      solved,
      diagPct,
      evidenceGate.activePracticeDays
    );
    const hasRealData = solved > 0 || typeof diagPct === 'number';

    return {
      canonicalName,
      shortCode: meta.code,
      displayLabel: meta.shortName,
      percent: bayesian.smoothedPercent,
      rawAccuracy: bayesian.rawAccuracy,
      rangeLow: bayesian.lowerBound,
      rangeHigh: bayesian.upperBound,
      calibrationTarget: CALIBRATION_MIN_SOLVED,
      attempts: solved,
      correct,
      hasRealData,
      masteryStage: bayesian.masteryStage,
      ringColor: palette.ringColor,
      textColor: palette.textColor,
    };
  });

  const totalQuestionsSolved = Object.values(realProgress.subjectStats).reduce(
    (sum, s) => sum + (s?.solved || 0),
    0
  );

  // Determine daily prepared focus:
  // 1. Failure-First -> 2. Due Graduated Spaced Review -> 3. Blueprint/Onboarding (only if ungraduated) -> 4. Next Syllabus Topic
  const aiConfig = loadPracticeAiConfig(rawSubjects);
  const activeBlueprint = aiConfig.blueprint;
  const failurePlan = getDailyFailureDrillPlan(rawSubjects);

  const blueprintSubject =
    activeBlueprint?.recommendedSubjectCanonical &&
    rawSubjects.includes(activeBlueprint.recommendedSubjectCanonical)
      ? activeBlueprint.recommendedSubjectCanonical
      : null;
  const blueprintTopic = activeBlueprint?.recommendedTopic?.trim() || null;
  const blueprintActive =
    Boolean(blueprintSubject && blueprintTopic) &&
    !isTopicRecoveredAfterMiss(blueprintSubject!, blueprintTopic!);

  const onboardingSubject =
    typeof onboarding?.prioritySubject === 'string' &&
    rawSubjects.includes(onboarding.prioritySubject)
      ? onboarding.prioritySubject
      : null;
  const onboardingTopic =
    typeof onboarding?.troubleTopic === 'string' && onboarding.troubleTopic.trim().length >= 3
      ? onboarding.troubleTopic.trim()
      : null;
  const onboardingActive =
    Boolean(onboardingSubject && onboardingTopic) &&
    !isTopicRecoveredAfterMiss(onboardingSubject!, onboardingTopic!);

  const lowestSubject = [...subjects].sort((a, b) => a.percent - b.percent)[0] || subjects[0];
  const priorityCanonical =
    ((failurePlan.isFailureDriven || failurePlan.isSpacedReviewDue || failurePlan.graduatedCount > 0) &&
      failurePlan.subjectCanonical) ||
    (blueprintActive && blueprintSubject) ||
    (onboardingActive && onboardingSubject) ||
    failurePlan.subjectCanonical ||
    lowestSubject.canonicalName;

  const focusMeta = SUBJECT_SHORT_CODES[priorityCanonical] || {
    code: priorityCanonical.slice(0, 4).toUpperCase(),
    shortName: priorityCanonical,
  };

  const recommendedTopic =
    ((failurePlan.isFailureDriven || failurePlan.isSpacedReviewDue || failurePlan.graduatedCount > 0) &&
      failurePlan.topicLabel) ||
    (blueprintActive && blueprintTopic) ||
    (onboardingActive && onboardingTopic) ||
    failurePlan.topicLabel ||
    SUBJECT_TOPIC_DEFAULTS[priorityCanonical] ||
    'Periodic table trends';

  const recommendedEvidence =
    failurePlan.isFailureDriven || failurePlan.isSpacedReviewDue || failurePlan.graduatedCount > 0
      ? failurePlan.evidence
      : blueprintActive
      ? `${focusMeta.shortName} · structured by SABI AI`
      : failurePlan.evidence;

  // Strictly real streak, XP, level, and daily goal — zero fake defaults
  const streakDays = realProgress.streakDays;
  const longestStreak = realProgress.longestStreak;
  const xpBalance = economy.totalXp;
  const level = Math.max(1, Math.floor(xpBalance / 250) + 1);
  const dailyGoalTarget = activeBlueprint?.dailyXpGoal || 40;
  const dailyGoalDone = Math.min(dailyGoalTarget, economy.dailyXp);
  const practicedToday = Boolean(
    realProgress.dailyActivityLog[todayIso] &&
      isQualifyingStudyDayEntry(realProgress.dailyActivityLog[todayIso])
  );

  const weeklyDays = buildCurrentWeekDays(realProgress.dailyActivityLog, todayIso);
  const monthCal = buildCurrentMonthCalendar(
    realProgress.dailyActivityLog,
    dailyGoalDone,
    todayIso
  );

  const totalQuestionsCorrect = Object.values(realProgress.subjectStats).reduce(
    (sum, s) => sum + (s?.correct || 0),
    0
  );
  const overallAccuracyPercent =
    totalQuestionsSolved > 0
      ? Math.max(0, Math.min(100, Math.round((totalQuestionsCorrect / totalQuestionsSolved) * 100)))
      : 0;

  const consistency = computeWeeklyConsistencyFromLog(realProgress.dailyActivityLog, todayIso);
  const previousStoredTier = readStoredPreviousLeagueTier();
  const leagueTier = resolveLeagueTier({
    xpBalance,
    totalQuestionsSolved,
    accuracyPercent: overallAccuracyPercent,
    consistentWeeks: consistency.consistentWeeks,
    daysSinceLastActive: consistency.daysSinceLastActive,
    previousTier: previousStoredTier,
  });
  const userInitial = firstName.charAt(0).toUpperCase() || 'S';

  const leagueTitles: Record<LeagueTierId, { name: string; meta: string }> = {
    unranked: { name: 'No League Yet', meta: 'Complete 1 practice session to enter Blue League' },
    blue: {
      name: 'Blue League',
      meta: '450+ XP · 2+ consistent weeks · >= 55% accuracy promotes to Silver',
    },
    silver: {
      name: 'Silver League',
      meta: '1,200+ XP · 3+ consistent weeks · >= 70% accuracy promotes to Gold',
    },
    gold: {
      name: 'Gold League',
      meta: 'Elite tier — hold >= 55% accuracy & stay active (< 14d gap) to keep Gold',
    },
  };

  const cachedTierRows = readCachedRemoteLeagueRowsForTier(leagueTier);
  const leagueRows: LeagueRow[] =
    leagueTier !== 'unranked'
      ? cachedTierRows && cachedTierRows.length > 0
        ? cachedTierRows
        : [
            {
              rank: 1,
              name: `${firstName} (You)`,
              initial: userInitial,
              avatarBg: '#711AE3',
              xp: xpBalance,
              questionsSolved: totalQuestionsSolved,
              accuracyPercent: overallAccuracyPercent,
              streakDays,
              consistentWeeks: consistency.consistentWeeks,
              isCurrentUser: true,
              zone: 'safe',
            },
          ]
      : [];

  return {
    firstName,
    fullName: cleanedFullName,
    level,
    streakDays,
    longestStreak,
    practicedToday,
    activePracticeDays: evidenceGate.activePracticeDays,
    requiredPracticeDays: evidenceGate.requiredPracticeDays,
    evidenceDaysRemaining: evidenceGate.daysRemaining,
    isEvidenceUnlocked: evidenceGate.isEvidenceUnlocked,
    evidenceStatusLabel: evidenceGate.statusLabel,
    evidencePromptMessage: evidenceGate.promptMessage,
    xpBalance,
    diamondsBalance: economy.totalDiamonds,
    subscriptionDiamonds: economy.subscriptionDiamonds,
    assistanceDiamonds: economy.assistanceDiamonds,
    xpPerAssistanceDiamond: XP_PER_ASSISTANCE_DIAMOND,
    xpTowardNextDiamond: economy.xpTowardNextDiamond,
    dailyAssistanceDiamondsEarned: economy.dailyAssistanceDiamondsEarned,
    dailyAssistanceDiamondCap: DAILY_ASSISTANCE_DIAMOND_CAP,
    dailyStudyMinutes: economy.dailyStudyMinutes,
    totalQuestionsSolved,
    dailyGoalDone,
    dailyGoalTarget,
    daysToJamb: computeDaysToNextJamb(),
    subjects,
    recommendedSubject: focusMeta.shortName,
    recommendedSubjectCanonical: priorityCanonical,
    recommendedTopic,
    recommendedEvidence,
    recommendedMinutes:
      failurePlan.isFailureDriven || failurePlan.isSpacedReviewDue
        ? failurePlan.estimatedMinutes
        : activeBlueprint?.recommendedMinutes || failurePlan.estimatedMinutes || 8,
    dailyDrillIsFailureDriven: failurePlan.isFailureDriven,
    dailyDrillIsSpacedReview: failurePlan.isSpacedReviewDue,
    dailyDrillQueueStage: failurePlan.queueStage,
    graduatedTopicsCount: failurePlan.graduatedCount,
    totalSyllabusTopicsCount: failurePlan.totalSyllabusCount,
    dailyDrillMissedCount: failurePlan.missedCount,
    dailyDrillWeakTopicsCount: failurePlan.weakTopicsCount,
    weeklyDays,
    calendarMonth: monthCal.monthLabel,
    calendarTodayDay: monthCal.todayDay,
    calendarDays: monthCal.days,
    leagueTier,
    leagueName: leagueTitles[leagueTier].name,
    leagueMeta: leagueTitles[leagueTier].meta,
    leagueRows,
    consistentWeeks: consistency.consistentWeeks,
    activeDaysThisWeek: consistency.activeDaysThisWeek,
    daysSinceLastActive: consistency.daysSinceLastActive,
    overallAccuracyPercent,
  };
}
