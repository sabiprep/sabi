import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { aiLimiter } from '../middleware/rateLimit';
import { validateBody } from '../middleware/validate';
import { isGeminiStudioConfigured } from './geminiClient';
import {
  diagnoseStudentAnswer,
  generateMasteryStudyPlan,
  generateSocraticHint,
  getTutorReadiness,
} from './tutorService';

/**
 * SABI Stage 5: Live In-App AI Tutor & Exam Coach API (`/api/ai/tutor/*`)
 *
 * - Authenticated (`requireAuth`) and rate-limited (`aiLimiter`).
 * - Strictly blocks AI assistance during active timed CBT exams (`mode === 'cbt'`).
 * - Works immediately once `GEMINI_API_KEY` is configured in Vercel / server env.
 * - Never leaks API keys or fabricates responses when AI is unavailable.
 */

const router = Router();

const optionsSchema = z.strictObject({
  A: z.string().trim().min(1).max(600),
  B: z.string().trim().min(1).max(600),
  C: z.string().trim().min(1).max(600),
  D: z.string().trim().min(1).max(600),
});

const socraticHintSchema = z.strictObject({
  mode: z.enum(['smart', 'custom', 'cbt']).default('smart'),
  subject: z.string().trim().min(1).max(80),
  topic: z.string().trim().max(160).optional(),
  section: z.string().trim().max(2500).nullable().optional(),
  question: z.string().trim().min(4).max(2500),
  options: optionsSchema,
  language: z.enum(['english', 'pidgin', 'mixed']).default('english'),
});

const answerDiagnosisSchema = z.strictObject({
  mode: z.enum(['smart', 'custom', 'cbt_review', 'cbt', 'mistakes']).default('smart'),
  subject: z.string().trim().min(1).max(80),
  topic: z.string().trim().max(160).optional(),
  section: z.string().trim().max(2500).nullable().optional(),
  question: z.string().trim().min(4).max(2500),
  options: optionsSchema,
  correctOption: z.enum(['A', 'B', 'C', 'D']),
  selectedOption: z.enum(['A', 'B', 'C', 'D']).nullable().default(null),
  storedExplanation: z.string().trim().max(3000).nullable().optional(),
  language: z.enum(['english', 'pidgin', 'mixed']).default('english'),
  depth: z.enum(['short', 'detailed']).default('detailed'),
});

const masterySnapshotSchema = z.strictObject({
  subject: z.string().trim().min(1).max(80),
  status: z.enum(['unassessed', 'calibrating', 'assessed']),
  accuracyPercent: z.number().min(0).max(100).nullable(),
  attemptedCount: z.number().int().min(0).max(100000),
  weakTopics: z.array(z.string().trim().min(1).max(120)).max(6).optional(),
});

const studyPlanCoachSchema = z.strictObject({
  firstName: z.string().trim().min(1).max(60).default('Student'),
  chosenSubjects: z.array(z.string().trim().min(1).max(80)).min(1).max(6),
  masterySnapshots: z.array(masterySnapshotSchema).max(6).default([]),
  dailyMinutes: z.number().int().min(5).max(300).default(30),
  focusSubject: z.string().trim().max(80).optional(),
  focusTopics: z.array(z.string().trim().min(1).max(120)).max(6).optional(),
  explanationStyle: z.enum(['brief', 'step_by_step', 'pidgin_friendly']).default('step_by_step'),
  customNote: z.string().trim().max(500).optional(),
  cbtSummary: z
    .strictObject({
      title: z.string().trim().min(1).max(120),
      scaledUtme400: z.number().int().min(0).max(400),
      accuracyPercent: z.number().int().min(0).max(100),
      correctCount: z.number().int().min(0).max(400),
      totalQuestions: z.number().int().min(1).max(400),
      durationUsedMinutes: z.number().int().min(1).max(300),
      subjectBreakdown: z
        .array(
          z.strictObject({
            subject: z.string().trim().min(1).max(80),
            scaledScore100: z.number().int().min(0).max(100),
            correct: z.number().int().min(0).max(200),
            total: z.number().int().min(1).max(200),
          })
        )
        .min(1)
        .max(6),
      missedTopics: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
    })
    .optional(),
});

