import {
  getCatalogAvailableCbtYears,
  getClientSeedQuestions,
  getClientSeedQuestionsRevision,
  getLoadedSubjectSlugs,
  isStarterPlaceholderQuestionId,
} from '../data/clientQuestionBank';
import { CATALOG_SUBJECT_METADATA } from '../data/question-bank/subjectLoaders';
import { JAMB_SUBJECTS } from '../../shared/jamb';
import type { Question, QuestionMediaPayload, QuestionMediaType } from '../types';
import { isQuestionMissingRequiredMedia } from '../components/common/QuestionContentRenderer';
import {
  getShortSubjectLabel,
  loadSavedQuestionIds,
  toggleSavedQuestionId,
  type PracticeFeedQuestion,
} from './smartPracticeSession';
import { toSubjectSlug } from './questionFingerprinting';
import { topicsMatch } from './topicAliasMapper';
import {
  recordSessionDurationBonus,
  recordStudyActivity,
  reconcileServerProgressSummary,
  type ServerProgressReconciliationInput,
} from './userProgressStore';
import { apiPostJson, getAccessToken } from './apiClient';
import { flushOfflineActivityQueue, loadCachedLiveQuestions } from './activitySyncEngine';
import { syncGamificationSnapshot } from './progressInsightsEngine';
import { recordTopicPracticeCooldown } from './dailyFailurePlan';
import {
  difficultyToTwinTier,
  getSeenQuestionMemory,
  isOriginalVariant,
  rankAdaptiveCandidates,
  recordSeenQuestion,
  resolveAdaptiveTargetTier,
  type AdaptivePoolMode,
} from './adaptiveTwinEngine';
import {
  loadDiagnosticBaseline,
  saveDiagnosticBaseline,
  type DiagnosticBaselineResult,
} from './dailyFailurePlan';
import { scheduleStudyVaultCloudSync } from './studyVaultSync';
import { readScopedItem, writeScopedItem } from './accountStorage';

export { loadDiagnosticBaseline, saveDiagnosticBaseline };
export type { DiagnosticBaselineResult };

export type CbtMockPreset = 'full_180' | 'quick_40';
export type CbtSourceMode = 'shuffle' | 'year';

export interface CbtYearOption {
  year: number;
  matchedSubjectsCount: number;
  matchedSubjects: string[];
  questionCount: number;
}

export interface CbtExamQuestion extends PracticeFeedQuestion {
  examIndex: number;
  subjectOrderIndex: number;
  difficulty: 'easy' | 'medium' | 'hard';
  year?: number;
}

export interface CbtSubjectScore {
  subjectCanonical: string;
  subjectLabel: string;
  correct: number;
  total: number;
  answered: number;
  scaledScore100: number;
}

export interface CbtReviewItem {
  question: CbtExamQuestion;
  selectedOption: 'A' | 'B' | 'C' | 'D' | null;
  isCorrect: boolean;
  isFlagged: boolean;
}

export interface CbtMockResult {
  id: string;
  preset: CbtMockPreset;
  sourceMode?: CbtSourceMode;
  selectedYear?: number | null;
  title: string;
  completedAt: string;
  totalQuestions: number;
  answeredCount: number;
  correctCount: number;
  accuracyPercent: number;
  scaledUtme400: number;
  durationUsedSeconds: number;
  timeLimitSeconds: number;
  subjectScores: CbtSubjectScore[];
  weakestSubjectCanonical: string;
  weakestSubjectLabel: string;
  reviewItems: CbtReviewItem[];
}

export interface CustomPracticeConfig {
  subjects: string[];
  topics: string[];
  questionCount: number;
  difficulty: 'mix' | 'easy' | 'medium' | 'hard';
  sourcePool?: AdaptivePoolMode;
  feedbackTiming: 'instant' | 'end';
  timerMinutes: number | null;
  onlyMistakesOrSaved?: boolean;
}

export interface MistakeVaultEntry {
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
  lastSelectedOption?: 'A' | 'B' | 'C' | 'D';
  explanationShort: string;
  explanationFull: string;
  explanationPidgin: string;
  missedCount: number;
  lastMissedAt: string;
}

// DiagnosticBaselineResult is re-exported from `./dailyFailurePlan`.

export interface SabiNotificationItem {
  id: string;
  category: 'streak' | 'coach' | 'cbt' | 'system';
  title: string;
  body: string;
  timeAgo: string;
  read: boolean;
  actionPath?: string;
  actionLabel?: string;
}

const CBT_HISTORY_KEY = 'sabi_cbt_mock_history_v1';
const CBT_LAST_RESULT_KEY = 'sabi_cbt_last_result_v1';
const CUSTOM_CONFIG_KEY = 'sabi_custom_practice_config_v1';
const CUSTOM_HISTORY_KEY = 'sabi_custom_practice_history_v1';
const MISTAKES_VAULT_KEY = 'sabi_mistakes_vault_v1';
const NOTIFICATIONS_KEY = 'sabi_notifications_v1';

export const BANK_BACKED_JAMB_SUBJECTS: string[] = [
  'English Language',
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Economics',
  'Government',
  'Literature-in-English',
  'Commerce',
  'Geography',
  'Financial Accounting',
  'Christian Religious Studies',
  'Islamic Religious Studies',
  'Agricultural Science',
];

export const ALL_JAMB_SUBJECTS: string[] = JAMB_SUBJECTS.map((s) => s.name);

function normalizeQuestion(q: Question): PracticeFeedQuestion & {
  difficulty: 'easy' | 'medium' | 'hard';
  year?: number;
} {
  return {
    id: q.id,
    subjectCanonical: q.subject,
    subjectLabel: getShortSubjectLabel(q.subject),
    topicLabel: q.topic || q.subtopic || 'Core Syllabus',
    section: q.section || null,
    passageGroupId: q.passage_group_id || null,
    imageUrl: q.image_url || null,
    mediaType: q.media_type || (q.image_url ? 'image' : 'none'),
    mediaPayload: q.media_payload || null,
    variant: q.variant || 'original',
    parentQuestionId: q.parent_question_id || null,
    contentHash: q.content_hash || null,
    appearedYears: q.appeared_years,
    question: q.question,
    options: q.options,
    answer: q.answer,
    explanationShort:
      q.explanation_short ||
      `Option ${q.answer} is correct based on the official JAMB ${q.subject} syllabus.`,
    explanationFull:
      q.explanation ||
      q.explanation_short ||
      `Option ${q.answer} is the verified JAMB answer for ${q.topic || q.subject}.`,
    explanationPidgin:
      q.explanation_pidgin ||
      `Na Option ${q.answer} be the correct answer for dis ${q.subject} question.`,
    difficulty: q.difficulty || 'medium',
    year: q.year,
  };
}

