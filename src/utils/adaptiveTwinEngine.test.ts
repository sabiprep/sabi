import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adaptUpcomingQueue,
  classifyMasteryStage,
  clearSeenQuestionMemory,
  computeBayesianSubjectMastery,
  getAdaptiveQuestionBadge,
  getRecentSeenQuestionIds,
  getSeenQuestionMemory,
  rankAdaptiveCandidates,
  recordSeenQuestion,
  resolveAdaptiveTargetTier,
  type AdaptiveCandidate,
} from './adaptiveTwinEngine';
import { preloadQuestionBankSubjects } from '../data/clientQuestionBank';
import { buildCbtMockDeck } from './cbtAndCustomEngine';
import { getWonderlandDashboardState } from './wonderlandStudentState';
import { recordStudyActivity } from './userProgressStore';

describe('Stage 3 — Adaptive Twin Engine, Pool Separation & Zero-Fake Performance', () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    storage.clear();
    const mockStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
      clear: () => storage.clear(),
    };
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
      localStorage: mockStorage,
    });
    vi.stubGlobal('localStorage', mockStorage);
    clearSeenQuestionMemory();
  });

  it('strictly separates original_past_years from twin variants so twins never leak into CBT Simulator', async () => {
    await preloadQuestionBankSubjects(['English Language', 'Mathematics', 'Physics', 'Chemistry']);
    const mixedCandidates: AdaptiveCandidate[] = [
      { id: 'q-orig-1', subjectCanonical: 'Physics', topicLabel: 'Motion', variant: 'original', difficulty: 'medium' },
      { id: 'q-twin1-1', subjectCanonical: 'Physics', topicLabel: 'Motion', variant: 'twin1', difficulty: 'easy' },
      { id: 'q-twin2-1', subjectCanonical: 'Physics', topicLabel: 'Motion', variant: 'twin2', difficulty: 'medium' },
      { id: 'q-twin3-1', subjectCanonical: 'Physics', topicLabel: 'Motion', variant: 'twin3', difficulty: 'hard' },
      { id: 'q-orig-2', subjectCanonical: 'Physics', topicLabel: 'Optics', variant: 'original', difficulty: 'hard' },
    ];

    const cbtRanked = rankAdaptiveCandidates(mixedCandidates, {
      targetTier: 'twin2',
      preferPool: 'original_past_years',
      preserveOrderWithinBucket: true,
    });

    expect(cbtRanked.ordered.map((q) => q.id)).toEqual(['q-orig-1', 'q-orig-2']);
    expect(cbtRanked.ordered.every((q) => !q.variant || q.variant === 'original')).toBe(true);

    // Also verify real buildCbtMockDeck strictly outputs only original past-year questions
    const realCbtDeck = buildCbtMockDeck(
      ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
      'quick_40'
    );
    expect(realCbtDeck.length).toBe(40);
    expect(realCbtDeck.every((q) => !q.variant || q.variant === 'original')).toBe(true);
  });

  it('prioritizes unseen twins matching the target difficulty tier before other twins and original fallbacks', () => {
    const pool: AdaptiveCandidate[] = [
      { id: 'orig-hard', subjectCanonical: 'Mathematics', topicLabel: 'Calculus', variant: 'original', difficulty: 'hard' },
      { id: 'twin1-easy', subjectCanonical: 'Mathematics', topicLabel: 'Calculus', variant: 'twin1', difficulty: 'easy' },
      { id: 'twin3-hard', subjectCanonical: 'Mathematics', topicLabel: 'Calculus', variant: 'twin3', difficulty: 'hard' },
      { id: 'twin2-med', subjectCanonical: 'Mathematics', topicLabel: 'Calculus', variant: 'twin2', difficulty: 'medium' },
    ];

    const ranked = rankAdaptiveCandidates(pool, {
      targetTier: 'twin3',
      preferPool: 'adaptive_twins',
      preserveOrderWithinBucket: true,
    });

    expect(ranked.usedOriginalFallback).toBe(false);
    expect(ranked.ordered[0].id).toBe('twin3-hard');
    expect(ranked.ordered.slice(1, 3).map((q) => q.id)).toEqual(['twin1-easy', 'twin2-med']);
    expect(ranked.ordered[3].id).toBe('orig-hard');
  });

  it('gracefully falls back to difficulty-matched unseen originals when a subject has 0 twins populated yet', () => {
    const originalsOnly: AdaptiveCandidate[] = [
      { id: 'orig-med', subjectCanonical: 'Chemistry', topicLabel: 'Acids', variant: 'original', difficulty: 'medium' },
      { id: 'orig-easy', subjectCanonical: 'Chemistry', topicLabel: 'Acids', variant: 'original', difficulty: 'easy' },
      { id: 'orig-hard', subjectCanonical: 'Chemistry', topicLabel: 'Acids', variant: 'original', difficulty: 'hard' },
    ];

    const ranked = rankAdaptiveCandidates(originalsOnly, {
      targetTier: 'twin1',
      preferPool: 'adaptive_twins',
      preserveOrderWithinBucket: true,
    });

    expect(ranked.usedOriginalFallback).toBe(true);
    expect(ranked.ordered[0].id).toBe('orig-easy');
  });

  it('prevents cross-session repeats by both questionId and concept contentHash until unseen pool is exhausted', () => {
    recordSeenQuestion('q-seen-id', 'hash-concept-a');

    const seen = getSeenQuestionMemory();
    expect(seen.ids.has('q-seen-id')).toBe(true);
    expect(seen.hashes.has('hash-concept-a')).toBe(true);
    expect(getRecentSeenQuestionIds(10)).toContain('q-seen-id');

    const candidates: AdaptiveCandidate[] = [
      { id: 'q-seen-id', subjectCanonical: 'Biology', topicLabel: 'Cells', variant: 'twin2', contentHash: 'hash-1' },
      { id: 'q-same-concept-diff-year', subjectCanonical: 'Biology', topicLabel: 'Cells', variant: 'twin2', contentHash: 'hash-concept-a' },
      { id: 'q-fresh-unseen', subjectCanonical: 'Biology', topicLabel: 'Cells', variant: 'twin2', contentHash: 'hash-fresh' },
    ];

    const ranked = rankAdaptiveCandidates(candidates, {
      targetTier: 'twin2',
      seen,
      preferPool: 'adaptive_twins',
      preserveOrderWithinBucket: true,
    });

    expect(ranked.exhaustedUnseen).toBe(false);
    expect(ranked.ordered[0].id).toBe('q-fresh-unseen');
  });

  it('resolves adaptive twin tier from genuine student accuracy and live session momentum', () => {
    // Unassessed student -> twin1 (Foundation)
    const fresh = resolveAdaptiveTargetTier({ subjectCanonical: 'Chemistry' });
    expect(fresh.targetTier).toBe('twin1');
    expect(fresh.targetDifficulty).toBe('easy');

    // Step up on 2x streak -> twin2 -> twin3
    const steppedUp = resolveAdaptiveTargetTier({
      subjectCanonical: 'Chemistry',
      currentTier: 'twin1',
      recentStreak: 2,
      lastWasCorrect: true,
    });
    expect(steppedUp.targetTier).toBe('twin2');

    const steppedToHard = resolveAdaptiveTargetTier({
      subjectCanonical: 'Chemistry',
      currentTier: 'twin2',
      recentStreak: 3,
      lastWasCorrect: true,
    });
    expect(steppedToHard.targetTier).toBe('twin3');

    // Step down immediately on a miss -> twin3 -> twin2
    const steppedDown = resolveAdaptiveTargetTier({
      subjectCanonical: 'Chemistry',
      currentTier: 'twin3',
      recentStreak: 0,
      lastWasCorrect: false,
    });
    expect(steppedDown.targetTier).toBe('twin2');

    // Strong assessed student (5/5 correct = 100%) starts straight at twin3
    for (let i = 0; i < 5; i += 1) {
      recordStudyActivity({
        subject: 'Physics',
        topic: 'Kinematics',
        isCorrect: true,
        mode: 'smart',
        elapsedSeconds: 20,
      });
    }
    const strong = resolveAdaptiveTargetTier({ subjectCanonical: 'Physics' });
    expect(strong.targetTier).toBe('twin3');
    expect(strong.baselineAccuracy).toBe(100);
  });

  it('dynamically adapts the upcoming queue while preserving active passage grouping', () => {
    const deck: AdaptiveCandidate[] = [
      { id: 'q0', subjectCanonical: 'English Language', topicLabel: 'Comprehension', variant: 'twin2', passageGroupId: 'pass-1' },
      { id: 'q1', subjectCanonical: 'English Language', topicLabel: 'Lexis', variant: 'twin1' },
      { id: 'q2', subjectCanonical: 'English Language', topicLabel: 'Oral', variant: 'twin3' },
      { id: 'q3', subjectCanonical: 'English Language', topicLabel: 'Comprehension', variant: 'twin2', passageGroupId: 'pass-1' },
    ];

    const adapted = adaptUpcomingQueue(deck, 0, {
      targetTier: 'twin3',
      activePassageGroupId: 'pass-1',
    });

    // q0 stays locked at index 0; q3 (same passage) stays immediately next; then q2 (twin3) before q1 (twin1)
    expect(adapted.map((q) => q.id)).toEqual(['q0', 'q3', 'q2', 'q1']);
  });

  it('enforces Hybrid 5-day + 2-day/subject gate and unified Beta(5,5) shrinkage', () => {
    expect(classifyMasteryStage(0, false, 0, 0)).toBe('unassessed');
    expect(classifyMasteryStage(1, false, 1, 1)).toBe('calibrating');
    expect(classifyMasteryStage(15, false, 4, 2)).toBe('calibrating'); // 5-day global gate blocks Day 4
    expect(classifyMasteryStage(15, false, 5, 1)).toBe('calibrating'); // Per-subject 2-day gate blocks 1-day cramming
    expect(classifyMasteryStage(14, false, 5, 2)).toBe('calibrating');
    expect(classifyMasteryStage(15, false, 5, 2)).toBe('assessed');
    expect(classifyMasteryStage(0, true, 5, 2)).toBe('assessed');

    // Unified Beta(5,5): (3 + 5) / (5 + 10) = 53%, while preserving empirical rawAccuracy = 60%
    const smallSample = computeBayesianSubjectMastery(3, 5, undefined, 2, 1);
    expect(smallSample.masteryStage).toBe('calibrating');
    expect(smallSample.rawAccuracy).toBe(60);
    expect(smallSample.smoothedPercent).toBe(53);
    expect(smallSample.lowerBound).toBeLessThan(smallSample.smoothedPercent);
    expect(smallSample.upperBound).toBeGreaterThan(smallSample.smoothedPercent);

    // Brand-new student dashboard reports unassessed across all 4 subjects
    const freshDash = getWonderlandDashboardState();
    expect(freshDash.subjects.every((s) => s.masteryStage === 'unassessed')).toBe(true);
    expect(freshDash.isEvidenceUnlocked).toBe(false);

    // After 2 Chemistry answers (2/2) -> Beta(5,5) = (2+5)/(2+10) = 58%, rawAccuracy = 100%, 5-day gate still locked
    recordStudyActivity({ subject: 'Chemistry', topic: 'Acids', isCorrect: true, mode: 'smart', elapsedSeconds: 15 });
    recordStudyActivity({ subject: 'Chemistry', topic: 'Acids', isCorrect: true, mode: 'smart', elapsedSeconds: 15 });
    const calibDash = getWonderlandDashboardState();
    const chem = calibDash.subjects.find((s) => s.canonicalName === 'Chemistry');
    expect(chem?.masteryStage).toBe('calibrating');
    expect(chem?.attempts).toBe(2);
    expect(chem?.rawAccuracy).toBe(100);
    expect(chem?.percent).toBe(58);
    expect(calibDash.isEvidenceUnlocked).toBe(false);

    // Badge formatting check
    expect(getAdaptiveQuestionBadge({ variant: 'twin1' }).label).toBe('Twin 1 · Easy');
    expect(getAdaptiveQuestionBadge({ variant: 'twin3' }).label).toBe('Twin 3 · Hard');
    expect(getAdaptiveQuestionBadge({ variant: 'original', difficulty: 'medium' }).label).toBe('Adaptive · Standard');
  });
});
