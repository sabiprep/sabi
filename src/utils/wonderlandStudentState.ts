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
import {
  LEAGUE_ROLLING_WINDOW_DAYS,
  computeRolling14dLeagueScore,
  resolveLeagueInactivityState,
  resolveSharedAuthoritativeLeagueTier,
  type LeagueInactivityStatus,
} from '../../shared/leagueScoring';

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
  coverageGuardActive: boolean;
  coverageGuardMessage: string | null;
  coverageGuardUnassessedCount: number;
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
  inactivityStatus: LeagueInactivityStatus;
  inactivityWarning: string | null;
  decayMultiplier: number;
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
  rolling14dXp?: number;
  rolling14dSolved?: number;
  rolling14dCorrect?: number;
  rolling14dActiveDays?: number;
  daysSinceLastActive?: number;
}): number {
  return computeRolling14dLeagueScore({
    rolling14dXp: params.rolling14dXp ?? params.xpBalance,
    totalXp: params.xpBalance,
    rolling14dSolved: params.rolling14dSolved ?? params.questionsSolved,
    questionsSolved: params.questionsSolved,
    rolling14dCorrect: params.rolling14dCorrect ?? params.correctCount,
    correctCount: params.correctCount,
    accuracyPercent: params.accuracyPercent,
    sessionsCompleted: params.sessionsCompleted,
    streakDays: params.streakDays,
    consistentWeeks: params.consistentWeeks,
    rolling14dActiveDays: params.rolling14dActiveDays ?? params.activeDaysCount,
    activeDaysCount: params.activeDaysCount,
    daysSinceLastActive: params.daysSinceLastActive ?? 0,
  });
}

function readStoredPreviousLeagueTier(): LeagueTierId | undefined {
  return normalizeClientLeagueTier(readScopedItem('sabi_league_last_tier_v1'));
}

