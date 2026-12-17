import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import {
  buildAppearedYearsIndex,
  computePassageGroupId,
  computeQuestionContentHash,
  inferQuestionMediaType,
  isQuestionMissingRequiredMedia,
  toSubjectSlug,
} from '../src/utils/questionFingerprinting';
import type { QuestionVariantType } from '../src/types';

/**
 * SABI Question Bank v2 — Ordered Local Folder -> Supabase Idempotent Sync Pipeline
 *
 * Walks:
 *   src/data/question-bank/<subject_slug>/<year>/original/questions.json
 *   src/data/question-bank/<subject_slug>/<year>/twin/twin1/questions.json (easy)
 *   src/data/question-bank/<subject_slug>/<year>/twin/twin2/questions.json (medium)
 *   src/data/question-bank/<subject_slug>/<year>/twin/twin3/questions.json (hard)
 *
 * Usage:
 *   Audit only (no DB writes):   npm run questions:audit
 *   Push all to Supabase:        npm run questions:sync
 *   Push single subject:         npx tsx scripts/sync-question-bank-supabase.ts --subject=mathematics
 *   Push single variant tier:    npx tsx scripts/sync-question-bank-supabase.ts --variant=twin1
 */

const QUESTION_BANK_DIR = path.resolve(process.cwd(), 'src/data/question-bank');
const BATCH_SIZE = 200;

const VARIANT_SUBPATHS: Array<{ variant: QuestionVariantType; relPath: string; difficulty: 'easy' | 'medium' | 'hard' }> = [
  { variant: 'original', relPath: path.join('original', 'questions.json'), difficulty: 'medium' },
  { variant: 'twin1', relPath: path.join('twin', 'twin1', 'questions.json'), difficulty: 'easy' },
  { variant: 'twin2', relPath: path.join('twin', 'twin2', 'questions.json'), difficulty: 'medium' },
  { variant: 'twin3', relPath: path.join('twin', 'twin3', 'questions.json'), difficulty: 'hard' },
];

export interface SupabaseQuestionBankRow {
  id: string;
  exam_type: string;
  subject: string;
  subject_slug: string;
  topic: string;
  subtopic: string;
  year: number;
  variant_type: QuestionVariantType;
  parent_question_id: string | null;
  section: string | null;
  passage_group_id: string | null;
  image_url: string | null;
  media_type: 'none' | 'image' | 'svg' | 'table' | 'chart';
  media_payload: Record<string, unknown> | null;
  question: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  answer: 'A' | 'B' | 'C' | 'D';
  explanation: string;
  explanation_short: string;
  explanation_pidgin: string;
  difficulty: 'easy' | 'medium' | 'hard';
  concepts: string[];
  source: string;
  status: 'published' | 'needs_media';
  confidence_score: number;
  verified_by: string;
  content_hash: string;
  appeared_years: number[];
}

export interface FolderSyncBuildSummary {
  rows: SupabaseQuestionBankRow[];
  stats: {
    filesScanned: number;
    byVariant: Record<QuestionVariantType, number>;
    publishedCount: number;
    needsMediaCount: number;
    passageGroupedCount: number;
    highYieldRepeatCount: number;
    skippedMalformedCount: number;
  };
}

function normalizeAnswer(raw: unknown): 'A' | 'B' | 'C' | 'D' | null {
  const letter = String(raw || '').trim().toUpperCase();
  if (letter === 'A' || letter === 'B' || letter === 'C' || letter === 'D') {
    return letter;
  }
  return null;
}

function isConfinedPath(candidatePath: string, baseDir: string): boolean {
  const resolved = path.resolve(candidatePath);
  return resolved.startsWith(baseDir + path.sep);
}

/**
 * Pure scanner that reads the ordered local question-bank folders, normalizes every item,
 * computes cross-year concept fingerprints (`content_hash` & `appeared_years`) and
 * comprehension `passage_group_id`s, and marks incomplete diagram-less items as `needs_media`.
 */
