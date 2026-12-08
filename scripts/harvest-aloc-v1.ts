import fs from 'node:fs';
import path from 'node:path';

/**
 * SABI JAMB CBT - ALOC Station v1 Multi-Year Harvester & Ordered Folder Builder
 *
 * Usage:
 *   Single Year:
 *     ALOC_API_KEY="your_key" npx tsx scripts/harvest-aloc-v1.ts --subject=english-language --year=2022
 *   Year Range:
 *     ALOC_API_KEY="your_key" npx tsx scripts/harvest-aloc-v1.ts --subject=english-language --from=2010 --to=2022
 */

const SUBJECT_META: Record<
  string,
  { displayName: string; code: string; canonicalSlug: string; alocSlug: string }
> = {
  'english-language': {
    displayName: 'English Language',
    code: 'ENG',
    canonicalSlug: 'english-language',
    alocSlug: 'english',
  },
  english: {
    displayName: 'English Language',
    code: 'ENG',
    canonicalSlug: 'english-language',
    alocSlug: 'english',
  },
  mathematics: {
    displayName: 'Mathematics',
    code: 'MTH',
    canonicalSlug: 'mathematics',
    alocSlug: 'mathematics',
  },
  physics: {
    displayName: 'Physics',
    code: 'PHY',
    canonicalSlug: 'physics',
    alocSlug: 'physics',
  },
  chemistry: {
    displayName: 'Chemistry',
    code: 'CHM',
    canonicalSlug: 'chemistry',
    alocSlug: 'chemistry',
  },
  biology: {
    displayName: 'Biology',
    code: 'BIO',
    canonicalSlug: 'biology',
    alocSlug: 'biology',
  },
  economics: {
    displayName: 'Economics',
    code: 'ECO',
    canonicalSlug: 'economics',
    alocSlug: 'economics',
  },
  government: {
    displayName: 'Government',
    code: 'GOV',
    canonicalSlug: 'government',
    alocSlug: 'government',
  },
  accounting: {
    displayName: 'Financial Accounting',
    code: 'ACC',
    canonicalSlug: 'accounting',
    alocSlug: 'accounting',
  },
  commerce: {
    displayName: 'Commerce',
    code: 'COM',
    canonicalSlug: 'commerce',
    alocSlug: 'commerce',
  },
  'literature-in-english': {
    displayName: 'Literature-in-English',
    code: 'LIT',
    canonicalSlug: 'literature-in-english',
    alocSlug: 'literature',
  },
  literature: {
    displayName: 'Literature-in-English',
    code: 'LIT',
    canonicalSlug: 'literature-in-english',
    alocSlug: 'literature',
  },
  crk: {
    displayName: 'Christian Religious Studies',
    code: 'CRS',
    canonicalSlug: 'christian-religious-studies',
    alocSlug: 'crk',
  },
  'christian-religious-studies': {
    displayName: 'Christian Religious Studies',
    code: 'CRS',
    canonicalSlug: 'christian-religious-studies',
    alocSlug: 'crk',
  },
  irk: {
    displayName: 'Islamic Religious Studies',
    code: 'IRS',
    canonicalSlug: 'islamic-religious-studies',
    alocSlug: 'irk',
  },
  'islamic-religious-studies': {
    displayName: 'Islamic Religious Studies',
    code: 'IRS',
    canonicalSlug: 'islamic-religious-studies',
    alocSlug: 'irk',
  },
  geography: {
    displayName: 'Geography',
    code: 'GEO',
    canonicalSlug: 'geography',
    alocSlug: 'geography',
  },
  'agricultural-science': {
    displayName: 'Agricultural Science',
    code: 'AGR',
    canonicalSlug: 'agricultural-science',
    alocSlug: 'agric',
  },
  agric: {
    displayName: 'Agricultural Science',
    code: 'AGR',
    canonicalSlug: 'agricultural-science',
    alocSlug: 'agric',
  },
};

function formatTitleCase(slugOrText: string | null | undefined, fallback: string): string {
  if (!slugOrText) return fallback;
  return slugOrText
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase())
    .trim();
}

