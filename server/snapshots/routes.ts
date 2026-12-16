import { Router } from 'express';
import { z } from 'zod';
import { SEED_QUESTIONS } from '../../src/data/questions';
import {
  getCuratedStarterQuestions,
  getShortSubjectLabel,
} from '../../src/data/curatedStarterQuestions';
import { hasServiceRoleKey, supabaseAdmin } from '../lib/supabaseAdmin';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { validateBody } from '../middleware/validate';
import { renderQuestionOgCardPng } from './ogCardPng';

type OptionKey = 'A' | 'B' | 'C' | 'D';
type QuestionMediaTypeValue = 'none' | 'table' | 'chart' | 'svg' | 'image';
type QuestionVariantValue = 'original' | 'twin1' | 'twin2' | 'twin3' | 'ai_live';

export interface ResolvedServerQuestion {
  id: string;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  year?: number;
  section?: string | null;
  imageUrl?: string | null;
  mediaType?: QuestionMediaTypeValue;
  mediaPayload?: Record<string, unknown> | null;
  variant?: QuestionVariantValue;
  question: string;
  options: Record<OptionKey, string>;
  answer: OptionKey;
  explanationShort: string;
  explanationFull: string;
  explanationPidgin: string;
  source: 'supabase' | 'shared_link' | 'curated' | 'seed';
}

const OPTION_KEY_SCHEMA = z.enum(['A', 'B', 'C', 'D']);

const checkPublicAnswerSchema = z.strictObject({
  selectedOption: OPTION_KEY_SCHEMA,
});

const shareLinkPublishSchema = z.strictObject({
  questionId: z.string().trim().min(1).max(120),
  canonicalQuestionId: z.string().trim().min(1).max(100).optional(),
  mode: z.enum(['blitz', 'smart', 'custom', 'cbt']).default('blitz'),
  subjectCanonical: z.string().trim().min(1).max(100),
  subjectLabel: z.string().trim().min(1).max(80),
  topicLabel: z.string().trim().min(1).max(180),
  year: z.number().int().min(1978).max(2100).optional(),
  section: z.string().trim().max(4000).nullable().optional(),
  imageUrl: z.string().trim().max(2000).nullable().optional(),
  mediaType: z.enum(['none', 'table', 'chart', 'svg', 'image']).optional(),
  mediaPayload: z.record(z.string(), z.unknown()).nullable().optional(),
  variant: z.enum(['original', 'twin1', 'twin2', 'twin3', 'ai_live']).optional(),
  question: z.string().trim().min(1).max(4000),
  options: z.strictObject({
    A: z.string().trim().min(1).max(1000),
    B: z.string().trim().min(1).max(1000),
    C: z.string().trim().min(1).max(1000),
    D: z.string().trim().min(1).max(1000),
  }),
  answer: OPTION_KEY_SCHEMA,
  explanationShort: z.string().max(2500).default(''),
  explanationFull: z.string().max(6000).default(''),
  explanationPidgin: z.string().max(6000).default(''),
});

export const upsertSnapshotSchema = z.strictObject({
  snapshotId: z.string().trim().min(1).max(140),
  questionId: z.string().trim().min(1).max(120),
  canonicalQuestionId: z.string().trim().min(1).max(100),
  mode: z.enum(['blitz', 'smart', 'custom', 'cbt']),
  subjectCanonical: z.string().trim().min(1).max(100),
  subjectLabel: z.string().trim().min(1).max(80),
  topicLabel: z.string().trim().min(1).max(180),
  year: z.number().int().min(1978).max(2100).optional(),
  section: z.string().trim().max(4000).nullable().optional(),
  imageUrl: z.string().trim().max(2000).nullable().optional(),
  mediaType: z.enum(['none', 'table', 'chart', 'svg', 'image']).optional(),
  mediaPayload: z.record(z.string(), z.unknown()).nullable().optional(),
  variant: z.enum(['original', 'twin1', 'twin2', 'twin3', 'ai_live']).optional(),
  question: z.string().trim().min(1).max(4000),
  options: z.strictObject({
    A: z.string().trim().min(1).max(1000),
    B: z.string().trim().min(1).max(1000),
    C: z.string().trim().min(1).max(1000),
    D: z.string().trim().min(1).max(1000),
  }),
  answer: OPTION_KEY_SCHEMA,
  explanationShort: z.string().max(2500).default(''),
  explanationFull: z.string().max(6000).default(''),
  explanationPidgin: z.string().max(6000).default(''),
  wasAnswered: z.boolean(),
  selectedOption: OPTION_KEY_SCHEMA.nullable(),
  isCorrect: z.boolean().nullable(),
  explanationStyle: z.enum(['english', 'pidgin']).default('english'),
  savedAt: z.string().trim().max(64).optional(),
});

