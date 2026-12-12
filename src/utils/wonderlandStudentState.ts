import {
  DAILY_ASSISTANCE_DIAMOND_CAP,
  SUBJECT_EVIDENCE_MIN_ACTIVE_DAYS,
  XP_PER_ASSISTANCE_DIAMOND,
  computeWeeklyConsistencyFromLog,
  getEconomySnapshot,
  getEvidenceGateState,
  getRealUserProgress,
  getSubjectActiveDaysCount,
  getTodayIsoDate,
  getWeightedSubjectTotals,
  isQualifyingStudyDayEntry,
} from './userProgressStore';
import { loadPracticeAiConfig } from './sabiAiPracticeConfig';
import {
  getDailyFailureDrillPlan,
  isTopicInCooldown,
  isTopicRecoveredAfterMiss,
  loadDiagnosticBaseline,
} from './dailyFailurePlan';
import { readScopedItem } from './accountStorage';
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
  activeDays?: number;
  requiredDays?: number;
  hasRealData: boolean;
  masteryStage: MasteryStage;
  ringColor: string;
  textColor: string;
}

export type LeagueTierId =
  | 'unranked'
  | 'novice'
  | 'challenger'
  | 'contender'
  | 'master'
  | 'legend';

export interface LeagueRow {
  rank: number;
  name: string;
  initial: string;
  avatarBg: string;
  leagueScore?: number;
  xp: number;
  questionsSolved?: number;
  correctCount?: number;
  sessionsCompleted?: number;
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
  leagueScore: number;
  sessionsCompleted: number;
  activeDaysCount: number;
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
  History: { code: 'HIST', shortName: 'History' },
  Yoruba: { code: 'YOR', shortName: 'Yoruba' },
  Igbo: { code: 'IGB', shortName: 'Igbo' },
  Hausa: { code: 'HAU', shortName: 'Hausa' },
  Music: { code: 'MUS', shortName: 'Music' },
  'Fine Art': { code: 'ART', shortName: 'Fine Art' },
  French: { code: 'FRN', shortName: 'French' },
  Arabic: { code: 'ARB', shortName: 'Arabic' },
  'Home Economics': { code: 'HECN', shortName: 'Home Econ' },
};

const SUBJECT_RING_PALETTE = [
  { ringColor: '#711AE3', textColor: '#6C19E5' }, // Primary Purple
  { ringColor: '#260559', textColor: '#260559' }, // Deep Ink Purple
  { ringColor: '#059669', textColor: '#047857' }, // Emerald
  { ringColor: '#EA580C', textColor: '#C2410C' }, // Orange
];

const SUBJECT_TOPIC_DEFAULTS: Record<string, string> = {
  Chemistry: 'Periodic Table Trends',
  Physics: 'Projectile Motion & Vectors',
  Mathematics: 'Quadratic Equations',
  'English Language': 'Oral Stress & Intonation',
  Biology: 'Genetics & Heredity',
  Economics: 'Demand, Supply & Elasticity',
  Government: 'Nigerian Federalism',
  'Literature-in-English': 'Literary Devices & Figures',
  Commerce: 'Money & Banking Systems',
  Geography: 'Map Reading & Contours',
  'Agricultural Science': 'Soil Fertility & Management',
  'Christian Religious Studies': 'Synoptic Gospels',
  'Islamic Religious Studies': 'Quranic Revelation & Tafsir',
  'Financial Accounting': 'Control Accounts',
  History: 'Pre-Colonial Nigerian History',
  Yoruba: 'Yoruba Phonology & Orthography',
  Igbo: 'Igbo Phonology & Orthography',
  Hausa: 'Hausa Phonology & Orthography',
  Music: 'Rudiments & Music Notation',
  'Fine Art': 'Elements & Principles of Design',
  French: 'French Comprehension & Vocabulary',
  Arabic: 'Arabic Comprehension & Vocabulary',
  'Home Economics': 'Food, Nutrition & Meal Planning',
};

