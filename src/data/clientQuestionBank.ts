import type { Question, SubjectName } from '../types';
import {
  computeQuestionContentHash,
  toSubjectSlug,
} from '../utils/questionFingerprinting';
import { BASE_SEED_QUESTIONS } from './baseStarterQuestions';
import { CURATED_STARTER_QUESTIONS } from './curatedStarterQuestions';
import {
  CATALOG_SUBJECT_METADATA,
  loadSubjectQuestionPackBySlug,
} from './question-bank/subjectLoaders';

const PREFIX_TO_SUBJECT_SLUG: Record<string, string> = {
  ENG: 'english-language',
  MTH: 'mathematics',
  MAT: 'mathematics',
  PHY: 'physics',
  CHM: 'chemistry',
  CHE: 'chemistry',
  BIO: 'biology',
  ECO: 'economics',
  ACC: 'accounting',
  FIN: 'accounting',
  COM: 'commerce',
  GOV: 'government',
  LIT: 'literature-in-english',
  CRS: 'christian-religious-studies',
  CRK: 'christian-religious-studies',
  IRS: 'islamic-religious-studies',
  IRK: 'islamic-religious-studies',
  GEO: 'geography',
  AGR: 'agricultural-science',
};

function convertCuratedToRuntimeQuestion(
  q: (typeof CURATED_STARTER_QUESTIONS)[number]
): Question {
  return {
    id: q.id,
    exam_type: 'JAMB',
    subject: q.subjectCanonical as SubjectName,
    topic: q.topicLabel,
    subtopic: q.topicLabel,
    year: q.year || 2020,
    section: q.section || null,
    passage_group_id: q.passageGroupId || null,
    image_url: q.imageUrl || null,
    media_type: q.mediaType || 'none',
    media_payload: q.mediaPayload || null,
    variant: q.variant || 'twin2',
    parent_question_id: q.parentQuestionId || null,
    content_hash:
      q.contentHash ||
      computeQuestionContentHash(q.subjectCanonical, q.question, q.options),
    appeared_years: q.appearedYears || [q.year || 2020],
    question: q.question,
    options: q.options,
    answer: q.answer,
    explanation: q.explanationFull,
    explanation_short: q.explanationShort,
    explanation_pidgin: q.explanationPidgin,
    difficulty: q.difficulty || 'medium',
    concepts: [q.topicLabel.toLowerCase()],
    source: q.year ? `JAMB ${q.year} Curated` : 'SABI Curated Practice',
    status: 'verified',
    confidence_score: 1.0,
    created_at: '2026-11-19T00:00:00Z',
  };
}

const LIGHTWEIGHT_STARTER_QUESTIONS: Question[] = [
  ...BASE_SEED_QUESTIONS,
  ...CURATED_STARTER_QUESTIONS.map(convertCuratedToRuntimeQuestion),
];

const STARTER_PLACEHOLDER_IDS = new Set(LIGHTWEIGHT_STARTER_QUESTIONS.map((q) => q.id));

export function isStarterPlaceholderQuestionId(id: string): boolean {
  return STARTER_PLACEHOLDER_IDS.has(id);
}

const hydratedById = new Map<string, Question>();
const loadedSlugs = new Set<string>();
const inFlightLoads = new Map<string, Promise<Question[]>>();
let seedRevision = 0;
let combinedQuestionsCache: Question[] | null = null;

for (const starter of LIGHTWEIGHT_STARTER_QUESTIONS) {
  if (!hydratedById.has(starter.id)) {
    hydratedById.set(starter.id, starter);
  }
}

export function getClientSeedQuestionsRevision(): number {
  return seedRevision;
}

export function getLoadedSubjectSlugs(): string[] {
  return Array.from(loadedSlugs);
}

/**
 * Synchronous lightweight seed accessor (starts with ~95 verified starter questions
 * covering all 14 JAMB subjects, then seamlessly expands as subject packs hydrate).
 */
export function getClientSeedQuestions(): Question[] {
  if (!combinedQuestionsCache) {
    // Place newly hydrated structured questions before starter fallbacks so authentic past papers rank cleanly
    const structured: Question[] = [];
    const starters: Question[] = [];
    const starterIds = new Set(LIGHTWEIGHT_STARTER_QUESTIONS.map((q) => q.id));
    for (const q of hydratedById.values()) {
      if (starterIds.has(q.id)) starters.push(q);
      else structured.push(q);
    }
    combinedQuestionsCache = [...structured, ...starters];
  }
  return combinedQuestionsCache;
}