const recordAttemptSchema = z.strictObject({
  selectedOption: OPTION_KEY_SCHEMA,
});

export function normalizeCanonicalId(rawId: string): string {
  const trimmed = String(rawId || '').trim();
  if (!trimmed) return '';
  const withoutLoop = trimmed.replace(/-(?:loop|y)\d+$/i, '');
  return withoutLoop.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
}

function normalizeAnswerKey(raw: unknown): OptionKey | null {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'A' || upper === 'B' || upper === 'C' || upper === 'D') {
    return upper;
  }
  return null;
}

/**
 * Strictly escapes untrusted text for safe injection into HTML attribute/title contexts.
 */
export function escapeHtmlAttr(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Injects rich WhatsApp / X / Telegram OpenGraph & Twitter Card metadata into the SPA
 * `index.html` shell for `/q/:questionId` links so shared links display the actual JAMB
 * subject, topic, and question preview card before the visitor even taps.
 * Never includes the correct answer key.
 */
export function injectSharedQuestionOpenGraphHtml(
  htmlTemplate: string,
  question: ResolvedServerQuestion,
  canonicalUrl: string
): string {
  const shortStem =
    question.question.length > 155
      ? `${question.question.slice(0, 152).trimEnd()}…`
      : question.question;
  const ogTitle = escapeHtmlAttr(
    `SABI JAMB ${question.subjectLabel} Challenge — ${question.topicLabel}`
  );
  const ogDescription = escapeHtmlAttr(
    `${shortStem} Tap to pick A, B, C, or D and see if you sabi the answer!`
  );
  const safeUrl = escapeHtmlAttr(canonicalUrl);
  let originBase = 'https://sabi-tan.vercel.app';
  try {
    originBase = new URL(canonicalUrl).origin;
  } catch {
    // Keep fallback origin
  }
  const safeOgImageUrl = escapeHtmlAttr(
    `${originBase}/api/public/og-question/${encodeURIComponent(question.id)}.png`
  );

  const metaTags = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="SABI JAMB UTME" />`,
    `<meta property="og:title" content="${ogTitle}" />`,
    `<meta property="og:description" content="${ogDescription}" />`,
    `<meta property="og:url" content="${safeUrl}" />`,
    `<meta property="og:image" content="${safeOgImageUrl}" />`,
    `<meta property="og:image:secure_url" content="${safeOgImageUrl}" />`,
    `<meta property="og:image:type" content="image/png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${ogTitle}" />`,
    `<meta name="twitter:description" content="${ogDescription}" />`,
    `<meta name="twitter:image" content="${safeOgImageUrl}" />`,
  ].join('\n    ');

  let updated = htmlTemplate.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${ogTitle}</title>`
  );
  updated = updated.replace(/<meta\s+property=["']og:[^"']+["'][^>]*>\s*/gi, '');
  updated = updated.replace(/<meta\s+name=["']twitter:[^"']+["'][^>]*>\s*/gi, '');
  if (updated.includes('</head>')) {
    updated = updated.replace('</head>', `    ${metaTags}\n  </head>`);
  }
  return updated;
}

/**
 * Resolves a question for public share links:
 * 1. Live Supabase `question_bank` (all official past & curated DB items).
 * 2. Live Supabase `shared_question_links` (guarantees future AI-generated & custom questions work forever).
 * 3. Curated Blitz / Smart Practice starters.
 * 4. Official Seed Questions bank.
 */
function isMissingMediaColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === '42703' || /column .* does not exist/i.test(String(err.message || ''));
}

function normalizeMediaTypeValue(raw: unknown, imageUrl?: string | null): QuestionMediaTypeValue {
  if (raw === 'table' || raw === 'chart' || raw === 'svg' || raw === 'image' || raw === 'none') {
    return raw;
  }
  return imageUrl ? 'image' : 'none';
}

