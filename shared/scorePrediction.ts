export type WeightedScoreAttempt = {
  isCorrect: boolean;
  mode?: string | null;
  variant?: string | null;
  difficulty?: string | null;
  answeredAt?: string | number | Date | null;
};

export type ScoreSubjectInput = {
  subject: string;
  attempted: number;
  correct: number;
  activeDays?: number;
  weightedAttempted?: number;
  weightedCorrect?: number;
  attempts?: WeightedScoreAttempt[];
  nowMs?: number;
};

export type ScoreSubjectBreakdown = {
  subject: string;
  attempted: number;
  correct: number;
  activeDays: number | null;
  requiredDays: number;
  accuracy: number | null;
  weightedAttempted: number;
  weightedCorrect: number;
  projectedScore: number | null;
  ready: boolean;
};

export type ScorePredictionResult = {
  status: 'ready' | 'insufficient_data';
  predictedScore: number | null;
  lowerBound: number | null;
  upperBound: number | null;
  confidence: 'insufficient' | 'low' | 'medium' | 'high';
  activePracticeDays: number;
  requiredPracticeDays: number;
  evidenceGateUnlocked: boolean;
  readySubjectsCount: number;
  minimumAttemptsPerSubject: number;
  minimumDaysPerSubject: number;
  totalAttempts: number;
  subjects: ScoreSubjectBreakdown[];
};

export const SCORE_PREDICTION_PRIOR_CORRECT = 5;
export const SCORE_PREDICTION_PRIOR_ATTEMPTS = 10;
export const SCORE_PREDICTION_MIN_ATTEMPTS_PER_SUBJECT = 10;
export const SCORE_PREDICTION_MIN_SUBJECT_DAYS = 2;
export const SCORE_PREDICTION_REQUIRED_PRACTICE_DAYS = 5;
export const SCORE_PREDICTION_CBT_MODE_WEIGHT = 1.3;
export const SCORE_PREDICTION_DIFFICULTY_WEIGHTS = {
  twin1: 0.85,
  easy: 0.85,
  twin2: 1.0,
  medium: 1.0,
  original: 1.0,
  twin3: 1.2,
  hard: 1.2,
} as const;
export const SCORE_PREDICTION_DECAY_FULL_DAYS = 14;
export const SCORE_PREDICTION_DECAY_MID_DAYS = 21;
export const SCORE_PREDICTION_DECAY_MID_WEIGHT = 0.6;
export const SCORE_PREDICTION_DECAY_MIN_WEIGHT = 0.5;
export const SCORE_PREDICTION_MODEL_VERSION = 'stage2-unified-beta55-weighted-v3';

export function resolveAttemptDifficultyWeight(input?: {
  variant?: string | null;
  difficulty?: string | null;
}): number {
  const variant = String(input?.variant || '').trim().toLowerCase();
  if (variant === 'twin1') return SCORE_PREDICTION_DIFFICULTY_WEIGHTS.twin1;
  if (variant === 'twin3') return SCORE_PREDICTION_DIFFICULTY_WEIGHTS.twin3;
  if (variant === 'twin2' || variant === 'original') {
    if (!input?.difficulty) return SCORE_PREDICTION_DIFFICULTY_WEIGHTS.twin2;
  }

  const diff = String(input?.difficulty || '').trim().toLowerCase();
  if (diff === 'easy') return SCORE_PREDICTION_DIFFICULTY_WEIGHTS.easy;
  if (diff === 'hard') return SCORE_PREDICTION_DIFFICULTY_WEIGHTS.hard;
  return SCORE_PREDICTION_DIFFICULTY_WEIGHTS.medium;
}

export function resolveAttemptModeWeight(mode?: string | null): number {
  return String(mode || '').trim().toLowerCase() === 'cbt'
    ? SCORE_PREDICTION_CBT_MODE_WEIGHT
    : 1.0;
}

/**
 * Recency decay curve:
 * - 0–14 days: full weight (1.0)
 * - 14–21 days: linear decay from 1.0 down to 0.6
 * - > 21 days: exponential decay toward floor 0.5
 */
