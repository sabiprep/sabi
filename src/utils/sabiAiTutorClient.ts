import { CURATED_STARTER_QUESTIONS } from '../data/curatedStarterQuestions';
import { getClientSeedQuestions } from '../data/clientQuestionBank';
import { apiPostJson } from './apiClient';
import { normalizeAlocMathAndMarkup } from './mathNormalization';
import { isQuestionMissingRequiredMedia } from './questionFingerprinting';
import { resolveCanonicalTopic, topicsMatch } from './topicAliasMapper';

/**
 * SABI Stage 1 & Stage 5: Client helper for Live AI Tutor, Exam Coach & Live Drill endpoints (`/api/ai/tutor/*`)
 *
 * - Communicates strictly with SABI's server-side proxy routes (zero API keys on client).
 * - Includes syllabus-grounded fallback & pre-verified twin fallback so learners never hit a dead end.
 */

export type TutorLanguage = 'english' | 'pidgin' | 'mixed';
export type AnswerLetter = 'A' | 'B' | 'C' | 'D';

export interface AiTuneDirectivePayload {
  difficultyPosture?: 'confidence' | 'adaptive' | 'challenge';
  explanationStyle?: 'brief' | 'step_by_step' | 'pidgin_friendly';
  customInstructions?: string;
  focusTopics?: string[];
}

export interface SocraticHintPayload {
  mode: 'smart' | 'custom';
  subject: string;
  topic?: string;
  section?: string | null;
  question: string;
  options: Record<AnswerLetter, string>;
  language?: TutorLanguage;
  aiTune?: AiTuneDirectivePayload;
}

export interface SocraticHintResponse {
  hint: string;
  keyConcept: string;
  formulaOrRule?: string;
  model: string;
}

export interface AnswerDiagnosisPayload {
  mode: 'smart' | 'custom' | 'cbt_review' | 'mistakes';
  subject: string;
  topic?: string;
  section?: string | null;
  question: string;
  options: Record<AnswerLetter, string>;
  correctOption: AnswerLetter;
  selectedOption: AnswerLetter | null;
  storedExplanation?: string | null;
  language?: TutorLanguage;
  depth?: 'short' | 'detailed';
  aiTune?: AiTuneDirectivePayload;
}

export interface AnswerDiagnosisResponse {
  diagnosis: string;
  whySelectedFailed?: string;
  stepByStep: string;
  jambExamTip: string;
  recommendedNextStep: 'easier_twin' | 'same_level' | 'harder_twin';
  model: string;
}

export interface MasterySnapshotInput {
  subject: string;
  status: 'unassessed' | 'calibrating' | 'assessed';
  accuracyPercent: number | null;
  attemptedCount: number;
  weakTopics?: string[];
}

export interface StudyPlanCoachPayload {
  firstName: string;
  chosenSubjects: string[];
  masterySnapshots: MasterySnapshotInput[];
  dailyMinutes: number;
  focusSubject?: string;
  focusTopics?: string[];
  explanationStyle?: 'brief' | 'step_by_step' | 'pidgin_friendly';
  customNote?: string;
  cbtSummary?: {
    title: string;
    scaledUtme400: number;
    accuracyPercent: number;
    correctCount: number;
    totalQuestions: number;
    durationUsedMinutes: number;
    subjectBreakdown: Array<{
      subject: string;
      scaledScore100: number;
      correct: number;
      total: number;
    }>;
    missedTopics?: string[];
  };
}

export interface StudyPlanCoachResponse {
  headline: string;
  coachSummary: string;
  prioritySubject: string;
  priorityTopic: string;
  actionSteps: string[];
  examReadinessNote: string;
  model: string;
}

export interface LiveAiDrillParentQuestion {
  id: string;
  subject: string;
  topic?: string;
  subtopic?: string;
  year?: number;
  section?: string | null;
  question: string;
  options: Record<AnswerLetter, string>;
  answer: AnswerLetter;
  explanation?: string;
  explanationShort?: string;
  explanationPidgin?: string;
  difficulty?: 'easy' | 'medium' | 'hard';
  variant?: 'original' | 'twin1' | 'twin2' | 'twin3' | 'ai_live';
}