function normalizeVariantValue(raw: unknown): QuestionVariantValue | undefined {
  if (raw === 'original' || raw === 'twin1' || raw === 'twin2' || raw === 'twin3' || raw === 'ai_live') {
    return raw;
  }
  return undefined;
}

export async function resolveQuestionForPublicShare(
  rawId: string
): Promise<ResolvedServerQuestion | null> {
  const cleanedRaw = String(rawId || '').trim().slice(0, 100);
  const canonical = normalizeCanonicalId(cleanedRaw);
  if (!canonical) return null;

  // 1. Live Supabase `question_bank` lookup
  if (hasServiceRoleKey) {
    try {
      const candidateIds = Array.from(new Set([cleanedRaw, canonical].filter(Boolean)));
      const fullBankCols =
        'id, subject, topic, subtopic, year, section, image_url, media_type, media_payload, variant, question, option_a, option_b, option_c, option_d, answer, explanation, explanation_short';
      const baseBankCols =
        'id, subject, topic, subtopic, year, question, option_a, option_b, option_c, option_d, answer, explanation, explanation_short';

      let { data: row, error } = await supabaseAdmin
        .from('question_bank')
        .select(fullBankCols)
        .in('id', candidateIds)
        .limit(1)
        .maybeSingle();

      if (error && isMissingMediaColumnError(error)) {
        const retry = await supabaseAdmin
          .from('question_bank')
          .select(baseBankCols)
          .in('id', candidateIds)
          .limit(1)
          .maybeSingle();
        row = retry.data as typeof row;
        error = retry.error;
      }

      if (!error && row) {
        const answerKey = normalizeAnswerKey(row.answer);
        if (
          answerKey &&
          row.question &&
          row.option_a &&
          row.option_b &&
          row.option_c &&
          row.option_d
        ) {
          const subjectCanonical = String(row.subject || 'JAMB UTME');
          const topicLabel = String(row.topic || row.subtopic || 'Core Syllabus');
          const explanationShort =
            String(row.explanation_short || '').trim() ||
            `Option ${answerKey} is correct based on the official JAMB ${subjectCanonical} syllabus.`;
          const explanationFull =
            String(row.explanation || '').trim() || explanationShort;
          const explanationPidgin = `Na Option ${answerKey} be the correct answer for dis ${subjectCanonical} (${topicLabel}) question. ${explanationShort}`;
          const imageUrl =
            typeof (row as any).image_url === 'string' && (row as any).image_url.trim()
              ? String((row as any).image_url).trim()
              : null;
          const section =
            typeof (row as any).section === 'string' && (row as any).section.trim()
              ? String((row as any).section).trim()
              : null;
          const mediaPayload =
            (row as any).media_payload && typeof (row as any).media_payload === 'object'
              ? ((row as any).media_payload as Record<string, unknown>)
              : null;

          return {
            id: String(row.id),
            subjectCanonical,
            subjectLabel: getShortSubjectLabel(subjectCanonical),
            topicLabel,
            year: typeof row.year === 'number' ? row.year : undefined,
            section,
            imageUrl,
            mediaType: normalizeMediaTypeValue((row as any).media_type, imageUrl),
            mediaPayload,
            variant: normalizeVariantValue((row as any).variant),
            question: String(row.question),
            options: {
              A: String(row.option_a),
              B: String(row.option_b),
              C: String(row.option_c),
              D: String(row.option_d),
            },
            answer: answerKey,
            explanationShort,
            explanationFull,
            explanationPidgin,
            source: 'supabase',
          };
        }
      }
    } catch {
      // Fall through cleanly
    }

    // 2. Permanent `shared_question_links` registry (covers AI-generated & future custom questions)
    try {
      const fullShareCols =
        'canonical_question_id, question_id, subject_canonical, subject_label, topic_label, question_year, section, image_url, media_type, media_payload, variant, question_text, options, correct_answer, explanation_short, explanation_full, explanation_pidgin';
      const baseShareCols =
        'canonical_question_id, question_id, subject_canonical, subject_label, topic_label, question_year, question_text, options, correct_answer, explanation_short, explanation_full, explanation_pidgin';

      let { data: sharedRow, error: sharedErr } = await supabaseAdmin
        .from('shared_question_links')
        .select(fullShareCols)
        .eq('canonical_question_id', canonical)
        .maybeSingle();

      if (sharedErr && isMissingMediaColumnError(sharedErr)) {
        const retry = await supabaseAdmin
          .from('shared_question_links')
          .select(baseShareCols)
          .eq('canonical_question_id', canonical)
          .maybeSingle();
        sharedRow = retry.data as typeof sharedRow;
        sharedErr = retry.error;
      }

      if (!sharedErr && sharedRow) {
        const answerKey = normalizeAnswerKey(sharedRow.correct_answer);
        const opts = sharedRow.options as Record<string, string> | null;
        if (answerKey && sharedRow.question_text && opts?.A && opts?.B && opts?.C && opts?.D) {
          const subjectCanonical = String(sharedRow.subject_canonical || 'JAMB UTME');
          const explanationShort =
            String(sharedRow.explanation_short || '').trim() ||
            `Option ${answerKey} is correct based on the official JAMB ${subjectCanonical} syllabus.`;
          const imageUrl =
            typeof (sharedRow as any).image_url === 'string' && (sharedRow as any).image_url.trim()
              ? String((sharedRow as any).image_url).trim()
              : null;
          const section =
            typeof (sharedRow as any).section === 'string' && (sharedRow as any).section.trim()
              ? String((sharedRow as any).section).trim()
              : null;
          const mediaPayload =
            (sharedRow as any).media_payload && typeof (sharedRow as any).media_payload === 'object'
              ? ((sharedRow as any).media_payload as Record<string, unknown>)
              : null;

          return {
            id: String(sharedRow.canonical_question_id || sharedRow.question_id),
            subjectCanonical,
            subjectLabel: String(
              sharedRow.subject_label || getShortSubjectLabel(subjectCanonical)
            ),
            topicLabel: String(sharedRow.topic_label || 'Core Syllabus'),
            year: typeof sharedRow.question_year === 'number' ? sharedRow.question_year : undefined,
            section,
            imageUrl,
            mediaType: normalizeMediaTypeValue((sharedRow as any).media_type, imageUrl),
            mediaPayload,
            variant: normalizeVariantValue((sharedRow as any).variant),
            question: String(sharedRow.question_text),
            options: {
              A: String(opts.A),
              B: String(opts.B),
              C: String(opts.C),
              D: String(opts.D),
            },
            answer: answerKey,
            explanationShort,
            explanationFull: String(sharedRow.explanation_full || '').trim() || explanationShort,
            explanationPidgin:
              String(sharedRow.explanation_pidgin || '').trim() ||
              `Na Option ${answerKey} be the correct answer for dis ${subjectCanonical} question.`,
            source: 'shared_link',
          };
        }
      }
    } catch {
      // Fall through cleanly to curated/seed catalog
    }
  }

  // 3. Curated Blitz / Smart Practice starters
  const curated = getCuratedStarterQuestions();
  const curatedMatch = curated.find(
    (q) =>
      q.id.toLowerCase() === cleanedRaw.toLowerCase() ||
      q.id.toLowerCase() === canonical.toLowerCase()
  );
  if (curatedMatch) {
    return {
      ...curatedMatch,
      mediaPayload: (curatedMatch.mediaPayload as Record<string, unknown> | null | undefined) ?? null,
      source: 'curated',
    };
  }

  // 4. Official Seed Questions bank
  const seedMatch = SEED_QUESTIONS.find(
    (q) =>
      q.id.toLowerCase() === cleanedRaw.toLowerCase() ||
      q.id.toLowerCase() === canonical.toLowerCase()
  );
  if (seedMatch) {
    const seedImageUrl = seedMatch.image_url || null;
    return {
      id: seedMatch.id,
      subjectCanonical: seedMatch.subject,
      subjectLabel: getShortSubjectLabel(seedMatch.subject),
      topicLabel: seedMatch.topic || seedMatch.subtopic || 'Core Syllabus',
      year: seedMatch.year,
      section: seedMatch.section || null,
      imageUrl: seedImageUrl,
      mediaType: normalizeMediaTypeValue(seedMatch.media_type, seedImageUrl),
      mediaPayload: (seedMatch.media_payload as Record<string, unknown> | null | undefined) ?? null,
      variant: normalizeVariantValue(seedMatch.variant),
      question: seedMatch.question,
      options: seedMatch.options,
      answer: seedMatch.answer,
      explanationShort:
        seedMatch.explanation_short ||
        `Option ${seedMatch.answer} is correct based on the official JAMB ${seedMatch.subject} syllabus.`,
      explanationFull:
        seedMatch.explanation ||
        seedMatch.explanation_short ||
        `Option ${seedMatch.answer} is the verified JAMB answer.`,
      explanationPidgin:
        seedMatch.explanation_pidgin ||
        `Na Option ${seedMatch.answer} be the correct answer for dis ${seedMatch.subject} question.`,
      source: 'seed',
    };
  }

  return null;
}

