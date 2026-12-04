import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  auditQuestionForMathOrMediaRepair,
  normalizeMathAndLatex,
  sanitizeMediaPayload,
  stripDuplicateSectionPrefix,
  type AnswerLetter,
} from '../server/ai/contentStudio';
import { extractInlineMarkdownTable } from '../src/components/common/QuestionContentRenderer';
import type { QuestionMediaPayload, QuestionMediaType } from '../src/types';

/**
 * SABI JAMB Physical Past-Paper Book JSON Validator & Importer
 *
 * Allows importing AI-extracted or manually formatted JAMB past-paper questions
 * from physical books directly into the structured question bank:
 *   src/data/question-bank/<subject_slug>/<year>/original/questions.json
 *   + auto-initializes twin1/twin2/twin3 folders if not yet present.
 *
 * Usage:
 *   Validate & import book JSON file:
 *     npm run questions:import-book -- --file=path/to/extracted-agric-2021.json
 *
 *   Dry-run validation only (no disk writes):
 *     npm run questions:import-book -- --file=path/to/extracted.json --dry-run
 *
 *   Print the AI book extraction prompt & JSON template:
 *     npm run questions:import-book -- --template
 */

export interface BookSubjectConfig {
  displayName: string;
  code: string;
  canonicalSlug: string;
}

export const BOOK_SUBJECT_REGISTRY: Record<string, BookSubjectConfig> = {
  'english-language': {
    displayName: 'English Language',
    code: 'ENG',
    canonicalSlug: 'english-language',
  },
  english: {
    displayName: 'English Language',
    code: 'ENG',
    canonicalSlug: 'english-language',
  },
  mathematics: {
    displayName: 'Mathematics',
    code: 'MTH',
    canonicalSlug: 'mathematics',
  },
  maths: {
    displayName: 'Mathematics',
    code: 'MTH',
    canonicalSlug: 'mathematics',
  },
  physics: {
    displayName: 'Physics',
    code: 'PHY',
    canonicalSlug: 'physics',
  },
  chemistry: {
    displayName: 'Chemistry',
    code: 'CHM',
    canonicalSlug: 'chemistry',
  },
  biology: {
    displayName: 'Biology',
    code: 'BIO',
    canonicalSlug: 'biology',
  },
  economics: {
    displayName: 'Economics',
    code: 'ECO',
    canonicalSlug: 'economics',
  },
  government: {
    displayName: 'Government',
    code: 'GOV',
    canonicalSlug: 'government',
  },
  accounting: {
    displayName: 'Financial Accounting',
    code: 'ACC',
    canonicalSlug: 'accounting',
  },
  'financial-accounting': {
    displayName: 'Financial Accounting',
    code: 'ACC',
    canonicalSlug: 'accounting',
  },
  commerce: {
    displayName: 'Commerce',
    code: 'COM',
    canonicalSlug: 'commerce',
  },
  'literature-in-english': {
    displayName: 'Literature-in-English',
    code: 'LIT',
    canonicalSlug: 'literature-in-english',
  },
  literature: {
    displayName: 'Literature-in-English',
    code: 'LIT',
    canonicalSlug: 'literature-in-english',
  },
  'christian-religious-studies': {
    displayName: 'Christian Religious Studies',
    code: 'CRS',
    canonicalSlug: 'christian-religious-studies',
  },
  crs: {
    displayName: 'Christian Religious Studies',
    code: 'CRS',
    canonicalSlug: 'christian-religious-studies',
  },
  crk: {
    displayName: 'Christian Religious Studies',
    code: 'CRS',
    canonicalSlug: 'christian-religious-studies',
  },
  'islamic-religious-studies': {
    displayName: 'Islamic Religious Studies',
    code: 'IRS',
    canonicalSlug: 'islamic-religious-studies',
  },
  irs: {
    displayName: 'Islamic Religious Studies',
    code: 'IRS',
    canonicalSlug: 'islamic-religious-studies',
  },
  irk: {
    displayName: 'Islamic Religious Studies',
    code: 'IRS',
    canonicalSlug: 'islamic-religious-studies',
  },
  geography: {
    displayName: 'Geography',
    code: 'GEO',
    canonicalSlug: 'geography',
  },
  'agricultural-science': {
    displayName: 'Agricultural Science',
    code: 'AGR',
    canonicalSlug: 'agricultural-science',
  },
  agric: {
    displayName: 'Agricultural Science',
    code: 'AGR',
    canonicalSlug: 'agricultural-science',
  },
};