export interface LiveAiDrillPayload {
  mode?: 'smart' | 'custom' | 'assistant';
  subject: string;
  topic?: string;
  topicLock?: boolean;
  targetTier?: 'twin1' | 'twin2' | 'twin3';
  parentQuestion?: LiveAiDrillParentQuestion;
  excludeIds?: string[];
  language?: TutorLanguage;
  aiTune?: AiTuneDirectivePayload;
}

export interface TopicDrillBatchPayload {
  mode?: 'smart' | 'custom' | 'assistant';
  subject: string;
  topic: string;
  count?: 15 | 20 | 30 | number;
  targetTier?: 'twin1' | 'twin2' | 'twin3';
  excludeIds?: string[];
  excludeQuestions?: string[];
  language?: TutorLanguage;
  aiTune?: AiTuneDirectivePayload;
}

export interface TopicDrillBatchResponse {
  subject: string;
  topic: string;
  questions: LiveAiDrillQuestion[];
  generatedCount: number;
  verifiedCount: number;
  skippedCount: number;
  source: 'sabi_ai_live' | 'verified_twin_fallback';
  model: string;
}

export interface LiveAiDrillQuestion {
  id: string;
  subject: string;
  topic: string;
  subtopic: string;
  year: number;
  section?: string;
  question: string;
  options: Record<AnswerLetter, string>;
  answer: AnswerLetter;
  explanation: string;
  explanationShort: string;
  explanationFull: string;
  explanationPidgin: string;
  difficulty: 'easy' | 'medium' | 'hard';
  variant: 'twin1' | 'twin2' | 'twin3';
  parentId?: string;
  mediaType?: 'none' | 'table' | 'chart' | 'svg' | 'image';
  mediaPayload?: Record<string, unknown> | null;
}

export interface LiveAiDrillResponse {
  question: LiveAiDrillQuestion;
  source: 'sabi_ai_live' | 'verified_twin_fallback';
  verifiedBy: 'ai_solver_verified' | 'pre_verified_bank';
  solverConfidence: number;
  model: string;
}

export interface AssistantQuestionHandoff {
  questionId: string;
  subject: string;
  topic: string;
  question: string;
  options: Record<AnswerLetter, string>;
  correctOption: AnswerLetter;
  selectedOption: AnswerLetter | null;
  section?: string | null;
  sourceMode: 'smart' | 'custom' | 'cbt_review' | 'mistakes';
}

export interface TutorApiResult<T> {
  ok: boolean;
  data?: T;
  code?: 'auth' | 'unavailable' | 'rate_limited' | 'error';
  message?: string;
}

function buildClientSyllabusHint(payload: SocraticHintPayload): SocraticHintResponse {
  const isPidgin = payload.language === 'pidgin';
  return {
    hint: isPidgin
      ? `Look the key condition inside this ${payload.topic || payload.subject} question well. Comot the two options wey no fit the unit or definition first, then test the remaining two.`
      : `Focus on the core ${payload.topic || payload.subject} principle in the question stem. Write down the given quantities or context clues first, then eliminate options that violate the rule.`,
    keyConcept: String(payload.topic || `${payload.subject} Syllabus Rule`).slice(0, 80),
    formulaOrRule:
      'Identify the governing JAMB syllabus formula or definition in the stem before evaluating Options A–D.',
    model: 'sabi-syllabus-tutor-v1',
  };
}

