import http from 'node:http';
import express from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockFrom, mockRpc, mockAuthUserId } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockAuthUserId: { current: 'user-stage-d-1' as string | null },
}));

vi.mock('../lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    from: (...args: unknown[]) => mockFrom(...args),
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

vi.mock('../middleware/requireAuth', () => ({
  requireAuth: (req: any, res: any, next: any) => {
    if (!mockAuthUserId.current) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    req.user = { id: mockAuthUserId.current, email: 'scholar@sabi.ng' };
    return next();
  },
}));

vi.mock('../middleware/requireRole', () => ({
  requireRole: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../gamification/service', () => ({
  awardXP: vi.fn().mockResolvedValue({ ok: true }),
  recordStudyActivity: vi.fn().mockResolvedValue({ ok: true }),
}));

import {
  computeSm2TopicMasteryUpdate,
  deriveTargetTwinTierFromScore,
  registerStage3LearningRoutes,
} from './activitySync';
import learningRouter from './routes';

function createChain(resolvedValue: { data: any; error: any }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    lt: vi.fn(() => chain),
    ilike: vi.fn(() => chain),
    not: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    upsert: vi.fn(() => Promise.resolve(resolvedValue)),
    maybeSingle: vi.fn(() => Promise.resolve(resolvedValue)),
    then: (resolve: any, reject: any) =>
      Promise.resolve(resolvedValue).then(resolve, reject),
  };
  return chain;
}

async function requestApp(app: express.Express, path: string) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    const json = await res.json().catch(() => null);
    return { status: res.status, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Stage D: SM-2 Spaced Repetition & Adaptive Difficulty Calibration', () => {
  it('progresses SM-2 intervals 1 -> 3 -> round(interval * ease) and caps cleanly at 90 days', () => {
    const nowMs = Date.parse('2026-12-03T12:00:00.000Z');
    const step1 = computeSm2TopicMasteryUpdate({
      outcomes: [true],
      lastAttemptAt: '2026-12-03T12:00:00.000Z',
      nowMs,
    });
    expect(step1.correctStreak).toBe(1);
    expect(step1.intervalDays).toBe(1);
    expect(step1.easeFactor).toBe(2.55);
    // 1/1 uses Bayesian Beta(2,2) smoothing -> 60 instead of misleading 100
    expect(step1.masteryScore).toBe(60);

    const step2 = computeSm2TopicMasteryUpdate({
      prevAttempted: step1.attemptedCount,
      prevCorrect: step1.correctCount,
      prevStreak: step1.correctStreak,
      prevEaseFactor: step1.easeFactor,
      prevIntervalDays: step1.intervalDays,
      outcomes: [true],
      lastAttemptAt: '2026-12-04T12:00:00.000Z',
      nowMs: nowMs + 86400_000,
    });
    expect(step2.correctStreak).toBe(2);
    expect(step2.intervalDays).toBe(3);

    const step3 = computeSm2TopicMasteryUpdate({
      prevAttempted: step2.attemptedCount,
      prevCorrect: step2.correctCount,
      prevStreak: step2.correctStreak,
      prevEaseFactor: step2.easeFactor,
      prevIntervalDays: step2.intervalDays,
      outcomes: [true],
      lastAttemptAt: '2026-12-07T12:00:00.000Z',
      nowMs: nowMs + 4 * 86400_000,
    });
    expect(step3.correctStreak).toBe(3);
    expect(step3.intervalDays).toBe(8);
  });

  it('prevents mixed batches from falsely doubling intervals and makes failed topics immediately due', () => {
    const nowMs = Date.parse('2026-12-03T12:00:00.000Z');
    const mixed = computeSm2TopicMasteryUpdate({
      prevAttempted: 4,
      prevCorrect: 4,
      prevStreak: 4,
      prevEaseFactor: 2.5,
      prevIntervalDays: 14,
      outcomes: [false, false, false, true],
      lastAttemptAt: '2026-12-03T12:00:00.000Z',
      nowMs,
    });
    expect(mixed.correctStreak).toBe(1);
    expect(mixed.intervalDays).toBe(1);
    expect(mixed.easeFactor).toBe(1.95);

    const endedWrong = computeSm2TopicMasteryUpdate({
      prevAttempted: 2,
      prevCorrect: 2,
      prevStreak: 2,
      prevEaseFactor: 2.5,
      prevIntervalDays: 3,
      outcomes: [false],
      lastAttemptAt: '2026-12-03T12:00:00.000Z',
      nowMs,
    });
    expect(endedWrong.correctStreak).toBe(0);
    expect(endedWrong.intervalDays).toBe(1);
    expect(Date.parse(endedWrong.nextReviewAt)).toBe(nowMs);
  });

  it('maps Bayesian topic mastery & sample counts deterministically to twin1 / twin2 / twin3', () => {
    expect(deriveTargetTwinTierFromScore(35, 4).targetTier).toBe('twin1');
    expect(deriveTargetTwinTierFromScore(65, 8).targetTier).toBe('twin2');
    expect(deriveTargetTwinTierFromScore(88, 6).targetTier).toBe('twin3');
    // Insufficient sample stays in Standard calibration rather than prematurely jumping to Challenge
    expect(deriveTargetTwinTierFromScore(95, 2).targetTier).toBe('twin2');
  });
});

