import type { QuestionVariantType } from '../types';
import { readScopedItem, removeScopedItem, writeScopedItem } from './accountStorage';
import { getRealUserProgress } from './userProgressStore';
import {
  SCORE_PREDICTION_MIN_SUBJECT_DAYS,
  SCORE_PREDICTION_PRIOR_ATTEMPTS,
  SCORE_PREDICTION_PRIOR_CORRECT,
  SCORE_PREDICTION_REQUIRED_PRACTICE_DAYS,
  computeUnifiedBetaMastery,
} from '../../shared/scorePrediction';

type RealUserProgress = ReturnType<typeof getRealUserProgress>;

export type AdaptiveTwinTier = 'twin1' | 'twin2' | 'twin3';
export type AdaptiveDifficulty = 'easy' | 'medium' | 'hard';
export type MasteryStage = 'unassessed' | 'calibrating' | 'assessed';
export type AdaptivePoolMode = 'adaptive_twins' | 'original_past_years';

export const CALIBRATION_MIN_SOLVED = 15;
export const ADAPTIVE_TIER_MIN_SAMPLE = 5;
export const BAYESIAN_PRIOR_CORRECT = SCORE_PREDICTION_PRIOR_CORRECT;
export const BAYESIAN_PRIOR_ATTEMPTS = SCORE_PREDICTION_PRIOR_ATTEMPTS;
export const SEEN_QUESTIONS_STORAGE_KEY = 'sabi_seen_questions_v1';
const MAX_SEEN_IDS = 2500;
const MAX_SEEN_HASHES = 2500;

export interface BayesianMasteryEstimate {
  smoothedPercent: number;
  rawAccuracy: number | null;
  lowerBound: number;
  upperBound: number;
  masteryStage: MasteryStage;
  isCalibrating: boolean;
  calibrationTarget: number;
}

export interface TwinTierMeta {
  tier: AdaptiveTwinTier;
  difficulty: AdaptiveDifficulty;
  label: string;
  shortBadge: string;
  description: string;
}

export const TWIN_TIER_META: Record<AdaptiveTwinTier, TwinTierMeta> = {
  twin1: {
    tier: 'twin1',
    difficulty: 'easy',
    label: 'Foundation',
    shortBadge: 'Twin 1 · Easy',
    description: 'Core concept reinforcement to build solid accuracy.',
  },
  twin2: {
    tier: 'twin2',
    difficulty: 'medium',
    label: 'Standard',
    shortBadge: 'Twin 2 · Medium',
    description: 'Official JAMB UTME exam-standard challenge level.',
  },
  twin3: {
    tier: 'twin3',
    difficulty: 'hard',
    label: 'Challenge',
    shortBadge: 'Twin 3 · Hard',
    description: 'High-yield 300+ distinction-level JAMB drill.',
  },
};

export interface SeenQuestionMemory {
  ids: Set<string>;
  hashes: Set<string>;
}

interface StoredSeenQuestionsPayload {
  ids: string[];
  hashes: string[];
  updatedAt: string;
}

export interface AdaptiveTargetResolution {
  targetTier: AdaptiveTwinTier;
  targetDifficulty: AdaptiveDifficulty;
  reason: string;
  baselineAccuracy: number | null;
  sampleSize: number;
}

export interface AdaptiveCandidate {
  id: string;
  subjectCanonical: string;
  topicLabel: string;
  variant?: QuestionVariantType;
  difficulty?: AdaptiveDifficulty;
  contentHash?: string | null;
  passageGroupId?: string | null;
}

export function isTwinVariant(variant?: QuestionVariantType | null): variant is AdaptiveTwinTier {
  return variant === 'twin1' || variant === 'twin2' || variant === 'twin3';
}

export function isOriginalVariant(variant?: QuestionVariantType | null): boolean {
  return !variant || variant === 'original';
}

export function difficultyToTwinTier(difficulty?: AdaptiveDifficulty | null): AdaptiveTwinTier {
  if (difficulty === 'easy') return 'twin1';
  if (difficulty === 'hard') return 'twin3';
  return 'twin2';
}

export function twinTierToDifficulty(tier: AdaptiveTwinTier): AdaptiveDifficulty {
  return TWIN_TIER_META[tier].difficulty;
}

export function stepUpTwinTier(tier: AdaptiveTwinTier): AdaptiveTwinTier {
  if (tier === 'twin1') return 'twin2';
  return 'twin3';
}

