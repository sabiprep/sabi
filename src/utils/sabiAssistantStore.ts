import { CURATED_STARTER_QUESTIONS, getShortSubjectLabel } from '../data/curatedStarterQuestions';
import { getClientSeedQuestions } from '../data/clientQuestionBank';
import { buildPostLoginAdaptiveQueue } from './dailyFailurePlan';
import { normalizeAlocMathAndMarkup } from './mathNormalization';
import { getSubjectRatingsSnapshot } from './progressInsightsEngine';
import { isQuestionMissingRequiredMedia } from './questionFingerprinting';
import type { AssistantGroundingSource, AssistantLauncherCard } from './sabiChatIntent';
import {
  compactAttachmentForStorage,
  type AssistantAttachmentPayload,
} from './assistantAttachments';
import { topicsMatch } from './topicAliasMapper';
import {
  getEconomySnapshot,
  getTodayIsoDate,
  spendUserDiamonds,
} from './userProgressStore';
import { getWonderlandDashboardState } from './wonderlandStudentState';
import {
  bulkDeleteAssistantSessionsOnServer,
  deleteAssistantSessionOnServer,
  hydrateAssistantSessionsFromServer,
  patchAssistantSessionOnServer,
  scheduleStudyVaultCloudSync,
  syncAssistantSessionToServer,
} from './studyVaultSync';
import { readScopedItem, removeScopedItem, writeScopedItem } from './accountStorage';

export { hydrateAssistantSessionsFromServer };

export type AssistantLanguage = 'english' | 'pidgin';
export type AssistantExplanationDepth = 'detailed' | 'short';
export type ExamUrgencyPhase =
  | 'final_sprint'
  | 'intensive_acceleration'
  | 'structured_mastery'
  | 'foundation_building';

export interface LearnerFailureTopicTelemetry {
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  missedCount: number;
  accuracyPercent: number | null;
  evidence: string;
}

export interface LearnerSubjectTelemetry {
  subjectCanonical: string;
  displayLabel: string;
  shortCode: string;
  status: string;
  accuracyPercent: number | null;
  attempts: number;
  correct: number;
  weakTopics: string[];
}

export interface OnboardingPostureSnapshot {
  targetScore?: number;
  targetCourse?: string;
  targetUniversity?: string;
  currentClass?: string;
  attempts?: string;
  yearsOutOfSchool?: string;
  subjectConfidence?: Record<string, number>;
  prioritySubjects?: string[];
  struggleType?: string;
  troubleTopics?: string[];
  studyStyle?: string;
  dailyStudyHours?: string;
  explanationPreference?: string;
  languagePreference?: string;
}

export interface LearnerCoachTelemetry {
  firstName: string;
  todayIso: string;
  officialJambDateIso: string;
  daysToJamb: number;
  examUrgencyPhase: ExamUrgencyPhase;
  examUrgencyLabel: string;
  overallAccuracyPercent: number;
  totalQuestionsSolved: number;
  graduatedTopicsCount: number;
  totalSyllabusTopicsCount: number;
  activeMistakesCount: number;
  topFailureTopics: LearnerFailureTopicTelemetry[];
  dueSpacedReviewTopics: Array<{
    subjectCanonical: string;
    subjectLabel: string;
    topicLabel: string;
    intervalDays: number;
  }>;
  practicedToday: boolean;
  streakDays: number;
  longestStreak: number;
  dailyStudyMinutes: number;
  dailyXpDone: number;
  dailyXpTarget: number;
  activeDaysThisWeek: number;
  consistentWeeks: number;
  subjectSnapshots: LearnerSubjectTelemetry[];
  prioritySubjectCanonical: string;
  prioritySubjectLabel: string;
  priorityTopicLabel: string;
  priorityQueueStage: 'failure_recovery' | 'spaced_review' | 'syllabus_advance';
  priorityReason: string;
  onboardingPosture?: OnboardingPostureSnapshot;
}

export interface AssistantPreparedQuestionItem {
  id: string;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  question: string;
  options: Record<'A' | 'B' | 'C' | 'D', string>;
  answer: 'A' | 'B' | 'C' | 'D';
  explanationShort: string;
  explanationFull: string;
  explanationPidgin: string;
  year?: number;
  difficulty?: 'easy' | 'medium' | 'hard';
}

export interface AssistantPreparedPracticeDirectory {
  directoryId: string;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  targetCount: 15 | 20 | 30;
  questions: AssistantPreparedQuestionItem[];
}

export interface AssistantAttachedQuestion {
  questionId: string;
  subject: string;
  topic: string;
  question: string;
  options: Record<'A' | 'B' | 'C' | 'D', string>;
  correctOption: 'A' | 'B' | 'C' | 'D';
  selectedOption: 'A' | 'B' | 'C' | 'D' | null;
  section?: string | null;
  sourceMode: 'smart' | 'custom' | 'cbt_review' | 'mistakes';
}

export interface AssistantChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  subject: string;
  topic?: string;
  createdAt: string;
  creditSource?: 'assistance' | 'subscription' | 'free_open_ai' | 'free_fallback';
  preparedDirectory?: AssistantPreparedPracticeDirectory;
  attachedQuestion?: AssistantAttachedQuestion;
  attachments?: AssistantAttachmentPayload[];
  groundingSources?: AssistantGroundingSource[];
  launcherCards?: AssistantLauncherCard[];
  isAutomatedCoachBriefing?: boolean;
  coachBriefingDate?: string;
}

export interface AssistantChatSession {
  id: string;
  title: string;
  subject: string;
  topic?: string;
  createdAt: string;
  updatedAt: string;
  messages: AssistantChatMessage[];
  topicMemory?: string;
  isAutomatedCoach?: boolean;
  isSaved?: boolean;
  lastCoachBriefingDate?: string;
  awaitingUserReply?: boolean;
  coachDayIndex?: number;
}

export type AssistantPreferredProvider = 'auto' | 'gemini' | 'deepseek' | 'openai' | 'anthropic';

export interface AssistantSettings {
  language: AssistantLanguage;
  explanationDepth: AssistantExplanationDepth;
  defaultSubject: string;
  preferredProvider?: AssistantPreferredProvider;
  preferredModel?: string;
}

export interface AssistantStarterPrompt {
  id: string;
  label: string;
  subject: string;
  topic?: string;
  prompt: string;
  isWeakTopic?: boolean;
}

export interface AssistantCreditState {
  totalCredits: number;
  subscriptionDiamonds: number;
  assistanceDiamonds: number;
  costPerReply: number;
  hasEnoughCredits: boolean;
  freeOpenAiMode: boolean;
  xpPerAssistanceDiamond: number;
  xpTowardNextDiamond: number;
  xpNeededForNextDiamond: number;
  dailyAssistanceDiamondsEarned: number;
  dailyAssistanceDiamondCap: number;
  subscriptionPlan: 'free' | 'scholar_pass' | 'citadel_pro';
}

export const AI_CREDIT_COST_PER_REPLY = 1;
/**
 * Stage 1: Open AI Access is enabled for all users while subscription patterns are deferred.
 * Users with 0 diamonds can chat freely with SABI AI without hitting a credit gate.
 */
export const SABI_FREE_OPEN_AI_MODE = true;
export const MAX_STORED_ASSISTANT_MESSAGES = 40;
export const MAX_STORED_ASSISTANT_SESSIONS = 25;
export const AUTOMATED_COACH_SESSION_ID = 'sabi-automated-daily-coach';
export const AUTOMATED_COACH_SESSION_TITLE = 'SABI AI Daily Coach';

const LEGACY_MESSAGES_KEY = 'sabi_assistant_chat_v1';
const SESSIONS_STORAGE_KEY = 'sabi_assistant_sessions_v2';
const ACTIVE_SESSION_KEY = 'sabi_assistant_active_session_v2';
const SETTINGS_STORAGE_KEY = 'sabi_assistant_settings_v1';
const MEMORY_STORAGE_KEY = 'sabi_assistant_topic_memory_v1';
const LANGUAGE_STORAGE_KEY = 'sabi_assistant_lang_v1';

const DEFAULT_SETTINGS: AssistantSettings = {
  language: 'english',
  explanationDepth: 'detailed',
  defaultSubject: 'All Subjects',
  preferredProvider: 'auto',
};

