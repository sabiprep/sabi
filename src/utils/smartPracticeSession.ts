import { getClientSeedQuestions } from '../data/clientQuestionBank';
import {
  CURATED_STARTER_QUESTIONS,
  getCuratedStarterQuestions,
  getShortSubjectLabel,
} from '../data/curatedStarterQuestions';
import type {
  Question,
  QuestionMediaPayload,
  QuestionMediaType,
  QuestionVariantType,
} from '../types';
import { isQuestionMissingRequiredMedia } from '../components/common/QuestionContentRenderer';
import {
  getRecentSeenQuestionIds,
  getSeenQuestionMemory,
  isQuestionSeen,
  rankAdaptiveCandidates,
  resolveAdaptiveTargetTier,
  type AdaptiveTwinTier,
} from './adaptiveTwinEngine';
import { getRealUserProgress, recordSessionDurationBonus } from './userProgressStore';
import {
  getDailyFailureDrillPlan,
  type DailyFailureDrillPlan,
} from './dailyFailurePlan';
import {
  getSubjectAllocationWeight,
  loadPracticeAiConfig,
  type SabiPracticeAiConfig,
} from './sabiAiPracticeConfig';
import { resolveCanonicalTopic, topicsMatch } from './topicAliasMapper';
import { normalizeAlocMathAndMarkup } from './mathNormalization';
import {
  getActiveStorageUserId,
  readScopedItem,
  removeScopedItem,
  writeScopedItem,
} from './accountStorage';

export { getRecentSeenQuestionIds };

export { getCuratedStarterQuestions, getShortSubjectLabel, getDailyFailureDrillPlan };
export type { DailyFailureDrillPlan };

export type SmartPracticePace = 'blitz' | 'guided';
export type PracticeScope = 'merged' | 'single';
export type PracticeDeckMode = 'standard' | 'daily-failure';
export type TopicDrillQuestionCount = 15 | 20 | 30;

export function normalizeTopicDrillCount(
  raw: string | number | null | undefined,
  fallback: TopicDrillQuestionCount = 15
): TopicDrillQuestionCount {
  const num = Number(raw);
  if (num === 20) return 20;
  if (num === 30) return 30;
  if (num === 15) return 15;
  return fallback;
}

/**
 * Resolves Smart Practice scope automatically from the student's actual launch intent:
 * - Tapping any specific topic, weak-topic drill, daily failure plan, or single subject locks to `single`.
 * - Multi-subject (`merged`) activates ONLY when explicitly requested or when 2-4 subjects are
 *   selected without a single-topic/single-subject lock.
 */
export function resolveActivityDrivenScope(params: {
  explicitScope?: string | null;
  topic?: string | null;
  topicLock?: boolean;
  mode?: PracticeDeckMode;
  selectedSubjectsCount?: number;
}): PracticeScope {
  if (params.explicitScope === 'single') return 'single';
  if (params.topicLock || Boolean(params.topic && params.topic.trim())) return 'single';
  if (params.mode === 'daily-failure' && params.explicitScope !== 'merged') return 'single';
  if (typeof params.selectedSubjectsCount === 'number' && params.selectedSubjectsCount === 1) {
    return 'single';
  }
  if (params.explicitScope === 'merged') return 'merged';
  if (typeof params.selectedSubjectsCount === 'number' && params.selectedSubjectsCount >= 2) {
    return 'merged';
  }
  return 'single';
}

export interface PracticeFeedQuestion {
  id: string;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  section?: string | null;
  passageGroupId?: string | null;
  imageUrl?: string | null;
  mediaType?: QuestionMediaType;
  mediaPayload?: QuestionMediaPayload | null;
  year?: number;
  difficulty?: 'easy' | 'medium' | 'hard';
  variant?: QuestionVariantType;
  parentQuestionId?: string | null;
  contentHash?: string | null;
  appearedYears?: number[];
  question: string;
  options: Record<'A' | 'B' | 'C' | 'D', string>;
  answer: 'A' | 'B' | 'C' | 'D';
  explanationShort: string;
  explanationFull: string;
  explanationPidgin: string;
}

/**
 * Sanitizes an internal return route (e.g. `/assistant`, `/practice`, `/home`)
 * so external URLs or protocol-relative redirects cannot hijack back navigation.
 */
export function sanitizeReturnToRoute(
  raw: string | null | undefined,
  fallback = '/home'
): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return fallback;
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  if (/^\/[a-z]+:/i.test(trimmed)) return fallback;
  return trimmed;
}

/**
 * Normalizes AI-generated or live-fetched questions into consistent KaTeX-safe
 * Smart Practice cards with guaranteed options A-D and valid uppercase answer keys.
 */
export function normalizePracticeFeedQuestion(
  input: Omit<Partial<PracticeFeedQuestion>, 'options' | 'answer'> & {
    id: string;
    question: string;
    options?: Partial<Record<'A' | 'B' | 'C' | 'D' | 'a' | 'b' | 'c' | 'd', string>>;
    answer?: string;
    explanation?: string;
  }
): PracticeFeedQuestion {
  const rawAnswer = String(input.answer || 'A').trim().toUpperCase();
  const normalizedAnswer: 'A' | 'B' | 'C' | 'D' =
    rawAnswer === 'B' || rawAnswer === 'C' || rawAnswer === 'D' ? rawAnswer : 'A';
  const rawOpts: Partial<Record<'A' | 'B' | 'C' | 'D' | 'a' | 'b' | 'c' | 'd', string>> =
    input.options || {};
  const optA = normalizeAlocMathAndMarkup(String(rawOpts.A ?? rawOpts.a ?? 'Option A').trim() || 'Option A');
  const optB = normalizeAlocMathAndMarkup(String(rawOpts.B ?? rawOpts.b ?? 'Option B').trim() || 'Option B');
  const optC = normalizeAlocMathAndMarkup(String(rawOpts.C ?? rawOpts.c ?? 'Option C').trim() || 'Option C');
  const optD = normalizeAlocMathAndMarkup(String(rawOpts.D ?? rawOpts.d ?? 'Option D').trim() || 'Option D');
  const subjectCanonical = String(input.subjectCanonical || 'General').trim() || 'General';
  const subjectLabel = String(input.subjectLabel || getShortSubjectLabel(subjectCanonical)).trim();
  const topicLabel = String(input.topicLabel || 'Core Syllabus').trim() || 'Core Syllabus';
  const baseExpl = String(
    input.explanationFull || input.explanation || input.explanationShort || 'Review the governing JAMB concept.'
  ).trim();
  const explanationFull = normalizeAlocMathAndMarkup(baseExpl);
  const explanationShort = normalizeAlocMathAndMarkup(
    String(input.explanationShort || baseExpl).trim()
  );
  const explanationPidgin = normalizeAlocMathAndMarkup(
    String(input.explanationPidgin || baseExpl).trim()
  );

  return {
    id: String(input.id || `q-${Date.now()}`).trim(),
    subjectCanonical,
    subjectLabel,
    topicLabel,
    section: input.section ? normalizeAlocMathAndMarkup(String(input.section)) : null,
    passageGroupId: input.passageGroupId ?? null,
    imageUrl: input.imageUrl ?? null,
    mediaType: input.mediaType || (input.imageUrl ? 'image' : 'none'),
    mediaPayload: input.mediaPayload ?? null,
    year: input.year,
    difficulty: input.difficulty,
    variant: input.variant,
    parentQuestionId: input.parentQuestionId ?? null,
    contentHash: input.contentHash ?? null,
    appearedYears: input.appearedYears,
    question: normalizeAlocMathAndMarkup(String(input.question || '').trim()),
    options: {
      A: optA,
      B: optB,
      C: optC,
      D: optD,
    },
    answer: normalizedAnswer,
    explanationShort,
    explanationFull,
    explanationPidgin,
  };
}