export function stepDownTwinTier(tier: AdaptiveTwinTier): AdaptiveTwinTier {
  if (tier === 'twin3') return 'twin2';
  return 'twin1';
}

/**
 * Classifies a student's mastery honesty stage so SABI never shows misleading
 * fake 0% or overconfident 100% scores from small question samples.
 */
export function classifyMasteryStage(
  solved: number,
  hasDiagnosticBaseline = false,
  activePracticeDays = SCORE_PREDICTION_REQUIRED_PRACTICE_DAYS,
  subjectActiveDays = SCORE_PREDICTION_MIN_SUBJECT_DAYS
): MasteryStage {
  const safeSolved = Math.max(0, Math.floor(solved || 0));
  if (safeSolved === 0 && !hasDiagnosticBaseline) {
    return 'unassessed';
  }
  if (activePracticeDays < SCORE_PREDICTION_REQUIRED_PRACTICE_DAYS) {
    return 'calibrating';
  }
  if (
    safeSolved > 0 &&
    !hasDiagnosticBaseline &&
    (safeSolved < CALIBRATION_MIN_SOLVED || subjectActiveDays < SCORE_PREDICTION_MIN_SUBJECT_DAYS)
  ) {
    return 'calibrating';
  }
  return 'assessed';
}

/**
 * Computes unified Beta(5,5) subject mastery (`(weightedCorrect + 5) / (weightedAttempted + 10)`)
 * plus sample-size confidence bounds. Enforces both the 5-day overall practice gate and the
 * per-subject >= 2 active days + sample size calibration gate.
 */
export function computeBayesianSubjectMastery(
  correct: number,
  solved: number,
  diagnosticBaselinePercent?: number | null,
  activePracticeDays = SCORE_PREDICTION_REQUIRED_PRACTICE_DAYS,
  subjectActiveDays = SCORE_PREDICTION_MIN_SUBJECT_DAYS,
  weighted?: { weightedAttempted?: number; weightedCorrect?: number }
): BayesianMasteryEstimate {
  const safeSolved = Math.max(0, Math.floor(solved || 0));
  const safeCorrect = Math.max(0, Math.min(safeSolved, Math.floor(correct || 0)));
  const hasDiagnostic =
    typeof diagnosticBaselinePercent === 'number' && Number.isFinite(diagnosticBaselinePercent);
  const masteryStage = classifyMasteryStage(
    safeSolved,
    hasDiagnostic,
    activePracticeDays,
    subjectActiveDays
  );

  if (safeSolved === 0) {
    if (hasDiagnostic) {
      const baseline = Math.max(0, Math.min(100, Math.round(diagnosticBaselinePercent!)));
      return {
        smoothedPercent: baseline,
        rawAccuracy: baseline,
        lowerBound: Math.max(0, baseline - 12),
        upperBound: Math.min(100, baseline + 12),
        masteryStage,
        isCalibrating: masteryStage === 'calibrating',
        calibrationTarget: CALIBRATION_MIN_SOLVED,
      };
    }
    return {
      smoothedPercent: 0,
      rawAccuracy: null,
      lowerBound: 0,
      upperBound: 0,
      masteryStage: 'unassessed',
      isCalibrating: false,
      calibrationTarget: CALIBRATION_MIN_SOLVED,
    };
  }

  const beta = computeUnifiedBetaMastery({
    attempted: safeSolved,
    correct: safeCorrect,
    weightedAttempted: weighted?.weightedAttempted,
    weightedCorrect: weighted?.weightedCorrect,
  });
  const smoothedPercent = beta.percent;
  const spread = Math.max(
    4,
    Math.min(25, Math.round(35 / Math.sqrt(Math.max(1, beta.effectiveAttempted) + 2)))
  );

  return {
    smoothedPercent,
    rawAccuracy: beta.rawAccuracy,
    lowerBound: Math.max(0, smoothedPercent - spread),
    upperBound: Math.min(100, smoothedPercent + spread),
    masteryStage,
    isCalibrating: masteryStage === 'calibrating',
    calibrationTarget: CALIBRATION_MIN_SOLVED,
  };
}

