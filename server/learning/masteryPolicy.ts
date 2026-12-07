import { canonicalizeJambSubject } from '../../shared/jamb';
import { toSubjectSlug } from '../../src/utils/questionFingerprinting';
import { normalizeTopicToken, resolveCanonicalTopic } from '../../src/utils/topicAliasMapper';

export interface MasteryPolicyRow {
  subject: string;
  topic: string;
  attempted_count?: number | null;
  correct_count?: number | null;
  mastery_score?: number | null;
  correct_streak?: number | null;
  interval_days?: number | null;
  ease_factor?: number | null;
  next_review_at?: string | null;
  last_attempt_at?: string | null;
  last_result?: string | null;
}

export const TOPIC_GRADUATION_MIN_ATTEMPTS = 3;
export const TOPIC_GRADUATION_MIN_STREAK = 2;
export const TOPIC_MASTERY_ACCURACY_THRESHOLD = 75;

/**
 * Normalizes any JAMB subject label (`Use of English`, `English`, `Maths`, etc.)
 * into its consistent canonical display name for cross-source aggregation.
 */
export function canonicalSubjectName(raw: string | null | undefined): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return 'JAMB UTME';
  if (/^(use of english|english)$/i.test(trimmed)) return 'English Language';
  const mapped = canonicalizeJambSubject(trimmed);
  if (mapped) {
    return /^use of english$/i.test(mapped) ? 'English Language' : mapped;
  }
  return trimmed;
}

/**
 * Produces a deterministic canonical key for `(subject, topic)` so alias variants
 * such as `("Chemistry", "Stoichiometry")` and `("Chemistry", "Stoichiometry & Mole Concept")`
 * or `("Use of English", "Concord")` and `("English Language", "Concord & Sentence Structure")`
 * always map to the same mastery bucket.
 */
export function canonicalTopicKey(
  subject: string | null | undefined,
  topic: string | null | undefined
): string {
  const subj = canonicalSubjectName(subject);
  const slug = toSubjectSlug(subj);
  const resolved = resolveCanonicalTopic(subj, topic || 'Core Syllabus');
  const normTopic = normalizeTopicToken(resolved) || 'core syllabus';
  return `${slug}::${normTopic}`;
}

/**
 * Computes empirical accuracy percentage (`0..100`) from `correct_count / attempted_count`.
 * Returns `null` when `attempted_count` is 0 or unavailable.
 */
export function computeEmpiricalAccuracy(
  correctCount?: number | null,
  attemptedCount?: number | null
): number | null {
  const attempted = Number(attemptedCount ?? 0);
  if (!Number.isFinite(attempted) || attempted <= 0) return null;
  const correct = Math.max(0, Math.min(attempted, Number(correctCount ?? 0)));
  return Math.round((correct / attempted) * 100);
}

/**
 * Resolves the effective accuracy percentage used for graduation & weak-topic decisions.
 * Always prefers true empirical accuracy when `attempted_count > 0` and `correct_count`
 * is present, preventing Bayesian Beta(2,2) shrinkage (`3/3 -> 71%`, `5/6 -> 70%`) from
 * falsely marking mastered topics as weak. Falls back to `mastery_score` only for partial
 * rows that omit `correct_count` / `attempted_count`.
 */
export function resolveEffectiveTopicAccuracy(row: MasteryPolicyRow): number {
  const hasCounts =
    typeof row.attempted_count === 'number' &&
    Number.isFinite(row.attempted_count) &&
    row.attempted_count > 0 &&
    typeof row.correct_count === 'number' &&
    Number.isFinite(row.correct_count);

  if (hasCounts) {
    return Math.round(
      (Math.max(0, Math.min(row.attempted_count!, row.correct_count!)) / row.attempted_count!) *
        100
    );
  }
  const score = Number(row.mastery_score ?? 50);
  return Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 50;
}

/**
 * Single authoritative topic graduation rule aligned across backend recommendations,
 * Smart Practice question feed, study plans, and client `userProgressStore.isTopicGraduated`.
 *
 * A topic graduates out of the active weak/failure queue onto SM-2 spaced review when:
 * - `attempted_count >= 3`
 * - `last_result !== 'incorrect'`
 * - Empirical accuracy >= 75% (so 3/3 = 100% and 5/6 = 83% graduate cleanly!)
 * - `correct_streak >= 2` (when `correct_streak` is tracked; if omitted on legacy/minimal
 *   projections, requires `interval_days >= 3` or no contradictory streak signal)
 */
export function isTopicMasteryGraduated(row: MasteryPolicyRow): boolean {
  const attempted = Math.max(0, Number(row.attempted_count || 0));
  if (attempted < TOPIC_GRADUATION_MIN_ATTEMPTS) return false;
  if (row.last_result === 'incorrect') return false;

  const accuracy = resolveEffectiveTopicAccuracy(row);
  if (accuracy < TOPIC_MASTERY_ACCURACY_THRESHOLD) return false;

  if (typeof row.correct_streak === 'number' && Number.isFinite(row.correct_streak)) {
    return row.correct_streak >= TOPIC_GRADUATION_MIN_STREAK;
  }

  // Legacy/minimal rows without `correct_streak` column: accept if interval progressed (>= 3d)
  // or if empirical accuracy is strong with no error signal.
  const interval = Number(row.interval_days ?? 0);
  if (Number.isFinite(interval) && interval > 0) {
    return interval >= 3;
  }
  return true;
}

/**
 * Single authoritative weak-topic rule used by recommendations, study plans, adaptive
 * selectors, and Smart Practice feed prioritization.
 *
 * Guarantees that a graduated/mastered topic (e.g. 3/3 or 5/6 with streak >= 2) is NEVER
 * falsely flagged as a weak focus topic purely due to Beta(2,2) prior shrinkage.
 */
