import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { aiLimiter } from '../middleware/rateLimit';
import { validateBody } from '../middleware/validate';
import { isGeminiStudioConfigured } from './geminiClient';
import {
  buildSyllabusFallbackDiagnosis,
  buildSyllabusFallbackHint,
  buildSyllabusFallbackStudyPlan,
  diagnoseStudentAnswer,
  generateBatchTopicDrillQuestions,
  generateLivePracticeDrill,
  generateMasteryStudyPlan,
  generateSocraticHint,
  getTutorReadiness,
} from './tutorService';

/**
 * SABI Stage 1 & Stage 5: Live In-App AI Tutor, Exam Coach & Live Drill API (`/api/ai/tutor/*`)
 *
 * - Supports authenticated users AND Open AI Mode guest/local learners (`X-Sabi-Open-Ai: 1`).
 * - Strictly blocks AI assistance during active timed CBT exams (`mode === 'cbt'`).
 * - Uses `geminiClient.ts` (`gemini-4-hydrogen`) when `GEMINI_API_KEY` is configured and
 *   automatically falls back to SABI's Syllabus-Grounded Tutor when Open AI Mode is active.
 */

const router = Router();

export function isOpenAiGuestAllowed(): boolean {
  const isProd = process.env.NODE_ENV?.trim().toLowerCase() === 'production';
  const explicitGuestFlag = process.env.SABI_ALLOW_GUEST_AI?.trim().toLowerCase();
  if (explicitGuestFlag === 'true' || explicitGuestFlag === '1') return true;
  if (explicitGuestFlag === 'false' || explicitGuestFlag === '0') return false;
  return !isProd;
}

export function requireAuthOrOpenAiGuest(req: Request, res: Response, next: NextFunction) {
  const authHeader = String(req.headers.authorization || '').trim();
  const openAiHeader = String(req.headers['x-sabi-open-ai'] || '').trim();
  if (!authHeader && openAiHeader === '1') {
    if (!isOpenAiGuestAllowed()) {
      return res.status(401).json({
        error: 'Authentication is required for AI tutor access in production.',
        code: 'AUTH_REQUIRED',
      });
    }
    (req as AuthenticatedRequest).user = {
      id: 'sabi-open-guest',
      email: 'guest@sabi.local',
    } as any;
    return next();
  }
  return requireAuth(req, res, next);
}

function shouldUseSyllabusFallback(req: Request): boolean {
  return (
    String(req.headers['x-sabi-open-ai'] || '').trim() === '1' ||
    String(req.headers['x-sabi-allow-fallback'] || '').trim() === '1'
  );
}

const optionsSchema = z.strictObject({
  A: z.string().trim().min(1).max(600),
  B: z.string().trim().min(1).max(600),
  C: z.string().trim().min(1).max(600),
  D: z.string().trim().min(1).max(600),
});

const aiTuneSchema = z
  .strictObject({
    difficultyPosture: z.enum(['confidence', 'adaptive', 'challenge']).optional(),
    explanationStyle: z.enum(['brief', 'step_by_step', 'pidgin_friendly']).optional(),
    customInstructions: z.string().trim().max(500).optional(),
    focusTopics: z.array(z.string().trim().min(1).max(120)).max(8).optional(),
  })
  .optional();