export function buildSupabaseRowsFromFolders(options?: {
  baseDir?: string;
  subjectFilter?: string;
  variantFilter?: QuestionVariantType;
}): FolderSyncBuildSummary {
  const baseDir = path.resolve(options?.baseDir || QUESTION_BANK_DIR);
  const subjectFilter = options?.subjectFilter?.trim().toLowerCase() || null;
  const variantFilter = options?.variantFilter || null;

  const stats: FolderSyncBuildSummary['stats'] = {
    filesScanned: 0,
    byVariant: { original: 0, twin1: 0, twin2: 0, twin3: 0 },
    publishedCount: 0,
    needsMediaCount: 0,
    passageGroupedCount: 0,
    highYieldRepeatCount: 0,
    skippedMalformedCount: 0,
  };

  if (!fs.existsSync(baseDir)) {
    return { rows: [], stats };
  }

  const subjects = fs
    .readdirSync(baseDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((slug) => !subjectFilter || slug.toLowerCase() === subjectFilter)
    .sort();

  const rawRows: SupabaseQuestionBankRow[] = [];
  const seenIds = new Set<string>();

  for (const subjectSlug of subjects) {
    const subjectDir = path.join(baseDir, subjectSlug);
    if (!isConfinedPath(subjectDir, baseDir)) continue;

    const years = fs
      .readdirSync(subjectDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d{4}$/.test(d.name))
      .map((d) => Number(d.name))
      .sort((a, b) => a - b);

    for (const year of years) {
      for (const spec of VARIANT_SUBPATHS) {
        if (variantFilter && spec.variant !== variantFilter) continue;

        const filePath = path.join(subjectDir, String(year), spec.relPath);
        if (!isConfinedPath(filePath, baseDir) || !fs.existsSync(filePath)) continue;

        let parsed: any;
        try {
          parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        } catch {
          stats.filesScanned += 1;
          stats.skippedMalformedCount += 1;
          continue;
        }

        const questions = Array.isArray(parsed?.questions) ? parsed.questions : [];
        if (questions.length === 0) continue;

        stats.filesScanned += 1;
        const envelopeSubject = String(parsed?.subject || subjectSlug).trim();
        const envelopeSlug = String(parsed?.subject_slug || toSubjectSlug(envelopeSubject)).trim();

        for (const item of questions) {
          const id = String(item?.question_id || item?.id || '').trim();
          const answer = normalizeAnswer(item?.answer);
          const stem = String(item?.question || '').trim();
          const optA = String(item?.options?.A ?? '').trim();
          const optB = String(item?.options?.B ?? '').trim();
          const optC = String(item?.options?.C ?? '').trim();
          const optD = String(item?.options?.D ?? '').trim();

          if (!id || !answer || !stem || !optA || !optB || !optC || !optD) {
            stats.skippedMalformedCount += 1;
            continue;
          }
          if (seenIds.has(id)) continue;
          seenIds.add(id);

          const subjectName = String(item?.subject || envelopeSubject).trim();
          const itemYear = Number(item?.year) || year;
          const topic = String(item?.topic || 'Core Syllabus').trim() || 'Core Syllabus';
          const subtopic = String(item?.subtopic || topic).trim() || topic;
          const section =
            typeof item?.section === 'string' && item.section.trim().length > 0
              ? item.section.trim()
              : null;
          const imageUrl =
            typeof item?.image_url === 'string' && item.image_url.trim().length > 0
              ? item.image_url.trim()
              : null;
          const mediaPayload =
            item?.media_payload && typeof item.media_payload === 'object'
              ? item.media_payload
              : null;
          const mediaType = inferQuestionMediaType({
            image_url: imageUrl,
            media_type: item?.media_type,
            media_payload: mediaPayload,
          });
          const passageGroupId =
            (typeof item?.passage_group_id === 'string' && item.passage_group_id.trim()) ||
            computePassageGroupId(envelopeSlug, itemYear, section);

          const missingMedia = isQuestionMissingRequiredMedia(stem, imageUrl, mediaPayload);
          const status: 'published' | 'needs_media' = missingMedia ? 'needs_media' : 'published';

          const contentHash =
            (typeof item?.content_hash === 'string' && item.content_hash.trim()) ||
            computeQuestionContentHash(subjectName, stem, {
              A: optA,
              B: optB,
              C: optC,
              D: optD,
            });

          const difficulty: 'easy' | 'medium' | 'hard' =
            spec.variant === 'twin1'
              ? 'easy'
              : spec.variant === 'twin3'
              ? 'hard'
              : item?.difficulty === 'easy' || item?.difficulty === 'hard'
              ? item.difficulty
              : 'medium';

          const explanationShort =
            String(item?.explanation_short || '').trim() ||
            `Option ${answer} is correct based on the official JAMB ${subjectName} syllabus.`;
          const explanationFull = String(item?.explanation || '').trim() || explanationShort;
          const explanationPidgin =
            String(item?.explanation_pidgin || '').trim() ||
            `Na Option ${answer} be the correct answer for dis ${subjectName} question.`;

          rawRows.push({
            id,
            exam_type: 'JAMB',
            subject: subjectName,
            subject_slug: envelopeSlug,
            topic,
            subtopic,
            year: itemYear,
            variant_type: spec.variant,
            parent_question_id:
              spec.variant === 'original'
                ? null
                : String(item?.parent_question_id || '').trim() || null,
            section,
            passage_group_id: passageGroupId,
            image_url: imageUrl,
            media_type: mediaType,
            media_payload: mediaPayload,
            question: stem,
            option_a: optA,
            option_b: optB,
            option_c: optC,
            option_d: optD,
            answer,
            explanation: explanationFull,
            explanation_short: explanationShort,
            explanation_pidgin: explanationPidgin,
            difficulty,
            concepts: Array.from(new Set([topic.toLowerCase(), subtopic.toLowerCase()])),
            source:
              spec.variant === 'original'
                ? `JAMB ${itemYear} Original`
                : `JAMB ${itemYear} Twin (${spec.variant.toUpperCase()})`,
            status,
            confidence_score: 1.0,
            verified_by: spec.variant === 'original' ? 'aloc-official' : 'sabi-ai-verified',
            content_hash: contentHash,
            appeared_years: [itemYear],
          });

          stats.byVariant[spec.variant] += 1;
          if (status === 'published') stats.publishedCount += 1;
          else stats.needsMediaCount += 1;
          if (passageGroupId) stats.passageGroupedCount += 1;
        }
      }
    }
  }

  // Second pass: Link cross-year concept repeats (`appeared_years`) among original questions
  const appearedMap = buildAppearedYearsIndex(
    rawRows
      .filter((r) => r.variant_type === 'original')
      .map((r) => ({ contentHash: r.content_hash, year: r.year }))
  );

  for (const row of rawRows) {
    const linkedYears = appearedMap.get(row.content_hash);
    if (linkedYears && linkedYears.length > 0) {
      row.appeared_years = linkedYears;
      if (linkedYears.length >= 2 && row.variant_type === 'original') {
        stats.highYieldRepeatCount += 1;
      }
    }
  }

  return { rows: rawRows, stats };
}

function parseCliArgs(argv: string[]) {
  let dryRun = false;
  let subjectFilter: string | undefined;
  let variantFilter: QuestionVariantType | undefined;

  for (const arg of argv) {
    if (arg === '--dry-run') dryRun = true;
    else if (arg.startsWith('--subject=')) subjectFilter = arg.slice('--subject='.length).trim();
    else if (arg.startsWith('--variant=')) {
      const val = arg.slice('--variant='.length).trim();
      if (val === 'original' || val === 'twin1' || val === 'twin2' || val === 'twin3') {
        variantFilter = val;
      }
    }
  }

  return { dryRun, subjectFilter, variantFilter };
}

export function normalizeSupabaseProjectUrl(raw: string | undefined): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/auth\/v1\/?$/i, '')
    .replace(/\/+$/, '');
  if (!cleaned) return '';

  try {
    const parsed = new URL(cleaned);
    // If someone pasted a Supabase Dashboard URL (https://supabase.com/dashboard/project/<ref>/...),
    // extract the project ref automatically into https://<ref>.supabase.co
    if (/^(www\.)?supabase\.com$/i.test(parsed.hostname)) {
      const match = parsed.pathname.match(/\/project\/([a-z0-9]{15,30})/i);
      if (match?.[1]) {
        return `https://${match[1]}.supabase.co`;
      }
      return '';
    }
    return parsed.origin;
  } catch {
    return cleaned;
  }
}