function mapDbRowToSnapshot(row: any) {
  return {
    snapshotId: String(row.snapshot_id),
    questionId: String(row.question_id),
    canonicalQuestionId: String(row.canonical_question_id),
    mode: row.mode as 'blitz' | 'smart' | 'custom' | 'cbt',
    subjectCanonical: String(row.subject_canonical),
    subjectLabel: String(row.subject_label),
    topicLabel: String(row.topic_label),
    year: typeof row.question_year === 'number' ? row.question_year : undefined,
    ...(typeof row.section === 'string' && row.section.trim()
      ? { section: row.section.trim() }
      : {}),
    ...(typeof row.image_url === 'string' && row.image_url.trim()
      ? { imageUrl: row.image_url.trim() }
      : {}),
    ...(typeof row.media_type === 'string' && row.media_type !== 'none'
      ? { mediaType: row.media_type }
      : {}),
    ...(row.media_payload && typeof row.media_payload === 'object'
      ? { mediaPayload: row.media_payload }
      : {}),
    ...(typeof row.variant === 'string' && row.variant
      ? { variant: row.variant }
      : {}),
    question: String(row.question_text),
    options: row.options as Record<OptionKey, string>,
    answer: row.correct_answer as OptionKey,
    explanationShort: String(row.explanation_short || ''),
    explanationFull: String(row.explanation_full || ''),
    explanationPidgin: String(row.explanation_pidgin || ''),
    wasAnswered: Boolean(row.was_answered),
    selectedOption: (row.selected_option as OptionKey | null) ?? null,
    isCorrect: typeof row.is_correct === 'boolean' ? row.is_correct : null,
    explanationStyle: (row.explanation_style === 'pidgin' ? 'pidgin' : 'english') as
      | 'english'
      | 'pidgin',
    savedAt: String(row.saved_at || new Date().toISOString()),
  };
}

