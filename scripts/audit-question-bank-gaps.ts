import fs from 'node:fs';
import path from 'node:path';

/**
 * SABI JAMB Question Bank Gap Auditor & Markdown Tracker Generator
 *
 * Inspects every subject under `src/data/question-bank/<subject>/<year>/original/questions.json`,
 * compares extracted question numbers against official JAMB paper lengths and optional
 * ALOC coverage (`/tmp/aloc_coverage.json` if present), and writes structured audit logs:
 *   - docs/question-bank/<subject>.md
 *   - docs/question-bank/README.md
 *
 * Usage:
 *   npx tsx scripts/audit-question-bank-gaps.ts
 *   npx tsx scripts/audit-question-bank-gaps.ts --subject=mathematics
 */

interface AlocYearCov {
  year: number;
  count: number;
}

interface AlocSubjectCov {
  slug: string;
  name: string;
  questionCount: number;
  minYear: number;
  maxYear: number;
  yearCount?: number;
  years: AlocYearCov[];
}

const SLUG_TO_ALOC_COV: Record<string, string> = {
  'christian-religious-studies': 'crk',
};

const EXPECTED_BASELINE_START_YEAR = 2000;
const EXPECTED_BASELINE_END_YEAR = 2026;

function inferStandardPaperCount(
  subjectSlug: string,
  year: number,
  maxObservedQNum: number,
  localCount: number
): number {
  const highestSeen = Math.max(maxObservedQNum, localCount);

  if (subjectSlug === 'english-language') {
    if (year >= 2015 && highestSeen <= 65) return 60;
    if (highestSeen <= 65 && year >= 2014) return 60;
    return Math.max(100, highestSeen);
  }

  // CBT transition (2015+): 40-question papers stay 40 unless observed numbering exceeds 40 (e.g. 50-question archival editions)
  if (year >= 2015 && highestSeen <= 40) {
    return 40;
  }
  return Math.max(50, highestSeen);
}

function formatQuestionNumberList(nums: number[]): string {
  if (nums.length === 0) return 'None';
  return nums.map((n) => `Q${n}`).join(', ');
}

function loadAlocJambCoverage(): Map<string, AlocSubjectCov> {
  const map = new Map<string, AlocSubjectCov>();
  const covPath = '/tmp/aloc_coverage.json';
  if (!fs.existsSync(covPath)) return map;
  try {
    const raw = JSON.parse(fs.readFileSync(covPath, 'utf8'));
    const jamb = raw?.data?.examBodies?.find((eb: any) => eb.slug === 'jamb');
    for (const s of jamb?.subjects || []) {
      map.set(s.slug, s);
    }
  } catch {
    // optional cache
  }
  return map;
}

interface SubjectAuditSummary {
  slug: string;
  displayName: string;
  yearsExtractedCount: number;
  yearRangeLabel: string;
  totalLocalQuestions: number;
  totalMissingQuestionsWithinExtractedYears: number;
  missingYears2000To2026: number[];
  alocMinYear: number | null;
  alocMaxYear: number | null;
  isAlocExtractionComplete: boolean;
}

const FOCUS_SUBJECT_SLUGS = new Set([
  'islamic-religious-studies',
  'agricultural-science',
  'geography',
  'christian-religious-studies',
  'literature-in-english',
  'biology',
  'commerce',
  'english-language',
  'physics',
  'economics',
]);

