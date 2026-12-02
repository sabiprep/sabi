import { apiPostJson } from './apiClient';

/**
 * SABI Stage 5: Client helper for Live AI Tutor & Exam Coach endpoints (`/api/ai/tutor/*`)
 *
 * - Communicates strictly with SABI's server-side proxy routes (zero API keys on client).
 * - Handles auth/unavailable states gracefully so learners always get honest feedback.
 */

export type TutorLanguage = 'english' | 'pidgin' | 'mixed';
export type AnswerLetter = 'A' | 'B' | 'C' | 'D';

export interface SocraticHintPayload {
  mode: 'smart' | 'custom';
  subject: string;
  topic?: string;
  section?: string | null;
  question: string;
  options: Record<AnswerLetter, string>;
  language?: TutorLanguage;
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

function mapTutorError(result: { status: number; data?: any }): {
  ok: false;
  code: 'auth' | 'unavailable' | 'rate_limited' | 'error';
  message: string;
} {
  const serverMsg = typeof result.data?.error === 'string' ? result.data.error.trim() : '';
  if (result.status === 401) {
    return {
      ok: false,
      code: 'auth',
      message: 'Sign in to your SABI account to unlock live SABI AI tutoring.',
    };
  }
  if (result.status === 429) {
    return {
      ok: false,
      code: 'rate_limited',
      message:
        serverMsg ||
        'SABI AI Tutor is busy right now. Wait a few seconds and tap again.',
    };
  }
  if (result.status === 503 || result.data?.code === 'AI_UNAVAILABLE') {
    return {
      ok: false,
      code: 'unavailable',
      message:
        'Live SABI AI Tutor is currently paused until the server AI key is connected. You can still read the worked solution below.',
    };
  }
  return {
    ok: false,
    code: 'error',
    message:
      serverMsg || 'Could not reach SABI AI Tutor right now. Please try again in a moment.',
  };
}

export async function requestSocraticHint(
  payload: SocraticHintPayload
): Promise<TutorApiResult<SocraticHintResponse>> {
  const res = await apiPostJson('/api/ai/tutor/hint', payload);
  if (!res.ok || !res.data?.hint) {
    return mapTutorError(res);
  }
  return { ok: true, data: res.data as SocraticHintResponse };
}

export async function requestAnswerDiagnosis(
  payload: AnswerDiagnosisPayload
): Promise<TutorApiResult<AnswerDiagnosisResponse>> {
  const res = await apiPostJson('/api/ai/tutor/diagnose', payload);
  if (!res.ok || !res.data?.stepByStep) {
    return mapTutorError(res);
  }
  return { ok: true, data: res.data as AnswerDiagnosisResponse };
}

export async function requestStudyPlanCoach(
  payload: StudyPlanCoachPayload
): Promise<TutorApiResult<StudyPlanCoachResponse>> {
  const res = await apiPostJson('/api/ai/tutor/study-plan', payload);
  if (!res.ok || !res.data?.coachSummary) {
    return mapTutorError(res);
  }
  return { ok: true, data: res.data as StudyPlanCoachResponse };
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
