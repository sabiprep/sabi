import {
  CURATED_STARTER_QUESTIONS,
  getShortSubjectLabel,
} from '../data/curatedStarterQuestions';
import type { QuestionMediaPayload, QuestionMediaType } from '../types';
import {
  loadLastCbtMockResult,
  type CbtMockResult,
  type CustomPracticeConfig,
} from './cbtAndCustomEngine';
import {
  loadLastSmartPracticeResult,
  type PracticeAnswerRecord,
  type PracticeFeedQuestion,
  type SmartPracticePace,
} from './smartPracticeSession';

export type SessionSolutionMode = 'smart' | 'blitz' | 'custom' | 'cbt';
export type SolutionStatusFilter = 'all' | 'missed' | 'correct' | 'unanswered' | 'flagged';

export interface SessionSolutionStepBreakdown {
  conceptPrinciple: string;
  steps: string[];
  whySelectedFailed: string | null;
  examTip: string;
  pidginConceptPrinciple: string;
  pidginSteps: string[];
  pidginWhySelectedFailed: string | null;
  pidginExamTip: string;
}

export interface SessionSolutionItem {
  number: number;
  subjectOrderNumber: number;
  questionId: string;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  year?: number;
  section?: string | null;
  imageUrl?: string | null;
  mediaType?: QuestionMediaType;
  mediaPayload?: QuestionMediaPayload | null;
  appearedYears?: number[];
  question: string;
  options: Record<'A' | 'B' | 'C' | 'D', string>;
  correctOption: 'A' | 'B' | 'C' | 'D';
  selectedOption: 'A' | 'B' | 'C' | 'D' | null;
  isCorrect: boolean;
  isFlagged: boolean;
  elapsedSeconds?: number;
  explanationShort: string;
  explanationFull: string;
  explanationPidgin: string;
  stepByStepBreakdown: SessionSolutionStepBreakdown;
}

export interface SessionSolutionSubjectTab {
  subjectCanonical: string;
  subjectLabel: string;
  total: number;
  correct: number;
  missed: number;
  unanswered: number;
}

export interface SessionSolutionRecord {
  sessionId: string;
  mode: SessionSolutionMode;
  title: string;
  completedAt: string;
  durationMinutes: number;
  totalQuestions: number;
  correctCount: number;
  missedCount: number;
  unansweredCount: number;
  flaggedCount: number;
  accuracyPercent: number;
  scaledUtme400?: number;
  subjectTabs: SessionSolutionSubjectTab[];
  items: SessionSolutionItem[];
}

const SESSION_SOLUTIONS_STORAGE_KEY = 'sabi_session_solutions_v1';
const MAX_STORED_SOLUTION_SESSIONS = 15;

