import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { requireAuth } from '../middleware/requireAuth';
import { requireRole } from '../middleware/requireRole';
import { validateBody } from '../middleware/validate';
import { aiLimiter } from '../middleware/rateLimit';
import {
  auditQuestionForMathOrMediaRepair,
  generateThreeTierTwinsForQuestion,
  repairQuestionMathAndMedia,
  verifiedTwinToSupabaseRow,
  verifyQuestionWithBlindSolver,
  type StudioQuestionInput,
  type TwinTier,
} from './contentStudio';
import { getStudioGeminiModel, isGeminiStudioConfigured } from './geminiClient';

const studioQuestionPayloadSchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
  subject: z.string().trim().min(2).max(80),
  topic: z.string().trim().max(120).optional(),
  subtopic: z.string().trim().max(120).optional(),
  year: z.number().int().min(1978).max(2100).optional(),
  section: z.string().max(8000).nullable().optional(),
  question: z.string().trim().min(5).max(4000),
  options: z.strictObject({
    A: z.string().trim().min(1).max(1000),
    B: z.string().trim().min(1).max(1000),
    C: z.string().trim().min(1).max(1000),
    D: z.string().trim().min(1).max(1000),
  }),
  answer: z.enum(['A', 'B', 'C', 'D']),
  explanation: z.string().max(4000).optional(),
  explanation_short: z.string().max(1000).optional(),
  explanation_pidgin: z.string().max(4000).optional(),
});

const generateTwinsRequestSchema = z.strictObject({
  questionId: z.string().trim().min(1).max(120).optional(),
  question: studioQuestionPayloadSchema.optional(),
  tiers: z.array(z.enum(['twin1', 'twin2', 'twin3'])).min(1).max(3).optional(),
  saveToSupabase: z.boolean().optional(),
});

const repairQuestionRequestSchema = z.strictObject({
  questionId: z.string().trim().min(1).max(120).optional(),
  question: studioQuestionPayloadSchema.optional(),
  saveToSupabase: z.boolean().optional(),
});

const verifyQuestionRequestSchema = z.strictObject({
  questionId: z.string().trim().min(1).max(120).optional(),
  question: studioQuestionPayloadSchema.optional(),
});

async function loadQuestionFromSupabase(questionId: string): Promise<StudioQuestionInput | null> {
  const { data, error } = await supabaseAdmin
    .from('question_bank')
    .select(
      'id, subject, topic, subtopic, year, section, passage_group_id, image_url, media_type, media_payload, question, option_a, option_b, option_c, option_d, answer, explanation, explanation_short, explanation_pidgin, difficulty'
    )
    .eq('id', questionId)
    .maybeSingle();

  if (error || !data) return null;
  const answer = String(data.answer || '').trim().toUpperCase();
  if (answer !== 'A' && answer !== 'B' && answer !== 'C' && answer !== 'D') return null;

  return {
    id: String(data.id),
    subject: String(data.subject),
    topic: data.topic ? String(data.topic) : undefined,
    subtopic: data.subtopic ? String(data.subtopic) : undefined,
    year: typeof data.year === 'number' ? data.year : undefined,
    section: data.section ? String(data.section) : null,
    passage_group_id: data.passage_group_id ? String(data.passage_group_id) : null,
    image_url: data.image_url ? String(data.image_url) : null,
    media_type: data.media_type || 'none',
    media_payload: data.media_payload || null,
    question: String(data.question),
    options: {
      A: String(data.option_a),
      B: String(data.option_b),
      C: String(data.option_c),
      D: String(data.option_d),
    },
    answer,
    explanation: data.explanation ? String(data.explanation) : undefined,
    explanation_short: data.explanation_short ? String(data.explanation_short) : undefined,
    explanation_pidgin: data.explanation_pidgin ? String(data.explanation_pidgin) : undefined,
    difficulty:
      data.difficulty === 'easy' || data.difficulty === 'medium' || data.difficulty === 'hard'
        ? data.difficulty
        : 'medium',
  };
}

