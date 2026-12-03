import type {
  Question,
  QuestionMediaPayload,
  QuestionMediaType,
  QuestionVariantType,
  SubjectName,
} from '../../types';
import {
  buildAppearedYearsIndex,
  computePassageGroupId,
  computeQuestionContentHash,
  inferQuestionMediaType,
  toSubjectSlug,
} from '../../utils/questionFingerprinting';

export type TwinDifficultyId = 'original' | 'simple' | 'medium' | 'hard';
export type QuestionVariantFolder = 'original' | 'twin1' | 'twin2' | 'twin3';

export interface StructuredJambQuestionItem {
  question_number: number;
  question_id: string;
  canonical_id: string;
  aloc_id?: string;
  parent_question_id?: string;
  difficulty_id: TwinDifficultyId;
  subject: SubjectName;
  year: number;
  topic: string;
  subtopic: string;
  section?: string | null;
  passage_group_id?: string | null;
  image_url?: string | null;
  media_type?: QuestionMediaType;
  media_payload?: QuestionMediaPayload | null;
  content_hash?: string | null;
  appeared_years?: number[];
  question: string;
  options: {
    A: string;
    B: string;
    C: string;
    D: string;
  };
  answer: 'A' | 'B' | 'C' | 'D';
  explanation: string;
  explanation_short: string;
  explanation_pidgin: string;
}

export interface YearQuestionFileEnvelope {
  /**
   * Differentiates the file difficulty mode:
   * - "original" for <subject>/<year>/original/questions.json
   * - "simple"   for <subject>/<year>/twin/twin1/questions.json
   * - "medium"   for <subject>/<year>/twin/twin2/questions.json
   * - "hard"     for <subject>/<year>/twin/twin3/questions.json
   */
  id: TwinDifficultyId;
  variant: QuestionVariantFolder;
  subject: SubjectName;
  subject_slug: string;
  year: number;
  total_questions?: number;
  questions: StructuredJambQuestionItem[];
}

export interface YearQuestionBundle {
  subject: SubjectName;
  subjectSlug: string;
  year: number;
  original: StructuredJambQuestionItem[];
  twin: {
    twin1: StructuredJambQuestionItem[]; // id = "simple"
    twin2: StructuredJambQuestionItem[]; // id = "medium"
    twin3: StructuredJambQuestionItem[]; // id = "hard"
  };
}

/**
 * Converts a StructuredJambQuestionItem from the .json folder hierarchy
 * into the runtime Question interface consumed by CBT, Custom, and Smart Practice.
 */
export function toRuntimeQuestion(
  item: StructuredJambQuestionItem,
  appearedYearsLookup?: Map<string, number[]>
): Question {
  const mappedDifficulty: 'easy' | 'medium' | 'hard' =
    item.difficulty_id === 'simple'
      ? 'easy'
      : item.difficulty_id === 'hard'
      ? 'hard'
      : 'medium';

  const variant: QuestionVariantType =
    item.difficulty_id === 'simple'
      ? 'twin1'
      : item.difficulty_id === 'medium'
      ? 'twin2'
      : item.difficulty_id === 'hard'
      ? 'twin3'
      : 'original';

  const subjectSlug = toSubjectSlug(item.subject);
  const contentHash =
    item.content_hash ||
    computeQuestionContentHash(item.subject, item.question, item.options);
  const passageGroupId =
    item.passage_group_id ||
    computePassageGroupId(subjectSlug, item.year, item.section);
  const mediaType = inferQuestionMediaType({
    image_url: item.image_url,
    media_type: item.media_type,
    media_payload: item.media_payload,
  });
  const linkedYears =
    (Array.isArray(item.appeared_years) && item.appeared_years.length > 0
      ? item.appeared_years
      : appearedYearsLookup?.get(contentHash)) || [item.year];

  return {
    id: item.question_id,
    exam_type: 'JAMB',
    subject: item.subject,
    topic: item.topic,
    subtopic: item.subtopic,
    year: item.year,
    section: item.section || null,
    passage_group_id: passageGroupId,
    image_url: item.image_url || null,
    media_type: mediaType,
    media_payload: item.media_payload || null,
    variant,
    parent_question_id: item.parent_question_id || null,
    content_hash: contentHash,
    appeared_years: linkedYears,
    question: item.question,
    options: item.options,
    answer: item.answer,
    explanation: item.explanation,
    explanation_short: item.explanation_short,
    explanation_pidgin: item.explanation_pidgin,
    difficulty: mappedDifficulty,
    concepts: [item.topic.toLowerCase(), item.subtopic.toLowerCase()],
    source:
      item.difficulty_id === 'original'
        ? `JAMB ${item.year} Original`
        : `JAMB ${item.year} Twin (${item.difficulty_id.toUpperCase()})`,
    status: 'verified',
    confidence_score: 1.0,
    created_at: '2026-11-19T00:00:00Z',
  };
}

export function convertEnvelopesToRuntimeQuestions(
  originalEnvelopes: YearQuestionFileEnvelope[],
  twinEnvelopes: YearQuestionFileEnvelope[]
): Question[] {
  const originalHashes: Array<{ contentHash: string; year: number }> = [];
  for (const env of originalEnvelopes) {
    if (!env?.questions) continue;
    for (const item of env.questions) {
      const hash =
        item.content_hash ||
        computeQuestionContentHash(item.subject, item.question, item.options);
      originalHashes.push({ contentHash: hash, year: item.year });
    }
  }
  const appearedYearsLookup = buildAppearedYearsIndex(originalHashes);

  const results: Question[] = [];
  for (const env of originalEnvelopes) {
    if (env?.questions) {
      results.push(...env.questions.map((item) => toRuntimeQuestion(item, appearedYearsLookup)));
    }
  }
  for (const env of twinEnvelopes) {
    if (env?.questions) {
      results.push(...env.questions.map((item) => toRuntimeQuestion(item, appearedYearsLookup)));
    }
  }
  return results;
}
