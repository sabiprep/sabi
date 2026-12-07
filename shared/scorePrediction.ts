export type ScoreSubjectInput = {
  subject: string;
  attempted: number;
  correct: number;
};

export type ScoreSubjectBreakdown = {
  subject: string;
  attempted: number;
  correct: number;
  accuracy: number | null;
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
  totalAttempts: number;
  subjects: ScoreSubjectBreakdown[];
};

export const SCORE_PREDICTION_PRIOR_CORRECT = 5;
export const SCORE_PREDICTION_PRIOR_ATTEMPTS = 10;
export const SCORE_PREDICTION_MIN_ATTEMPTS_PER_SUBJECT = 10;
export const SCORE_PREDICTION_REQUIRED_PRACTICE_DAYS = 5;
export const SCORE_PREDICTION_MODEL_VERSION = 'stage3-unified-smoothed-accuracy-v2';

/**
 * Single authoritative UTME 0–400 Score Prediction & 5-Day Evidence Gate engine.
 *
 * Shared across:
 * - `GET /api/learning/score-prediction`
 * - `server/learning/engineExecution.ts` (`score-prediction-engine`)
 * - `src/utils/learningBoostClient.ts` (offline/local fallback)
 *
 * Uses Beta(5,5) shrinkage `(correct + 5) / (attempted + 10)` per subject so small
 * samples cannot claim unrealistic 400/400 projections while converging smoothly to
 * empirical accuracy as question volume grows.
 */
export function buildScorePrediction(
  subjects: ScoreSubjectInput[],
  options?: {
    activePracticeDays?: number;
    requiredPracticeDays?: number;
  }
): ScorePredictionResult {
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
    const attempted = Math.max(0, Math.floor(Number(subject.attempted || 0)));
    const correct = Math.max(0, Math.min(attempted, Math.floor(Number(subject.correct || 0))));
    const estimatedAccuracy =
      attempted > 0
        ? (correct + SCORE_PREDICTION_PRIOR_CORRECT) / (attempted + SCORE_PREDICTION_PRIOR_ATTEMPTS)
        : null;
    return {
      subject: subject.subject,
      attempted,
      correct,
      accuracy: attempted > 0 ? Math.round((correct / attempted) * 100) : null,
      projectedScore: estimatedAccuracy === null ? null : Math.round(estimatedAccuracy * 100),
      ready: attempted >= SCORE_PREDICTION_MIN_ATTEMPTS_PER_SUBJECT,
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
    totalAttempts: breakdown.reduce((sum, item) => sum + item.attempted, 0),
    subjects: breakdown,
  };
}