// =============================================================================
// PUBLIC SHARED QUESTION ROUTER (`/api/public/questions`)
// =============================================================================

export const publicQuestionRouter = Router();

/**
 * GET /api/public/questions/:questionId
 * Publicly serves the single shared question WITHOUT exposing the correct answer
 * or worked solution until the recipient actually submits an option.
 */
publicQuestionRouter.get('/:questionId', async (req, res) => {
  const questionId = String(req.params.questionId || '').trim();
  const resolved = await resolveQuestionForPublicShare(questionId);
  if (!resolved) {
    return res.status(404).json({
      error: 'This shared JAMB question could not be found.',
      code: 'QUESTION_NOT_FOUND',
    });
  }

  res.set('Cache-Control', 'public, max-age=120');
  return res.json({
    question: {
      id: resolved.id,
      subjectCanonical: resolved.subjectCanonical,
      subjectLabel: resolved.subjectLabel,
      topicLabel: resolved.topicLabel,
      year: resolved.year,
      section: resolved.section ?? null,
      imageUrl: resolved.imageUrl ?? null,
      mediaType: resolved.mediaType ?? (resolved.imageUrl ? 'image' : 'none'),
      mediaPayload: resolved.mediaPayload ?? null,
      question: resolved.question,
      options: resolved.options,
    },
    source: resolved.source,
  });
});

/**
 * POST /api/public/questions/:questionId/check
 * Grades a visitor's answer on a public shared question link and reveals the
 * official verdict + English & Pidgin explanations.
 */