export interface PracticeAnswerRecord {
  questionId: string;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  selectedOption: 'A' | 'B' | 'C' | 'D';
  isCorrect: boolean;
  xpEarned: number;
  elapsedSeconds: number;
}

export interface TopicBreakdownRow {
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  correct: number;
  total: number;
  accuracy: number;
}

export interface SmartPracticeSessionResult {
  pace: SmartPracticePace;
  firstName: string;
  durationMinutes: number;
  totalQuestions: number;
  correctCount: number;
  accuracyPercent: number;
  totalXp: number;
  bestStreak: number;
  subjectsCount: number;
  topics: TopicBreakdownRow[];
  coachMessage: string;
  nextBestStep: {
    subjectCanonical: string;
    subjectLabel: string;
    topicLabel: string;
    estimatedMinutes: number;
  };
  completedAt: string;
}

const LAST_RESULT_STORAGE_KEY = 'sabi_last_smart_practice_result_v1';
const SAVED_QUESTIONS_STORAGE_KEY = 'sabi_saved_question_ids_v1';
const MISTAKES_VAULT_KEY = 'sabi_mistakes_vault_v1';
const PRACTICE_SCOPE_PREF_KEY = 'sabi_practice_scope_pref_v1';
const PRACTICE_SELECTED_SUBJECTS_PREF_KEY = 'sabi_practice_selected_subjects_v1';

let memorySelectedPracticeSubjects: string[] | null = null;
let memorySelectedPracticeSubjectsOwner: string | null = null;

export function resetInMemorySmartPracticeCaches(): void {
  memorySelectedPracticeSubjects = null;
  memorySelectedPracticeSubjectsOwner = null;
  memoryActiveSmartPracticeSession = null;
  memoryActiveSessionOwner = null;
  memoryAiPreparedDirectory = null;
  memoryAiPreparedDirectoryOwner = null;
  if (pendingActiveSessionTimer !== null) {
    clearTimeout(pendingActiveSessionTimer);
    pendingActiveSessionTimer = null;
  }
}

export function loadSavedPracticeSubjects(
  availableSubjects: string[],
  fallbackFocus?: string
): string[] {
  const validAvailable =
    availableSubjects.length > 0
      ? availableSubjects
      : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

  const currentUserId = getActiveStorageUserId();
  let rawList: string[] | null =
    memorySelectedPracticeSubjectsOwner === currentUserId ? memorySelectedPracticeSubjects : null;
  const raw = readScopedItem(PRACTICE_SELECTED_SUBJECTS_PREF_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        rawList = parsed.filter((s): s is string => typeof s === 'string');
      }
    } catch {
      // ignore
    }
  }

  if (rawList && rawList.length > 0) {
    const matched = rawList.filter((item) =>
      validAvailable.some((avail) => avail.toLowerCase() === item.toLowerCase())
    );
    if (matched.length > 0) {
      return Array.from(new Set(matched));
    }
  }

  if (
    fallbackFocus &&
    validAvailable.some((avail) => avail.toLowerCase() === fallbackFocus.toLowerCase())
  ) {
    const matchedFocus =
      validAvailable.find((avail) => avail.toLowerCase() === fallbackFocus.toLowerCase())!;
    return [
      matchedFocus,
      ...validAvailable.filter((s) => s.toLowerCase() !== matchedFocus.toLowerCase()),
    ];
  }

  return [...validAvailable];
}

export function savePracticeSubjectsPref(selectedSubjects: string[]): void {
  const cleaned = Array.from(
    new Set(selectedSubjects.map((s) => s.trim()).filter(Boolean))
  );
  if (cleaned.length === 0) return;
  memorySelectedPracticeSubjects = cleaned;
  memorySelectedPracticeSubjectsOwner = getActiveStorageUserId();
  writeScopedItem(PRACTICE_SELECTED_SUBJECTS_PREF_KEY, JSON.stringify(cleaned));
}

/**
 * Toggles a subject in the Smart Practice subject selection array (1, 2, 3, or 4 subjects).
 * Guarantees at least 1 subject remains selected at all times.
 */
export function togglePracticeSubjectSelection(
  currentSelected: string[],
  toggledCanonical: string,
  allAvailableSubjects?: string[]
): string[] {
  const normalizedCurrent = Array.from(
    new Set(currentSelected.map((s) => s.trim()).filter(Boolean))
  );
  const exists = normalizedCurrent.some(
    (s) => s.toLowerCase() === toggledCanonical.toLowerCase()
  );

  let next: string[];
  if (exists) {
    if (normalizedCurrent.length <= 1) {
      // Keep at least 1 subject selected
      next = normalizedCurrent;
    } else {
      next = normalizedCurrent.filter(
        (s) => s.toLowerCase() !== toggledCanonical.toLowerCase()
      );
    }
  } else {
    next = [...normalizedCurrent, toggledCanonical];
  }

  if (allAvailableSubjects && allAvailableSubjects.length > 0) {
    const allowedSet = new Set(allAvailableSubjects.map((s) => s.toLowerCase()));
    next = next.filter((s) => allowedSet.has(s.toLowerCase()));
  }

  return next.length > 0 ? next : [toggledCanonical];
}

interface StoredMistakeLite {
  questionId: string;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  section?: string | null;
  imageUrl?: string | null;
  mediaType?: QuestionMediaType;
  mediaPayload?: QuestionMediaPayload | null;
  question: string;
  options: Record<'A' | 'B' | 'C' | 'D', string>;
  answer: 'A' | 'B' | 'C' | 'D';
  explanationShort: string;
  explanationFull: string;
  explanationPidgin: string;
  missedCount: number;
  lastMissedAt: string;
}

function readMistakesVaultSafe(): StoredMistakeLite[] {
  try {
    const raw = readScopedItem(MISTAKES_VAULT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredMistakeLite[]) : [];
  } catch {
    return [];
  }
}

export function loadSavedPracticeScope(): PracticeScope {
  const raw = readScopedItem(PRACTICE_SCOPE_PREF_KEY);
  return raw === 'single' ? 'single' : 'merged';
}

export function savePracticeScopePref(scope: PracticeScope): void {
  writeScopedItem(PRACTICE_SCOPE_PREF_KEY, scope);
}

