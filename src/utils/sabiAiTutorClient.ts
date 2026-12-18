import { CURATED_STARTER_QUESTIONS } from '../data/curatedStarterQuestions';
import { getClientSeedQuestions } from '../data/clientQuestionBank';
import { apiFetch, apiPostJson } from './apiClient';
import { normalizeAlocMathAndMarkup } from './mathNormalization';
import { isQuestionMissingRequiredMedia } from './questionFingerprinting';
import {
  classifySabiChatIntent,
  type AssistantGroundingSource,
  type AssistantLauncherCard,
} from './sabiChatIntent';
import type { AssistantAttachmentPayload } from './assistantAttachments';
import {
  inferSubjectAndTopicFromConversation,
  normalizeTopicToken,
  resolveCanonicalTopic,
  topicsMatch,
} from './topicAliasMapper';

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
  hasPriorAssistantTurn?: boolean;
  priorAssistantText?: string;
  hasPreparedDirectory?: boolean;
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
  const studentName = input.firstName || 'Scholar';
  const rawIntent = classifySabiChatIntent(
    input.question,
    input.hasPriorAssistantTurn || input.priorAssistantText
      ? [
          { role: 'assistant', text: input.priorAssistantText || 'prior' },
          { role: 'user', text: input.question },
        ]
      : [{ role: 'user', text: input.question }]
  );
  const intentResult = input.hasPreparedDirectory
    ? { ...rawIntent, intent: 'practice_directory' as const }
    : rawIntent;

  if (intentResult.intent === 'greeting') {
    const reply = isPidgin
      ? `How far **${studentName}**! Good to see you here. Drop any **${subject}** question, diagram, or topic wey you wan understand today, or tap **Quick Question** make we warm up!`
      : `Hey **${studentName}**! Great to see you. Ask me any **${subject}** question, paste a past problem, or ask for a diagram, graph, or study plan whenever you’re ready!`;

    return {
      reply,
      topicMemoryUpdate: `Greeted ${studentName} (${subject}).`,
    };
  }

  if (intentResult.intent === 'acknowledgement') {
    const reply = isPidgin
      ? `Sharp **${studentName}**! What would you like to try next — another worked example, a diagram/table breakdown, or a quick **Smart Practice** drill on **${subject} (${topic})**?`
      : `Got it, **${studentName}**! Would you like another worked example, a visual diagram or comparison table, or a quick **Smart Practice** drill on **${subject} (${topic})**?`;

    return {
      reply,
      topicMemoryUpdate: `Continued ${subject} (${topic}) conversation.`,
    };
  }

  if (intentResult.intent === 'practice_directory') {
    const reply = isPidgin
      ? [
          `### ${subject} — ${topic} Smart Practice Directory`,
          `Oya **${studentName}**! I don arrange your **${subject} (${topic})** Smart Practice Directory right inside the card below so you fit test Question 1 sharp-sharp or open the full set.`,
          '',
          `> **Measure Point:** Read the exact rule, units, and question stem carefully before picking Options A–D.`,
        ].join('\n')
      : [
          `### ${subject} — ${topic} Smart Practice Directory`,
          `I have prepared an interactive **${subject} (${topic})** Smart Practice Directory for you right below, **${studentName}**.`,
          '',
          `> **Measure Point:** Try **Question 1** directly in the card below or tap **Open Smart Practice Directory** to run the full adaptive timed session with step-by-step solutions.`,
        ].join('\n');

    return {
      reply,
      topicMemoryUpdate: `Prepared ${subject} (${topic}) Smart Practice directory.`,
    };
  }

  const coachNote =
    telemetry && typeof telemetry.daysToJamb === 'number'
      ? ` (${telemetry.daysToJamb} days to JAMB · ${telemetry.overallAccuracyPercent ?? 0}% accuracy · ${telemetry.activeMistakesCount ?? 0} active mistakes)`
      : '';

  if (intentResult.intent === 'coaching') {
    const reply = isPidgin
      ? [
          `### Your Live JAMB Focus (${subject} — ${topic})`,
          `No worry **${studentName}** — I don arrange your live JAMB check-in below.`,
          '',
          `> **Measure Point:**${coachNote ? ` Live status${coachNote}.` : ''} Your #1 priority today na **${subject} — ${topic}** so you fit lock fast marks.`,
          '',
          '| Study Step | What to Do Now | Target |',
          '| :--- | :--- | :--- |',
          `| **1. Priority Drill** | Open **${subject} — ${topic}** Smart Practice | Aim for 75%+ accuracy |`,
          `| **2. Mistakes Check** | Clear your **${telemetry?.activeMistakesCount ?? 0} active mistakes** | Stop repeating traps |`,
        ].join('\n')
      : [
          `### Your Live JAMB Focus (${subject} — ${topic})`,
          `Here is your focused study plan today, **${studentName}**, based on your real SABI records:`,
          '',
          `> **Measure Point:**${coachNote ? ` Live status${coachNote}.` : ''} Focusing first on **${subject} — ${topic}** will give you the fastest UTME score gain.`,
          '',
          '| Priority | Action Plan | Goal |',
          '| :--- | :--- | :--- |',
          `| **1. Focus Topic** | Practice **${subject} — ${topic}** | Hit 75%+ accuracy to graduate topic |`,
          `| **2. Recover Marks** | Fix **${telemetry?.activeMistakesCount ?? 0} active mistakes** | Eliminate repeat exam traps |`,
        ].join('\n');

    return {
      reply,
      topicMemoryUpdate: `Live coaching plan for ${subject} (${topic}).`,
    };
  }

  if (intentResult.intent === 'visual_request') {
    const lower = input.question.toLowerCase();
    const fence =
      lower.includes('supply') || lower.includes('demand')
        ? ['```diagram', 'type: supply-demand', 'title: Supply & Demand Equilibrium', 'p: P*', 'q: Q*', '```']
        : lower.includes('triangle') || lower.includes('pythagor')
        ? ['```diagram', 'type: right-triangle', 'title: Right-Angled Triangle Reference', 'a: Opposite (a)', 'b: Adjacent (b)', 'c: Hypotenuse (c)', 'angle: θ', '```']
        : lower.includes('circle')
        ? ['```diagram', 'type: circle', 'title: Circle & Sector Reference', 'radius: r', 'angle: θ', '```']
        : ['```diagram', 'type: coordinate-graph', 'title: Coordinate Plot', 'equation: y = x^2 - 4', 'xmin: -4', 'xmax: 4', '```'];

    return {
      reply: [
        `### ${subject} — Visual Overview: ${topic}`,
        `Here is a visual representation for **${input.question.slice(0, 120)}**:`,
        '',
        ...fence,
        '',
        `> **Measure Point:**${coachNote ? ` Live status${coachNote}.` : ''} Check the labeled points, axes, and intercepts carefully before picking an option.`,
      ].join('\n'),
      topicMemoryUpdate: `Visual breakdown for ${subject} (${topic}).`,
    };
  }

  if (intentResult.intent === 'concept_or_comparison') {
    const reply = isPidgin
      ? [
          `### ${subject}: ${topic}`,
          `Make we break **${topic}** down sharp-sharp for you, **${studentName}**:`,
          '',
          `> **Measure Point:**${coachNote ? ` Live status${coachNote}.` : ''} Focus on the core syllabus definition, units, and exceptions under **${topic}**.`,
          '',
          '| Syllabus Check | Key Rule | Common JAMB Trap |',
          '| :--- | :--- | :--- |',
          `| **${topic}** | Apply verified definition & units consistently | Inverted sign or missing exception |`,
          '',
          'Tell me if you want a worked past question or diagram on this!',
        ].join('\n')
      : [
          `### ${subject}: ${topic}`,
          `Here is a concise JAMB UTME breakdown for **${input.question.slice(0, 120)}**:`,
          '',
          `> **Measure Point:**${coachNote ? ` Live status${coachNote}.` : ''} Keep the core syllabus definition, standard units, and boundary conditions clear before checking Options A–D.`,
          '',
          '| Syllabus Check | Key Measure | Common JAMB Trap |',
          '| :--- | :--- | :--- |',
          `| **${topic} Foundation** | Governing definition & formula | Sign reversal or wrong SI unit |`,
          '| **Exam Check** | Cross-verify final units | Partial-step distractors |',
          '',
          'Share any exact question or equation if you want a worked example!',
        ].join('\n');

    return {
      reply,
      topicMemoryUpdate: `Explained ${subject} (${topic}): ${input.question.slice(0, 120)}`,
    };
  }

  const isCalculusQuery =
    /\b(?:calculus\b|differentiat|integrat|derivative|integral|dy\/dx|d\/dx|limits?\b|turning\s+point|stationary\s+point|maxima\b|minima\b)/i.test(
      `${input.question} ${topic}`
    );

  if (isCalculusQuery) {
    const wantsIntegral = /\b(?:integrat|integral\b|area\s+under)/i.test(input.question);
    const calcReply = wantsIntegral
      ? [
          `### ${subject} — ${topic} (Worked Calculus Example)`,
          `**Problem:** Evaluate the definite integral:`,
          '',
          `$$\\int_{1}^{3} \\left(3x^2 - 4x + 5\\right)\\,dx$$`,
          '',
          `> **Measure Point:** Power rule for integration: $\\int x^n\\,dx = \\frac{x^{n+1}}{n+1} + C$ ($n \\neq -1$), then compute $\\left[F(x)\\right]_{a}^{b} = F(b) - F(a)$.`,
          '',
          '1. **Step 1 — Integrate Each Term:** $\\int 3x^2\\,dx = x^3$, $\\int (-4x)\\,dx = -2x^2$, and $\\int 5\\,dx = 5x$.',
          '2. **Step 2 — Apply Bounds:** $$\\left[x^3 - 2x^2 + 5x\\right]_{1}^{3}$$',
          '3. **Step 3 — Substitute Upper Limit $x = 3$:** $F(3) = 3^3 - 2(3)^2 + 5(3) = 27 - 18 + 15 = 24$.',
          '4. **Step 4 — Substitute Lower Limit $x = 1$ and Subtract:** $F(1) = 1 - 2 + 5 = 4$, so $24 - 4 = 20$.',
          '',
          '**Final Answer:** $20$',
        ].join('\n')
      : [
          `### ${subject} — ${topic} (Worked Calculus Example)`,
          `**Problem:** Given $y = 2x^3 - 6x + 5$, find $\\frac{dy}{dx}$ and the stationary (turning) points of the curve.`,
          '',
          `$$y = 2x^3 - 6x + 5$$`,
          '',
          `> **Measure Point:** Differentiation power rule: $\\frac{d}{dx}(ax^n) = nax^{n-1}$. Stationary points occur where $\\frac{dy}{dx} = 0$.`,
          '',
          '1. **Step 1 — Differentiate Term-by-Term:** $$\\frac{dy}{dx} = 6x^2 - 6$$',
          '2. **Step 2 — Solve $\\frac{dy}{dx} = 0$:** $6x^2 - 6 = 0 \\implies x^2 = 1 \\implies x = 1 \\text{ or } x = -1$.',
          '3. **Step 3 — Compute $y$-Coordinates:** At $x = 1$, $y = 2(1)^3 - 6(1) + 5 = 1$. At $x = -1$, $y = 2(-1)^3 - 6(-1) + 5 = 9$.',
          '4. **Step 4 — Classify Turning Points:** $\\frac{d^2y}{dx^2} = 12x$, giving a minimum at $(1, 1)$ ($12 > 0$) and a maximum at $(-1, 9)$ ($-12 < 0$).',
          '',
          '**Final Answer:** $\\frac{dy}{dx} = 6x^2 - 6$; minimum at $(1, 1)$ and maximum at $(-1, 9)$.',
        ].join('\n');

    return {
      reply: calcReply,
      topicMemoryUpdate: `Worked calculus problem in ${subject} (${topic}).`,
    };
  }

  const reply = isPidgin
    ? [
        `### ${subject} — ${topic} Solution Guide`,
        `Oya **${studentName}**, make we solve your request: **${input.question.slice(0, 140)}**`,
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
        `### ${subject} — ${topic} Solution Guide`,
        `Here is a structured JAMB UTME solution guide for your request: **${input.question.slice(0, 140)}**`,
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

export function normalizeLiveAiDrillQuestion(
  raw: Partial<LiveAiDrillQuestion> & { id?: string; question: string },
  fallbackSubject = 'General',
  fallbackTopic = 'Core Syllabus',
  fallbackTier: 'twin1' | 'twin2' | 'twin3' = 'twin2'
): LiveAiDrillQuestion {
  const ans = String(raw.answer || 'A').trim().toUpperCase();
  const normalizedAnswer: AnswerLetter =
    ans === 'B' || ans === 'C' || ans === 'D' ? ans : 'A';
  const rawOpts = (raw.options || {}) as Partial<Record<'A' | 'B' | 'C' | 'D' | 'a' | 'b' | 'c' | 'd', string>>;
  const baseExpl = String(
    raw.explanationFull || raw.explanation || raw.explanationShort || 'Review the governing JAMB syllabus concept.'
  ).trim();
  const explanationFull = normalizeAlocMathAndMarkup(baseExpl);
  const explanationShort = normalizeAlocMathAndMarkup(String(raw.explanationShort || baseExpl).trim());
  const explanationPidgin = normalizeAlocMathAndMarkup(String(raw.explanationPidgin || baseExpl).trim());

  return {
    id: String(raw.id || `ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`).trim(),
    subject: String(raw.subject || fallbackSubject).trim() || fallbackSubject,
    topic: String(raw.topic || fallbackTopic).trim() || fallbackTopic,
    subtopic: String(raw.subtopic || raw.topic || fallbackTopic).trim() || fallbackTopic,
    year: typeof raw.year === 'number' && Number.isFinite(raw.year) ? raw.year : new Date().getFullYear(),
    ...(raw.section ? { section: normalizeAlocMathAndMarkup(String(raw.section)) } : {}),
    question: normalizeAlocMathAndMarkup(String(raw.question || '').trim()),
    options: {
      A: normalizeAlocMathAndMarkup(String(rawOpts.A ?? rawOpts.a ?? 'Option A').trim() || 'Option A'),
      B: normalizeAlocMathAndMarkup(String(rawOpts.B ?? rawOpts.b ?? 'Option B').trim() || 'Option B'),
      C: normalizeAlocMathAndMarkup(String(rawOpts.C ?? rawOpts.c ?? 'Option C').trim() || 'Option C'),
      D: normalizeAlocMathAndMarkup(String(rawOpts.D ?? rawOpts.d ?? 'Option D').trim() || 'Option D'),
    },
    answer: normalizedAnswer,
    explanation: explanationFull,
    explanationShort,
    explanationFull,
    explanationPidgin,
    difficulty: raw.difficulty === 'easy' || raw.difficulty === 'hard' ? raw.difficulty : 'medium',
    variant: raw.variant === 'twin1' || raw.variant === 'twin3' ? raw.variant : fallbackTier,
    ...(raw.parentId ? { parentId: raw.parentId } : {}),
    mediaType: raw.mediaType || 'none',
    mediaPayload: raw.mediaPayload ?? null,
  };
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
    const fallback = buildClientVerifiedTwinFallback(payload);
    return {
      ok: true,
      data: {
        ...fallback,
        question: normalizeLiveAiDrillQuestion(
          fallback.question,
          payload.subject,
          payload.topic || 'Core Syllabus',
          payload.targetTier || 'twin2'
        ),
      },
    };
  }
  const liveData = res.data as LiveAiDrillResponse;
  return {
    ok: true,
    data: {
      ...liveData,
      question: normalizeLiveAiDrillQuestion(
        liveData.question,
        payload.subject,
        payload.topic || 'Core Syllabus',
        payload.targetTier || 'twin2'
      ),
    },
  };
}