publicQuestionRouter.post(
  '/:questionId/check',
  validateBody(checkPublicAnswerSchema),
  async (req, res) => {
    const questionId = String(req.params.questionId || '').trim();
    const { selectedOption } = req.body as z.infer<typeof checkPublicAnswerSchema>;
    const resolved = await resolveQuestionForPublicShare(questionId);

    if (!resolved) {
      return res.status(404).json({
        error: 'This shared JAMB question could not be found.',
        code: 'QUESTION_NOT_FOUND',
      });
    }

    return res.json({
      questionId: resolved.id,
      selectedOption,
      correctAnswer: resolved.answer,
      isCorrect: selectedOption === resolved.answer,
      explanationShort: resolved.explanationShort,
      explanationFull: resolved.explanationFull,
      explanationPidgin: resolved.explanationPidgin,
    });
  }
);

// =============================================================================
// DYNAMIC WHATSAPP / SOCIAL OG CARD IMAGE ROUTER (`/api/public/og-question`)
// =============================================================================

export const publicOgImageRouter = Router();

/**
 * GET /api/public/og-question/:questionId.png
 * Renders a crisp 1200x630 PNG preview card for WhatsApp, Telegram, and X links
 * without revealing the correct answer key.
 */
publicOgImageRouter.get('/:questionId', async (req, res) => {
  const rawParam = String(req.params.questionId || '').trim().replace(/\.png$/i, '');
  const resolved = await resolveQuestionForPublicShare(rawParam);
  if (!resolved) {
    return res.status(404).json({
      error: 'This shared JAMB question card could not be found.',
      code: 'QUESTION_NOT_FOUND',
    });
  }

  const png = renderQuestionOgCardPng(resolved);
  res.set('Content-Type', 'image/png');
  res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
  return res.status(200).send(png);
});

// =============================================================================
// AUTHENTICATED SAVED SNAPSHOTS & SHARE-LINK REGISTRY ROUTER (`/api/snapshots`)
// =============================================================================

export const snapshotRouter = Router();

/**
 * POST /api/snapshots/share-link
 * Registers any question being shared (including future AI-generated questions) in
 * `shared_question_links` so its permanent `/q/:canonicalQuestionId` route resolves
 * cleanly for external WhatsApp / social recipients.
 */
const SNAPSHOT_BASE_SELECT_COLS =
  'snapshot_id, question_id, canonical_question_id, mode, subject_canonical, subject_label, topic_label, question_year, question_text, options, correct_answer, explanation_short, explanation_full, explanation_pidgin, was_answered, selected_option, is_correct, explanation_style, saved_at';
const SNAPSHOT_FULL_SELECT_COLS = `${SNAPSHOT_BASE_SELECT_COLS}, section, image_url, media_type, media_payload, variant`;

snapshotRouter.post(
  '/share-link',
  requireAuth,
  validateBody(shareLinkPublishSchema),
  async (req, res) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const input = req.body as z.infer<typeof shareLinkPublishSchema>;
    const canonicalId = normalizeCanonicalId(input.canonicalQuestionId || input.questionId);
    if (!canonicalId) {
      return res.status(400).json({ error: 'Invalid question identifier.' });
    }

    const nowIso = new Date().toISOString();
    const baseRow = {
      canonical_question_id: canonicalId,
      question_id: input.questionId,
      shared_by_user_id: userId,
      mode: input.mode,
      subject_canonical: input.subjectCanonical,
      subject_label: input.subjectLabel,
      topic_label: input.topicLabel,
      question_year: input.year ?? null,
      question_text: input.question,
      options: input.options,
      correct_answer: input.answer,
      explanation_short: input.explanationShort,
      explanation_full: input.explanationFull,
      explanation_pidgin: input.explanationPidgin,
      updated_at: nowIso,
    };
    const fullRow = {
      ...baseRow,
      ...(input.section !== undefined ? { section: input.section } : {}),
      ...(input.imageUrl !== undefined ? { image_url: input.imageUrl } : {}),
      ...(input.mediaType !== undefined ? { media_type: input.mediaType } : {}),
      ...(input.mediaPayload !== undefined ? { media_payload: input.mediaPayload } : {}),
      ...(input.variant !== undefined ? { variant: input.variant } : {}),
    };

    try {
      let { error } = await supabaseAdmin
        .from('shared_question_links')
        .upsert(fullRow, { onConflict: 'canonical_question_id' });

      if (error && isMissingMediaColumnError(error)) {
        const retry = await supabaseAdmin
          .from('shared_question_links')
          .upsert(baseRow, { onConflict: 'canonical_question_id' });
        error = retry.error;
      }

      if (error) {
        return res.status(200).json({
          status: 'fallback',
          canonicalQuestionId: canonicalId,
          path: `/q/${encodeURIComponent(canonicalId)}?mode=${encodeURIComponent(input.mode)}&src=share`,
        });
      }

      return res.status(200).json({
        status: 'published',
        canonicalQuestionId: canonicalId,
        path: `/q/${encodeURIComponent(canonicalId)}?mode=${encodeURIComponent(input.mode)}&src=share`,
      });
    } catch {
      return res.status(200).json({
        status: 'fallback',
        canonicalQuestionId: canonicalId,
        path: `/q/${encodeURIComponent(canonicalId)}?mode=${encodeURIComponent(input.mode)}&src=share`,
      });
    }
  }
);