export function cleanAlocMarkup(raw: string): string {
  let out = String(raw || '').trim();
  if (!out) return '';

  // Temporarily protect <math>...</math> and <u>...</u> blocks
  const protectedBlocks: string[] = [];
  const hold = (segment: string) => {
    const token = `__SABI_HOLD_${protectedBlocks.length}__`;
    protectedBlocks.push(segment);
    return token;
  };

  out = out
    .replace(/<u>([\s\S]*?)<\/(?:u|a)>/gi, (_, inner) => hold(`<u>${inner}</u>`))
    .replace(/<\/u(?![a-zA-Z>])/gi, '</u>')
    .replace(/<b>([^<]*?)<\/n>/gi, '<b>$1</b>')
    .replace(/<br(?=[A-Z])/gi, '\n')
    .replace(/<math\b[^>]*>[\s\S]*?<\/math>/gi, m => hold(m));

  out = out
    .replace(/&nbsp;/gi, ' ')
    .replace(/&times;/gi, '×')
    .replace(/&divide;/gi, '÷')
    .replace(/&plusmn;/gi, '±')
    .replace(/&le;/gi, '≤')
    .replace(/&ge;/gi, '≥')
    .replace(/&ne;/gi, '≠')
    .replace(/&pi;/gi, 'π')
    .replace(/&theta;/gi, 'θ')
    .replace(/&alpha;/gi, 'α')
    .replace(/&beta;/gi, 'β')
    .replace(/&gamma;/gi, 'γ')
    .replace(/&delta;/gi, 'Δ')
    .replace(/&deg;/gi, '°')
    .replace(/&radic;/gi, '√')
    .replace(/&infin;/gi, '∞')
    .replace(/([a-zA-Z0-9)\]])sup>/gi, '$1<sup>')
    .replace(/([a-zA-Z0-9)\]])sub>/gi, '$1<sub>')
    .replace(/<sp>/gi, '<sup>')
    .replace(/<\/sup(?![a-zA-Z>])/gi, '</sup>')
    .replace(/<\/sub(?![a-zA-Z>])/gi, '</sub>')
    .replace(/<(?:b|strong)[^>]*>([\s\S]*?)<\/(?:b|strong)>/gi, ' **$1** ')
    .replace(/<(?:i|em)[^>]*>([\s\S]*?)<\/(?:i|em)>/gi, ' *$1* ')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|span|strong|b|em|i|sub|sup)[^>]*>/gi, tag => {
      if (/^<sup/i.test(tag)) return '^(';
      if (/^<\/sup/i.test(tag)) return ')';
      if (/^<sub/i.test(tag)) return '_(';
      if (/^<\/sub/i.test(tag)) return ')';
      return ' ';
    })
    .replace(/\s+\*([^*\n]+?)\*\s+/g, ' *$1* ')
    .replace(/\s+\*\*([^*\n]+?)\*\*\s+/g, ' **$1** ')
    .split('\n')
    .map(line => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .trim();

  out = out.replace(/__SABI_HOLD_(\d+)__/g, (_, idx) => protectedBlocks[Number(idx)] ?? '');
  return out;
}

const REQUEST_DELAY_MS = Math.max(
  300,
  Number(process.env.ALOC_DELAY_MS || '2150') || 2150
);

async function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function writeTwinReadyFiles(
  baseDir: string,
  displayName: string,
  subjectSlug: string,
  year: number
) {
  const twinConfigs = [
    { relDir: path.join('twin', 'twin1'), id: 'simple', variant: 'twin1' },
    { relDir: path.join('twin', 'twin2'), id: 'medium', variant: 'twin2' },
    { relDir: path.join('twin', 'twin3'), id: 'hard', variant: 'twin3' },
  ] as const;

  for (const cfg of twinConfigs) {
    const targetDir = path.join(baseDir, cfg.relDir);
    fs.mkdirSync(targetDir, { recursive: true });
    const targetFile = path.join(targetDir, 'questions.json');
    if (!fs.existsSync(targetFile)) {
      const envelope = {
        id: cfg.id,
        variant: cfg.variant,
        subject: displayName,
        subject_slug: subjectSlug,
        year,
        total_questions: 0,
        questions: [],
      };
      fs.writeFileSync(targetFile, JSON.stringify(envelope, null, 2) + '\n', 'utf8');
    }
  }
}