const socraticHintSchema = z.strictObject({
  mode: z.enum(['smart', 'custom', 'cbt']).default('smart'),
  subject: z.string().trim().min(1).max(80),
  topic: z.string().trim().max(160).optional(),
  section: z.string().trim().max(2500).nullable().optional(),
  question: z.string().trim().min(4).max(2500),
  options: optionsSchema,
  language: z.enum(['english', 'pidgin', 'mixed']).default('english'),
  aiTune: aiTuneSchema,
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
  aiTune: aiTuneSchema,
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

const liveDrillParentQuestionSchema = z.strictObject({
  id: z.string().trim().min(1).max(140),
  subject: z.string().trim().min(1).max(80),
  topic: z.string().trim().max(160).optional(),
  subtopic: z.string().trim().max(160).optional(),
  year: z.number().int().min(1978).max(2100).optional(),
  section: z.string().trim().max(2500).nullable().optional(),
  question: z.string().trim().min(4).max(2500),
  options: optionsSchema,
  answer: z.enum(['A', 'B', 'C', 'D']),
  explanation: z.string().trim().max(3000).optional(),
  explanationShort: z.string().trim().max(1500).optional(),
  explanationPidgin: z.string().trim().max(2500).optional(),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
  variant: z.enum(['original', 'twin1', 'twin2', 'twin3', 'ai_live']).optional(),
});

const liveDrillRequestSchema = z.strictObject({
  mode: z.enum(['smart', 'custom', 'assistant', 'cbt']).default('smart'),
  subject: z.string().trim().min(1).max(80),
  topic: z.string().trim().max(160).optional(),
  topicLock: z.boolean().optional(),
  targetTier: z.enum(['twin1', 'twin2', 'twin3']).default('twin2'),
  parentQuestion: liveDrillParentQuestionSchema.optional(),
  excludeIds: z.array(z.string().trim().min(1).max(140)).max(120).optional(),
  language: z.enum(['english', 'pidgin', 'mixed']).default('english'),
  aiTune: aiTuneSchema,
});

const topicDrillBatchSchema = z.strictObject({
  mode: z.enum(['smart', 'custom', 'assistant', 'cbt']).default('smart'),
  subject: z.string().trim().min(1).max(80),
  topic: z.string().trim().min(1).max(160),
  count: z.number().int().min(1).max(30).default(15),
  targetTier: z.enum(['twin1', 'twin2', 'twin3']).optional(),
  excludeIds: z.array(z.string().trim().min(1).max(140)).max(160).optional(),
  excludeQuestions: z.array(z.string().trim().min(4).max(500)).max(60).optional(),
  language: z.enum(['english', 'pidgin', 'mixed']).default('english'),
  aiTune: aiTuneSchema,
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

router.post(
  '/hint',
  aiLimiter,
  requireAuthOrOpenAiGuest,
  validateBody(socraticHintSchema),
  async (req, res) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const input = req.body as z.infer<typeof socraticHintSchema>;
    if (input.mode === 'cbt') {
      return res.status(403).json({
        error: 'AI hints are locked during an active timed CBT exam.',
        code: 'CBT_AI_LOCKED',
      });
    }

    const hintInput = {
      subject: input.subject,
      topic: input.topic,
      section: input.section,
      question: input.question,
      options: input.options,
      language: input.language,
      aiTune: input.aiTune,
    };

    if (!isGeminiStudioConfigured()) {
      if (shouldUseSyllabusFallback(req)) {
        return res.json(buildSyllabusFallbackHint(hintInput));
      }
      return res.status(503).json({
        error: 'SABI AI Tutor is not active yet because GEMINI_API_KEY is not set on the server.',
        code: 'AI_UNAVAILABLE',
      });
    }

    try {
      const result = await generateSocraticHint(hintInput);
      return res.json(result);
    } catch (err) {
      if (shouldUseSyllabusFallback(req)) {
        return res.json(buildSyllabusFallbackHint(hintInput));
      }
      return handleTutorUpstreamError(res, err, 'hint');
    }
  }
);

router.post(
  '/diagnose',
  aiLimiter,
  requireAuthOrOpenAiGuest,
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

    const diagInput = {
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
      aiTune: input.aiTune,
    };

    if (!isGeminiStudioConfigured()) {
      if (shouldUseSyllabusFallback(req)) {
        return res.json(buildSyllabusFallbackDiagnosis(diagInput));
      }
      return res.status(503).json({
        error: 'SABI AI Tutor is not active yet because GEMINI_API_KEY is not set on the server.',
        code: 'AI_UNAVAILABLE',
      });
    }

    try {
      const result = await diagnoseStudentAnswer(diagInput);
      return res.json(result);
    } catch (err) {
      if (shouldUseSyllabusFallback(req)) {
        return res.json(buildSyllabusFallbackDiagnosis(diagInput));
      }
      return handleTutorUpstreamError(res, err, 'diagnose');
    }
  }
);

router.post(
  '/study-plan',
  aiLimiter,
  requireAuthOrOpenAiGuest,
  validateBody(studyPlanCoachSchema),
  async (req, res) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const input = req.body as z.infer<typeof studyPlanCoachSchema>;
    const planInput = {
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
    };

    if (!isGeminiStudioConfigured()) {
      if (shouldUseSyllabusFallback(req)) {
        return res.json(buildSyllabusFallbackStudyPlan(planInput));
      }
      return res.status(503).json({
        error: 'SABI Exam Coach is not active yet because GEMINI_API_KEY is not set on the server.',
        code: 'AI_UNAVAILABLE',
      });
    }

    try {
      const result = await generateMasteryStudyPlan(planInput);
      return res.json(result);
    } catch (err) {
      if (shouldUseSyllabusFallback(req)) {
        return res.json(buildSyllabusFallbackStudyPlan(planInput));
      }
      return handleTutorUpstreamError(res, err, 'study-plan');
    }
  }
);

router.post(
  '/generate-drill',
  aiLimiter,
  requireAuthOrOpenAiGuest,
  validateBody(liveDrillRequestSchema),
  async (req, res) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const input = req.body as z.infer<typeof liveDrillRequestSchema>;
    if (input.mode === 'cbt') {
      return res.status(403).json({
        error: 'Live AI drill generation is locked during an active timed CBT exam.',
        code: 'CBT_AI_LOCKED',
      });
    }

    const result = await generateLivePracticeDrill({
      subject: input.subject,
      topic: input.topic,
      topicLock: input.topicLock,
      targetTier: input.targetTier,
      parentQuestion: input.parentQuestion,
      excludeIds: input.excludeIds,
      language: input.language,
      aiTune: input.aiTune,
    });
    return res.json(result);
  }
);

router.post(
  '/topic-drill-questions',
  aiLimiter,
  requireAuthOrOpenAiGuest,
  validateBody(topicDrillBatchSchema),
  async (req, res) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const input = req.body as z.infer<typeof topicDrillBatchSchema>;
    if (input.mode === 'cbt') {
      return res.status(403).json({
        error: 'Topic drill generation is locked during an active timed CBT exam.',
        code: 'CBT_AI_LOCKED',
      });
    }

    const result = await generateBatchTopicDrillQuestions({
      subject: input.subject,
      topic: input.topic,
      count: input.count,
      targetTier: input.targetTier,
      excludeIds: input.excludeIds,
      excludeQuestions: input.excludeQuestions,
      language: input.language,
      aiTune: input.aiTune,
    });
    return res.json(result);
  }
);

export default router;

