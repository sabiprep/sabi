import { readFileSync } from 'fs';
import path from 'path';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildScorePrediction } from '../../shared/scorePrediction';
import {
  aggregateMasteryRowsByCanonicalTopic,
  canonicalTopicKey,
  isTopicMasteryGraduated,
  isTopicMasteryWeak,
} from './masteryPolicy';
import {
  buildStudyPlan,
  buildTopicRecommendations,
  buildScorePrediction as engineBuildScorePrediction,
} from './engineExecution';
import { selectPersonalizedQuestions } from './selectors';
import { dispatchSignalOutboxBatch } from './signalWorker';

const mockFrom = vi.fn();
const mockRpc = vi.fn();

vi.mock('../lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    from: (...args: unknown[]) => mockFrom(...args),
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

vi.mock('../middleware/requireAuth', () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = { id: 'stage3-user-1', email: 'scholar@sabi.test' };
    next();
  },
}));

vi.mock('../gamification/service', () => ({
  recordStudyActivity: vi.fn().mockResolvedValue(null),
}));

import learningRouter from './routes';

function createChain(result: { data: any; error: any; count?: number | null }) {
  const chain: any = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    lt: vi.fn(() => chain),
    gte: vi.fn(() => chain),
    in: vi.fn(() => chain),
    ilike: vi.fn(() => chain),
    not: vi.fn(() => chain),
    or: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    range: vi.fn(() => chain),
    maybeSingle: vi.fn().mockResolvedValue(result),
    single: vi.fn().mockResolvedValue(result),
    upsert: vi.fn().mockResolvedValue({ data: null, error: null }),
    insert: vi.fn().mockResolvedValue({ data: null, error: null }),
    update: vi.fn(() => chain),
    then: (resolve: any, reject?: any) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

describe('Stage 3: Learning Engine, Recommendation Engine & Smart Practice Consolidation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc.mockResolvedValue({ data: null, error: { message: 'function does not exist' } });
  });

  describe('1. Mastery Formula & Graduation Alignment', () => {
    it('graduates 3/3 (Beta 71%) and 5/6 (Beta 70%) topics and never flags them as weak', () => {
      const threeOfThree = {
        subject: 'Chemistry',
        topic: 'Stoichiometry',
        attempted_count: 3,
        correct_count: 3,
        mastery_score: 71, // Beta(2,2): (3+2)/(3+4) = 71%
        correct_streak: 3,
        interval_days: 6,
        last_result: 'correct',
        next_review_at: null,
      };
      const fiveOfSix = {
        subject: 'Physics',
        topic: 'Electrostatics',
        attempted_count: 6,
        correct_count: 5,
        mastery_score: 70, // Beta(2,2): (5+2)/(6+4) = 70%
        correct_streak: 2,
        interval_days: 3,
        last_result: 'correct',
        next_review_at: null,
      };
      const strugglingTopic = {
        subject: 'Mathematics',
        topic: 'Trigonometry',
        attempted_count: 6,
        correct_count: 3,
        mastery_score: 50,
        correct_streak: 0,
        interval_days: 1,
        last_result: 'incorrect',
        next_review_at: null,
      };

      expect(isTopicMasteryGraduated(threeOfThree)).toBe(true);
      expect(isTopicMasteryWeak(threeOfThree)).toBe(false);

      expect(isTopicMasteryGraduated(fiveOfSix)).toBe(true);
      expect(isTopicMasteryWeak(fiveOfSix)).toBe(false);

      expect(isTopicMasteryGraduated(strugglingTopic)).toBe(false);
      expect(isTopicMasteryWeak(strugglingTopic)).toBe(true);

      const recs = buildTopicRecommendations([threeOfThree, fiveOfSix, strugglingTopic]);
      expect(recs.map((r) => r.target_id)).toEqual(['Mathematics::Trigonometry']);

      const plan = buildStudyPlan(
        [threeOfThree, fiveOfSix, strugglingTopic],
        Date.now(),
        3
      );
      expect(plan.status).toBe('ready');
      expect(plan.days.every((d) => d.actions.every((a) => a.topic !== 'Stoichiometry'))).toBe(true);
      expect(plan.days.some((d) => d.actions.some((a) => a.topic === 'Trigonometry'))).toBe(true);
    });

    it('keeps 3/3 and 5/6 topics in graduatedTopics (not focusTopics) on GET /api/learning/recommendations', async () => {
      const app = express();
      app.use(express.json());
      app.use('/api/learning', learningRouter);

      const futureReview = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      mockFrom.mockImplementation((table: string) => {
        if (table === 'student_topic_mastery') {
          return createChain({
            data: [
              {
                subject: 'Chemistry',
                topic: 'Stoichiometry',
                attempted_count: 3,
                correct_count: 3,
                mastery_score: 71,
                correct_streak: 3,
                interval_days: 6,
                last_result: 'correct',
                next_review_at: futureReview,
              },
              {
                subject: 'Physics',
                topic: 'Waves',
                attempted_count: 5,
                correct_count: 2,
                mastery_score: 44,
                correct_streak: 0,
                interval_days: 1,
                last_result: 'incorrect',
                next_review_at: null,
              },
            ],
            error: null,
          });
        }
        return createChain({ data: [], error: null });
      });

      const res = await request(app).get('/api/learning/recommendations');
      expect(res.status).toBe(200);
      expect(res.body.focusTopics.map((t: any) => t.topic)).toEqual(['Waves']);
      expect(res.body.graduatedTopics.map((t: any) => t.topic)).toContain('Stoichiometry');
    });

    it('prioritizes canonical topic aliases in selectPersonalizedQuestions without flagging graduated topics as weak', () => {
      const selected = selectPersonalizedQuestions({
        candidates: [
          { id: 'q-grad', subject: 'Chemistry', topic: 'Atomic Structure', difficulty: 'medium' },
          { id: 'q-weak-alias', subject: 'Chemistry', topic: 'Stoichiometry & Mole Concept', difficulty: 'medium' },
          { id: 'q-unseen', subject: 'Chemistry', topic: 'Organic Chemistry', difficulty: 'medium' },
        ],
        mastery: [
          {
            subject: 'Chemistry',
            topic: 'Atomic Structure',
            attempted_count: 3,
            correct_count: 3,
            mastery_score: 71,
            correct_streak: 3,
            next_review_at: null,
            last_result: 'correct',
          },
          {
            subject: 'Chemistry',
            topic: 'Stoichiometry',
            attempted_count: 4,
            correct_count: 1,
            mastery_score: 38,
            correct_streak: 0,
            next_review_at: null,
            last_result: 'incorrect',
          },
        ],
        recentQuestionIds: [],
        limit: 2,
        mode: 'smart_practice',
      });

      expect(selected[0].question.id).toBe('q-weak-alias');
    });
  });

  describe('2. Split-Brain Learning Pipeline Unification', () => {
    it('merges Smart Practice student_activity_events into /analytics, /mistakes, and /coverage', async () => {
      const app = express();
      app.use(express.json());
      app.use('/api/learning', learningRouter);

      const nowIso = new Date().toISOString();
      mockFrom.mockImplementation((table: string) => {
        if (table === 'learning_session_items') {
          return createChain({ data: [], error: null });
        }
        if (table === 'student_activity_events') {
          return createChain({
            data: [
              {
                id: 'sae-1',
                client_event_id: 'ce-1',
                question_id: 'q-phys-1',
                subject: 'Physics',
                topic: 'Optics',
                selected_option: 'B',
                is_correct: false,
                elapsed_seconds: 18,
                occurred_at: nowIso,
              },
              {
                id: 'sae-2',
                client_event_id: 'ce-2',
                question_id: 'q-phys-2',
                subject: 'Physics',
                topic: 'Optics',
                selected_option: 'A',
                is_correct: true,
                elapsed_seconds: 12,
                occurred_at: nowIso,
              },
            ],
            error: null,
          });
        }
        if (table === 'jamb_syllabus_objectives') {
          return createChain({
            data: [
              { id: 'obj-1', topic_id: 'topic-optics', subtopic_id: null },
              { id: 'obj-2', topic_id: 'topic-waves', subtopic_id: null },
            ],
            error: null,
          });
        }
        if (table === 'jamb_topics') {
          return createChain({
            data: [
              { id: 'topic-optics', subject_slug: 'physics', name: 'Optics', syllabus_version_id: null, verification_status: 'verified', is_active: true },
              { id: 'topic-waves', subject_slug: 'physics', name: 'Waves', syllabus_version_id: null, verification_status: 'verified', is_active: true },
            ],
            error: null,
          });
        }
        if (table === 'jamb_subjects') {
          return createChain({
            data: [{ slug: 'physics', display_name: 'Physics' }],
            error: null,
          });
        }
        if (table === 'question_bank') {
          return createChain({
            data: [
              { id: 'q-phys-1', subject: 'Physics', topic: 'Optics', topic_id: 'topic-optics', subtopic_id: null, question: 'Q1', answer: 'A' },
              { id: 'q-phys-2', subject: 'Physics', topic: 'Optics', topic_id: 'topic-optics', subtopic_id: null, question: 'Q2', answer: 'A' },
            ],
            error: null,
          });
        }
        if (table === 'student_topic_mastery') {
          return createChain({ data: [], error: null });
        }
        if (table === 'student_daily_usage') {
          return createChain({ data: [], error: null });
        }
        return createChain({ data: [], error: null });
      });

      const [analyticsRes, mistakesRes, coverageRes] = await Promise.all([
        request(app).get('/api/learning/analytics'),
        request(app).get('/api/learning/mistakes'),
        request(app).get('/api/learning/coverage'),
      ]);

      expect(analyticsRes.status).toBe(200);
      expect(analyticsRes.body.total_attempts).toBe(2);
      expect(analyticsRes.body.correct_attempts).toBe(1);
      expect(analyticsRes.body.accuracy).toBe(50);
      expect(analyticsRes.body.sample.activity_events_count).toBe(2);

      expect(mistakesRes.status).toBe(200);
      expect(mistakesRes.body.total).toBe(1);
      expect(mistakesRes.body.mistakes[0].questionId).toBe('q-phys-1');
      expect(mistakesRes.body.mistakes[0].source).toBe('student_activity_events');

      expect(coverageRes.status).toBe(200);
      expect(coverageRes.body.status).toBe('ready');
      expect(coverageRes.body.total_objectives).toBe(2);
      expect(coverageRes.body.covered_objectives).toBe(1);
      expect(coverageRes.body.coverage_percent).toBe(50);
    });

    it('processes Smart Practice student_activity_events inside signalWorker when learning_session_items is empty', async () => {
      const observedSignals: any[] = [];
      const mockDb: any = {
        from: (table: string) => {
          if (table === 'signal_processing_outbox') {
            return {
              select: () => ({
                in: () => ({
                  lte: () => ({
                    order: () => ({
                      limit: async () => ({
                        data: [
                          {
                            id: 'outbox-1',
                            user_id: 'u-smart',
                            event_kind: 'learning_event_received',
                            idempotency_key: 'activity-sync:u-smart:ce-1',
                            payload: { source: 'activity_sync', learning_event_id: 'ce-1' },
                            processing_status: 'pending',
                            attempt_count: 0,
                          },
                        ],
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
              update: () => ({
                eq: () => Promise.resolve({ error: null }),
              }),
            };
          }
          if (table === 'learning_session_items') {
            return createChain({ data: [], error: null });
          }
          if (table === 'student_activity_events') {
            return createChain({
              data: [
                { is_correct: true, elapsed_seconds: 12, occurred_at: '2026-12-07T10:00:00Z' },
                { is_correct: false, elapsed_seconds: 18, occurred_at: '2026-12-07T10:00:18Z' },
                { is_correct: true, elapsed_seconds: 10, occurred_at: '2026-12-07T10:00:30Z' },
              ],
              error: null,
            });
          }
          if (table === 'student_signal_observations') {
            return {
              upsert: async (payload: any[]) => {
                observedSignals.push(...payload);
                return { error: null };
              },
            };
          }
          return createChain({ data: [], error: null });
        },
      };

      const result = await dispatchSignalOutboxBatch(mockDb, 5);
      expect(result.completed).toBe(1);
      expect(result.signalsGenerated).toBeGreaterThanOrEqual(2);
      const accSignal = observedSignals.find((s) => s.signal_key === 'learning.answer_accuracy');
      const timeSignal = observedSignals.find((s) => s.signal_key === 'learning.answer_time_ms');
      expect(accSignal?.value).toBeCloseTo(2 / 3, 2);
      expect(timeSignal?.value).toBeGreaterThan(0);
    });
  });

  describe('3. Single Authoritative Score Prediction & 5-Day Evidence Gate', () => {
    it('shares exact 0-400 score prediction math between shared/scorePrediction and engineExecution', () => {
      const input = [
        { subject: 'English Language', attempted: 50, correct: 40 },
        { subject: 'Mathematics', attempted: 50, correct: 35 },
        { subject: 'Physics', attempted: 50, correct: 30 },
        { subject: 'Chemistry', attempted: 50, correct: 45 },
      ];
      const sharedRes = buildScorePrediction(input, { activePracticeDays: 5 });
      const engineRes = engineBuildScorePrediction(input, { activePracticeDays: 5 });
      expect(engineRes).toEqual(sharedRes);
      expect(sharedRes.status).toBe('ready');
      expect(sharedRes.predictedScore).toBe(283);
    });

    it('blocks ?activeDays=99 query bypass and 1-day cram attempts on GET /api/learning/score-prediction', async () => {
      const app = express();
      app.use(express.json());
      app.use('/api/learning', learningRouter);

      const oneDayAgo = '2026-12-07T12:00:00.000Z';
      mockFrom.mockImplementation((table: string) => {
        if (table === 'profiles') {
          return createChain({
            data: { registered_subjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'] },
            error: null,
          });
        }
        if (table === 'jamb_subjects') {
          return createChain({
            data: [
              { slug: 'english', display_name: 'English Language', aliases: ['Use of English'] },
              { slug: 'mathematics', display_name: 'Mathematics', aliases: ['Maths'] },
              { slug: 'physics', display_name: 'Physics', aliases: [] },
              { slug: 'chemistry', display_name: 'Chemistry', aliases: [] },
            ],
            error: null,
          });
        }
        if (table === 'student_topic_mastery') {
          return createChain({
            data: [
              { subject: 'English Language', topic: 'Concord', attempted_count: 15, correct_count: 14, interval_days: 1 },
              { subject: 'Mathematics', topic: 'Algebra', attempted_count: 15, correct_count: 13, interval_days: 1 },
              { subject: 'Physics', topic: 'Motion', attempted_count: 15, correct_count: 12, interval_days: 1 },
              { subject: 'Chemistry', topic: 'Acids', attempted_count: 15, correct_count: 14, interval_days: 1 },
            ],
            error: null,
          });
        }
        if (table === 'student_daily_usage') {
          // Only 1 real study day despite 60 questions crammed!
          return createChain({
            data: [
              {
                activity_date: '2026-12-07',
                questions_practiced: 60,
                study_seconds: 1800,
                sessions_completed: 2,
              },
            ],
            error: null,
          });
        }
        if (table === 'student_activity_events') {
          return createChain({
            data: [{ activity_date_wat: '2026-12-07', occurred_at: oneDayAgo }],
            error: null,
          });
        }
        return createChain({ data: [], error: null });
      });

      const res = await request(app).get('/api/learning/score-prediction?activeDays=99');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('insufficient_data');
      expect(res.body.evidenceGateUnlocked).toBe(false);
      expect(res.body.activePracticeDays).toBe(1);
      expect(res.body.predictedScore).toBeNull();
    });
  });

  describe('4. Query-Window Starvation RPC & Canonical Topic Matching', () => {
    it('uses fetch_unseen_question_feed RPC on GET /api/learning/question-feed and ranks canonical weak topic aliases first', async () => {
      const app = express();
      app.use(express.json());
      app.use('/api/learning', learningRouter);

      mockRpc.mockImplementation((fnName: string) => {
        if (fnName === 'fetch_unseen_question_feed') {
          return Promise.resolve({
            data: [
              {
                id: 'rpc-q-strong',
                subject: 'Chemistry',
                topic: 'Atomic Structure',
                difficulty: 'medium',
                variant_type: 'twin2',
                question: 'Which particle has a negative charge?',
                option_a: 'Electron',
                option_b: 'Proton',
                option_c: 'Neutron',
                option_d: 'Alpha',
                answer: 'A',
                explanation: 'Electrons carry negative charge.',
              },
              {
                id: 'rpc-q-weak-alias',
                subject: 'Chemistry',
                topic: 'Stoichiometry & Mole Concept',
                difficulty: 'medium',
                variant_type: 'twin2',
                question: 'How many moles are in 44g of CO2?',
                option_a: '1 mole',
                option_b: '2 moles',
                option_c: '3 moles',
                option_d: '4 moles',
                answer: 'A',
                explanation: 'Molar mass of CO2 is 44 g/mol.',
              },
            ],
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: { message: 'function does not exist' } });
      });

      mockFrom.mockImplementation((table: string) => {
        if (table === 'student_topic_mastery') {
          return createChain({
            data: [
              {
                subject: 'Chemistry',
                topic: 'Stoichiometry',
                attempted_count: 4,
                correct_count: 1,
                mastery_score: 38,
                correct_streak: 0,
                interval_days: 1,
                last_result: 'incorrect',
                next_review_at: null,
              },
              {
                subject: 'Chemistry',
                topic: 'Atomic Structure',
                attempted_count: 3,
                correct_count: 3,
                mastery_score: 71,
                correct_streak: 3,
                interval_days: 6,
                last_result: 'correct',
                next_review_at: new Date(Date.now() + 86400000 * 5).toISOString(),
              },
            ],
            error: null,
          });
        }
        return createChain({ data: [], error: null });
      });

      const res = await request(app).get(
        '/api/learning/question-feed?subjects=Chemistry&scope=single&limit=2'
      );
      expect(res.status).toBe(200);
      expect(mockRpc).toHaveBeenCalledWith(
        'fetch_unseen_question_feed',
        expect.objectContaining({
          p_user_id: 'stage3-user-1',
          p_subjects: ['Chemistry'],
        })
      );
      expect(res.body.questions[0].id).toBe('rpc-q-weak-alias');
      expect(res.body.adaptiveMeta.weakTopicsCount).toBe(1);
    });

    it('merges duplicate alias rows via canonicalTopicKey in aggregateMasteryRowsByCanonicalTopic', () => {
      const merged = aggregateMasteryRowsByCanonicalTopic([
        {
          subject: 'Chemistry',
          topic: 'Stoichiometry',
          attempted_count: 2,
          correct_count: 2,
          mastery_score: 67,
          correct_streak: 2,
          last_attempt_at: '2026-12-06T10:00:00Z',
          last_result: 'correct',
        },
        {
          subject: 'Chemistry',
          topic: 'Stoichiometry & Mole Concept',
          attempted_count: 2,
          correct_count: 2,
          mastery_score: 67,
          correct_streak: 2,
          last_attempt_at: '2026-12-07T10:00:00Z',
          last_result: 'correct',
        },
      ]);

      expect(canonicalTopicKey('Chemistry', 'Stoichiometry')).toBe(
        canonicalTopicKey('Chemistry', 'Stoichiometry & Mole Concept')
      );
      expect(merged).toHaveLength(1);
      expect(merged[0].attempted_count).toBe(4);
      expect(merged[0].correct_count).toBe(4);
      expect(isTopicMasteryGraduated(merged[0])).toBe(true);
    });

    it('matches client buildLocalBoostSnapshot score prediction with shared buildScorePrediction and merges alias topics in userProgressStore', async () => {
      const storage = new Map<string, string>();
      const prevWindow = (globalThis as any).window;
      const prevLocalStorage = (globalThis as any).localStorage;
      const mockStorage = {
        getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
        setItem: (k: string, v: string) => storage.set(k, String(v)),
        removeItem: (k: string) => storage.delete(k),
        clear: () => storage.clear(),
      };
      (globalThis as any).window = { dispatchEvent: vi.fn() };
      (globalThis as any).localStorage = mockStorage;

      try {
        const { recordStudyActivity, getRealUserProgress, saveRealUserProgress } = await import(
          '../../src/utils/userProgressStore'
        );
        const { buildLocalBoostSnapshot } = await import('../../src/utils/learningBoostClient');

        recordStudyActivity({
          subject: 'Chemistry',
          topic: 'Stoichiometry',
          isCorrect: true,
          mode: 'smart',
        });
        recordStudyActivity({
          subject: 'Chemistry',
          topic: 'Stoichiometry & Mole Concept',
          isCorrect: true,
          mode: 'smart',
        });
        recordStudyActivity({
          subject: 'Chemistry',
          topic: 'Stoichiometry',
          isCorrect: true,
          mode: 'smart',
        });

        const progress = getRealUserProgress();
        const chemTopicKeys = Object.keys(progress.topicStats.Chemistry || {});
        expect(chemTopicKeys).toEqual(['Stoichiometry']);
        expect(progress.topicStats.Chemistry.Stoichiometry.solved).toBe(3);
        expect(progress.topicStats.Chemistry.Stoichiometry.correct).toBe(3);

        // Seed 5 real active study days and 4 subjects (>= 10 attempts each)
        saveRealUserProgress(
          {
            ...progress,
            subjectStats: {
              'English Language': { solved: 50, correct: 40, rating: 80 },
              Mathematics: { solved: 50, correct: 35, rating: 70 },
              Physics: { solved: 50, correct: 30, rating: 60 },
              Chemistry: { solved: 50, correct: 45, rating: 90 },
            },
            dailyActivityLog: {
              '2026-12-03': { date: '2026-12-03', questionsPracticed: 40, correctCount: 30, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['English Language', 'Mathematics'] },
              '2026-12-04': { date: '2026-12-04', questionsPracticed: 40, correctCount: 30, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['Mathematics', 'Physics'] },
              '2026-12-05': { date: '2026-12-05', questionsPracticed: 40, correctCount: 30, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['Physics', 'Chemistry'] },
              '2026-12-06': { date: '2026-12-06', questionsPracticed: 40, correctCount: 30, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['Chemistry', 'English Language'] },
              '2026-12-07': { date: '2026-12-07', questionsPracticed: 40, correctCount: 30, levelsAttempted: 1, flawlessLevelsCleared: 0, subjectsPracticed: ['English Language', 'Mathematics', 'Physics', 'Chemistry'] },
            },
          },
          { skipRemoteSync: true }
        );

        const snap = buildLocalBoostSnapshot(['English Language', 'Mathematics', 'Physics', 'Chemistry']);
        const expected = buildScorePrediction(
          [
            { subject: 'English Language', attempted: 50, correct: 40 },
            { subject: 'Mathematics', attempted: 50, correct: 35 },
            { subject: 'Physics', attempted: 50, correct: 30 },
            { subject: 'Chemistry', attempted: 50, correct: 45 },
          ],
          { activePracticeDays: 5 }
        );

        expect(snap.scorePrediction.status).toBe('ready');
        expect(snap.scorePrediction.predictedScore).toBe(expected.predictedScore);
        expect(snap.scorePrediction.lowerBound).toBe(expected.lowerBound);
        expect(snap.scorePrediction.upperBound).toBe(expected.upperBound);
      } finally {
        (globalThis as any).window = prevWindow;
        (globalThis as any).localStorage = prevLocalStorage;
      }
    });
  });

  describe('5. Migration #44 SQL Integrity & Security', () => {
    it('defines fetch_unseen_question_feed with SECURITY DEFINER, locked search_path, service_role-only grants, and 4 indexes', () => {
      const sqlPath = path.resolve(
        process.cwd(),
        'supabase/migrations/20261207140000_stage3_learning_consolidation_and_feed_rpc.sql'
      );
      const sql = readFileSync(sqlPath, 'utf8');

      expect(sql).toContain('idx_student_activity_events_user_type_question');
      expect(sql).toContain('idx_student_activity_events_user_mistakes');
      expect(sql).toContain('idx_learning_session_items_user_answered_question');
      expect(sql).toContain('idx_question_bank_published_subject_variant');
      expect(sql).toContain('CREATE OR REPLACE FUNCTION public.fetch_unseen_question_feed');
      expect(sql).toContain('SECURITY DEFINER');
      expect(sql).toContain('SET search_path = public, pg_temp');
      expect(sql).toContain('REVOKE ALL ON FUNCTION public.fetch_unseen_question_feed');
      expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.fetch_unseen_question_feed');
      expect(sql).toContain('TO service_role');
    });
  });
});