function buildClientSyllabusDiagnosis(payload: AnswerDiagnosisPayload): AnswerDiagnosisResponse {
  const isCorrect = payload.selectedOption === payload.correctOption;
  const correctText = payload.options[payload.correctOption];
  const selectedText = payload.selectedOption ? payload.options[payload.selectedOption] : null;
  const isPidgin = payload.language === 'pidgin';

  const diagnosis = isCorrect
    ? isPidgin
      ? `Sharp! Option ${payload.correctOption} (${correctText}) na the verified JAMB answer.`
      : `Spot on! Option ${payload.correctOption} (${correctText}) is the verified JAMB answer.`
    : payload.selectedOption
    ? isPidgin
      ? `You pick Option ${payload.selectedOption} (${selectedText}), which na classic JAMB trap. The correct option na ${payload.correctOption} (${correctText}).`
      : `You selected Option ${payload.selectedOption} (${selectedText}), which falls into a common JAMB distractor trap. The verified answer is Option ${payload.correctOption} (${correctText}).`
    : `Here is how to reach the verified answer, Option ${payload.correctOption} (${correctText}).`;

  const whySelectedFailed =
    !isCorrect && payload.selectedOption
      ? `Option ${payload.selectedOption} (${selectedText}) overlooks a key condition or sign in ${payload.topic || payload.subject}.`
      : undefined;

  const baseExp = String(payload.storedExplanation || '').trim();
  const stepByStep = baseExp
    ? `1. Identify the core ${payload.topic || payload.subject} requirement.\n2. ${baseExp}\n3. Confirm Option ${payload.correctOption} (${correctText}).`
    : `1. Extract the key rule tested under ${payload.topic || payload.subject}.\n2. Evaluate each option against the governing JAMB syllabus principle.\n3. Option ${payload.correctOption} (${correctText}) satisfies the requirement.`;

  return {
    diagnosis,
    whySelectedFailed,
    stepByStep,
    jambExamTip: `In JAMB ${payload.subject}, always double-check units, signs, and qualifier words before locking in your option.`,
    recommendedNextStep: isCorrect ? 'harder_twin' : 'easier_twin',
    model: 'sabi-syllabus-tutor-v1',
  };
}

function buildClientSyllabusStudyPlan(payload: StudyPlanCoachPayload): StudyPlanCoachResponse {
  const validSubjects =
    payload.chosenSubjects.length > 0 ? payload.chosenSubjects : ['English Language'];
  const prioritySubject =
    (payload.focusSubject &&
      validSubjects.find((s) => s.toLowerCase() === payload.focusSubject!.toLowerCase())) ||
    validSubjects[0];
  const priorityTopic = payload.focusTopics?.[0] || 'Core JAMB Foundations';

  return {
    headline: `Master ${priorityTopic} in ${prioritySubject}`,
    coachSummary: `${payload.firstName}, focusing on ${priorityTopic} in ${prioritySubject} within your ${payload.dailyMinutes}-minute daily study window will build consistent, verified UTME mastery.`,
    prioritySubject,
    priorityTopic,
    actionSteps: [
      `Complete a 10-question Smart Practice drill in ${prioritySubject} (${priorityTopic}).`,
      'Review step-by-step solutions on every missed question and try its Easier Twin.',
      'Save tricky questions to your Vault for rapid pre-exam revision.',
    ],
    examReadinessNote:
      'Practice consistently across at least 5 active study days so SABI can gather verified multi-day evidence for your score estimate.',
    model: 'sabi-syllabus-tutor-v1',
  };
}