// Curated starter questions and short labels are imported from `src/data/curatedStarterQuestions.ts`.

function convertSeedQuestion(q: Question): PracticeFeedQuestion {
  const shortExplanation =
    q.explanation_short?.trim() ||
    (q.explanation ? q.explanation.split('.').slice(0, 2).join('.').trim() + '.' : 'Review the core concept behind this option.');
  return {
    id: q.id,
    subjectCanonical: q.subject,
    subjectLabel: getShortSubjectLabel(q.subject),
    topicLabel: q.subtopic || q.topic || 'Core Syllabus',
    section: q.section || null,
    passageGroupId: q.passage_group_id || null,
    imageUrl: q.image_url || null,
    mediaType: q.media_type || (q.image_url ? 'image' : 'none'),
    mediaPayload: q.media_payload || null,
    year: q.year,
    difficulty: q.difficulty,
    variant: q.variant || 'original',
    parentQuestionId: q.parent_question_id || null,
    contentHash: q.content_hash || null,
    appearedYears: q.appeared_years,
    question: q.question,
    options: {
      A: q.options.A,
      B: q.options.B,
      C: q.options.C,
      D: q.options.D,
    },
    answer: q.answer,
    explanationShort: shortExplanation,
    explanationFull: q.explanation || shortExplanation,
    explanationPidgin: q.explanation_pidgin || shortExplanation,
  };
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// `getDailyFailureDrillPlan` is defined in `./dailyFailurePlan` and re-exported above.

/**
 * Builds a question queue supporting:
 * - `topicLock: true` + `preferredTopic`: 100% locked to `focusSubjectCanonical` + matching `preferredTopic`
 *   using `topicsMatch` (shuffled, unseen-first, zero cross-subject or wrong-topic leakage).
 * - `scope: 'single'`: 100% strictly from `focusSubjectCanonical` (one subject at a time).
 * - `scope: 'merged'`: Weighted interleaving across explicitly selected 2-4 JAMB subjects using AI Studio Tune weights.
 * - `mode: 'daily-failure'`: Prioritizes real missed questions + weak topics without jumping into unrelated subjects.
 */
export function buildSmartPracticeDeck(
  focusSubjectCanonical: string,
  chosenSubjects: string[],
  options?: {
    scope?: PracticeScope;
    mode?: PracticeDeckMode;
    targetTier?: AdaptiveTwinTier;
    preferredTopic?: string;
    topicLock?: boolean;
    questionTarget?: number;
    selectedSubjects?: string[];
    aiConfig?: SabiPracticeAiConfig;
    preservePreparedDirectory?: boolean;
  }
): PracticeFeedQuestion[] {
  const requestedSelected =
    Array.isArray(options?.selectedSubjects) && options.selectedSubjects.length > 0
      ? options.selectedSubjects.filter((s) => typeof s === 'string' && s.trim())
      : null;

  const validSubjects =
    requestedSelected && requestedSelected.length > 0
      ? requestedSelected
      : chosenSubjects.length > 0
      ? chosenSubjects
      : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

  const preferredTopicRaw = options?.preferredTopic?.trim() || '';
  const isTopicLocked = Boolean(options?.topicLock && preferredTopicRaw);
  const mode: PracticeDeckMode = options?.mode === 'daily-failure' ? 'daily-failure' : 'standard';

  const scope: PracticeScope =
    isTopicLocked ||
    options?.scope === 'single' ||
    validSubjects.length === 1 ||
    (mode === 'daily-failure' && options?.scope !== 'merged')
      ? 'single'
      : 'merged';

  const effectiveFocusCanonical =
    validSubjects.find((s) => s.toLowerCase() === focusSubjectCanonical.toLowerCase()) ||
    focusSubjectCanonical ||
    validSubjects[0];

  const isSubjectMatch = (candSubject: string, targetSubject: string) => {
    const a = candSubject.trim().toLowerCase();
    const b = targetSubject.trim().toLowerCase();
    if (a === b) return true;
    const isEngA = a === 'english language' || a === 'use of english';
    const isEngB = b === 'english language' || b === 'use of english';
    return isEngA && isEngB;
  };

  const aiConfig = options?.aiConfig || loadPracticeAiConfig(validSubjects, effectiveFocusCanonical);
  const maxDeckSize = Math.max(
    1,
    Math.min(40, Math.round(options?.questionTarget ?? (isTopicLocked ? 15 : 40)))
  );

  const convertedBank = getClientSeedQuestions().map(convertSeedQuestion);
  const allPool = [...CURATED_STARTER_QUESTIONS, ...convertedBank];
  const progress = getRealUserProgress();
  const seenMemory = getSeenQuestionMemory();

  // Compute weak topic labels per subject from genuine student performance
  const weakTopicSet = new Set<string>();
  for (const subj of validSubjects) {
    const tMap = progress.topicStats[subj] || {};
    Object.entries(tMap).forEach(([topic, stat]) => {
      if (stat.solved > 0 && stat.correct / stat.solved < 0.75) {
        weakTopicSet.add(topic.toLowerCase());
      }
    });
  }
  const studioFocusTopics = (aiConfig.focusTopics || []).filter(Boolean);

  const focusResolution = resolveAdaptiveTargetTier({
    subjectCanonical: effectiveFocusCanonical,
    topicLabel: preferredTopicRaw || undefined,
    currentTier: options?.targetTier,
    difficultyPosture: aiConfig.difficultyPosture,
    progress,
  });

  // Deduplicate by ID and cross-year concept fingerprint (`contentHash`), excluding incomplete/blank-option or missing-diagram questions
  const uniqueMap = new Map<string, PracticeFeedQuestion>();
  const seenHashes = new Set<string>();
  for (const item of allPool) {
    const stem = String(item.question || '').trim();
    const ans = String(item.answer || '').trim().toUpperCase();
    const opts = item.options;
    if (
      !stem ||
      !['A', 'B', 'C', 'D'].includes(ans) ||
      !opts ||
      !String(opts.A || '').trim() ||
      !String(opts.B || '').trim() ||
      !String(opts.C || '').trim() ||
      !String(opts.D || '').trim()
    ) {
      continue;
    }
    if (isQuestionMissingRequiredMedia(item.question, item.imageUrl, item.mediaPayload)) {
      continue;
    }
    if (item.contentHash && seenHashes.has(item.contentHash)) {
      continue;
    }
    if (!uniqueMap.has(item.id)) {
      uniqueMap.set(item.id, item);
      if (item.contentHash) seenHashes.add(item.contentHash);
    }
  }
  const uniquePool = Array.from(uniqueMap.values());
  const usedIds = new Set<string>();
  const usedHashes = new Set<string>();
  const deck: PracticeFeedQuestion[] = [];

  const pushUnique = (q: PracticeFeedQuestion) => {
    if (usedIds.has(q.id)) return false;
    if (q.contentHash && usedHashes.has(q.contentHash)) return false;
    usedIds.add(q.id);
    if (q.contentHash) usedHashes.add(q.contentHash);
    deck.push(q);
    return true;
  };

  // Phase 9: If SABI AI prepared a custom Smart Practice Directory deck for this subject/topic,
  // place those verified AI-prepared questions right at the front of the session deck.
  const aiPreparedQuestions = options?.preservePreparedDirectory
    ? peekAiPreparedSmartPracticeDirectory(
        effectiveFocusCanonical,
        preferredTopicRaw || undefined
      )
    : consumeAiPreparedSmartPracticeDirectory(
        effectiveFocusCanonical,
        preferredTopicRaw || undefined
      );
  if (aiPreparedQuestions && aiPreparedQuestions.length > 0) {
    for (const q of aiPreparedQuestions) {
      if (deck.length >= maxDeckSize) break;
      pushUnique(q);
    }
  }

  const matchesAiFocusTopic = (q: PracticeFeedQuestion) =>
    studioFocusTopics.some((t) =>
      topicsMatch(q.subjectCanonical, q.topicLabel, t, q.question)
    );

  const rankSubjectPool = (subjectName: string, list: PracticeFeedQuestion[]) => {
    const tierRes = resolveAdaptiveTargetTier({
      subjectCanonical: subjectName,
      topicLabel: preferredTopicRaw || undefined,
      currentTier: options?.targetTier,
      difficultyPosture: aiConfig.difficultyPosture,
      progress,
    });
    const ranked = rankAdaptiveCandidates(list, {
      targetTier: tierRes.targetTier,
      weakTopicSet,
      seen: seenMemory,
      preferPool: 'adaptive_twins',
      allowOriginalFallback: true,
    }).ordered;
    if (!preferredTopicRaw) {
      if (studioFocusTopics.length === 0) return ranked;
      return [
        ...ranked.filter(matchesAiFocusTopic),
        ...ranked.filter((q) => !matchesAiFocusTopic(q)),
      ];
    }
    const matching = ranked.filter((q) =>
      topicsMatch(subjectName, q.topicLabel, preferredTopicRaw, q.question)
    );
    if (isTopicLocked) {
      return matching.map((q) => ({
        ...q,
        topicLabel: resolveCanonicalTopic(q.subjectCanonical, q.topicLabel, q.question) || preferredTopicRaw,
      }));
    }
    const nonMatching = ranked.filter(
      (q) => !topicsMatch(subjectName, q.topicLabel, preferredTopicRaw, q.question)
    );
    return [
      ...matching,
      ...nonMatching.filter(matchesAiFocusTopic),
      ...nonMatching.filter((q) => !matchesAiFocusTopic(q)),
    ];
  };

  // MODE A: Daily Failure-Driven Prepared Drill (Scoped strictly to focus subject / locked topic unless merged)
  if (mode === 'daily-failure') {
    const allowedSubjectCheck = (candSubject: string) =>
      scope === 'single'
        ? isSubjectMatch(candSubject, effectiveFocusCanonical)
        : validSubjects.some((s) => isSubjectMatch(candSubject, s));

    const allowedTopicCheck = (candSubject: string, candTopic: string, candStem?: string) =>
      !isTopicLocked ||
      topicsMatch(candSubject, candTopic, preferredTopicRaw, candStem);

    const mistakes = readMistakesVaultSafe()
      .filter(
        (m) =>
          allowedSubjectCheck(m.subjectCanonical) &&
          allowedTopicCheck(m.subjectCanonical, m.topicLabel, m.question)
      )
      .sort((a, b) => b.missedCount - a.missedCount);

    for (const m of mistakes.slice(0, Math.min(12, maxDeckSize))) {
      pushUnique({
        id: m.questionId,
        subjectCanonical: m.subjectCanonical,
        subjectLabel: m.subjectLabel || getShortSubjectLabel(m.subjectCanonical),
        topicLabel: m.topicLabel || 'Missed Review',
        section: m.section || null,
        imageUrl: m.imageUrl || null,
        mediaType: m.mediaType || (m.imageUrl ? 'image' : 'none'),
        mediaPayload: m.mediaPayload || null,
        question: m.question,
        options: m.options,
        answer: m.answer,
        explanationShort: m.explanationShort,
        explanationFull: m.explanationFull,
        explanationPidgin: m.explanationPidgin,
      });
    }

    // Add real weak-topic unseen adaptive twins / originals from userProgressStore.topicStats
    const weakTopicLabels: { subject: string; topic: string }[] = [];
    const targetSubjsForWeak = scope === 'single' ? [effectiveFocusCanonical] : validSubjects;
    for (const subj of targetSubjsForWeak) {
      const tMap = progress.topicStats[subj] || {};
      Object.entries(tMap).forEach(([topic, stat]) => {
        if (
          stat.solved > 0 &&
          stat.correct / stat.solved < 0.75 &&
          allowedTopicCheck(subj, topic)
        ) {
          weakTopicLabels.push({ subject: subj, topic });
        }
      });
    }

    if (weakTopicLabels.length > 0) {
      const weakRaw = uniquePool.filter((q) =>
        weakTopicLabels.some(
          (wt) =>
            isSubjectMatch(q.subjectCanonical, wt.subject) &&
            topicsMatch(q.subjectCanonical, q.topicLabel, wt.topic, q.question)
        )
      );
      const weakMatches = rankAdaptiveCandidates(weakRaw, {
        targetTier: focusResolution.targetTier,
        weakTopicSet,
        seen: seenMemory,
        preferPool: 'adaptive_twins',
        allowOriginalFallback: true,
      }).ordered;
      for (const q of weakMatches) {
        if (deck.length >= maxDeckSize) break;
        pushUnique(q);
      }
    }

    // Top up strictly within allowed scope + topicLock boundary
    const focusFill = rankSubjectPool(
      effectiveFocusCanonical,
      uniquePool.filter((q) => isSubjectMatch(q.subjectCanonical, effectiveFocusCanonical))
    );
    const chosenFill =
      scope === 'single'
        ? []
        : rankAdaptiveCandidates(
            uniquePool.filter(
              (q) =>
                allowedSubjectCheck(q.subjectCanonical) &&
                allowedTopicCheck(q.subjectCanonical, q.topicLabel, q.question)
            ),
            {
              targetTier: focusResolution.targetTier,
              weakTopicSet,
              seen: seenMemory,
              preferPool: 'adaptive_twins',
              allowOriginalFallback: true,
            }
          ).ordered;

    for (const q of [...focusFill, ...chosenFill]) {
      if (deck.length >= maxDeckSize) break;
      pushUnique(q);
    }

    if (isTopicLocked) return deck;
    return deck.length > 0 ? deck : CURATED_STARTER_QUESTIONS.filter((q) => allowedSubjectCheck(q.subjectCanonical));
  }

  // MODE B: Single-Subject Exclusive Scope (100% strictly focusSubject + topicLock when active)
  if (scope === 'single') {
    const subjectMistakes = readMistakesVaultSafe()
      .filter(
        (m) =>
          isSubjectMatch(m.subjectCanonical, effectiveFocusCanonical) &&
          (!isTopicLocked ||
            topicsMatch(m.subjectCanonical, m.topicLabel, preferredTopicRaw, m.question))
      )
      .sort((a, b) => b.missedCount - a.missedCount);

    for (const m of subjectMistakes.slice(0, Math.min(4, maxDeckSize))) {
      pushUnique({
        id: m.questionId,
        subjectCanonical: m.subjectCanonical,
        subjectLabel: m.subjectLabel || getShortSubjectLabel(m.subjectCanonical),
        topicLabel: m.topicLabel || preferredTopicRaw || 'Review',
        section: m.section || null,
        imageUrl: m.imageUrl || null,
        mediaType: m.mediaType || (m.imageUrl ? 'image' : 'none'),
        mediaPayload: m.mediaPayload || null,
        question: m.question,
        options: m.options,
        answer: m.answer,
        explanationShort: m.explanationShort,
        explanationFull: m.explanationFull,
        explanationPidgin: m.explanationPidgin,
      });
    }

    const strictSubjectPool = rankSubjectPool(
      effectiveFocusCanonical,
      uniquePool.filter((q) => isSubjectMatch(q.subjectCanonical, effectiveFocusCanonical))
    );
    for (const q of strictSubjectPool) {
      if (deck.length >= maxDeckSize) break;
      pushUnique(q);
    }

    if (isTopicLocked) {
      return deck.slice(0, maxDeckSize);
    }
    return deck.length > 0 ? deck : strictSubjectPool.slice(0, 20);
  }

  // MODE C: Merged Multi-Subject Scope (Weighted interleaving using AI Studio Tune weights across 2–4 subjects)
  const orderedSubjects = [
    effectiveFocusCanonical,
    ...validSubjects.filter((s) => !isSubjectMatch(s, effectiveFocusCanonical)),
  ];
  const poolsBySubject = orderedSubjects.map((subj) => ({
    subject: subj,
    weight: Math.max(1, Math.min(5, Math.round(getSubjectAllocationWeight(aiConfig, subj)))),
    items: rankSubjectPool(
      subj,
      uniquePool.filter((q) => isSubjectMatch(q.subjectCanonical, subj))
    ),
  }));

  const fallbackPool =
    requestedSelected && requestedSelected.length > 0
      ? []
      : shuffleArray(
          uniquePool.filter(
            (q) => !validSubjects.some((s) => isSubjectMatch(q.subjectCanonical, s))
          )
        );

  const pushNext = (list: PracticeFeedQuestion[]) => {
    const found = list.find(
      (item) => !usedIds.has(item.id) && (!item.contentHash || !usedHashes.has(item.contentHash))
    );
    if (found) {
      usedIds.add(found.id);
      if (found.contentHash) usedHashes.add(found.contentHash);
      deck.push(found);
      return true;
    }
    return false;
  };

  // Weighted cadence schedule derived from AI Studio Tune `subjectLevels`
  const weightedCycle: PracticeFeedQuestion[][] = [];
  for (const entry of poolsBySubject) {
    for (let w = 0; w < entry.weight; w += 1) {
      weightedCycle.push(entry.items);
    }
  }
  const maxItems = Math.min(40, uniquePool.length);
  let cycleIdx = 0;
  let idleTurns = 0;
  while (deck.length < maxItems && weightedCycle.length > 0 && idleTurns < weightedCycle.length * 2) {
    const bucket = weightedCycle[cycleIdx % weightedCycle.length];
    const added = pushNext(bucket);
    if (added) {
      idleTurns = 0;
    } else {
      idleTurns += 1;
      if (idleTurns >= weightedCycle.length) {
        const anyAdded = poolsBySubject.some((p) => pushNext(p.items)) || pushNext(fallbackPool);
        if (!anyAdded) break;
        idleTurns = 0;
      }
    }
    cycleIdx += 1;
  }

  return deck.length > 0 ? deck : CURATED_STARTER_QUESTIONS;
}

/**
 * Seamlessly upgrades upcoming unseen cards in an active Smart Practice deck
 * with fresh questions fetched from Supabase `question_bank` or batch AI verification
 * without disturbing the current question or already-answered cards.
 */
export function mergeLiveQuestionsIntoDeck(
  currentDeck: PracticeFeedQuestion[],
  liveQuestions: PracticeFeedQuestion[],
  currentIndex: number,
  targetTier: AdaptiveTwinTier = 'twin2',
  guard?: {
    scope?: PracticeScope;
    focusSubject?: string;
    topicLock?: boolean;
    preferredTopic?: string;
    allowedSubjects?: string[];
  }
): PracticeFeedQuestion[] {
  if (!liveQuestions.length) return currentDeck;
  const keepCount =
    currentDeck.length === 0
      ? 0
      : Math.min(currentDeck.length, Math.max(1, currentIndex + 1));
  const lockedPrefix = currentDeck.slice(0, keepCount);
  const lockedIds = new Set(lockedPrefix.map((q) => q.id));
  const lockedHashes = new Set(
    lockedPrefix.map((q) => q.contentHash).filter((h): h is string => Boolean(h))
  );
  const seenMemory = getSeenQuestionMemory();

  const matchesGuard = (q: PracticeFeedQuestion) => {
    if (!guard) return true;
    if ((guard.scope === 'single' || guard.topicLock) && guard.focusSubject) {
      const a = q.subjectCanonical.trim().toLowerCase();
      const b = guard.focusSubject.trim().toLowerCase();
      const engPair =
        (a === 'english language' || a === 'use of english') &&
        (b === 'english language' || b === 'use of english');
      if (a !== b && !engPair) return false;
    } else if (guard.allowedSubjects && guard.allowedSubjects.length > 0) {
      const qLow = q.subjectCanonical.trim().toLowerCase();
      if (!guard.allowedSubjects.some((s) => s.trim().toLowerCase() === qLow)) {
        return false;
      }
    }
    if (guard.topicLock && guard.preferredTopic?.trim()) {
      return topicsMatch(
        q.subjectCanonical,
        q.topicLabel,
        guard.preferredTopic,
        q.question
      );
    }
    return true;
  };

  const unseenLive = liveQuestions.filter(
    (q) =>
      matchesGuard(q) &&
      !lockedIds.has(q.id) &&
      (!q.contentHash || !lockedHashes.has(q.contentHash)) &&
      !isQuestionSeen(q, seenMemory)
  );
  const remainingLocal = currentDeck.slice(keepCount).filter(
    (q) =>
      matchesGuard(q) &&
      !lockedIds.has(q.id) &&
      (!q.contentHash || !lockedHashes.has(q.contentHash))
  );

  const rankedUpcoming = rankAdaptiveCandidates([...unseenLive, ...remainingLocal], {
    targetTier,
    seen: seenMemory,
    preferPool: 'adaptive_twins',
    allowOriginalFallback: true,
    preserveOrderWithinBucket: true,
  }).ordered;

  return [...lockedPrefix, ...rankedUpcoming];
}

/**
 * Combo math matching Screens 03 & 04:
 * - Streak 0–2 -> x1 (10 XP)
 * - Streak 3–5 -> x2 (20 XP)
 * - Streak 6+  -> x3 (30 XP)
 * Progress bar inside the strip has 3 segments indicating progress within the current tier.
 */
export function getComboState(currentStreak: number): {
  multiplier: 1 | 2 | 3;
  xpPerCorrect: number;
  filledSegments: number;
} {
  if (currentStreak >= 6) {
    return { multiplier: 3, xpPerCorrect: 30, filledSegments: 3 };
  }
  if (currentStreak >= 3) {
    return {
      multiplier: 2,
      xpPerCorrect: 20,
      filledSegments: Math.min(3, currentStreak - 2),
    };
  }
  return {
    multiplier: 1,
    xpPerCorrect: 10,
    filledSegments: Math.min(3, currentStreak),
  };
}

export function buildSmartPracticeResult(params: {
  pace: SmartPracticePace;
  firstName: string;
  records: PracticeAnswerRecord[];
  startedAtMs: number;
}): SmartPracticeSessionResult {
  const { pace, firstName, records, startedAtMs } = params;
  const totalQuestions = records.length;
  const correctCount = records.filter(r => r.isCorrect).length;
  const accuracyPercent =
    totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
  const totalXp = records.reduce((sum, r) => sum + r.xpEarned, 0);

  let bestStreak = 0;
  let running = 0;
  for (const r of records) {
    if (r.isCorrect) {
      running++;
      if (running > bestStreak) bestStreak = running;
    } else {
      running = 0;
    }
  }

  const elapsedMinutes = Math.max(1, Math.round((Date.now() - startedAtMs) / 60000));
  const uniqueSubjects = new Set(records.map(r => r.subjectCanonical));

  // Group by subject + topic
  const topicMap = new Map<string, TopicBreakdownRow>();
  for (const rec of records) {
    const key = `${rec.subjectCanonical}::${rec.topicLabel}`;
    const existing = topicMap.get(key);
    if (existing) {
      existing.total += 1;
      if (rec.isCorrect) existing.correct += 1;
      existing.accuracy = Math.round((existing.correct / existing.total) * 100);
    } else {
      topicMap.set(key, {
        subjectCanonical: rec.subjectCanonical,
        subjectLabel: rec.subjectLabel,
        topicLabel: rec.topicLabel,
        correct: rec.isCorrect ? 1 : 0,
        total: 1,
        accuracy: rec.isCorrect ? 100 : 0,
      });
    }
  }

  const topics = Array.from(topicMap.values()).sort((a, b) => b.total - a.total);

  // Pick strongest & weakest topics for Coach copy and Next Best Step
  const sortedByPerf = [...topics].sort((a, b) => a.accuracy - b.accuracy);
  const weakest = sortedByPerf[0] || {
    subjectCanonical: 'Mathematics',
    subjectLabel: 'Mathematics',
    topicLabel: 'Laws of logarithms',
    correct: 1,
    total: 2,
    accuracy: 50,
  };
  const strongest = sortedByPerf[sortedByPerf.length - 1] || {
    subjectCanonical: 'Chemistry',
    subjectLabel: 'Chemistry',
    topicLabel: 'Periodic table',
    correct: 3,
    total: 4,
    accuracy: 75,
  };

  let coachMessage = '';
  if (weakest.accuracy < 100 && strongest.topicLabel !== weakest.topicLabel) {
    coachMessage = `${strongest.topicLabel} is coming together: ${strongest.correct} of ${strongest.total} right today. ${weakest.topicLabel} still dey worry you small. Let's fix that next.`;
  } else if (accuracyPercent >= 80) {
    coachMessage = `Clean work! You scored ${correctCount} of ${totalQuestions} across ${uniqueSubjects.size} subject${
      uniqueSubjects.size === 1 ? '' : 's'
    }. Keep sharpening ${weakest.topicLabel} to lock in your speed and confidence.`;
  } else {
    coachMessage = `Good push today — you tackled ${totalQuestions} questions. ${weakest.topicLabel} needs a calm Smart Practice review next so the core rules stick.`;
  }

  return {
    pace,
    firstName,
    durationMinutes: elapsedMinutes,
    totalQuestions,
    correctCount,
    accuracyPercent,
    totalXp,
    bestStreak,
    subjectsCount: Math.max(1, uniqueSubjects.size),
    topics,
    coachMessage,
    nextBestStep: {
      subjectCanonical: weakest.subjectCanonical,
      subjectLabel: weakest.subjectLabel,
      topicLabel: weakest.topicLabel,
      estimatedMinutes: 6,
    },
    completedAt: new Date().toISOString(),
  };
}

export function saveSmartPracticeResult(result: SmartPracticeSessionResult): void {
  try {
    writeScopedItem(LAST_RESULT_STORAGE_KEY, JSON.stringify(result));
    recordSessionDurationBonus({
      mode: result.pace === 'blitz' ? 'blitz' : 'smart',
      durationSeconds: Math.max(30, result.durationMinutes * 60),
      completionBonusXp: Math.max(5, Math.round(result.correctCount * 2)),
    });
  } catch {
    // ignore storage failures
  }
}

export function loadLastSmartPracticeResult(firstName: string): SmartPracticeSessionResult {
  try {
    const raw = readScopedItem(LAST_RESULT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SmartPracticeSessionResult;
      if (parsed && Array.isArray(parsed.topics) && parsed.topics.length > 0) {
        return parsed;
      }
    }
  } catch {
    // fall through to preview default
  }

  // Honest empty state when no real practice session has been completed yet (zero fake preview numbers)
  const plan = getDailyFailureDrillPlan([]);
  return {
    pace: 'guided',
    firstName,
    durationMinutes: 0,
    totalQuestions: 0,
    correctCount: 0,
    accuracyPercent: 0,
    totalXp: 0,
    bestStreak: 0,
    subjectsCount: 0,
    topics: [],
    coachMessage:
      'Complete your first Smart Practice session to see your real topic-by-topic breakdown and SABI Coach recommendations here.',
    nextBestStep: {
      subjectCanonical: plan.subjectCanonical,
      subjectLabel: plan.subjectLabel,
      topicLabel: plan.topicLabel,
      estimatedMinutes: plan.estimatedMinutes,
    },
    completedAt: new Date().toISOString(),
  };
}

export function loadSavedQuestionIds(): string[] {
  try {
    const raw = readScopedItem(SAVED_QUESTIONS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function toggleSavedQuestionId(questionId: string): string[] {
  const current = new Set(loadSavedQuestionIds());
  if (current.has(questionId)) {
    current.delete(questionId);
  } else {
    current.add(questionId);
  }
  const next = Array.from(current);
  writeScopedItem(SAVED_QUESTIONS_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export interface PersistedQuestionHintSnapshot {
  keyConcept: string;
  hint: string;
  formulaOrRule?: string;
}

export interface PersistedQuestionDiagnosisSnapshot {
  diagnosis: string;
  whySelectedFailed?: string | null;
  stepByStep: string;
  jambExamTip?: string;
}

export interface SmartPracticeActiveSessionState {
  version: 1;
  sessionSignature: string;
  pace: SmartPracticePace;
  scope: PracticeScope;
  mode: PracticeDeckMode;
  focusSubject: string;
  preferredTopic?: string;
  topicLock?: boolean;
  targetQuestionCount?: number;
  selectedSubjects: string[];
  sessionStartMs: number;
  currentIndex: number;
  frontierIndex: number;
  deck: PracticeFeedQuestion[];
  records: PracticeAnswerRecord[];
  hintsByQuestionId: Record<string, PersistedQuestionHintSnapshot>;
  diagnosesByQuestionId: Record<string, PersistedQuestionDiagnosisSnapshot>;
  currentStreak: number;
  bestStreak: number;
  sessionXp: number;
  adaptiveTier: AdaptiveTwinTier;
  usePidgin: boolean;
  updatedAt: number;
}

const ACTIVE_SESSION_STORAGE_KEY = 'sabi_smart_practice_active_session_v1';
const ACTIVE_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
let memoryActiveSmartPracticeSession: SmartPracticeActiveSessionState | null = null;
let memoryActiveSessionOwner: string | null = null;

export function buildSmartPracticeSessionSignature(params: {
  scope: PracticeScope;
  mode: PracticeDeckMode;
  focusSubject: string;
  preferredTopic?: string;
  topicLock?: boolean;
  targetQuestionCount?: number;
  selectedSubjects: string[];
}): string {
  const normalizedSubjects = [...params.selectedSubjects]
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(',');
  const base = [
    params.scope,
    params.mode,
    params.focusSubject.trim().toLowerCase(),
    (params.preferredTopic || '').trim().toLowerCase(),
    normalizedSubjects,
  ];
  if (params.topicLock) {
    base.push('locked', String(params.targetQuestionCount || 15));
  }
  return base.join('::');
}

export function loadActiveSmartPracticeSession(
  expectedSignature?: string
): SmartPracticeActiveSessionState | null {
  const currentUserId = getActiveStorageUserId();
  let candidate: SmartPracticeActiveSessionState | null =
    memoryActiveSessionOwner === currentUserId ? memoryActiveSmartPracticeSession : null;
  if (!candidate || pendingActiveSessionTimer === null) {
    try {
      const raw = readScopedItem(ACTIVE_SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SmartPracticeActiveSessionState;
        if (!candidate || (parsed?.updatedAt || 0) > (candidate.updatedAt || 0)) {
          candidate = parsed;
        }
      }
    } catch {
      candidate = memoryActiveSessionOwner === currentUserId ? memoryActiveSmartPracticeSession : null;
    }
  }

  if (!candidate || candidate.version !== 1) return null;
  if (!Array.isArray(candidate.deck) || candidate.deck.length === 0) return null;
  if (!Array.isArray(candidate.records)) return null;
  if (
    typeof candidate.updatedAt === 'number' &&
    Date.now() - candidate.updatedAt > ACTIVE_SESSION_TTL_MS
  ) {
    clearActiveSmartPracticeSession();
    return null;
  }
  if (expectedSignature && candidate.sessionSignature !== expectedSignature) {
    return null;
  }

  const maxIdx = Math.max(0, candidate.deck.length - 1);
  const rawFrontier = Number(candidate.frontierIndex);
  const clampedFrontier = Math.max(
    0,
    Math.min(
      maxIdx,
      Number.isFinite(rawFrontier) ? rawFrontier : Math.max(0, candidate.records.length - 1)
    )
  );
  const clampedCurrent = Math.max(
    0,
    Math.min(clampedFrontier, Number(candidate.currentIndex) || 0)
  );

  return {
    ...candidate,
    currentIndex: clampedCurrent,
    frontierIndex: clampedFrontier,
    hintsByQuestionId: candidate.hintsByQuestionId || {},
    diagnosesByQuestionId: candidate.diagnosesByQuestionId || {},
  };
}

let pendingActiveSessionTimer: ReturnType<typeof setTimeout> | null = null;
let flushListenersRegistered = false;

export function flushActiveSmartPracticeSession(): void {
  if (pendingActiveSessionTimer !== null) {
    clearTimeout(pendingActiveSessionTimer);
    pendingActiveSessionTimer = null;
  }
  if (!memoryActiveSmartPracticeSession) return;
  if (memoryActiveSessionOwner !== getActiveStorageUserId()) return;
  try {
    writeScopedItem(
      ACTIVE_SESSION_STORAGE_KEY,
      JSON.stringify(memoryActiveSmartPracticeSession)
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function ensureSessionFlushListeners(): void {
  if (flushListenersRegistered || typeof window === 'undefined') return;
  flushListenersRegistered = true;
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', flushActiveSmartPracticeSession);
    window.addEventListener('beforeunload', flushActiveSmartPracticeSession);
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        flushActiveSmartPracticeSession();
      }
    });
  }
}

export function saveActiveSmartPracticeSession(
  state: SmartPracticeActiveSessionState,
  options?: { immediate?: boolean }
): void {
  const normalized: SmartPracticeActiveSessionState = {
    ...state,
    version: 1,
    updatedAt: Date.now(),
  };
  memoryActiveSmartPracticeSession = normalized;
  memoryActiveSessionOwner = getActiveStorageUserId();
  ensureSessionFlushListeners();

  if (options?.immediate) {
    flushActiveSmartPracticeSession();
    return;
  }

  if (pendingActiveSessionTimer !== null) {
    clearTimeout(pendingActiveSessionTimer);
  }
  pendingActiveSessionTimer = setTimeout(() => {
    pendingActiveSessionTimer = null;
    flushActiveSmartPracticeSession();
  }, 350);
}

export function clearActiveSmartPracticeSession(): void {
  if (pendingActiveSessionTimer !== null) {
    clearTimeout(pendingActiveSessionTimer);
    pendingActiveSessionTimer = null;
  }
  memoryActiveSmartPracticeSession = null;
  memoryActiveSessionOwner = null;
  removeScopedItem(ACTIVE_SESSION_STORAGE_KEY);
}

export function resolveSmartPracticeNavBounds(params: {
  currentIndex: number;
  frontierIndex: number;
  totalQuestions: number;
  answeredCount: number;
  isCurrentAnswered: boolean;
  checkpointInterval?: number;
  isLoadingMoreQuestions?: boolean;
}): {
  canGoPrevious: boolean;
  canGoNext: boolean;
  willFinishSessionOnNext: boolean;
  maxReachableIndex: number;
} {
  const {
    currentIndex,
    frontierIndex,
    totalQuestions,
    answeredCount,
    isCurrentAnswered,
    checkpointInterval = 10,
    isLoadingMoreQuestions = false,
  } = params;

  const canGoPrevious = currentIndex > 0;
  const maxReachableIndex = Math.max(
    0,
    Math.min(Math.max(0, totalQuestions - 1), frontierIndex)
  );

  const isReviewingEarlierAnsweredQuestion = currentIndex < maxReachableIndex;
  const canGoNext = isReviewingEarlierAnsweredQuestion || isCurrentAnswered;
  const reachedFinalAvailableCard =
    !isLoadingMoreQuestions && totalQuestions > 0 && currentIndex >= totalQuestions - 1;
  const willFinishSessionOnNext =
    !isReviewingEarlierAnsweredQuestion &&
    isCurrentAnswered &&
    (answeredCount >= checkpointInterval || reachedFinalAvailableCard);

  return {
    canGoPrevious,
    canGoNext,
    willFinishSessionOnNext,
    maxReachableIndex,
  };
}

export interface SmartPracticeBatchSlot {
  absoluteIndex: number;
  questionNumber: number;
  status: 'correct' | 'wrong' | 'current' | 'upcoming';
  isActive: boolean;
  clickable: boolean;
}

export function buildSmartPracticeBatchSlots(params: {
  currentIndex: number;
  frontierIndex: number;
  records: PracticeAnswerRecord[];
  interval?: number;
}): SmartPracticeBatchSlot[] {
  const interval = params.interval ?? 10;
  const batchStart = Math.floor(params.currentIndex / interval) * interval;
  const maxReachable = Math.max(params.frontierIndex, Math.max(0, params.records.length - 1));

  return Array.from({ length: interval }, (_, idx) => {
    const absoluteIndex = batchStart + idx;
    const rec = params.records[absoluteIndex];
    const isActive = absoluteIndex === params.currentIndex;

    let status: SmartPracticeBatchSlot['status'] = 'upcoming';
    if (rec) {
      status = rec.isCorrect ? 'correct' : 'wrong';
    } else if (absoluteIndex === params.currentIndex || absoluteIndex === maxReachable) {
      status = 'current';
    }

    return {
      absoluteIndex,
      questionNumber: absoluteIndex + 1,
      status,
      isActive,
      clickable: Boolean(rec) || absoluteIndex <= maxReachable,
    };
  });
}

// =============================================================================
// PHASE 9: SABI AI PREPARED SMART PRACTICE DIRECTORY QUEUE
// =============================================================================

export interface AiPreparedSmartPracticeDirectory {
  directoryId: string;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  targetCount: TopicDrillQuestionCount;
  questions: PracticeFeedQuestion[];
  createdAt: number;
}

const AI_PREPARED_DIRECTORY_KEY = 'sabi_ai_prepared_practice_directory_v1';
const AI_PREPARED_DIRECTORY_TTL_MS = 2 * 60 * 60 * 1000;
let memoryAiPreparedDirectory: AiPreparedSmartPracticeDirectory | null = null;
let memoryAiPreparedDirectoryOwner: string | null = null;

export function queueAiPreparedSmartPracticeDirectory(params: {
  subjectCanonical: string;
  subjectLabel?: string;
  topicLabel: string;
  targetCount?: TopicDrillQuestionCount;
  questions: PracticeFeedQuestion[];
}): AiPreparedSmartPracticeDirectory {
  const normalizedQuestions = params.questions.map((q) =>
    normalizePracticeFeedQuestion({
      ...q,
      subjectCanonical: q.subjectCanonical || params.subjectCanonical,
      subjectLabel: q.subjectLabel || params.subjectLabel || getShortSubjectLabel(params.subjectCanonical),
      topicLabel: q.topicLabel || params.topicLabel || 'Core Syllabus',
    })
  );
  const payload: AiPreparedSmartPracticeDirectory = {
    directoryId: `dir-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    subjectCanonical: params.subjectCanonical,
    subjectLabel: params.subjectLabel || getShortSubjectLabel(params.subjectCanonical),
    topicLabel: params.topicLabel || 'Core Syllabus',
    targetCount: params.targetCount || 15,
    questions: normalizedQuestions,
    createdAt: Date.now(),
  };
  memoryAiPreparedDirectory = payload;
  memoryAiPreparedDirectoryOwner = getActiveStorageUserId();
  writeScopedItem(AI_PREPARED_DIRECTORY_KEY, JSON.stringify(payload));
  return payload;
}

export function clearAiPreparedSmartPracticeDirectory(): void {
  memoryAiPreparedDirectory = null;
  memoryAiPreparedDirectoryOwner = null;
  removeScopedItem(AI_PREPARED_DIRECTORY_KEY);
}

function readMatchedAiPreparedDirectory(
  subjectCanonical: string,
  topicLabel?: string
): AiPreparedSmartPracticeDirectory | null {
  const activeOwner = getActiveStorageUserId();
  let candidate: AiPreparedSmartPracticeDirectory | null =
    memoryAiPreparedDirectoryOwner === activeOwner ? memoryAiPreparedDirectory : null;
  if (!candidate) {
    try {
      const raw = readScopedItem(AI_PREPARED_DIRECTORY_KEY);
      if (raw) {
        candidate = JSON.parse(raw) as AiPreparedSmartPracticeDirectory;
        memoryAiPreparedDirectory = candidate;
        memoryAiPreparedDirectoryOwner = activeOwner;
      }
    } catch {
      candidate = null;
    }
  }

  if (!candidate || !Array.isArray(candidate.questions) || candidate.questions.length === 0) {
    return null;
  }

  if (Date.now() - (candidate.createdAt || 0) > AI_PREPARED_DIRECTORY_TTL_MS) {
    clearAiPreparedSmartPracticeDirectory();
    return null;
  }

  const a = candidate.subjectCanonical.trim().toLowerCase();
  const b = subjectCanonical.trim().toLowerCase();
  const isEngMatch =
    (a === 'english language' || a === 'use of english') &&
    (b === 'english language' || b === 'use of english');
  if (a !== b && !isEngMatch) {
    return null;
  }

  if (
    topicLabel &&
    candidate.topicLabel &&
    !topicsMatch(subjectCanonical, candidate.topicLabel, topicLabel)
  ) {
    return null;
  }

  return candidate;
}

export function peekAiPreparedSmartPracticeDirectory(
  subjectCanonical: string,
  topicLabel?: string
): PracticeFeedQuestion[] | null {
  const candidate = readMatchedAiPreparedDirectory(subjectCanonical, topicLabel);
  if (!candidate) return null;
  return candidate.questions.map((q) =>
    normalizePracticeFeedQuestion({
      ...q,
      subjectCanonical: q.subjectCanonical || candidate.subjectCanonical,
      subjectLabel: q.subjectLabel || candidate.subjectLabel,
      topicLabel: q.topicLabel || candidate.topicLabel,
    })
  );
}

export function consumeAiPreparedSmartPracticeDirectory(
  subjectCanonical: string,
  topicLabel?: string
): PracticeFeedQuestion[] | null {
  const questions = peekAiPreparedSmartPracticeDirectory(subjectCanonical, topicLabel);
  if (!questions) return null;
  clearAiPreparedSmartPracticeDirectory();
  return questions;
}