export interface RawBookQuestionInput {
  question_number?: number;
  question_id?: string;
  topic?: string;
  subtopic?: string;
  section?: string | null;
  passage?: string | null;
  image_url?: string | null;
  media_type?: QuestionMediaType;
  media_payload?: QuestionMediaPayload | null;
  question?: string;
  options?: {
    A?: string;
    B?: string;
    C?: string;
    D?: string;
    a?: string;
    b?: string;
    c?: string;
    d?: string;
  };
  option_a?: string;
  option_b?: string;
  option_c?: string;
  option_d?: string;
  answer?: string;
  explanation?: string;
  explanation_short?: string;
  explanation_pidgin?: string;
}

export interface RawBookImportPayload {
  subject?: string;
  subject_slug?: string;
  year?: number;
  questions?: RawBookQuestionInput[];
}

export interface NormalizedBookQuestionRecord {
  question_number: number;
  question_id: string;
  canonical_id: string;
  difficulty_id: 'original';
  subject: string;
  year: number;
  topic: string;
  subtopic: string;
  section: string | null;
  image_url: string | null;
  media_type?: QuestionMediaType;
  media_payload?: QuestionMediaPayload | null;
  question: string;
  options: Record<AnswerLetter, string>;
  answer: AnswerLetter;
  explanation: string;
  explanation_short: string;
  explanation_pidgin: string;
}

export interface BookValidationResult {
  ok: boolean;
  subjectMeta: BookSubjectConfig | null;
  year: number | null;
  validQuestions: NormalizedBookQuestionRecord[];
  rejectedQuestions: Array<{ index: number; questionNumber: number; reason: string }>;
  auditWarnings: Array<{ questionId: string; reasons: string[] }>;
}

export function resolveBookSubjectMeta(subjectOrSlug?: string | null): BookSubjectConfig | null {
  if (!subjectOrSlug) return null;
  const key = String(subjectOrSlug)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
  if (BOOK_SUBJECT_REGISTRY[key]) return BOOK_SUBJECT_REGISTRY[key];

  for (const cfg of Object.values(BOOK_SUBJECT_REGISTRY)) {
    if (cfg.displayName.toLowerCase() === String(subjectOrSlug).trim().toLowerCase()) {
      return cfg;
    }
  }
  return null;
}

/**
 * Validates and normalizes a raw JSON payload extracted from a physical JAMB past-paper book.
 */