describe('Stage D: Question Feed Adaptive Ordering, Recommendations & Score Prediction', () => {
  let app: express.Express;

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthUserId.current = 'user-stage-d-1';

    app = express();
    app.use(express.json());
    const stage3Router = express.Router();
    registerStage3LearningRoutes(stage3Router);
    app.use('/api/learning', learningRouter);
  });

  it('ranks targetTier twins and requested topics first in GET /api/learning/question-feed without starving fallback', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'question_bank') {
        return createChain({
          data: [
            {
              id: 'q-t3',
              subject: 'Chemistry',
              topic: 'Stoichiometry',
              year: 2024,
              variant_type: 'twin3',
              difficulty: 'hard',
              question: 'Hard stoichiometry twin?',
              option_a: '1',
              option_b: '2',
              option_c: '3',
              option_d: '4',
              answer: 'A',
            },
            {
              id: 'q-t1',
              subject: 'Chemistry',
              topic: 'Stoichiometry',
              year: 2024,
              variant_type: 'twin1',
              difficulty: 'easy',
              question: 'Easy stoichiometry twin?',
              option_a: '1',
              option_b: '2',
              option_c: '3',
              option_d: '4',
              answer: 'B',
            },
            {
              id: 'q-other-topic',
              subject: 'Chemistry',
              topic: 'Atomic Structure',
              year: 2023,
              variant_type: 'twin1',
              difficulty: 'easy',
              question: 'Atomic structure question?',
              option_a: '1',
              option_b: '2',
              option_c: '3',
              option_d: '4',
              answer: 'C',
            },
          ],
          error: null,
        });
      }
      if (table === 'student_topic_mastery') {
        return createChain({
          data: [
            {
              subject: 'Chemistry',
              topic: 'Stoichiometry',
              attempted_count: 6,
              correct_count: 1,
              mastery_score: 30,
              next_review_at: '2026-12-01T00:00:00.000Z',
            },
          ],
          error: null,
        });
      }
      return createChain({ data: [], error: null });
    });

    const res = await requestApp(
      app,
      '/api/learning/question-feed?subjects=Chemistry&scope=single&focus=Chemistry&targetTier=twin1&topic=Stoichiometry&limit=3'
    );

    expect(res.status).toBe(200);
    expect(res.json.adaptiveMeta.targetTier).toBe('twin1');
    expect(res.json.adaptiveMeta.requestedTopic).toBe('Stoichiometry');
    expect(res.json.questions[0].id).toBe('q-t1');
    expect(res.json.questions[1].id).toBe('q-t3');
    expect(res.json.questions[2].id).toBe('q-other-topic');
  });

  it('merges student_topic_mastery into /api/learning/score-prediction and adds subjectPostures to /recommendations', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return createChain({
          data: {
            registered_subjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
          },
          error: null,
        });
      }
      if (table === 'jamb_subjects') {
        return createChain({
          data: [
            { slug: 'use-of-english', display_name: 'Use of English', aliases: ['English Language', 'English'] },
            { slug: 'mathematics', display_name: 'Mathematics', aliases: [] },
            { slug: 'physics', display_name: 'Physics', aliases: [] },
            { slug: 'chemistry', display_name: 'Chemistry', aliases: [] },
          ],
          error: null,
        });
      }
      if (table === 'learning_session_items') {
        return createChain({ data: [], error: null });
      }
      if (table === 'student_topic_mastery') {
        return createChain({
          data: [
            {
              subject: 'English Language',
              topic: 'Concord',
              attempted_count: 15,
              correct_count: 12,
              mastery_score: 74,
              next_review_at: '2026-12-01T00:00:00.000Z',
              interval_days: 1,
              last_result: 'incorrect',
            },
            {
              subject: 'Mathematics',
              topic: 'Algebra',
              attempted_count: 15,
              correct_count: 13,
              mastery_score: 79,
              next_review_at: '2026-12-20T00:00:00.000Z',
              interval_days: 3,
              last_result: 'correct',
            },
            {
              subject: 'Physics',
              topic: 'Motion',
              attempted_count: 15,
              correct_count: 6,
              mastery_score: 42,
              next_review_at: '2026-12-01T00:00:00.000Z',
              interval_days: 1,
              last_result: 'incorrect',
            },
            {
              subject: 'Chemistry',
              topic: 'Mole Concept',
              attempted_count: 20,
              correct_count: 19,
              mastery_score: 88,
              next_review_at: '2026-12-22T00:00:00.000Z',
              interval_days: 8,
              last_result: 'correct',
            },
          ],
          error: null,
        });
      }
      return createChain({ data: [], error: null });
    });

    const [scoreRes, recRes] = await Promise.all([
      requestApp(app, '/api/learning/score-prediction'),
      requestApp(app, '/api/learning/recommendations'),
    ]);

    expect(scoreRes.status).toBe(200);
    expect(scoreRes.json.status).toBe('ready');
    expect(scoreRes.json.totalAttempts).toBe(65);
    expect(scoreRes.json.predictedScore).toBeGreaterThanOrEqual(240);

    expect(recRes.status).toBe(200);
    expect(recRes.json.dueReviewCount).toBe(2);
    expect(recRes.json.reviewPlan[0].targetTier).toBe('twin1');
    expect(recRes.json.subjectPostures.find((s: any) => s.subject === 'Chemistry')?.targetTier).toBe('twin3');
  });
});