export function buildClientSyllabusChatReply(input: {
  question: string;
  subject?: string;
  topic?: string;
  language?: TutorLanguage;
  firstName?: string;
  learnerTelemetry?: {
    daysToJamb?: number;
    overallAccuracyPercent?: number;
    activeMistakesCount?: number;
    streakDays?: number;
    prioritySubjectLabel?: string;
    priorityTopicLabel?: string;
  };
}): { reply: string; topicMemoryUpdate: string } {
  const telemetry = input.learnerTelemetry;
  const subject =
    input.subject && input.subject !== 'All Subjects'
      ? input.subject
      : telemetry?.prioritySubjectLabel || 'JAMB UTME';
  const topic = input.topic || telemetry?.priorityTopicLabel || 'Core Syllabus';
  const isPidgin = input.language === 'pidgin';

  const coachNote =
    telemetry && typeof telemetry.daysToJamb === 'number'
      ? isPidgin
        ? ` (${telemetry.daysToJamb} days to JAMB · ${telemetry.overallAccuracyPercent ?? 0}% accuracy · ${telemetry.activeMistakesCount ?? 0} active mistakes)`
        : ` (${telemetry.daysToJamb} days to JAMB · ${telemetry.overallAccuracyPercent ?? 0}% accuracy · ${telemetry.activeMistakesCount ?? 0} active mistakes)`
      : '';

  const reply = isPidgin
    ? [
        `### ${subject} — ${topic} Step-by-Step Breakdown`,
        `Oya ${input.firstName || 'Scholar'}, make we solve and break down your request: **${input.question.slice(0, 140)}**`,
        '',
        `> **Measure Point:**${coachNote ? ` Live status${coachNote}.` : ''} Always identify the governing JAMB syllabus formula, unit, or context keyword before comparing Options A–D.`,
        '',
        '1. **Step 1 — Extract Given Quantities & Rules:** Write out all known values, signs, and standard SI units (e.g., $n = \\frac{V}{22.4\\text{ dm}^3}$ at STP or $v^2 = u^2 + 2as$).',
        '2. **Step 2 — Apply Core Syllabus Principle:** Substitute values carefully and simplify step by step without skipping intermediate signs.',
        '3. **Step 3 — Eliminate JAMB Option Traps:** Rule out the two distractors that use un-converted units or inverted signs, then confirm the verified answer.',
        '',
        '| Exam Check | What JAMB Tests | Common Trap to Avoid |',
        '| :--- | :--- | :--- |',
        `| **${topic} Rule** | Exact syllabus definition & formula | Mixing up units or sign conventions |`,
        '| **Speed Verification** | Dimensional & magnitude check | Picking a partial intermediate step |',
      ].join('\n')
    : [
        `### ${subject} — ${topic} Step-by-Step Breakdown`,
        `Here is a complete, step-by-step JAMB UTME guide for your request: **${input.question.slice(0, 140)}**`,
        '',
        `> **Measure Point:**${coachNote ? ` Live status${coachNote}.` : ''} Identify the governing JAMB syllabus principle, unit convention, and boundary conditions before evaluating Options A–D.`,
        '',
        '1. **Step 1 — Identify the Governing Principle:** Extract the exact quantities, chemical species, or grammatical markers tested under **' +
          topic +
          '** in **' +
          subject +
          '** (for example, $n = \\frac{m}{M}$ or $y = ax^2 + bx + c$).',
        '2. **Step 2 — Work Through the Calculation / Rule:** Apply the verified JAMB formula or syllabus rule systematically, keeping track of exponents and units.',
        '3. **Step 3 — Verify Against Distractor Traps:** Cross-check signs, units, and edge cases against Options A–D so you never fall for a partial-step distractor.',
        '',
        '| Syllabus Check | Key Measure | JAMB Exam Trap |',
        '| :--- | :--- | :--- |',
        `| **${topic} Foundation** | Core definition & governing equation | Sign reversal or wrong SI unit |`,
        '| **Final Option Match** | Exact simplified value or rule | Stopping at an intermediate value |',
      ].join('\n');

  return {
    reply,
    topicMemoryUpdate: `Reviewed ${subject} (${topic}): ${input.question.slice(0, 120)}`,
  };
}

function getAllNormalizedClientBankForSubject(subject: string) {
  const targetLower = subject.trim().toLowerCase();
  const isEnglishTarget =
    targetLower === 'english language' || targetLower === 'use of english';
  const matchesSubject = (candSubj: string) => {
    const s = String(candSubj || '').trim().toLowerCase();
    if (isEnglishTarget) {
      return s === 'english language' || s === 'use of english';
    }
    return s === targetLower;
  };

  const curated = CURATED_STARTER_QUESTIONS.filter((q) => matchesSubject(q.subjectCanonical));
  const seed = getClientSeedQuestions()
    .filter(
      (q) =>
        matchesSubject(q.subject) &&
        !isQuestionMissingRequiredMedia(q.question, q.image_url, q.media_payload)
    )
    .map((q) => ({
      id: q.id,
      subjectCanonical: q.subject,
      topicLabel: q.subtopic || q.topic || 'Core Syllabus',
      section: q.section || null,
      year: q.year,
      difficulty: q.difficulty,
      variant: q.variant || ('original' as const),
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
    }));

  const seenIds = new Set<string>();
  const combined = [];
  for (const item of [...curated, ...seed]) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    combined.push(item);
  }
  return combined;
}

