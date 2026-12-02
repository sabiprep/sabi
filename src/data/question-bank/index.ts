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

import english_language_2010_Orig from './english-language/2010/original/questions.json';
import english_language_2010_Twin1 from './english-language/2010/twin/twin1/questions.json';
import english_language_2010_Twin2 from './english-language/2010/twin/twin2/questions.json';
import english_language_2010_Twin3 from './english-language/2010/twin/twin3/questions.json';
import english_language_2011_Orig from './english-language/2011/original/questions.json';
import english_language_2011_Twin1 from './english-language/2011/twin/twin1/questions.json';
import english_language_2011_Twin2 from './english-language/2011/twin/twin2/questions.json';
import english_language_2011_Twin3 from './english-language/2011/twin/twin3/questions.json';
import english_language_2012_Orig from './english-language/2012/original/questions.json';
import english_language_2012_Twin1 from './english-language/2012/twin/twin1/questions.json';
import english_language_2012_Twin2 from './english-language/2012/twin/twin2/questions.json';
import english_language_2012_Twin3 from './english-language/2012/twin/twin3/questions.json';
import english_language_2013_Orig from './english-language/2013/original/questions.json';
import english_language_2013_Twin1 from './english-language/2013/twin/twin1/questions.json';
import english_language_2013_Twin2 from './english-language/2013/twin/twin2/questions.json';
import english_language_2013_Twin3 from './english-language/2013/twin/twin3/questions.json';
import english_language_2014_Orig from './english-language/2014/original/questions.json';
import english_language_2014_Twin1 from './english-language/2014/twin/twin1/questions.json';
import english_language_2014_Twin2 from './english-language/2014/twin/twin2/questions.json';
import english_language_2014_Twin3 from './english-language/2014/twin/twin3/questions.json';
import english_language_2015_Orig from './english-language/2015/original/questions.json';
import english_language_2015_Twin1 from './english-language/2015/twin/twin1/questions.json';
import english_language_2015_Twin2 from './english-language/2015/twin/twin2/questions.json';
import english_language_2015_Twin3 from './english-language/2015/twin/twin3/questions.json';
import english_language_2016_Orig from './english-language/2016/original/questions.json';
import english_language_2016_Twin1 from './english-language/2016/twin/twin1/questions.json';
import english_language_2016_Twin2 from './english-language/2016/twin/twin2/questions.json';
import english_language_2016_Twin3 from './english-language/2016/twin/twin3/questions.json';
import english_language_2017_Orig from './english-language/2017/original/questions.json';
import english_language_2017_Twin1 from './english-language/2017/twin/twin1/questions.json';
import english_language_2017_Twin2 from './english-language/2017/twin/twin2/questions.json';
import english_language_2017_Twin3 from './english-language/2017/twin/twin3/questions.json';
import english_language_2018_Orig from './english-language/2018/original/questions.json';
import english_language_2018_Twin1 from './english-language/2018/twin/twin1/questions.json';
import english_language_2018_Twin2 from './english-language/2018/twin/twin2/questions.json';
import english_language_2018_Twin3 from './english-language/2018/twin/twin3/questions.json';
import english_language_2019_Orig from './english-language/2019/original/questions.json';
import english_language_2019_Twin1 from './english-language/2019/twin/twin1/questions.json';
import english_language_2019_Twin2 from './english-language/2019/twin/twin2/questions.json';
import english_language_2019_Twin3 from './english-language/2019/twin/twin3/questions.json';
import english_language_2020_Orig from './english-language/2020/original/questions.json';
import english_language_2020_Twin1 from './english-language/2020/twin/twin1/questions.json';
import english_language_2020_Twin2 from './english-language/2020/twin/twin2/questions.json';
import english_language_2020_Twin3 from './english-language/2020/twin/twin3/questions.json';
import english_language_2021_Orig from './english-language/2021/original/questions.json';
import english_language_2021_Twin1 from './english-language/2021/twin/twin1/questions.json';
import english_language_2021_Twin2 from './english-language/2021/twin/twin2/questions.json';
import english_language_2021_Twin3 from './english-language/2021/twin/twin3/questions.json';
import english_language_2022_Orig from './english-language/2022/original/questions.json';
import english_language_2022_Twin1 from './english-language/2022/twin/twin1/questions.json';
import english_language_2022_Twin2 from './english-language/2022/twin/twin2/questions.json';
import english_language_2022_Twin3 from './english-language/2022/twin/twin3/questions.json';
import mathematics_2010_Orig from './mathematics/2010/original/questions.json';
import mathematics_2010_Twin1 from './mathematics/2010/twin/twin1/questions.json';
import mathematics_2010_Twin2 from './mathematics/2010/twin/twin2/questions.json';
import mathematics_2010_Twin3 from './mathematics/2010/twin/twin3/questions.json';
import mathematics_2011_Orig from './mathematics/2011/original/questions.json';
import mathematics_2011_Twin1 from './mathematics/2011/twin/twin1/questions.json';
import mathematics_2011_Twin2 from './mathematics/2011/twin/twin2/questions.json';
import mathematics_2011_Twin3 from './mathematics/2011/twin/twin3/questions.json';
import mathematics_2012_Orig from './mathematics/2012/original/questions.json';
import mathematics_2012_Twin1 from './mathematics/2012/twin/twin1/questions.json';
import mathematics_2012_Twin2 from './mathematics/2012/twin/twin2/questions.json';
import mathematics_2012_Twin3 from './mathematics/2012/twin/twin3/questions.json';
import mathematics_2013_Orig from './mathematics/2013/original/questions.json';
import mathematics_2013_Twin1 from './mathematics/2013/twin/twin1/questions.json';
import mathematics_2013_Twin2 from './mathematics/2013/twin/twin2/questions.json';
import mathematics_2013_Twin3 from './mathematics/2013/twin/twin3/questions.json';
import mathematics_2014_Orig from './mathematics/2014/original/questions.json';
import mathematics_2014_Twin1 from './mathematics/2014/twin/twin1/questions.json';
import mathematics_2014_Twin2 from './mathematics/2014/twin/twin2/questions.json';
import mathematics_2014_Twin3 from './mathematics/2014/twin/twin3/questions.json';
import mathematics_2015_Orig from './mathematics/2015/original/questions.json';
import mathematics_2015_Twin1 from './mathematics/2015/twin/twin1/questions.json';
import mathematics_2015_Twin2 from './mathematics/2015/twin/twin2/questions.json';
import mathematics_2015_Twin3 from './mathematics/2015/twin/twin3/questions.json';
import mathematics_2016_Orig from './mathematics/2016/original/questions.json';
import mathematics_2016_Twin1 from './mathematics/2016/twin/twin1/questions.json';
import mathematics_2016_Twin2 from './mathematics/2016/twin/twin2/questions.json';
import mathematics_2016_Twin3 from './mathematics/2016/twin/twin3/questions.json';
import mathematics_2017_Orig from './mathematics/2017/original/questions.json';
import mathematics_2017_Twin1 from './mathematics/2017/twin/twin1/questions.json';
import mathematics_2017_Twin2 from './mathematics/2017/twin/twin2/questions.json';
import mathematics_2017_Twin3 from './mathematics/2017/twin/twin3/questions.json';
import mathematics_2018_Orig from './mathematics/2018/original/questions.json';
import mathematics_2018_Twin1 from './mathematics/2018/twin/twin1/questions.json';
import mathematics_2018_Twin2 from './mathematics/2018/twin/twin2/questions.json';
import mathematics_2018_Twin3 from './mathematics/2018/twin/twin3/questions.json';
import mathematics_2019_Orig from './mathematics/2019/original/questions.json';
import mathematics_2019_Twin1 from './mathematics/2019/twin/twin1/questions.json';
import mathematics_2019_Twin2 from './mathematics/2019/twin/twin2/questions.json';
import mathematics_2019_Twin3 from './mathematics/2019/twin/twin3/questions.json';
import mathematics_2020_Orig from './mathematics/2020/original/questions.json';
import mathematics_2020_Twin1 from './mathematics/2020/twin/twin1/questions.json';
import mathematics_2020_Twin2 from './mathematics/2020/twin/twin2/questions.json';
import mathematics_2020_Twin3 from './mathematics/2020/twin/twin3/questions.json';
import mathematics_2021_Orig from './mathematics/2021/original/questions.json';
import mathematics_2021_Twin1 from './mathematics/2021/twin/twin1/questions.json';
import mathematics_2021_Twin2 from './mathematics/2021/twin/twin2/questions.json';
import mathematics_2021_Twin3 from './mathematics/2021/twin/twin3/questions.json';
import mathematics_2022_Orig from './mathematics/2022/original/questions.json';
import mathematics_2022_Twin1 from './mathematics/2022/twin/twin1/questions.json';
import mathematics_2022_Twin2 from './mathematics/2022/twin/twin2/questions.json';
import mathematics_2022_Twin3 from './mathematics/2022/twin/twin3/questions.json';
import mathematics_2023_Orig from './mathematics/2023/original/questions.json';
import mathematics_2023_Twin1 from './mathematics/2023/twin/twin1/questions.json';
import mathematics_2023_Twin2 from './mathematics/2023/twin/twin2/questions.json';
import mathematics_2023_Twin3 from './mathematics/2023/twin/twin3/questions.json';
import mathematics_2024_Orig from './mathematics/2024/original/questions.json';
import mathematics_2024_Twin1 from './mathematics/2024/twin/twin1/questions.json';
import mathematics_2024_Twin2 from './mathematics/2024/twin/twin2/questions.json';
import mathematics_2024_Twin3 from './mathematics/2024/twin/twin3/questions.json';
import mathematics_2025_Orig from './mathematics/2025/original/questions.json';
import mathematics_2025_Twin1 from './mathematics/2025/twin/twin1/questions.json';
import mathematics_2025_Twin2 from './mathematics/2025/twin/twin2/questions.json';
import mathematics_2025_Twin3 from './mathematics/2025/twin/twin3/questions.json';
import mathematics_2026_Orig from './mathematics/2026/original/questions.json';
import mathematics_2026_Twin1 from './mathematics/2026/twin/twin1/questions.json';
import mathematics_2026_Twin2 from './mathematics/2026/twin/twin2/questions.json';
import mathematics_2026_Twin3 from './mathematics/2026/twin/twin3/questions.json';
import physics_2019_Orig from './physics/2019/original/questions.json';
import physics_2019_Twin1 from './physics/2019/twin/twin1/questions.json';
import physics_2019_Twin2 from './physics/2019/twin/twin2/questions.json';
import physics_2019_Twin3 from './physics/2019/twin/twin3/questions.json';
import physics_2020_Orig from './physics/2020/original/questions.json';
import physics_2020_Twin1 from './physics/2020/twin/twin1/questions.json';
import physics_2020_Twin2 from './physics/2020/twin/twin2/questions.json';
import physics_2020_Twin3 from './physics/2020/twin/twin3/questions.json';
import chemistry_2019_Orig from './chemistry/2019/original/questions.json';
import chemistry_2019_Twin1 from './chemistry/2019/twin/twin1/questions.json';
import chemistry_2019_Twin2 from './chemistry/2019/twin/twin2/questions.json';
import chemistry_2019_Twin3 from './chemistry/2019/twin/twin3/questions.json';
import chemistry_2020_Orig from './chemistry/2020/original/questions.json';
import chemistry_2020_Twin1 from './chemistry/2020/twin/twin1/questions.json';
import chemistry_2020_Twin2 from './chemistry/2020/twin/twin2/questions.json';
import chemistry_2020_Twin3 from './chemistry/2020/twin/twin3/questions.json';
import biology_2011_Orig from './biology/2011/original/questions.json';
import biology_2011_Twin1 from './biology/2011/twin/twin1/questions.json';
import biology_2011_Twin2 from './biology/2011/twin/twin2/questions.json';
import biology_2011_Twin3 from './biology/2011/twin/twin3/questions.json';
import biology_2012_Orig from './biology/2012/original/questions.json';
import biology_2012_Twin1 from './biology/2012/twin/twin1/questions.json';
import biology_2012_Twin2 from './biology/2012/twin/twin2/questions.json';
import biology_2012_Twin3 from './biology/2012/twin/twin3/questions.json';
import economics_2009_Orig from './economics/2009/original/questions.json';
import economics_2009_Twin1 from './economics/2009/twin/twin1/questions.json';
import economics_2009_Twin2 from './economics/2009/twin/twin2/questions.json';
import economics_2009_Twin3 from './economics/2009/twin/twin3/questions.json';
import economics_2010_Orig from './economics/2010/original/questions.json';
import economics_2010_Twin1 from './economics/2010/twin/twin1/questions.json';
import economics_2010_Twin2 from './economics/2010/twin/twin2/questions.json';
import economics_2010_Twin3 from './economics/2010/twin/twin3/questions.json';
import accounting_2019_Orig from './accounting/2019/original/questions.json';
import accounting_2019_Twin1 from './accounting/2019/twin/twin1/questions.json';
import accounting_2019_Twin2 from './accounting/2019/twin/twin2/questions.json';
import accounting_2019_Twin3 from './accounting/2019/twin/twin3/questions.json';
import accounting_2020_Orig from './accounting/2020/original/questions.json';
import accounting_2020_Twin1 from './accounting/2020/twin/twin1/questions.json';
import accounting_2020_Twin2 from './accounting/2020/twin/twin2/questions.json';
import accounting_2020_Twin3 from './accounting/2020/twin/twin3/questions.json';
import commerce_2016_Orig from './commerce/2016/original/questions.json';
import commerce_2016_Twin1 from './commerce/2016/twin/twin1/questions.json';
import commerce_2016_Twin2 from './commerce/2016/twin/twin2/questions.json';
import commerce_2016_Twin3 from './commerce/2016/twin/twin3/questions.json';
import government_2019_Orig from './government/2019/original/questions.json';
import government_2019_Twin1 from './government/2019/twin/twin1/questions.json';
import government_2019_Twin2 from './government/2019/twin/twin2/questions.json';
import government_2019_Twin3 from './government/2019/twin/twin3/questions.json';
import government_2020_Orig from './government/2020/original/questions.json';
import government_2020_Twin1 from './government/2020/twin/twin1/questions.json';
import government_2020_Twin2 from './government/2020/twin/twin2/questions.json';
import government_2020_Twin3 from './government/2020/twin/twin3/questions.json';
import literature_in_english_2020_Orig from './literature-in-english/2020/original/questions.json';
import literature_in_english_2020_Twin1 from './literature-in-english/2020/twin/twin1/questions.json';
import literature_in_english_2020_Twin2 from './literature-in-english/2020/twin/twin2/questions.json';
import literature_in_english_2020_Twin3 from './literature-in-english/2020/twin/twin3/questions.json';
import christian_religious_studies_2019_Orig from './christian-religious-studies/2019/original/questions.json';
import christian_religious_studies_2019_Twin1 from './christian-religious-studies/2019/twin/twin1/questions.json';
import christian_religious_studies_2019_Twin2 from './christian-religious-studies/2019/twin/twin2/questions.json';
import christian_religious_studies_2019_Twin3 from './christian-religious-studies/2019/twin/twin3/questions.json';
import geography_2020_Orig from './geography/2020/original/questions.json';
import geography_2020_Twin1 from './geography/2020/twin/twin1/questions.json';
import geography_2020_Twin2 from './geography/2020/twin/twin2/questions.json';
import geography_2020_Twin3 from './geography/2020/twin/twin3/questions.json';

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