export function validateAndNormalizeBookPayload(
  rawPayload: RawBookImportPayload | RawBookQuestionInput[],
  overrides?: { subject?: string; year?: number }
): BookValidationResult {
  const isArray = Array.isArray(rawPayload);
  const rawQuestions = isArray
    ? rawPayload
    : Array.isArray(rawPayload?.questions)
    ? rawPayload.questions
    : [];

  const subjectInput =
    overrides?.subject ||
    (!isArray ? rawPayload?.subject_slug || rawPayload?.subject : undefined);
  const subjectMeta = resolveBookSubjectMeta(subjectInput);

  const yearInput = overrides?.year ?? (!isArray ? Number(rawPayload?.year) : NaN);
  const year =
    Number.isInteger(yearInput) && yearInput >= 1978 && yearInput <= 2035 ? yearInput : null;

  if (!subjectMeta || !year) {
    return {
      ok: false,
      subjectMeta,
      year,
      validQuestions: [],
      rejectedQuestions: [
        {
          index: 0,
          questionNumber: 0,
          reason: !subjectMeta
            ? `Unrecognized JAMB subject "${subjectInput || ''}". Use one of the 14 official JAMB subjects.`
            : `Invalid or missing exam year "${yearInput}". Provide a valid 4-digit JAMB year (1978–2035).`,
        },
      ],
      auditWarnings: [],
    };
  }

  const validQuestions: NormalizedBookQuestionRecord[] = [];
  const rejectedQuestions: Array<{ index: number; questionNumber: number; reason: string }> = [];
  const auditWarnings: Array<{ questionId: string; reasons: string[] }> = [];

  for (let i = 0; i < rawQuestions.length; i += 1) {
    const item = rawQuestions[i] || {};
    const qNum =
      typeof item.question_number === 'number' && item.question_number > 0
        ? item.question_number
        : i + 1;

    const rawSection = item.section || item.passage || null;
    const cleanSection =
      rawSection && String(rawSection).trim()
        ? normalizeMathAndLatex(String(rawSection))
        : null;

    const rawQuestionText = String(item.question || '').trim();
    const strippedQuestion = stripDuplicateSectionPrefix(rawQuestionText, cleanSection);
    const { cleanedText: finalStem, inlineTable } = extractInlineMarkdownTable(strippedQuestion);

    if (!finalStem || finalStem.length < 3) {
      rejectedQuestions.push({
        index: i,
        questionNumber: qNum,
        reason: 'Question text is missing or too short.',
      });
      continue;
    }

    const optA = normalizeMathAndLatex(
      String(item.options?.A ?? item.options?.a ?? item.option_a ?? '')
    );
    const optB = normalizeMathAndLatex(
      String(item.options?.B ?? item.options?.b ?? item.option_b ?? '')
    );
    const optC = normalizeMathAndLatex(
      String(item.options?.C ?? item.options?.c ?? item.option_c ?? '')
    );
    const optD = normalizeMathAndLatex(
      String(item.options?.D ?? item.options?.d ?? item.option_d ?? '')
    );

    if (!optA || !optB || !optC || !optD) {
      rejectedQuestions.push({
        index: i,
        questionNumber: qNum,
        reason: 'One or more options (A, B, C, D) are empty.',
      });
      continue;
    }

    const rawAnswer = String(item.answer || '')
      .trim()
      .toUpperCase();
    if (rawAnswer !== 'A' && rawAnswer !== 'B' && rawAnswer !== 'C' && rawAnswer !== 'D') {
      rejectedQuestions.push({
        index: i,
        questionNumber: qNum,
        reason: `Invalid answer key "${item.answer || ''}" (must be A, B, C, or D).`,
      });
      continue;
    }

    const answer: AnswerLetter = rawAnswer;
    const options: Record<AnswerLetter, string> = {
      A: optA,
      B: optB,
      C: optC,
      D: optD,
    };

    const padNum = String(qNum).padStart(2, '0');
    const canonicalId = `${subjectMeta.code}-${year}-Q${padNum}`;
    const questionId = `${subjectMeta.code}-${year}-ORIG-Q${padNum}`;

    const topic = normalizeMathAndLatex(String(item.topic || 'Core Syllabus')) || 'Core Syllabus';
    const subtopic =
      normalizeMathAndLatex(String(item.subtopic || topic)) || 'UTME Objective';

    const correctOptionText = options[answer];
    const explanation =
      normalizeMathAndLatex(String(item.explanation || '')) ||
      `Official JAMB ${year} ${subjectMeta.displayName} Question ${qNum} (${topic} — ${subtopic}). Verified answer: Option ${answer} (${correctOptionText}).`;
    const explanationShort =
      normalizeMathAndLatex(String(item.explanation_short || '')) ||
      `Correct Option: ${answer} (${correctOptionText}) · Topic: ${topic}.`;
    const explanationPidgin =
      normalizeMathAndLatex(String(item.explanation_pidgin || '')) ||
      `For dis JAMB ${year} ${subjectMeta.displayName} question under ${topic}, de correct answer na Option ${answer} (${correctOptionText}).`;

    const requestedMediaPayload: QuestionMediaPayload | null =
      item.media_payload || (inlineTable ? { table: inlineTable } : null);
    const requestedMediaType: QuestionMediaType | undefined =
      item.media_type || (inlineTable ? 'table' : undefined);
    const sanitizedMedia = sanitizeMediaPayload(requestedMediaType, requestedMediaPayload);

    const record: NormalizedBookQuestionRecord = {
      question_number: qNum,
      question_id: questionId,
      canonical_id: canonicalId,
      difficulty_id: 'original',
      subject: subjectMeta.displayName,
      year,
      topic,
      subtopic,
      section: cleanSection,
      image_url: item.image_url ? String(item.image_url).trim() : null,
      ...(sanitizedMedia.mediaType !== 'none'
        ? {
            media_type: sanitizedMedia.mediaType,
            media_payload: sanitizedMedia.mediaPayload,
          }
        : {}),
      question: finalStem,
      options,
      answer,
      explanation,
      explanation_short: explanationShort,
      explanation_pidgin: explanationPidgin,
    };

    const audit = auditQuestionForMathOrMediaRepair({
      id: record.question_id,
      subject: record.subject,
      topic: record.topic,
      subtopic: record.subtopic,
      year: record.year,
      section: record.section,
      image_url: record.image_url,
      media_type: record.media_type,
      media_payload: record.media_payload,
      question: record.question,
      options: record.options,
      answer: record.answer,
      explanation: record.explanation,
      explanation_short: record.explanation_short,
      explanation_pidgin: record.explanation_pidgin,
    });

    if (audit.reasons.length > 0) {
      auditWarnings.push({
        questionId: record.question_id,
        reasons: audit.reasons,
      });
    }

    validQuestions.push(record);
  }

  return {
    ok: validQuestions.length > 0 && rejectedQuestions.length === 0,
    subjectMeta,
    year,
    validQuestions,
    rejectedQuestions,
    auditWarnings,
  };
}