export function createContentStudioRouter() {
  const router = Router();
  const requireStudioAccess = requireRole('CONTENT_MANAGER', 'ADMIN', 'MASTER_ADMIN');

  /**
   * GET /api/ai/studio/status
   * Reports server-side Gemini readiness & Supabase question bank twin/flag counts.
   * Never exposes API keys or secrets.
   */
  router.get('/status', requireAuth, requireStudioAccess, async (_req, res) => {
    let bankSummary: {
      totalPublished: number;
      originals: number;
      twins: number;
      flaggedCount: number;
    } | null = null;

    try {
      const [origRes, twinRes, flaggedRes] = await Promise.all([
        supabaseAdmin
          .from('question_bank')
          .select('id', { count: 'exact', head: true })
          .eq('variant_type', 'original'),
        supabaseAdmin
          .from('question_bank')
          .select('id', { count: 'exact', head: true })
          .in('variant_type', ['twin1', 'twin2', 'twin3']),
        supabaseAdmin
          .from('question_bank')
          .select('id', { count: 'exact', head: true })
          .gt('flag_count', 0),
      ]);

      if (!origRes.error && !twinRes.error) {
        const originals = origRes.count || 0;
        const twins = twinRes.count || 0;
        bankSummary = {
          totalPublished: originals + twins,
          originals,
          twins,
          flaggedCount: flaggedRes.count || 0,
        };
      }
    } catch {
      // Optional telemetry when v2 migration isn't applied yet
    }

    res.set('Cache-Control', 'no-store');
    return res.json({
      geminiConfigured: isGeminiStudioConfigured(),
      model: getStudioGeminiModel(),
      bankSummary,
    });
  });

  /**
   * POST /api/ai/studio/generate-twins
   * Generates twin1 (Easy), twin2 (Medium), and twin3 (Hard) from an original question,
   * independently verifies every twin via the Blind Solver, and optionally persists
   * verified twins straight into Supabase `question_bank`.
   */
  router.post(
    '/generate-twins',
    requireAuth,
    requireStudioAccess,
    aiLimiter,
    validateBody(generateTwinsRequestSchema),
    async (req, res) => {
      if (!isGeminiStudioConfigured()) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
          code: 'GEMINI_NOT_CONFIGURED',
        });
      }

      const body = req.body as z.infer<typeof generateTwinsRequestSchema>;
      let sourceQuestion: StudioQuestionInput | null = body.question || null;
      if (!sourceQuestion && body.questionId) {
        sourceQuestion = await loadQuestionFromSupabase(body.questionId);
      }
      if (!sourceQuestion) {
        return res.status(404).json({
          error: 'Provide a valid question payload or an existing questionId in question_bank.',
        });
      }

      try {
        const result = await generateThreeTierTwinsForQuestion(sourceQuestion, {
          tiers: body.tiers as TwinTier[] | undefined,
        });

        let savedToSupabase = 0;
        if (body.saveToSupabase && result.verifiedTwins.length > 0) {
          const rows = result.verifiedTwins.map(verifiedTwinToSupabaseRow);
          const { error: upsertErr } = await supabaseAdmin
            .from('question_bank')
            .upsert(rows, { onConflict: 'id' });
          if (upsertErr) {
            return res.status(502).json({
              error: 'Twins were generated and verified, but saving to Supabase failed.',
              verifiedTwins: result.verifiedTwins,
              rejectedTwins: result.rejectedTwins,
            });
          }
          savedToSupabase = rows.length;
        }

        return res.json({
          model: result.model,
          parentQuestionId: sourceQuestion.id,
          verifiedCount: result.verifiedTwins.length,
          rejectedCount: result.rejectedTwins.length,
          savedToSupabase,
          verifiedTwins: result.verifiedTwins,
          rejectedTwins: result.rejectedTwins,
        });
      } catch (err: any) {
        console.error('[SABI Studio] Twin generation error:', err?.message || err);
        return res.status(502).json({
          error: 'AI twin generation failed. Check server GEMINI_API_KEY and quota.',
        });
      }
    }
  );

  /**
   * POST /api/ai/studio/repair-question
   * Audits & repairs KaTeX math, HTML entities, Pidgin explanations, and structured
   * tables/SVG diagrams for a broken or flagged question, blind-verifies answer consistency,
   * and optionally saves the repaired record to Supabase `question_bank`.
   */
  router.post(
    '/repair-question',
    requireAuth,
    requireStudioAccess,
    aiLimiter,
    validateBody(repairQuestionRequestSchema),
    async (req, res) => {
      if (!isGeminiStudioConfigured()) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
          code: 'GEMINI_NOT_CONFIGURED',
        });
      }

      const body = req.body as z.infer<typeof repairQuestionRequestSchema>;
      let sourceQuestion: StudioQuestionInput | null = body.question || null;
      if (!sourceQuestion && body.questionId) {
        sourceQuestion = await loadQuestionFromSupabase(body.questionId);
      }
      if (!sourceQuestion) {
        return res.status(404).json({
          error: 'Provide a valid question payload or an existing questionId in question_bank.',
        });
      }

      try {
        const auditBefore = auditQuestionForMathOrMediaRepair(sourceQuestion);
        const result = await repairQuestionMathAndMedia(sourceQuestion);

        let savedToSupabase = false;
        if (body.saveToSupabase && result.solverVerified) {
          const { error: updateErr } = await supabaseAdmin
            .from('question_bank')
            .update({
              question: result.repaired.question,
              option_a: result.repaired.options.A,
              option_b: result.repaired.options.B,
              option_c: result.repaired.options.C,
              option_d: result.repaired.options.D,
              explanation: result.repaired.explanation,
              explanation_short: result.repaired.explanation_short,
              explanation_pidgin: result.repaired.explanation_pidgin,
              media_type: result.repaired.media_type || 'none',
              media_payload: result.repaired.media_payload || null,
              status: 'published',
              flag_count: 0,
              verified_by: 'ai_solver_verified',
              confidence_score: result.solverConfidence,
            })
            .eq('id', sourceQuestion.id);

          if (!updateErr) savedToSupabase = true;
        }

        return res.json({
          auditBefore,
          savedToSupabase,
          ...result,
        });
      } catch (err: any) {
        console.error('[SABI Studio] Question repair error:', err?.message || err);
        return res.status(502).json({
          error: 'AI question repair failed. Check server GEMINI_API_KEY and quota.',
        });
      }
    }
  );

  /**
   * POST /api/ai/studio/verify-question
   * Runs the Independent Blind Solver on a question to verify whether its stored
   * answer key is unambiguous and mathematically/factually sound.
   */
  router.post(
    '/verify-question',
    requireAuth,
    requireStudioAccess,
    aiLimiter,
    validateBody(verifyQuestionRequestSchema),
    async (req, res) => {
      if (!isGeminiStudioConfigured()) {
        return res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
          code: 'GEMINI_NOT_CONFIGURED',
        });
      }

      const body = req.body as z.infer<typeof verifyQuestionRequestSchema>;
      let sourceQuestion: StudioQuestionInput | null = body.question || null;
      if (!sourceQuestion && body.questionId) {
        sourceQuestion = await loadQuestionFromSupabase(body.questionId);
      }
      if (!sourceQuestion) {
        return res.status(404).json({
          error: 'Provide a valid question payload or an existing questionId in question_bank.',
        });
      }

      try {
        const solver = await verifyQuestionWithBlindSolver({
          subject: sourceQuestion.subject,
          section: sourceQuestion.section,
          question: sourceQuestion.question,
          options: sourceQuestion.options,
        });

        return res.json({
          questionId: sourceQuestion.id,
          storedAnswer: sourceQuestion.answer,
          matchesStoredAnswer: !solver.isAmbiguous && solver.solvedAnswer === sourceQuestion.answer,
          ...solver,
        });
      } catch (err: any) {
        console.error('[SABI Studio] Blind solver error:', err?.message || err);
        return res.status(502).json({
          error: 'AI blind solver verification failed.',
        });
      }
    }
  );

  return router;
}

const contentStudioRoutes = createContentStudioRouter();
export default contentStudioRoutes;
