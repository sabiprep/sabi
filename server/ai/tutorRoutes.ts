import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { aiLimiter } from '../middleware/rateLimit';
import { validateBody } from '../middleware/validate';
import { validateAIOutput } from './controlPlane';
import { getConfiguredStudioProviders, isGeminiStudioConfigured } from './geminiClient';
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
 * SABI Stage 1, Stage 5 & Phase B: Live In-App AI Tutor, Exam Coach & Live Drill API (`/api/ai/tutor/*`)
 *
 * - Supports authenticated users AND Open AI Mode guest/local learners (`X-Sabi-Open-Ai: 1` when allowed).
 * - Strictly blocks AI assistance during active timed CBT exams (`mode === 'cbt'` OR an active unsubmitted
 *   `learning_sessions` row in Supabase owned by the user).
 * - Simultaneously supports `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `OPENAI_API_KEY`, and `ANTHROPIC_API_KEY`
 *   with automatic provider failover and `validateAIOutput()` quality checking.
 * - Uses server-authoritative question text/options/answer key when `questionId` exists in `question_bank`,
 *   while preserving offline/bundled-bank practice and AI topic-drill fallbacks.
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

/**
 * Checks whether an authenticated student currently has an active, unsubmitted CBT session
 * in `learning_sessions` (either by explicit `sessionId` or any active CBT session on their account).
 * Fail-open if Supabase is unconfigured in unit tests so local/offline tests never break.
 */
export async function hasActiveServerCbtSession(userId: string, sessionId?: string): Promise<boolean> {
  if (!userId || userId === 'sabi-open-guest') return false;
  try {
    if (sessionId) {
      const { data: session } = await supabaseAdmin
        .from('learning_sessions')
        .select('id, mode, status')
        .eq('id', sessionId)
        .eq('user_id', userId)
        .maybeSingle();
      if (session && session.mode === 'cbt' && session.status !== 'completed') {
        return true;
      }
    }
    const { data: activeCbt } = await supabaseAdmin
      .from('learning_sessions')
      .select('id, mode, status')
      .eq('user_id', userId)
      .eq('mode', 'cbt')
      .eq('status', 'active')
      .limit(1)
      .maybeSingle();
    return Boolean(activeCbt?.id);
  } catch {
    return false;
  }
}

/**
 * When `questionId` is provided and exists in `question_bank`, overrides client-supplied
 * question text, options, and answer key with the authoritative server record.
 * If `questionId` is an offline bundled item or ephemeral AI drill (`SABI-AI-*`),
 * safely retains the schema-validated payload.
 */
async function resolveAuthoritativeQuestionFields<
  T extends {
    questionId?: string;
    subject: string;
    topic?: string;
    section?: string | null;
    question: string;
    options: { A: string; B: string; C: string; D: string };
    correctOption?: 'A' | 'B' | 'C' | 'D';
    storedExplanation?: string | null;
  }
>(input: T): Promise<T> {
  if (!input.questionId || /^SABI-AI-/i.test(input.questionId)) {
    return input;
  }
  try {
    const { data } = await supabaseAdmin
      .from('question_bank')
      .select(
        'id, subject, topic, section, question, option_a, option_b, option_c, option_d, answer, explanation, explanation_short'
      )
      .eq('id', input.questionId)
      .maybeSingle();
    if (!data || !data.question) return input;
    const ans = String(data.answer || '').trim().toUpperCase();
    const validAns = ans === 'A' || ans === 'B' || ans === 'C' || ans === 'D' ? ans : input.correctOption;
    return {
      ...input,
      subject: data.subject ? String(data.subject) : input.subject,
      topic: data.topic ? String(data.topic) : input.topic,
      section: data.section !== undefined ? (data.section ? String(data.section) : null) : input.section,
      question: String(data.question),
      options: {
        A: data.option_a ? String(data.option_a) : input.options.A,
        B: data.option_b ? String(data.option_b) : input.options.B,
        C: data.option_c ? String(data.option_c) : input.options.C,
        D: data.option_d ? String(data.option_d) : input.options.D,
      },
      ...(validAns ? { correctOption: validAns } : {}),
      ...(data.explanation || data.explanation_short
        ? { storedExplanation: String(data.explanation || data.explanation_short) }
        : {}),
    };
  } catch {
    return input;
  }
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
  sessionId: z.string().trim().max(120).optional(),
  questionId: z.string().trim().max(140).optional(),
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
  sessionId: z.string().trim().max(120).optional(),
  questionId: z.string().trim().max(140).optional(),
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
  sessionId: z.string().trim().max(120).optional(),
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
  sessionId: z.string().trim().max(120).optional(),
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
      error: 'SABI AI Tutor is temporarily unavailable. Check your server AI API key configuration.',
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
  const activeProviders = getConfiguredStudioProviders().map((p) => p.provider);
  return res.json({
    ...getTutorReadiness(),
    configuredProviders: activeProviders,
  });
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
    if (input.mode === 'cbt' || (await hasActiveServerCbtSession(userId, input.sessionId))) {
      return res.status(403).json({
        error: 'AI hints are locked during an active timed CBT exam.',
        code: 'CBT_AI_LOCKED',
      });
    }

    const authoritative = await resolveAuthoritativeQuestionFields(input);
    const hintInput = {
      subject: authoritative.subject,
      topic: authoritative.topic,
      section: authoritative.section,
      question: authoritative.question,
      options: authoritative.options,
      language: authoritative.language,
      aiTune: authoritative.aiTune,
    };

    if (!isGeminiStudioConfigured()) {
      if (shouldUseSyllabusFallback(req)) {
        return res.json(buildSyllabusFallbackHint(hintInput));
      }
      return res.status(503).json({
        error: 'SABI AI Tutor is not active yet because no AI API key is set on the server.',
        code: 'AI_UNAVAILABLE',
      });
    }

    try {
      const result = await generateSocraticHint(hintInput);
      const quality = validateAIOutput('tutor_chat', `${result.hint} ${result.keyConcept}`);
      if (!quality.valid && shouldUseSyllabusFallback(req)) {
        return res.json(buildSyllabusFallbackHint(hintInput));
      }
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
    if (input.mode === 'cbt' || (await hasActiveServerCbtSession(userId, input.sessionId))) {
      return res.status(403).json({
        error: 'AI diagnosis is available only after submitting your CBT exam.',
        code: 'CBT_AI_LOCKED',
      });
    }

    const authoritative = await resolveAuthoritativeQuestionFields(input);
    const diagInput = {
      subject: authoritative.subject,
      topic: authoritative.topic,
      section: authoritative.section,
      question: authoritative.question,
      options: authoritative.options,
      correctOption: authoritative.correctOption,
      selectedOption: authoritative.selectedOption,
      storedExplanation: authoritative.storedExplanation,
      language: authoritative.language,
      depth: authoritative.depth,
      aiTune: authoritative.aiTune,
    };

    if (!isGeminiStudioConfigured()) {
      if (shouldUseSyllabusFallback(req)) {
        return res.json(buildSyllabusFallbackDiagnosis(diagInput));
      }
      return res.status(503).json({
        error: 'SABI AI Tutor is not active yet because no AI API key is set on the server.',
        code: 'AI_UNAVAILABLE',
      });
    }

    try {
      const result = await diagnoseStudentAnswer(diagInput);
      const quality = validateAIOutput(
        'explanation',
        `${result.diagnosis} ${result.stepByStep} because the verified correct answer is option ${diagInput.correctOption}.`
      );
      if (!quality.valid && shouldUseSyllabusFallback(req)) {
        return res.json(buildSyllabusFallbackDiagnosis(diagInput));
      }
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

    if (await hasActiveServerCbtSession(userId)) {
      return res.status(403).json({
        error: 'Study plan coaching is locked during an active timed CBT exam.',
        code: 'CBT_AI_LOCKED',
      });
    }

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
        error: 'SABI Exam Coach is not active yet because no AI API key is set on the server.',
        code: 'AI_UNAVAILABLE',
      });
    }

    try {
      const result = await generateMasteryStudyPlan(planInput);
      const quality = validateAIOutput(
        'study_plan',
        `${result.headline}\n${result.coachSummary}\nTopic: ${result.priorityTopic}\n${result.actionSteps.join('\n')}`
      );
      if (!quality.valid && shouldUseSyllabusFallback(req)) {
        return res.json(buildSyllabusFallbackStudyPlan(planInput));
      }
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
    if (input.mode === 'cbt' || (await hasActiveServerCbtSession(userId, input.sessionId))) {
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
    if (input.mode === 'cbt' || (await hasActiveServerCbtSession(userId, input.sessionId))) {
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