const SUBJECT_STARTER_BANK: Record<string, { label: string; topic: string; prompt: string }[]> = {
  'English Language': [
    {
      label: 'Oral stress & emphatic stress',
      topic: 'Oral English',
      prompt: 'Teach me the fastest rules for JAMB emphatic stress and word stress with 3 exam examples.',
    },
    {
      label: 'Concord & subject-verb rules',
      topic: 'Concord',
      prompt: 'Summarize the top JAMB concord rules that trick candidates most and quiz me on one.',
    },
  ],
  Mathematics: [
    {
      label: 'Quadratic roots & discriminant',
      topic: 'Quadratic Equations',
      prompt: 'Explain how to use the discriminant and sum/product of roots to solve JAMB quadratic questions fast.',
    },
    {
      label: 'Calculus differentiation tricks',
      topic: 'Differentiation',
      prompt: 'Walk me through JAMB differentiation shortcuts for turning points and gradients step by step.',
    },
  ],
  Physics: [
    {
      label: 'Projectile motion formulas',
      topic: 'Projectile Motion',
      prompt: 'Break down the key JAMB projectile motion formulas (time of flight, max height, range) with a worked example.',
    },
    {
      label: 'Electricity & Ohm’s Law circuits',
      topic: 'Current Electricity',
      prompt: 'How do I quickly solve series-parallel resistor and internal resistance questions in JAMB Physics?',
    },
  ],
  Chemistry: [
    {
      label: 'Periodic table trends',
      topic: 'Periodic Table',
      prompt: 'Explain ionization energy, electronegativity, and atomic radius trends across periods and down groups for JAMB.',
    },
    {
      label: 'Stoichiometry & mole calculations',
      topic: 'Mole Concept',
      prompt: 'Show me a foolproof step-by-step method for JAMB mole ratio and gas volume calculations.',
    },
  ],
  Biology: [
    {
      label: 'Genetics & Mendelian crosses',
      topic: 'Genetics',
      prompt: 'Explain monohybrid and dihybrid crosses plus blood group inheritance the way JAMB tests them.',
    },
    {
      label: 'Ecology & nutrient cycles',
      topic: 'Ecology',
      prompt: 'Summarize the nitrogen cycle and ecological succession key terms that JAMB repeats every year.',
    },
  ],
  Economics: [
    {
      label: 'Elasticity of demand',
      topic: 'Elasticity',
      prompt: 'How do I calculate price elasticity of demand and interpret elastic vs inelastic goods for JAMB?',
    },
  ],
  Government: [
    {
      label: 'Nigerian federalism & constitutions',
      topic: 'Constitutional Development',
      prompt: 'Compare Clifford, Richards, Macpherson, and Lyttleton constitutions in a crisp JAMB revision table.',
    },
  ],
};

const GENERAL_STARTERS: AssistantStarterPrompt[] = [
  {
    id: 'gen-time',
    label: '120-minute CBT pacing plan',
    subject: 'All Subjects',
    topic: 'Exam Strategy',
    prompt: 'Give me a practical minute-by-minute time management plan for all 180 JAMB CBT questions in 2 hours.',
  },
  {
    id: 'gen-traps',
    label: 'Spot common JAMB option traps',
    subject: 'All Subjects',
    topic: 'Exam Strategy',
    prompt: 'What are the most common wrong-option traps JAMB sets across English and my other 3 subjects?',
  },
  {
    id: 'gen-revision',
    label: 'High-yield 7-day revision plan',
    subject: 'All Subjects',
    topic: 'Study Plan',
    prompt: 'Create a focused 7-day JAMB revision schedule balancing my 4 subjects for a 300+ score.',
  },
  {
    id: 'gen-formula',
    label: 'Must-know formulas & definitions',
    subject: 'All Subjects',
    topic: 'Quick Recap',
    prompt: 'Quiz me with 3 high-frequency JAMB concepts across my subjects and explain any I miss.',
  },
];

function sanitizeAttachedQuestion(raw: unknown): AssistantAttachedQuestion | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const q = raw as Partial<AssistantAttachedQuestion>;
  if (typeof q.question !== 'string' || !q.question.trim() || !q.options) return undefined;
  return {
    questionId: typeof q.questionId === 'string' ? q.questionId : `q-${Date.now()}`,
    subject: typeof q.subject === 'string' && q.subject ? q.subject : 'All Subjects',
    topic: typeof q.topic === 'string' ? q.topic : 'Core Syllabus',
    question: q.question,
    options: {
      A: String(q.options.A ?? ''),
      B: String(q.options.B ?? ''),
      C: String(q.options.C ?? ''),
      D: String(q.options.D ?? ''),
    },
    correctOption:
      q.correctOption === 'A' || q.correctOption === 'B' || q.correctOption === 'C' || q.correctOption === 'D'
        ? q.correctOption
        : 'A',
    selectedOption:
      q.selectedOption === 'A' || q.selectedOption === 'B' || q.selectedOption === 'C' || q.selectedOption === 'D'
        ? q.selectedOption
        : null,
    ...(typeof q.section === 'string' ? { section: q.section } : {}),
    sourceMode:
      q.sourceMode === 'custom' || q.sourceMode === 'cbt_review' || q.sourceMode === 'mistakes'
        ? q.sourceMode
        : 'smart',
  };
}

function sanitizeMessages(raw: unknown): AssistantChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (m): m is AssistantChatMessage =>
        Boolean(m) &&
        typeof (m as AssistantChatMessage).id === 'string' &&
        ((m as AssistantChatMessage).role === 'user' || (m as AssistantChatMessage).role === 'assistant') &&
        typeof (m as AssistantChatMessage).text === 'string' &&
        (m as AssistantChatMessage).text.trim().length > 0
    )
    .map((m) => {
      const attached = sanitizeAttachedQuestion(m.attachedQuestion);
      const groundingSources = Array.isArray(m.groundingSources)
        ? m.groundingSources.filter(
            (src): src is AssistantGroundingSource =>
              Boolean(src) &&
              typeof src.title === 'string' &&
              typeof src.url === 'string' &&
              /^https?:\/\//i.test(src.url)
          )
        : undefined;
      const launcherCards = Array.isArray(m.launcherCards)
        ? m.launcherCards.filter(
            (card): card is AssistantLauncherCard =>
              Boolean(card) &&
              typeof card.id === 'string' &&
              (card.kind === 'smart' || card.kind === 'custom' || card.kind === 'cbt') &&
              typeof card.title === 'string' &&
              typeof card.route === 'string'
          )
        : undefined;
      const attachments = Array.isArray(m.attachments)
        ? m.attachments
            .filter(
              (att): att is AssistantAttachmentPayload =>
                Boolean(att) &&
                typeof att.id === 'string' &&
                (att.kind === 'image' || att.kind === 'document') &&
                typeof att.name === 'string'
            )
            .slice(0, 6)
            .map((att) => compactAttachmentForStorage(att))
        : undefined;
      return {
        ...m,
        ...(attached ? { attachedQuestion: attached } : {}),
        ...(attachments && attachments.length > 0 ? { attachments } : {}),
        ...(groundingSources && groundingSources.length > 0 ? { groundingSources } : {}),
        ...(launcherCards && launcherCards.length > 0 ? { launcherCards } : {}),
      };
    })
    .slice(-MAX_STORED_ASSISTANT_MESSAGES);
}

export function deriveChatTitleFromPrompt(prompt: string, fallback = 'New SABI Chat'): string {
  const cleaned = prompt.replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.length > 46 ? `${cleaned.slice(0, 45).trimEnd()}…` : cleaned;
}