function handleTutorUpstreamError(res: any, err: unknown, label: string) {
  const msg = err instanceof Error ? err.message : String(err || 'unknown_error');
  console.warn(`[SABI AI Tutor] ${label} failed:`, msg.slice(0, 220));
  if (/429|RESOURCE_EXHAUSTED/i.test(msg)) {
    return res.status(429).json({
      error: 'SABI AI Tutor is handling high demand right now. Please try again in a few seconds.',
      code: 'AI_RATE_LIMITED',
    });
  }
  if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(msg)) {
    return res.status(503).json({
      error: 'SABI AI Tutor is temporarily unavailable. Check your server GEMINI_API_KEY configuration.',
      code: 'AI_KEY_INVALID',
    });
  }
  if (/timeout|DEADLINE_EXCEEDED/i.test(msg)) {
    return res.status(504).json({
      error: 'SABI AI Tutor took too long to respond. Please retry.',
      code: 'AI_TIMEOUT',
    });
  }
  return res.status(502).json({
    error: 'Could not reach SABI AI Tutor right now. Please try again shortly.',
    code: 'AI_UPSTREAM_ERROR',
  });
}

router.get('/status', requireAuth, (_req, res) => {
  res.set('Cache-Control', 'no-store');
  return res.json(getTutorReadiness());
});

router.post('/hint', aiLimiter, requireAuth, validateBody(socraticHintSchema), async (req, res) => {
  const userId = (req as AuthenticatedRequest).user?.id;
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });

  const input = req.body as z.infer<typeof socraticHintSchema>;
  if (input.mode === 'cbt') {
    return res.status(403).json({
      error: 'AI hints are locked during an active timed CBT exam.',
      code: 'CBT_AI_LOCKED',
    });
  }

  if (!isGeminiStudioConfigured()) {
    return res.status(503).json({
      error: 'SABI AI Tutor is not active yet because GEMINI_API_KEY is not set on the server.',
      code: 'AI_UNAVAILABLE',
    });
  }

  try {
    const result = await generateSocraticHint({
      subject: input.subject,
      topic: input.topic,
      section: input.section,
      question: input.question,
      options: input.options,
      language: input.language,
    });
    return res.json(result);
  } catch (err) {
    return handleTutorUpstreamError(res, err, 'hint');
  }
});

router.post(
  '/diagnose',
  aiLimiter,
  requireAuth,
  validateBody(answerDiagnosisSchema),
  async (req, res) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const input = req.body as z.infer<typeof answerDiagnosisSchema>;
    if (input.mode === 'cbt') {
      return res.status(403).json({
        error: 'AI diagnosis is available only after submitting your CBT exam.',
        code: 'CBT_AI_LOCKED',
      });
    }

    if (!isGeminiStudioConfigured()) {
      return res.status(503).json({
        error: 'SABI AI Tutor is not active yet because GEMINI_API_KEY is not set on the server.',
        code: 'AI_UNAVAILABLE',
      });
    }

    try {
      const result = await diagnoseStudentAnswer({
        subject: input.subject,
        topic: input.topic,
        section: input.section,
        question: input.question,
        options: input.options,
        correctOption: input.correctOption,
        selectedOption: input.selectedOption,
        storedExplanation: input.storedExplanation,
        language: input.language,
        depth: input.depth,
      });
      return res.json(result);
    } catch (err) {
      return handleTutorUpstreamError(res, err, 'diagnose');
    }
  }
);

router.post(
  '/study-plan',
  aiLimiter,
  requireAuth,
  validateBody(studyPlanCoachSchema),
  async (req, res) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    if (!isGeminiStudioConfigured()) {
      return res.status(503).json({
        error: 'SABI Exam Coach is not active yet because GEMINI_API_KEY is not set on the server.',
        code: 'AI_UNAVAILABLE',
      });
    }

    const input = req.body as z.infer<typeof studyPlanCoachSchema>;
    try {
      const result = await generateMasteryStudyPlan({
        firstName: input.firstName,
        chosenSubjects: input.chosenSubjects,
        masterySnapshots: input.masterySnapshots.map((m) => ({
          subject: m.subject,
          status: m.status,
          accuracyPercent: m.accuracyPercent ?? null,
          attemptedCount: m.attemptedCount,
          weakTopics: m.weakTopics,
        })),
        dailyMinutes: input.dailyMinutes,
        focusSubject: input.focusSubject,
        focusTopics: input.focusTopics,
        explanationStyle: input.explanationStyle,
        customNote: input.customNote,
        cbtSummary: input.cbtSummary,
      });
      return res.json(result);
    } catch (err) {
      return handleTutorUpstreamError(res, err, 'study-plan');
    }
  }
);

export default router;