const REGISTERED_ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  english_language_2010_Orig as YearQuestionFileEnvelope,
  english_language_2011_Orig as YearQuestionFileEnvelope,
  english_language_2012_Orig as YearQuestionFileEnvelope,
  english_language_2013_Orig as YearQuestionFileEnvelope,
  english_language_2014_Orig as YearQuestionFileEnvelope,
  english_language_2015_Orig as YearQuestionFileEnvelope,
  english_language_2016_Orig as YearQuestionFileEnvelope,
  english_language_2017_Orig as YearQuestionFileEnvelope,
  english_language_2018_Orig as YearQuestionFileEnvelope,
  english_language_2019_Orig as YearQuestionFileEnvelope,
  english_language_2020_Orig as YearQuestionFileEnvelope,
  english_language_2021_Orig as YearQuestionFileEnvelope,
  english_language_2022_Orig as YearQuestionFileEnvelope,
  mathematics_2010_Orig as YearQuestionFileEnvelope,
  mathematics_2011_Orig as YearQuestionFileEnvelope,
  mathematics_2012_Orig as YearQuestionFileEnvelope,
  mathematics_2013_Orig as YearQuestionFileEnvelope,
  mathematics_2014_Orig as YearQuestionFileEnvelope,
  mathematics_2015_Orig as YearQuestionFileEnvelope,
  mathematics_2016_Orig as YearQuestionFileEnvelope,
  mathematics_2017_Orig as YearQuestionFileEnvelope,
  mathematics_2018_Orig as YearQuestionFileEnvelope,
  mathematics_2019_Orig as YearQuestionFileEnvelope,
  mathematics_2020_Orig as YearQuestionFileEnvelope,
  mathematics_2021_Orig as YearQuestionFileEnvelope,
  mathematics_2022_Orig as YearQuestionFileEnvelope,
  mathematics_2023_Orig as YearQuestionFileEnvelope,
  mathematics_2024_Orig as YearQuestionFileEnvelope,
  mathematics_2025_Orig as YearQuestionFileEnvelope,
  mathematics_2026_Orig as YearQuestionFileEnvelope,
  physics_2019_Orig as YearQuestionFileEnvelope,
  physics_2020_Orig as YearQuestionFileEnvelope,
  chemistry_2019_Orig as YearQuestionFileEnvelope,
  chemistry_2020_Orig as YearQuestionFileEnvelope,
  biology_2011_Orig as YearQuestionFileEnvelope,
  biology_2012_Orig as YearQuestionFileEnvelope,
  economics_2009_Orig as YearQuestionFileEnvelope,
  economics_2010_Orig as YearQuestionFileEnvelope,
  accounting_2019_Orig as YearQuestionFileEnvelope,
  accounting_2020_Orig as YearQuestionFileEnvelope,
  commerce_2016_Orig as YearQuestionFileEnvelope,
  government_2019_Orig as YearQuestionFileEnvelope,
  government_2020_Orig as YearQuestionFileEnvelope,
  literature_in_english_2020_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Orig as YearQuestionFileEnvelope,
  geography_2020_Orig as YearQuestionFileEnvelope,
];

