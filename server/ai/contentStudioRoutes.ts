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
import {
  getConfiguredStudioProviders,
  getStudioGeminiModel,
  isGeminiStudioConfigured,
} from './geminiClient';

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
   * Reports server-side AI provider readiness & Supabase question bank twin/flag counts.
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
      configuredProviders: getConfiguredStudioProviders().map((p) => p.provider),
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
          error: 'No AI provider API key (GEMINI_API_KEY / DEEPSEEK_API_KEY) is configured on the server.',
          code: 'GEMINI_NOT_CONFIGURED',
        });
      }

      const body = req.body as z.infer<typeof generateTwinsRequestSchema>;
      const targetId = body.questionId || body.question?.id;
      let sourceQuestion: StudioQuestionInput | null = targetId
        ? await loadQuestionFromSupabase(targetId)
        : null;
      if (!sourceQuestion && body.question) {
        sourceQuestion = body.question;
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
          error: 'AI twin generation failed. Check server AI provider API key and quota.',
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
          error: 'No AI provider API key (GEMINI_API_KEY / DEEPSEEK_API_KEY) is configured on the server.',
          code: 'GEMINI_NOT_CONFIGURED',
        });
      }

      const body = req.body as z.infer<typeof repairQuestionRequestSchema>;
      const targetId = body.questionId || body.question?.id;
      const storedQuestion = targetId ? await loadQuestionFromSupabase(targetId) : null;
      const sourceQuestion: StudioQuestionInput | null = storedQuestion || body.question || null;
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
              solver_notes: JSON.stringify({
                changedFields: result.changedFields,
                previousQuestionHash: sourceQuestion.question.slice(0, 120),
                repairedAt: new Date().toISOString(),
              }),
            })
            .eq('id', sourceQuestion.id);

            if (!updateErr) {
              savedToSupabase = true;
              await supabaseAdmin
                .from('question_reports')
                .update({
                  status: 'resolved',
                  updated_at: new Date().toISOString(),
                })
                .eq('question_id', sourceQuestion.id)
                .in('status', ['open', 'reviewed']);
            }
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

  /**
   * GET /api/ai/studio/flagged
   * Lists student-reported or quarantined questions from `question_bank` junto with
   * their open `question_reports` and deterministic KaTeX/media audit findings so
   * Content Studio managers can triage and auto-repair them.
   */
  router.get('/flagged', requireAuth, requireStudioAccess, async (req, res) => {
    const rawLimit = Number(req.query.limit || 25);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.trunc(rawLimit))) : 25;
    const subjectFilter =
      typeof req.query.subject === 'string' && req.query.subject.trim()
        ? req.query.subject.trim()
        : null;

    try {
      let query = supabaseAdmin
        .from('question_bank')
        .select(
          'id, subject, topic, subtopic, year, variant_type, section, image_url, media_type, media_payload, question, option_a, option_b, option_c, option_d, answer, explanation, explanation_short, explanation_pidgin, status, flag_count, quarantined_at'
        )
        .gt('flag_count', 0)
        .order('flag_count', { ascending: false })
        .limit(limit);

      if (subjectFilter) {
        query = query.eq('subject', subjectFilter);
      }

      const { data: questions, error: qError } = await query;
      if (qError) {
        return res.status(503).json({
          error: 'Flagged question queue is temporarily unavailable.',
        });
      }

      const flaggedRows = Array.isArray(questions) ? questions : [];
      const questionIds = flaggedRows.map((q: any) => String(q.id));

      let reportsByQuestion = new Map<string, any[]>();
      if (questionIds.length > 0) {
        const { data: reports } = await supabaseAdmin
          .from('question_reports')
          .select('id, question_id, reason, details, status, created_at')
          .in('question_id', questionIds)
          .in('status', ['open', 'reviewed'])
          .order('created_at', { ascending: false });

        if (Array.isArray(reports)) {
          for (const rep of reports) {
            const qid = String(rep.question_id);
            const list = reportsByQuestion.get(qid) || [];
            list.push(rep);
            reportsByQuestion.set(qid, list);
          }
        }
      }

      const items = flaggedRows.map((row: any) => {
        const qid = String(row.id);
        const studioInput: StudioQuestionInput = {
          id: qid,
          subject: String(row.subject || 'English Language'),
          topic: row.topic ? String(row.topic) : undefined,
          subtopic: row.subtopic ? String(row.subtopic) : undefined,
          year: typeof row.year === 'number' ? row.year : undefined,
          section: row.section ? String(row.section) : null,
          image_url: row.image_url ? String(row.image_url) : null,
          media_type: row.media_type || 'none',
          media_payload: row.media_payload || null,
          question: String(row.question || ''),
          options: {
            A: String(row.option_a || ''),
            B: String(row.option_b || ''),
            C: String(row.option_c || ''),
            D: String(row.option_d || ''),
          },
          answer: (['A', 'B', 'C', 'D'].includes(String(row.answer || '').toUpperCase())
            ? String(row.answer).toUpperCase()
            : 'A') as 'A' | 'B' | 'C' | 'D',
          explanation: row.explanation ? String(row.explanation) : undefined,
          explanation_short: row.explanation_short ? String(row.explanation_short) : undefined,
          explanation_pidgin: row.explanation_pidgin ? String(row.explanation_pidgin) : undefined,
        };

        const audit = auditQuestionForMathOrMediaRepair(studioInput);
        return {
          ...studioInput,
          variant_type: row.variant_type || 'original',
          status: row.status || 'published',
          flag_count: Number(row.flag_count || 0),
          quarantined_at: row.quarantined_at || null,
          reports: reportsByQuestion.get(qid) || [],
          audit,
        };
      });

      res.set('Cache-Control', 'no-store');
      return res.json({
        totalFlaggedReturned: items.length,
        items,
      });
    } catch (err: any) {
      console.error('[SABI Studio] Flagged queue lookup error:', err?.message || err);
      return res.status(503).json({
        error: 'Could not load flagged questions queue.',
      });
    }
  });

  /**
   * POST /api/ai/studio/resolve-flag
   * Allows a Content Studio manager to either:
   * - `ai_repair`: Run AI math/media repair + blind solver verification, save to `question_bank`, and resolve all open reports.
   * - `dismiss`: Clear false-positive flags, restore status='published', and mark reports 'dismissed'.
   * - `quarantine`: Keep the question quarantined out of student feeds and mark reports 'reviewed'.
   */
  router.post(
    '/resolve-flag',
    requireAuth,
    requireStudioAccess,
    aiLimiter,
    validateBody(
      z.strictObject({
        questionId: z.string().trim().min(1).max(120),
        action: z.enum(['ai_repair', 'dismiss', 'quarantine']),
      })
    ),
    async (req, res) => {
      const { questionId, action } = req.body as {
        questionId: string;
        action: 'ai_repair' | 'dismiss' | 'quarantine';
      };

      const sourceQuestion = await loadQuestionFromSupabase(questionId);
      if (!sourceQuestion) {
        return res.status(404).json({
          error: 'Flagged question not found in question_bank.',
        });
      }

      if (action === 'ai_repair') {
        if (!isGeminiStudioConfigured()) {
          return res.status(503).json({
            error: 'GEMINI_API_KEY is not configured on the server.',
            code: 'GEMINI_NOT_CONFIGURED',
          });
        }

        try {
          const repairRes = await repairQuestionMathAndMedia(sourceQuestion);
          if (!repairRes.solverVerified) {
            return res.status(422).json({
              error: 'AI repair did not pass independent blind-solver verification; question left quarantined for manual review.',
              code: 'SOLVER_VERIFICATION_FAILED',
              ...repairRes,
            });
          }

          const { error: updateErr } = await supabaseAdmin
            .from('question_bank')
            .update({
              question: repairRes.repaired.question,
              option_a: repairRes.repaired.options.A,
              option_b: repairRes.repaired.options.B,
              option_c: repairRes.repaired.options.C,
              option_d: repairRes.repaired.options.D,
              explanation: repairRes.repaired.explanation,
              explanation_short: repairRes.repaired.explanation_short,
              explanation_pidgin: repairRes.repaired.explanation_pidgin,
              media_type: repairRes.repaired.media_type || 'none',
              media_payload: repairRes.repaired.media_payload || null,
              status: 'published',
              flag_count: 0,
              quarantined_at: null,
              verified_by: 'ai_solver_verified',
              confidence_score: repairRes.solverConfidence,
              updated_at: new Date().toISOString(),
            })
            .eq('id', questionId);

          if (updateErr) {
            return res.status(502).json({
              error: 'AI repair verified, but updating question_bank failed.',
            });
          }

          await supabaseAdmin
            .from('question_reports')
            .update({ status: 'resolved', updated_at: new Date().toISOString() })
            .eq('question_id', questionId)
            .in('status', ['open', 'reviewed']);

          return res.json({
            questionId,
            action: 'ai_repair',
            resolved: true,
            status: 'published',
            flag_count: 0,
            ...repairRes,
          });
        } catch (err: any) {
          console.error('[SABI Studio] Flagged AI repair failed:', err?.message || err);
          return res.status(502).json({
            error: 'AI repair failed on flagged question.',
          });
        }
      }

      const nextQuestionStatus = action === 'dismiss' ? 'published' : 'flagged';
      const nextReportStatus = action === 'dismiss' ? 'dismissed' : 'reviewed';

      const { error: bankErr } = await supabaseAdmin
        .from('question_bank')
        .update({
          status: nextQuestionStatus,
          ...(action === 'dismiss' ? { flag_count: 0, quarantined_at: null } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', questionId);

      if (bankErr) {
        return res.status(502).json({
          error: 'Could not update flagged question status.',
        });
      }

      await supabaseAdmin
        .from('question_reports')
        .update({
          status: nextReportStatus,
          updated_at: new Date().toISOString(),
        })
        .eq('question_id', questionId)
        .in('status', ['open', 'reviewed']);

      return res.json({
        questionId,
        action,
        resolved: true,
        status: nextQuestionStatus,
        reportStatus: nextReportStatus,
        flag_count: action === 'dismiss' ? 0 : undefined,
      });
    }
  );

  return router;
}

const contentStudioRoutes = createContentStudioRouter();
export default contentStudioRoutes;