/**
 * Merges validated book questions into `src/data/question-bank/<subject_slug>/<year>/original/questions.json`
 * and ensures twin1/twin2/twin3 envelopes exist.
 */
export function writeBookQuestionsToBank(
  validation: BookValidationResult,
  options?: { rootDir?: string; replaceExistingYear?: boolean }
): {
  originalFilePath: string;
  totalQuestionsInYear: number;
  addedCount: number;
  updatedCount: number;
} {
  if (!validation.subjectMeta || !validation.year || validation.validQuestions.length === 0) {
    throw new Error('Cannot write book questions: validation has no valid questions or subject/year.');
  }

  const rootDir = options?.rootDir || path.resolve(process.cwd(), 'src/data/question-bank');
  const { canonicalSlug, displayName } = validation.subjectMeta;
  const year = validation.year;

  const yearDir = path.join(rootDir, canonicalSlug, String(year));
  const origDir = path.join(yearDir, 'original');
  const origFile = path.join(origDir, 'questions.json');
  fs.mkdirSync(origDir, { recursive: true });

  let existingQuestions: NormalizedBookQuestionRecord[] = [];
  if (!options?.replaceExistingYear && fs.existsSync(origFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(origFile, 'utf-8'));
      if (Array.isArray(parsed?.questions)) {
        existingQuestions = parsed.questions;
      }
    } catch {
      existingQuestions = [];
    }
  }

  const byQuestionNumber = new Map<number, NormalizedBookQuestionRecord>();
  for (const q of existingQuestions) {
    byQuestionNumber.set(Number(q.question_number), q);
  }

  let addedCount = 0;
  let updatedCount = 0;
  for (const incoming of validation.validQuestions) {
    if (byQuestionNumber.has(incoming.question_number)) {
      updatedCount += 1;
    } else {
      addedCount += 1;
    }
    byQuestionNumber.set(incoming.question_number, incoming);
  }

  const mergedQuestions = Array.from(byQuestionNumber.values()).sort(
    (a, b) => a.question_number - b.question_number
  );

  const origEnvelope = {
    id: 'original',
    variant: 'original',
    subject: displayName,
    subject_slug: canonicalSlug,
    year,
    total_questions: mergedQuestions.length,
    questions: mergedQuestions,
  };
  fs.writeFileSync(origFile, `${JSON.stringify(origEnvelope, null, 2)}\n`, 'utf-8');

  // Ensure twin1/twin2/twin3 envelopes exist
  const twinConfigs = [
    { relDir: path.join('twin', 'twin1'), id: 'simple', variant: 'twin1' },
    { relDir: path.join('twin', 'twin2'), id: 'medium', variant: 'twin2' },
    { relDir: path.join('twin', 'twin3'), id: 'hard', variant: 'twin3' },
  ] as const;

  for (const cfg of twinConfigs) {
    const targetDir = path.join(yearDir, cfg.relDir);
    fs.mkdirSync(targetDir, { recursive: true });
    const targetFile = path.join(targetDir, 'questions.json');
    if (!fs.existsSync(targetFile)) {
      const twinEnvelope = {
        id: cfg.id,
        variant: cfg.variant,
        subject: displayName,
        subject_slug: canonicalSlug,
        year,
        total_questions: 0,
        questions: [],
      };
      fs.writeFileSync(targetFile, `${JSON.stringify(twinEnvelope, null, 2)}\n`, 'utf-8');
    }
  }

  return {
    originalFilePath: origFile,
    totalQuestionsInYear: mergedQuestions.length,
    addedCount,
    updatedCount,
  };
}