const REGISTERED_TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  english_language_2010_Twin1 as YearQuestionFileEnvelope,
  english_language_2010_Twin2 as YearQuestionFileEnvelope,
  english_language_2010_Twin3 as YearQuestionFileEnvelope,
  english_language_2011_Twin1 as YearQuestionFileEnvelope,
  english_language_2011_Twin2 as YearQuestionFileEnvelope,
  english_language_2011_Twin3 as YearQuestionFileEnvelope,
  english_language_2012_Twin1 as YearQuestionFileEnvelope,
  english_language_2012_Twin2 as YearQuestionFileEnvelope,
  english_language_2012_Twin3 as YearQuestionFileEnvelope,
  english_language_2013_Twin1 as YearQuestionFileEnvelope,
  english_language_2013_Twin2 as YearQuestionFileEnvelope,
  english_language_2013_Twin3 as YearQuestionFileEnvelope,
  english_language_2014_Twin1 as YearQuestionFileEnvelope,
  english_language_2014_Twin2 as YearQuestionFileEnvelope,
  english_language_2014_Twin3 as YearQuestionFileEnvelope,
  english_language_2015_Twin1 as YearQuestionFileEnvelope,
  english_language_2015_Twin2 as YearQuestionFileEnvelope,
  english_language_2015_Twin3 as YearQuestionFileEnvelope,
  english_language_2016_Twin1 as YearQuestionFileEnvelope,
  english_language_2016_Twin2 as YearQuestionFileEnvelope,
  english_language_2016_Twin3 as YearQuestionFileEnvelope,
  english_language_2017_Twin1 as YearQuestionFileEnvelope,
  english_language_2017_Twin2 as YearQuestionFileEnvelope,
  english_language_2017_Twin3 as YearQuestionFileEnvelope,
  english_language_2018_Twin1 as YearQuestionFileEnvelope,
  english_language_2018_Twin2 as YearQuestionFileEnvelope,
  english_language_2018_Twin3 as YearQuestionFileEnvelope,
  english_language_2019_Twin1 as YearQuestionFileEnvelope,
  english_language_2019_Twin2 as YearQuestionFileEnvelope,
  english_language_2019_Twin3 as YearQuestionFileEnvelope,
  english_language_2020_Twin1 as YearQuestionFileEnvelope,
  english_language_2020_Twin2 as YearQuestionFileEnvelope,
  english_language_2020_Twin3 as YearQuestionFileEnvelope,
  english_language_2021_Twin1 as YearQuestionFileEnvelope,
  english_language_2021_Twin2 as YearQuestionFileEnvelope,
  english_language_2021_Twin3 as YearQuestionFileEnvelope,
  english_language_2022_Twin1 as YearQuestionFileEnvelope,
  english_language_2022_Twin2 as YearQuestionFileEnvelope,
  english_language_2022_Twin3 as YearQuestionFileEnvelope,
  mathematics_2010_Twin1 as YearQuestionFileEnvelope,
  mathematics_2010_Twin2 as YearQuestionFileEnvelope,
  mathematics_2010_Twin3 as YearQuestionFileEnvelope,
  mathematics_2011_Twin1 as YearQuestionFileEnvelope,
  mathematics_2011_Twin2 as YearQuestionFileEnvelope,
  mathematics_2011_Twin3 as YearQuestionFileEnvelope,
  mathematics_2012_Twin1 as YearQuestionFileEnvelope,
  mathematics_2012_Twin2 as YearQuestionFileEnvelope,
  mathematics_2012_Twin3 as YearQuestionFileEnvelope,
  mathematics_2013_Twin1 as YearQuestionFileEnvelope,
  mathematics_2013_Twin2 as YearQuestionFileEnvelope,
  mathematics_2013_Twin3 as YearQuestionFileEnvelope,
  mathematics_2014_Twin1 as YearQuestionFileEnvelope,
  mathematics_2014_Twin2 as YearQuestionFileEnvelope,
  mathematics_2014_Twin3 as YearQuestionFileEnvelope,
  mathematics_2015_Twin1 as YearQuestionFileEnvelope,
  mathematics_2015_Twin2 as YearQuestionFileEnvelope,
  mathematics_2015_Twin3 as YearQuestionFileEnvelope,
  mathematics_2016_Twin1 as YearQuestionFileEnvelope,
  mathematics_2016_Twin2 as YearQuestionFileEnvelope,
  mathematics_2016_Twin3 as YearQuestionFileEnvelope,
  mathematics_2017_Twin1 as YearQuestionFileEnvelope,
  mathematics_2017_Twin2 as YearQuestionFileEnvelope,
  mathematics_2017_Twin3 as YearQuestionFileEnvelope,
  mathematics_2018_Twin1 as YearQuestionFileEnvelope,
  mathematics_2018_Twin2 as YearQuestionFileEnvelope,
  mathematics_2018_Twin3 as YearQuestionFileEnvelope,
  mathematics_2019_Twin1 as YearQuestionFileEnvelope,
  mathematics_2019_Twin2 as YearQuestionFileEnvelope,
  mathematics_2019_Twin3 as YearQuestionFileEnvelope,
  mathematics_2020_Twin1 as YearQuestionFileEnvelope,
  mathematics_2020_Twin2 as YearQuestionFileEnvelope,
  mathematics_2020_Twin3 as YearQuestionFileEnvelope,
  mathematics_2021_Twin1 as YearQuestionFileEnvelope,
  mathematics_2021_Twin2 as YearQuestionFileEnvelope,
  mathematics_2021_Twin3 as YearQuestionFileEnvelope,
  mathematics_2022_Twin1 as YearQuestionFileEnvelope,
  mathematics_2022_Twin2 as YearQuestionFileEnvelope,
  mathematics_2022_Twin3 as YearQuestionFileEnvelope,
  mathematics_2023_Twin1 as YearQuestionFileEnvelope,
  mathematics_2023_Twin2 as YearQuestionFileEnvelope,
  mathematics_2023_Twin3 as YearQuestionFileEnvelope,
  mathematics_2024_Twin1 as YearQuestionFileEnvelope,
  mathematics_2024_Twin2 as YearQuestionFileEnvelope,
  mathematics_2024_Twin3 as YearQuestionFileEnvelope,
  mathematics_2025_Twin1 as YearQuestionFileEnvelope,
  mathematics_2025_Twin2 as YearQuestionFileEnvelope,
  mathematics_2025_Twin3 as YearQuestionFileEnvelope,
  mathematics_2026_Twin1 as YearQuestionFileEnvelope,
  mathematics_2026_Twin2 as YearQuestionFileEnvelope,
  mathematics_2026_Twin3 as YearQuestionFileEnvelope,
  physics_2019_Twin1 as YearQuestionFileEnvelope,
  physics_2019_Twin2 as YearQuestionFileEnvelope,
  physics_2019_Twin3 as YearQuestionFileEnvelope,
  physics_2020_Twin1 as YearQuestionFileEnvelope,
  physics_2020_Twin2 as YearQuestionFileEnvelope,
  physics_2020_Twin3 as YearQuestionFileEnvelope,
  chemistry_2019_Twin1 as YearQuestionFileEnvelope,
  chemistry_2019_Twin2 as YearQuestionFileEnvelope,
  chemistry_2019_Twin3 as YearQuestionFileEnvelope,
  chemistry_2020_Twin1 as YearQuestionFileEnvelope,
  chemistry_2020_Twin2 as YearQuestionFileEnvelope,
  chemistry_2020_Twin3 as YearQuestionFileEnvelope,
  biology_2011_Twin1 as YearQuestionFileEnvelope,
  biology_2011_Twin2 as YearQuestionFileEnvelope,
  biology_2011_Twin3 as YearQuestionFileEnvelope,
  biology_2012_Twin1 as YearQuestionFileEnvelope,
  biology_2012_Twin2 as YearQuestionFileEnvelope,
  biology_2012_Twin3 as YearQuestionFileEnvelope,
  economics_2009_Twin1 as YearQuestionFileEnvelope,
  economics_2009_Twin2 as YearQuestionFileEnvelope,
  economics_2009_Twin3 as YearQuestionFileEnvelope,
  economics_2010_Twin1 as YearQuestionFileEnvelope,
  economics_2010_Twin2 as YearQuestionFileEnvelope,
  economics_2010_Twin3 as YearQuestionFileEnvelope,
  accounting_2019_Twin1 as YearQuestionFileEnvelope,
  accounting_2019_Twin2 as YearQuestionFileEnvelope,
  accounting_2019_Twin3 as YearQuestionFileEnvelope,
  accounting_2020_Twin1 as YearQuestionFileEnvelope,
  accounting_2020_Twin2 as YearQuestionFileEnvelope,
  accounting_2020_Twin3 as YearQuestionFileEnvelope,
  commerce_2016_Twin1 as YearQuestionFileEnvelope,
  commerce_2016_Twin2 as YearQuestionFileEnvelope,
  commerce_2016_Twin3 as YearQuestionFileEnvelope,
  government_2019_Twin1 as YearQuestionFileEnvelope,
  government_2019_Twin2 as YearQuestionFileEnvelope,
  government_2019_Twin3 as YearQuestionFileEnvelope,
  government_2020_Twin1 as YearQuestionFileEnvelope,
  government_2020_Twin2 as YearQuestionFileEnvelope,
  government_2020_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2020_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2020_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2020_Twin3 as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Twin3 as YearQuestionFileEnvelope,
  geography_2020_Twin1 as YearQuestionFileEnvelope,
  geography_2020_Twin2 as YearQuestionFileEnvelope,
  geography_2020_Twin3 as YearQuestionFileEnvelope,
];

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

  REGISTERED_ORIGINAL_ENVELOPES.forEach(env => {
    if (!env || !Array.isArray(env.questions)) return;
    const node = ensureNode(env);
    node.original.push(...env.questions);
  });

  REGISTERED_TWIN_ENVELOPES.forEach(env => {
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
 * enriched with cross-year concept fingerprints (`content_hash`, `appeared_years`) and `passage_group_id`.
 */
export function getAllStructuredQuestionsAsRuntime(): Question[] {
  const originalHashes: Array<{ contentHash: string; year: number }> = [];
  REGISTERED_ORIGINAL_ENVELOPES.forEach(env => {
    if (!env?.questions) return;
    for (const item of env.questions) {
      const hash =
        item.content_hash ||
        computeQuestionContentHash(item.subject, item.question, item.options);
      originalHashes.push({ contentHash: hash, year: item.year });
    }
  });
  const appearedYearsLookup = buildAppearedYearsIndex(originalHashes);

  const results: Question[] = [];
  REGISTERED_ORIGINAL_ENVELOPES.forEach(env => {
    if (env?.questions) {
      results.push(...env.questions.map(item => toRuntimeQuestion(item, appearedYearsLookup)));
    }
  });
  REGISTERED_TWIN_ENVELOPES.forEach(env => {
    if (env?.questions) {
      results.push(...env.questions.map(item => toRuntimeQuestion(item, appearedYearsLookup)));
    }
  });
  return results;
}