function auditSubject(
  subjectSlug: string,
  alocCovMap: Map<string, AlocSubjectCov>,
  docsDir: string,
  scaffoldFocus = false
): SubjectAuditSummary {
  const catalogPath = path.resolve(process.cwd(), 'src/data/question-bank/catalog.json');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const catSubject = (catalog.subjects || []).find((s: any) => s.subject_slug === subjectSlug);
  const displayName = catSubject?.subject || subjectSlug;

  const subjectDir = path.resolve(process.cwd(), 'src/data/question-bank', subjectSlug);
  const localYears = fs
    .readdirSync(subjectDir, { withFileTypes: true })
    .filter((d) => {
      if (!d.isDirectory() || !/^\d{4}$/.test(d.name)) return false;
      const origPath = path.join(subjectDir, d.name, 'original', 'questions.json');
      if (!fs.existsSync(origPath)) return false;
      try {
        const parsed = JSON.parse(fs.readFileSync(origPath, 'utf8'));
        return Array.isArray(parsed?.questions) && parsed.questions.length > 0;
      } catch {
        return false;
      }
    })
    .map((d) => Number(d.name))
    .sort((a, b) => a - b);

  const alocSlug = SLUG_TO_ALOC_COV[subjectSlug] || subjectSlug;
  const alocSubj = alocCovMap.get(alocSlug);
  const alocYearCounts = new Map<number, number>(
    (alocSubj?.years || []).map((y) => [y.year, y.count])
  );

  let totalLocalQuestions = 0;
  let totalMissingInExtracted = 0;

  const yearRows: string[] = [];
  const gapDetails: string[] = [];
  const partialMissingByYear = new Map<number, number[]>();

  for (const yr of localYears) {
    const origPath = path.join(subjectDir, String(yr), 'original', 'questions.json');
    if (!fs.existsSync(origPath)) continue;
    const raw = JSON.parse(fs.readFileSync(origPath, 'utf8'));
    const qs: any[] = Array.isArray(raw.questions) ? raw.questions : [];
    const nums = qs
      .map((q) => Number(q.question_number))
      .filter((n) => Number.isFinite(n) && n > 0);
    const numSet = new Set(nums);
    const maxObserved = nums.length > 0 ? Math.max(...nums) : 0;
    const alocCount = alocYearCounts.get(yr) ?? null;
    const expectedCount = inferStandardPaperCount(
      subjectSlug,
      yr,
      maxObserved,
      qs.length
    );
    const missingNums: number[] = [];
    for (let n = 1; n <= expectedCount; n += 1) {
      if (!numSet.has(n)) missingNums.push(n);
    }
    if (missingNums.length > 0) {
      partialMissingByYear.set(yr, missingNums);
    }
    const localVsAlocDiff =
      alocCount !== null && qs.length < alocCount
        ? `ALOC has ${alocCount} (local has ${qs.length})`
        : alocCount !== null && qs.length > alocCount
        ? `Local has ${qs.length} vs ALOC ${alocCount}`
        : null;

    totalLocalQuestions += qs.length;
    totalMissingInExtracted += missingNums.length;

    const status =
      missingNums.length === 0 && !localVsAlocDiff
        ? 'Complete'
        : localVsAlocDiff
        ? `Gap (${missingNums.length} missing; ${localVsAlocDiff})`
        : `Missing ${missingNums.length}`;

    yearRows.push(
      `| ${yr} | ${qs.length} | ${alocCount ?? '—'} | ${expectedCount} | ${missingNums.length} | ${formatQuestionNumberList(
        missingNums
      )} | ${status} |`
    );

    if (missingNums.length > 0 || localVsAlocDiff) {
      gapDetails.push(
        `- **${yr}**: Extracted **${qs.length}** / ${expectedCount} expected${
          alocCount !== null ? ` (ALOC count: ${alocCount})` : ''
        } — Missing: \`${formatQuestionNumberList(missingNums)}\`${
          localVsAlocDiff ? ` _(${localVsAlocDiff})_` : ''
        }`
      );
    }
  }

  const localYearSet = new Set(localYears);
  const missingYears2000To2026: number[] = [];
  for (let yr = EXPECTED_BASELINE_START_YEAR; yr <= EXPECTED_BASELINE_END_YEAR; yr += 1) {
    if (!localYearSet.has(yr)) missingYears2000To2026.push(yr);
  }

  if (scaffoldFocus && FOCUS_SUBJECT_SLUGS.has(subjectSlug)) {
    // 1. Pre-create empty original/questions.json + twin folders for missing full years (2000-2026)
    for (const yr of missingYears2000To2026) {
      const yearDir = path.join(subjectDir, String(yr));
      const origDir = path.join(yearDir, 'original');
      const origPath = path.join(origDir, 'questions.json');
      fs.mkdirSync(origDir, { recursive: true });
      if (!fs.existsSync(origPath)) {
        const emptyEnvelope = {
          id: 'original',
          variant: 'original',
          subject: displayName,
          subject_slug: subjectSlug,
          year: yr,
          total_questions: 0,
          questions: [],
        };
        fs.writeFileSync(origPath, `${JSON.stringify(emptyEnvelope, null, 2)}\n`, 'utf8');
      }
      const twinSpecs = [
        { dir: path.join('twin', 'twin1'), id: 'simple', variant: 'twin1' },
        { dir: path.join('twin', 'twin2'), id: 'medium', variant: 'twin2' },
        { dir: path.join('twin', 'twin3'), id: 'hard', variant: 'twin3' },
      ];
      for (const spec of twinSpecs) {
        const tDir = path.join(yearDir, spec.dir);
        const tFile = path.join(tDir, 'questions.json');
        fs.mkdirSync(tDir, { recursive: true });
        if (!fs.existsSync(tFile)) {
          fs.writeFileSync(
            tFile,
            `${JSON.stringify(
              {
                id: spec.id,
                variant: spec.variant,
                subject: displayName,
                subject_slug: subjectSlug,
                year: yr,
                total_questions: 0,
                questions: [],
              },
              null,
              2
            )}\n`,
            'utf8'
          );
        }
      }
    }

    // 2. Pre-create original/missing-questions.json for partial existing years so existing questions are untouched
    for (const [yr, missingNums] of partialMissingByYear.entries()) {
      const missingFile = path.join(subjectDir, String(yr), 'original', 'missing-questions.json');
      let existingIncomingCount = 0;
      if (fs.existsSync(missingFile)) {
        try {
          const prev = JSON.parse(fs.readFileSync(missingFile, 'utf8'));
          existingIncomingCount = Array.isArray(prev?.questions) ? prev.questions.length : 0;
        } catch {
          existingIncomingCount = 0;
        }
      }
      if (existingIncomingCount === 0) {
        const gapStub = {
          id: 'original',
          variant: 'original',
          subject: displayName,
          subject_slug: subjectSlug,
          year: yr,
          missing_question_numbers: missingNums,
          total_questions: 0,
          questions: [],
        };
        fs.writeFileSync(missingFile, `${JSON.stringify(gapStub, null, 2)}\n`, 'utf8');
      }
    }
  }

  const alocRemainingYears = alocSubj
    ? alocSubj.years
        .filter((y) => {
          const origPath = path.join(subjectDir, String(y.year), 'original', 'questions.json');
          if (!fs.existsSync(origPath)) return true;
          try {
            const d = JSON.parse(fs.readFileSync(origPath, 'utf8'));
            const minExpected = Math.min(48, y.count);
            return !(
              Array.isArray(d.questions) &&
              d.questions.length >= minExpected &&
              d.questions[0]?.aloc_id
            );
          } catch {
            return true;
          }
        })
        .map((y) => y.year)
        .sort((a, b) => a - b)
    : [];

  const isAlocExtractionComplete = alocSubj ? alocRemainingYears.length === 0 : false;
  const minYr = localYears[0];
  const maxYr = localYears[localYears.length - 1];
  const yearRangeLabel = localYears.length ? `${minYr}–${maxYr}` : 'None';

  const mdLines: string[] = [
    `# ${displayName} — JAMB Original Questions & Gap Audit`,
    ``,
    `- **Subject Slug**: \`${subjectSlug}\``,
    `- **ALOC Extraction Status**: ${
      alocSubj
        ? isAlocExtractionComplete
          ? `Complete (all ${alocSubj.yearCount ?? alocSubj.years.length} ALOC years ${alocSubj.minYear}–${alocSubj.maxYear} extracted)`
          : `Partial (${alocRemainingYears.length} ALOC years still pending: ${alocRemainingYears.join(', ')})`
        : 'Not available in ALOC JAMB catalog'
    }`,
    `- **Years Extracted Locally**: **${localYears.length}** (${yearRangeLabel})`,
    `- **Total Original Questions Extracted**: **${totalLocalQuestions}**`,
    `- **Total Missing Questions Inside Extracted Years (vs Standard JAMB Paper Counts)**: **${totalMissingInExtracted}**`,
    `- **Missing Years in 2000–2026 Baseline**: ${
      missingYears2000To2026.length === 0
        ? 'None (every year 2000–2026 present)'
        : `${missingYears2000To2026.length} years (${missingYears2000To2026.join(', ')})`
    }`,
    ``,
    `> Note: For missing years, paste full JSON directly into \`src/data/question-bank/${subjectSlug}/<year>/original/questions.json\`. For partial years with missing numbers below, paste ONLY the missing questions into \`src/data/question-bank/${subjectSlug}/<year>/original/missing-questions.json\` using \`/prompt.md\`, then run \`npm run questions:index\` (it merges safely without overwriting existing questions).`,
    ``,
    `## Exact Missing Questions Summary (To Backfill)`,
    ``,
    ...(gapDetails.length > 0
      ? gapDetails
      : ['- No missing question numbers detected across extracted years.']),
    ``,
    `## Year-by-Year Audit Table`,
    ``,
    `| Year | Extracted (Local) | ALOC Available | Expected JAMB Paper | Missing Count | Missing Question Numbers | Status |`,
    `| ---: | ---: | ---: | ---: | ---: | :--- | :--- |`,
    ...yearRows,
    ``,
  ];

  fs.mkdirSync(docsDir, { recursive: true });
  fs.writeFileSync(path.join(docsDir, `${subjectSlug}.md`), mdLines.join('\n'), 'utf8');

  return {
    slug: subjectSlug,
    displayName,
    yearsExtractedCount: localYears.length,
    yearRangeLabel,
    totalLocalQuestions,
    totalMissingQuestionsWithinExtractedYears: totalMissingInExtracted,
    missingYears2000To2026,
    alocMinYear: alocSubj?.minYear ?? null,
    alocMaxYear: alocSubj?.maxYear ?? null,
    isAlocExtractionComplete,
  };
}