function splitExplanationIntoSentences(rawText: string): string[] {
  const cleaned = (rawText || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const rawParts = cleaned
    .split(/(?<=[.!?])\s+(?=[A-Z0-9$(\["'])/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawParts.length >= 2) {
    return rawParts;
  }
  const clauseParts = cleaned
    .split(/;\s+|\s+—\s+|\s+-\s+(?=[A-Z0-9])/)
    .map((s) => s.trim())
    .filter(Boolean);
  return clauseParts.length >= 2 ? clauseParts : [cleaned];
}

/**
 * Generates a deterministic, structured multi-step JAMB solution breakdown
 * in both Standard English and Naija Pidgin for any practice/custom/CBT question.
 */
export function buildStructuredStepByStepSolution(params: {
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  question: string;
  options: Record<'A' | 'B' | 'C' | 'D', string>;
  correctOption: 'A' | 'B' | 'C' | 'D';
  selectedOption: 'A' | 'B' | 'C' | 'D' | null;
  explanationShort?: string;
  explanationFull?: string;
  explanationPidgin?: string;
}): SessionSolutionStepBreakdown {
  const {
    subjectLabel,
    topicLabel,
    options,
    correctOption,
    selectedOption,
    explanationShort,
    explanationFull,
    explanationPidgin,
  } = params;

  const correctText = options[correctOption] || `Option ${correctOption}`;
  const selectedText = selectedOption ? options[selectedOption] || `Option ${selectedOption}` : null;
  const fullEng = (explanationFull || explanationShort || '').trim();
  const fullPidgin = (explanationPidgin || explanationFull || explanationShort || '').trim();

  const engSentences = splitExplanationIntoSentences(fullEng);
  const pidginSentences = splitExplanationIntoSentences(fullPidgin);

  const conceptPrinciple =
    explanationShort && explanationShort.trim().length > 12 && explanationShort.trim() !== fullEng
      ? explanationShort.trim()
      : `Core JAMB ${subjectLabel} rule in ${topicLabel}: identify the governing syllabus definition, formula, or contextual clue before comparing options.`;

  const steps: string[] = [];
  steps.push(
    `Identify what the question tests under ${subjectLabel} (${topicLabel}) and note the key condition or given values in the stem.`
  );
  if (engSentences.length > 0) {
    for (const sentence of engSentences.slice(0, 3)) {
      steps.push(sentence);
    }
  } else {
    steps.push(
      `Apply the ${topicLabel} principle directly to evaluate each of the four choices (A–D).`
    );
  }
  steps.push(
    `Confirm Option ${correctOption} (${correctText}) as the verified answer that satisfies every requirement of the question.`
  );

  let whySelectedFailed: string | null = null;
  if (selectedOption && selectedOption !== correctOption) {
    whySelectedFailed = `You chose Option ${selectedOption} (${selectedText}), which is a classic JAMB distractor for ${topicLabel}. It misses the exact condition satisfied by Option ${correctOption} (${correctText}).`;
  } else if (!selectedOption) {
    whySelectedFailed = `You left this question unanswered. On JAMB UTME there is no negative marking — eliminate obvious distractors and lock in the best option (${correctOption}: ${correctText}).`;
  }

  const examTip = `JAMB Speed Tip (${subjectLabel} · ${topicLabel}): Spot the keyword or unit in the stem first, test it against Option ${correctOption} (${correctText}), and avoid rushing into partial-match traps.`;

  const pidginConceptPrinciple = `Main JAMB ${subjectLabel} rule for ${topicLabel}: catch the main formula or rule wey the question dey test first before you pick option.`;
  const pidginSteps: string[] = [
    `Check wetin the question dey ask inside ${subjectLabel} (${topicLabel}) and mark the key clue for the question stem.`,
    ...(pidginSentences.length > 0
      ? pidginSentences.slice(0, 3)
      : [`Use the ${topicLabel} rule test Option A, B, C, and D one by one.`]),
    `Conclude say Option ${correctOption} (${correctText}) na the correct answer wey match the rule 100%.`,
  ];

  let pidginWhySelectedFailed: string | null = null;
  if (selectedOption && selectedOption !== correctOption) {
    pidginWhySelectedFailed = `You pick Option ${selectedOption} (${selectedText}) — na sharp JAMB trap for ${topicLabel}. Compare am with Option ${correctOption} (${correctText}) so the difference go clear well.`;
  } else if (!selectedOption) {
    pidginWhySelectedFailed = `You skip this question. Remember say JAMB no dey minus mark for wrong answer — next time comot two wrong options make you pick Option ${correctOption} (${correctText}).`;
  }

  const pidginExamTip = `JAMB Sharp Tip (${topicLabel}): Shine eye for the keyword or sign inside the question make JAMB trap option no catch you.`;

  return {
    conceptPrinciple,
    steps,
    whySelectedFailed,
    examTip,
    pidginConceptPrinciple,
    pidginSteps,
    pidginWhySelectedFailed,
    pidginExamTip,
  };
}

export function buildSubjectTabsForItems(
  items: SessionSolutionItem[]
): SessionSolutionSubjectTab[] {
  const map = new Map<string, SessionSolutionSubjectTab>();
  for (const item of items) {
    const existing = map.get(item.subjectCanonical);
    const isUnanswered = item.selectedOption === null;
    if (existing) {
      existing.total += 1;
      if (item.isCorrect) existing.correct += 1;
      else if (isUnanswered) existing.unanswered += 1;
      else existing.missed += 1;
    } else {
      map.set(item.subjectCanonical, {
        subjectCanonical: item.subjectCanonical,
        subjectLabel: item.subjectLabel || getShortSubjectLabel(item.subjectCanonical),
        total: 1,
        correct: item.isCorrect ? 1 : 0,
        missed: !item.isCorrect && !isUnanswered ? 1 : 0,
        unanswered: isUnanswered ? 1 : 0,
      });
    }
  }
  return Array.from(map.values());
}

let memorySessionRecords: SessionSolutionRecord[] = [];

function getStorageSafe(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      return localStorage;
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

export function clearSessionSolutionRecords(): void {
  memorySessionRecords = [];
  const storage = getStorageSafe();
  if (storage) {
    try {
      storage.removeItem(SESSION_SOLUTIONS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export function loadSessionSolutionRecords(): SessionSolutionRecord[] {
  const storage = getStorageSafe();
  if (!storage) {
    return [...memorySessionRecords];
  }
  try {
    const raw = storage.getItem(SESSION_SOLUTIONS_STORAGE_KEY);
    if (!raw) return [...memorySessionRecords];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...memorySessionRecords];
    const valid = parsed.filter(
      (item): item is SessionSolutionRecord =>
        Boolean(item && typeof item.sessionId === 'string' && Array.isArray(item.items))
    );
    memorySessionRecords = valid;
    return valid;
  } catch {
    return [...memorySessionRecords];
  }
}

export function saveSessionSolutionRecord(record: SessionSolutionRecord): SessionSolutionRecord {
  const current = loadSessionSolutionRecords().filter(
    (r) => r.sessionId !== record.sessionId
  );
  const next = [record, ...current].slice(0, MAX_STORED_SOLUTION_SESSIONS);
  memorySessionRecords = next;
  const storage = getStorageSafe();
  if (storage) {
    try {
      storage.setItem(SESSION_SOLUTIONS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return record;
}

/**
 * Records a completed Smart Practice or Blitz session into the unified Solutions Store.
 */
export function recordSmartPracticeSolutions(params: {
  sessionId?: string;
  pace: SmartPracticePace;
  deck: PracticeFeedQuestion[];
  records: PracticeAnswerRecord[];
  durationMinutes: number;
  completedAt?: string;
}): SessionSolutionRecord {
  const { pace, deck, records, durationMinutes } = params;
  const completedAt = params.completedAt || new Date().toISOString();
  const mode: SessionSolutionMode = pace === 'blitz' ? 'blitz' : 'smart';
  const sessionId = params.sessionId || `${mode}-${Date.now()}`;

  const deckMap = new Map<string, PracticeFeedQuestion>();
  for (const q of deck) {
    deckMap.set(q.id, q);
  }

  const subjectCounts = new Map<string, number>();
  const sourceRecords: {
    question: PracticeFeedQuestion;
    selectedOption: 'A' | 'B' | 'C' | 'D' | null;
    isCorrect: boolean;
    elapsedSeconds?: number;
  }[] = [];

  if (records.length > 0) {
    for (let i = 0; i < records.length; i += 1) {
      const rec = records[i];
      const matched = deckMap.get(rec.questionId) || deck[i] || deck[0];
      if (!matched) continue;
      sourceRecords.push({
        question: matched,
        selectedOption: rec.selectedOption,
        isCorrect: rec.isCorrect,
        elapsedSeconds: rec.elapsedSeconds,
      });
    }
  } else {
    for (const q of deck.slice(0, 10)) {
      sourceRecords.push({
        question: q,
        selectedOption: null,
        isCorrect: false,
      });
    }
  }

  const items: SessionSolutionItem[] = sourceRecords.map((entry, idx) => {
    const q = entry.question;
    const nextSubjOrder = (subjectCounts.get(q.subjectCanonical) || 0) + 1;
    subjectCounts.set(q.subjectCanonical, nextSubjOrder);

    return {
      number: idx + 1,
      subjectOrderNumber: nextSubjOrder,
      questionId: q.id,
      subjectCanonical: q.subjectCanonical,
      subjectLabel: q.subjectLabel || getShortSubjectLabel(q.subjectCanonical),
      topicLabel: q.topicLabel || 'Core Syllabus',
      year: q.year,
      section: q.section || null,
      imageUrl: q.imageUrl || null,
      mediaType: q.mediaType || (q.imageUrl ? 'image' : 'none'),
      mediaPayload: q.mediaPayload || null,
      appearedYears: q.appearedYears,
      question: q.question,
      options: q.options,
      correctOption: q.answer,
      selectedOption: entry.selectedOption,
      isCorrect: entry.isCorrect,
      isFlagged: false,
      elapsedSeconds: entry.elapsedSeconds,
      explanationShort: q.explanationShort,
      explanationFull: q.explanationFull || q.explanationShort,
      explanationPidgin: q.explanationPidgin || q.explanationFull || q.explanationShort,
      stepByStepBreakdown: buildStructuredStepByStepSolution({
        subjectCanonical: q.subjectCanonical,
        subjectLabel: q.subjectLabel || getShortSubjectLabel(q.subjectCanonical),
        topicLabel: q.topicLabel || 'Core Syllabus',
        question: q.question,
        options: q.options,
        correctOption: q.answer,
        selectedOption: entry.selectedOption,
        explanationShort: q.explanationShort,
        explanationFull: q.explanationFull,
        explanationPidgin: q.explanationPidgin,
      }),
    };
  });

  const subjectTabs = buildSubjectTabsForItems(items);
  const totalQuestions = items.length;
  const correctCount = items.filter((i) => i.isCorrect).length;
  const unansweredCount = items.filter((i) => i.selectedOption === null).length;
  const missedCount = totalQuestions - correctCount - unansweredCount;
  const accuracyPercent =
    totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  const subjectSummary = subjectTabs.map((s) => s.subjectLabel).join(' · ');
  const title =
    pace === 'blitz'
      ? `Blitz Speed Drill (${subjectSummary || 'Mixed'})`
      : `Smart Practice (${subjectSummary || 'Mixed'})`;

  const record: SessionSolutionRecord = {
    sessionId,
    mode,
    title,
    completedAt,
    durationMinutes: Math.max(1, durationMinutes),
    totalQuestions,
    correctCount,
    missedCount,
    unansweredCount,
    flaggedCount: 0,
    accuracyPercent,
    subjectTabs,
    items,
  };

  return saveSessionSolutionRecord(record);
}

/**
 * Records a completed Custom Practice session into the unified Solutions Store.
 */
export function recordCustomPracticeSolutions(params: {
  sessionId?: string;
  config: CustomPracticeConfig;
  deck: PracticeFeedQuestion[];
  answers: Record<number, 'A' | 'B' | 'C' | 'D'>;
  durationSeconds: number;
  completedAt?: string;
}): SessionSolutionRecord {
  const { config, deck, answers, durationSeconds } = params;
  const completedAt = params.completedAt || new Date().toISOString();
  const sessionId = params.sessionId || `custom-${Date.now()}`;
  const subjectCounts = new Map<string, number>();

  const perQuestionSec = Math.max(
    4,
    Math.round(durationSeconds / Math.max(1, Object.keys(answers).length))
  );

  const items: SessionSolutionItem[] = deck.map((q, idx) => {
    const selectedOption = answers[idx] ?? null;
    const isCorrect = selectedOption !== null && selectedOption === q.answer;
    const nextSubjOrder = (subjectCounts.get(q.subjectCanonical) || 0) + 1;
    subjectCounts.set(q.subjectCanonical, nextSubjOrder);

    return {
      number: idx + 1,
      subjectOrderNumber: nextSubjOrder,
      questionId: q.id,
      subjectCanonical: q.subjectCanonical,
      subjectLabel: q.subjectLabel || getShortSubjectLabel(q.subjectCanonical),
      topicLabel: q.topicLabel || 'Core Syllabus',
      year: q.year,
      section: q.section || null,
      imageUrl: q.imageUrl || null,
      mediaType: q.mediaType || (q.imageUrl ? 'image' : 'none'),
      mediaPayload: q.mediaPayload || null,
      appearedYears: q.appearedYears,
      question: q.question,
      options: q.options,
      correctOption: q.answer,
      selectedOption,
      isCorrect,
      isFlagged: false,
      elapsedSeconds: selectedOption ? perQuestionSec : undefined,
      explanationShort: q.explanationShort,
      explanationFull: q.explanationFull || q.explanationShort,
      explanationPidgin: q.explanationPidgin || q.explanationFull || q.explanationShort,
      stepByStepBreakdown: buildStructuredStepByStepSolution({
        subjectCanonical: q.subjectCanonical,
        subjectLabel: q.subjectLabel || getShortSubjectLabel(q.subjectCanonical),
        topicLabel: q.topicLabel || 'Core Syllabus',
        question: q.question,
        options: q.options,
        correctOption: q.answer,
        selectedOption,
        explanationShort: q.explanationShort,
        explanationFull: q.explanationFull,
        explanationPidgin: q.explanationPidgin,
      }),
    };
  });

  const subjectTabs = buildSubjectTabsForItems(items);
  const totalQuestions = items.length;
  const correctCount = items.filter((i) => i.isCorrect).length;
  const unansweredCount = items.filter((i) => i.selectedOption === null).length;
  const missedCount = totalQuestions - correctCount - unansweredCount;
  const accuracyPercent =
    totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  const title = config.onlyMistakesOrSaved
    ? 'Custom Practice · Mistakes & Saved Drill'
    : `Custom Practice · ${subjectTabs.map((s) => s.subjectLabel).join(' · ') || 'Custom Set'}`;

  const record: SessionSolutionRecord = {
    sessionId,
    mode: 'custom',
    title,
    completedAt,
    durationMinutes: Math.max(1, Math.round(durationSeconds / 60)),
    totalQuestions,
    correctCount,
    missedCount,
    unansweredCount,
    flaggedCount: 0,
    accuracyPercent,
    subjectTabs,
    items,
  };

  return saveSessionSolutionRecord(record);
}

/**
 * Converts and persists a graded `CbtMockResult` into the unified Solutions Store.
 */
export function recordCbtResultSolutions(cbtResult: CbtMockResult): SessionSolutionRecord {
  const sessionId = cbtResult.id.startsWith('cbt-') ? cbtResult.id : `cbt-${cbtResult.id}`;
  const subjectCounts = new Map<string, number>();

  const items: SessionSolutionItem[] = cbtResult.reviewItems.map((rev, idx) => {
    const q = rev.question;
    const nextSubjOrder = (subjectCounts.get(q.subjectCanonical) || 0) + 1;
    subjectCounts.set(q.subjectCanonical, nextSubjOrder);

    return {
      number: idx + 1,
      subjectOrderNumber: nextSubjOrder,
      questionId: q.id,
      subjectCanonical: q.subjectCanonical,
      subjectLabel: q.subjectLabel || getShortSubjectLabel(q.subjectCanonical),
      topicLabel: q.topicLabel || 'Core Syllabus',
      year: q.year,
      section: q.section || null,
      imageUrl: q.imageUrl || null,
      mediaType: q.mediaType || (q.imageUrl ? 'image' : 'none'),
      mediaPayload: q.mediaPayload || null,
      appearedYears: q.appearedYears,
      question: q.question,
      options: q.options,
      correctOption: q.answer,
      selectedOption: rev.selectedOption,
      isCorrect: rev.isCorrect,
      isFlagged: rev.isFlagged,
      explanationShort: q.explanationShort,
      explanationFull: q.explanationFull || q.explanationShort,
      explanationPidgin: q.explanationPidgin || q.explanationFull || q.explanationShort,
      stepByStepBreakdown: buildStructuredStepByStepSolution({
        subjectCanonical: q.subjectCanonical,
        subjectLabel: q.subjectLabel || getShortSubjectLabel(q.subjectCanonical),
        topicLabel: q.topicLabel || 'Core Syllabus',
        question: q.question,
        options: q.options,
        correctOption: q.answer,
        selectedOption: rev.selectedOption,
        explanationShort: q.explanationShort,
        explanationFull: q.explanationFull,
        explanationPidgin: q.explanationPidgin,
      }),
    };
  });

  const subjectTabs = buildSubjectTabsForItems(items);
  const totalQuestions = items.length;
  const correctCount = items.filter((i) => i.isCorrect).length;
  const unansweredCount = items.filter((i) => i.selectedOption === null).length;
  const missedCount = totalQuestions - correctCount - unansweredCount;
  const flaggedCount = items.filter((i) => i.isFlagged).length;

  const record: SessionSolutionRecord = {
    sessionId,
    mode: 'cbt',
    title: cbtResult.title || 'CBT Exam Simulator',
    completedAt: cbtResult.completedAt,
    durationMinutes: Math.max(1, Math.round(cbtResult.durationUsedSeconds / 60)),
    totalQuestions,
    correctCount,
    missedCount,
    unansweredCount,
    flaggedCount,
    accuracyPercent: cbtResult.accuracyPercent,
    scaledUtme400: cbtResult.scaledUtme400,
    subjectTabs,
    items,
  };

  return saveSessionSolutionRecord(record);
}

/**
 * Resolves the requested `SessionSolutionRecord` by `sessionId` or `mode`.
 * If the user opens `/solutions` before running a new session after the Stage 2 upgrade,
 * it automatically bridges any saved CBT result, Mistakes Vault, or starter questions
 * so `/solutions` always works immediately with real JAMB worked solutions.
 */
export function resolveActiveSessionSolutionRecord(options?: {
  sessionId?: string | null;
  mode?: SessionSolutionMode | null;
}): {
  activeRecord: SessionSolutionRecord;
  allRecords: SessionSolutionRecord[];
} {
  let allRecords = loadSessionSolutionRecords();

  // Bridge existing saved CBT result if not yet present in `allRecords`
  const lastCbt = loadLastCbtMockResult();
  if (lastCbt && lastCbt.reviewItems?.length > 0) {
    const cbtId = lastCbt.id.startsWith('cbt-') ? lastCbt.id : `cbt-${lastCbt.id}`;
    if (!allRecords.some((r) => r.sessionId === cbtId)) {
      recordCbtResultSolutions(lastCbt);
      allRecords = loadSessionSolutionRecords();
    }
  }

  if (options?.sessionId) {
    const byId = allRecords.find((r) => r.sessionId === options.sessionId);
    if (byId) {
      return { activeRecord: byId, allRecords };
    }
  }

  if (options?.mode) {
    const byMode = allRecords.find((r) => r.mode === options.mode);
    if (byMode) {
      return { activeRecord: byMode, allRecords };
    }
  }

  if (allRecords.length > 0) {
    return { activeRecord: allRecords[0], allRecords };
  }

  // Synthesize a starter solution walkthrough from the student's last Smart Practice result or starter pool
  const lastSmart = loadLastSmartPracticeResult('Scholar');
  const starterPool = CURATED_STARTER_QUESTIONS.slice(0, 12);
  const syntheticRecords: PracticeAnswerRecord[] = starterPool.map((q, idx) => {
    const isRight = idx % 3 !== 1;
    const wrongKey = (['A', 'B', 'C', 'D'] as const).find((k) => k !== q.answer) || 'A';
    return {
      questionId: q.id,
      subjectCanonical: q.subjectCanonical,
      subjectLabel: q.subjectLabel,
      topicLabel: q.topicLabel,
      selectedOption: isRight ? q.answer : wrongKey,
      isCorrect: isRight,
      xpEarned: isRight ? 10 : 0,
      elapsedSeconds: 18,
    };
  });

  const fallbackRecord = recordSmartPracticeSolutions({
    sessionId: 'smart-starter-walkthrough',
    pace: lastSmart.pace || 'guided',
    deck: starterPool,
    records: syntheticRecords,
    durationMinutes: lastSmart.durationMinutes || 5,
    completedAt: lastSmart.completedAt,
  });

  return {
    activeRecord: fallbackRecord,
    allRecords: [fallbackRecord],
  };
}
