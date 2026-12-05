import { Type, type Schema } from '@google/genai';
import type {
  Question,
  QuestionMediaPayload,
  QuestionMediaType,
  QuestionVariantType,
} from '../../src/types';
import {
  computePassageGroupId,
  computeQuestionContentHash,
  inferQuestionMediaType,
  isQuestionMissingRequiredMedia,
  toSubjectSlug,
} from '../../src/utils/questionFingerprinting';
import { generateStructuredJson } from './geminiClient';

export type TwinTier = 'twin1' | 'twin2' | 'twin3';
export type AnswerLetter = 'A' | 'B' | 'C' | 'D';

export interface StudioQuestionInput {
  id: string;
  subject: string;
  topic?: string;
  subtopic?: string;
  year?: number;
  section?: string | null;
  passage_group_id?: string | null;
  image_url?: string | null;
  media_type?: QuestionMediaType;
  media_payload?: QuestionMediaPayload | null;
  question: string;
  options: Record<AnswerLetter, string>;
  answer: AnswerLetter;
  explanation?: string;
  explanation_short?: string;
  explanation_pidgin?: string;
  difficulty?: 'easy' | 'medium' | 'hard';
  concepts?: string[];
}

export interface GeneratedTwinDraft {
  variant: TwinTier;
  difficulty: 'easy' | 'medium' | 'hard';
  question: string;
  options: Record<AnswerLetter, string>;
  answer: AnswerLetter;
  explanation: string;
  explanation_short: string;
  explanation_pidgin: string;
  topic?: string;
  subtopic?: string;
  media_type?: QuestionMediaType;
  media_payload?: QuestionMediaPayload | null;
}

export interface BlindSolverResult {
  solvedAnswer: AnswerLetter;
  confidence: number;
  stepByStep: string;
  isAmbiguous: boolean;
  ambiguityReason?: string;
}

export interface VerifiedTwinRecord extends Question {
  variant: TwinTier;
  parent_question_id: string;
  confidence_score: number;
  verified_by: 'ai_solver_verified';
  solver_notes: string;
}

export interface RejectedTwinRecord {
  variant: TwinTier;
  reason: string;
  draftAnswer?: string;
  solverAnswer?: string;
  draftQuestion?: string;
}

export interface QuestionRepairAudit {
  needsRepair: boolean;
  reasons: string[];
}

export interface RepairedQuestionResult {
  repaired: StudioQuestionInput;
  changedFields: string[];
  solverVerified: boolean;
  solverAnswer: AnswerLetter;
  solverConfidence: number;
  solverNotes: string;
}

export type StructuredJsonRunner = <T>(request: {
  systemInstruction: string;
  prompt: string;
  responseSchema: Schema;
  model?: string;
}) => Promise<{ data: T; model: string }>;

const STEM_SUBJECT_RE = /math|physics|chemistry|economics|account|geography|biology/i;