let cachedSeedQuestions: (PracticeFeedQuestion & {
  difficulty: 'easy' | 'medium' | 'hard';
  year?: number;
})[] | null = null;
let cachedSeedRevision = -1;

function isPlayableQuestionItem(q: {
  question?: string;
  options?: Partial<Record<'A' | 'B' | 'C' | 'D', string>>;
  answer?: string;
  imageUrl?: string | null;
  mediaPayload?: QuestionMediaPayload | null;
}): boolean {
  const stem = String(q.question || '').trim();
  const ans = String(q.answer || '').trim().toUpperCase();
  const opts = q.options;
  if (!stem || !['A', 'B', 'C', 'D'].includes(ans) || !opts) return false;
  if (
    !String(opts.A || '').trim() ||
    !String(opts.B || '').trim() ||
    !String(opts.C || '').trim() ||
    !String(opts.D || '').trim()
  ) {
    return false;
  }
  return !isQuestionMissingRequiredMedia(stem, q.imageUrl, q.mediaPayload);
}

export function getAllNormalizedQuestions() {
  const currentRevision = getClientSeedQuestionsRevision();
  if (!cachedSeedQuestions || cachedSeedRevision !== currentRevision) {
    cachedSeedQuestions = getClientSeedQuestions()
      .map(normalizeQuestion)
      .filter(isPlayableQuestionItem);
    cachedSeedRevision = currentRevision;
  }
  const liveCached = loadCachedLiveQuestions();
  if (liveCached.length === 0) {
    return cachedSeedQuestions;
  }
  const byId = new Map<
    string,
    PracticeFeedQuestion & { difficulty: 'easy' | 'medium' | 'hard'; year?: number }
  >();
  for (const item of liveCached) {
    if (
      isStarterPlaceholderQuestionId(item.id) ||
      item.source === 'seed' ||
      item.source === 'curated' ||
      !isPlayableQuestionItem(item)
    ) {
      continue;
    }
    byId.set(item.id, {
      ...item,
      difficulty: item.difficulty || 'medium',
      year: item.year,
    });
  }
  for (const seed of cachedSeedQuestions) {
    if (!byId.has(seed.id)) {
      byId.set(seed.id, seed);
    }
  }
  return Array.from(byId.values());
}

/**
 * Scans the real JAMB question bank for all available past years across the
 * candidate's 4 chosen subjects so the CBT Year Picker shows truthful coverage.
 */
export function getAvailableCbtYearsForSubjects(chosenSubjects: string[]): CbtYearOption[] {
  const orderedSubjects = getOrderedCbtSubjects(chosenSubjects);
  const byYear = new Map<number, { subjects: Set<string>; count: number }>();

  // 1. Seed with lightweight pre-indexed catalog metadata (covers all 14 subjects & years synchronously)
  for (const cat of getCatalogAvailableCbtYears(orderedSubjects)) {
    byYear.set(cat.year, {
      subjects: new Set(cat.matchedSubjects),
      count: cat.questionCount,
    });
  }

  // 2. Merge any verified live Supabase cached originals not already represented
  const liveCached = loadCachedLiveQuestions();
  for (const q of liveCached) {
    if (!isOriginalVariant(q.variant)) continue;
    if (
      isStarterPlaceholderQuestionId(q.id) ||
      q.source === 'seed' ||
      q.source === 'curated' ||
      !isPlayableQuestionItem(q)
    ) {
      continue;
    }
    if (!q.year || q.year < 1978) continue;
    const matchedSubject = orderedSubjects.find((s) => subjectMatches(s, q.subjectCanonical));
    if (!matchedSubject) continue;
    const entry = byYear.get(q.year) || { subjects: new Set<string>(), count: 0 };
    if (!entry.subjects.has(matchedSubject)) {
      entry.subjects.add(matchedSubject);
      entry.count += 1;
      byYear.set(q.year, entry);
    }
  }

  return Array.from(byYear.entries())
    .map(([year, info]) => ({
      year,
      matchedSubjectsCount: info.subjects.size,
      matchedSubjects: Array.from(info.subjects),
      questionCount: info.count,
    }))
    .sort((a, b) => b.matchedSubjectsCount - a.matchedSubjectsCount || b.year - a.year);
}

function subjectMatches(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase() || toSubjectSlug(a) === toSubjectSlug(b);
}

function normalizeBaseQuestionId(id: string): string {
  return id.replace(/-(cbt-\d+|r\d+|y\d+)$/i, '');
}

function extractCanonicalQuestionNumber(id: string): number {
  const baseId = normalizeBaseQuestionId(id);
  const qMatch = baseId.match(/-Q(\d+)$/i);
  if (qMatch) {
    return Number.parseInt(qMatch[1], 10);
  }
  const trailingMatch = baseId.match(/(\d+)$/);
  if (trailingMatch) {
    return Number.parseInt(trailingMatch[1], 10);
  }
  return Number.MAX_SAFE_INTEGER;
}

function filterUniqueSubjectQuestions(
  subjectCanonical: string,
  options?: {
    topics?: string[];
    difficulty?: 'mix' | 'easy' | 'medium' | 'hard';
    year?: number | null;
    sourcePool?: AdaptivePoolMode;
  }
): (PracticeFeedQuestion & { difficulty: 'easy' | 'medium' | 'hard'; year?: number })[] {
  const sourcePool: AdaptivePoolMode = options?.sourcePool || 'original_past_years';
  const all = getAllNormalizedQuestions();

  // Strict subject boundary — never silently fall back to other subjects
  let pool = all.filter((q) => subjectMatches(q.subjectCanonical, subjectCanonical));
  if (pool.length === 0) {
    return [];
  }

  // Strict pool separation: CBT & Original Past Years accept ONLY pure authentic originals
  if (sourcePool === 'original_past_years') {
    pool = pool.filter(
      (q) => isOriginalVariant(q.variant) && !isStarterPlaceholderQuestionId(q.id)
    );
  }

  // Strict year filter (zero silent cross-year backfill)
  if (typeof options?.year === 'number' && options.year > 0) {
    pool = pool.filter((q) => q.year === options.year);
  }

  // Strict canonical topic matching (never drop selected topics silently)
  if (options?.topics && options.topics.length > 0) {
    pool = pool.filter((q) =>
      options.topics!.some((targetTopic) =>
        topicsMatch(subjectCanonical, q.topicLabel, targetTopic, q.question)
      )
    );
  }

  // Strict difficulty matching when explicit tier is requested
  if (options?.difficulty && options.difficulty !== 'mix') {
    pool = pool.filter((q) => q.difficulty === options.difficulty);
  }

  // Deduplicate strictly by canonical base ID and content hash (zero synthetic repeats)
  const seenIds = new Set<string>();
  const seenHashes = new Set<string>();
  const unique: (PracticeFeedQuestion & {
    difficulty: 'easy' | 'medium' | 'hard';
    year?: number;
  })[] = [];

  for (const q of pool) {
    const baseId = normalizeBaseQuestionId(q.id);
    if (seenIds.has(baseId)) continue;
    if (q.contentHash && seenHashes.has(q.contentHash)) continue;
    seenIds.add(baseId);
    if (q.contentHash) seenHashes.add(q.contentHash);
    unique.push(q);
  }

  return unique;
}