function sortAssistantSessions(sessions: AssistantChatSession[]): AssistantChatSession[] {
  return [...sessions].sort((a, b) => {
    const aCoach = Boolean(a.isAutomatedCoach || a.id === AUTOMATED_COACH_SESSION_ID);
    const bCoach = Boolean(b.isAutomatedCoach || b.id === AUTOMATED_COACH_SESSION_ID);
    if (aCoach !== bCoach) return aCoach ? -1 : 1;

    const aSaved = Boolean(a.isSaved);
    const bSaved = Boolean(b.isSaved);
    if (aSaved !== bSaved) return aSaved ? -1 : 1;

    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

function writeSessions(sessions: AssistantChatSession[]): AssistantChatSession[] {
  const sorted = sortAssistantSessions(sessions);
  const trimmed = sorted
    .slice(0, MAX_STORED_ASSISTANT_SESSIONS)
    .map((s) => ({
      ...s,
      messages: sanitizeMessages(s.messages),
    }));
  try {
    writeScopedItem(SESSIONS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
  return trimmed;
}

function computeOfficialJambDateAndDays(nowDate = new Date()): {
  officialJambDateIso: string;
  daysToJamb: number;
  examUrgencyPhase: ExamUrgencyPhase;
  examUrgencyLabel: string;
} {
  const year = nowDate.getFullYear();
  let target = new Date(Date.UTC(year, 3, 20)); // Official April 20 UTME window
  if (target.getTime() <= nowDate.getTime()) {
    target = new Date(Date.UTC(year + 1, 3, 20));
  }
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, '0');
  const d = String(target.getUTCDate()).padStart(2, '0');
  const officialJambDateIso = `${y}-${m}-${d}`;
  const daysToJamb = Math.max(
    1,
    Math.ceil((target.getTime() - nowDate.getTime()) / (1000 * 60 * 60 * 24))
  );

  let examUrgencyPhase: ExamUrgencyPhase = 'foundation_building';
  let examUrgencyLabel = 'Foundation & Syllabus Coverage Phase';
  if (daysToJamb <= 30) {
    examUrgencyPhase = 'final_sprint';
    examUrgencyLabel = 'Final 30-Day JAMB CBT Sprint';
  } else if (daysToJamb <= 90) {
    examUrgencyPhase = 'intensive_acceleration';
    examUrgencyLabel = 'Intensive Mistake-Recovery & Speed Phase';
  } else if (daysToJamb <= 180) {
    examUrgencyPhase = 'structured_mastery';
    examUrgencyLabel = 'Structured Topic Mastery Phase';
  }

  return {
    officialJambDateIso,
    daysToJamb,
    examUrgencyPhase,
    examUrgencyLabel,
  };
}

export function readOnboardingPostureFromStorage(): OnboardingPostureSnapshot | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw =
      readScopedItem('sabi_onboarding_v3_answers') ||
      readScopedItem('sabi_onboarding_wonderland_v3_draft') ||
      readScopedItem('sabi_onboarding_v2_answers');
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return undefined;
    const prioritySubjects = Array.isArray(parsed.prioritySubjects)
      ? parsed.prioritySubjects.map(String).filter(Boolean)
      : typeof parsed.prioritySubject === 'string' && parsed.prioritySubject.trim()
      ? [parsed.prioritySubject.trim()]
      : undefined;
    const troubleTopics = Array.isArray(parsed.troubleTopics)
      ? parsed.troubleTopics.map(String).filter(Boolean)
      : typeof parsed.troubleTopic === 'string' && parsed.troubleTopic.trim()
      ? parsed.troubleTopic
          .split(',')
          .map((t: string) => t.trim())
          .filter(Boolean)
      : undefined;
    const parsedScore = Number(parsed.targetScore);
    return {
      ...(Number.isFinite(parsedScore) && parsedScore >= 100 && parsedScore <= 400
        ? { targetScore: Math.round(parsedScore) }
        : {}),
      ...(typeof parsed.targetCourse === 'string' && parsed.targetCourse.trim()
        ? { targetCourse: parsed.targetCourse.trim() }
        : {}),
      ...(typeof parsed.targetUniversity === 'string' && parsed.targetUniversity.trim()
        ? { targetUniversity: parsed.targetUniversity.trim() }
        : {}),
      ...(typeof parsed.currentClass === 'string' && parsed.currentClass.trim()
        ? { currentClass: parsed.currentClass.trim() }
        : {}),
      ...(typeof parsed.attempts === 'string' && parsed.attempts.trim()
        ? { attempts: parsed.attempts.trim() }
        : {}),
      ...(typeof parsed.yearsOutOfSchool === 'string' && parsed.yearsOutOfSchool.trim()
        ? { yearsOutOfSchool: parsed.yearsOutOfSchool.trim() }
        : {}),
      ...(parsed.subjectConfidence &&
      typeof parsed.subjectConfidence === 'object' &&
      !Array.isArray(parsed.subjectConfidence)
        ? { subjectConfidence: parsed.subjectConfidence as Record<string, number> }
        : {}),
      ...(prioritySubjects && prioritySubjects.length > 0 ? { prioritySubjects } : {}),
      ...(typeof parsed.struggleType === 'string' && parsed.struggleType.trim()
        ? { struggleType: parsed.struggleType.trim() }
        : {}),
      ...(troubleTopics && troubleTopics.length > 0 ? { troubleTopics } : {}),
      ...(typeof parsed.studyStyle === 'string' && parsed.studyStyle.trim()
        ? { studyStyle: parsed.studyStyle.trim() }
        : {}),
      ...(typeof parsed.dailyStudyHours === 'string' && parsed.dailyStudyHours.trim()
        ? { dailyStudyHours: parsed.dailyStudyHours.trim() }
        : {}),
      ...(typeof parsed.explanationPreference === 'string' && parsed.explanationPreference.trim()
        ? { explanationPreference: parsed.explanationPreference.trim() }
        : {}),
      ...(typeof parsed.languagePreference === 'string' && parsed.languagePreference.trim()
        ? { languagePreference: parsed.languagePreference.trim() }
        : {}),
    };
  } catch {
    return undefined;
  }
}

/**
 * Phase 12: Builds a complete, real-time snapshot of the student's performance,
 * failures/mistakes, daily study activities, and official JAMB date countdown.
 */
export function buildLearnerCoachTelemetry(nowDate?: Date): LearnerCoachTelemetry {
  const effectiveNow = nowDate || new Date();
  const dashboard = getWonderlandDashboardState();
  const onboardingPosture = readOnboardingPostureFromStorage();
  const chosenSubjects = dashboard.subjects.map((s) => s.canonicalName);
  const adaptiveQueue = buildPostLoginAdaptiveQueue(chosenSubjects, effectiveNow.toISOString());
  const ratings = getSubjectRatingsSnapshot();
  const todayIso = nowDate
    ? `${effectiveNow.getUTCFullYear()}-${String(effectiveNow.getUTCMonth() + 1).padStart(2, '0')}-${String(effectiveNow.getUTCDate()).padStart(2, '0')}`
    : getTodayIsoDate();
  const jambCountdown = computeOfficialJambDateAndDays(effectiveNow);

  const subjectSnapshots: LearnerSubjectTelemetry[] = dashboard.subjects.map((subj) => {
    const ratingMatch = ratings.subjects.find(
      (r) => r.subject.canonicalName.toLowerCase() === subj.canonicalName.toLowerCase()
    );
    return {
      subjectCanonical: subj.canonicalName,
      displayLabel: subj.displayLabel,
      shortCode: subj.shortCode,
      status: subj.masteryStage,
      accuracyPercent: subj.hasRealData ? subj.percent : null,
      attempts: subj.attempts,
      correct: subj.correct,
      weakTopics: ratingMatch ? ratingMatch.weakTopics.slice(0, 3).map((w) => w.topicLabel) : [],
    };
  });

  const topFailureTopics: LearnerFailureTopicTelemetry[] = adaptiveQueue.failureTopics
    .slice(0, 4)
    .map((f) => ({
      subjectCanonical: f.subjectCanonical,
      subjectLabel: f.subjectLabel,
      topicLabel: f.topicLabel,
      missedCount: f.missedCount ?? 1,
      accuracyPercent: typeof f.accuracyPercent === 'number' ? f.accuracyPercent : null,
      evidence: f.evidence,
    }));

  const dueSpacedReviewTopics = adaptiveQueue.dueGraduatedReviews.slice(0, 3).map((r) => ({
    subjectCanonical: r.subjectCanonical,
    subjectLabel: r.subjectLabel,
    topicLabel: r.topicLabel,
    intervalDays: r.intervalDays ?? 1,
  }));

  const isCoverageGuardActive = Boolean(
    adaptiveQueue.coverageGuard.active && adaptiveQueue.coverageGuard.recommendedSubject
  );
  const topUnassessedSyllabusTopic = isCoverageGuardActive
    ? adaptiveQueue.syllabusQueue.find(
        (entry) =>
          entry.subjectCanonical.toLowerCase() ===
          adaptiveQueue.coverageGuard.recommendedSubject?.toLowerCase()
      )?.topicLabel
    : undefined;

  const prioritySubjectCanonical = isCoverageGuardActive
    ? (adaptiveQueue.coverageGuard.recommendedSubject as string)
    : topFailureTopics[0]?.subjectCanonical ||
      dueSpacedReviewTopics[0]?.subjectCanonical ||
      dashboard.recommendedSubjectCanonical ||
      chosenSubjects[0] ||
      'Chemistry';
  const prioritySubjectLabel = getShortSubjectLabel(prioritySubjectCanonical);
  const priorityTopicLabel = isCoverageGuardActive
    ? topUnassessedSyllabusTopic || dashboard.recommendedTopic || 'Core Foundations'
    : topFailureTopics[0]?.topicLabel ||
      dueSpacedReviewTopics[0]?.topicLabel ||
      dashboard.recommendedTopic ||
      'Periodic table trends';
  const priorityQueueStage = isCoverageGuardActive
    ? 'syllabus_advance'
    : topFailureTopics.length > 0
    ? 'failure_recovery'
    : dueSpacedReviewTopics.length > 0
    ? 'spaced_review'
    : 'syllabus_advance';

  const priorityReason = isCoverageGuardActive
    ? adaptiveQueue.coverageGuard.message ||
      `${prioritySubjectLabel} · Unlock balanced 5-day coverage before revisiting past failures`
    : topFailureTopics.length > 0
    ? topFailureTopics[0].evidence
    : dueSpacedReviewTopics.length > 0
    ? `${prioritySubjectLabel} · Spaced review due (${dueSpacedReviewTopics[0].intervalDays}d retention check)`
    : dashboard.recommendedEvidence ||
      `${prioritySubjectLabel} · Next high-yield JAMB syllabus topic`;

  return {
    firstName: dashboard.firstName,
    todayIso,
    officialJambDateIso: jambCountdown.officialJambDateIso,
    daysToJamb: jambCountdown.daysToJamb,
    examUrgencyPhase: jambCountdown.examUrgencyPhase,
    examUrgencyLabel: jambCountdown.examUrgencyLabel,
    overallAccuracyPercent: dashboard.overallAccuracyPercent,
    totalQuestionsSolved: dashboard.totalQuestionsSolved,
    graduatedTopicsCount: adaptiveQueue.graduatedCount,
    totalSyllabusTopicsCount: adaptiveQueue.totalSyllabusCount,
    activeMistakesCount: adaptiveQueue.activeMistakesCount,
    topFailureTopics,
    dueSpacedReviewTopics,
    practicedToday: dashboard.practicedToday,
    streakDays: dashboard.streakDays,
    longestStreak: dashboard.longestStreak,
    dailyStudyMinutes: dashboard.dailyStudyMinutes,
    dailyXpDone: dashboard.dailyGoalDone,
    dailyXpTarget: dashboard.dailyGoalTarget,
    activeDaysThisWeek: dashboard.activeDaysThisWeek,
    consistentWeeks: dashboard.consistentWeeks,
    subjectSnapshots,
    prioritySubjectCanonical,
    prioritySubjectLabel,
    priorityTopicLabel,
    priorityQueueStage,
    priorityReason,
    ...(onboardingPosture ? { onboardingPosture } : {}),
  };
}

/**
 * Phase 12: Synchronously builds a verified Smart Practice Directory deck for the
 * Automated Daily Coach check-in so the student can test Question 1 inline or open
 * the full 15-question Smart Practice directory immediately with 1 tap.
 */
export function buildAutomatedCoachPreparedDirectory(
  subjectCanonical: string,
  topicLabel: string,
  targetCount: 15 | 20 | 30 = 15
): AssistantPreparedPracticeDirectory {
  const effectiveSubject =
    subjectCanonical && subjectCanonical !== 'All Subjects' ? subjectCanonical : 'Chemistry';
  const shortLabel = getShortSubjectLabel(effectiveSubject);
  const targetLower = effectiveSubject.trim().toLowerCase();
  const isEnglishTarget =
    targetLower === 'english language' || targetLower === 'use of english';
  const matchesSubject = (candSubj: string) => {
    const s = String(candSubj || '').trim().toLowerCase();
    return isEnglishTarget
      ? s === 'english language' || s === 'use of english'
      : s === targetLower;
  };

  const curated = CURATED_STARTER_QUESTIONS.filter((q) => matchesSubject(q.subjectCanonical)).map(
    (q) => ({
      id: q.id,
      subjectCanonical: q.subjectCanonical,
      subjectLabel: shortLabel,
      topicLabel: q.topicLabel || topicLabel,
      question: q.question,
      options: { ...q.options },
      answer: q.answer,
      explanationShort: q.explanationShort,
      explanationFull: q.explanationFull,
      explanationPidgin: q.explanationPidgin,
      year: q.year,
      difficulty: q.difficulty,
    })
  );

  const seed = getClientSeedQuestions()
    .filter(
      (q) =>
        matchesSubject(q.subject) &&
        !isQuestionMissingRequiredMedia(q.question, q.image_url, q.media_payload)
    )
    .map((q) => ({
      id: q.id,
      subjectCanonical: q.subject,
      subjectLabel: shortLabel,
      topicLabel: q.subtopic || q.topic || topicLabel,
      question: normalizeAlocMathAndMarkup(q.question),
      options: {
        A: normalizeAlocMathAndMarkup(q.options.A),
        B: normalizeAlocMathAndMarkup(q.options.B),
        C: normalizeAlocMathAndMarkup(q.options.C),
        D: normalizeAlocMathAndMarkup(q.options.D),
      },
      answer: q.answer,
      explanationShort: normalizeAlocMathAndMarkup(
        q.explanation_short || q.explanation || 'Review the governing JAMB concept.'
      ),
      explanationFull: normalizeAlocMathAndMarkup(q.explanation || q.explanation_short || ''),
      explanationPidgin: normalizeAlocMathAndMarkup(
        q.explanation_pidgin || q.explanation || q.explanation_short || ''
      ),
      year: q.year,
      difficulty: q.difficulty,
    }));

  const seenIds = new Set<string>();
  const combined: AssistantPreparedQuestionItem[] = [];
  for (const item of [...curated, ...seed]) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    combined.push(item);
  }

  const topicMatched = combined.filter((q) =>
    topicsMatch(effectiveSubject, q.topicLabel, topicLabel, q.question)
  );
  const rest = combined.filter(
    (q) => !topicsMatch(effectiveSubject, q.topicLabel, topicLabel, q.question)
  );
  const selected = [...topicMatched, ...rest].slice(0, targetCount);

  return {
    directoryId: `sabi-coach-dir-${effectiveSubject.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    subjectCanonical: effectiveSubject,
    subjectLabel: shortLabel,
    topicLabel,
    targetCount,
    questions: selected,
  };
}

/**
 * Phase 12: Builds the proactive SABI AI Automated Daily Coach briefing message grounded in
 * the learner's real performance, failures/mistakes, daily activity, and days to official JAMB.
 */
export function buildAutomatedCoachBriefingMessage(
  telemetry: LearnerCoachTelemetry,
  language: AssistantLanguage = 'english',
  dayNumber = 1
): {
  text: string;
  subject: string;
  topic: string;
  preparedDirectory: AssistantPreparedPracticeDirectory;
} {
  const isPidgin = language === 'pidgin';
  const preparedDirectory = buildAutomatedCoachPreparedDirectory(
    telemetry.prioritySubjectCanonical,
    telemetry.priorityTopicLabel,
    15
  );

  const activityLine = telemetry.practicedToday
    ? `${telemetry.dailyStudyMinutes}m active today · ${telemetry.streakDays}-day streak (${telemetry.dailyXpDone}/${telemetry.dailyXpTarget} XP)`
    : `Not practiced yet today · ${telemetry.streakDays}-day streak (${telemetry.dailyXpDone}/${telemetry.dailyXpTarget} XP)`;

  const failureStatusLine =
    telemetry.activeMistakesCount > 0
      ? `${telemetry.activeMistakesCount} unrecovered mistake${
          telemetry.activeMistakesCount === 1 ? '' : 's'
        } in Mistakes Vault (Top fix: **${telemetry.prioritySubjectLabel} — ${telemetry.priorityTopicLabel}**)`
      : telemetry.topFailureTopics.length > 0
      ? `Weak topic focus: **${telemetry.prioritySubjectLabel} — ${telemetry.priorityTopicLabel}** (${telemetry.priorityReason})`
      : `All recent mistakes cleared · Advancing to **${telemetry.prioritySubjectLabel} — ${telemetry.priorityTopicLabel}**`;

  const subjectRows = telemetry.subjectSnapshots.map((s) => {
    const accStr =
      s.accuracyPercent !== null && s.attempts > 0
        ? `${s.accuracyPercent}% (${s.correct}/${s.attempts})`
        : 'Needs baseline drill';
    const focusNote =
      s.weakTopics.length > 0
        ? `Fix: ${s.weakTopics[0]}`
        : s.attempts > 0
        ? 'On track'
        : 'Take 15Q starter';
    return `| **${s.displayLabel}** | ${accStr} | ${focusNote} |`;
  });

  const text = isPidgin
    ? [
        `### SABI AI Daily Coach · Day ${dayNumber} Check-In (${telemetry.daysToJamb} Days to JAMB)`,
        `How far **${telemetry.firstName}**! I don check your performance, your recent mistakes, your daily activity, and the **${telemetry.daysToJamb} days** wey remain before official JAMB UTME (**${telemetry.officialJambDateIso}**). No need to confuse — I don arrange your exact study plan and Smart Practice questions for today below.`,
        '',
        `> **Measure Point:** You are in the **${telemetry.examUrgencyLabel}** with **${telemetry.daysToJamb} days** to JAMB. Your #1 priority today na **${telemetry.prioritySubjectLabel} (${telemetry.priorityTopicLabel})** so we lock those marks fast.`,
        '',
        '| Coach Metric | Your Live Status | Today Action |',
        '| :--- | :--- | :--- |',
        `| **JAMB Countdown** | **${telemetry.daysToJamb} days left** (${telemetry.officialJambDateIso}) | ${telemetry.examUrgencyLabel} |`,
        `| **Overall Performance** | **${telemetry.overallAccuracyPercent}% accuracy** (${telemetry.totalQuestionsSolved} solved · ${telemetry.graduatedTopicsCount}/${telemetry.totalSyllabusTopicsCount} topics mastered) | Target 75%+ to graduate topic |`,
        `| **Mistakes & Failures** | ${failureStatusLine} | Fix top missed concept first |`,
        `| **Daily Activity** | ${activityLine} | Complete 15Q Smart Practice drill |`,
        '',
        '### Your 4-Subject Mastery Snapshot',
        '| Subject | Verified Accuracy | Priority Focus |',
        '| :--- | :--- | :--- |',
        ...subjectRows,
        '',
        `### Today's Guided Fix: ${telemetry.prioritySubjectLabel} — ${telemetry.priorityTopicLabel}`,
        `1. **Step 1 — Test Question 1 Below or Open the 15Q Smart Practice Directory:** I don prepare **${preparedDirectory.questions.length} verified questions** on **${telemetry.priorityTopicLabel}** right inside this card.`,
        `2. **Step 2 — Ask Me Anything You Confuse About:** Reply to this chat if any formula, passage, or past question confuse you — I go break am down step by step with diagrams, tables, and KaTeX.`,
      ].join('\n')
    : [
        `### SABI AI Daily Coach · Day ${dayNumber} Check-In (${telemetry.daysToJamb} Days to JAMB)`,
        `Welcome back, **${telemetry.firstName}**! I have analyzed your real performance, recent mistakes, daily study activity, and the **${telemetry.daysToJamb} days** remaining until the official JAMB UTME window (**${telemetry.officialJambDateIso}**). Whenever you feel unsure where to start, I have prepared your step-by-step focus and a ready-to-play Smart Practice deck below.`,
        '',
        `> **Measure Point:** You are in the **${telemetry.examUrgencyLabel}** with **${telemetry.daysToJamb} days** to JAMB. Today's highest-impact fix is **${telemetry.prioritySubjectLabel} — ${telemetry.priorityTopicLabel}** (${telemetry.priorityReason}).`,
        '',
        '| Coach Metric | Your Live Status | Today’s Target |',
        '| :--- | :--- | :--- |',
        `| **Official JAMB Countdown** | **${telemetry.daysToJamb} days left** (${telemetry.officialJambDateIso}) | ${telemetry.examUrgencyLabel} |`,
        `| **Overall Performance** | **${telemetry.overallAccuracyPercent}% accuracy** (${telemetry.totalQuestionsSolved} solved · ${telemetry.graduatedTopicsCount}/${telemetry.totalSyllabusTopicsCount} topics mastered) | Reach 75%+ accuracy to graduate topic |`,
        `| **Mistakes & Weak Areas** | ${failureStatusLine} | Clear unrecovered mistakes first |`,
        `| **Daily Activity & Streak** | ${activityLine} | Complete today's 15Q Smart Practice |`,
        '',
        '### Your 4-Subject Mastery Snapshot',
        '| Subject | Verified Accuracy | Priority Focus |',
        '| :--- | :--- | :--- |',
        ...subjectRows,
        '',
        `### Today's Guided Fix: ${telemetry.prioritySubjectLabel} — ${telemetry.priorityTopicLabel}`,
        `1. **Step 1 — Practice Your Prepared Deck Below:** I have set up a **${preparedDirectory.questions.length}-question Smart Practice Directory** on **${telemetry.priorityTopicLabel}** right below. Try Question 1 here or tap **Open Smart Practice Directory**.`,
        `2. **Step 2 — Reply With Any Confusion:** Tell me what concept or question is troubling you today, and I will walk you through the exact JAMB rules, diagrams, formulas, and shortcuts before our next daily check-in.`,
      ].join('\n');

  return {
    text,
    subject: telemetry.prioritySubjectCanonical,
    topic: telemetry.priorityTopicLabel,
    preparedDirectory,
  };
}

/**
 * Loads all multi-session SABI Assistant chats, with the Automated Daily Coach chat pinned first,
 * followed by user-saved/bookmarked chats, then most-recent chats.
 * Automatically migrates any legacy single-thread history into Session 1.
 */
export function loadAssistantSessions(): AssistantChatSession[] {
  try {
    const raw = readScopedItem(SESSIONS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const mapped = parsed
          .filter(
            (s): s is AssistantChatSession =>
              Boolean(s) && typeof s.id === 'string' && typeof s.title === 'string'
          )
          .map((s) => ({
            ...s,
            isAutomatedCoach: Boolean(
              s.isAutomatedCoach || s.id === AUTOMATED_COACH_SESSION_ID
            ),
            isSaved: Boolean(
              s.isSaved || s.isAutomatedCoach || s.id === AUTOMATED_COACH_SESSION_ID
            ),
            subject: typeof s.subject === 'string' && s.subject ? s.subject : 'All Subjects',
            messages: sanitizeMessages(s.messages),
            createdAt: typeof s.createdAt === 'string' ? s.createdAt : new Date().toISOString(),
            updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : new Date().toISOString(),
          }));
        return sortAssistantSessions(mapped).slice(0, MAX_STORED_ASSISTANT_SESSIONS);
      }
    }

    // One-time migration from legacy v1 flat chat array
    const legacyRaw = readScopedItem(LEGACY_MESSAGES_KEY);
    if (legacyRaw) {
      const legacyMsgs = sanitizeMessages(JSON.parse(legacyRaw));
      if (legacyMsgs.length > 0) {
        const firstUser = legacyMsgs.find((m) => m.role === 'user');
        const migrated: AssistantChatSession = {
          id: `chat-${Date.now()}`,
          title: deriveChatTitleFromPrompt(firstUser?.text || 'Previous SABI Chat'),
          subject: firstUser?.subject || 'All Subjects',
          topic: firstUser?.topic,
          createdAt: legacyMsgs[0].createdAt || new Date().toISOString(),
          updatedAt: legacyMsgs[legacyMsgs.length - 1].createdAt || new Date().toISOString(),
          messages: legacyMsgs,
        };
        writeSessions([migrated]);
        setActiveAssistantSessionId(migrated.id);
        return [migrated];
      }
    }
    return [];
  } catch {
    return [];
  }
}

