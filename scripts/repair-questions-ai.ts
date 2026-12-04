import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import {
  auditQuestionForMathOrMediaRepair,
  normalizeMathAndLatex,
  repairQuestionMathAndMedia,
  stripDuplicateSectionPrefix,
  type StudioQuestionInput,
} from '../server/ai/contentStudio';
import { getStudioGeminiModel, isGeminiStudioConfigured } from '../server/ai/geminiClient';

/**
 * SABI AI Content Studio — Math (KaTeX) & Diagram/Table Repair Scanner + AI Fixer
 *
 * Scans `src/data/question-bank/` envelope files for:
 *  - Unreadable raw STEM math needing KaTeX (`$...$`)
 *  - Raw HTML entities / stray HTML tags (`&times;`, `&pi;`, `<br>`, `<sup>`)
 *  - Unbalanced KaTeX delimiters (`$`)
 *  - Missing required diagrams/tables (`isQuestionMissingRequiredMedia`)
 *  - Missing Nigerian Pidgin explanations
 *
 * Usage:
 *   Audit only (free, zero API calls):
 *     npm run questions:repair:audit
 *
 *   Apply AI KaTeX & media repairs (blind-solver verified):
 *     npx tsx scripts/repair-questions-ai.ts --subject=mathematics --limit=20 --apply
 */

const QUESTION_BANK_DIR = path.resolve(process.cwd(), 'src/data/question-bank');

interface RepairCliOptions {
  subjectFilter: string | null;
  limit: number;
  apply: boolean;
  cleanDeterministic: boolean;
  includePidginOnly: boolean;
}

function parseArgs(argv: string[]): RepairCliOptions {
  let subjectFilter: string | null = null;
  let limit = 25;
  let apply = false;
  let cleanDeterministic = false;
  let includePidginOnly = false;

  for (const arg of argv) {
    if (arg === '--apply') apply = true;
    else if (arg === '--clean-deterministic') cleanDeterministic = true;
    else if (arg === '--include-pidgin') includePidginOnly = true;
    else if (arg.startsWith('--subject=')) subjectFilter = arg.slice('--subject='.length).trim().toLowerCase();
    else if (arg.startsWith('--limit=')) {
      const n = Number(arg.slice('--limit='.length).trim());
      if (Number.isInteger(n) && n > 0) limit = n;
    }
  }
  return { subjectFilter, limit, apply, cleanDeterministic, includePidginOnly };
}