export function getQuestionsForSubject(
  subjectCanonical: string,
  count: number,
  options?: {
    topics?: string[];
    difficulty?: 'mix' | 'easy' | 'medium' | 'hard';
    year?: number | null;
    sourcePool?: AdaptivePoolMode;
  }
): (PracticeFeedQuestion & { difficulty: 'easy' | 'medium' | 'hard'; year?: number })[] {
  const sourcePool: AdaptivePoolMode = options?.sourcePool || 'original_past_years';
  const uniquePool = filterUniqueSubjectQuestions(subjectCanonical, options);
  if (uniquePool.length === 0 || count <= 0) {
    return [];
  }

  // Specific Past JAMB Year papers must NEVER be shuffled or re-ordered by seen/weak history:
  // restarting the same year must always open at Question 1 in exact canonical paper sequence.
  if (typeof options?.year === 'number' && options.year > 0) {
    const canonicalOrdered = [...uniquePool].sort((a, b) => {
      const numDiff =
        extractCanonicalQuestionNumber(a.id) - extractCanonicalQuestionNumber(b.id);
      if (numDiff !== 0) return numDiff;
      return normalizeBaseQuestionId(a.id).localeCompare(normalizeBaseQuestionId(b.id));
    });
    return canonicalOrdered.slice(0, Math.min(count, canonicalOrdered.length));
  }

  const targetTier =
    options?.difficulty && options.difficulty !== 'mix'
      ? difficultyToTwinTier(options.difficulty)
      : resolveAdaptiveTargetTier({ subjectCanonical }).targetTier;

  const ranked = rankAdaptiveCandidates(uniquePool, {
    targetTier,
    seen: getSeenQuestionMemory(),
    preferPool: sourcePool,
    allowOriginalFallback: sourcePool === 'adaptive_twins',
  }).ordered;

  const orderedPool = ranked.length > 0 ? ranked : uniquePool;
  return orderedPool.slice(0, Math.min(count, orderedPool.length));
}

export interface CbtSubjectAvailability {
  subjectCanonical: string;
  subjectLabel: string;
  targetCount: number;
  availableCount: number;
  rawAuthenticCount: number;
  hasDirectPaper: boolean;
}

export interface CbtAvailabilityReport {
  sourceMode: CbtSourceMode;
  selectedYear: number | null;
  preset: CbtMockPreset;
  totalTarget: number;
  totalAvailable: number;
  matchedSubjectsCount: number;
  isPartial: boolean;
  perSubject: CbtSubjectAvailability[];
}

function getOrderedCbtSubjects(chosenSubjects: string[]): string[] {
  const orderedSubjects = Array.from(
    new Set([
      'English Language',
      ...chosenSubjects.filter((s) => s && s !== 'English Language'),
    ])
  ).slice(0, 4);

  while (orderedSubjects.length < 4) {
    const fallback = ['Mathematics', 'Physics', 'Chemistry', 'Biology'].find(
      (s) => !orderedSubjects.includes(s)
    );
    if (fallback) orderedSubjects.push(fallback);
    else break;
  }

  return orderedSubjects;
}

/**
 * Inspects exact authentic `original` question availability across the candidate's
 * 4 CBT subjects for either Curriculum Shuffle or a specific Past JAMB Year.
 */
export function getCbtAvailabilityReport(
  chosenSubjects: string[],
  preset: CbtMockPreset,
  sourceMode: CbtSourceMode,
  year?: number | null
): CbtAvailabilityReport {
  const orderedSubjects = getOrderedCbtSubjects(chosenSubjects);
  const targetYear = sourceMode === 'year' && typeof year === 'number' && year > 0 ? year : null;

  const loadedSlugs = new Set(getLoadedSubjectSlugs());

  const perSubject: CbtSubjectAvailability[] = orderedSubjects.map((subject) => {
    const targetCount = preset === 'full_180' ? (subject === 'English Language' ? 60 : 40) : 10;
    const slug = toSubjectSlug(subject);
    const hydratedCount = filterUniqueSubjectQuestions(subject, {
      year: targetYear,
      sourcePool: 'original_past_years',
    }).length;

    let rawAuthenticCount = hydratedCount;
    if (rawAuthenticCount === 0 && !loadedSlugs.has(slug)) {
      const meta = CATALOG_SUBJECT_METADATA.find((m) => m.subjectSlug === slug);
      if (meta) {
        if (targetYear) {
          rawAuthenticCount = meta.years.find((y) => y.year === targetYear)?.originalQuestions || 0;
        } else {
          rawAuthenticCount = meta.years.reduce((sum, y) => sum + (y.originalQuestions || 0), 0);
        }
      }
    }

    const availableCount = Math.min(targetCount, rawAuthenticCount);
    return {
      subjectCanonical: subject,
      subjectLabel: getShortSubjectLabel(subject),
      targetCount,
      availableCount,
      rawAuthenticCount,
      hasDirectPaper: rawAuthenticCount > 0,
    };
  });

  const totalTarget = perSubject.reduce((sum, s) => sum + s.targetCount, 0);
  const totalAvailable = perSubject.reduce((sum, s) => sum + s.availableCount, 0);
  const matchedSubjectsCount = perSubject.filter((s) => s.hasDirectPaper).length;

  return {
    sourceMode,
    selectedYear: targetYear,
    preset,
    totalTarget,
    totalAvailable,
    matchedSubjectsCount,
    isPartial: totalAvailable < totalTarget || matchedSubjectsCount < orderedSubjects.length,
    perSubject,
  };
}

/**
 * Builds an authentic JAMB UTME CBT mock deck strictly from `original` past questions:
 * - `full_180`: up to 60 English + 40 × 3 remaining chosen subjects (120 mins)
 * - `quick_40`: up to 10 × 4 chosen subjects (30 mins)
 * Zero synthetic starter placeholders, zero duplicate cloning, and zero silent cross-year backfill.
 */