/**
 * Dynamically imports only the requested subject question-bank chunks (lazy Vite splits)
 * so learners never download the full 3+ MB multi-subject database upfront.
 */
export async function preloadQuestionBankSubjects(subjects: string[]): Promise<number> {
  const targetSlugs = Array.from(
    new Set(
      (subjects || [])
        .map((s) => toSubjectSlug(s))
        .filter((slug) => Boolean(slug))
    )
  );

  const pendingSlugs = targetSlugs.filter((slug) => !loadedSlugs.has(slug));
  if (pendingSlugs.length === 0) return seedRevision;

  let addedAny = false;

  await Promise.all(
    pendingSlugs.map(async (slug) => {
      let promise = inFlightLoads.get(slug);
      if (!promise) {
        promise = loadSubjectQuestionPackBySlug(slug);
        inFlightLoads.set(slug, promise);
      }
      try {
        const items = await promise;
        loadedSlugs.add(slug);
        if (items.length > 0) {
          for (const item of items) {
            hydratedById.set(item.id, item);
          }
          addedAny = true;
        }
      } catch {
        // Offline or missing chunk — leave starter fallback intact
      } finally {
        inFlightLoads.delete(slug);
      }
    })
  );

  if (addedAny) {
    seedRevision += 1;
    combinedQuestionsCache = null;
  }

  return seedRevision;
}

/**
 * Synchronous lightweight lookup of available CBT past years across the student's
 * 4 selected subjects using pre-indexed `CATALOG_SUBJECT_METADATA`.
 */
export function getCatalogAvailableCbtYears(chosenSubjects: string[]): Array<{
  year: number;
  matchedSubjectsCount: number;
  matchedSubjects: string[];
  questionCount: number;
}> {
  const orderedSubjects = Array.from(
    new Set([
      'English Language',
      ...chosenSubjects.filter((s) => s && s !== 'English Language'),
    ])
  ).slice(0, 4);
  const slugToChosen = new Map<string, string>();
  for (const subj of orderedSubjects) {
    slugToChosen.set(toSubjectSlug(subj), subj);
  }

  const byYear = new Map<number, { subjects: Set<string>; count: number }>();

  for (const meta of CATALOG_SUBJECT_METADATA) {
    const matchedName = slugToChosen.get(meta.subjectSlug);
    if (!matchedName) continue;
    for (const yr of meta.years) {
      if (!yr || yr.year < 2000 || yr.originalQuestions <= 0) continue;
      const entry = byYear.get(yr.year) || { subjects: new Set<string>(), count: 0 };
      entry.subjects.add(meta.subject || matchedName);
      entry.count += yr.originalQuestions;
      byYear.set(yr.year, entry);
    }
  }

  return Array.from(byYear.entries())
    .map(([year, info]) => ({
      year,
      matchedSubjectsCount: info.subjects.size,
      matchedSubjects: Array.from(info.subjects),
      questionCount: info.count,
    }))
    .sort((a, b) => b.matchedSubjectsCount - a.matchedSubjectsCount || b.year - a.year);
}

/**
 * Resolves a canonical question ID locally; if not in the lightweight starter set,
 * infers the single subject pack from its ID prefix (e.g. `CHM-2020-ORIG-Q01`)
 * and lazy-loads only that subject chunk.
 */
export async function resolveLocalSeedQuestionAsync(
  canonicalOrRawId: string
): Promise<Question | null> {
  const needle = String(canonicalOrRawId || '').trim().toLowerCase();
  if (!needle) return null;

  const findInHydrated = (): Question | null => {
    for (const q of getClientSeedQuestions()) {
      if (q.id.toLowerCase() === needle) return q;
    }
    return null;
  };

  const immediate = findInHydrated();
  if (immediate) return immediate;

  const prefixMatch = /^([A-Za-z]{3})-/.exec(canonicalOrRawId.trim());
  const inferredSlug = prefixMatch ? PREFIX_TO_SUBJECT_SLUG[prefixMatch[1].toUpperCase()] : null;
  if (inferredSlug) {
    await preloadQuestionBankSubjects([inferredSlug]);
    return findInHydrated();
  }

  return null;
}