function readStoredOnboarding(): Record<string, any> | null {
  try {
    const raw =
      readScopedItem('sabi_onboarding_v3_answers') ||
      readScopedItem('sabi_onboarding_wonderland_v3_draft') ||
      readScopedItem('sabi_onboarding_v2_answers');
    const base = raw ? JSON.parse(raw) : {};
    const profileRaw = readScopedItem('sabi_onboarding_profile_v1');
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

export function normalizeClientLeagueTier(raw?: string | null): LeagueTierId | undefined {
  const val = String(raw || '').trim().toLowerCase();
  if (
    val === 'unranked' ||
    val === 'novice' ||
    val === 'challenger' ||
    val === 'contender' ||
    val === 'master' ||
    val === 'legend'
  ) {
    return val;
  }
  if (val === 'blue') return 'novice';
  if (val === 'silver') return 'contender';
  if (val === 'gold') return 'legend';
  return undefined;
}

export function computeClientPerformanceLeagueScore(params: {
  correctCount: number;
  questionsSolved: number;
  accuracyPercent: number;
  sessionsCompleted: number;
  streakDays: number;
  consistentWeeks: number;
  activeDaysCount: number;
  xpBalance: number;
}): number {
  const solved = Math.max(0, Math.round(params.questionsSolved || 0));
  const sessions = Math.max(0, Math.round(params.sessionsCompleted || 0));
  const xp = Math.max(0, Math.round(params.xpBalance || 0));
  if (solved <= 0 && sessions <= 0 && xp <= 0) return 0;

  const correct = solved > 0 ? Math.min(solved, Math.max(0, Math.round(params.correctCount || 0))) : Math.max(0, Math.round(params.correctCount || 0));
  const accuracy = Math.max(0, Math.min(100, Math.round(params.accuracyPercent || 0)));
  const streak = Math.max(0, Math.round(params.streakDays || 0));
  const weeks = Math.max(0, Math.floor(params.consistentWeeks || 0));
  const activeDays = Math.max(0, Math.min(30, Math.floor(params.activeDaysCount || 0)));

  const correctPoints = correct * 10;
  const accuracyQualityBonus =
    solved >= 5
      ? Math.round((Math.max(0, accuracy - 35) / 65) * 150 * Math.min(1, solved / 20))
      : 0;
  const examCompletionBonus = Math.min(400, sessions * 25);
  const consistencyBonus = Math.min(500, streak * 20 + weeks * 80 + activeDays * 5);

  return Math.max(1, correctPoints + accuracyQualityBonus + examCompletionBonus + consistencyBonus);
}

function readStoredPreviousLeagueTier(): LeagueTierId | undefined {
  return normalizeClientLeagueTier(readScopedItem('sabi_league_last_tier_v1'));
}

function resolveLeagueTier(params: {
  xpBalance: number;
  totalQuestionsSolved: number;
  sessionsCompleted: number;
  leagueScore: number;
  accuracyPercent: number;
  consistentWeeks: number;
  daysSinceLastActive: number;
  previousTier?: LeagueTierId;
}): LeagueTierId {
  const {
    xpBalance,
    totalQuestionsSolved,
    sessionsCompleted,
    leagueScore,
    accuracyPercent,
    consistentWeeks,
    daysSinceLastActive,
    previousTier,
  } = params;

  if (xpBalance <= 0 && totalQuestionsSolved <= 0 && sessionsCompleted <= 0) return 'unranked';

  const isInactive = daysSinceLastActive >= 14;
  const hasAccuracySample = totalQuestionsSolved >= 10;
  const poorLegendAccuracy = hasAccuracySample && accuracyPercent < 65;
  const poorMasterAccuracy = hasAccuracySample && accuracyPercent < 55;
  const poorContenderAccuracy = hasAccuracySample && accuracyPercent < 45;
  const poorChallengerAccuracy = hasAccuracySample && accuracyPercent < 40;

  if (isInactive) {
    if (previousTier === 'legend') {
      return leagueScore >= 850 && !poorMasterAccuracy ? 'master' : 'contender';
    }
    if (previousTier === 'master') {
      return leagueScore >= 460 && !poorContenderAccuracy ? 'contender' : 'challenger';
    }
    if (previousTier === 'contender') {
      return leagueScore >= 170 && !poorChallengerAccuracy ? 'challenger' : 'novice';
    }
    return 'novice';
  }

  const qualifiesLegend = leagueScore >= 1650 && consistentWeeks >= 3 && accuracyPercent >= 75;
  const holdsLegend =
    previousTier === 'legend' && leagueScore >= 1450 && consistentWeeks >= 2 && !poorLegendAccuracy;
  if (qualifiesLegend || holdsLegend) return 'legend';

  const qualifiesMaster = leagueScore >= 1000 && consistentWeeks >= 2 && accuracyPercent >= 65;
  const holdsMaster =
    (previousTier === 'master' || previousTier === 'legend') &&
    leagueScore >= 850 &&
    consistentWeeks >= 1 &&
    !poorMasterAccuracy;
  if (qualifiesMaster || holdsMaster) return 'master';

  const qualifiesContender = leagueScore >= 550 && consistentWeeks >= 1 && accuracyPercent >= 55;
  const holdsContender =
    (previousTier === 'contender' || previousTier === 'master' || previousTier === 'legend') &&
    leagueScore >= 460 &&
    !poorContenderAccuracy;
  if (qualifiesContender || holdsContender) return 'contender';

  const qualifiesChallenger =
    leagueScore >= 220 && (!hasAccuracySample || accuracyPercent >= 45);
  const holdsChallenger =
    (previousTier === 'challenger' ||
      previousTier === 'contender' ||
      previousTier === 'master' ||
      previousTier === 'legend') &&
    leagueScore >= 170 &&
    !poorChallengerAccuracy;
  if (qualifiesChallenger || holdsChallenger) return 'challenger';

  return 'novice';
}

function readCachedRemoteLeagueRowsForTier(
  tier: LeagueTierId
): LeagueRow[] | null {
  if (tier === 'unranked') return null;
  try {
    const raw = readScopedItem('sabi_remote_league_cache_v1');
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
    readScopedItem('sabi_user_name') ||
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
    const subjectActiveDays = getSubjectActiveDaysCount(canonicalName, realProgress);
    const weightedTotals = getWeightedSubjectTotals(canonicalName, realProgress);

    const bayesian = computeBayesianSubjectMastery(
      correct,
      solved,
      diagPct,
      evidenceGate.activePracticeDays,
      subjectActiveDays,
      weightedTotals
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
      activeDays: subjectActiveDays,
      requiredDays: SUBJECT_EVIDENCE_MIN_ACTIVE_DAYS,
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
    !isTopicRecoveredAfterMiss(blueprintSubject!, blueprintTopic!) &&
    !isTopicInCooldown(blueprintSubject!, blueprintTopic!);

  const onboardingPriorityList: string[] = Array.isArray(onboarding?.prioritySubjects)
    ? onboarding.prioritySubjects.filter(
        (s: unknown): s is string => typeof s === 'string' && rawSubjects.includes(s)
      )
    : typeof onboarding?.prioritySubject === 'string' &&
      rawSubjects.includes(onboarding.prioritySubject)
    ? [onboarding.prioritySubject]
    : [];
  const onboardingTroubleList: string[] = Array.isArray(onboarding?.troubleTopics)
    ? onboarding.troubleTopics.filter(
        (t: unknown): t is string => typeof t === 'string' && t.trim().length >= 3
      )
    : typeof onboarding?.troubleTopic === 'string' && onboarding.troubleTopic.trim().length >= 3
    ? [onboarding.troubleTopic.trim()]
    : [];

  let onboardingSubject: string | null = null;
  let onboardingTopic: string | null = null;
  for (const subj of onboardingPriorityList) {
    for (const rawTopic of onboardingTroubleList) {
      const topic = rawTopic.trim();
      if (!isTopicRecoveredAfterMiss(subj, topic) && !isTopicInCooldown(subj, topic)) {
        onboardingSubject = subj;
        onboardingTopic = topic;
        break;
      }
    }
    if (onboardingSubject && onboardingTopic) break;
  }
  const onboardingActive = Boolean(onboardingSubject && onboardingTopic);

  const rawConfMap =
    onboarding?.subjectConfidence && typeof onboarding.subjectConfidence === 'object'
      ? (onboarding.subjectConfidence as Record<string, unknown>)
      : {};
  const onboardingPrioritySet = new Set(
    onboardingPriorityList.map((s) => s.trim().toLowerCase())
  );
  const lowestSubject =
    [...subjects].sort((a, b) => {
      if (a.percent !== b.percent) return a.percent - b.percent;
      const aConf =
        typeof rawConfMap[a.canonicalName] === 'number' ? Number(rawConfMap[a.canonicalName]) : 3;
      const bConf =
        typeof rawConfMap[b.canonicalName] === 'number' ? Number(rawConfMap[b.canonicalName]) : 3;
      if (aConf !== bConf) return aConf - bConf;
      const aPri = onboardingPrioritySet.has(a.canonicalName.toLowerCase()) ? 0 : 1;
      const bPri = onboardingPrioritySet.has(b.canonicalName.toLowerCase()) ? 0 : 1;
      return aPri - bPri;
    })[0] || subjects[0];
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
  const dailyEntries = Object.values(realProgress.dailyActivityLog);
  const sessionsFromLog = dailyEntries.reduce(
    (sum, entry) => sum + Math.max(0, entry?.levelsAttempted || 0),
    0
  );
  let storedExamsCount = 0;
  try {
    const cbtHist = JSON.parse(readScopedItem('sabi_cbt_history_v1') || '[]');
    const customHist = JSON.parse(readScopedItem('sabi_custom_run_history_v1') || '[]');
    storedExamsCount =
      (Array.isArray(cbtHist) ? cbtHist.length : 0) +
      (Array.isArray(customHist) ? customHist.length : 0);
  } catch {
    storedExamsCount = 0;
  }
  const sessionsCompleted = Math.max(sessionsFromLog, storedExamsCount);
  const activeDaysCount = dailyEntries.filter((entry) => isQualifyingStudyDayEntry(entry)).length;

  const leagueScore = computeClientPerformanceLeagueScore({
    correctCount: totalQuestionsCorrect,
    questionsSolved: totalQuestionsSolved,
    accuracyPercent: overallAccuracyPercent,
    sessionsCompleted,
    streakDays,
    consistentWeeks: consistency.consistentWeeks,
    activeDaysCount,
    xpBalance,
  });

  const previousStoredTier = readStoredPreviousLeagueTier();
  const leagueTier = resolveLeagueTier({
    xpBalance,
    totalQuestionsSolved,
    sessionsCompleted,
    leagueScore,
    accuracyPercent: overallAccuracyPercent,
    consistentWeeks: consistency.consistentWeeks,
    daysSinceLastActive: consistency.daysSinceLastActive,
    previousTier: previousStoredTier,
  });
  const userInitial = firstName.charAt(0).toUpperCase() || 'S';

  const leagueTitles: Record<LeagueTierId, { name: string; meta: string }> = {
    unranked: {
      name: 'No League Yet',
      meta: 'Complete 1 practice session to enter Novice League',
    },
    novice: {
      name: 'Novice League',
      meta: '220+ League Score & >= 45% accuracy promotes to Challenger',
    },
    challenger: {
      name: 'Challenger League',
      meta: '550+ Score · 1 consistent week · >= 55% accuracy promotes to Contender',
    },
    contender: {
      name: 'Contender League',
      meta: '1,000+ Score · 2 consistent weeks · >= 65% accuracy promotes to Master',
    },
    master: {
      name: 'Master League',
      meta: '1,650+ Score · 3 consistent weeks · >= 75% accuracy promotes to Legend',
    },
    legend: {
      name: 'Legend League',
      meta: 'Peak JAMB mastery tier — hold >= 65% accuracy & stay active (< 14d gap)',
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
              leagueScore,
              xp: xpBalance,
              questionsSolved: totalQuestionsSolved,
              correctCount: totalQuestionsCorrect,
              sessionsCompleted,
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
    leagueScore,
    sessionsCompleted,
    activeDaysCount,
    leagueRows,
    consistentWeeks: consistency.consistentWeeks,
    activeDaysThisWeek: consistency.activeDaysThisWeek,
    daysSinceLastActive: consistency.daysSinceLastActive,
    overallAccuracyPercent,
  };
}
