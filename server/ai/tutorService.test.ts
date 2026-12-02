import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  diagnoseStudentAnswer,
  generateMasteryStudyPlan,
  generateSocraticHint,
  sanitizeSocraticHintText,
  type StructuredTutorRunner,
} from './tutorService';

vi.mock('../middleware/requireAuth', () => ({
  requireAuth: (req: any, res: any, next: any) => {
    const auth = String(req.headers.authorization || '');
    if (auth === 'Bearer valid-student-token') {
      req.user = { id: 'student-123', email: 'student@sabi.ng' };
      req.role = 'STUDENT';
      return next();
    }
    return res.status(401).json({ error: 'Authentication required.' });
  },
}));

import tutorRoutes from './tutorRoutes';

const originalApiKey = process.env.GEMINI_API_KEY;

afterEach(() => {
  if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalApiKey;
  vi.restoreAllMocks();
});

describe('Stage 5: SABI AI Tutor Service', () => {
  it('strips accidental answer-letter spoilers from Socratic hints', () => {
    const cleaned = sanitizeSocraticHintText(
      'Recall the sum of roots formula $-b/a$. The correct answer is Option A. Choose option A now.'
    );
    expect(cleaned).toContain('$-b/a$');
    expect(cleaned).not.toMatch(/Option A/i);
    expect(cleaned).not.toMatch(/correct answer is/i);
  });

  it('generates a structured non-spoiler Socratic hint', async () => {
    const mockRunner: StructuredTutorRunner = async (req) => {
      expect(req.systemInstruction).toContain('NEVER state, reveal, or hint at which option letter');
      expect(req.prompt).toContain('Mathematics');
      return {
        model: 'gemini-4-hydrogen',
        data: {
          hint: 'Write the equation in standard form $ax^2 + bx + c = 0$ and compare the coefficients.',
          key_concept: 'Sum of Quadratic Roots',
          formula_or_rule: '$\\alpha + \\beta = -\\frac{b}{a}$',
        } as any,
      };
    };

    const result = await generateSocraticHint(
      {
        subject: 'Mathematics',
        topic: 'Quadratic Equations',
        question: 'Find the sum of roots of $2x^2 - 12x + 10 = 0$.',
        options: { A: '6', B: '-6', C: '5', D: '12' },
        language: 'english',
      },
      { runner: mockRunner }
    );

    expect(result.keyConcept).toBe('Sum of Quadratic Roots');
    expect(result.formulaOrRule).toContain('\\frac{b}{a}');
    expect(result.hint).not.toMatch(/Option [A-D]/i);
  });

  it('diagnoses exact wrong option traps and recommends easier_twin on miss vs harder_twin on hit', async () => {
    const mockRunner: StructuredTutorRunner = async (req) => {
      expect(req.systemInstruction).toContain('NEVER dispute, change, or override it');
      return {
        model: 'gemini-4-hydrogen',
        data: {
          diagnosis: 'You applied $+b/a$ instead of $-b/a$, which flipped the sign.',
          why_selected_failed:
            'Option B ($-6$) comes from forgetting the leading negative sign in $-\\frac{b}{a}$.',
          step_by_step:
            '1. Identify $a = 2$ and $b = -12$.\n2. Compute $-\\frac{b}{a} = -\\frac{-12}{2} = 6$.',
          jamb_exam_tip: 'Always double-check the minus sign in sum of roots before clicking!',
        } as any,
      };
    };

    const wrongDiag = await diagnoseStudentAnswer(
      {
        subject: 'Mathematics',
        topic: 'Quadratic Equations',
        question: 'Find the sum of roots of $2x^2 - 12x + 10 = 0$.',
        options: { A: '6', B: '-6', C: '5', D: '12' },
        correctOption: 'A',
        selectedOption: 'B',
        language: 'pidgin',
      },
      { runner: mockRunner }
    );

    expect(wrongDiag.recommendedNextStep).toBe('easier_twin');
    expect(wrongDiag.whySelectedFailed).toContain('Option B');
    expect(wrongDiag.stepByStep).toContain('-\\frac{-12}{2}');

    const rightDiag = await diagnoseStudentAnswer(
      {
        subject: 'Mathematics',
        topic: 'Quadratic Equations',
        question: 'Find the sum of roots of $2x^2 - 12x + 10 = 0$.',
        options: { A: '6', B: '-6', C: '5', D: '12' },
        correctOption: 'A',
        selectedOption: 'A',
        language: 'english',
      },
      { runner: mockRunner }
    );

    expect(rightDiag.recommendedNextStep).toBe('harder_twin');
    expect(rightDiag.whySelectedFailed).toBeUndefined();
  });

  it('builds a mastery-grounded study plan that respects unassessed subjects and stays within chosenSubjects', async () => {
    const mockRunner: StructuredTutorRunner = async (req) => {
      expect(req.systemInstruction).toContain('NEVER invent or estimate percentage scores');
      expect(req.prompt).toContain('Unassessed (0 attempts — do not invent a score)');
      return {
        model: 'gemini-4-hydrogen',
        data: {
          headline: 'Lock In Physics & Calibrate Chemistry',
          coach_summary:
            'Ada, your assessed Physics accuracy is 48% while Chemistry is still unassessed. Let us shore up Physics first and run a quick Chemistry baseline.',
          priority_subject: 'NonExistentSubject',
          priority_topic: 'Projectile Motion',
          action_steps: [
            'Complete 10 Smart Practice questions in Physics (Projectile Motion).',
            'Take a 10-question Chemistry calibration set to establish your real baseline.',
            'Review every missed question in your Mistakes Vault before bed.',
          ],
          exam_readiness_note:
            'Complete baseline practice in Chemistry so SABI can calibrate all 4 UTME subjects honestly.',
        } as any,
      };
    };

    const plan = await generateMasteryStudyPlan(
      {
        firstName: 'Ada',
        chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
        focusSubject: 'Physics',
        dailyMinutes: 30,
        masterySnapshots: [
          { subject: 'English Language', status: 'assessed', accuracyPercent: 76, attemptedCount: 25 },
          { subject: 'Mathematics', status: 'calibrating', accuracyPercent: 60, attemptedCount: 5 },
          { subject: 'Physics', status: 'assessed', accuracyPercent: 48, attemptedCount: 18 },
          { subject: 'Chemistry', status: 'unassessed', accuracyPercent: null, attemptedCount: 0 },
        ],
      },
      { runner: mockRunner }
    );

    // Invalid model priority_subject safely falls back to focusSubject inside chosenSubjects
    expect(plan.prioritySubject).toBe('Physics');
    expect(plan.actionSteps).toHaveLength(3);
  });
});