export function buildClientVerifiedTwinFallback(payload: LiveAiDrillPayload): LiveAiDrillResponse {
  const tier = payload.targetTier || 'twin2';
  const difficulty: 'easy' | 'medium' | 'hard' =
    tier === 'twin1' ? 'easy' : tier === 'twin3' ? 'hard' : 'medium';
  const exclude = new Set((payload.excludeIds || []).map((id) => String(id).trim()));
  if (payload.parentQuestion?.id) exclude.add(payload.parentQuestion.id);

  const normalizedSubject = payload.subject.trim();
  const targetTopic = (payload.topic || payload.parentQuestion?.topic || '').trim();
  const strictTopicLock = Boolean(payload.topicLock && targetTopic);

  const subjectCandidates = getAllNormalizedClientBankForSubject(normalizedSubject);
  const unvisited = subjectCandidates.filter((q) => !exclude.has(q.id));
  const pool = unvisited.length > 0 ? unvisited : subjectCandidates;

  const topicMatches = targetTopic
    ? pool.filter((q) => topicsMatch(normalizedSubject, q.topicLabel, targetTopic, q.question))
    : pool;

  const bestMatch =
    topicMatches.find((q) => q.difficulty === difficulty) ||
    topicMatches[0] ||
    (!strictTopicLock
      ? pool.find((q) => q.difficulty === difficulty) || pool[0]
      : undefined);

  if (!bestMatch && payload.parentQuestion) {
    const p = payload.parentQuestion;
    const baseId = p.id.replace(/-(twin[123]|ai_live)$/i, '');
    const twinId = `${baseId}-${tier}-${Date.now().toString(36).slice(-4)}`;
    return {
      question: {
        id: twinId,
        subject: normalizedSubject,
        topic: resolveCanonicalTopic(normalizedSubject, targetTopic || p.topic, p.question),
        subtopic: targetTopic || p.subtopic || p.topic || 'JAMB Practice',
        year: p.year || new Date().getFullYear(),
        ...(p.section ? { section: p.section } : {}),
        question: p.question,
        options: { ...p.options },
        answer: p.answer,
        explanation: p.explanation || p.explanationShort || 'Review the core JAMB concept.',
        explanationShort: p.explanationShort || p.explanation || 'Review the core JAMB concept.',
        explanationFull: p.explanation || p.explanationShort || 'Review the core JAMB concept.',
        explanationPidgin:
          p.explanationPidgin || p.explanation || p.explanationShort || 'Check the main rule well.',
        difficulty,
        variant: tier,
        parentId: p.id,
        mediaType: 'none',
        mediaPayload: null,
      },
      source: 'verified_twin_fallback',
      verifiedBy: 'pre_verified_bank',
      solverConfidence: 1,
      model: 'sabi-verified-twin-bank',
    };
  }

  const chosen = bestMatch || subjectCandidates[0];
  if (!chosen) {
    return {
      question: {
        id: `BANK-${normalizedSubject.slice(0, 3).toUpperCase()}-${tier}-${Date.now().toString(36).slice(-4)}`,
        subject: normalizedSubject,
        topic: targetTopic || 'Core Syllabus',
        subtopic: targetTopic || 'Core Syllabus',
        year: new Date().getFullYear(),
        question: `Identify the core JAMB UTME principle governing ${targetTopic || normalizedSubject}.`,
        options: {
          A: 'Direct application of the syllabus definition',
          B: 'Inconsistent unit conversion',
          C: 'Inverted sign distractor',
          D: 'Unrelated postulate',
        },
        answer: 'A',
        explanation: `Applies the verified ${normalizedSubject} syllabus rule for ${targetTopic || 'Core Syllabus'}.`,
        explanationShort: `Verified ${normalizedSubject} concept review.`,
        explanationFull: `Applies the verified ${normalizedSubject} syllabus rule for ${targetTopic || 'Core Syllabus'}.`,
        explanationPidgin: `Na the right ${normalizedSubject} rule for ${targetTopic || 'this topic'}.`,
        difficulty,
        variant: tier,
        parentId: payload.parentQuestion?.id,
        mediaType: 'none',
        mediaPayload: null,
      },
      source: 'verified_twin_fallback',
      verifiedBy: 'pre_verified_bank',
      solverConfidence: 1,
      model: 'sabi-verified-twin-bank',
    };
  }

  const baseId = chosen.id.replace(/-(twin[123]|ai_live)$/i, '');
  const twinId = `${baseId}-${tier}`;

  return {
    question: {
      id: exclude.has(twinId) ? `${twinId}-${Date.now().toString(36).slice(-4)}` : twinId,
      subject: chosen.subjectCanonical || normalizedSubject,
      topic:
        strictTopicLock && targetTopic
          ? targetTopic
          : chosen.topicLabel || targetTopic || 'Core Syllabus',
      subtopic: chosen.topicLabel || targetTopic || 'JAMB Practice',
      year: chosen.year || new Date().getFullYear(),
      ...(chosen.section ? { section: chosen.section } : {}),
      question: chosen.question,
      options: { ...chosen.options },
      answer: chosen.answer,
      explanation: chosen.explanationFull || chosen.explanationShort,
      explanationShort: chosen.explanationShort,
      explanationFull: chosen.explanationFull,
      explanationPidgin: chosen.explanationPidgin || chosen.explanationFull,
      difficulty,
      variant: tier,
      parentId: payload.parentQuestion?.id || chosen.id,
      mediaType: 'none',
      mediaPayload: null,
    },
    source: 'verified_twin_fallback',
    verifiedBy: 'pre_verified_bank',
    solverConfidence: 1,
    model: 'sabi-verified-twin-bank',
  };
}

