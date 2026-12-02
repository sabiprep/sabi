import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import {
  generateThreeTierTwinsForQuestion,
  verifiedTwinToSupabaseRow,
  type StudioQuestionInput,
  type TwinTier,
  type VerifiedTwinRecord,
} from '../server/ai/contentStudio';
import { getStudioGeminiModel, isGeminiStudioConfigured } from '../server/ai/geminiClient';

/**
 * SABI AI Content Studio — Resumable 3-Tier Twin Generator + Independent Solver-Verifier
 *
 * Walks the official envelope JSON files in:
 *   src/data/question-bank/<subject_slug>/<year>/original/questions.json
 *
 * Writes ONLY independently solver-verified twins (preserving exact folder envelope schema) into:
 *   src/data/question-bank/<subject_slug>/<year>/twin/twin1/questions.json (Easy / simple)
 *   src/data/question-bank/<subject_slug>/<year>/twin/twin2/questions.json (Medium)
 *   src/data/question-bank/<subject_slug>/<year>/twin/twin3/questions.json (Hard)
 *
 * Usage:
 *   Audit twin coverage (free, zero API calls):
 *     npm run questions:twins:audit
 *
 *   Generate 10 Mathematics questions' 3-tier twins (30 twins max):
 *     npx tsx scripts/generate-twins-ai.ts --subject=mathematics --limit=10
 *
 *   Generate & immediately push verified twins to Supabase:
 *     npx tsx scripts/generate-twins-ai.ts --subject=mathematics --year=2024 --limit=20 --sync-supabase
 */

const QUESTION_BANK_DIR = path.resolve(process.cwd(), 'src/data/question-bank');
const TIERS: TwinTier[] = ['twin1', 'twin2', 'twin3'];
const TIER_ENVELOPE_ID: Record<TwinTier, string> = {
  twin1: 'simple',
  twin2: 'medium',
  twin3: 'hard',
};

interface QuestionBankEnvelope {
  id: string;
  variant: string;
  subject: string;
  subject_slug: string;
  year: number;
  total_questions: number;
  questions: any[];
}

interface CliOptions {
  subjectFilter: string | null;
  yearFilter: number | null;
  limit: number;
  dryRun: boolean;
  syncSupabase: boolean;
  delayMs: number;
}

function parseCliArgs(argv: string[]): CliOptions {
  let subjectFilter: string | null = null;
  let yearFilter: number | null = null;
  let limit = 10;
  let dryRun = false;
  let syncSupabase = false;
  let delayMs = 350;

  for (const arg of argv) {
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--sync-supabase') syncSupabase = true;
    else if (arg.startsWith('--subject=')) subjectFilter = arg.slice('--subject='.length).trim().toLowerCase();
    else if (arg.startsWith('--year=')) {
      const y = Number(arg.slice('--year='.length).trim());
      if (Number.isInteger(y)) yearFilter = y;
    } else if (arg.startsWith('--limit=')) {
      const n = Number(arg.slice('--limit='.length).trim());
      if (Number.isInteger(n) && n > 0) limit = n;
    } else if (arg.startsWith('--delay=')) {
      const ms = Number(arg.slice('--delay='.length).trim());
      if (Number.isFinite(ms) && ms >= 0) delayMs = ms;
    }
  }

  return { subjectFilter, yearFilter, limit, dryRun, syncSupabase, delayMs };
}

function readEnvelope(
  filePath: string,
  defaults: { id: string; variant: string; subject: string; subject_slug: string; year: number }
): QuestionBankEnvelope {
  if (!fs.existsSync(filePath)) {
    return { ...defaults, total_questions: 0, questions: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    if (Array.isArray(parsed)) {
      return { ...defaults, total_questions: parsed.length, questions: parsed };
    }
    const questions = Array.isArray(parsed?.questions) ? parsed.questions : [];
    return {
      id: String(parsed?.id || defaults.id),
      variant: String(parsed?.variant || defaults.variant),
      subject: String(parsed?.subject || defaults.subject),
      subject_slug: String(parsed?.subject_slug || defaults.subject_slug),
      year: typeof parsed?.year === 'number' ? parsed.year : defaults.year,
      total_questions: questions.length,
      questions,
    };
  } catch {
    return { ...defaults, total_questions: 0, questions: [] };
  }
}

function writeEnvelope(filePath: string, envelope: QuestionBankEnvelope): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const payload: QuestionBankEnvelope = {
    ...envelope,
    total_questions: envelope.questions.length,
  };
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf-8');
}