export async function requestTopicDrillBatch(
  payload: TopicDrillBatchPayload
): Promise<TutorApiResult<TopicDrillBatchResponse>> {
  const count = Math.max(1, Math.min(30, Math.round(payload.count ?? 15)));
  const tier = payload.targetTier || 'twin2';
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
      const data = res.data as TopicDrillBatchResponse;
      return {
        ok: true,
        data: {
          ...data,
          questions: data.questions
            .filter((q) => q && typeof q.question === 'string' && q.question.trim().length > 0)
            .map((q) => normalizeLiveAiDrillQuestion(q, payload.subject, payload.topic, tier)),
        },
      };
    }
  } catch {
    // Fall back safely to local strict topic-matched verified bank items
  }

  const excludeSet = new Set((payload.excludeIds || []).map((id) => id.trim()));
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
 * Phase 9 / Phase F+: Detects when a student asks SABI AI to create questions, quiz them,
 * generate a practice drill, set up a Smart Practice directory, or confirms an AI offer to practice.
 */
export function detectPracticeDirectoryIntent(
  rawPrompt: string,
  recentMessages: Array<{ role?: string; sender?: string; text?: string; content?: string }> = []
): {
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

  const intentResult = classifySabiChatIntent(rawPrompt, recentMessages);

  return {
    wantsPracticeDirectory: intentResult.intent === 'practice_directory',
    requestedCount,
  };
}