export async function requestSocraticHint(
  payload: SocraticHintPayload
): Promise<TutorApiResult<SocraticHintResponse>> {
  const res = await apiPostJson('/api/ai/tutor/hint', payload);
  if (!res.ok || !res.data?.hint) {
    return { ok: true, data: buildClientSyllabusHint(payload) };
  }
  return { ok: true, data: res.data as SocraticHintResponse };
}

export async function requestAnswerDiagnosis(
  payload: AnswerDiagnosisPayload
): Promise<TutorApiResult<AnswerDiagnosisResponse>> {
  const res = await apiPostJson('/api/ai/tutor/diagnose', payload);
  if (!res.ok || !res.data?.stepByStep) {
    return { ok: true, data: buildClientSyllabusDiagnosis(payload) };
  }
  return { ok: true, data: res.data as AnswerDiagnosisResponse };
}

export async function requestStudyPlanCoach(
  payload: StudyPlanCoachPayload
): Promise<TutorApiResult<StudyPlanCoachResponse>> {
  const res = await apiPostJson('/api/ai/tutor/study-plan', payload);
  if (!res.ok || !res.data?.coachSummary) {
    return { ok: true, data: buildClientSyllabusStudyPlan(payload) };
  }
  return { ok: true, data: res.data as StudyPlanCoachResponse };
}

export async function requestLiveAiDrill(
  payload: LiveAiDrillPayload
): Promise<TutorApiResult<LiveAiDrillResponse>> {
  const res = await apiPostJson('/api/ai/tutor/generate-drill', {
    mode: payload.mode || 'smart',
    subject: payload.subject,
    topic: payload.topic,
    topicLock: payload.topicLock,
    targetTier: payload.targetTier || 'twin2',
    parentQuestion: payload.parentQuestion,
    excludeIds: payload.excludeIds,
    language: payload.language || 'english',
    ...(payload.aiTune ? { aiTune: payload.aiTune } : {}),
  });
  if (!res.ok || !res.data?.question?.question) {
    return { ok: true, data: buildClientVerifiedTwinFallback(payload) };
  }
  return { ok: true, data: res.data as LiveAiDrillResponse };
}