export function computeRecencyDecayWeight(
  answeredAt?: string | number | Date | null,
  nowMs: number = Date.now()
): number {
  if (answeredAt === null || answeredAt === undefined || answeredAt === '') return 1.0;
  const ts =
    answeredAt instanceof Date
      ? answeredAt.getTime()
      : typeof answeredAt === 'number'
      ? answeredAt
      : Date.parse(String(answeredAt));
  if (!Number.isFinite(ts)) return 1.0;

  const ageDays = Math.max(0, (nowMs - ts) / 86_400_000);
  if (ageDays <= SCORE_PREDICTION_DECAY_FULL_DAYS) return 1.0;
  if (ageDays <= SCORE_PREDICTION_DECAY_MID_DAYS) {
    const progress =
      (ageDays - SCORE_PREDICTION_DECAY_FULL_DAYS) /
      (SCORE_PREDICTION_DECAY_MID_DAYS - SCORE_PREDICTION_DECAY_FULL_DAYS);
    return Number(
      (1.0 - progress * (1.0 - SCORE_PREDICTION_DECAY_MID_WEIGHT)).toFixed(4)
    );
  }
  const tail =
    SCORE_PREDICTION_DECAY_MID_WEIGHT *
    Math.exp(-(ageDays - SCORE_PREDICTION_DECAY_MID_DAYS) / 30);
  return Number(Math.max(SCORE_PREDICTION_DECAY_MIN_WEIGHT, tail).toFixed(4));
}

export function computeAttemptWeight(
  attempt: Pick<WeightedScoreAttempt, 'mode' | 'variant' | 'difficulty' | 'answeredAt'>,
  nowMs: number = Date.now()
): number {
  const diffW = resolveAttemptDifficultyWeight(attempt);
  const modeW = resolveAttemptModeWeight(attempt.mode);
  const recencyW = computeRecencyDecayWeight(attempt.answeredAt, nowMs);
  return Number((diffW * modeW * recencyW).toFixed(4));
}