snapshotRouter.get('/', requireAuth, async (req, res) => {
  const userId = (req as AuthenticatedRequest).user?.id;
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });

  try {
    let { data, error } = await supabaseAdmin
      .from('saved_question_snapshots')
      .select(SNAPSHOT_FULL_SELECT_COLS)
      .eq('user_id', userId)
      .order('saved_at', { ascending: false })
      .limit(100);

    if (error && isMissingMediaColumnError(error)) {
      const retry = await supabaseAdmin
        .from('saved_question_snapshots')
        .select(SNAPSHOT_BASE_SELECT_COLS)
        .eq('user_id', userId)
        .order('saved_at', { ascending: false })
        .limit(100);
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (error) {
      return res.status(503).json({
        error: 'Saved snapshots table is unavailable. Run the latest Supabase migration.',
        code: 'SNAPSHOTS_UNAVAILABLE',
      });
    }

    return res.json({
      source: 'supabase',
      snapshots: (data || []).map(mapDbRowToSnapshot),
    });
  } catch {
    return res.status(503).json({
      error: 'Saved snapshots could not be loaded right now.',
      code: 'SNAPSHOTS_UNAVAILABLE',
    });
  }
});

snapshotRouter.post('/', requireAuth, validateBody(upsertSnapshotSchema), async (req, res) => {
  const userId = (req as AuthenticatedRequest).user?.id;
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });

  const input = req.body as z.infer<typeof upsertSnapshotSchema>;
  const canonicalId = normalizeCanonicalId(input.canonicalQuestionId || input.questionId);
  if (!canonicalId) {
    return res.status(400).json({ error: 'Invalid question identifier.' });
  }

  const nowIso = new Date().toISOString();
  const basePayload: Record<string, unknown> = {
    user_id: userId,
    snapshot_id: input.snapshotId,
    question_id: input.questionId,
    canonical_question_id: canonicalId,
    mode: input.mode,
    subject_canonical: input.subjectCanonical,
    subject_label: input.subjectLabel,
    topic_label: input.topicLabel,
    question_year: input.year ?? null,
    question_text: input.question,
    options: input.options,
    correct_answer: input.answer,
    explanation_short: input.explanationShort,
    explanation_full: input.explanationFull,
    explanation_pidgin: input.explanationPidgin,
    was_answered: Boolean(input.wasAnswered && input.selectedOption),
    selected_option: input.wasAnswered ? input.selectedOption : null,
    is_correct: input.wasAnswered ? input.isCorrect : null,
    explanation_style: input.explanationStyle,
    saved_at: input.savedAt || nowIso,
    updated_at: nowIso,
  };

  const payload: Record<string, unknown> = {
    ...basePayload,
    ...(input.section !== undefined ? { section: input.section } : {}),
    ...(input.imageUrl !== undefined ? { image_url: input.imageUrl } : {}),
    ...(input.mediaType !== undefined ? { media_type: input.mediaType } : {}),
    ...(input.mediaPayload !== undefined ? { media_payload: input.mediaPayload } : {}),
    ...(input.variant !== undefined ? { variant: input.variant } : {}),
  };

  try {
    let { data, error } = await supabaseAdmin
      .from('saved_question_snapshots')
      .upsert(payload, { onConflict: 'user_id,canonical_question_id' })
      .select(SNAPSHOT_FULL_SELECT_COLS)
      .single();

    if (error && isMissingMediaColumnError(error)) {
      const retry = await supabaseAdmin
        .from('saved_question_snapshots')
        .upsert(basePayload, { onConflict: 'user_id,canonical_question_id' })
        .select(SNAPSHOT_BASE_SELECT_COLS)
        .single();
      data = retry.data as typeof data;
      error = retry.error;
    }

    if (error || !data) {
      return res.status(503).json({
        error: 'Could not sync saved snapshot to Supabase.',
        code: 'SNAPSHOT_SYNC_FAILED',
      });
    }

    return res.status(200).json({
      status: 'synced',
      snapshot: mapDbRowToSnapshot(data),
    });
  } catch {
    return res.status(503).json({
      error: 'Could not sync saved snapshot to Supabase.',
      code: 'SNAPSHOT_SYNC_FAILED',
    });
  }
});