interface AlocSubjectYearInfo {
  jambYears: Set<number>;
  yearCounts: Map<number, number>;
}

async function fetchAlocSubjectYearInfo(
  canonicalSlug: string,
  alocSlug: string,
  apiKey: string,
  baseUrl: string
): Promise<AlocSubjectYearInfo> {
  const jambYears = new Set<number>();
  const yearCounts = new Map<number, number>();

  // 1. Seed per-year counts from cached /coverage snapshot if available (0 credits)
  try {
    const covPath = '/tmp/aloc_coverage.json';
    if (fs.existsSync(covPath)) {
      const cov = JSON.parse(fs.readFileSync(covPath, 'utf8'));
      const jamb = cov?.data?.examBodies?.find((eb: any) => eb.slug === 'jamb');
      const subj = jamb?.subjects?.find(
        (s: any) => s.slug === canonicalSlug || s.slug === alocSlug
      );
      for (const y of subj?.years || []) {
        if (typeof y.year === 'number' && typeof y.count === 'number') {
          jambYears.add(y.year);
          yearCounts.set(y.year, y.count);
        }
      }
    }
  } catch {
    // ignore cache error
  }

  // 2. Refresh live JAMB years list via 0-credit GET /subjects/<alocSlug>
  try {
    const res = await fetch(`${baseUrl}/subjects/${encodeURIComponent(alocSlug)}`, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'X-API-Key': apiKey,
        Accept: 'application/json',
      },
    });
    if (res.ok) {
      const payload = await res.json();
      const years = payload?.data?.breakdown?.jamb?.years;
      if (Array.isArray(years)) {
        for (const yr of years) {
          if (typeof yr === 'number') jambYears.add(yr);
        }
      }
    }
  } catch {
    // non-fatal fallback to cached coverage or direct probing
  }

  return { jambYears, yearCounts };
}