const HTML_ENTITY_REPLACEMENTS: Array<[RegExp, string]> = [
  [/&nbsp;/gi, ' '],
  [/&amp;/gi, '&'],
  [/&lt;/gi, '<'],
  [/&gt;/gi, '>'],
  [/&quot;/gi, '"'],
  [/&#39;|&apos;/gi, "'"],
  [/&times;/gi, ' × '],
  [/&divide;/gi, ' ÷ '],
  [/&plusmn;/gi, ' ± '],
  [/&le;/gi, ' ≤ '],
  [/&ge;/gi, ' ≥ '],
  [/&ne;/gi, ' ≠ '],
  [/&pi;/gi, 'π'],
  [/&theta;/gi, 'θ'],
  [/&alpha;/gi, 'α'],
  [/&beta;/gi, 'β'],
  [/&gamma;/gi, 'γ'],
  [/&delta;/gi, 'Δ'],
  [/&ohm;/gi, 'Ω'],
  [/&deg;/gi, '°'],
  [/&radic;/gi, '√'],
  [/&infin;/gi, '∞'],
];

/**
 * Deterministically cleans HTML entities and malformed spacing in question stems,
 * options, and explanations without breaking valid KaTeX expressions.
 */
export function normalizeMathAndLatex(raw: string): string {
  let out = String(raw || '').trim();
  if (!out) return '';

  for (const [pattern, replacement] of HTML_ENTITY_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }

  // Repair known ALOC HTML tag typos before tag conversion (e.g. `10sup>-4</sup>`, `<sp>`, `<u>...</a>`)
  out = out
    .replace(/([a-zA-Z0-9)\]])sup>/gi, '$1<sup>')
    .replace(/([a-zA-Z0-9)\]])sub>/gi, '$1<sub>')
    .replace(/<sp>/gi, '<sup>')
    .replace(/<\/sup(?![a-zA-Z>])/gi, '</sup>')
    .replace(/<\/sub(?![a-zA-Z>])/gi, '</sub>')
    .replace(/<\/u(?![a-zA-Z>])/gi, '</u>')
    .replace(/<u>([^<]*?)<\/a>/gi, '<u>$1</u>');

  // Preserve bold/italic emphasis in markdown before stripping layout HTML tags
  out = out
    .replace(/<(?:b|strong)[^>]*>([\s\S]*?)<\/(?:b|strong)>/gi, ' **$1** ')
    .replace(/<(?:i|em|u)[^>]*>([\s\S]*?)<\/(?:i|em|u)>/gi, ' *$1* ')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|span|strong|b|em|i|u|sub|sup)[^>]*>/gi, (tag) => {
      if (/^<sup/i.test(tag)) return '^(';
      if (/^<\/sup/i.test(tag)) return ')';
      if (/^<sub/i.test(tag)) return '_(';
      if (/^<\/sub/i.test(tag)) return ')';
      return ' ';
    });

  // Clean extra spaces introduced around inline emphasis markers
  out = out
    .replace(/\s+\*([^*\n]+?)\*\s+/g, ' *$1* ')
    .replace(/\s+\*\*([^*\n]+?)\*\*\s+/g, ' **$1** ');

  // Normalize double-escaped LaTeX commands & convert \(...\) / \[...\] into standard KaTeX $...$ / $$...$$
  out = out
    .replace(/\\\\\(([\s\S]*?)\\\\\)/g, (_, inner) => `$${String(inner).trim()}$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, inner) => `$${String(inner).trim()}$`)
    .replace(/\\\\\[([\s\S]*?)\\\\\]/g, (_, inner) => `\n$$${String(inner).trim()}$$\n`)
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, inner) => `\n$$${String(inner).trim()}$$\n`)
    .replace(/\\\\(frac|sqrt|times|div|pm|le|ge|neq|pi|theta|alpha|beta|sin|cos|tan|log|ln|sum|int|rightarrow|leftarrow|rightleftharpoons|text|mathrm)\b/g, '\\$1');

  // Collapse excess whitespace while preserving intentional newlines
  out = out
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .trim();

  return out;
}

/**
 * Removes a redundant leading `[section]` prefix from a question stem when the exact
 * same instruction or passage is already stored in the question's `section` field.
 * Never truncates the question if stripping would leave an empty stem.
 */
export function stripDuplicateSectionPrefix(
  question: string,
  section?: string | null
): string {
  const cleanQ = normalizeMathAndLatex(question);
  const cleanSection = section ? normalizeMathAndLatex(section) : '';
  if (!cleanQ || !cleanSection) return cleanQ;

  const escapedSection = cleanSection
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+');
  const duplicatePrefixRegex = new RegExp(`^\\[\\s*${escapedSection}\\s*\\]\\s*`, 'i');
  const stripped = cleanQ.replace(duplicatePrefixRegex, '').trim();
  return stripped.length >= 2 ? stripped : cleanQ;
}

/**
 * Strictly sanitizes AI-generated SVG markup so only clean geometric/scientific
 * vector drawings can be stored or rendered (zero XSS risk).
 */
export function sanitizeSvgMarkup(rawSvg: string | null | undefined): string | null {
  const input = String(rawSvg || '').trim();
  if (!input) return null;

  const svgMatch = input.match(/<svg[\s\S]*?<\/svg>/i);
  if (!svgMatch) return null;

  let svg = svgMatch[0];

  // Block dangerous tags completely
  if (/<(?:script|iframe|object|embed|foreignObject|link|meta|style)\b/i.test(svg)) {
    return null;
  }
  // Block inline JS event handlers and javascript:/data: URIs
  if (/\bon[a-z]+\s*=/i.test(svg) || /(?:javascript|vbscript|data:text\/html)\s*:/i.test(svg)) {
    return null;
  }
  // Strip any external href/xlink:href references
  svg = svg.replace(/\s+(?:xlink:)?href\s*=\s*["'][^"']*["']/gi, '');

  // Ensure a viewBox exists for responsive scaling inside QuestionContentRenderer
  if (!/viewBox\s*=/i.test(svg)) {
    svg = svg.replace(/<svg\b/i, '<svg viewBox="0 0 400 240"');
  }

  // Enforce reasonable size cap (24 KB)
  if (svg.length > 24000) return null;

  return svg;
}

/**
 * Sanitizes optional AI-generated structured media (`table`, `chart`, `svg`).
 */
export function sanitizeMediaPayload(
  mediaType: QuestionMediaType | undefined,
  payload: QuestionMediaPayload | null | undefined
): { mediaType: QuestionMediaType; mediaPayload: QuestionMediaPayload | null } {
  if (!payload || typeof payload !== 'object') {
    return { mediaType: 'none', mediaPayload: null };
  }

  if (mediaType === 'svg' || payload.svg) {
    const cleanSvg = sanitizeSvgMarkup(payload.svg);
    if (!cleanSvg) return { mediaType: 'none', mediaPayload: null };
    return {
      mediaType: 'svg',
      mediaPayload: {
        svg: cleanSvg,
        alt: String(payload.alt || 'Question diagram').slice(0, 180),
        caption: payload.caption ? String(payload.caption).slice(0, 220) : undefined,
      },
    };
  }

  if (mediaType === 'table' || payload.table) {
    const t = payload.table;
    if (
      t &&
      Array.isArray(t.headers) &&
      t.headers.length > 0 &&
      Array.isArray(t.rows) &&
      t.rows.length > 0
    ) {
      return {
        mediaType: 'table',
        mediaPayload: {
          table: {
            caption: t.caption ? String(t.caption).slice(0, 180) : undefined,
            headers: t.headers.slice(0, 8).map((h) => normalizeMathAndLatex(String(h))),
            rows: t.rows
              .slice(0, 15)
              .map((row) =>
                Array.isArray(row)
                  ? row.slice(0, 8).map((cell) => normalizeMathAndLatex(String(cell)))
                  : []
              )
              .filter((r) => r.length > 0),
          },
          caption: payload.caption ? String(payload.caption).slice(0, 220) : undefined,
        },
      };
    }
  }

  if (mediaType === 'chart' || payload.chart) {
    const c = payload.chart as (QuestionMediaPayload['chart'] & { kind?: string; series?: Array<{ label: string; value: number; color?: string }> }) | undefined;
    const rawPoints = Array.isArray(c?.data) ? c.data : Array.isArray(c?.series) ? c.series : [];
    if (c && rawPoints.length > 0) {
      const validPoints = rawPoints
        .slice(0, 12)
        .filter((p) => p && typeof p.label === 'string' && typeof p.value === 'number' && Number.isFinite(p.value))
        .map((p) => ({
          label: String(p.label).slice(0, 40),
          value: p.value,
          ...(p.color && /^#[0-9a-fA-F]{3,8}$/.test(p.color) ? { color: p.color } : {}),
        }));
      if (validPoints.length > 0) {
        const rawChartType = c.chartType || c.kind;
        const chartType: 'bar' | 'line' | 'pie' =
          rawChartType === 'line' ? 'line' : rawChartType === 'pie' ? 'pie' : 'bar';
        return {
          mediaType: 'chart',
          mediaPayload: {
            chart: {
              chartType,
              title: c.title ? String(c.title).slice(0, 120) : undefined,
              xLabel: c.xLabel ? String(c.xLabel).slice(0, 60) : undefined,
              yLabel: c.yLabel ? String(c.yLabel).slice(0, 60) : undefined,
              data: validPoints,
            },
            caption: payload.caption ? String(payload.caption).slice(0, 220) : undefined,
          },
        };
      }
    }
  }

  return { mediaType: 'none', mediaPayload: null };
}

/**
 * Inspects a question deterministically to flag broken/unreadable math, HTML entities,
 * missing diagrams/tables, or missing Pidgin explanations for Stage 4 AI Repair.
 */
export function auditQuestionForMathOrMediaRepair(q: StudioQuestionInput): QuestionRepairAudit {
  const reasons: string[] = [];
  const combined = `${q.question}\n${q.options.A}\n${q.options.B}\n${q.options.C}\n${q.options.D}`;
  const isStem = STEM_SUBJECT_RE.test(q.subject);

  if (/&(?:nbsp|times|divide|plusmn|le|ge|pi|theta|radic|deg|amp|lt|gt);/i.test(combined)) {
    reasons.push('contains_raw_html_entities');
  }
  if (/<\/?(?:p|br|div|span|sup|sub|b|i|u|table|tr|td)\b/i.test(combined)) {
    reasons.push('contains_raw_html_tags');
  }
  if (isQuestionMissingRequiredMedia(q.question, q.image_url, q.media_payload)) {
    reasons.push('missing_required_diagram_or_table');
  }

  // Unbalanced $ delimiters break KaTeX rendering (ignore standalone currency like $30,000)
  const dollarMatches = combined.match(/(?<!\\)\$(?!\d[\d,]*(?:\.\d+)?(?:\s|[.,;:!?\)]|$))/g);
  if (dollarMatches && dollarMatches.length % 2 !== 0) {
    reasons.push('unbalanced_katex_delimiters');
  }

  // Raw unformatted math tokens in STEM questions without KaTeX `$...$`
  if (isStem && !/\$[^$]+\$/.test(combined)) {
    const hasRawMathPatterns =
      /\b(?:sqrt|log_?\d*|sin|cos|tan)\s*\(/i.test(combined) ||
      /[a-zA-Z0-9)\]]\s*\^\s*[-+(]?\d+/.test(combined) ||
      /\([^()]+\)\s*\/\s*\([^()]+\)/.test(combined) ||
      /[a-zA-Z0-9)]\s*\/\s*\([^()]+\)/.test(combined) ||
      (/[a-zA-Z0-9]\s*[²³⁴⁵⁶⁷⁸⁹]/.test(combined) && /[=+\-×÷/()]/.test(combined)) ||
      (/\b\d+\s*\/\s*\d+\b/.test(combined) && /[=+\-×÷]/.test(combined)) ||
      /\\(?:frac|sqrt|times|div|theta|pi)\b/.test(combined);
    if (hasRawMathPatterns) {
      reasons.push('unformatted_stem_math_needs_katex');
    }
  }

  if (!q.explanation_pidgin || q.explanation_pidgin.trim().length < 15) {
    reasons.push('missing_pidgin_explanation');
  }

  return {
    needsRepair: reasons.length > 0,
    reasons,
  };
}

export function tierToExpectedDifficulty(tier: TwinTier): 'easy' | 'medium' | 'hard' {
  if (tier === 'twin1') return 'easy';
  if (tier === 'twin3') return 'hard';
  return 'medium';
}

/**
 * Validates a generated twin structurally and semantically against its parent original.
 */
export function validateGeneratedTwin(
  draft: Partial<GeneratedTwinDraft>,
  parent: StudioQuestionInput,
  expectedTier: TwinTier
): { ok: true; normalized: GeneratedTwinDraft } | { ok: false; reason: string } {
  const question = normalizeMathAndLatex(String(draft.question || ''));
  if (question.length < 12) {
    return { ok: false, reason: 'Twin question stem is too short or empty.' };
  }

  const rawOpts = draft.options || ({} as Record<AnswerLetter, string>);
  const options: Record<AnswerLetter, string> = {
    A: normalizeMathAndLatex(String(rawOpts.A || '')),
    B: normalizeMathAndLatex(String(rawOpts.B || '')),
    C: normalizeMathAndLatex(String(rawOpts.C || '')),
    D: normalizeMathAndLatex(String(rawOpts.D || '')),
  };

  const optValues = [options.A, options.B, options.C, options.D];
  if (optValues.some((v) => v.length === 0)) {
    return { ok: false, reason: 'All 4 options (A, B, C, D) must be non-empty.' };
  }
  const uniqueNormalizedOpts = new Set(optValues.map((v) => v.toLowerCase().replace(/\s+/g, ' ')));
  if (uniqueNormalizedOpts.size < 4) {
    return { ok: false, reason: 'Generated twin contains duplicate answer options.' };
  }

  const answer = String(draft.answer || '').trim().toUpperCase();
  if (answer !== 'A' && answer !== 'B' && answer !== 'C' && answer !== 'D') {
    return { ok: false, reason: `Invalid answer letter "${answer}".` };
  }

  const parentHash = computeQuestionContentHash(parent.subject, parent.question, parent.options);
  const twinHash = computeQuestionContentHash(parent.subject, question, options);
  if (twinHash === parentHash) {
    return { ok: false, reason: 'Generated twin is identical to the original question.' };
  }

  const explanation = normalizeMathAndLatex(String(draft.explanation || ''));
  const explanationShort = normalizeMathAndLatex(
    String(draft.explanation_short || explanation.split('.').slice(0, 2).join('.') + '.')
  );
  const explanationPidgin = normalizeMathAndLatex(String(draft.explanation_pidgin || ''));

  if (explanation.length < 20) {
    return { ok: false, reason: 'Explanation is missing or too short.' };
  }
  if (explanationPidgin.length < 15) {
    return { ok: false, reason: 'Pidgin explanation is missing or too short.' };
  }

  const { mediaType, mediaPayload } = sanitizeMediaPayload(draft.media_type, draft.media_payload);
  if (isQuestionMissingRequiredMedia(question, null, mediaPayload)) {
    return { ok: false, reason: 'Generated twin references a diagram/table without supplying media_payload.' };
  }

  return {
    ok: true,
    normalized: {
      variant: expectedTier,
      difficulty: tierToExpectedDifficulty(expectedTier),
      question,
      options,
      answer,
      explanation,
      explanation_short: explanationShort,
      explanation_pidgin: explanationPidgin,
      topic: String(draft.topic || parent.topic || 'Core Syllabus').trim(),
      subtopic: String(draft.subtopic || parent.subtopic || parent.topic || 'Core Syllabus').trim(),
      media_type: mediaType,
      media_payload: mediaPayload,
    },
  };
}

/**
 * Reconciles a generated twin draft against an Independent Blind Solver result.
 * Only passes if the blind solver independently reaches the exact same answer letter
 * with high confidence and flags zero ambiguity.
 */
export function reconcileSolverVerification(
  draft: GeneratedTwinDraft,
  solver: BlindSolverResult,
  minConfidence = 0.8
): { verified: true; confidence: number; notes: string } | { verified: false; reason: string } {
  if (solver.isAmbiguous) {
    return {
      verified: false,
      reason: `Blind solver flagged ambiguity: ${solver.ambiguityReason || 'multiple or unclear answers'}`,
    };
  }
  if (solver.solvedAnswer !== draft.answer) {
    return {
      verified: false,
      reason: `Answer key mismatch: draft claimed ${draft.answer}, independent blind solver solved ${solver.solvedAnswer}.`,
    };
  }
  if (!Number.isFinite(solver.confidence) || solver.confidence < minConfidence) {
    return {
      verified: false,
      reason: `Blind solver confidence (${Math.round((solver.confidence || 0) * 100)}%) is below threshold (${Math.round(minConfidence * 100)}%).`,
    };
  }
  return {
    verified: true,
    confidence: Math.min(1, Math.max(0, Number(solver.confidence.toFixed(3)))),
    notes: solver.stepByStep.slice(0, 600),
  };
}

const THREE_TIER_TWIN_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    twins: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          variant: { type: Type.STRING, description: 'Must be one of twin1, twin2, twin3' },
          question: { type: Type.STRING, description: 'Full question text with clean KaTeX math wrapped in $...$' },
          option_a: { type: Type.STRING },
          option_b: { type: Type.STRING },
          option_c: { type: Type.STRING },
          option_d: { type: Type.STRING },
          answer: { type: Type.STRING, description: 'Single letter A, B, C, or D' },
          explanation: { type: Type.STRING, description: 'Clear step-by-step JAMB explanation in English with KaTeX' },
          explanation_short: { type: Type.STRING, description: 'Concise 1-2 sentence takeaway' },
          explanation_pidgin: { type: Type.STRING, description: 'Warm, accurate Nigerian Pidgin explanation for students' },
        },
        required: [
          'variant',
          'question',
          'option_a',
          'option_b',
          'option_c',
          'option_d',
          'answer',
          'explanation',
          'explanation_short',
          'explanation_pidgin',
        ],
      },
    },
  },
  required: ['twins'],
};

const BLIND_SOLVER_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    solved_answer: { type: Type.STRING, description: 'The single letter A, B, C, or D that solves the question' },
    confidence: { type: Type.NUMBER, description: 'Confidence between 0.0 and 1.0' },
    step_by_step: { type: Type.STRING, description: 'Independent working showing how the answer was derived' },
    is_ambiguous: { type: Type.BOOLEAN, description: 'True if question has errors, missing info, or 0/2+ valid options' },
    ambiguity_reason: { type: Type.STRING, description: 'Short explanation if is_ambiguous is true' },
  },
  required: ['solved_answer', 'confidence', 'step_by_step', 'is_ambiguous'],
};

const REPAIR_QUESTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    question: { type: Type.STRING, description: 'Repaired question stem with clean KaTeX math in $...$ and zero HTML entities' },
    option_a: { type: Type.STRING },
    option_b: { type: Type.STRING },
    option_c: { type: Type.STRING },
    option_d: { type: Type.STRING },
    explanation: { type: Type.STRING },
    explanation_short: { type: Type.STRING },
    explanation_pidgin: { type: Type.STRING },
    media_type: { type: Type.STRING, description: 'none, table, chart, or svg' },
    svg_markup: { type: Type.STRING, description: 'Optional clean self-contained <svg viewBox="0 0 400 240">...</svg> diagram if needed' },
    table_caption: { type: Type.STRING },
    table_headers: { type: Type.ARRAY, items: { type: Type.STRING } },
    table_rows: {
      type: Type.ARRAY,
      items: { type: Type.ARRAY, items: { type: Type.STRING } },
    },
    repair_summary: { type: Type.STRING },
  },
  required: [
    'question',
    'option_a',
    'option_b',
    'option_c',
    'option_d',
    'explanation',
    'explanation_short',
    'explanation_pidgin',
    'media_type',
    'repair_summary',
  ],
};

/**
 * Independently solves a JAMB question WITHOUT being told the stored answer key.
 */
export async function verifyQuestionWithBlindSolver(
  question: Pick<StudioQuestionInput, 'subject' | 'section' | 'question' | 'options'>,
  runner: StructuredJsonRunner = generateStructuredJson
): Promise<BlindSolverResult> {
  const systemInstruction = [
    'You are an independent Nigerian JAMB UTME chief examiner and STEM verifier.',
    'Solve the multiple-choice question from first principles.',
    'Carefully check arithmetic, formulas, grammar, units, and Nigerian syllabus conventions.',
    'Mark is_ambiguous=true if the question is unsolvable, missing a required diagram/passage, or none/multiple options are correct.',
  ].join(' ');

  const prompt = [
    `Subject: ${question.subject}`,
    question.section ? `Context / Passage:\n${question.section}\n` : '',
    `Question:\n${question.question}`,
    `A. ${question.options.A}`,
    `B. ${question.options.B}`,
    `C. ${question.options.C}`,
    `D. ${question.options.D}`,
    '\nSolve step-by-step and output the single correct option letter.',
  ]
    .filter(Boolean)
    .join('\n');

  const { data } = await runner<{
    solved_answer: string;
    confidence: number;
    step_by_step: string;
    is_ambiguous: boolean;
    ambiguity_reason?: string;
  }>({
    systemInstruction,
    prompt,
    responseSchema: BLIND_SOLVER_SCHEMA,
  });

  const letter = String(data.solved_answer || '').trim().toUpperCase();
  const solvedAnswer: AnswerLetter =
    letter === 'A' || letter === 'B' || letter === 'C' || letter === 'D' ? letter : 'A';

  return {
    solvedAnswer,
    confidence: typeof data.confidence === 'number' ? data.confidence : 0,
    stepByStep: String(data.step_by_step || '').trim(),
    isAmbiguous: Boolean(data.is_ambiguous) || letter !== solvedAnswer,
    ambiguityReason: data.ambiguity_reason ? String(data.ambiguity_reason).trim() : undefined,
  };
}

/**
 * Generates 3 adaptive twins (`twin1` Easy, `twin2` Medium, `twin3` Hard) from a single
 * original JAMB question, then independently verifies EVERY twin via the Blind Solver
 * so zero hallucinated or mis-keyed twins enter the student question bank.
 */
export async function generateThreeTierTwinsForQuestion(
  original: StudioQuestionInput,
  options?: {
    tiers?: TwinTier[];
    runner?: StructuredJsonRunner;
    minSolverConfidence?: number;
  }
): Promise<{
  verifiedTwins: VerifiedTwinRecord[];
  rejectedTwins: RejectedTwinRecord[];
  model: string;
}> {
  const runner = options?.runner || generateStructuredJson;
  const tiers: TwinTier[] = options?.tiers?.length
    ? options.tiers
    : ['twin1', 'twin2', 'twin3'];
  const minConfidence = options?.minSolverConfidence ?? 0.8;

  const systemInstruction = [
    'You are SABI JAMB AI Content Studio, an expert Nigerian UTME question writer.',
    'Given an official JAMB past question, generate adaptive sibling "twin" questions testing the EXACT SAME syllabus concept with completely fresh numbers, examples, or phrasing:',
    '- twin1 (Easy / Foundation): Simpler numbers or direct 1-step check to help struggling students master the rule.',
    '- twin2 (Medium / JAMB Standard): Fresh realistic UTME-level scenario at equal difficulty to the original.',
    '- twin3 (Hard / 300+ Challenge): Multi-step application, reversed unknown, or clever JAMB-style distractor traps.',
    'RULES:',
    '1. NEVER copy the original question verbatim. Always change values, wording, or context.',
    '2. Wrap all mathematical formulas, fractions, powers, roots, and chemical equations in clean KaTeX inline math ($...$).',
    '3. Do NOT reference any unseen diagram/figure/graph (make every twin 100% self-contained in text).',
    '4. Every twin MUST have exactly 1 unambiguously correct option among A, B, C, D and 3 plausible distractors.',
    '5. Provide clear English step-by-step explanation, short 1-sentence summary, and warm accurate Nigerian Pidgin explanation.',
  ].join('\n');

  const prompt = [
    `Generate ONLY these tiers: ${tiers.join(', ')}`,
    `Subject: ${original.subject}`,
    `Topic: ${original.topic || 'Core Syllabus'}`,
    original.subtopic ? `Subtopic: ${original.subtopic}` : '',
    original.year ? `Original JAMB Year: ${original.year}` : '',
    original.section ? `Shared Passage / Section:\n${original.section}\n` : '',
    `Original Question:\n${original.question}`,
    `A. ${original.options.A}`,
    `B. ${original.options.B}`,
    `C. ${original.options.C}`,
    `D. ${original.options.D}`,
    `Original Verified Answer: ${original.answer}`,
    original.explanation ? `Original Explanation: ${original.explanation}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const { data, model } = await runner<{
    twins: Array<{
      variant: string;
      question: string;
      option_a: string;
      option_b: string;
      option_c: string;
      option_d: string;
      answer: string;
      explanation: string;
      explanation_short: string;
      explanation_pidgin: string;
    }>;
  }>({
    systemInstruction,
    prompt,
    responseSchema: THREE_TIER_TWIN_SCHEMA,
  });

  const rawTwins = Array.isArray(data?.twins) ? data.twins : [];
  const verifiedTwins: VerifiedTwinRecord[] = [];
  const rejectedTwins: RejectedTwinRecord[] = [];
  const subjectSlug = toSubjectSlug(original.subject);
  const year = original.year || new Date().getFullYear();

  for (const tier of tiers) {
    const match = rawTwins.find((t) => String(t.variant || '').toLowerCase() === tier);
    if (!match) {
      rejectedTwins.push({ variant: tier, reason: `AI output omitted ${tier}.` });
      continue;
    }

    const validation = validateGeneratedTwin(
      {
        variant: tier,
        question: match.question,
        options: {
          A: match.option_a,
          B: match.option_b,
          C: match.option_c,
          D: match.option_d,
        },
        answer: match.answer as AnswerLetter,
        explanation: match.explanation,
        explanation_short: match.explanation_short,
        explanation_pidgin: match.explanation_pidgin,
        topic: original.topic,
        subtopic: original.subtopic,
      },
      original,
      tier
    );

    if (validation.ok === false) {
      rejectedTwins.push({
        variant: tier,
        reason: (validation as { ok: false; reason: string }).reason,
        draftAnswer: match.answer,
        draftQuestion: match.question,
      });
      continue;
    }

    const draft = (validation as { ok: true; normalized: GeneratedTwinDraft }).normalized;
    const solverResult = await verifyQuestionWithBlindSolver(
      {
        subject: original.subject,
        section: original.section,
        question: draft.question,
        options: draft.options,
      },
      runner
    );

    const reconciled = reconcileSolverVerification(draft, solverResult, minConfidence);
    if (reconciled.verified === false) {
      rejectedTwins.push({
        variant: tier,
        reason: (reconciled as { verified: false; reason: string }).reason,
        draftAnswer: draft.answer,
        solverAnswer: solverResult.solvedAnswer,
        draftQuestion: draft.question,
      });
      continue;
    }

    const verifiedReconciled = reconciled as { verified: true; confidence: number; notes: string };
    const contentHash = computeQuestionContentHash(original.subject, draft.question, draft.options);
    const passageGroupId =
      original.passage_group_id || computePassageGroupId(subjectSlug, year, original.section);

    verifiedTwins.push({
      id: `${original.id}-${tier}`,
      exam_type: 'JAMB',
      subject: original.subject as Question['subject'],
      topic: draft.topic || original.topic || 'Core Syllabus',
      subtopic: draft.subtopic || original.subtopic || original.topic || 'Core Syllabus',
      year,
      variant: tier,
      parent_question_id: original.id,
      section: original.section || null,
      passage_group_id: passageGroupId,
      image_url: null,
      media_type: draft.media_type || 'none',
      media_payload: draft.media_payload || null,
      question: draft.question,
      options: draft.options,
      answer: draft.answer,
      explanation: draft.explanation,
      explanation_short: draft.explanation_short,
      explanation_pidgin: draft.explanation_pidgin,
      difficulty: draft.difficulty,
      concepts: original.concepts || [draft.topic || original.subject],
      source: 'sabi_ai_twin_v1',
      content_hash: contentHash,
      appeared_years: [year],
      confidence_score: verifiedReconciled.confidence,
      verified_by: 'ai_solver_verified',
      solver_notes: verifiedReconciled.notes,
      status: 'verified',
      created_at: new Date().toISOString(),
    });
  }

  return { verifiedTwins, rejectedTwins, model };
}