function main() {
  const args = process.argv.slice(2);
  const singleSubject = args.find((a) => a.startsWith('--subject='))?.split('=')[1];
  const scaffoldFocus = args.includes('--scaffold-focus');

  const catalogPath = path.resolve(process.cwd(), 'src/data/question-bank/catalog.json');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const docsDir = path.resolve(process.cwd(), 'docs/question-bank');
  const alocCovMap = loadAlocJambCoverage();

  const subjectsToAudit: string[] = (catalog.subjects || []).map((s: any) => s.subject_slug);
  const summaries: SubjectAuditSummary[] = [];

  for (const slug of subjectsToAudit) {
    if (singleSubject && slug !== singleSubject) {
      // Audit all for complete README
    }
    summaries.push(auditSubject(slug, alocCovMap, docsDir, scaffoldFocus));
  }

  const grandTotalLocal = summaries.reduce((acc, s) => acc + s.totalLocalQuestions, 0);
  const grandTotalMissing = summaries.reduce(
    (acc, s) => acc + s.totalMissingQuestionsWithinExtractedYears,
    0
  );

  const readmeLines: string[] = [
    `# SABI Question Bank — Extraction & Missing Questions Tracker`,
    ``,
    `This folder documents every JAMB subject in SABI, including exact missing question numbers and missing years (compared to a 2000–2026 baseline) for manual AI-vision extraction using [\`prompt.md\`](../../prompt.md).`,
    ``,
    `- **Total Subjects**: ${summaries.length}`,
    `- **Total Original Questions Extracted**: **${grandTotalLocal}**`,
    `- **Total Missing Question Gaps Tracked (Within Extracted Years)**: **${grandTotalMissing}**`,
    ``,
    `## Subject Tracker`,
    ``,
    `| Subject | Doc | Years Extracted | Local Qs | Gaps Within Extracted Years | Missing Years (2000–2026) | ALOC Status |`,
    `| :--- | :--- | :--- | ---: | ---: | :--- | :--- |`,
    ...summaries.map((s) => {
      const missingYrsStr =
        s.missingYears2000To2026.length === 0
          ? 'None'
          : `${s.missingYears2000To2026.length} yrs (${s.missingYears2000To2026.join(', ')})`;
      const alocStatus =
        s.alocMinYear === null
          ? 'Not on ALOC'
          : s.isAlocExtractionComplete
          ? `ALOC Complete (${s.alocMinYear}–${s.alocMaxYear})`
          : `Pending ALOC (${s.alocMinYear}–${s.alocMaxYear})`;
      return `| ${s.displayName} | [${s.slug}.md](./${s.slug}.md) | ${s.yearsExtractedCount} (${s.yearRangeLabel}) | ${s.totalLocalQuestions} | ${s.totalMissingQuestionsWithinExtractedYears} | ${missingYrsStr} | ${alocStatus} |`;
    }),
    ``,
    `## How to Refresh After Pasting Any Subject Year JSON`,
    ``,
    '```bash',
    'npm run questions:index',
    'npx tsx scripts/audit-question-bank-gaps.ts',
    'npm run questions:sync',
    '```',
    ``,
  ];

  fs.writeFileSync(path.join(docsDir, 'README.md'), readmeLines.join('\n'), 'utf8');
  console.log(
    `[SABI Question Gap Audit] Updated ${summaries.length} subject markdown reports + docs/question-bank/README.md (${grandTotalLocal} extracted Qs, ${grandTotalMissing} missing Qs tracked${scaffoldFocus ? ', focus scaffolds ensured' : ''}).`
  );
}

main();