export function getActiveAssistantSessionId(): string | null {
  return readScopedItem(ACTIVE_SESSION_KEY);
}

export function setActiveAssistantSessionId(sessionId: string): void {
  writeScopedItem(ACTIVE_SESSION_KEY, sessionId);
}

/**
 * Phase 12: Toggles the saved/bookmarked status of any chat thread so users can save
 * important chats, start new ones, and return to any saved chat with full AI continuity.
 */
export function toggleSaveAssistantSession(sessionId: string): AssistantChatSession[] {
  const sessions = loadAssistantSessions();
  let nextSavedFlag: boolean | null = null;
  const next = sessions.map((s) => {
    if (s.id !== sessionId) return s;
    if (s.isAutomatedCoach || s.id === AUTOMATED_COACH_SESSION_ID) {
      nextSavedFlag = true;
      return { ...s, isSaved: true };
    }
    nextSavedFlag = !s.isSaved;
    return {
      ...s,
      isSaved: nextSavedFlag,
    };
  });
  const saved = writeSessions(next);
  const updatedTarget = saved.find((s) => s.id === sessionId);
  if (updatedTarget && nextSavedFlag !== null) {
    patchAssistantSessionOnServer(sessionId, {
      isSaved: nextSavedFlag,
      title: updatedTarget.title,
      subject: updatedTarget.subject,
    });
  }
  return saved;
}