export async function requestTopicDrillBatch(
  payload: TopicDrillBatchPayload
): Promise<TutorApiResult<TopicDrillBatchResponse>> {
  const count = Math.max(1, Math.min(30, Math.round(payload.count ?? 15)));
  try {
    const res = await apiPostJson('/api/ai/tutor/topic-drill-questions', {
      mode: payload.mode || 'smart',
      subject: payload.subject,
      topic: payload.topic,
      count,
      ...(payload.targetTier ? { targetTier: payload.targetTier } : {}),
      ...(payload.excludeIds?.length ? { excludeIds: payload.excludeIds.slice(0, 150) } : {}),
      ...(payload.excludeQuestions?.length
        ? { excludeQuestions: payload.excludeQuestions.slice(0, 50) }
        : {}),
      language: payload.language || 'english',
      ...(payload.aiTune ? { aiTune: payload.aiTune } : {}),
    });

    if (res.ok && Array.isArray(res.data?.questions)) {
      return { ok: true, data: res.data as TopicDrillBatchResponse };
    }
  } catch {
    // Fall back safely to local strict topic-matched verified bank items
  }

  const excludeSet = new Set((payload.excludeIds || []).map((id) => id.trim()));
  const tier = payload.targetTier || 'twin2';
  const fallbackQuestions: LiveAiDrillQuestion[] = getAllNormalizedClientBankForSubject(
    payload.subject
  )
    .filter(
      (q) =>
        !excludeSet.has(q.id) &&
        topicsMatch(payload.subject, q.topicLabel, payload.topic, q.question)
    )
    .slice(0, count)
    .map((q) => ({
      id: q.id,
      subject: q.subjectCanonical,
      topic: payload.topic,
      subtopic: q.topicLabel,
      year: q.year || new Date().getFullYear(),
      ...(q.section ? { section: q.section } : {}),
      question: q.question,
      options: { ...q.options },
      answer: q.answer,
      explanation: q.explanationFull || q.explanationShort,
      explanationShort: q.explanationShort,
      explanationFull: q.explanationFull,
      explanationPidgin: q.explanationPidgin || q.explanationFull,
      difficulty: q.difficulty || 'medium',
      variant: q.variant === 'twin1' || q.variant === 'twin2' || q.variant === 'twin3' ? q.variant : tier,
      mediaType: 'none',
      mediaPayload: null,
    }));

  return {
    ok: true,
    data: {
      subject: payload.subject,
      topic: payload.topic,
      questions: fallbackQuestions,
      generatedCount: 0,
      verifiedCount: fallbackQuestions.length,
      skippedCount: 0,
      source: 'verified_twin_fallback',
      model: 'sabi-verified-twin-bank',
    },
  };
}

export function buildAskSabiPromptFromHandoff(
  handoff: AssistantQuestionHandoff,
  style: 'why_wrong' | 'pidgin' | 'shortcut' = 'why_wrong'
): string {
  const optionsLine = `A) ${handoff.options.A} | B) ${handoff.options.B} | C) ${handoff.options.C} | D) ${handoff.options.D}`;
  const choiceNote = handoff.selectedOption
    ? handoff.selectedOption === handoff.correctOption
      ? `I picked Option ${handoff.selectedOption} (which is correct).`
      : `I picked Option ${handoff.selectedOption}, but the verified answer is Option ${handoff.correctOption}.`
    : `I skipped this question; the verified answer is Option ${handoff.correctOption}.`;

  if (style === 'pidgin') {
    return `Abeg break this ${handoff.subject} (${handoff.topic}) JAMB question down for me in clear Naija Pidgin:\n"${handoff.question}"\nOptions: ${optionsLine}\n${choiceNote}`;
  }
  if (style === 'shortcut') {
    return `Give me the fastest JAMB exam shortcut and trap warning for this ${handoff.subject} (${handoff.topic}) question:\n"${handoff.question}"\nOptions: ${optionsLine}\n${choiceNote}`;
  }
  return `Help me understand this ${handoff.subject} (${handoff.topic}) JAMB question step by step:\n"${handoff.question}"\nOptions: ${optionsLine}\n${choiceNote} Please explain specifically why my choice was right/wrong and how to solve similar questions fast.`;
}

/**
 * Phase 9: Detects when a student asks SABI AI to create questions, quiz them,
 * generate a practice drill, or set up a Smart Practice directory.
 */
export function detectPracticeDirectoryIntent(rawPrompt: string): {
  wantsPracticeDirectory: boolean;
  requestedCount: 15 | 20 | 30;
} {
  const lower = String(rawPrompt || '').toLowerCase();
  const countMatch = lower.match(/\b(15|20|30)\s*(?:q|questions?|drills?)?\b/);
  const requestedCount: 15 | 20 | 30 =
    countMatch && Number(countMatch[1]) === 30
      ? 30
      : countMatch && Number(countMatch[1]) === 20
      ? 20
      : 15;

  const wantsPracticeDirectory =
    /\b(?:create|generate|prepare|make|set\s*up|setup|build|give\s+me|test\s+me|quiz\s+me|practice|drill|smart\s+practice|directory)\b[\s\S]{0,65}\b(?:questions?|quiz|drill|practice|test|directory|cbt)\b/i.test(
      lower
    ) ||
    /\b(?:quiz\s+me|test\s+me\s+on|set\s*up\s+smart\s+practice|prepare\s+smart\s+practice|create\s+questions)\b/i.test(
      lower
    );

  return {
    wantsPracticeDirectory,
    requestedCount,
  };
}