function toStudioInput(raw: any, envelopeSubject: string, year: number): StudioQuestionInput | null {
  const id = String(raw?.question_id || raw?.id || '').trim();
  const question = String(raw?.question || '').trim();
  const opts = raw?.options;
  const answer = String(raw?.answer || '').trim().toUpperCase();
  if (
    !id ||
    !question ||
    !opts?.A ||
    !opts?.B ||
    !opts?.C ||
    !opts?.D ||
    (answer !== 'A' && answer !== 'B' && answer !== 'C' && answer !== 'D')
  ) {
    return null;
  }

  return {
    id,
    subject: String(raw.subject || envelopeSubject),
    topic: String(raw.topic || 'Core Syllabus'),
    subtopic: String(raw.subtopic || raw.topic || 'Core Syllabus'),
    year: typeof raw.year === 'number' ? raw.year : year,
    section: typeof raw.section === 'string' && raw.section.trim() ? raw.section.trim() : null,
    passage_group_id: raw.passage_group_id || null,
    image_url: raw.image_url || null,
    media_type: raw.media_type || 'none',
    media_payload: raw.media_payload || null,
    question,
    options: {
      A: String(opts.A),
      B: String(opts.B),
      C: String(opts.C),
      D: String(opts.D),
    },
    answer,
    explanation: String(raw.explanation || ''),
    explanation_short: String(raw.explanation_short || ''),
    explanation_pidgin: String(raw.explanation_pidgin || ''),
    difficulty: raw.difficulty || 'medium',
    concepts: Array.isArray(raw.concepts) ? raw.concepts : undefined,
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function run() {
  const opts = parseCliArgs(process.argv.slice(2));
  console.log('\n[SABI Stage 4] AI 3-Tier Twin Generator + Independent Solver-Verifier');
  console.log(
    `[SABI Stage 4] Mode: ${opts.dryRun ? 'DRY RUN (audit only)' : 'LIVE GENERATION'} | Model: ${getStudioGeminiModel()} | Limit: ${opts.limit}`
  );

  if (!opts.dryRun && !isGeminiStudioConfigured()) {
    console.error(
      '\n[SABI Stage 4] Missing GEMINI_API_KEY! Add GEMINI_API_KEY=... to your local .env file and re-run.'
    );
    process.exit(1);
  }

  const supabase =
    opts.syncSupabase && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
      ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;

  if (opts.syncSupabase && !supabase) {
    console.warn(
      '[SABI Stage 4] --sync-supabase requested, but SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing. Writing locally only.'
    );
  }

  const subjects = fs
    .readdirSync(QUESTION_BANK_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((slug) => !opts.subjectFilter || slug.toLowerCase() === opts.subjectFilter)
    .sort();

  let totalOriginalsScanned = 0;
  let totalAlreadyCovered = 0;
  let totalPendingOriginals = 0;
  let processedOriginals = 0;
  let totalVerifiedWritten = 0;
  let totalRejected = 0;

  for (const subjectSlug of subjects) {
    const subjectDir = path.join(QUESTION_BANK_DIR, subjectSlug);
    const yearDirs = fs
      .readdirSync(subjectDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d{4}$/.test(d.name))
      .map((d) => Number(d.name))
      .filter((y) => !opts.yearFilter || y === opts.yearFilter)
      .sort((a, b) => b - a);

    for (const year of yearDirs) {
      const yearDir = path.join(subjectDir, String(year));
      const origFile = path.join(yearDir, 'original', 'questions.json');
      if (!fs.existsSync(origFile)) continue;

      const origEnv = readEnvelope(origFile, {
        id: 'original',
        variant: 'original',
        subject: subjectSlug,
        subject_slug: subjectSlug,
        year,
      });
      if (origEnv.questions.length === 0) continue;

      const twinFiles: Record<TwinTier, string> = {
        twin1: path.join(yearDir, 'twin', 'twin1', 'questions.json'),
        twin2: path.join(yearDir, 'twin', 'twin2', 'questions.json'),
        twin3: path.join(yearDir, 'twin', 'twin3', 'questions.json'),
      };

      const twinEnvelopes: Record<TwinTier, QuestionBankEnvelope> = {
        twin1: readEnvelope(twinFiles.twin1, {
          id: TIER_ENVELOPE_ID.twin1,
          variant: 'twin1',
          subject: origEnv.subject,
          subject_slug: origEnv.subject_slug,
          year,
        }),
        twin2: readEnvelope(twinFiles.twin2, {
          id: TIER_ENVELOPE_ID.twin2,
          variant: 'twin2',
          subject: origEnv.subject,
          subject_slug: origEnv.subject_slug,
          year,
        }),
        twin3: readEnvelope(twinFiles.twin3, {
          id: TIER_ENVELOPE_ID.twin3,
          variant: 'twin3',
          subject: origEnv.subject,
          subject_slug: origEnv.subject_slug,
          year,
        }),
      };

      const existingParentSets: Record<TwinTier, Set<string>> = {
        twin1: new Set(
          twinEnvelopes.twin1.questions.map((q) =>
            String(q.parent_question_id || q.question_id || q.id)
          )
        ),
        twin2: new Set(
          twinEnvelopes.twin2.questions.map((q) =>
            String(q.parent_question_id || q.question_id || q.id)
          )
        ),
        twin3: new Set(
          twinEnvelopes.twin3.questions.map((q) =>
            String(q.parent_question_id || q.question_id || q.id)
          )
        ),
      };

      let folderDirty = false;
      const folderSupabaseBatch: ReturnType<typeof verifiedTwinToSupabaseRow>[] = [];

      for (const rawOrig of origEnv.questions) {
        const parsed = toStudioInput(rawOrig, origEnv.subject, year);
        if (!parsed) continue;
        totalOriginalsScanned += 1;

        const missingTiers = TIERS.filter(
          (tier) =>
            !existingParentSets[tier].has(parsed.id) &&
            !existingParentSets[tier].has(`${parsed.id}-${tier}`)
        );

        if (missingTiers.length === 0) {
          totalAlreadyCovered += 1;
          continue;
        }

        totalPendingOriginals += 1;
        if (opts.dryRun) continue;
        if (processedOriginals >= opts.limit) break;

        processedOriginals += 1;
        console.log(
          `  -> [${processedOriginals}/${opts.limit}] ${subjectSlug}/${year} (${parsed.id}) — generating ${missingTiers.join(', ')}...`
        );

        try {
          const result = await generateThreeTierTwinsForQuestion(parsed, {
            tiers: missingTiers,
          });

          for (const twin of result.verifiedTwins as VerifiedTwinRecord[]) {
            const folderItem = {
              question_id: twin.id,
              id: twin.id,
              parent_question_id: twin.parent_question_id,
              variant: twin.variant,
              difficulty_id: TIER_ENVELOPE_ID[twin.variant],
              difficulty: twin.difficulty,
              subject: twin.subject,
              year: twin.year,
              topic: twin.topic,
              subtopic: twin.subtopic,
              section: twin.section || null,
              passage_group_id: twin.passage_group_id || null,
              image_url: twin.image_url || null,
              media_type: twin.media_type || 'none',
              media_payload: twin.media_payload || null,
              question: twin.question,
              options: twin.options,
              answer: twin.answer,
              explanation: twin.explanation,
              explanation_short: twin.explanation_short,
              explanation_pidgin: twin.explanation_pidgin,
              content_hash: twin.content_hash,
              confidence_score: twin.confidence_score,
              verified_by: twin.verified_by,
              source: twin.source,
            };
            twinEnvelopes[twin.variant].questions.push(folderItem);
            existingParentSets[twin.variant].add(parsed.id);
            folderSupabaseBatch.push(verifiedTwinToSupabaseRow(twin));
            folderDirty = true;
            totalVerifiedWritten += 1;
          }

          for (const rej of result.rejectedTwins) {
            totalRejected += 1;
            console.warn(`     [QUARANTINED ${rej.variant}] ${rej.reason}`);
          }
        } catch (err: any) {
          console.error(`     [ERROR ${parsed.id}] ${err?.message || err}`);
        }

        if (opts.delayMs > 0) {
          await sleep(opts.delayMs);
        }
      }

      if (folderDirty && !opts.dryRun) {
        for (const tier of TIERS) {
          writeEnvelope(twinFiles[tier], twinEnvelopes[tier]);
        }
        if (supabase && folderSupabaseBatch.length > 0) {
          const { error } = await supabase
            .from('question_bank')
            .upsert(folderSupabaseBatch, { onConflict: 'id' });
          if (error) {
            console.error(
              `  [Supabase Sync Warning] ${subjectSlug}/${year}: ${error.message}`
            );
          } else {
            console.log(
              `  [Supabase Synced] Upserted ${folderSupabaseBatch.length} verified twins for ${subjectSlug}/${year}`
            );
          }
        }
      }

      if (!opts.dryRun && processedOriginals >= opts.limit) break;
    }

    if (!opts.dryRun && processedOriginals >= opts.limit) break;
  }

  console.log('\n[SABI Stage 4] Twin Generation Summary:');
  console.log(`  Originals scanned:        ${totalOriginalsScanned}`);
  console.log(`  Already have all 3 twins: ${totalAlreadyCovered}`);
  console.log(`  Originals pending twins:  ${totalPendingOriginals}`);
  if (!opts.dryRun) {
    console.log(`  Originals processed now:  ${processedOriginals}`);
    console.log(`  Verified twins saved:     ${totalVerifiedWritten}`);
    console.log(`  Rejected/quarantined:     ${totalRejected}`);
    console.log('\nNext step: Run `npm run questions:index` and `npm run questions:sync` to publish your new twins!');
  }
}

run().catch((err) => {
  console.error('[SABI Stage 4] Fatal error:', err?.message || err);
  process.exit(1);
});