export function buildCbtMockDeck(
  chosenSubjects: string[],
  preset: CbtMockPreset,
  options?: {
    source?: CbtSourceMode;
    year?: number | null;
  }
): CbtExamQuestion[] {
  const orderedSubjects = getOrderedCbtSubjects(chosenSubjects);
  const targetYear = options?.source === 'year' && options?.year ? options.year : null;
  const deck: CbtExamQuestion[] = [];
  let examIndex = 0;

  orderedSubjects.forEach((subject) => {
    const perSubjectCount =
      preset === 'full_180' ? (subject === 'English Language' ? 60 : 40) : 10;
    const questions = getQuestionsForSubject(subject, perSubjectCount, {
      year: targetYear,
      sourcePool: 'original_past_years',
    });
    questions.forEach((q, subIdx) => {
      deck.push({
        ...q,
        id: `${q.id}-cbt-${examIndex}`,
        examIndex,
        subjectOrderIndex: subIdx,
        subjectCanonical: subject,
        subjectLabel: getShortSubjectLabel(subject),
      });
      examIndex += 1;
    });
  });

  return deck;
}

export function gradeCbtExam(params: {
  preset: CbtMockPreset;
  sourceMode?: CbtSourceMode;
  selectedYear?: number | null;
  deck: CbtExamQuestion[];
  answers: Record<number, 'A' | 'B' | 'C' | 'D'>;
  flagged: Record<number, boolean>;
  durationUsedSeconds: number;
  timeLimitSeconds: number;
}): CbtMockResult {
  const {
    preset,
    sourceMode = 'shuffle',
    selectedYear = null,
    deck,
    answers,
    flagged,
    durationUsedSeconds,
    timeLimitSeconds,
  } = params;

  const bySubject = new Map<
    string,
    { subjectCanonical: string; subjectLabel: string; correct: number; total: number; answered: number }
  >();

  const reviewItems: CbtReviewItem[] = deck.map((q, idx) => {
    const selectedOption = answers[idx] ?? null;
    const isCorrect = selectedOption === q.answer;
    const isFlagged = Boolean(flagged[idx]);

    const bucket = bySubject.get(q.subjectCanonical) || {
      subjectCanonical: q.subjectCanonical,
      subjectLabel: q.subjectLabel,
      correct: 0,
      total: 0,
      answered: 0,
    };
    bucket.total += 1;
    if (selectedOption) bucket.answered += 1;
    if (isCorrect) bucket.correct += 1;
    bySubject.set(q.subjectCanonical, bucket);

    if (selectedOption) {
      recordSeenQuestion(q.id.replace(/-cbt-\d+$/, ''), q.contentHash);
      recordStudyActivity({
        questionId: q.id,
        subject: q.subjectCanonical,
        topic: q.topicLabel,
        selectedOption,
        isCorrect,
        mode: 'cbt',
        variant: q.variant,
        difficulty: q.difficulty,
        elapsedSeconds: Math.max(
          8,
          Math.round(durationUsedSeconds / Math.max(1, deck.length))
        ),
        skipStudySeconds: true,
      });
      if (!isCorrect) {
        recordMistakeInVault(q, selectedOption);
      }
    }

    return {
      question: q,
      selectedOption,
      isCorrect,
      isFlagged,
    };
  });

  const subjectScores: CbtSubjectScore[] = Array.from(bySubject.values()).map(b => ({
    ...b,
    scaledScore100: b.total > 0 ? Math.round((b.correct / b.total) * 100) : 0,
  }));

  const totalQuestions = deck.length;
  const answeredCount = reviewItems.filter(r => r.selectedOption !== null).length;
  const correctCount = reviewItems.filter(r => r.isCorrect).length;
  const accuracyPercent = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
  const scaledUtme400 = subjectScores.reduce((sum, s) => sum + s.scaledScore100, 0);

  const weakest =
    [...subjectScores].sort((a, b) => a.scaledScore100 - b.scaledScore100)[0] || subjectScores[0];

  const baseTitle =
    preset === 'full_180' ? 'Full JAMB UTME Mock (180Q)' : 'Quick CBT Mock (40Q)';
  const sourcePrefix =
    sourceMode === 'year' && selectedYear
      ? `${selectedYear} Past Paper · `
      : 'Curriculum Shuffle · ';

  const result: CbtMockResult = {
    id: `cbt-${Date.now()}`,
    preset,
    sourceMode,
    selectedYear,
    title: `${sourcePrefix}${baseTitle}`,
    completedAt: new Date().toISOString(),
    totalQuestions,
    answeredCount,
    correctCount,
    accuracyPercent,
    scaledUtme400,
    durationUsedSeconds,
    timeLimitSeconds,
    subjectScores,
    weakestSubjectCanonical: weakest?.subjectCanonical || 'Chemistry',
    weakestSubjectLabel: weakest?.subjectLabel || 'Chemistry',
    reviewItems,
  };

  saveCbtMockResult(result);
  void flushOfflineActivityQueue();
  void syncGamificationSnapshot();
  return result;
}