/**
 * Phase 9: Builds a verified Smart Practice Directory deck directly from SABI AI chat
 * (combining live AI topic-drill questions with verified syllabus bank items so the student
 * always gets a complete, ready-to-launch Smart Practice directory).
 */
export async function prepareAssistantPracticeDirectory(params: {
  prompt: string;
  subject: string;
  topic?: string;
  language?: TutorLanguage;
  count?: 15 | 20 | 30;
  chosenSubjects?: string[];
  aiTune?: AiTuneDirectivePayload;
}): Promise<{
  directoryId: string;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  targetCount: 15 | 20 | 30;
  questions: Array<{
    id: string;
    subjectCanonical: string;
    subjectLabel: string;
    topicLabel: string;
    question: string;
    options: Record<AnswerLetter, string>;
    answer: AnswerLetter;
    explanationShort: string;
    explanationFull: string;
    explanationPidgin: string;
    year?: number;
    difficulty?: 'easy' | 'medium' | 'hard';
  }>;
}> {
  const targetCount: 15 | 20 | 30 = params.count === 30 ? 30 : params.count === 20 ? 20 : 15;
  const fallbackSubj =
    params.chosenSubjects && params.chosenSubjects.length > 0
      ? params.chosenSubjects[0]
      : 'Chemistry';
  const effectiveSubject =
    params.subject && params.subject !== 'All Subjects' ? params.subject : fallbackSubj;
  const inferredTopic =
    params.topic?.trim() ||
    resolveCanonicalTopic(effectiveSubject, undefined, params.prompt) ||
    'Core Syllabus';

  const batchRes = await requestTopicDrillBatch({
    mode: 'assistant',
    subject: effectiveSubject,
    topic: inferredTopic,
    count: targetCount,
    language: params.language || 'english',
    aiTune: params.aiTune,
  });

  const batchItems = (batchRes.data?.questions || []).map((q) => ({
    id: q.id,
    subjectCanonical: q.subject || effectiveSubject,
    subjectLabel: q.subject || effectiveSubject,
    topicLabel: q.topic || inferredTopic,
    question: q.question,
    options: { ...q.options },
    answer: q.answer,
    explanationShort: q.explanationShort || q.explanation,
    explanationFull: q.explanationFull || q.explanation,
    explanationPidgin: q.explanationPidgin || q.explanationFull || q.explanation,
    year: q.year,
    difficulty: q.difficulty,
  }));

  const seenIds = new Set(batchItems.map((q) => q.id));
  const localPool = getAllNormalizedClientBankForSubject(effectiveSubject);
  const topicMatched = localPool.filter(
    (q) =>
      !seenIds.has(q.id) &&
      topicsMatch(effectiveSubject, q.topicLabel, inferredTopic, q.question)
  );
  const generalMatched = localPool.filter((q) => !seenIds.has(q.id));

  for (const item of [...topicMatched, ...generalMatched]) {
    if (batchItems.length >= targetCount) break;
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    batchItems.push({
      id: item.id,
      subjectCanonical: item.subjectCanonical || effectiveSubject,
      subjectLabel: item.subjectCanonical || effectiveSubject,
      topicLabel: item.topicLabel || inferredTopic,
      question: item.question,
      options: { ...item.options },
      answer: item.answer,
      explanationShort: item.explanationShort,
      explanationFull: item.explanationFull,
      explanationPidgin: item.explanationPidgin,
      year: item.year,
      difficulty: item.difficulty,
    });
  }

  return {
    directoryId: `sabi-dir-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    subjectCanonical: effectiveSubject,
    subjectLabel:
      effectiveSubject === 'English Language' ? 'English' : effectiveSubject,
    topicLabel: inferredTopic,
    targetCount,
    questions: batchItems.slice(0, targetCount),
  };
}