/**
 * Phase 9 / Phase F+: Builds a verified Smart Practice Directory deck directly from SABI AI chat
 * grounded in the conversation's inferred subject, canonical topic, and specific concept focus
 * (never defaulting blindly to English Language when the student is discussing Science/Math/etc.).
 */
export async function prepareAssistantPracticeDirectory(params: {
  prompt: string;
  subject: string;
  topic?: string;
  recentMessages?: Array<{
    role?: string;
    sender?: string;
    text?: string;
    content?: string;
    subject?: string;
    topic?: string;
    isAutomatedCoachBriefing?: boolean;
  }>;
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
  const inferred = inferSubjectAndTopicFromConversation({
    selectedSubject: params.subject,
    activeTopic: params.topic,
    prompt: params.prompt,
    recentMessages: params.recentMessages,
    chosenSubjects: params.chosenSubjects,
  });

  const effectiveSubject = inferred.subjectCanonical;
  const inferredTopic = inferred.topicLabel;
  const focusHint = inferred.focusHint;
  const batchTopicLabel =
    focusHint &&
    normalizeTopicToken(focusHint) !== normalizeTopicToken(inferredTopic) &&
    normalizeTopicToken(inferredTopic) !== 'core syllabus'
      ? `${inferredTopic} (${focusHint})`
      : focusHint && normalizeTopicToken(inferredTopic) === 'core syllabus'
      ? focusHint
      : inferredTopic;

  const batchRes = await requestTopicDrillBatch({
    mode: 'assistant',
    subject: effectiveSubject,
    topic: batchTopicLabel,
    count: targetCount,
    language: params.language || 'english',
    aiTune: params.aiTune,
  });

  const batchItems = (batchRes.data?.questions || []).map((q) => {
    const normalized = normalizeLiveAiDrillQuestion(q, effectiveSubject, inferredTopic);
    return {
      id: normalized.id,
      subjectCanonical: normalized.subject,
      subjectLabel: normalized.subject === 'English Language' ? 'English' : normalized.subject,
      topicLabel: normalized.topic || inferredTopic,
      question: normalized.question,
      options: { ...normalized.options },
      answer: normalized.answer,
      explanationShort: normalized.explanationShort,
      explanationFull: normalized.explanationFull,
      explanationPidgin: normalized.explanationPidgin,
      year: normalized.year,
      difficulty: normalized.difficulty,
    };
  });

  const seenIds = new Set(batchItems.map((q) => q.id));
  const localPool = getAllNormalizedClientBankForSubject(effectiveSubject);
  const hintTokens = normalizeTopicToken(focusHint)
    .split(' ')
    .filter((w) => w.length >= 4);

  const matchesFocusHint = (q: (typeof localPool)[number]) => {
    if (hintTokens.length === 0) return false;
    const haystack = normalizeTopicToken(`${q.topicLabel} ${q.question}`);
    return hintTokens.some((tok) => haystack.includes(tok));
  };

  const hintAndTopicMatched = localPool.filter(
    (q) =>
      !seenIds.has(q.id) &&
      matchesFocusHint(q) &&
      (normalizeTopicToken(inferredTopic) === 'core syllabus' ||
        topicsMatch(effectiveSubject, q.topicLabel, inferredTopic, q.question))
  );
  const topicMatched = localPool.filter(
    (q) =>
      !seenIds.has(q.id) &&
      !matchesFocusHint(q) &&
      topicsMatch(effectiveSubject, q.topicLabel, inferredTopic, q.question)
  );
  const hintOnlyMatched = localPool.filter(
    (q) => !seenIds.has(q.id) && matchesFocusHint(q)
  );
  const generalMatched = localPool.filter((q) => !seenIds.has(q.id));

  for (const item of [...hintAndTopicMatched, ...hintOnlyMatched, ...topicMatched, ...generalMatched]) {
    if (batchItems.length >= targetCount) break;
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    batchItems.push({
      id: item.id,
      subjectCanonical: item.subjectCanonical || effectiveSubject,
      subjectLabel:
        (item.subjectCanonical || effectiveSubject) === 'English Language'
          ? 'English'
          : item.subjectCanonical || effectiveSubject,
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
    topicLabel: inferredTopic !== 'Core Syllabus' ? inferredTopic : focusHint || inferredTopic,
    targetCount,
    questions: batchItems.slice(0, targetCount),
  };
}

export type PublicAiProviderId = 'auto' | 'gemini' | 'deepseek' | 'openai' | 'anthropic';

export interface PublicAiModelOption {
  id: string;
  provider: 'gemini' | 'deepseek' | 'openai' | 'anthropic';
  model: string;
  label: string;
  tagline: string;
  configured: boolean;
  isDefault: boolean;
  capabilities: {
    vision: boolean;
    search: boolean;
    streaming: boolean;
    reasoning: boolean;
  };
  supportsAutoVisionOcr: boolean;
}

export interface AiModelsRegistryResponse {
  autoRecommended: {
    id: 'auto';
    provider: 'auto';
    label: string;
    tagline: string;
    activeDefaultProvider: string | null;
    activeDefaultModel: string | null;
  };
  models: PublicAiModelOption[];
  configuredCount: number;
}

export async function fetchAvailableAiModels(): Promise<AiModelsRegistryResponse | null> {
  try {
    const response = await apiFetch('/api/ai/models', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as AiModelsRegistryResponse;
    if (!data || !Array.isArray(data.models)) return null;
    return data;
  } catch {
    return null;
  }
}

export interface SabiAiChatRequestPayload {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  attachments?: AssistantAttachmentPayload[];
  subject?: string;
  topic?: string;
  sessionId?: string;
  language?: TutorLanguage;
  explanationPreference?: 'short' | 'detailed';
  stream?: boolean;
  enableWebSearch?: boolean | 'auto';
  topicMemory?: string;
  chosenSubjects?: string[];
  isAutomatedCoachThread?: boolean;
  masterySummary?: Array<{
    subject: string;
    status?: string;
    attemptedCount?: number;
    accuracyPercent?: number | null;
  }>;
  learnerTelemetry?: Record<string, unknown>;
  requestedProvider?: PublicAiProviderId;
  requestedModel?: string;
}

export interface SabiAiChatResponseData {
  aiAvailable?: boolean;
  reply?: string;
  provider?: string;
  model?: string;
  requestedProvider?: PublicAiProviderId;
  failoverUsed?: boolean;
  visionPreStepProvider?: string;
  simulated?: boolean;
  isFallback?: boolean;
  groundingSources?: AssistantGroundingSource[];
  launcherCards?: AssistantLauncherCard[];
  subject?: string;
  topic?: string;
  topicMemoryUpdate?: string;
  tier?: 'free' | 'paid';
  creditsRemaining?: number;
  dailyUsed?: number;
  dailyLimit?: number;
  error?: string;
  code?: string;
  reason?: string;
}

export interface SabiAiChatResult {
  ok: boolean;
  status: number;
  data: SabiAiChatResponseData | null;
  networkError?: string;
}

export interface ParsedSseEvent {
  event: string;
  data: any;
}

export function parseSseEventBlock(rawBlock: string): ParsedSseEvent | null {
  const lines = rawBlock.split(/\r?\n/);
  let eventName = 'message';
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim() || 'message';
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length === 0) return null;
  const rawData = dataLines.join('\n');
  try {
    return { event: eventName, data: JSON.parse(rawData) };
  } catch {
    return { event: eventName, data: rawData };
  }
}

export async function requestSabiAiChat(
  payload: SabiAiChatRequestPayload,
  callbacks?: {
    onMeta?: (meta: Partial<SabiAiChatResponseData>) => void;
    onDelta?: (delta: string, accumulated: string) => void;
    timeoutMs?: number;
  }
): Promise<SabiAiChatResult> {
  const timeoutMs = Math.max(25000, callbacks?.timeoutMs ?? 40000);
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await apiFetch('/api/ai/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: payload.stream === false ? 'application/json' : 'text/event-stream, application/json',
      },
      body: JSON.stringify({
        ...payload,
        stream: payload.stream !== false,
      }),
      signal: controller?.signal,
    });

    const contentType = (response.headers.get('content-type') || '').toLowerCase();

    if (response.ok && contentType.includes('text/event-stream') && response.body?.getReader) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';
      let metaPayload: Partial<SabiAiChatResponseData> = {};
      let donePayload: SabiAiChatResponseData | null = null;
      let streamErrorPayload: SabiAiChatResponseData | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split(/\r?\n\r?\n/);
        buffer = chunks.pop() || '';

        for (const rawBlock of chunks) {
          const parsed = parseSseEventBlock(rawBlock);
          if (!parsed) continue;
          if (parsed.event === 'meta' && parsed.data && typeof parsed.data === 'object') {
            metaPayload = parsed.data;
            callbacks?.onMeta?.(metaPayload);
          } else if (parsed.event === 'delta') {
            const delta = typeof parsed.data?.delta === 'string' ? parsed.data.delta : '';
            if (delta) {
              accumulated += delta;
              callbacks?.onDelta?.(delta, accumulated);
            }
          } else if (parsed.event === 'done' && parsed.data && typeof parsed.data === 'object') {
            donePayload = parsed.data as SabiAiChatResponseData;
          } else if (parsed.event === 'error' && parsed.data && typeof parsed.data === 'object') {
            streamErrorPayload = parsed.data as SabiAiChatResponseData;
          }
        }
      }

      if (buffer.trim()) {
        const trailing = parseSseEventBlock(buffer);
        if (trailing?.event === 'done' && trailing.data && typeof trailing.data === 'object') {
          donePayload = trailing.data as SabiAiChatResponseData;
        } else if (trailing?.event === 'error' && trailing.data && typeof trailing.data === 'object') {
          streamErrorPayload = trailing.data as SabiAiChatResponseData;
        } else if (trailing?.event === 'delta' && typeof trailing.data?.delta === 'string') {
          accumulated += trailing.data.delta;
          callbacks?.onDelta?.(trailing.data.delta, accumulated);
        }
      }

      if (streamErrorPayload && !donePayload) {
        return {
          ok: false,
          status: 503,
          data: streamErrorPayload,
        };
      }

      const finalData: SabiAiChatResponseData = {
        ...metaPayload,
        ...(donePayload || {}),
        reply: donePayload?.reply || accumulated.trim(),
      };

      return {
        ok: Boolean(finalData.reply && finalData.reply.trim()),
        status: response.status,
        data: finalData,
      };
    }

    const rawText = await response.text().catch(() => '');
    let parsedJson: SabiAiChatResponseData | null = null;
    try {
      parsedJson = rawText ? (JSON.parse(rawText) as SabiAiChatResponseData) : null;
    } catch {
      parsedJson = null;
    }

    return {
      ok: response.ok,
      status: response.status,
      data: parsedJson,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      data: null,
      networkError: err?.message || 'Network request failed',
    };
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}
export interface StudyIllustrationRequestPayload {
  title: string;
  prompt: string;
  subject?: string;
  aspectRatio?: '1:1' | '4:3' | '16:9' | '3:4';
}

export interface StudyIllustrationResponse {
  ok: boolean;
  imageDataUrl?: string;
  mimeType?: string;
  model?: string;
  error?: string;
}

export async function requestStudyIllustration(
  payload: StudyIllustrationRequestPayload
): Promise<StudyIllustrationResponse> {
  try {
    const response = await apiFetch('/api/ai/illustration', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = (await response.json().catch(() => null)) as StudyIllustrationResponse | null;
    if (!response.ok || !data?.imageDataUrl) {
      return {
        ok: false,
        error:
          data?.error ||
          'Illustration generation is currently unavailable. Check GEMINI_API_KEY image quota on the server.',
      };
    }
    return {
      ok: true,
      imageDataUrl: data.imageDataUrl,
      mimeType: data.mimeType || 'image/png',
      model: data.model || 'gemini-3.1-flash-lite-image',
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Network error while generating illustration.',
    };
  }
}
