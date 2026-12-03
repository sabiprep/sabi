import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApiGetJson, mockGetAccessToken } = vi.hoisted(() => ({
  mockApiGetJson: vi.fn(),
  mockGetAccessToken: vi.fn(),
}));

vi.mock('./apiClient', () => ({
  apiFetch: vi.fn().mockResolvedValue(new Response('{}', { status: 200 })),
  apiGetJson: (...args: unknown[]) => mockApiGetJson(...args),
  apiPostJson: vi.fn(),
  getAccessToken: () => mockGetAccessToken(),
}));

import {
  LEARNING_BOOST_CACHE_KEY,
  buildLocalBoostSnapshot,
  getCachedLearningBoostSnapshot,
  refreshLearningBoostFromServer,
} from './learningBoostClient';
import { buildSmartPracticeDeck } from './smartPracticeSession';
import { saveRealUserProgress, getRealUserProgress } from './userProgressStore';

const SUBJECTS = ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

function createMockStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('Stage D: Unified Boost Client & Adaptive Deck Topic Targeting', () => {
  beforeEach(() => {
    const storage = createMockStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: {
        dispatchEvent: () => true,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        localStorage: storage,
      },
      configurable: true,
    });
    vi.clearAllMocks();
    mockGetAccessToken.mockResolvedValue('mock-jwt-token');
  });

  it('builds honest local boost fallback with calibrating status when sample size is small', () => {
    const base = getRealUserProgress();
    saveRealUserProgress(
      {
        ...base,
        subjectStats: {
          Physics: { solved: 6, correct: 2, rating: 33 },
        },
        topicStats: {
          Physics: {
            'Projectile Motion': {
              solved: 6,
              correct: 2,
              lastPracticedAt: '2026-12-03T10:00:00.000Z',
            },
          },
        },
      },
      { skipRemoteSync: true }
    );

    const snapshot = buildLocalBoostSnapshot(SUBJECTS);
    expect(snapshot.source).toBe('local_fallback');
    expect(snapshot.scorePrediction.status).toBe('insufficient_data');
    expect(snapshot.scorePrediction.readySubjectsCount).toBe(0);
    expect(snapshot.focusTopics[0]).toMatchObject({
      subject: 'Physics',
      topic: 'Projectile Motion',
      targetTier: 'twin1',
      tierLabel: 'Foundation',
    });
  });

  it('hydrates and caches server recommendations, SM-2 due reviews, study plan, and UTME score prediction', async () => {
    mockApiGetJson.mockImplementation(async (path: string) => {
      if (path.startsWith('/api/learning/recommendations')) {
        return {
          ok: true,
          status: 200,
          data: {
            dueReviewCount: 1,
            reviewPlan: [
              {
                subject: 'Chemistry',
                topic: 'Stoichiometry',
                masteryScore: 38,
                attemptedCount: 6,
                intervalDays: 1,
                targetTier: 'twin1',
                tierLabel: 'Foundation',
                reason: 'Your last answer was incorrect; revisit this topic.',
              },
            ],
            focusTopics: [
              {
                subject: 'Chemistry',
                topic: 'Stoichiometry',
                mastery_score: 38,
                attempted_count: 6,
                correct_count: 2,
                last_result: 'incorrect',
              },
            ],
            subjectPostures: [
              {
                subject: 'Chemistry',
                attempted: 20,
                correct: 8,
                smoothedPercent: 43,
                masteryStage: 'assessed',
                targetTier: 'twin1',
                targetDifficulty: 'easy',
                tierLabel: 'Foundation',
              },
            ],
            overallTargetTier: 'twin2',
            overallTierLabel: 'Standard',
            nextAction: { type: 'review', subject: 'Chemistry', topic: 'Stoichiometry' },
          },
        };
      }
      if (path.startsWith('/api/learning/study-plan')) {
        return {
          ok: true,
          status: 200,
          data: {
            status: 'ready',
            summary: 'A 5-day plan prioritizing 1 due review.',
            days: [
              {
                day: 1,
                actions: [
                  {
                    subject: 'Chemistry',
                    topic: 'Stoichiometry',
                    action: 'spaced_review',
                    reason: 'low_mastery_priority',
                  },
                ],
              },
            ],
          },
        };
      }
      return {
        ok: true,
        status: 200,
        data: {
          status: 'ready',
          predictedScore: 286,
          scoreRange: { lower: 274, upper: 298 },
          confidence: 'medium',
          totalAttempts: 120,
          subjects: [
            { subject: 'Use of English', ready: true },
            { subject: 'Mathematics', ready: true },
            { subject: 'Physics', ready: true },
            { subject: 'Chemistry', ready: true },
          ],
          message: 'Estimated from recent verified answers.',
        },
      };
    });

    const unified = await refreshLearningBoostFromServer(SUBJECTS);
    expect(unified.source).toBe('supabase');
    expect(unified.dueReviewCount).toBe(1);
    expect(unified.dueReviews[0].topic).toBe('Stoichiometry');
    expect(unified.dueReviews[0].tierLabel).toBe('Foundation');
    expect(unified.studyPlanDays).toHaveLength(1);
    expect(unified.scorePrediction.status).toBe('ready');
    expect(unified.scorePrediction.predictedScore).toBe(286);

    const cached = getCachedLearningBoostSnapshot(SUBJECTS);
    expect(localStorage.getItem(LEARNING_BOOST_CACHE_KEY)).toBeTruthy();
    expect(cached.dueReviewCount).toBe(1);
    expect(cached.scorePrediction.predictedScore).toBe(286);
  });

  it('prioritizes preferredTopic in buildSmartPracticeDeck for single-subject recommendation launch', () => {
    const deck = buildSmartPracticeDeck('Chemistry', SUBJECTS, {
      scope: 'single',
      preferredTopic: 'Organic',
      targetTier: 'twin1',
    });
    expect(deck.length).toBeGreaterThan(0);
    expect(deck.every((q) => q.subjectCanonical === 'Chemistry')).toBe(true);
    const firstNonPreferredIndex = deck.findIndex(
      (q) => !q.topicLabel.toLowerCase().includes('organic')
    );
    const anyOrganicLater =
      firstNonPreferredIndex >= 0 &&
      deck
        .slice(firstNonPreferredIndex)
        .some((q) => q.topicLabel.toLowerCase().includes('organic'));
    expect(anyOrganicLater).toBe(false);
  });
});
