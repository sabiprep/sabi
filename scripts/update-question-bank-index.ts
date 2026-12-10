import fs from 'node:fs';
import path from 'node:path';
import { isQuestionMissingRequiredMedia } from '../src/utils/questionFingerprinting';

/**
 * Automatically scans src/data/question-bank/<subject>/<year>/,
 * normalizes and arranges all .json files in strict JAMB curriculum & chronological order,
 * writes:
 *  - src/data/question-bank/catalog.json
 *  - src/data/question-bank/index.ts (full server & CLI export)
 *  - src/data/question-bank/subjects/<slug>.ts (lazy per-subject chunks for browser)
 *  - src/data/question-bank/subjectLoaders.ts (dynamic loader map + lightweight catalog metadata)
 */

const QUESTION_BANK_DIR = path.resolve(process.cwd(), 'src/data/question-bank');
const SUBJECTS_PACK_DIR = path.join(QUESTION_BANK_DIR, 'subjects');
const INDEX_FILE = path.join(QUESTION_BANK_DIR, 'index.ts');
const SUBJECT_LOADERS_FILE = path.join(QUESTION_BANK_DIR, 'subjectLoaders.ts');
const CATALOG_FILE = path.join(QUESTION_BANK_DIR, 'catalog.json');

// Official JAMB Curriculum Subject Order (all 14 core UTME subjects)
const SUBJECT_PRIORITY_ORDER: string[] = [
  'english-language',
  'mathematics',
  'physics',
  'chemistry',
  'biology',
  'economics',
  'accounting',
  'commerce',
  'government',
  'literature-in-english',
  'christian-religious-studies',
  'islamic-religious-studies',
  'geography',
  'agricultural-science',
];

interface DiscoveredFile {
  subjectSlug: string;
  year: number;
  varName: string;
  importPath: string;
  subjectRelativeImportPath: string;
  isOriginal: boolean;
}

function makeVarPrefix(subjectSlug: string): string {
  return subjectSlug.replace(/[^a-zA-Z0-9]/g, '_');
}

function isPlayableStructuredQuestion(q: any): boolean {
  const id = String(q?.question_id || q?.id || '').trim();
  const ans = String(q?.answer || '').trim().toUpperCase();
  const stem = String(q?.question || '').trim();
  const optA = String(q?.options?.A ?? '').trim();
  const optB = String(q?.options?.B ?? '').trim();
  const optC = String(q?.options?.C ?? '').trim();
  const optD = String(q?.options?.D ?? '').trim();
  if (!id || !['A', 'B', 'C', 'D'].includes(ans) || !stem || !optA || !optB || !optC || !optD) {
    return false;
  }
  const imageUrl =
    typeof q?.image_url === 'string' && q.image_url.trim().length > 0 ? q.image_url.trim() : null;
  const mediaPayload =
    q?.media_payload && typeof q.media_payload === 'object' ? q.media_payload : null;
  return !isQuestionMissingRequiredMedia(stem, imageUrl, mediaPayload);
}

function normalizeAndSortEnvelopeFile(filePath: string) {
  if (!fs.existsSync(filePath)) return null;
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const questions = Array.isArray(raw.questions) ? raw.questions : [];

  questions.sort(
    (a: any, b: any) => (Number(a.question_number) || 0) - (Number(b.question_number) || 0)
  );

  const orderedEnvelope = {
    id: raw.id,
    variant: raw.variant,
    subject: raw.subject,
    subject_slug: raw.subject_slug,
    year: Number(raw.year),
    total_questions: questions.length,
    questions,
  };

  fs.writeFileSync(filePath, JSON.stringify(orderedEnvelope, null, 2) + '\n', 'utf8');
  return orderedEnvelope;
}