function resolveLeagueTier(params: {
  xpBalance: number;
  rolling14dXp?: number;
  totalQuestionsSolved: number;
  rolling14dSolved?: number;
  rolling14dCorrect?: number;
  sessionsCompleted: number;
  leagueScore: number;
  accuracyPercent: number;
  consistentWeeks: number;
  daysSinceLastActive: number;
  previousTier?: LeagueTierId;
}): LeagueTierId {
  return resolveSharedAuthoritativeLeagueTier({
    rolling14dXp: params.rolling14dXp ?? params.xpBalance,
    totalXp: params.xpBalance,
    rolling14dSolved: params.rolling14dSolved ?? params.totalQuestionsSolved,
    questionsSolved: params.totalQuestionsSolved,
    rolling14dCorrect: params.rolling14dCorrect,
    sessionsCompleted: params.sessionsCompleted,
    leagueScore: params.leagueScore,
    accuracyPercent: params.accuracyPercent,
    consistentWeeks: params.consistentWeeks,
    daysSinceLastActive: params.daysSinceLastActive,
    previousTier: params.previousTier ?? 'unranked',
  }).tier;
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
  const coverageGuardActive = Boolean(failurePlan.coverageGuardActive);
  const hasFailurePlanPriority =
    coverageGuardActive ||
    failurePlan.isFailureDriven ||
    failurePlan.isSpacedReviewDue ||
    failurePlan.graduatedCount > 0;

  const priorityCanonical =
    (hasFailurePlanPriority && failurePlan.subjectCanonical) ||
    (blueprintActive && blueprintSubject) ||
    (onboardingActive && onboardingSubject) ||
    failurePlan.subjectCanonical ||
    lowestSubject.canonicalName;

  const focusMeta = SUBJECT_SHORT_CODES[priorityCanonical] || {
    code: priorityCanonical.slice(0, 4).toUpperCase(),
    shortName: priorityCanonical,
  };

  const recommendedTopic =
    (hasFailurePlanPriority && failurePlan.topicLabel) ||
    (blueprintActive && blueprintTopic) ||
    (onboardingActive && onboardingTopic) ||
    failurePlan.topicLabel ||
    SUBJECT_TOPIC_DEFAULTS[priorityCanonical] ||
    'Periodic table trends';

  const recommendedEvidence = hasFailurePlanPriority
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
  const countUniqueHistoryRuns = (primaryKey: string, legacyKey: string): number => {
    const parseArray = (raw: string | null): unknown[] => {
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    };
    const primary = parseArray(readScopedItem(primaryKey));
    const legacy = parseArray(readScopedItem(legacyKey));
    if (primary.length === 0) return legacy.length;
    if (legacy.length === 0) return primary.length;
    const seenIds = new Set<string>();
    let total = 0;
    for (const item of [...primary, ...legacy]) {
      const id =
        item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'
          ? String((item as { id: string }).id).trim()
          : '';
      if (id) {
        if (seenIds.has(id)) continue;
        seenIds.add(id);
      }
      total += 1;
    }
    return total;
  };
  let storedExamsCount = 0;
  try {
    storedExamsCount =
      countUniqueHistoryRuns('sabi_cbt_mock_history_v1', 'sabi_cbt_history_v1') +
      countUniqueHistoryRuns('sabi_custom_practice_history_v1', 'sabi_custom_run_history_v1');
  } catch {
    storedExamsCount = 0;
  }
  const sessionsCompleted = Math.max(sessionsFromLog, storedExamsCount);
  const activeDaysCount = dailyEntries.filter((entry) => isQualifyingStudyDayEntry(entry)).length;

  const todayUtcMs = parseIsoDateUtc(todayIso).getTime();
  let rolling14dXp = 0;
  let rolling14dSolved = 0;
  let rolling14dCorrect = 0;
  let rolling14dActiveDays = 0;
  for (const [dateKey, entry] of Object.entries(realProgress.dailyActivityLog)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !entry) continue;
    const diffDays = Math.floor((todayUtcMs - parseIsoDateUtc(dateKey).getTime()) / 86_400_000);
    if (diffDays >= 0 && diffDays < LEAGUE_ROLLING_WINDOW_DAYS) {
      rolling14dXp += Math.max(0, entry.xpEarned || 0);
      rolling14dSolved += Math.max(0, entry.questionsPracticed || 0);
      rolling14dCorrect += Math.max(0, entry.correctCount || 0);
      if (isQualifyingStudyDayEntry(entry)) {
        rolling14dActiveDays += 1;
      }
    }
  }
  const hasAnyDailyEntries = dailyEntries.length > 0;
  const effectiveRollingXp =
    rolling14dXp > 0 || hasAnyDailyEntries ? rolling14dXp : xpBalance;
  const effectiveRollingSolved =
    rolling14dSolved > 0 || hasAnyDailyEntries ? rolling14dSolved : totalQuestionsSolved;
  const effectiveRollingCorrect =
    rolling14dSolved > 0 || hasAnyDailyEntries ? rolling14dCorrect : totalQuestionsCorrect;
  const effectiveRollingAccuracy =
    effectiveRollingSolved > 0
      ? Math.max(
          0,
          Math.min(100, Math.round((effectiveRollingCorrect / effectiveRollingSolved) * 100))
        )
      : overallAccuracyPercent;

  const effectiveDaysSinceLastActive = hasAnyDailyEntries
    ? consistency.daysSinceLastActive
    : 0;
  const inactivity = resolveLeagueInactivityState(effectiveDaysSinceLastActive);

  const leagueScore = computeClientPerformanceLeagueScore({
    correctCount: totalQuestionsCorrect,
    questionsSolved: totalQuestionsSolved,
    accuracyPercent: effectiveRollingAccuracy,
    sessionsCompleted,
    streakDays,
    consistentWeeks: consistency.consistentWeeks,
    activeDaysCount,
    xpBalance,
    rolling14dXp: effectiveRollingXp,
    rolling14dSolved: effectiveRollingSolved,
    rolling14dCorrect: effectiveRollingCorrect,
    rolling14dActiveDays: rolling14dActiveDays || (effectiveRollingSolved > 0 ? 1 : 0),
    daysSinceLastActive: inactivity.inactivityDays,
  });

  const previousStoredTier = readStoredPreviousLeagueTier();
  const leagueTier = resolveLeagueTier({
    xpBalance,
    rolling14dXp: effectiveRollingXp,
    totalQuestionsSolved,
    rolling14dSolved: effectiveRollingSolved,
    rolling14dCorrect: effectiveRollingCorrect,
    sessionsCompleted,
    leagueScore,
    accuracyPercent: effectiveRollingAccuracy,
    consistentWeeks: consistency.consistentWeeks,
    daysSinceLastActive: inactivity.inactivityDays,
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
      hasFailurePlanPriority
        ? failurePlan.estimatedMinutes
        : activeBlueprint?.recommendedMinutes || failurePlan.estimatedMinutes || 8,
    dailyDrillIsFailureDriven: failurePlan.isFailureDriven,
    dailyDrillIsSpacedReview: failurePlan.isSpacedReviewDue,
    dailyDrillQueueStage: failurePlan.queueStage,
    coverageGuardActive,
    coverageGuardMessage: failurePlan.coverageGuardMessage || null,
    coverageGuardUnassessedCount: coverageGuardActive ? Math.max(1, subjects.filter((s) => s.attempts < 10 || (s.activeDays ?? 0) < 2).length) : 0,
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
    daysSinceLastActive: inactivity.inactivityDays,
    inactivityStatus: inactivity.inactivityStatus,
    inactivityWarning: leagueTier !== 'unranked' ? inactivity.warningMessage : null,
    decayMultiplier: inactivity.decayMultiplier,
    overallAccuracyPercent,
  };
}