function readSeenPayload(): StoredSeenQuestionsPayload {
  if (typeof window === 'undefined') {
    return { ids: [], hashes: [], updatedAt: '' };
  }
  try {
    const raw = readScopedItem(SEEN_QUESTIONS_STORAGE_KEY);
    if (!raw) return { ids: [], hashes: [], updatedAt: '' };
    const parsed = JSON.parse(raw) as Partial<StoredSeenQuestionsPayload>;
    return {
      ids: Array.isArray(parsed.ids) ? parsed.ids.filter((x): x is string => typeof x === 'string') : [],
      hashes: Array.isArray(parsed.hashes)
        ? parsed.hashes.filter((x): x is string => typeof x === 'string')
        : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return { ids: [], hashes: [], updatedAt: '' };
  }
}

function writeSeenPayload(payload: StoredSeenQuestionsPayload): void {
  if (typeof window === 'undefined') return;
  try {
    writeScopedItem(
      SEEN_QUESTIONS_STORAGE_KEY,
      JSON.stringify({
        ids: payload.ids.slice(-MAX_SEEN_IDS),
        hashes: payload.hashes.slice(-MAX_SEEN_HASHES),
        updatedAt: new Date().toISOString(),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function getSeenQuestionMemory(): SeenQuestionMemory {
  const payload = readSeenPayload();
  return {
    ids: new Set(payload.ids),
    hashes: new Set(payload.hashes),
  };
}

export function getRecentSeenQuestionIds(limit = 80): string[] {
  const payload = readSeenPayload();
  const capped = Math.max(1, Math.min(200, limit));
  return payload.ids.slice(-capped);
}

export function recordSeenQuestion(questionId: string, contentHash?: string | null): void {
  const cleanId = String(questionId || '').trim();
  const cleanHash = typeof contentHash === 'string' ? contentHash.trim() : '';
  if (!cleanId && !cleanHash) return;

  const payload = readSeenPayload();
  if (cleanId) {
    const nextIds = payload.ids.filter((id) => id !== cleanId);
    nextIds.push(cleanId);
    payload.ids = nextIds;
  }
  if (cleanHash) {
    const nextHashes = payload.hashes.filter((h) => h !== cleanHash);
    nextHashes.push(cleanHash);
    payload.hashes = nextHashes;
  }
  writeSeenPayload(payload);
}

export function clearSeenQuestionMemory(): void {
  if (typeof window === 'undefined') return;
  try {
    removeScopedItem(SEEN_QUESTIONS_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function isQuestionSeen(
  q: { id: string; contentHash?: string | null },
  seen: SeenQuestionMemory
): boolean {
  if (seen.ids.has(q.id)) return true;
  if (q.contentHash && seen.hashes.has(q.contentHash)) return true;
  return false;
}

/**
 * Resolves the student's real adaptive target tier (`twin1` Easy / `twin2` Medium / `twin3` Hard)
 * from genuine subject/topic accuracy plus live session streak momentum.
 */
export function resolveAdaptiveTargetTier(params: {
  subjectCanonical: string;
  topicLabel?: string;
  recentStreak?: number;
  lastWasCorrect?: boolean | null;
  currentTier?: AdaptiveTwinTier;
  difficultyPosture?: 'confidence' | 'adaptive' | 'challenge';
  progress?: RealUserProgress;
}): AdaptiveTargetResolution {
  const progress = params.progress || getRealUserProgress();
  const subjectStat = progress.subjectStats?.[params.subjectCanonical];
  const topicMap = progress.topicStats?.[params.subjectCanonical];
  const topicStat = params.topicLabel && topicMap ? topicMap[params.topicLabel] : undefined;

  let sampleSize = subjectStat?.solved || 0;
  let baselineAccuracy: number | null =
    sampleSize > 0
      ? Math.round(((subjectStat?.correct || 0) / Math.max(1, sampleSize)) * 100)
      : null;

  if (topicStat && topicStat.solved >= 3) {
    sampleSize = topicStat.solved;
    baselineAccuracy = Math.round((topicStat.correct / Math.max(1, topicStat.solved)) * 100);
  }

  let baselineTier: AdaptiveTwinTier = 'twin2';
  let reason = 'Calibrating at standard UTME level';

  if (baselineAccuracy === null || sampleSize < 3) {
    baselineTier = 'twin1';
    reason = 'Starting with foundation questions to calibrate your true level';
  } else if (baselineAccuracy < 50) {
    baselineTier = 'twin1';
    reason = `Rebuilding ${params.subjectCanonical} foundation (${baselineAccuracy}% real accuracy)`;
  } else if (baselineAccuracy >= 80 && sampleSize >= ADAPTIVE_TIER_MIN_SAMPLE) {
    baselineTier = 'twin3';
    reason = `Pushing to distinction level (${baselineAccuracy}% real accuracy)`;
  } else {
    baselineTier = 'twin2';
    reason = `Matching JAMB standard difficulty (${baselineAccuracy}% real accuracy)`;
  }

  if (!params.currentTier) {
    if (params.difficultyPosture === 'confidence') {
      baselineTier = baselineTier === 'twin3' ? 'twin2' : 'twin1';
      reason = 'Confidence-builder AI posture active — reinforcing core mastery first';
    } else if (params.difficultyPosture === 'challenge') {
      baselineTier = baselineAccuracy !== null && baselineAccuracy < 45 ? 'twin2' : 'twin3';
      reason = 'Challenge AI posture active — prioritizing high-yield 300+ traps';
    }
  }

  let targetTier: AdaptiveTwinTier = params.currentTier || baselineTier;

  if (params.lastWasCorrect === false) {
    targetTier = stepDownTwinTier(targetTier);
    reason = 'Stepping down one tier to reinforce this concept after a miss';
  } else if (params.lastWasCorrect === true && (params.recentStreak || 0) >= 2) {
    targetTier = stepUpTwinTier(targetTier);
    reason = `${params.recentStreak}x streak — stepping up difficulty to sharpen JAMB speed`;
  } else if (!params.currentTier) {
    targetTier = baselineTier;
  }

  return {
    targetTier,
    targetDifficulty: twinTierToDifficulty(targetTier),
    reason,
    baselineAccuracy,
    sampleSize,
  };
}

function shuffleLocal<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Ranks and deduplicates a candidate pool according to strict pool separation
 * (`adaptive_twins` vs `original_past_years`), unseen-first zero-repeat rules,
 * weak-topic priority, and adaptive difficulty tier matching.
 */
export function rankAdaptiveCandidates<T extends AdaptiveCandidate>(
  candidates: T[],
  options: {
    targetTier: AdaptiveTwinTier;
    weakTopicSet?: Set<string>;
    seen?: SeenQuestionMemory;
    preferPool?: AdaptivePoolMode;
    allowOriginalFallback?: boolean;
    preserveOrderWithinBucket?: boolean;
  }
): {
  ordered: T[];
  usedOriginalFallback: boolean;
  exhaustedUnseen: boolean;
} {
  const preferPool = options.preferPool || 'adaptive_twins';
  const allowOriginalFallback = options.allowOriginalFallback !== false;
  const seen = options.seen || getSeenQuestionMemory();
  const weakSet = options.weakTopicSet || new Set<string>();
  const targetDifficulty = twinTierToDifficulty(options.targetTier);

  const maybeShuffle = (arr: T[]) =>
    options.preserveOrderWithinBucket ? [...arr] : shuffleLocal(arr);

  const dedupedCandidates: T[] = [];
  const localIds = new Set<string>();
  const localHashes = new Set<string>();
  for (const item of candidates) {
    if (localIds.has(item.id)) continue;
    if (item.contentHash && localHashes.has(item.contentHash)) continue;
    localIds.add(item.id);
    if (item.contentHash) localHashes.add(item.contentHash);
    dedupedCandidates.push(item);
  }

  if (preferPool === 'original_past_years') {
    const originalsOnly = dedupedCandidates.filter((q) => isOriginalVariant(q.variant));
    const unseenOriginals = originalsOnly.filter((q) => !isQuestionSeen(q, seen));
    const seenOriginals = originalsOnly.filter((q) => isQuestionSeen(q, seen));

    const sortByWeak = (list: T[]) => [
      ...maybeShuffle(list.filter((q) => weakSet.has(q.topicLabel.toLowerCase()))),
      ...maybeShuffle(list.filter((q) => !weakSet.has(q.topicLabel.toLowerCase()))),
    ];

    return {
      ordered: [...sortByWeak(unseenOriginals), ...sortByWeak(seenOriginals)],
      usedOriginalFallback: false,
      exhaustedUnseen: unseenOriginals.length === 0 && seenOriginals.length > 0,
    };
  }

  // Adaptive Twins pool: strictly prioritize unseen twins matching targetTier first
  const unseenTwinsExact: T[] = [];
  const unseenTwinsOther: T[] = [];
  const unseenOriginalsExact: T[] = [];
  const unseenOriginalsOther: T[] = [];
  const seenTwinsExact: T[] = [];
  const seenTwinsOther: T[] = [];
  const seenOriginals: T[] = [];

  for (const q of dedupedCandidates) {
    const seenBefore = isQuestionSeen(q, seen);
    const twin = isTwinVariant(q.variant);
    const diffMatch = (q.difficulty || 'medium') === targetDifficulty;

    if (!seenBefore) {
      if (twin) {
        if (q.variant === options.targetTier) unseenTwinsExact.push(q);
        else unseenTwinsOther.push(q);
      } else if (allowOriginalFallback) {
        if (diffMatch) unseenOriginalsExact.push(q);
        else unseenOriginalsOther.push(q);
      }
    } else if (twin) {
      if (q.variant === options.targetTier) seenTwinsExact.push(q);
      else seenTwinsOther.push(q);
    } else if (allowOriginalFallback) {
      seenOriginals.push(q);
    }
  }

  const prioritizeWeak = (list: T[]) => [
    ...maybeShuffle(list.filter((q) => weakSet.has(q.topicLabel.toLowerCase()))),
    ...maybeShuffle(list.filter((q) => !weakSet.has(q.topicLabel.toLowerCase()))),
  ];

  const ordered = [
    ...prioritizeWeak(unseenTwinsExact),
    ...prioritizeWeak(unseenTwinsOther),
    ...prioritizeWeak(unseenOriginalsExact),
    ...prioritizeWeak(unseenOriginalsOther),
    ...prioritizeWeak(seenTwinsExact),
    ...prioritizeWeak(seenTwinsOther),
    ...prioritizeWeak(seenOriginals),
  ];

  const hasAnyUnseenTwins = unseenTwinsExact.length > 0 || unseenTwinsOther.length > 0;
  const hasAnyUnseen =
    hasAnyUnseenTwins || unseenOriginalsExact.length > 0 || unseenOriginalsOther.length > 0;

  return {
    ordered,
    usedOriginalFallback: !hasAnyUnseenTwins && ordered.length > 0,
    exhaustedUnseen: !hasAnyUnseen && ordered.length > 0,
  };
}

/**
 * Dynamically re-orders the upcoming Smart Practice queue right after the student
 * answers a question, so the very next card reflects their live adaptive tier
 * (`twin1` Easy / `twin2` Medium / `twin3` Hard) while keeping shared comprehension
 * passages contiguous and never repeating seen questions.
 */
export function adaptUpcomingQueue<T extends AdaptiveCandidate>(
  deck: T[],
  currentIndex: number,
  options: {
    targetTier: AdaptiveTwinTier;
    weakTopicSet?: Set<string>;
    seen?: SeenQuestionMemory;
    activePassageGroupId?: string | null;
  }
): T[] {
  if (currentIndex + 1 >= deck.length) return deck;

  const head = deck.slice(0, currentIndex + 1);
  const upcoming = deck.slice(currentIndex + 1);
  const seen = options.seen || getSeenQuestionMemory();

  // Keep remaining questions from the same comprehension passage together right next
  const samePassage: T[] = [];
  const rest: T[] = [];
  for (const q of upcoming) {
    if (
      options.activePassageGroupId &&
      q.passageGroupId &&
      q.passageGroupId === options.activePassageGroupId &&
      !isQuestionSeen(q, seen)
    ) {
      samePassage.push(q);
    } else {
      rest.push(q);
    }
  }

  const rankedRest = rankAdaptiveCandidates(rest, {
    targetTier: options.targetTier,
    weakTopicSet: options.weakTopicSet,
    seen,
    preferPool: 'adaptive_twins',
    allowOriginalFallback: true,
    preserveOrderWithinBucket: true,
  });

  return [...head, ...samePassage, ...rankedRest.ordered];
}

/**
 * Produces a concise, honest badge label for a question shown in Smart Practice.
 */
export function getAdaptiveQuestionBadge(
  q: { variant?: QuestionVariantType; difficulty?: AdaptiveDifficulty },
  fallbackTier?: AdaptiveTwinTier
): {
  label: string;
  tier: AdaptiveTwinTier;
  isTwin: boolean;
} {
  if (isTwinVariant(q.variant)) {
    const meta = TWIN_TIER_META[q.variant];
    return {
      label: meta.shortBadge,
      tier: q.variant,
      isTwin: true,
    };
  }
  const effectiveTier = q.difficulty ? difficultyToTwinTier(q.difficulty) : fallbackTier || 'twin2';
  const meta = TWIN_TIER_META[effectiveTier];
  return {
    label: `Adaptive · ${meta.label}`,
    tier: effectiveTier,
    isTwin: false,
  };
}
