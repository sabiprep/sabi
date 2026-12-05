import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { upsertSnapshotSchema } from '../snapshots/routes';
import tutorRoutes from './tutorRoutes';
import {
  buildSyllabusFallbackChatReply,
  buildSyllabusFallbackDiagnosis,
  buildSyllabusFallbackHint,
  buildSyllabusFallbackStudyPlan,
  generateLivePracticeDrill,
  type StructuredTutorRunner,
} from './tutorService';

const originalApiKey = process.env.GEMINI_API_KEY;

afterEach(() => {
  if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalApiKey;
  vi.restoreAllMocks();
});

describe('Stage 1 — Open AI Tutor Access, Syllabus-Grounded Fallback, Live AI Drill & Vault Snapshot Schema', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/ai/tutor', tutorRoutes);

  it('provides syllabus-grounded hint, diagnosis, study plan, and chat fallbacks without dead-ends', () => {
    const hint = buildSyllabusFallbackHint({
      subject: 'Physics',
      topic: 'Projectile Motion',
      question: 'A ball is projected vertically upwards with velocity $20\\text{ m/s}$.',
      options: { A: '10 m', B: '20 m', C: '30 m', D: '40 m' },
      language: 'english',
    });
    expect(hint.model).toBe('sabi-syllabus-tutor-v1');
    expect(hint.keyConcept).toContain('Projectile Motion');
    expect(hint.hint).not.toMatch(/Option [A-D]/i);

    const diag = buildSyllabusFallbackDiagnosis({
      subject: 'Physics',
      topic: 'Projectile Motion',
      question: 'A ball is projected vertically upwards with velocity $20\\text{ m/s}$.',
      options: { A: '10 m', B: '20 m', C: '30 m', D: '40 m' },
      correctOption: 'B',
      selectedOption: 'A',
      storedExplanation: 'Using $H = \\frac{u^2}{2g} = \\frac{400}{20} = 20\\text{ m}$.',
      language: 'pidgin',
    });
    expect(diag.recommendedNextStep).toBe('easier_twin');
    expect(diag.whySelectedFailed).toContain('Option A');
    expect(diag.stepByStep).toContain('20\\text{ m}');

    const plan = buildSyllabusFallbackStudyPlan({
      firstName: 'Chidi',
      chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
      dailyMinutes: 30,
      masterySnapshots: [
        { subject: 'Physics', status: 'assessed', accuracyPercent: 45, attemptedCount: 20, weakTopics: ['Optics'] },
        { subject: 'Chemistry', status: 'unassessed', accuracyPercent: null, attemptedCount: 0 },
      ],
    });
    expect(plan.prioritySubject).toBe('Physics');
    expect(plan.actionSteps).toHaveLength(3);

    const chat = buildSyllabusFallbackChatReply({
      messages: [{ role: 'user', text: 'How do I solve quadratic equations fast?' }],
      currentSubject: 'Mathematics',
      currentTopic: 'Quadratic Equations',
      language: 'english',
      firstName: 'Chidi',
    });
    expect(chat.reply).toContain('Mathematics');
    expect(chat.topicMemoryUpdate).toContain('Quadratic Equations');
  });

  it('unlocks /api/ai/tutor/hint, /diagnose, and /study-plan for Open AI Mode guests (X-Sabi-Open-Ai: 1) even without GEMINI_API_KEY', async () => {
    delete process.env.GEMINI_API_KEY;

    const hintRes = await request(app)
      .post('/api/ai/tutor/hint')
      .set('X-Sabi-Open-Ai', '1')
      .send({
        mode: 'smart',
        subject: 'Chemistry',
        topic: 'Acids and Bases',
        question: 'What is the pH of a neutral aqueous solution at $25^\\circ\\text{C}$?',
        options: { A: '1', B: '5', C: '7', D: '14' },
      });
    expect(hintRes.status).toBe(200);
    expect(hintRes.body.model).toBe('sabi-syllabus-tutor-v1');
    expect(hintRes.body.hint).toBeTruthy();

    const diagRes = await request(app)
      .post('/api/ai/tutor/diagnose')
      .set('X-Sabi-Open-Ai', '1')
      .send({
        mode: 'smart',
        subject: 'Chemistry',
        topic: 'Acids and Bases',
        question: 'What is the pH of a neutral aqueous solution at $25^\\circ\\text{C}$?',
        options: { A: '1', B: '5', C: '7', D: '14' },
        correctOption: 'C',
        selectedOption: 'A',
      });
    expect(diagRes.status).toBe(200);
    expect(diagRes.body.recommendedNextStep).toBe('easier_twin');

    const planRes = await request(app)
      .post('/api/ai/tutor/study-plan')
      .set('X-Sabi-Open-Ai', '1')
      .send({
        firstName: 'Amina',
        chosenSubjects: ['English Language', 'Biology', 'Chemistry', 'Physics'],
        dailyMinutes: 45,
        masterySnapshots: [],
      });
    expect(planRes.status).toBe(200);
    expect(planRes.body.actionSteps).toHaveLength(3);
  });

  it('generates a live Sabi AI practice drill when Blind-Solver verification passes', async () => {
    const generatorRunner: StructuredTutorRunner = async () => ({
      model: 'gemini-4-hydrogen',
      data: {
        topic: 'Quadratic Equations',
        subtopic: 'Sum and Product of Roots',
        section: '',
        question: 'Find the sum of the roots of the equation $3x^2 - 15x + 12 = 0$.',
        option_a: '3',
        option_b: '5',
        option_c: '-5',
        option_d: '4',
        answer: 'B',
        explanation_short: 'The sum of roots is $-b/a = 15/3 = 5$.',
        explanation_full: 'Comparing with $ax^2 + bx + c = 0$, $a = 3, b = -15$. Sum of roots $= -b/a = -(-15)/3 = 5$.',
        explanation_pidgin: 'Use $-b/a$: $-(-15)/3 = 5$, so Option B correct.',
      } as any,
    });

    const solverRunner: StructuredTutorRunner = async () => ({
      model: 'gemini-4-hydrogen',
      data: {
        solved_answer: 'B',
        confidence: 0.96,
        step_by_step: 'a=3, b=-15, sum = -(-15)/3 = 5 -> B',
        is_ambiguous: false,
      } as any,
    });

    const drill = await generateLivePracticeDrill(
      {
        subject: 'Mathematics',
        topic: 'Quadratic Equations',
        targetTier: 'twin1',
      },
      { runner: generatorRunner, solverRunner }
    );

    expect(drill.source).toBe('sabi_ai_live');
    expect(drill.verifiedBy).toBe('ai_solver_verified');
    expect(drill.question.answer).toBe('B');
    expect(drill.question.variant).toBe('twin1');
    expect(drill.question.difficulty).toBe('easy');
  });

  it('safely falls back to a pre-verified twin question when Blind-Solver rejects an AI draft or GEMINI_API_KEY is absent', async () => {
    const badGeneratorRunner: StructuredTutorRunner = async () => ({
      model: 'gemini-4-hydrogen',
      data: {
        topic: 'Quadratic Equations',
        subtopic: 'Roots',
        question: 'Find $x$ if $x + 2 = 5$.',
        option_a: '3',
        option_b: '4',
        option_c: '5',
        option_d: '6',
        answer: 'D', // wrong proposed key
        explanation_short: 'x = 3',
        explanation_full: 'x = 5 - 2 = 3',
        explanation_pidgin: 'x na 3',
      } as any,
    });

    const rejectingSolverRunner: StructuredTutorRunner = async () => ({
      model: 'gemini-4-hydrogen',
      data: {
        solved_answer: 'A',
        confidence: 0.95,
        step_by_step: '5 - 2 = 3, which is Option A, not D.',
        is_ambiguous: false,
      } as any,
    });

    const fallbackDrill = await generateLivePracticeDrill(
      {
        subject: 'Mathematics',
        topic: 'Algebra',
        targetTier: 'twin3',
      },
      { runner: badGeneratorRunner, solverRunner: rejectingSolverRunner }
    );

    expect(fallbackDrill.source).toBe('verified_twin_fallback');
    expect(fallbackDrill.verifiedBy).toBe('pre_verified_bank');
    expect(fallbackDrill.question.subject).toBe('Mathematics');
    expect(fallbackDrill.question.variant).toBe('twin3');

    // HTTP route test via POST /api/ai/tutor/generate-drill
    delete process.env.GEMINI_API_KEY;
    const httpRes = await request(app)
      .post('/api/ai/tutor/generate-drill')
      .set('X-Sabi-Open-Ai', '1')
      .send({
        mode: 'smart',
        subject: 'Physics',
        topic: 'Mechanics',
        targetTier: 'twin1',
      });
    expect(httpRes.status).toBe(200);
    expect(httpRes.body.source).toBe('verified_twin_fallback');
    expect(httpRes.body.question.subject).toBe('Physics');

    // CBT mode lock check
    const cbtBlocked = await request(app)
      .post('/api/ai/tutor/generate-drill')
      .set('X-Sabi-Open-Ai', '1')
      .send({
        mode: 'cbt',
        subject: 'Physics',
        targetTier: 'twin2',
      });
    expect(cbtBlocked.status).toBe(403);
    expect(cbtBlocked.body.code).toBe('CBT_AI_LOCKED');
  });

  it('validates Vault snapshot payloads containing section, mediaType, mediaPayload, and twin/ai_live variants', () => {
    const parsed = upsertSnapshotSchema.safeParse({
      snapshotId: 'snap-AI-MTH-TWIN1-101',
      questionId: 'AI-MTH-TWIN1-101',
      canonicalQuestionId: 'AI-MTH-TWIN1-101',
      mode: 'smart',
      subjectCanonical: 'Mathematics',
      subjectLabel: 'Maths',
      topicLabel: 'Statistics',
      year: 2026,
      section: 'Use the frequency table below to answer the question.',
      mediaType: 'table',
      mediaPayload: {
        headers: ['Score', '10', '20', '30'],
        rows: [['Frequency', '2', '5', '3']],
      },
      variant: 'twin1',
      question: 'Calculate the mean score from the distribution.',
      options: { A: '18', B: '21', C: '24', D: '25' },
      answer: 'B',
      explanationShort: 'Mean = (20 + 100 + 90) / 10 = 21.',
      explanationFull: 'Sum of fx = 210, Sum of f = 10, so Mean = 210/10 = 21.',
      explanationPidgin: 'Add all fx divide by 10, you go get 21.',
      wasAnswered: true,
      selectedOption: 'B',
      isCorrect: true,
      explanationStyle: 'english',
    });

    expect(parsed.success).toBe(true);
  });
});