/**
 * Repairs unreadable math into valid KaTeX (`$...$`), cleans HTML entities,
 * restores missing Pidgin explanations, generates safe structured tables/SVGs when
 * appropriate, and blind-verifies that the repaired question preserves the answer key.
 */
export async function repairQuestionMathAndMedia(
  original: StudioQuestionInput,
  options?: {
    runner?: StructuredJsonRunner;
  }
): Promise<RepairedQuestionResult> {
  const runner = options?.runner || generateStructuredJson;
  const audit = auditQuestionForMathOrMediaRepair(original);

  const systemInstruction = [
    'You are SABI JAMB Math & Diagram Repair Editor.',
    'Repair formatting defects in the given JAMB UTME question WITHOUT changing the question meaning or correct answer key.',
    'RULES:',
    '1. Convert all raw formulas, fractions, indices, surds, trigonometry, logs, and chemical formulas into clean KaTeX wrapped in $...$ (e.g., $\\frac{x^2 - 4}{x - 2}$, $\\sqrt{3}$, $\\text{H}_2\\text{SO}_4$).',
    '2. Remove all raw HTML entities/tags.',
    '3. If the question requires a clean table (e.g., frequency distribution, demand schedule, truth table), set media_type="table" and populate table_headers + table_rows.',
    '4. If the question requires a simple geometry/circuit/number-line diagram and all measurements are explicitly stated in the text, you may output clean self-contained SVG markup (viewBox="0 0 400 240", crisp strokes & labels, no scripts). Otherwise set media_type="none".',
    '5. Keep the exact correct answer letter unchanged and ensure explanation, explanation_short, and explanation_pidgin are accurate and helpful.',
  ].join('\n');

  const prompt = [
    `Detected Issues: ${audit.reasons.join(', ') || 'general_polish'}`,
    `Subject: ${original.subject}`,
    `Topic: ${original.topic || 'Core Syllabus'}`,
    `Question:\n${original.question}`,
    `A. ${original.options.A}`,
    `B. ${original.options.B}`,
    `C. ${original.options.C}`,
    `D. ${original.options.D}`,
    `Verified Answer Letter (must remain accurate): ${original.answer}`,
    original.explanation ? `Current Explanation: ${original.explanation}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const { data } = await runner<{
    question: string;
    option_a: string;
    option_b: string;
    option_c: string;
    option_d: string;
    explanation: string;
    explanation_short: string;
    explanation_pidgin: string;
    media_type: string;
    svg_markup?: string;
    table_caption?: string;
    table_headers?: string[];
    table_rows?: string[][];
    repair_summary: string;
  }>({
    systemInstruction,
    prompt,
    responseSchema: REPAIR_QUESTION_SCHEMA,
  });

  const requestedMediaType: QuestionMediaType =
    data.media_type === 'table' || data.media_type === 'svg' || data.media_type === 'chart'
      ? data.media_type
      : 'none';

  const rawPayload: QuestionMediaPayload | null =
    requestedMediaType === 'svg' && data.svg_markup
      ? { svg: data.svg_markup, alt: `${original.subject} diagram` }
      : requestedMediaType === 'table' &&
        Array.isArray(data.table_headers) &&
        Array.isArray(data.table_rows)
      ? {
          table: {
            caption: data.table_caption,
            headers: data.table_headers,
            rows: data.table_rows,
          },
        }
      : original.media_payload || null;

  const sanitizedMedia = sanitizeMediaPayload(requestedMediaType, rawPayload);

  const repaired: StudioQuestionInput = {
    ...original,
    question: normalizeMathAndLatex(data.question || original.question),
    options: {
      A: normalizeMathAndLatex(data.option_a || original.options.A),
      B: normalizeMathAndLatex(data.option_b || original.options.B),
      C: normalizeMathAndLatex(data.option_c || original.options.C),
      D: normalizeMathAndLatex(data.option_d || original.options.D),
    },
    explanation: normalizeMathAndLatex(data.explanation || original.explanation || ''),
    explanation_short: normalizeMathAndLatex(
      data.explanation_short || original.explanation_short || ''
    ),
    explanation_pidgin: normalizeMathAndLatex(
      data.explanation_pidgin || original.explanation_pidgin || ''
    ),
    media_type:
      sanitizedMedia.mediaType !== 'none'
        ? sanitizedMedia.mediaType
        : inferQuestionMediaType({
            image_url: original.image_url,
            media_type: original.media_type,
            media_payload: original.media_payload,
          }),
    media_payload: sanitizedMedia.mediaPayload || original.media_payload || null,
  };

  const changedFields: string[] = [];
  if (repaired.question !== original.question) changedFields.push('question');
  if (JSON.stringify(repaired.options) !== JSON.stringify(original.options)) {
    changedFields.push('options');
  }
  if (repaired.explanation !== original.explanation) changedFields.push('explanation');
  if (repaired.explanation_pidgin !== original.explanation_pidgin) {
    changedFields.push('explanation_pidgin');
  }
  if (sanitizedMedia.mediaPayload && !original.media_payload) {
    changedFields.push(`media_${sanitizedMedia.mediaType}`);
  }

  // Verify the repaired question still cleanly solves to the original verified answer
  const solver = await verifyQuestionWithBlindSolver(
    {
      subject: repaired.subject,
      section: repaired.section,
      question: repaired.question,
      options: repaired.options,
    },
    runner
  );

  const solverVerified = !solver.isAmbiguous && solver.solvedAnswer === original.answer && solver.confidence >= 0.75;

  return {
    repaired,
    changedFields,
    solverVerified,
    solverAnswer: solver.solvedAnswer,
    solverConfidence: solver.confidence,
    solverNotes: solver.stepByStep.slice(0, 500),
  };
}

/**
 * Helper to convert a verified twin into a Supabase `question_bank` upsert row.
 */
export function verifiedTwinToSupabaseRow(twin: VerifiedTwinRecord) {
  const subjectSlug = toSubjectSlug(twin.subject);
  const year = twin.year || new Date().getFullYear();
  return {
    id: twin.id,
    exam_type: 'JAMB',
    subject: twin.subject,
    subject_slug: subjectSlug,
    topic: twin.topic || 'Core Syllabus',
    subtopic: twin.subtopic || twin.topic || 'Core Syllabus',
    year,
    variant_type: twin.variant as QuestionVariantType,
    parent_question_id: twin.parent_question_id,
    section: twin.section || null,
    passage_group_id: twin.passage_group_id || null,
    image_url: twin.image_url || null,
    media_type: twin.media_type || 'none',
    media_payload: twin.media_payload || null,
    question: twin.question,
    option_a: twin.options.A,
    option_b: twin.options.B,
    option_c: twin.options.C,
    option_d: twin.options.D,
    answer: twin.answer,
    explanation: twin.explanation,
    explanation_short: twin.explanation_short || '',
    explanation_pidgin: twin.explanation_pidgin || '',
    difficulty: twin.difficulty,
    concepts: twin.concepts || [],
    source: twin.source || 'sabi_ai_twin_v1',
    status: 'published',
    confidence_score: twin.confidence_score,
    verified_by: twin.verified_by,
    content_hash:
      twin.content_hash || computeQuestionContentHash(twin.subject, twin.question, twin.options),
    appeared_years: twin.appeared_years || [year],
  };
}