async function harvestSingleYear(
  rawSubjectArg: string,
  year: number,
  apiKey: string,
  baseUrl: string,
  subjectYearInfo: AlocSubjectYearInfo,
  force: boolean
): Promise<{
  year: number;
  questionCount: number;
  skipped: boolean;
  outOfCredits: boolean;
  creditsRemaining: string | number;
}> {
  const meta = SUBJECT_META[rawSubjectArg.toLowerCase()] || {
    displayName: formatTitleCase(rawSubjectArg, 'English Language'),
    code: rawSubjectArg.slice(0, 3).toUpperCase(),
    canonicalSlug: rawSubjectArg.toLowerCase(),
    alocSlug: rawSubjectArg.toLowerCase(),
  };
  const subjectSlug = meta.canonicalSlug;

  // Skip years ALOC doesn't carry at all (0 credits spent)
  if (
    subjectYearInfo.jambYears.size > 0 &&
    !subjectYearInfo.jambYears.has(year)
  ) {
    console.log(`  [ALOC Empty ${year}] No JAMB questions on ALOC for ${subjectSlug} ${year} (0 credits).`);
    return {
      year,
      questionCount: 0,
      skipped: true,
      outOfCredits: false,
      creditsRemaining: 'unchanged',
    };
  }

  const baseDir = path.resolve(
    process.cwd(),
    'src/data/question-bank',
    subjectSlug,
    String(year)
  );
  const origFile = path.join(baseDir, 'original', 'questions.json');
  const expectedAlocCount = subjectYearInfo.yearCounts.get(year) ?? null;

  let existingQuestions: any[] = [];
  if (fs.existsSync(origFile)) {
    try {
      const existing = JSON.parse(fs.readFileSync(origFile, 'utf8'));
      if (Array.isArray(existing.questions)) {
        existingQuestions = existing.questions;
      }
      const allHaveAlocId =
        existingQuestions.length > 0 && existingQuestions.every(q => Boolean(q?.aloc_id));
      const matchesAlocCount =
        expectedAlocCount !== null
          ? existingQuestions.length >= expectedAlocCount
          : existingQuestions.length >= 30;

      if (!force && allHaveAlocId && matchesAlocCount) {
        writeTwinReadyFiles(baseDir, meta.displayName, subjectSlug, year);
        console.log(
          `  [Skip ${year}] Complete (${existingQuestions.length}${expectedAlocCount !== null ? `/${expectedAlocCount}` : ''} ALOC questions in ${path.relative(process.cwd(), origFile)})`
        );
        return {
          year,
          questionCount: existingQuestions.length,
          skipped: true,
          outOfCredits: false,
          creditsRemaining: 'unchanged',
        };
      }
      if (expectedAlocCount !== null && existingQuestions.length < expectedAlocCount) {
        console.log(
          `  [Refresh ${year}] Local has ${existingQuestions.length} vs ALOC ${expectedAlocCount} — fetching & merging missing items...`
        );
      }
    } catch {
      // continue and re-fetch
    }
  }

  const rawQuestions: any[] = [];
  let cursor: string | null = null;
  let page = 1;
  let latestCreditsRemaining: string | number = 'unknown';
  let outOfCredits = false;

  while (page === 1 || cursor) {
    const url = new URL(`${baseUrl}/questions`);
    url.searchParams.set('examType', 'jamb');
    url.searchParams.set('subject', meta.alocSlug);
    url.searchParams.set('year', String(year));
    url.searchParams.set('limit', '15');
    if (cursor) {
      url.searchParams.set('cursor', cursor);
    }

    let res = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'X-API-Key': apiKey,
        Accept: 'application/json',
      },
    });

    if (res.status === 429) {
      console.log(`    [429 Rate Limit on ${year} p${page}] Waiting 10s before retry...`);
      await sleep(10000);
      res = await fetch(url.toString(), {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'X-API-Key': apiKey,
          Accept: 'application/json',
        },
      });
    }

    if (res.status === 402 || res.status === 403) {
      const errText = await res.text();
      console.log(
        `    [Credit Limit Reached on ${year} p${page}] HTTP ${res.status}: ${errText}`
      );
      outOfCredits = true;
      break;
    }

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`ALOC API HTTP ${res.status} on ${year} page ${page}: ${errText}`);
    }

    const creditsRemHeader = res.headers.get('x-credits-remaining');
    const payload = await res.json();
    if (creditsRemHeader !== null) {
      latestCreditsRemaining = Number(creditsRemHeader);
    } else if (typeof payload?.meta?.creditsRemaining === 'number') {
      latestCreditsRemaining = payload.meta.creditsRemaining;
    }

    const batch = Array.isArray(payload.data) ? payload.data : [];
    rawQuestions.push(...batch);

    if (payload.pagination?.hasMore && payload.pagination?.nextCursor) {
      if (typeof latestCreditsRemaining === 'number' && latestCreditsRemaining < 5) {
        console.log(
          `    [Low Credit Stop on ${year} p${page}] Only ${latestCreditsRemaining} credits remaining.`
        );
        outOfCredits = true;
        break;
      }
      cursor = payload.pagination.nextCursor;
      page += 1;
      await sleep(REQUEST_DELAY_MS);
    } else {
      cursor = null;
      break;
    }
  }

  if (rawQuestions.length === 0) {
    return {
      year,
      questionCount: 0,
      skipped: false,
      outOfCredits,
      creditsRemaining: latestCreditsRemaining,
    };
  }

  // Deduplicate by question id and sort by questionNumber
  const seenIds = new Set<string>();
  const deduped = rawQuestions.filter(q => {
    const id = String(q.id || q.questionNumber);
    if (seenIds.has(id)) return false;
    seenIds.add(id);
    return true;
  });

  deduped.sort((a, b) => (a.questionNumber || 0) - (b.questionNumber || 0));

  const existingByAlocId = new Map<string, any>();
  const existingByQNum = new Map<number, any>();
  for (const prev of existingQuestions) {
    if (prev?.aloc_id) existingByAlocId.set(String(prev.aloc_id), prev);
    if (typeof prev?.question_number === 'number') {
      existingByQNum.set(prev.question_number, prev);
    }
  }

  const originalQuestions = deduped.map((item, idx) => {
    const qNum = item.questionNumber || idx + 1;
    const prev =
      (item.id ? existingByAlocId.get(String(item.id)) : undefined) ||
      existingByQNum.get(qNum);

    if (
      prev &&
      prev.aloc_id === item.id &&
      prev.question &&
      prev.options?.A &&
      prev.options?.B &&
      prev.options?.C &&
      prev.options?.D
    ) {
      return prev;
    }

    const padNum = String(qNum).padStart(2, '0');
    const canonicalId = `${meta.code}-${year}-Q${padNum}`;
    const topic = formatTitleCase(item.metadata?.topic, prev?.topic || 'Core Syllabus');
    const subtopic = formatTitleCase(item.metadata?.subtopic, prev?.subtopic || 'UTME Objective');
    const learningObjectives = Array.isArray(item.metadata?.learningObjectives)
      ? item.metadata.learningObjectives
      : [];
    const learningObjective =
      learningObjectives[0] ||
      `Master ${topic} (${subtopic}) under JAMB UTME conditions.`;
    const rawAnswer = String(item.correctAnswer || prev?.answer || 'A')
      .trim()
      .toUpperCase();
    const answer = (['A', 'B', 'C', 'D'].includes(rawAnswer)
      ? rawAnswer
      : 'A') as 'A' | 'B' | 'C' | 'D';

    const options = {
      A: cleanAlocMarkup(String(item.options?.A ?? prev?.options?.A ?? '')),
      B: cleanAlocMarkup(String(item.options?.B ?? prev?.options?.B ?? '')),
      C: cleanAlocMarkup(String(item.options?.C ?? prev?.options?.C ?? '')),
      D: cleanAlocMarkup(String(item.options?.D ?? prev?.options?.D ?? '')),
    };

    const correctOptionText = options[answer];

    const cleanSection =
      item.section && String(item.section).trim()
        ? cleanAlocMarkup(String(item.section))
        : null;
    const cleanPassage =
      item.passage && String(item.passage).trim()
        ? cleanAlocMarkup(String(item.passage))
        : null;
    const combinedSection =
      cleanPassage && cleanSection && cleanPassage !== cleanSection
        ? `${cleanSection}\n\n${cleanPassage}`
        : cleanPassage || cleanSection || prev?.section || null;
    const fullQuestionText = cleanAlocMarkup(String(item.text || prev?.question || ''));
    const resolvedImageUrl =
      item.imageUrl || item.image || item.diagramUrl || prev?.image_url || null;

    return {
      question_number: qNum,
      question_id: prev?.question_id || `${meta.code}-${year}-ORIG-Q${padNum}`,
      canonical_id: canonicalId,
      aloc_id: item.id,
      difficulty_id: 'original' as const,
      subject: meta.displayName,
      year,
      topic,
      subtopic,
      section: combinedSection,
      image_url: resolvedImageUrl,
      ...(prev?.media_type ? { media_type: prev.media_type } : {}),
      ...(prev?.media_payload ? { media_payload: prev.media_payload } : {}),
      ...(item.category ? { aloc_category: String(item.category) } : {}),
      ...(typeof item.hasPassage === 'boolean' ? { has_passage: item.hasPassage } : {}),
      ...(item.metadata?.curriculumAlignment
        ? { curriculum_alignment: item.metadata.curriculumAlignment }
        : {}),
      ...(typeof item.metadata?.difficultyScore === 'number'
        ? { difficulty_score: item.metadata.difficultyScore }
        : {}),
      ...(learningObjectives.length > 0
        ? { learning_objectives: learningObjectives }
        : {}),
      question: fullQuestionText,
      options,
      answer,
      explanation:
        prev?.explanation ||
        `Official JAMB ${year} ${meta.displayName} Question ${qNum} (${topic} — ${subtopic}). Syllabus objective: ${learningObjective} Verified answer: Option ${answer} (${correctOptionText}).`,
      explanation_short:
        prev?.explanation_short ||
        `Correct Option: ${answer} (${correctOptionText}) · Topic: ${topic} (${subtopic}).`,
      explanation_pidgin:
        prev?.explanation_pidgin ||
        `For dis JAMB ${year} ${meta.displayName} question under ${topic} (${subtopic}), the correct answer na Option ${answer} (${correctOptionText}).`,
    };
  });

  // 1. Write original/questions.json
  const origDir = path.join(baseDir, 'original');
  fs.mkdirSync(origDir, { recursive: true });
  const origEnvelope = {
    id: 'original',
    variant: 'original',
    subject: meta.displayName,
    subject_slug: subjectSlug,
    year,
    total_questions: originalQuestions.length,
    questions: originalQuestions,
  };
  fs.writeFileSync(origFile, JSON.stringify(origEnvelope, null, 2) + '\n', 'utf8');

  // 2. Create twin/twin1 (simple), twin/twin2 (medium), twin/twin3 (hard) files
  writeTwinReadyFiles(baseDir, meta.displayName, subjectSlug, year);

  console.log(
    `  [Saved ${year}] ${originalQuestions.length} Original Qs + Twin1/2/3 folders created | Credits Remaining: ${latestCreditsRemaining}${outOfCredits ? ' (PARTIAL - OUT OF CREDITS)' : ''}`
  );

  await sleep(REQUEST_DELAY_MS);

  return {
    year,
    questionCount: originalQuestions.length,
    skipped: false,
    outOfCredits,
    creditsRemaining: latestCreditsRemaining,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const subjectArg =
    args.find(a => a.startsWith('--subject='))?.split('=')[1] || 'english-language';
  const singleYearArg = args.find(a => a.startsWith('--year='))?.split('=')[1];
  const fromYearArg = args.find(a => a.startsWith('--from='))?.split('=')[1];
  const toYearArg = args.find(a => a.startsWith('--to='))?.split('=')[1];
  const force = args.includes('--force');

  const apiKey = process.env.ALOC_API_KEY?.trim();
  const baseUrl = (
    process.env.ALOC_BASE_URL || 'https://dev.aloc.com.ng/api/v1'
  ).replace(/\/+$/, '');

  if (!apiKey) {
    console.error('ERROR: Missing ALOC_API_KEY environment variable.');
    process.exit(1);
  }

  const meta = SUBJECT_META[subjectArg.toLowerCase()] || {
    displayName: formatTitleCase(subjectArg, 'English Language'),
    code: subjectArg.slice(0, 3).toUpperCase(),
    canonicalSlug: subjectArg.toLowerCase(),
    alocSlug: subjectArg.toLowerCase(),
  };

  const subjectYearInfo = await fetchAlocSubjectYearInfo(
    meta.canonicalSlug,
    meta.alocSlug,
    apiKey,
    baseUrl
  );

  let yearsToHarvest: number[] = [];
  if (fromYearArg && toYearArg) {
    const start = Number(fromYearArg);
    const end = Number(toYearArg);
    for (let y = start; y <= end; y++) {
      yearsToHarvest.push(y);
    }
  } else {
    yearsToHarvest = [Number(singleYearArg || '2022')];
  }

  console.log(
    `\n================================================================`
  );
  console.log(
    `SABI ALOC Harvester: ${subjectArg} | Years: ${yearsToHarvest[0]} -> ${yearsToHarvest[yearsToHarvest.length - 1]} (${yearsToHarvest.length} years)${subjectYearInfo.jambYears.size > 0 ? ` | ALOC JAMB Years: ${subjectYearInfo.jambYears.size}` : ''}`
  );
  console.log(
    `================================================================`
  );

  let totalQuestionsSaved = 0;
  let finalCredits: string | number = 'unknown';

  for (const yr of yearsToHarvest) {
    const res = await harvestSingleYear(
      subjectArg,
      yr,
      apiKey,
      baseUrl,
      subjectYearInfo,
      force
    );
    totalQuestionsSaved += res.questionCount;
    if (res.creditsRemaining !== 'unchanged') {
      finalCredits = res.creditsRemaining;
    }
    if (res.outOfCredits) {
      console.log(
        `\n  [Stopping Batch Cleanly] Key ran out of credits at year ${yr}. Resume from year ${yr} with next key!`
      );
      break;
    }
  }

  console.log(
    `\n================================================================`
  );
  console.log(
    `BATCH SUMMARY: ${subjectArg.toUpperCase()}`
  );
  console.log(
    `Total Original JAMB Questions Stored in This Run: ${totalQuestionsSaved}`
  );
  console.log(`ALOC Credits Remaining: ${finalCredits}`);
  console.log(
    `================================================================\n`
  );
}

main().catch(err => {
  console.error('[SABI ALOC Harvester Error]:', err);
  process.exit(1);
});