export function isTopicMasteryWeak(
  row: MasteryPolicyRow,
  options?: { minAttempts?: number }
): boolean {
  if (isTopicMasteryGraduated(row)) return false;
  if (row.last_result === 'incorrect') return true;

  const minAttempts = options?.minAttempts ?? 2;
  const hasAttemptCount =
    typeof row.attempted_count === 'number' && Number.isFinite(row.attempted_count);
  const attempted = hasAttemptCount ? Math.max(0, row.attempted_count!) : 0;

  if (hasAttemptCount) {
    if (attempted < minAttempts) return false;
    return resolveEffectiveTopicAccuracy(row) < TOPIC_MASTERY_ACCURACY_THRESHOLD;
  }

  // Partial mock rows without attempted_count fall back to stored mastery_score < 75
  const score = Number(row.mastery_score ?? 50);
  return Number.isFinite(score) && score < TOPIC_MASTERY_ACCURACY_THRESHOLD;
}

/**
 * Merges duplicate alias rows in `student_topic_mastery` (e.g. legacy `"Stoichiometry"`
 * and `"Stoichiometry & Mole Concept"`) by canonical topic key so mastery counts,
 * graduation, and SM-2 due dates never split across alias spellings.
 */
export function aggregateMasteryRowsByCanonicalTopic<T extends MasteryPolicyRow>(
  rows: T[]
): Array<
  T & {
    mastery_score: number;
    canonicalKey: string;
  }
> {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const buckets = new Map<
    string,
    T & {
      mastery_score: number;
      canonicalKey: string;
    }
  >();

  for (const row of rows) {
    const key = canonicalTopicKey(row.subject, row.topic);
    const hasAttempted =
      typeof row.attempted_count === 'number' && Number.isFinite(row.attempted_count);
    const hasCorrect =
      typeof row.correct_count === 'number' && Number.isFinite(row.correct_count);
    const attempted = hasAttempted ? Math.max(0, Math.floor(row.attempted_count!)) : undefined;
    const correct =
      hasCorrect
        ? Math.max(
            0,
            attempted !== undefined
              ? Math.min(attempted, Math.floor(row.correct_count!))
              : Math.floor(row.correct_count!)
          )
        : undefined;
    const existing = buckets.get(key);

    if (!existing) {
      buckets.set(key, {
        ...row,
        ...(attempted !== undefined ? { attempted_count: attempted } : {}),
        ...(correct !== undefined ? { correct_count: correct } : {}),
        mastery_score: Number(row.mastery_score ?? 50),
        canonicalKey: key,
      });
      continue;
    }

    const existingHasAttempted =
      typeof existing.attempted_count === 'number' && Number.isFinite(existing.attempted_count);
    const existingHasCorrect =
      typeof existing.correct_count === 'number' && Number.isFinite(existing.correct_count);

    const totalAttempted =
      existingHasAttempted || hasAttempted
        ? Math.max(0, Math.floor(Number(existing.attempted_count || 0))) + (attempted ?? 0)
        : undefined;
    const totalCorrect =
      existingHasCorrect && hasCorrect
        ? Math.max(0, Math.floor(Number(existing.correct_count || 0))) + (correct ?? 0)
        : existingHasCorrect && !hasAttempted
        ? Math.max(0, Math.floor(Number(existing.correct_count || 0)))
        : !existingHasAttempted && hasCorrect
        ? correct
        : undefined;

    const recomputedMastery =
      totalAttempted !== undefined && totalAttempted > 0 && totalCorrect !== undefined
        ? Math.round(((totalCorrect + 2) / (totalAttempted + 4)) * 100)
        : Math.round((existing.mastery_score + Number(row.mastery_score ?? 50)) / 2);

    const existingTs = existing.last_attempt_at ? Date.parse(existing.last_attempt_at) : 0;
    const incomingTs = row.last_attempt_at ? Date.parse(row.last_attempt_at) : 0;
    const incomingIsNewer = incomingTs >= existingTs;

    // Pick earliest due review so overdue reviews are never hidden by an alias duplicate
    const existingReviewMs = existing.next_review_at ? Date.parse(existing.next_review_at) : Number.POSITIVE_INFINITY;
    const incomingReviewMs = row.next_review_at ? Date.parse(row.next_review_at) : Number.POSITIVE_INFINITY;
    const nextReviewAt =
      incomingReviewMs < existingReviewMs
        ? row.next_review_at ?? null
        : existing.next_review_at ?? row.next_review_at ?? null;

    buckets.set(key, {
      ...(incomingIsNewer ? row : existing),
      subject: existing.subject,
      topic: existing.topic,
      ...(totalAttempted !== undefined ? { attempted_count: totalAttempted } : {}),
      ...(totalCorrect !== undefined ? { correct_count: totalCorrect } : {}),
      mastery_score: recomputedMastery,
      correct_streak: incomingIsNewer
        ? (row.correct_streak ?? existing.correct_streak)
        : (existing.correct_streak ?? row.correct_streak),
      interval_days: incomingIsNewer
        ? (row.interval_days ?? existing.interval_days)
        : (existing.interval_days ?? row.interval_days),
      ease_factor: incomingIsNewer
        ? (row.ease_factor ?? existing.ease_factor)
        : (existing.ease_factor ?? row.ease_factor),
      last_result: incomingIsNewer
        ? (row.last_result ?? existing.last_result)
        : (existing.last_result ?? row.last_result),
      last_attempt_at: incomingIsNewer
        ? (row.last_attempt_at ?? existing.last_attempt_at)
        : (existing.last_attempt_at ?? row.last_attempt_at),
      next_review_at: nextReviewAt,
      canonicalKey: key,
    });
  }

  return Array.from(buckets.values());
}