function main() {
  const rawSubjects = fs
    .readdirSync(QUESTION_BANK_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'subjects')
    .map((d) => d.name);

  const subjects = rawSubjects.sort((a, b) => {
    const idxA = SUBJECT_PRIORITY_ORDER.indexOf(a);
    const idxB = SUBJECT_PRIORITY_ORDER.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.localeCompare(b);
  });

  if (!fs.existsSync(SUBJECTS_PACK_DIR)) {
    fs.mkdirSync(SUBJECTS_PACK_DIR, { recursive: true });
  }

  const discovered: DiscoveredFile[] = [];
  const catalogSubjects: any[] = [];
  let grandTotalOriginalQuestions = 0;
  let grandTotalDiagrams = 0;

  for (const subject of subjects) {
    const subjectDir = path.join(QUESTION_BANK_DIR, subject);
    const years = fs
      .readdirSync(subjectDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d{4}$/.test(d.name))
      .map((d) => d.name)
      .sort((a, b) => Number(a) - Number(b));

    const prefix = makeVarPrefix(subject);
    let subjectDisplayName = subject;
    let subjectQuestionsTotal = 0;
    let subjectDiagramsTotal = 0;
    const yearEntries: any[] = [];
    const subjectFiles: DiscoveredFile[] = [];

    for (const year of years) {
      const yrNum = Number(year);
      const origPath = path.join(subjectDir, year, 'original', 'questions.json');
      let origCount = 0;
      let playableOrigCount = 0;
      let diagCount = 0;

      if (fs.existsSync(origPath)) {
        const env = normalizeAndSortEnvelopeFile(origPath);
        if (env) {
          subjectDisplayName = env.subject || subjectDisplayName;
          origCount = env.total_questions;
          const seenPlayableIds = new Set<string>();
          for (const q of env.questions) {
            if (!isPlayableStructuredQuestion(q)) continue;
            const qid = String(q?.question_id || q?.id || '').trim();
            if (!seenPlayableIds.has(qid)) {
              seenPlayableIds.add(qid);
              playableOrigCount += 1;
            }
          }
          diagCount = env.questions.filter((q: any) => Boolean(q.image_url)).length;
          subjectQuestionsTotal += origCount;
          subjectDiagramsTotal += diagCount;
        }
        const entry: DiscoveredFile = {
          subjectSlug: subject,
          year: yrNum,
          varName: `${prefix}_${year}_Orig`,
          importPath: `./${subject}/${year}/original/questions.json`,
          subjectRelativeImportPath: `../${subject}/${year}/original/questions.json`,
          isOriginal: true,
        };
        discovered.push(entry);
        subjectFiles.push(entry);
      }

      for (const twinNum of ['1', '2', '3']) {
        const twinPath = path.join(
          subjectDir,
          year,
          'twin',
          `twin${twinNum}`,
          'questions.json'
        );
        if (fs.existsSync(twinPath)) {
          normalizeAndSortEnvelopeFile(twinPath);
          const entry: DiscoveredFile = {
            subjectSlug: subject,
            year: yrNum,
            varName: `${prefix}_${year}_Twin${twinNum}`,
            importPath: `./${subject}/${year}/twin/twin${twinNum}/questions.json`,
            subjectRelativeImportPath: `../${subject}/${year}/twin/twin${twinNum}/questions.json`,
            isOriginal: false,
          };
          discovered.push(entry);
          subjectFiles.push(entry);
        }
      }

      yearEntries.push({
        year: yrNum,
        original_questions: origCount,
        playable_original_questions: playableOrigCount,
        diagrams: diagCount,
        paths: {
          original: `src/data/question-bank/${subject}/${year}/original/questions.json`,
          twin1_simple: `src/data/question-bank/${subject}/${year}/twin/twin1/questions.json`,
          twin2_medium: `src/data/question-bank/${subject}/${year}/twin/twin2/questions.json`,
          twin3_hard: `src/data/question-bank/${subject}/${year}/twin/twin3/questions.json`,
        },
      });
    }

    grandTotalOriginalQuestions += subjectQuestionsTotal;
    grandTotalDiagrams += subjectDiagramsTotal;

    catalogSubjects.push({
      order: catalogSubjects.length + 1,
      subject: subjectDisplayName,
      subject_slug: subject,
      years_extracted: years.map(Number),
      total_years: years.length,
      total_original_questions: subjectQuestionsTotal,
      total_diagrams: subjectDiagramsTotal,
      years: yearEntries,
    });

    // Generate lazy per-subject chunk module (`src/data/question-bank/subjects/<slug>.ts`)
    const subjImports = subjectFiles
      .map((d) => `import ${d.varName} from '${d.subjectRelativeImportPath}';`)
      .join('\n');
    const subjOrigList = subjectFiles
      .filter((d) => d.isOriginal)
      .map((d) => `  ${d.varName} as YearQuestionFileEnvelope,`)
      .join('\n');
    const subjTwinList = subjectFiles
      .filter((d) => !d.isOriginal)
      .map((d) => `  ${d.varName} as YearQuestionFileEnvelope,`)
      .join('\n');

    const subjectPackCode = `import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

${subjImports}

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
${subjOrigList}
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
${subjTwinList}
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
`;
    fs.writeFileSync(path.join(SUBJECTS_PACK_DIR, `${subject}.ts`), subjectPackCode, 'utf8');
  }

  // Write master catalog.json
  const catalogPayload = {
    database: 'SABI JAMB UTME Structured Question Bank',
    total_subjects: catalogSubjects.length,
    total_subject_years: discovered.filter((d) => d.isOriginal).length,
    total_json_files: discovered.length,
    total_original_questions: grandTotalOriginalQuestions,
    total_diagrams: grandTotalDiagrams,
    subjects: catalogSubjects,
  };
  fs.writeFileSync(CATALOG_FILE, JSON.stringify(catalogPayload, null, 2) + '\n', 'utf8');

  // Write lazy dynamic loader index (`src/data/question-bank/subjectLoaders.ts`)
  const loaderEntries = subjects
    .map(
      (slug) =>
        `  '${slug}': () => import('./subjects/${slug}').then((mod) => mod.loadSubjectQuestions()),`
    )
    .join('\n');

  const catalogLightMetadata = catalogSubjects.map((s) => ({
    subject: s.subject,
    subjectSlug: s.subject_slug,
    years: s.years.map((y: any) => ({
      year: y.year,
      originalQuestions: y.playable_original_questions ?? y.original_questions,
    })),
  }));

  const subjectLoadersCode = `import type { Question } from '../../types';

export interface CatalogSubjectYearMeta {
  year: number;
  originalQuestions: number;
}

export interface CatalogSubjectMeta {
  subject: string;
  subjectSlug: string;
  years: CatalogSubjectYearMeta[];
}

export const CATALOG_SUBJECT_METADATA: CatalogSubjectMeta[] = ${JSON.stringify(
    catalogLightMetadata,
    null,
    2
  )};

export const SUBJECT_QUESTION_PACK_LOADERS: Record<string, () => Promise<Question[]>> = {
${loaderEntries}
};

export async function loadSubjectQuestionPackBySlug(slug: string): Promise<Question[]> {
  const loader = SUBJECT_QUESTION_PACK_LOADERS[slug];
  if (!loader) return [];
  return loader();
}
`;
  fs.writeFileSync(SUBJECT_LOADERS_FILE, subjectLoadersCode, 'utf8');

  // Write full server/CLI index (`src/data/question-bank/index.ts`)
  const importsBlock = discovered
    .map((d) => `import ${d.varName} from '${d.importPath}';`)
    .join('\n');

  const origList = discovered
    .filter((d) => d.isOriginal)
    .map((d) => `  ${d.varName} as YearQuestionFileEnvelope,`)
    .join('\n');

  const twinList = discovered
    .filter((d) => !d.isOriginal)
    .map((d) => `  ${d.varName} as YearQuestionFileEnvelope,`)
    .join('\n');

  const code = `import type { Question } from '../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  toRuntimeQuestion,
  type QuestionVariantFolder,
  type StructuredJambQuestionItem,
  type TwinDifficultyId,
  type YearQuestionBundle,
  type YearQuestionFileEnvelope,
} from './runtimeTransform';

${importsBlock}

export type {
  QuestionVariantFolder,
  StructuredJambQuestionItem,
  TwinDifficultyId,
  YearQuestionBundle,
  YearQuestionFileEnvelope,
};
export { toRuntimeQuestion };

const REGISTERED_ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
${origList}
];

const REGISTERED_TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
${twinList}
];

/**
 * Builds the complete indexed hierarchy:
 * Subject -> Year -> { original, twin: { twin1 (simple), twin2 (medium), twin3 (hard) } }
 */
export function getStructuredQuestionBank(): Record<string, Record<number, YearQuestionBundle>> {
  const tree: Record<string, Record<number, YearQuestionBundle>> = {};

  const ensureNode = (env: YearQuestionFileEnvelope): YearQuestionBundle => {
    const slug = env.subject_slug;
    if (!tree[slug]) tree[slug] = {};
    if (!tree[slug][env.year]) {
      tree[slug][env.year] = {
        subject: env.subject,
        subjectSlug: slug,
        year: env.year,
        original: [],
        twin: {
          twin1: [],
          twin2: [],
          twin3: [],
        },
      };
    }
    return tree[slug][env.year];
  };

  REGISTERED_ORIGINAL_ENVELOPES.forEach((env) => {
    if (!env || !Array.isArray(env.questions)) return;
    const node = ensureNode(env);
    node.original.push(...env.questions);
  });

  REGISTERED_TWIN_ENVELOPES.forEach((env) => {
    if (!env || !Array.isArray(env.questions)) return;
    const node = ensureNode(env);
    if (env.variant === 'twin1' || env.id === 'simple') {
      node.twin.twin1.push(...env.questions);
    } else if (env.variant === 'twin2' || env.id === 'medium') {
      node.twin.twin2.push(...env.questions);
    } else if (env.variant === 'twin3' || env.id === 'hard') {
      node.twin.twin3.push(...env.questions);
    }
  });

  return tree;
}

/**
 * Returns all questions (Originals + Simple/Medium/Hard Twins) flattened into runtime Question objects,
 * enriched with cross-year concept fingerprints (\`content_hash\`, \`appeared_years\`) and \`passage_group_id\`.
 */
export function getAllStructuredQuestionsAsRuntime(): Question[] {
  return convertEnvelopesToRuntimeQuestions(
    REGISTERED_ORIGINAL_ENVELOPES,
    REGISTERED_TWIN_ENVELOPES
  );
}
`;

  fs.writeFileSync(INDEX_FILE, code, 'utf8');
  console.log(
    `[SABI Question Bank Indexer] Arranged & registered ${discovered.filter((d) => d.isOriginal).length} subject-year original files and ${discovered.filter((d) => !d.isOriginal).length} twin files (${grandTotalOriginalQuestions} total Original questions) + ${subjects.length} lazy subject packs.`
  );
}

main();
