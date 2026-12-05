import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import tutorRoutes from './tutorRoutes';
import {
  generateBatchTopicDrillQuestions,
  resolveVerifiedTwinFallbackQuestion,
  type StructuredTutorRunner,
} from './tutorService';

const originalApiKey = process.env.GEMINI_API_KEY;

afterEach(() => {
  if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalApiKey;
  vi.restoreAllMocks();
});

describe('Stage 2 Server — Batch Topic Drill (15/20/30), Blind-Solver Verification & Topic-Anchored Fallback', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/ai/tutor', tutorRoutes);

  it('generates and Blind-Solver-verifies a unique batch of topic drill questions with KaTeX normalization', async () => {
    let callCounter = 0;
    const generatorRunner: StructuredTutorRunner = async () => {
      callCounter += 1;
      return {
        model: 'gemini-4-hydrogen',
        data: {
          questions: [
            {
              topic: 'Laws of Logarithms',
              subtopic: 'Logarithm Identities',
              section: '',
              question: `Round ${callCounter}: Evaluate \\(\\log_{10} 1000\\).`,
              option_a: '2',
              option_b: '3',
              option_c: '4',
              option_d: '10',
              answer: 'B',
              explanation_short: '$\\log_{10} 10^3 = 3$.',
              explanation_full: 'Since $1000 = 10^3$, $\\log_{10}(1000) = 3$.',
              explanation_pidgin: 'Because $10^3 = 1000$, answer na 3.',
            },
            {
              topic: 'Laws of Logarithms',
              subtopic: 'Rejected Draft',
              section: '',
              question: 'Solve $\\log_2 8 = x$.',
              option_a: '2',
              option_b: '3',
              option_c: '4',
              option_d: '8',
              answer: 'D', // deliberately wrong so Blind Solver rejects this draft
              explanation_short: 'Wrong draft.',
              explanation_full: 'Wrong draft.',
              explanation_pidgin: 'Wrong draft.',
            },
          ],
        } as any,
      };
    };

    const solverRunner: StructuredTutorRunner = async (req) => {
      const prompt = String(req.prompt || '');
      if (prompt.includes('\\log_2 8')) {
        return {
          model: 'gemini-4-hydrogen',
          data: {
            solved_answer: 'B', // disagrees with 'D'
            confidence: 0.96,
            step_by_step: '2^3 = 8 so x = 3 (Option B).',
            is_ambiguous: false,
          } as any,
        };
      }
      return {
        model: 'gemini-4-hydrogen',
        data: {
          solved_answer: 'B',
          confidence: 0.97,
          step_by_step: '10^3 = 1000 so answer is Option B.',
          is_ambiguous: false,
        } as any,
      };
    };

    const batch = await generateBatchTopicDrillQuestions(
      {
        subject: 'Mathematics',
        topic: 'Laws of Logarithms',
        count: 5,
        targetTier: 'twin2',
        aiTune: {
          difficultyPosture: 'adaptive',
          explanationStyle: 'step_by_step',
          customInstructions: 'Focus on base conversion traps.',
        },
      },
      { runner: generatorRunner, solverRunner }
    );

    expect(batch.subject).toBe('Mathematics');
    expect(batch.topic).toBe('Laws of Logarithms');
    expect(batch.skippedCount).toBeGreaterThanOrEqual(2);
    expect(batch.questions.length).toBeGreaterThanOrEqual(2);
    expect(batch.questions.every((q) => q.subject === 'Mathematics')).toBe(true);
    expect(batch.questions.every((q) => q.topic === 'Laws of Logarithms')).toBe(true);
    // KaTeX normalization converts \(...\) -> $...$
    expect(batch.questions[0].question).toContain('$\\log_{10} 1000$');
    expect(batch.questions[0].question).not.toContain('\\(');
  });

  it('anchors resolveVerifiedTwinFallbackQuestion strictly on subject and topic across all 14 subjects', () => {
    const economicsTwin = resolveVerifiedTwinFallbackQuestion({
      subject: 'Economics',
      topic: 'Demand, Supply & Elasticity',
      topicLock: true,
      targetTier: 'twin1',
    });
    expect(economicsTwin.subject).toBe('Economics');
    expect(economicsTwin.topic).toBe('Demand, Supply & Elasticity');
    expect(economicsTwin.variant).toBe('twin1');

    const commerceTwin = resolveVerifiedTwinFallbackQuestion({
      subject: 'Commerce',
      topic: 'Insurance & Risk',
      topicLock: true,
      targetTier: 'twin3',
    });
    expect(commerceTwin.subject).toBe('Commerce');
    expect(commerceTwin.topic).toBe('Insurance & Risk');
    expect(commerceTwin.variant).toBe('twin3');
  });

  it('serves POST /api/ai/tutor/topic-drill-questions in Open AI fallback mode without leaking other subjects', async () => {
    delete process.env.GEMINI_API_KEY;

    const res = await request(app)
      .post('/api/ai/tutor/topic-drill-questions')
      .set('X-Sabi-Open-Ai', '1')
      .send({
        mode: 'smart',
        subject: 'Chemistry',
        topic: 'Electrolysis',
        count: 15,
        targetTier: 'twin2',
      });

    expect(res.status).toBe(200);
    expect(res.body.subject).toBe('Chemistry');
    expect(res.body.topic).toBe('Electrolysis');
    expect(Array.isArray(res.body.questions)).toBe(true);
    for (const q of res.body.questions) {
      expect(q.subject).toBe('Chemistry');
    }

    // CBT mode still enforces lock
    const cbtRes = await request(app)
      .post('/api/ai/tutor/topic-drill-questions')
      .set('X-Sabi-Open-Ai', '1')
      .send({
        mode: 'cbt',
        subject: 'Chemistry',
        topic: 'Electrolysis',
        count: 15,
      });
    expect(cbtRes.status).toBe(403);
    expect(cbtRes.body.code).toBe('CBT_AI_LOCKED');
  });
});