export function getBookExtractionPromptAndTemplate(): string {
  return `====================================================================
SABI JAMB PHYSICAL BOOK -> PURE JSON EXTRACTION PROMPT & TEMPLATE
====================================================================
Copy and paste this prompt when scanning/photographing physical JAMB
past-paper pages with an AI vision model:

PROMPT TO USE:
--------------
Extract every JAMB UTME question on these pages into a single pure JSON object matching the exact schema below.
Rules:
1. Wrap all mathematical expressions, fractions, indices, surds, and chemical formulas in inline KaTeX ($...$).
2. Do NOT include any HTML tags (<br>, <sup>, <i>, etc.).
3. If a group of questions shares a comprehension passage or instruction, put that passage/instruction inside "section" on each of those questions, and DO NOT repeat it inside "question".
4. If a question includes a table, provide it inside "media_type": "table" and "media_payload": { "table": { "headers": [...], "rows": [[...]] } }.
5. Include a clear English "explanation", a 1-sentence "explanation_short", and a warm Nigerian Pidgin "explanation_pidgin".

JSON TEMPLATE:
--------------
{
  "subject": "Agricultural Science",
  "subject_slug": "agricultural-science",
  "year": 2021,
  "questions": [
    {
      "question_number": 1,
      "topic": "Soil Science",
      "subtopic": "Soil Conservation",
      "section": null,
      "question": "Which farming practice is most effective for preventing sheet erosion on a gentle slope?",
      "options": {
        "A": "Contour ridging",
        "B": "Bush burning",
        "C": "Clean clearing",
        "D": "Overgrazing"
      },
      "answer": "A",
      "explanation": "Contour ridging across a slope slows surface runoff and traps soil particles, preventing sheet erosion.",
      "explanation_short": "Contour ridging slows runoff and prevents sheet erosion.",
      "explanation_pidgin": "When farmer make ridge cross de slope (contour ridging), rain water no fit wash de top soil commot easily."
    }
  ]
}
====================================================================`;
}

function runCli() {
  const args = process.argv.slice(2);
  if (args.includes('--template') || args.includes('--help') || args.length === 0) {
    console.log(getBookExtractionPromptAndTemplate());
    return;
  }

  const fileArg = args.find((a) => a.startsWith('--file='))?.slice('--file='.length).trim();
  const subjectOverride = args
    .find((a) => a.startsWith('--subject='))
    ?.slice('--subject='.length)
    .trim();
  const yearArg = args.find((a) => a.startsWith('--year='))?.slice('--year='.length).trim();
  const yearOverride = yearArg ? Number(yearArg) : undefined;
  const dryRun = args.includes('--dry-run');
  const replaceExistingYear = args.includes('--replace');

  if (!fileArg) {
    console.error('Error: Missing --file=path/to/questions.json argument.');
    process.exit(1);
  }

  const resolvedFile = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(resolvedFile)) {
    console.error(`Error: File not found at ${resolvedFile}`);
    process.exit(1);
  }

  const rawJson = JSON.parse(fs.readFileSync(resolvedFile, 'utf-8'));
  const validation = validateAndNormalizeBookPayload(rawJson, {
    subject: subjectOverride,
    year: yearOverride,
  });

  console.log('\n[SABI Book Importer] Validation Report:');
  console.log(`  Subject:            ${validation.subjectMeta?.displayName || 'INVALID'}`);
  console.log(`  Year:               ${validation.year || 'INVALID'}`);
  console.log(`  Valid Questions:    ${validation.validQuestions.length}`);
  console.log(`  Rejected Questions: ${validation.rejectedQuestions.length}`);
  console.log(`  Audit Warnings:     ${validation.auditWarnings.length}`);

  if (validation.rejectedQuestions.length > 0) {
    console.error('\n[SABI Book Importer] Rejected items:');
    for (const r of validation.rejectedQuestions) {
      console.error(`  - Q${r.questionNumber} (index ${r.index}): ${r.reason}`);
    }
    process.exit(1);
  }

  if (dryRun) {
    console.log('\n[SABI Book Importer] Dry run succeeded. Zero files written.');
    return;
  }

  const writeRes = writeBookQuestionsToBank(validation, { replaceExistingYear });
  console.log(
    `\n[SABI Book Importer] Wrote ${writeRes.totalQuestionsInYear} questions (${writeRes.addedCount} added, ${writeRes.updatedCount} updated) to ${path.relative(process.cwd(), writeRes.originalFilePath)}`
  );
  console.log('Now run `npm run questions:index` to refresh the lazy subject packs.');
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  runCli();
}