function toLagosDayKey(answeredAt?: string | number | Date | null): string | null {
  if (answeredAt === null || answeredAt === undefined || answeredAt === '') return null;
  const ts =
    answeredAt instanceof Date
      ? answeredAt.getTime()
      : typeof answeredAt === 'number'
      ? answeredAt
      : Date.parse(String(answeredAt));
  if (!Number.isFinite(ts)) return null;
  const wat = new Date(ts + 60 * 60 * 1000);
  const y = wat.getUTCFullYear();
  const m = String(wat.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wat.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function aggregateWeightedAttempts(
  attempts: WeightedScoreAttempt[],
  nowMs: number = Date.now()
): {
  attempted: number;
  correct: number;
  weightedAttempted: number;
  weightedCorrect: number;
  activeDays: number;
} {
  let attempted = 0;
  let correct = 0;
  let weightedAttempted = 0;
  let weightedCorrect = 0;
  const days = new Set<string>();

  for (const a of attempts) {
    const w = computeAttemptWeight(a, nowMs);
    attempted += 1;
    weightedAttempted += w;
    if (a.isCorrect) {
      correct += 1;
      weightedCorrect += w;
    }
    const dayKey = toLagosDayKey(a.answeredAt);
    if (dayKey) days.add(dayKey);
  }

  return {
    attempted,
    correct,
    weightedAttempted: Number(weightedAttempted.toFixed(4)),
    weightedCorrect: Number(weightedCorrect.toFixed(4)),
    activeDays: days.size,
  };
}

/**
 * Computes unified Beta(5,5) smoothed mastery ratio & percentage (0–100) from
 * raw or difficulty/CBT/recency-weighted counts.
 */
export function computeUnifiedBetaMastery(params: {
  attempted: number;
  correct: number;
  weightedAttempted?: number;
  weightedCorrect?: number;
}): {
  ratio: number | null;
  percent: number;
  rawAccuracy: number | null;
  effectiveAttempted: number;
  effectiveCorrect: number;
} {
  const safeAttempted = Math.max(0, Math.floor(Number(params.attempted || 0)));
  const safeCorrect = Math.max(
    0,
    Math.min(safeAttempted, Math.floor(Number(params.correct || 0)))
  );
  if (safeAttempted <= 0) {
    return {
      ratio: null,
      percent: 0,
      rawAccuracy: null,
      effectiveAttempted: 0,
      effectiveCorrect: 0,
    };
  }

  const hasWeighted =
    typeof params.weightedAttempted === 'number' &&
    Number.isFinite(params.weightedAttempted) &&
    params.weightedAttempted > 0;
  const effAttempted = hasWeighted ? params.weightedAttempted! : safeAttempted;
  const rawWeightedCorrect =
    hasWeighted &&
    typeof params.weightedCorrect === 'number' &&
    Number.isFinite(params.weightedCorrect)
      ? params.weightedCorrect
      : hasWeighted
      ? (safeCorrect / safeAttempted) * effAttempted
      : safeCorrect;
  const effCorrect = Math.max(0, Math.min(effAttempted, rawWeightedCorrect));

  const ratio =
    (effCorrect + SCORE_PREDICTION_PRIOR_CORRECT) /
    (effAttempted + SCORE_PREDICTION_PRIOR_ATTEMPTS);

  return {
    ratio,
    percent: Math.max(0, Math.min(100, Math.round(ratio * 100))),
    rawAccuracy: Math.round((safeCorrect / safeAttempted) * 100),
    effectiveAttempted: Number(effAttempted.toFixed(4)),
    effectiveCorrect: Number(effCorrect.toFixed(4)),
  };
}

/**
 * Single authoritative UTME 0–400 Score Prediction & Hybrid Evidence Gate engine.
 *
 * Shared across:
 * - `GET /api/learning/score-prediction`
 * - `server/learning/engineExecution.ts` (`score-prediction-engine`)
 * - `src/utils/learningBoostClient.ts` (offline/local fallback)
 * - `src/utils/adaptiveTwinEngine.ts` & `src/utils/userProgressStore.ts` (Subject Ratings)
 *
 * Uses Beta(5,5) shrinkage `(weightedCorrect + 5) / (weightedAttempted + 10)` with
 * difficulty weighting (`twin1` 0.85x, `twin2`/orig 1.0x, `twin3` 1.2x), CBT weighting (`1.3x`),
 * 14–21d recency decay, and the Hybrid Evidence Gate (5 active days overall + >= 10 Qs & >= 2 active days per subject).
 */
export function buildScorePrediction(
  subjects: ScoreSubjectInput[],
  options?: {
    activePracticeDays?: number;
    requiredPracticeDays?: number;
    nowMs?: number;
  }
): ScorePredictionResult {
  const nowMs = options?.nowMs ?? Date.now();
  const requiredPracticeDays = Math.max(
    1,
    Math.floor(options?.requiredPracticeDays ?? SCORE_PREDICTION_REQUIRED_PRACTICE_DAYS)
  );
  const activePracticeDays =
    typeof options?.activePracticeDays === 'number' && Number.isFinite(options.activePracticeDays)
      ? Math.max(0, Math.floor(options.activePracticeDays))
      : requiredPracticeDays;
  const evidenceGateUnlocked = activePracticeDays >= requiredPracticeDays;

  const breakdown: ScoreSubjectBreakdown[] = subjects.map((subject) => {
    const rawAttempted = Math.max(0, Math.floor(Number(subject.attempted || 0)));
    const rawCorrect = Math.max(0, Math.min(rawAttempted, Math.floor(Number(subject.correct || 0))));

    let effectiveWeightedAttempted =
      typeof subject.weightedAttempted === 'number' && Number.isFinite(subject.weightedAttempted)
        ? Math.max(0, subject.weightedAttempted)
        : rawAttempted;
    let effectiveWeightedCorrect =
      typeof subject.weightedCorrect === 'number' && Number.isFinite(subject.weightedCorrect)
        ? Math.max(0, Math.min(effectiveWeightedAttempted, subject.weightedCorrect))
        : rawCorrect;
    let derivedAttemptDays: number | null = null;

    if (Array.isArray(subject.attempts) && subject.attempts.length > 0) {
      const agg = aggregateWeightedAttempts(subject.attempts, subject.nowMs ?? nowMs);
      derivedAttemptDays = agg.activeDays;
      const missingAttemptCount = Math.max(0, rawAttempted - agg.attempted);
      const missingCorrectCount = Math.max(
        0,
        Math.min(missingAttemptCount, rawCorrect - agg.correct)
      );
      effectiveWeightedAttempted = agg.weightedAttempted + missingAttemptCount;
      effectiveWeightedCorrect = agg.weightedCorrect + missingCorrectCount;
    }

    const attempted = Math.max(
      rawAttempted,
      Array.isArray(subject.attempts) ? subject.attempts.length : 0
    );
    const correct = Math.max(
      rawCorrect,
      Array.isArray(subject.attempts) ? subject.attempts.filter((a) => a.isCorrect).length : 0
    );

    const beta = computeUnifiedBetaMastery({
      attempted,
      correct,
      weightedAttempted: effectiveWeightedAttempted,
      weightedCorrect: effectiveWeightedCorrect,
    });

    const explicitActiveDays =
      typeof subject.activeDays === 'number' && Number.isFinite(subject.activeDays)
        ? Math.max(0, Math.floor(subject.activeDays))
        : derivedAttemptDays !== null && derivedAttemptDays > 0
        ? derivedAttemptDays
        : null;

    const meetsVolumeGate = attempted >= SCORE_PREDICTION_MIN_ATTEMPTS_PER_SUBJECT;
    const meetsSubjectDaysGate =
      explicitActiveDays === null ? true : explicitActiveDays >= SCORE_PREDICTION_MIN_SUBJECT_DAYS;

    return {
      subject: subject.subject,
      attempted,
      correct,
      activeDays: explicitActiveDays,
      requiredDays: SCORE_PREDICTION_MIN_SUBJECT_DAYS,
      accuracy: beta.rawAccuracy,
      weightedAttempted: beta.effectiveAttempted,
      weightedCorrect: beta.effectiveCorrect,
      projectedScore: beta.ratio === null ? null : beta.percent,
      ready: meetsVolumeGate && meetsSubjectDaysGate,
    };
  });

  const readySubjectsCount = breakdown.filter((item) => item.ready).length;
  const enoughData =
    evidenceGateUnlocked && breakdown.length === 4 && readySubjectsCount === 4;
  const minSample = breakdown.length ? Math.min(...breakdown.map((item) => item.attempted)) : 0;
  const predictedScore = enoughData
    ? Math.max(
        0,
        Math.min(
          400,
          breakdown.reduce((sum, item) => sum + (item.projectedScore || 0), 0)
        )
      )
    : null;
  const margin = enoughData
    ? Math.max(5, Math.min(25, Math.round(40 / Math.sqrt(Math.max(1, minSample)))))
    : null;

  return {
    status: enoughData ? 'ready' : 'insufficient_data',
    predictedScore,
    lowerBound: predictedScore === null ? null : Math.max(0, predictedScore - margin!),
    upperBound: predictedScore === null ? null : Math.min(400, predictedScore + margin!),
    confidence: enoughData
      ? minSample >= 50
        ? 'high'
        : minSample >= 25
        ? 'medium'
        : 'low'
      : 'insufficient',
    activePracticeDays,
    requiredPracticeDays,
    evidenceGateUnlocked,
    readySubjectsCount,
    minimumAttemptsPerSubject: SCORE_PREDICTION_MIN_ATTEMPTS_PER_SUBJECT,
    minimumDaysPerSubject: SCORE_PREDICTION_MIN_SUBJECT_DAYS,
    totalAttempts: breakdown.reduce((sum, item) => sum + item.attempted, 0),
    subjects: breakdown,
  };
}