/**
 * Phase 12: Ensures the dedicated top/current Automated SABI AI Daily Coach session exists
 * and manages its day-over-day check-in lifecycle:
 * - Never spawns duplicate coach chats when `+ New Chat` is clicked.
 * - Seeds Day 1's proactive briefing immediately so SABI AI initiates the conversation.
 * - On subsequent days (`todayIso !== lastCoachBriefingDate`):
 *   - If the student replied to the previous check-in (`awaitingUserReply === false`),
 *     appends the new day's proactive coach check-in (`coachDayIndex + 1`).
 *   - If the student has NOT yet replied (`awaitingUserReply === true`), waits for the
 *     student's response and refreshes the latest unread briefing message in place with
 *     today's updated countdown and telemetry instead of spamming unread messages.
 */
export function ensureAutomatedDailyCoachSession(options?: {
  language?: AssistantLanguage;
  forceRefreshToday?: boolean;
  nowDate?: Date;
}): {
  sessions: AssistantChatSession[];
  coachSession: AssistantChatSession;
  wasUpdated: boolean;
} {
  const nowDate = options?.nowDate || new Date();
  const nowIso = nowDate.toISOString();
  const language = options?.language || loadAssistantSettings().language;
  const telemetry = buildLearnerCoachTelemetry(nowDate);
  const todayIso = telemetry.todayIso;

  const existingSessions = loadAssistantSessions();
  const existingCoach = existingSessions.find(
    (s) => s.id === AUTOMATED_COACH_SESSION_ID || s.isAutomatedCoach
  );

  if (!existingCoach || existingCoach.messages.length === 0) {
    const briefing = buildAutomatedCoachBriefingMessage(telemetry, language, 1);
    const coachMsg: AssistantChatMessage = {
      id: `coach-briefing-${todayIso}-1`,
      role: 'assistant',
      text: briefing.text,
      subject: briefing.subject,
      topic: briefing.topic,
      createdAt: nowIso,
      creditSource: 'free_open_ai',
      preparedDirectory: briefing.preparedDirectory,
      isAutomatedCoachBriefing: true,
      coachBriefingDate: todayIso,
    };
    const coachSession: AssistantChatSession = {
      id: AUTOMATED_COACH_SESSION_ID,
      title: AUTOMATED_COACH_SESSION_TITLE,
      subject: briefing.subject,
      topic: briefing.topic,
      createdAt: existingCoach?.createdAt || nowIso,
      updatedAt: nowIso,
      messages: [coachMsg],
      topicMemory: `Day 1 Coach Check-In (${todayIso}): ${telemetry.daysToJamb} days to JAMB, ${telemetry.overallAccuracyPercent}% accuracy, ${telemetry.activeMistakesCount} active mistakes. Priority: ${briefing.subject} (${briefing.topic}).`,
      isAutomatedCoach: true,
      isSaved: true,
      lastCoachBriefingDate: todayIso,
      awaitingUserReply: true,
      coachDayIndex: 1,
    };
    const others = existingSessions.filter(
      (s) => s.id !== AUTOMATED_COACH_SESSION_ID && !s.isAutomatedCoach
    );
    const saved = writeSessions([coachSession, ...others]);
    return {
      sessions: saved,
      coachSession: saved.find((s) => s.id === AUTOMATED_COACH_SESSION_ID) || coachSession,
      wasUpdated: true,
    };
  }

  const lastMessage = existingCoach.messages[existingCoach.messages.length - 1];
  const userHasRepliedSinceBriefing =
    existingCoach.awaitingUserReply === false ||
    lastMessage?.role === 'user' ||
    !lastMessage?.isAutomatedCoachBriefing;
  const isNewDay = existingCoach.lastCoachBriefingDate !== todayIso;

  // Case A: New calendar day AND user already replied to the previous daily check-in -> post next day's check-in!
  if ((isNewDay && userHasRepliedSinceBriefing) || options?.forceRefreshToday) {
    const nextDayIndex = isNewDay
      ? (existingCoach.coachDayIndex || 1) + 1
      : existingCoach.coachDayIndex || 1;
    const briefing = buildAutomatedCoachBriefingMessage(telemetry, language, nextDayIndex);
    const newCoachMsg: AssistantChatMessage = {
      id: `coach-briefing-${todayIso}-${nextDayIndex}-${Date.now().toString(36).slice(-4)}`,
      role: 'assistant',
      text: briefing.text,
      subject: briefing.subject,
      topic: briefing.topic,
      createdAt: nowIso,
      creditSource: 'free_open_ai',
      preparedDirectory: briefing.preparedDirectory,
      isAutomatedCoachBriefing: true,
      coachBriefingDate: todayIso,
    };

    // If forceRefreshToday was requested while the last message was already today's unread briefing, replace it cleanly
    const shouldReplaceLastBriefing =
      !userHasRepliedSinceBriefing && Boolean(lastMessage?.isAutomatedCoachBriefing);
    const nextMessages = shouldReplaceLastBriefing
      ? [...existingCoach.messages.slice(0, -1), newCoachMsg]
      : [...existingCoach.messages, newCoachMsg].slice(-MAX_STORED_ASSISTANT_MESSAGES);

    const updatedCoach: AssistantChatSession = {
      ...existingCoach,
      id: AUTOMATED_COACH_SESSION_ID,
      title: AUTOMATED_COACH_SESSION_TITLE,
      subject: briefing.subject,
      topic: briefing.topic,
      updatedAt: nowIso,
      messages: nextMessages,
      topicMemory: `Day ${nextDayIndex} Coach Check-In (${todayIso}): ${telemetry.daysToJamb} days to JAMB, ${telemetry.overallAccuracyPercent}% accuracy, ${telemetry.activeMistakesCount} active mistakes. Priority: ${briefing.subject} (${briefing.topic}).`,
      isAutomatedCoach: true,
      isSaved: true,
      lastCoachBriefingDate: todayIso,
      awaitingUserReply: true,
      coachDayIndex: nextDayIndex,
    };

    const others = existingSessions.filter(
      (s) => s.id !== AUTOMATED_COACH_SESSION_ID && !s.isAutomatedCoach
    );
    const saved = writeSessions([updatedCoach, ...others]);
    return {
      sessions: saved,
      coachSession: saved.find((s) => s.id === AUTOMATED_COACH_SESSION_ID) || updatedCoach,
      wasUpdated: true,
    };
  }

  // Case B: New day arrived, or stats changed while awaiting user's first reply -> refresh the waiting briefing in place without duplicating messages
  if (!userHasRepliedSinceBriefing && lastMessage?.isAutomatedCoachBriefing) {
    const currentDayIndex = existingCoach.coachDayIndex || 1;
    const briefing = buildAutomatedCoachBriefingMessage(telemetry, language, currentDayIndex);
    if (
      lastMessage.text !== briefing.text ||
      existingCoach.lastCoachBriefingDate !== todayIso
    ) {
      const refreshedMsg: AssistantChatMessage = {
        ...lastMessage,
        text: briefing.text,
        subject: briefing.subject,
        topic: briefing.topic,
        preparedDirectory: briefing.preparedDirectory,
        isAutomatedCoachBriefing: true,
        coachBriefingDate: todayIso,
      };
      const updatedCoach: AssistantChatSession = {
        ...existingCoach,
        id: AUTOMATED_COACH_SESSION_ID,
        title: AUTOMATED_COACH_SESSION_TITLE,
        subject: briefing.subject,
        topic: briefing.topic,
        messages: [...existingCoach.messages.slice(0, -1), refreshedMsg],
        lastCoachBriefingDate: todayIso,
        awaitingUserReply: true,
        isAutomatedCoach: true,
        isSaved: true,
      };
      const others = existingSessions.filter(
        (s) => s.id !== AUTOMATED_COACH_SESSION_ID && !s.isAutomatedCoach
      );
      const saved = writeSessions([updatedCoach, ...others]);
      return {
        sessions: saved,
        coachSession: saved.find((s) => s.id === AUTOMATED_COACH_SESSION_ID) || updatedCoach,
        wasUpdated: true,
      };
    }
  }

  return {
    sessions: existingSessions,
    coachSession: existingCoach,
    wasUpdated: false,
  };
}