export async function gradeCbtExamAuthoritative(params: {
  preset: CbtMockPreset;
  sourceMode?: CbtSourceMode;
  selectedYear?: number | null;
  deck: CbtExamQuestion[];
  answers: Record<number, 'A' | 'B' | 'C' | 'D'>;
  flagged: Record<number, boolean>;
  durationUsedSeconds: number;
  timeLimitSeconds: number;
}): Promise<CbtMockResult> {
  const {
    preset,
    sourceMode = 'shuffle',
    selectedYear = null,
    deck,
    answers,
    flagged,
    durationUsedSeconds,
    timeLimitSeconds,
  } = params;

  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  const token = isOnline ? await getAccessToken().catch(() => null) : null;

  if (isOnline && token && deck.length > 0) {
    const sessionRunId = `cbt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const subjects = Array.from(
      new Set(deck.map((q) => q.subjectCanonical).filter(Boolean))
    ).slice(0, 4);

    const res = await apiPostJson<{
      authoritative?: boolean;
      result?: {
        id?: string;
        preset?: CbtMockPreset;
        sourceMode?: CbtSourceMode;
        selectedYear?: number | null;
        title?: string;
        completedAt?: string;
        totalQuestions?: number;
        answeredCount?: number;
        correctCount?: number;
        accuracyPercent?: number;
        scaledUtme400?: number;
        durationUsedSeconds?: number;
        timeLimitSeconds?: number;
        subjectScores?: CbtSubjectScore[];
        weakestSubjectCanonical?: string;
        weakestSubjectLabel?: string;
        items?: Array<{
          questionId: string;
          selectedOption: 'A' | 'B' | 'C' | 'D' | null;
          isCorrect: boolean;
          verifiedKey?: boolean;
          correctOption?: 'A' | 'B' | 'C' | 'D' | null;
          explanationShort?: string | null;
          isFlagged?: boolean;
        }>;
      };
      summary?: ServerProgressReconciliationInput;
    }>('/api/learning/cbt/grade', {
      sessionRunId,
      preset,
      sourceMode,
      ...(sourceMode === 'year' && selectedYear ? { selectedYear } : {}),
      durationUsedSeconds: Math.max(1, Math.round(durationUsedSeconds)),
      timeLimitSeconds: Math.max(60, Math.round(timeLimitSeconds)),
      ...(subjects.length > 0 ? { subjects } : {}),
      items: deck.map((q, idx) => ({
        questionId: q.id,
        selectedOption: answers[idx] ?? null,
        isFlagged: Boolean(flagged[idx]),
        subject: q.subjectCanonical,
        topic: q.topicLabel,
      })),
    });

    if (res.ok && res.data?.authoritative && res.data?.result) {
      const serverRes = res.data.result;
      const serverItems = Array.isArray(serverRes.items) ? serverRes.items : [];

      const reviewItems: CbtReviewItem[] = deck.map((q, idx) => {
        const srvItem = serverItems[idx];
        const selectedOption = answers[idx] ?? null;
        const verifiedCorrectOption =
          srvItem?.correctOption && ['A', 'B', 'C', 'D'].includes(srvItem.correctOption)
            ? srvItem.correctOption
            : q.answer;
        const reconciledQ: CbtExamQuestion =
          srvItem?.verifiedKey && srvItem?.correctOption
            ? {
                ...q,
                answer: verifiedCorrectOption,
                explanationShort: srvItem.explanationShort || q.explanationShort,
              }
            : q;
        const isCorrect =
          typeof srvItem?.isCorrect === 'boolean' && srvItem?.verifiedKey
            ? srvItem.isCorrect
            : selectedOption === reconciledQ.answer;

        if (selectedOption) {
          recordSeenQuestion(reconciledQ.id.replace(/-cbt-\d+$/, ''), reconciledQ.contentHash);
          if (!isCorrect) {
            recordMistakeInVault(reconciledQ, selectedOption);
          }
        }

        return {
          question: reconciledQ,
          selectedOption,
          isCorrect,
          isFlagged: Boolean(flagged[idx]),
        };
      });

      const fallbackBaseTitle =
        preset === 'full_180' ? 'Full JAMB UTME Mock (180Q)' : 'Quick CBT Mock (40Q)';
      const fallbackPrefix =
        sourceMode === 'year' && selectedYear
          ? `${selectedYear} Past Paper · `
          : 'Curriculum Shuffle · ';

      const subjectScores =
        Array.isArray(serverRes.subjectScores) && serverRes.subjectScores.length > 0
          ? serverRes.subjectScores
          : [];
      const totalQuestions = serverRes.totalQuestions ?? deck.length;
      const answeredCount =
        serverRes.answeredCount ?? reviewItems.filter((r) => r.selectedOption !== null).length;
      const correctCount =
        serverRes.correctCount ?? reviewItems.filter((r) => r.isCorrect).length;
      const accuracyPercent =
        serverRes.accuracyPercent ??
        (totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0);
      const scaledUtme400 =
        serverRes.scaledUtme400 ??
        (subjectScores.length === 4
          ? subjectScores.reduce((sum, s) => sum + s.scaledScore100, 0)
          : totalQuestions > 0
          ? Math.round((correctCount / totalQuestions) * 400)
          : 0);

      const result: CbtMockResult = {
        id: serverRes.id || sessionRunId,
        preset,
        sourceMode,
        selectedYear,
        title: serverRes.title || `${fallbackPrefix}${fallbackBaseTitle}`,
        completedAt: serverRes.completedAt || new Date().toISOString(),
        totalQuestions,
        answeredCount,
        correctCount,
        accuracyPercent,
        scaledUtme400,
        durationUsedSeconds,
        timeLimitSeconds,
        subjectScores,
        weakestSubjectCanonical: serverRes.weakestSubjectCanonical || 'Chemistry',
        weakestSubjectLabel: serverRes.weakestSubjectLabel || 'Chemistry',
        reviewItems,
      };

      saveCbtMockResult(result, { skipLocalXpEvent: true });
      if (res.data.summary) {
        reconcileServerProgressSummary(res.data.summary);
      }
      void syncGamificationSnapshot();
      return result;
    }
  }

  return gradeCbtExam(params);
}

export async function gradeCustomPracticeAuthoritative(params: {
  config: CustomPracticeConfig;
  deck: PracticeFeedQuestion[];
  answers: Record<number, 'A' | 'B' | 'C' | 'D'>;
  durationUsedSeconds: number;
}): Promise<{
  authoritative: boolean;
  correctCount: number;
  totalQuestions: number;
  accuracyPercent: number;
  gradedDeck: PracticeFeedQuestion[];
}> {
  const { config, deck, answers, durationUsedSeconds } = params;
  const totalQuestions = deck.length;
  const answeredCount = Object.keys(answers).length;
  const safeDuration = Math.max(15, Math.round(durationUsedSeconds || 15));

  const recordCooldownsForAnswered = (sourceDeck: PracticeFeedQuestion[]) => {
    const cooledPairs = new Set<string>();
    sourceDeck.forEach((q, idx) => {
      if (!answers[idx]) return;
      const subj = q.subjectCanonical?.trim();
      const topic = q.topicLabel?.trim();
      if (!subj || !topic) return;
      const pairKey = `${subj.toLowerCase()}::${topic.toLowerCase()}`;
      if (!cooledPairs.has(pairKey)) {
        cooledPairs.add(pairKey);
        recordTopicPracticeCooldown(subj, topic);
      }
    });
  };

  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  const token = isOnline ? await getAccessToken().catch(() => null) : null;

  if (isOnline && token && deck.length > 0) {
    const sessionRunId = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const subjects = Array.from(
      new Set(
        (config.subjects?.length ? config.subjects : deck.map((q) => q.subjectCanonical)).filter(
          Boolean
        )
      )
    ).slice(0, 14);

    const res = await apiPostJson<{
      authoritative?: boolean;
      result?: {
        correctCount?: number;
        totalQuestions?: number;
        accuracyPercent?: number;
        items?: Array<{
          questionId: string;
          selectedOption: 'A' | 'B' | 'C' | 'D' | null;
          isCorrect: boolean;
          verifiedKey?: boolean;
          correctOption?: 'A' | 'B' | 'C' | 'D' | null;
          explanationShort?: string | null;
        }>;
      };
      summary?: ServerProgressReconciliationInput;
    }>('/api/learning/custom/grade', {
      sessionRunId,
      ...(subjects.length > 0 ? { subjects } : {}),
      ...(typeof config.onlyMistakesOrSaved === 'boolean'
        ? { onlyMistakesOrSaved: config.onlyMistakesOrSaved }
        : {}),
      durationUsedSeconds: safeDuration,
      items: deck.map((q, idx) => ({
        questionId: q.id,
        selectedOption: answers[idx] ?? null,
        subject: q.subjectCanonical,
        topic: q.topicLabel,
      })),
    });

    if (res.ok && res.data?.authoritative && res.data?.result) {
      const serverItems = Array.isArray(res.data.result.items) ? res.data.result.items : [];
      const gradedDeck: PracticeFeedQuestion[] = deck.map((q, idx) => {
        const srv = serverItems[idx];
        const picked = answers[idx] ?? null;
        const verifiedAns =
          srv?.verifiedKey && srv?.correctOption && ['A', 'B', 'C', 'D'].includes(srv.correctOption)
            ? srv.correctOption
            : q.answer;
        const updatedQ: PracticeFeedQuestion =
          srv?.verifiedKey && srv?.correctOption
            ? {
                ...q,
                answer: verifiedAns,
                explanationShort: srv.explanationShort || q.explanationShort,
              }
            : q;
        const isRight =
          typeof srv?.isCorrect === 'boolean' && srv?.verifiedKey
            ? srv.isCorrect
            : picked === updatedQ.answer;

        if (picked) {
          recordSeenQuestion(updatedQ.id, updatedQ.contentHash);
          if (!isRight && config.feedbackTiming !== 'instant') {
            recordMistakeInVault(updatedQ, picked);
          }
        }
        return updatedQ;
      });

      if (answeredCount > 0) {
        recordCooldownsForAnswered(gradedDeck);
      }
      if (res.data.summary) {
        reconcileServerProgressSummary(res.data.summary);
      }
      void syncGamificationSnapshot();

      const fallbackCorrect = gradedDeck.filter((q, idx) => answers[idx] === q.answer).length;
      const correctCount =
        typeof res.data.result.correctCount === 'number'
          ? res.data.result.correctCount
          : fallbackCorrect;
      const accuracyPercent =
        typeof res.data.result.accuracyPercent === 'number'
          ? res.data.result.accuracyPercent
          : totalQuestions > 0
          ? Math.round((correctCount / totalQuestions) * 100)
          : 0;

      return {
        authoritative: true,
        correctCount,
        totalQuestions,
        accuracyPercent,
        gradedDeck,
      };
    }
  }

  // Offline / unauthenticated fallback preserves seamless APK Custom Practice
  const perQuestionSec = Math.max(6, Math.round(safeDuration / Math.max(1, answeredCount)));
  let correctCount = 0;
  deck.forEach((q, idx) => {
    const picked = answers[idx];
    if (!picked) return;
    const isRight = picked === q.answer;
    if (isRight) {
      correctCount += 1;
    } else if (config.feedbackTiming !== 'instant') {
      recordMistakeInVault(q, picked);
    }
    recordSeenQuestion(q.id, q.contentHash);
    recordStudyActivity({
      questionId: q.id,
      subject: q.subjectCanonical,
      topic: q.topicLabel,
      selectedOption: picked,
      isCorrect: isRight,
      mode: 'custom',
      variant: q.variant,
      difficulty: q.difficulty,
      elapsedSeconds: perQuestionSec,
      skipStudySeconds: true,
    });
  });

  if (answeredCount > 0) {
    recordCooldownsForAnswered(deck);
    recordSessionDurationBonus({
      mode: 'custom',
      durationSeconds: safeDuration,
      skipStudySeconds: true,
    });
    void flushOfflineActivityQueue();
    void syncGamificationSnapshot();
  }

  const accuracyPercent =
    totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;

  return {
    authoritative: false,
    correctCount,
    totalQuestions,
    accuracyPercent,
    gradedDeck: deck,
  };
}

export function saveCbtMockResult(
  result: CbtMockResult,
  options?: { skipLocalXpEvent?: boolean }
): void {
  try {
    writeScopedItem(CBT_LAST_RESULT_KEY, JSON.stringify(result));
    const existing = loadCbtMockHistory();
    // Preserve full 180Q reviewItems script; deduplicate by id and keep up to 12 runs
    const fullHistory = [
      result,
      ...existing.filter((item) => item && item.id !== result.id),
    ].slice(0, 12);

    let persistedHistory = fullHistory;
    // If browser localStorage hits quota on large 180Q banks, drop oldest entries
    // rather than truncating reviewItems of the active script down to 40Q.
    let historySaved = false;
    while (!historySaved && persistedHistory.length >= 1) {
      try {
        writeScopedItem(CBT_HISTORY_KEY, JSON.stringify(persistedHistory));
        historySaved = true;
      } catch {
        if (persistedHistory.length === 1) break;
        persistedHistory = persistedHistory.slice(0, persistedHistory.length - 1);
      }
    }

    scheduleStudyVaultCloudSync({
      cbtHistory: persistedHistory,
      cbtLastResult: result,
    });

    if (!options?.skipLocalXpEvent) {
      // Credit CBT completion bonus XP without double-counting active foreground study seconds
      recordSessionDurationBonus({
        mode: 'cbt',
        durationSeconds: result.durationUsedSeconds,
        skipStudySeconds: true,
      });
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadLastCbtMockResult(): CbtMockResult | null {
  try {
    const raw = readScopedItem(CBT_LAST_RESULT_KEY);
    return raw ? (JSON.parse(raw) as CbtMockResult) : null;
  } catch {
    return null;
  }
}

export function loadCbtMockHistory(): CbtMockResult[] {
  try {
    const raw = readScopedItem(CBT_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CbtMockResult[]) : [];
  } catch {
    return [];
  }
}

// =========================================================================
// CUSTOM PRACTICE CONFIG & DECK BUILDER
// =========================================================================
export function saveCustomPracticeConfig(config: CustomPracticeConfig): void {
  try {
    writeScopedItem(CUSTOM_CONFIG_KEY, JSON.stringify(config));
    scheduleStudyVaultCloudSync({ customPracticeConfig: config });
  } catch {
    // ignore
  }
}

export function loadCustomPracticeConfig(defaultSubjects: string[]): CustomPracticeConfig {
  const fallback: CustomPracticeConfig = {
    subjects: defaultSubjects.slice(0, 2),
    topics: [],
    questionCount: 15,
    difficulty: 'mix',
    sourcePool: 'adaptive_twins',
    feedbackTiming: 'instant',
    timerMinutes: null,
  };
  try {
    const raw = readScopedItem(CUSTOM_CONFIG_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<CustomPracticeConfig>;
    return {
      ...fallback,
      ...parsed,
      sourcePool:
        parsed.sourcePool === 'original_past_years' ? 'original_past_years' : 'adaptive_twins',
      subjects:
        Array.isArray(parsed.subjects) && parsed.subjects.length > 0
          ? parsed.subjects
          : fallback.subjects,
      topics: Array.isArray(parsed.topics) ? parsed.topics : [],
    };
  } catch {
    return fallback;
  }
}

export interface CustomPracticeAvailability {
  totalAvailable: number;
  requestedTotal: number;
  perSubject: Array<{
    subjectCanonical: string;
    subjectLabel: string;
    available: number;
  }>;
}

function getMatchingMistakesAndSaved(
  config: CustomPracticeConfig
): PracticeFeedQuestion[] {
  const mistakes = loadMistakesVault();
  const savedIds = loadSavedQuestionIds();
  const all = getAllNormalizedQuestions();
  const savedQs = all.filter((q) => savedIds.includes(q.id));
  const rawMerged: (PracticeFeedQuestion & { difficulty?: 'easy' | 'medium' | 'hard' })[] = [
    ...mistakes.map((m) => ({
      id: m.questionId,
      subjectCanonical: m.subjectCanonical,
      subjectLabel: m.subjectLabel,
      topicLabel: m.topicLabel,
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
    })),
    ...savedQs,
  ];

  const seenIds = new Set<string>();
  const filtered: PracticeFeedQuestion[] = [];
  for (const item of rawMerged) {
    const baseId = normalizeBaseQuestionId(item.id);
    if (seenIds.has(baseId)) continue;
    if (
      config.subjects.length > 0 &&
      !config.subjects.some((s) => subjectMatches(s, item.subjectCanonical))
    ) {
      continue;
    }
    if (
      config.topics.length > 0 &&
      !config.topics.some((t) =>
        topicsMatch(item.subjectCanonical, item.topicLabel, t, item.question)
      )
    ) {
      continue;
    }
    if (config.difficulty && config.difficulty !== 'mix' && item.difficulty && item.difficulty !== config.difficulty) {
      continue;
    }
    seenIds.add(baseId);
    filtered.push(item);
  }

  return filtered;
}

/**
 * Inspects exact unique matching question counts for a Custom Practice configuration
 * without cloning or bypassing strict subject/topic/difficulty/sourcePool filters.
 */
export function inspectCustomPracticeAvailability(
  config: CustomPracticeConfig
): CustomPracticeAvailability {
  if (config.onlyMistakesOrSaved) {
    const matched = getMatchingMistakesAndSaved(config);
    const bySubj = new Map<string, number>();
    for (const q of matched) {
      bySubj.set(q.subjectCanonical, (bySubj.get(q.subjectCanonical) || 0) + 1);
    }
    return {
      totalAvailable: matched.length,
      requestedTotal: config.questionCount,
      perSubject: Array.from(bySubj.entries()).map(([subjectCanonical, available]) => ({
        subjectCanonical,
        subjectLabel: getShortSubjectLabel(subjectCanonical),
        available,
      })),
    };
  }

  const subjects =
    config.subjects.length > 0 ? config.subjects : ['English Language', 'Mathematics'];
  const sourcePool: AdaptivePoolMode =
    config.sourcePool === 'original_past_years' ? 'original_past_years' : 'adaptive_twins';

  const perSubject = subjects.map((subj) => {
    const available = filterUniqueSubjectQuestions(subj, {
      topics: config.topics,
      difficulty: config.difficulty,
      sourcePool,
    }).length;
    return {
      subjectCanonical: subj,
      subjectLabel: getShortSubjectLabel(subj),
      available,
    };
  });

  const totalAvailable = perSubject.reduce((sum, s) => sum + s.available, 0);
  return {
    totalAvailable,
    requestedTotal: config.questionCount,
    perSubject,
  };
}

export function buildCustomPracticeDeck(config: CustomPracticeConfig): PracticeFeedQuestion[] {
  if (config.onlyMistakesOrSaved) {
    const matched = getMatchingMistakesAndSaved(config);
    return matched.slice(0, Math.min(config.questionCount, matched.length));
  }

  const subjects =
    config.subjects.length > 0 ? config.subjects : ['English Language', 'Mathematics'];
  const sourcePool: AdaptivePoolMode =
    config.sourcePool === 'original_past_years' ? 'original_past_years' : 'adaptive_twins';

  const poolsBySubject = subjects.map((subj) =>
    getQuestionsForSubject(subj, config.questionCount, {
      topics: config.topics,
      difficulty: config.difficulty,
      sourcePool,
    })
  );

  const totalUniqueAvailable = poolsBySubject.reduce((sum, arr) => sum + arr.length, 0);
  if (totalUniqueAvailable === 0 || config.questionCount <= 0) {
    return [];
  }

  const targetTotal = Math.min(config.questionCount, totalUniqueAvailable);
  const picked: PracticeFeedQuestion[] = [];
  const pickedIds = new Set<string>();
  const cursors = new Array(poolsBySubject.length).fill(0);

  // Round-robin across selected subjects so surplus matching questions from one subject
  // fill remaining slots cleanly without ever repeating or dropping filters
  while (picked.length < targetTotal) {
    let progressed = false;
    for (let sIdx = 0; sIdx < poolsBySubject.length && picked.length < targetTotal; sIdx += 1) {
      const pool = poolsBySubject[sIdx];
      while (cursors[sIdx] < pool.length) {
        const candidate = pool[cursors[sIdx]];
        cursors[sIdx] += 1;
        const baseId = normalizeBaseQuestionId(candidate.id);
        if (pickedIds.has(baseId)) continue;
        pickedIds.add(baseId);
        picked.push(candidate);
        progressed = true;
        break;
      }
    }
    if (!progressed) break;
  }

  return picked.sort(() => Math.random() - 0.5);
}

export interface CustomRunSummary {
  id: string;
  completedAt: string;
  subjectsLabel: string;
  correctCount: number;
  totalQuestions: number;
  accuracyPercent: number;
}

export function recordCustomRunSummary(summary: CustomRunSummary): void {
  try {
    const prev = loadCustomRunHistory();
    const next = [summary, ...prev].slice(0, 8);
    writeScopedItem(CUSTOM_HISTORY_KEY, JSON.stringify(next));
    scheduleStudyVaultCloudSync({ customPracticeHistory: next });
  } catch {
    // ignore
  }
}

export function loadCustomRunHistory(): CustomRunSummary[] {
  try {
    const raw = readScopedItem(CUSTOM_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomRunSummary[]) : [];
  } catch {
    return [];
  }
}

// =========================================================================
// MISTAKES VAULT & SAVED QUESTIONS
// =========================================================================
export function loadMistakesVault(): MistakeVaultEntry[] {
  try {
    const raw = readScopedItem(MISTAKES_VAULT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MistakeVaultEntry[]) : [];
  } catch {
    return [];
  }
}

export function recordMistakeInVault(
  q: PracticeFeedQuestion,
  selectedOption?: 'A' | 'B' | 'C' | 'D'
): void {
  try {
    const current = loadMistakesVault();
    const existingIdx = current.findIndex(item => item.questionId === q.id);
    const resolvedSection = q.section ?? null;
    const resolvedImageUrl = q.imageUrl ?? null;
    const resolvedMediaType: QuestionMediaType =
      q.mediaType || (resolvedImageUrl ? 'image' : 'none');
    const resolvedMediaPayload = q.mediaPayload ?? null;

    if (existingIdx >= 0) {
      const existing = current[existingIdx];
      current[existingIdx] = {
        ...existing,
        section: resolvedSection ?? existing.section ?? null,
        imageUrl: resolvedImageUrl ?? existing.imageUrl ?? null,
        mediaType:
          resolvedMediaType !== 'none'
            ? resolvedMediaType
            : existing.mediaType || (existing.imageUrl ? 'image' : 'none'),
        mediaPayload: resolvedMediaPayload ?? existing.mediaPayload ?? null,
        lastSelectedOption: selectedOption,
        missedCount: existing.missedCount + 1,
        lastMissedAt: new Date().toISOString(),
      };
    } else {
      current.unshift({
        questionId: q.id,
        subjectCanonical: q.subjectCanonical,
        subjectLabel: q.subjectLabel,
        topicLabel: q.topicLabel,
        section: resolvedSection,
        imageUrl: resolvedImageUrl,
        mediaType: resolvedMediaType,
        mediaPayload: resolvedMediaPayload,
        question: q.question,
        options: q.options,
        answer: q.answer,
        lastSelectedOption: selectedOption,
        explanationShort: q.explanationShort,
        explanationFull: q.explanationFull,
        explanationPidgin: q.explanationPidgin,
        missedCount: 1,
        lastMissedAt: new Date().toISOString(),
      });
    }
    const nextVault = current.slice(0, 60);
    writeScopedItem(MISTAKES_VAULT_KEY, JSON.stringify(nextVault));
    scheduleStudyVaultCloudSync({ mistakesVault: nextVault });
  } catch {
    // ignore
  }
}

export function removeMistakeFromVault(questionId: string): MistakeVaultEntry[] {
  const next = loadMistakesVault().filter(m => m.questionId !== questionId);
  try {
    writeScopedItem(MISTAKES_VAULT_KEY, JSON.stringify(next));
    scheduleStudyVaultCloudSync({ mistakesVault: next });
  } catch {
    // ignore
  }
  return next;
}

export function getSavedQuestionsDetailed(): PracticeFeedQuestion[] {
  const savedIds = loadSavedQuestionIds();
  if (savedIds.length === 0) return [];
  const all = getAllNormalizedQuestions();
  const byId = new Map(all.map(q => [q.id, q]));
  const result: PracticeFeedQuestion[] = [];
  for (const id of savedIds) {
    const found = byId.get(id);
    if (found) result.push(found);
  }
  return result;
}

export { toggleSavedQuestionId };

// =========================================================================
// DIAGNOSTIC BASELINE
// =========================================================================
export function buildDiagnosticDeck(chosenSubjects: string[]): PracticeFeedQuestion[] {
  const ordered = Array.from(
    new Set(['English Language', ...chosenSubjects.filter(s => s !== 'English Language')])
  ).slice(0, 4);

  const deck: PracticeFeedQuestion[] = [];
  ordered.forEach(subj => {
    deck.push(...getQuestionsForSubject(subj, 3, { sourcePool: 'adaptive_twins' }));
  });
  return deck;
}

// `saveDiagnosticBaseline` & `loadDiagnosticBaseline` are re-exported from `./dailyFailurePlan`.

// =========================================================================
// NOTIFICATIONS & REMINDERS
// =========================================================================
const DEFAULT_NOTIFICATIONS: SabiNotificationItem[] = [
  {
    id: 'notif-streak-1',
    category: 'streak',
    title: 'Keep your study streak alive!',
    body: 'A quick 5-minute Smart Practice run today locks in your daily XP goal and protects your streak.',
    timeAgo: '12m ago',
    read: false,
    actionPath: '/practice?pace=smart',
    actionLabel: 'Start Smart Practice',
  },
  {
    id: 'notif-coach-1',
    category: 'coach',
    title: 'SABI Coach spotted a high-yield topic',
    body: 'Periodic Table Trends & Stoichiometry can lift your Chemistry mastery estimate fastest this week.',
    timeAgo: '2h ago',
    read: false,
    actionPath: '/recommendations',
    actionLabel: 'View Weak Areas',
  },
  {
    id: 'notif-cbt-1',
    category: 'cbt',
    title: 'Weekend CBT Simulator Ready',
    body: 'Test your stamina with a 40-question Quick Mock (30 min) or the full 180-question UTME Simulator.',
    timeAgo: 'Yesterday',
    read: true,
    actionPath: '/cbt',
    actionLabel: 'Open CBT Hub',
  },
  {
    id: 'notif-system-1',
    category: 'system',
    title: 'SABI AI Practice Studio is live',
    body: 'Customize how SABI focuses on your topics and subjects, then send your plan directly to SABI AI.',
    timeAgo: '2d ago',
    read: true,
    actionPath: '/settings/practice',
    actionLabel: 'Open AI Studio',
  },
];

export function loadNotifications(): SabiNotificationItem[] {
  try {
    const raw = readScopedItem(NOTIFICATIONS_KEY);
    if (!raw) return DEFAULT_NOTIFICATIONS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0
      ? (parsed as SabiNotificationItem[])
      : DEFAULT_NOTIFICATIONS;
  } catch {
    return DEFAULT_NOTIFICATIONS;
  }
}

export function saveNotifications(items: SabiNotificationItem[]): void {
  try {
    writeScopedItem(NOTIFICATIONS_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}