function toStudioInput(raw: any, envelopeSubject: string, year: number): StudioQuestionInput | null {
  const id = String(raw?.question_id || raw?.id || '').trim();
  const opts = raw?.options;
  const answer = String(raw?.answer || '').trim().toUpperCase();
  if (
    !id ||
    !raw?.question ||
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
    section: raw.section || null,
    passage_group_id: raw.passage_group_id || null,
    image_url: raw.image_url || null,
    media_type: raw.media_type || 'none',
    media_payload: raw.media_payload || null,
    question: String(raw.question),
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
  };
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  console.log('\n[SABI Stage 4] Question Bank KaTeX Math & Diagram Repair Scanner');
  console.log(
    `[SABI Stage 4] Mode: ${
      opts.apply
        ? `LIVE AI REPAIR (${getStudioGeminiModel()})`
        : opts.cleanDeterministic
        ? 'DETERMINISTIC MARKUP CLEANUP (offline)'
        : 'AUDIT ONLY (no API calls)'
    }`
  );

  if (opts.apply && !isGeminiStudioConfigured()) {
    console.error(
      '\n[SABI Stage 4] Missing GEMINI_API_KEY! Add GEMINI_API_KEY=... to your local .env file and re-run with --apply.'
    );
    process.exit(1);
  }

  const subjects = fs
    .readdirSync(QUESTION_BANK_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((slug) => !opts.subjectFilter || slug.toLowerCase() === opts.subjectFilter)
    .sort();

  const issueCounts: Record<string, number> = {};
  let totalScanned = 0;
  let totalStructuralIssues = 0;
  let repairedCount = 0;
  let deterministicCleanedCount = 0;
  let skippedUnverified = 0;

  for (const subjectSlug of subjects) {
    const subjectDir = path.join(QUESTION_BANK_DIR, subjectSlug);
    const yearDirs = fs
      .readdirSync(subjectDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d{4}$/.test(d.name))
      .map((d) => Number(d.name))
      .sort((a, b) => b - a);

    for (const year of yearDirs) {
      const candidateFiles = [
        path.join(subjectDir, String(year), 'original', 'questions.json'),
        path.join(subjectDir, String(year), 'twin', 'twin1', 'questions.json'),
        path.join(subjectDir, String(year), 'twin', 'twin2', 'questions.json'),
        path.join(subjectDir, String(year), 'twin', 'twin3', 'questions.json'),
      ];

      for (const filePath of candidateFiles) {
        if (!fs.existsSync(filePath)) continue;
        let parsedFile: any;
        try {
          parsedFile = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        } catch {
          continue;
        }

        const isEnvelope = !Array.isArray(parsedFile) && Array.isArray(parsedFile?.questions);
        const items: any[] = isEnvelope
          ? parsedFile.questions
          : Array.isArray(parsedFile)
          ? parsedFile
          : [];
        const envelopeSubject = String(parsedFile?.subject || subjectSlug);
        if (items.length === 0) continue;

        let fileModified = false;

        for (let i = 0; i < items.length; i += 1) {
          const parsed = toStudioInput(items[i], envelopeSubject, year);
          if (!parsed) continue;
          totalScanned += 1;

          if (opts.cleanDeterministic) {
            const cleanSection = parsed.section ? normalizeMathAndLatex(parsed.section) : null;
            const cleanQ = stripDuplicateSectionPrefix(parsed.question, cleanSection);
            const cleanOpts = {
              A: normalizeMathAndLatex(parsed.options.A),
              B: normalizeMathAndLatex(parsed.options.B),
              C: normalizeMathAndLatex(parsed.options.C),
              D: normalizeMathAndLatex(parsed.options.D),
            };
            const cleanExp = normalizeMathAndLatex(parsed.explanation || '');
            const cleanShort = normalizeMathAndLatex(parsed.explanation_short || '');
            const cleanPidgin = normalizeMathAndLatex(parsed.explanation_pidgin || '');

            if (
              cleanQ !== parsed.question ||
              (parsed.section && cleanSection !== parsed.section) ||
              cleanOpts.A !== parsed.options.A ||
              cleanOpts.B !== parsed.options.B ||
              cleanOpts.C !== parsed.options.C ||
              cleanOpts.D !== parsed.options.D ||
              cleanExp !== (parsed.explanation || '') ||
              cleanShort !== (parsed.explanation_short || '') ||
              cleanPidgin !== (parsed.explanation_pidgin || '')
            ) {
              items[i] = {
                ...items[i],
                question: cleanQ,
                ...(parsed.section ? { section: cleanSection } : {}),
                options: cleanOpts,
                ...(cleanExp ? { explanation: cleanExp } : {}),
                ...(cleanShort ? { explanation_short: cleanShort } : {}),
                ...(cleanPidgin ? { explanation_pidgin: cleanPidgin } : {}),
              };
              fileModified = true;
              deterministicCleanedCount += 1;
            }
          }

          const updatedParsed = opts.cleanDeterministic
            ? toStudioInput(items[i], envelopeSubject, year) || parsed
            : parsed;

          const audit = auditQuestionForMathOrMediaRepair(updatedParsed);
          const structuralReasons = opts.includePidginOnly
            ? audit.reasons
            : audit.reasons.filter((r) => r !== 'missing_pidgin_explanation');

          for (const reason of audit.reasons) {
            issueCounts[reason] = (issueCounts[reason] || 0) + 1;
          }

          if (structuralReasons.length === 0) continue;
          totalStructuralIssues += 1;

          if (!opts.apply) continue;
          if (repairedCount + skippedUnverified >= opts.limit) break;

          console.log(
            `  -> Repairing ${subjectSlug}/${year} (${parsed.id}) [${structuralReasons.join(', ')}]...`
          );

          try {
            const res = await repairQuestionMathAndMedia(parsed);
            if (res.solverVerified) {
              items[i] = {
                ...items[i],
                question: res.repaired.question,
                options: res.repaired.options,
                explanation: res.repaired.explanation,
                explanation_short: res.repaired.explanation_short,
                explanation_pidgin: res.repaired.explanation_pidgin,
                media_type: res.repaired.media_type,
                media_payload: res.repaired.media_payload,
              };
              fileModified = true;
              repairedCount += 1;
              console.log(`     [VERIFIED] Changed: ${res.changedFields.join(', ') || 'cleaned'}`);
            } else {
              const cleanQ = normalizeMathAndLatex(parsed.question);
              if (cleanQ !== parsed.question) {
                items[i] = { ...items[i], question: cleanQ };
                fileModified = true;
              }
              skippedUnverified += 1;
              console.warn(
                `     [SKIPPED AI PATCH] Blind solver returned ${res.solverAnswer} vs stored ${parsed.answer}`
              );
            }
          } catch (err: any) {
            skippedUnverified += 1;
            console.error(`     [ERROR ${parsed.id}] ${err?.message || err}`);
          }
        }

        if (fileModified && (opts.apply || opts.cleanDeterministic)) {
          const output = isEnvelope
            ? { ...parsedFile, total_questions: items.length, questions: items }
            : items;
          fs.writeFileSync(filePath, `${JSON.stringify(output, null, 2)}\n`, 'utf-8');
        }

        if (opts.apply && repairedCount + skippedUnverified >= opts.limit) break;
      }
      if (opts.apply && repairedCount + skippedUnverified >= opts.limit) break;
    }
    if (opts.apply && repairedCount + skippedUnverified >= opts.limit) break;
  }

  console.log('\n[SABI Stage 4] Repair Audit Summary:');
  console.log(`  Total questions scanned:          ${totalScanned}`);
  console.log(`  Math / HTML / Media issues found: ${totalStructuralIssues}`);
  Object.entries(issueCounts)
    .sort((a, b) => b[1] - a[1])
    .forEach(([reason, count]) => {
      console.log(`    - ${reason}: ${count}`);
    });

  if (opts.cleanDeterministic) {
    console.log(`  Deterministic markup fixes saved: ${deterministicCleanedCount}`);
  }

  if (opts.apply) {
    console.log(`  AI repairs verified & saved:      ${repairedCount}`);
    console.log(`  Skipped (failed blind verifier):  ${skippedUnverified}`);
    console.log('\nNext step: Run `npm run questions:index` and `npm run questions:sync` to publish repaired questions!');
  }
}

run().catch((err) => {
  console.error('[SABI Stage 4] Repair scanner error:', err?.message || err);
  process.exit(1);
});