export function createAssistantSession(options?: {
  subject?: string;
  topic?: string;
  title?: string;
  isSaved?: boolean;
}): AssistantChatSession {
  const now = new Date().toISOString();
  const subject = options?.subject?.trim() || 'All Subjects';
  const topic = options?.topic?.trim() || undefined;
  const session: AssistantChatSession = {
    id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title:
      options?.title?.trim() ||
      (topic ? `${topic} (${subject})` : subject !== 'All Subjects' ? `${subject} Chat` : 'New SABI Chat'),
    subject,
    topic,
    createdAt: now,
    updatedAt: now,
    messages: [],
    isSaved: Boolean(options?.isSaved),
  };

  const existing = loadAssistantSessions();
  writeSessions([session, ...existing]);
  setActiveAssistantSessionId(session.id);
  syncAssistantSessionToServer(session);
  return session;
}

export function formatAttachedQuestionCopyText(handoff: AssistantAttachedQuestion): string {
  const verdict = handoff.selectedOption
    ? handoff.selectedOption === handoff.correctOption
      ? `My choice: Option ${handoff.selectedOption} (Correct)`
      : `My choice: Option ${handoff.selectedOption} (Verified answer: Option ${handoff.correctOption})`
    : `Skipped (Verified answer: Option ${handoff.correctOption})`;

  return [
    `Shared JAMB Question (${handoff.subject}${handoff.topic ? ` · ${handoff.topic}` : ''}):`,
    ...(handoff.section ? [`Context/Passage: ${handoff.section}`] : []),
    handoff.question,
    `A) ${handoff.options.A}`,
    `B) ${handoff.options.B}`,
    `C) ${handoff.options.C}`,
    `D) ${handoff.options.D}`,
    verdict,
  ].join('\n');
}

/**
 * Phase C: Automatically starts a fresh SABI AI chat session when a user shares a question
 * from Smart Practice, Custom Practice, CBT Review, Solutions, or Mistakes Vault,
 * persisting a complete copy of the question + options A–D right inside the thread so the AI
 * and student always retain full context.
 */