snapshotRouter.patch(
  '/:canonicalQuestionId/attempt',
  requireAuth,
  validateBody(recordAttemptSchema),
  async (req, res) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const canonicalId = normalizeCanonicalId(String(req.params.canonicalQuestionId || ''));
    if (!canonicalId) {
      return res.status(400).json({ error: 'Invalid question identifier.' });
    }

    const { selectedOption } = req.body as z.infer<typeof recordAttemptSchema>;

    try {
      const { data: existing, error: fetchErr } = await supabaseAdmin
        .from('saved_question_snapshots')
        .select('id, correct_answer')
        .eq('user_id', userId)
        .eq('canonical_question_id', canonicalId)
        .maybeSingle();

      if (fetchErr) {
        return res.status(503).json({ error: 'Could not update saved snapshot right now.' });
      }
      if (!existing) {
        return res.status(404).json({ error: 'Saved snapshot not found.' });
      }

      const nowIso = new Date().toISOString();
      let { data, error } = await supabaseAdmin
        .from('saved_question_snapshots')
        .update({
          was_answered: true,
          selected_option: selectedOption,
          is_correct: selectedOption === existing.correct_answer,
          saved_at: nowIso,
          updated_at: nowIso,
        })
        .eq('user_id', userId)
        .eq('canonical_question_id', canonicalId)
        .select(SNAPSHOT_FULL_SELECT_COLS)
        .single();

      if (error && isMissingMediaColumnError(error)) {
        const retry = await supabaseAdmin
          .from('saved_question_snapshots')
          .update({
            was_answered: true,
            selected_option: selectedOption,
            is_correct: selectedOption === existing.correct_answer,
            saved_at: nowIso,
            updated_at: nowIso,
          })
          .eq('user_id', userId)
          .eq('canonical_question_id', canonicalId)
          .select(SNAPSHOT_BASE_SELECT_COLS)
          .single();
        data = retry.data as typeof data;
        error = retry.error;
      }

      if (error || !data) {
        return res.status(503).json({ error: 'Could not save your snapshot attempt.' });
      }

      return res.json({
        status: 'updated',
        snapshot: mapDbRowToSnapshot(data),
      });
    } catch {
      return res.status(503).json({ error: 'Could not save your snapshot attempt.' });
    }
  }
);

snapshotRouter.delete('/:canonicalQuestionId', requireAuth, async (req, res) => {
  const userId = (req as AuthenticatedRequest).user?.id;
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });

  const canonicalId = normalizeCanonicalId(String(req.params.canonicalQuestionId || ''));
  if (!canonicalId) {
    return res.status(400).json({ error: 'Invalid question identifier.' });
  }

  try {
    const { error } = await supabaseAdmin
      .from('saved_question_snapshots')
      .delete()
      .eq('user_id', userId)
      .eq('canonical_question_id', canonicalId);

    if (error) {
      return res.status(503).json({ error: 'Could not remove saved snapshot.' });
    }

    return res.json({ status: 'removed', canonicalQuestionId: canonicalId });
  } catch {
    return res.status(503).json({ error: 'Could not remove saved snapshot.' });
  }
});