async function runCli() {
  const { dryRun, subjectFilter, variantFilter } = parseCliArgs(process.argv.slice(2));
  console.log('[SABI Question Sync] Scanning ordered local question bank...');

  const { rows, stats } = buildSupabaseRowsFromFolders({ subjectFilter, variantFilter });

  console.log(
    JSON.stringify(
      {
        mode: dryRun ? 'DRY_RUN_AUDIT' : 'LIVE_SUPABASE_UPSERT',
        filesScanned: stats.filesScanned,
        totalRowsPrepared: rows.length,
        byVariant: stats.byVariant,
        publishedCount: stats.publishedCount,
        needsMediaQuarantined: stats.needsMediaCount,
        passageGroupedQuestions: stats.passageGroupedCount,
        highYieldMultiYearRepeats: stats.highYieldRepeatCount,
        skippedMalformed: stats.skippedMalformedCount,
      },
      null,
      2
    )
  );

  if (dryRun) {
    console.log('[SABI Question Sync] Dry run complete. No database writes were made.');
    return;
  }

  const supabaseUrl = normalizeSupabaseProjectUrl(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  );
  const serviceRoleKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  )
    .trim()
    .replace(/^['"]+|['"]+$/g, '');

  if (!supabaseUrl || !/^https?:\/\/[^/]+$/i.test(supabaseUrl) || !serviceRoleKey) {
    console.error(
      '[SABI Question Sync] Missing or invalid SUPABASE_URL (expected https://<project-ref>.supabase.co with no /rest/v1 path) or SUPABASE_SERVICE_ROLE_KEY in .env.'
    );
    process.exit(1);
  }

  console.log(`[SABI Question Sync] Target Supabase host: ${supabaseUrl}`);

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Ensure a verified provenance source row exists when Phase 1.5 tables are active
  let verifiedSourceId: string | null = null;
  try {
    const { data: sourceRow } = await supabase
      .from('question_sources')
      .upsert(
        {
          source_key: 'sabi-curated-utme-bank',
          source_name: 'SABI Verified JAMB Past Question Bank',
          source_type: 'official_past_question',
          permitted_use: 'practice_display',
          verification_status: 'verified',
          checked_at: new Date().toISOString(),
        },
        { onConflict: 'source_key' }
      )
      .select('id')
      .maybeSingle();
    if (sourceRow?.id) verifiedSourceId = String(sourceRow.id);
  } catch {
    // Graceful fallback if question_sources table is not deployed in this environment
  }

  let upserted = 0;
  let supportsReviewMetadata = true;
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const rawBatch = rows.slice(i, i + BATCH_SIZE);
    const enrichedBatch = supportsReviewMetadata
      ? rawBatch.map((r) => ({
          ...r,
          review_status: r.status === 'published' ? 'approved' : 'needs_review',
          ...(verifiedSourceId ? { source_id: verifiedSourceId } : {}),
        }))
      : rawBatch;

    let { error } = await supabase
      .from('question_bank')
      .upsert(enrichedBatch, { onConflict: 'id' });

    if (error && /review_status|source_id|schema cache/i.test(error.message || '')) {
      supportsReviewMetadata = false;
      const retry = await supabase
        .from('question_bank')
        .upsert(rawBatch, { onConflict: 'id' });
      error = retry.error;
    }

    if (error) {
      console.error(
        `[SABI Question Sync] Upsert failed at batch ${i}-${i + rawBatch.length - 1}: ${error.message}`
      );
      process.exit(1);
    }
    upserted += rawBatch.length;
    console.log(`[SABI Question Sync] Upserted ${upserted}/${rows.length} questions...`);
  }

  console.log(`[SABI Question Sync] Success! ${upserted} questions synced idempotently to Supabase.`);
}

// Execute CLI only when invoked directly (not when imported by Vitest)
const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.includes('sync-question-bank-supabase');

if (isDirectExecution) {
  runCli().catch((err) => {
    console.error('[SABI Question Sync] Fatal error:', err?.message || err);
    process.exit(1);
  });
}