export function createQuestionHandoffSession(handoff: AssistantAttachedQuestion): {
  sessions: AssistantChatSession[];
  session: AssistantChatSession;
} {
  const now = new Date().toISOString();
  const shortSubj = getShortSubjectLabel(handoff.subject);
  const title = deriveChatTitleFromPrompt(`${shortSubj}: ${handoff.question}`, `${shortSubj} Question`);
  const copyMsg: AssistantChatMessage = {
    id: `handoff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    role: 'user',
    text: formatAttachedQuestionCopyText(handoff),
    subject: handoff.subject,
    topic: handoff.topic || undefined,
    createdAt: now,
    attachedQuestion: handoff,
  };

  const session: AssistantChatSession = {
    id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    subject: handoff.subject || 'All Subjects',
    topic: handoff.topic || undefined,
    createdAt: now,
    updatedAt: now,
    messages: [copyMsg],
    isSaved: false,
  };

  const existing = loadAssistantSessions();
  const saved = writeSessions([session, ...existing]);
  setActiveAssistantSessionId(session.id);
  const storedSession = saved.find((s) => s.id === session.id) || session;
  syncAssistantSessionToServer(storedSession);
  return {
    sessions: saved,
    session: storedSession,
  };
}

export function ensureActiveAssistantSession(options?: {
  subject?: string;
  topic?: string;
  includeAutomatedCoach?: boolean;
}): { sessions: AssistantChatSession[]; activeSession: AssistantChatSession } {
  const activeId = getActiveAssistantSessionId();
  const shouldSeedCoach = options?.includeAutomatedCoach !== false;
  const { sessions, coachSession } = shouldSeedCoach
    ? ensureAutomatedDailyCoachSession()
    : { sessions: loadAssistantSessions(), coachSession: undefined };
  const existing =
    (activeId ? sessions.find((s) => s.id === activeId) : undefined) ||
    coachSession ||
    sessions[0];

  if (existing) {
    setActiveAssistantSessionId(existing.id);
    return { sessions, activeSession: existing };
  }

  const created = createAssistantSession(options);
  return { sessions: loadAssistantSessions(), activeSession: created };
}

export function appendMessageToSession(
  sessionId: string,
  message: AssistantChatMessage,
  topicMemoryUpdate?: string
): AssistantChatSession[] {
  const sessions = loadAssistantSessions();
  const idx = sessions.findIndex((s) => s.id === sessionId);
  const now = message.createdAt || new Date().toISOString();

  if (idx === -1) {
    const isCoach = sessionId === AUTOMATED_COACH_SESSION_ID;
    const fresh: AssistantChatSession = {
      id: sessionId,
      title: isCoach
        ? AUTOMATED_COACH_SESSION_TITLE
        : message.role === 'user'
        ? deriveChatTitleFromPrompt(message.text)
        : 'SABI Study Chat',
      subject: message.subject || 'All Subjects',
      topic: message.topic,
      createdAt: now,
      updatedAt: now,
      messages: [message],
      topicMemory: topicMemoryUpdate?.trim() || undefined,
      isAutomatedCoach: isCoach,
      isSaved: isCoach,
      awaitingUserReply: isCoach ? message.role !== 'user' : undefined,
    };
    const savedFresh = writeSessions([fresh, ...sessions]);
    syncAssistantSessionToServer(fresh);
    return savedFresh;
  }

  const target = sessions[idx];
  const isCoach = Boolean(target.isAutomatedCoach || target.id === AUTOMATED_COACH_SESSION_ID);
  const isFirstUserMessage =
    !isCoach && message.role === 'user' && !target.messages.some((m) => m.role === 'user');
  const nextTitle = isCoach
    ? AUTOMATED_COACH_SESSION_TITLE
    : isFirstUserMessage
    ? deriveChatTitleFromPrompt(message.text, target.title)
    : target.title;

  const nextAwaitingUserReply = isCoach
    ? message.isAutomatedCoachBriefing
      ? true
      : false
    : target.awaitingUserReply;

  const updated: AssistantChatSession = {
    ...target,
    title: nextTitle,
    subject: message.subject || target.subject,
    topic: message.topic ?? target.topic,
    updatedAt: now,
    messages: [...target.messages, message].slice(-MAX_STORED_ASSISTANT_MESSAGES),
    topicMemory: topicMemoryUpdate?.trim() || target.topicMemory,
    awaitingUserReply: nextAwaitingUserReply,
  };

  const others = sessions.filter((s) => s.id !== sessionId);
  const savedUpdated = writeSessions([updated, ...others]);
  syncAssistantSessionToServer(updated);
  return savedUpdated;
}

export function updateAssistantSessionContext(
  sessionId: string,
  updates: { subject?: string; topic?: string }
): AssistantChatSession[] {
  const sessions = loadAssistantSessions();
  const next = sessions.map((s) =>
    s.id === sessionId
      ? {
          ...s,
          subject: updates.subject !== undefined ? updates.subject : s.subject,
          topic: updates.topic !== undefined ? updates.topic || undefined : s.topic,
        }
      : s
  );
  const saved = writeSessions(next);
  patchAssistantSessionOnServer(sessionId, {
    ...(updates.subject !== undefined ? { subject: updates.subject } : {}),
    ...(updates.topic !== undefined ? { topic: updates.topic || null } : {}),
  });
  return saved;
}

export function clearAssistantSessionMessages(sessionId: string): AssistantChatSession[] {
  if (sessionId === AUTOMATED_COACH_SESSION_ID) {
    const others = loadAssistantSessions().filter(
      (s) => s.id !== AUTOMATED_COACH_SESSION_ID && !s.isAutomatedCoach
    );
    writeSessions(others);
    const refreshed = ensureAutomatedDailyCoachSession({ forceRefreshToday: true });
    syncAssistantSessionToServer(refreshed.coachSession);
    return refreshed.sessions;
  }
  const sessions = loadAssistantSessions();
  let clearedSession: AssistantChatSession | null = null;
  const next = sessions.map((s) => {
    if (s.id !== sessionId) return s;
    clearedSession = {
      ...s,
      title: s.subject !== 'All Subjects' ? `${s.subject} Chat` : 'New SABI Chat',
      messages: [],
      topicMemory: undefined,
      updatedAt: new Date().toISOString(),
    };
    return clearedSession;
  });
  const saved = writeSessions(next);
  if (clearedSession) {
    patchAssistantSessionOnServer(sessionId, {
      title: (clearedSession as AssistantChatSession).title,
      messages: [],
      topicMemory: null,
      updatedAt: (clearedSession as AssistantChatSession).updatedAt,
    });
  }
  return saved;
}

export function deleteAssistantSession(sessionId: string): AssistantChatSession[] {
  if (sessionId === AUTOMATED_COACH_SESSION_ID) {
    return clearAssistantSessionMessages(AUTOMATED_COACH_SESSION_ID);
  }
  const remaining = loadAssistantSessions().filter((s) => s.id !== sessionId);
  const saved = writeSessions(remaining);
  if (getActiveAssistantSessionId() === sessionId) {
    if (saved[0]) {
      setActiveAssistantSessionId(saved[0].id);
    } else if (typeof window !== 'undefined') {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
    }
  }
  deleteAssistantSessionOnServer(sessionId);
  return saved;
}

/**
 * Bulk deletes multiple selected assistant chat sessions (never deleting the pinned
 * Automated Daily Coach session) and keeps the active session pointer valid.
 */
export function deleteAssistantSessions(sessionIds: string[]): AssistantChatSession[] {
  const idSet = new Set(
    sessionIds.filter((id) => typeof id === 'string' && id !== AUTOMATED_COACH_SESSION_ID)
  );
  if (idSet.size === 0) return loadAssistantSessions();

  const remaining = loadAssistantSessions().filter(
    (s) => s.isAutomatedCoach || s.id === AUTOMATED_COACH_SESSION_ID || !idSet.has(s.id)
  );
  const saved = writeSessions(remaining);
  const activeId = getActiveAssistantSessionId();
  if (!activeId || idSet.has(activeId) || !saved.some((s) => s.id === activeId)) {
    if (saved[0]) {
      setActiveAssistantSessionId(saved[0].id);
    } else if (typeof window !== 'undefined') {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
    }
  }
  bulkDeleteAssistantSessionsOnServer(Array.from(idSet));
  return saved;
}

export function searchAssistantSessions(
  sessions: AssistantChatSession[],
  query: string
): AssistantChatSession[] {
  const q = query.trim().toLowerCase();
  if (!q) return sessions;
  return sessions.filter(
    (s) =>
      s.title.toLowerCase().includes(q) ||
      s.subject.toLowerCase().includes(q) ||
      (s.topic && s.topic.toLowerCase().includes(q)) ||
      (q === 'saved' && Boolean(s.isSaved)) ||
      (q === 'coach' && Boolean(s.isAutomatedCoach)) ||
      s.messages.some((m) => m.text.toLowerCase().includes(q))
  );
}

// --- Settings Store ---
function normalizePreferredProvider(raw: unknown): AssistantPreferredProvider {
  if (
    raw === 'gemini' ||
    raw === 'deepseek' ||
    raw === 'openai' ||
    raw === 'anthropic' ||
    raw === 'auto'
  ) {
    return raw;
  }
  return 'auto';
}

export function loadAssistantSettings(): AssistantSettings {
  try {
    const raw = readScopedItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AssistantSettings>;
      const preferredProvider = normalizePreferredProvider(parsed.preferredProvider);
      const preferredModel =
        preferredProvider !== 'auto' &&
        typeof parsed.preferredModel === 'string' &&
        parsed.preferredModel.trim()
          ? parsed.preferredModel.trim()
          : undefined;
      return {
        language: parsed.language === 'pidgin' ? 'pidgin' : 'english',
        explanationDepth: parsed.explanationDepth === 'short' ? 'short' : 'detailed',
        defaultSubject:
          typeof parsed.defaultSubject === 'string' && parsed.defaultSubject.trim()
            ? parsed.defaultSubject
            : 'All Subjects',
        preferredProvider,
        ...(preferredModel ? { preferredModel } : {}),
      };
    }
    const onboarding = readOnboardingPostureFromStorage();
    const legacyLang = readScopedItem(LANGUAGE_STORAGE_KEY);
    const derivedLang: AssistantLanguage =
      legacyLang === 'pidgin' || onboarding?.languagePreference === 'pidgin'
        ? 'pidgin'
        : 'english';
    const derivedDepth: AssistantExplanationDepth = /brief|straight|short/i.test(
      onboarding?.explanationPreference || ''
    )
      ? 'short'
      : 'detailed';
    return {
      ...DEFAULT_SETTINGS,
      language: derivedLang,
      explanationDepth: derivedDepth,
      preferredProvider: 'auto',
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveAssistantSettings(partial: Partial<AssistantSettings>): AssistantSettings {
  const current = loadAssistantSettings();
  const nextProvider =
    partial.preferredProvider !== undefined
      ? normalizePreferredProvider(partial.preferredProvider)
      : current.preferredProvider || 'auto';
  const nextModelRaw =
    nextProvider === 'auto'
      ? undefined
      : partial.preferredModel !== undefined
      ? partial.preferredModel
      : current.preferredModel;
  const nextModel =
    typeof nextModelRaw === 'string' && nextModelRaw.trim() ? nextModelRaw.trim() : undefined;

  const next: AssistantSettings = {
    language: partial.language ?? current.language,
    explanationDepth: partial.explanationDepth ?? current.explanationDepth,
    defaultSubject: partial.defaultSubject ?? current.defaultSubject,
    preferredProvider: nextProvider,
    ...(nextModel ? { preferredModel: nextModel } : {}),
  };
  if (typeof window !== 'undefined') {
    writeScopedItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    writeScopedItem(LANGUAGE_STORAGE_KEY, next.language);
    scheduleStudyVaultCloudSync({ assistantSettings: next });
  }
  return next;
}

// --- Backwards-compatible single-thread wrappers ---
export function loadAssistantMessages(): AssistantChatMessage[] {
  const { activeSession } = ensureActiveAssistantSession({ includeAutomatedCoach: false });
  return activeSession.messages;
}

export function saveAssistantMessages(messages: AssistantChatMessage[]): AssistantChatMessage[] {
  const { activeSession, sessions } = ensureActiveAssistantSession({
    includeAutomatedCoach: false,
  });
  const trimmed = sanitizeMessages(messages);
  const next = sessions.map((s) =>
    s.id === activeSession.id
      ? { ...s, messages: trimmed, updatedAt: new Date().toISOString() }
      : s
  );
  writeSessions(next);
  return trimmed;
}

export function appendAssistantMessage(message: AssistantChatMessage): AssistantChatMessage[] {
  const { activeSession } = ensureActiveAssistantSession({
    subject: message.subject,
    topic: message.topic,
    includeAutomatedCoach: false,
  });
  const updated = appendMessageToSession(activeSession.id, message);
  return updated.find((s) => s.id === activeSession.id)?.messages || [];
}

export function clearAssistantConversation(): void {
  const activeId = getActiveAssistantSessionId();
  if (activeId) {
    clearAssistantSessionMessages(activeId);
  }
  removeScopedItem(LEGACY_MESSAGES_KEY);
}

export function loadAssistantLanguage(): AssistantLanguage {
  return loadAssistantSettings().language;
}

export function saveAssistantLanguage(language: AssistantLanguage): void {
  saveAssistantSettings({ language });
}

export function loadTopicMemory(scopeKey: string): string {
  try {
    const raw = readScopedItem(MEMORY_STORAGE_KEY);
    if (!raw) return '';
    const map = JSON.parse(raw) as Record<string, string>;
    return typeof map[scopeKey] === 'string' ? map[scopeKey] : '';
  } catch {
    return '';
  }
}

export function saveTopicMemory(scopeKey: string, summary: string): void {
  if (!summary.trim()) return;
  try {
    const raw = readScopedItem(MEMORY_STORAGE_KEY);
    const map: Record<string, string> = raw ? JSON.parse(raw) : {};
    map[scopeKey] = summary.trim().slice(0, 1500);
    writeScopedItem(MEMORY_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function getAssistantCreditState(options?: {
  enforceCreditGate?: boolean;
}): AssistantCreditState {
  const economy = getEconomySnapshot();
  const enforceCreditGate = options?.enforceCreditGate ?? !SABI_FREE_OPEN_AI_MODE;
  const hasDiamondBalance = economy.aiCreditsAvailable >= AI_CREDIT_COST_PER_REPLY;
  return {
    totalCredits: economy.aiCreditsAvailable,
    subscriptionDiamonds: economy.subscriptionDiamonds,
    assistanceDiamonds: economy.assistanceDiamonds,
    costPerReply: enforceCreditGate ? AI_CREDIT_COST_PER_REPLY : 0,
    hasEnoughCredits: enforceCreditGate ? hasDiamondBalance : true,
    freeOpenAiMode: !enforceCreditGate,
    xpPerAssistanceDiamond: economy.xpPerAssistanceDiamond,
    xpTowardNextDiamond: economy.xpTowardNextDiamond,
    xpNeededForNextDiamond: economy.xpNeededForNextDiamond,
    dailyAssistanceDiamondsEarned: economy.dailyAssistanceDiamondsEarned,
    dailyAssistanceDiamondCap: economy.dailyAssistanceDiamondCap,
    subscriptionPlan: economy.subscriptionPlan,
  };
}

export function shouldChargeAssistantCreditForResponse(result: {
  ok: boolean;
  data?: {
    reply?: unknown;
    isFallback?: unknown;
    provider?: unknown;
    model?: unknown;
  } | null;
}): boolean {
  if (!result.ok || !result.data) return false;
  if (typeof result.data.reply !== 'string' || !result.data.reply.trim()) return false;
  if (result.data.isFallback === true) return false;
  if (result.data.provider === 'fallback') return false;
  if (result.data.model === 'sabi-syllabus-tutor-v1') return false;
  return true;
}

/**
 * Deducts 1 AI Credit (1 Diamond) after a successful SABI Assistant reply when diamonds are available.
 * Always spends limited Assistance Diamonds before paid Subscription Diamonds.
 * When SABI_FREE_OPEN_AI_MODE is enabled and the user has 0 diamonds, returns ok: true with
 * source: 'free_open_ai' so no user is blocked from using SABI AI.
 */
export function consumeAssistantCredit(options?: {
  enforceCreditGate?: boolean;
}): {
  ok: boolean;
  source: 'assistance' | 'subscription' | 'free_open_ai' | null;
  remainingCredits: number;
} {
  const enforceCreditGate = options?.enforceCreditGate ?? !SABI_FREE_OPEN_AI_MODE;
  const result = spendUserDiamonds(AI_CREDIT_COST_PER_REPLY);
  if (!result.success) {
    if (!enforceCreditGate) {
      return {
        ok: true,
        source: 'free_open_ai',
        remainingCredits: result.progress.diamonds,
      };
    }
    return {
      ok: false,
      source: null,
      remainingCredits: result.progress.diamonds,
    };
  }
  return {
    ok: true,
    source: result.usedStreakBonus > 0 ? 'assistance' : 'subscription',
    remainingCredits: result.progress.diamonds,
  };
}

/**
 * Generates contextual starter prompts for SABI Assistant, prioritizing real weak topics
 * tracked by SABI's mastery engine for the selected subject (or all 4 subjects).
 */
export function buildAssistantStarterPrompts(
  selectedSubject: string,
  activeTopic?: string
): AssistantStarterPrompt[] {
  const prompts: AssistantStarterPrompt[] = [];
  const seenPrompts = new Set<string>();

  const pushPrompt = (item: AssistantStarterPrompt) => {
    const key = item.prompt.toLowerCase();
    if (seenPrompts.has(key) || prompts.length >= 4) return;
    seenPrompts.add(key);
    prompts.push(item);
  };

  if (activeTopic && selectedSubject !== 'All Subjects') {
    pushPrompt({
      id: `focused-topic-${activeTopic}`,
      label: `Fix ${activeTopic}`,
      subject: selectedSubject,
      topic: activeTopic,
      isWeakTopic: true,
      prompt: `Break down "${activeTopic}" in ${selectedSubject} step by step, show the common JAMB exam traps, and give me 1 quick practice check.`,
    });
  }

  const ratings = getSubjectRatingsSnapshot();
  const matchingSubjects =
    selectedSubject === 'All Subjects'
      ? ratings.subjects
      : ratings.subjects.filter(
          (entry) => entry.subject.canonicalName.toLowerCase() === selectedSubject.toLowerCase()
        );

  for (const entry of matchingSubjects) {
    for (const weak of entry.weakTopics.slice(0, 2)) {
      pushPrompt({
        id: `weak-${entry.subject.shortCode}-${weak.topicLabel}`,
        label: `${entry.subject.displayLabel}: ${weak.topicLabel} (${weak.accuracy}%)`,
        subject: entry.subject.canonicalName,
        topic: weak.topicLabel,
        isWeakTopic: true,
        prompt: `I currently have ${weak.accuracy}% accuracy on ${weak.topicLabel} in ${entry.subject.canonicalName}. Explain the core rules clearly and walk me through a typical JAMB question.`,
      });
    }
  }

  const onboarding = readOnboardingPostureFromStorage();
  if (onboarding) {
    const candidatePriority =
      selectedSubject === 'All Subjects'
        ? onboarding.prioritySubjects?.[0] ||
          Object.entries(onboarding.subjectConfidence || {}).sort((a, b) => a[1] - b[1])[0]?.[0]
        : onboarding.prioritySubjects?.find(
            (subj) => subj.toLowerCase() === selectedSubject.toLowerCase()
          ) || selectedSubject;

    if (Array.isArray(onboarding.troubleTopics) && onboarding.troubleTopics.length > 0) {
      for (const topic of onboarding.troubleTopics.slice(0, 2)) {
        const subjectForPrompt = candidatePriority || 'All Subjects';
        pushPrompt({
          id: `onboarding-trouble-${topic}`,
          label: `Master ${topic}`,
          subject: subjectForPrompt,
          topic,
          isWeakTopic: true,
          prompt: `During onboarding I flagged "${topic}" as a trouble topic${subjectForPrompt !== 'All Subjects' ? ` in ${subjectForPrompt}` : ''}. Break it down step by step with key rules and give me a quick JAMB practice check.`,
        });
      }
    }

    if (
      selectedSubject === 'All Subjects' &&
      Array.isArray(onboarding.prioritySubjects) &&
      onboarding.prioritySubjects.length > 0
    ) {
      const topWeakSubj = onboarding.prioritySubjects[0];
      pushPrompt({
        id: `onboarding-priority-${topWeakSubj}`,
        label: `Boost ${getShortSubjectLabel(topWeakSubj)}`,
        subject: topWeakSubj,
        topic: 'Core Syllabus',
        isWeakTopic: true,
        prompt: `I selected ${topWeakSubj} as my priority subject for a ${onboarding.targetScore || 300} UTME target. Give me a focused starter plan and quiz me on the #1 high-yield concept.`,
      });
    }
  }

  if (selectedSubject !== 'All Subjects') {
    const subjectBank = SUBJECT_STARTER_BANK[selectedSubject] || [];
    for (const item of subjectBank) {
      pushPrompt({
        id: `bank-${selectedSubject}-${item.topic}`,
        label: item.label,
        subject: selectedSubject,
        topic: item.topic,
        prompt: item.prompt,
      });
    }
    pushPrompt({
      id: `custom-subject-${selectedSubject}`,
      label: `Top JAMB topics in ${selectedSubject}`,
      subject: selectedSubject,
      topic: 'High-Yield Syllabus',
      prompt: `List the 5 most frequently tested JAMB topics in ${selectedSubject} and give me one key rule to remember for each.`,
    });
  }

  for (const fallback of GENERAL_STARTERS) {
    pushPrompt(fallback);
  }

  return prompts.slice(0, 4);
}