describe('Stage 5: /api/ai/tutor Express Routes Security & CBT Lock', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/ai/tutor', tutorRoutes);

  it('enforces authentication on /status and never leaks GEMINI_API_KEY', async () => {
    process.env.GEMINI_API_KEY = 'super-secret-gemini-key-xyz';

    await expect(request(app).get('/api/ai/tutor/status')).resolves.toMatchObject({ status: 401 });

    const okRes = await request(app)
      .get('/api/ai/tutor/status')
      .set('Authorization', 'Bearer valid-student-token');
    expect(okRes.status).toBe(200);
    expect(okRes.body.configured).toBe(true);
    expect(okRes.body.credentialsExposed).toBe(false);
    expect(JSON.stringify(okRes.body)).not.toContain('super-secret-gemini-key-xyz');
  });

  it('strictly blocks hints and diagnosis during an active timed CBT exam (403 CBT_AI_LOCKED)', async () => {
    process.env.GEMINI_API_KEY = 'test-key';

    const hintRes = await request(app)
      .post('/api/ai/tutor/hint')
      .set('Authorization', 'Bearer valid-student-token')
      .send({
        mode: 'cbt',
        subject: 'Physics',
        question: 'What is the SI unit of force?',
        options: { A: 'Joule', B: 'Newton', C: 'Watt', D: 'Pascal' },
      });
    expect(hintRes.status).toBe(403);
    expect(hintRes.body.code).toBe('CBT_AI_LOCKED');

    const diagRes = await request(app)
      .post('/api/ai/tutor/diagnose')
      .set('Authorization', 'Bearer valid-student-token')
      .send({
        mode: 'cbt',
        subject: 'Physics',
        question: 'What is the SI unit of force?',
        options: { A: 'Joule', B: 'Newton', C: 'Watt', D: 'Pascal' },
        correctOption: 'B',
        selectedOption: 'A',
      });
    expect(diagRes.status).toBe(403);
    expect(diagRes.body.code).toBe('CBT_AI_LOCKED');
  });

  it('returns honest 503 AI_UNAVAILABLE when GEMINI_API_KEY is not set', async () => {
    delete process.env.GEMINI_API_KEY;

    const res = await request(app)
      .post('/api/ai/tutor/hint')
      .set('Authorization', 'Bearer valid-student-token')
      .send({
        mode: 'smart',
        subject: 'Chemistry',
        question: 'What is the pH of a neutral aqueous solution at 25 C?',
        options: { A: '1', B: '5', C: '7', D: '14' },
      });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('AI_UNAVAILABLE');
  });
});
