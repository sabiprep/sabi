import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import literature_in_english_2008_Orig from '../literature-in-english/2008/original/questions.json';
import literature_in_english_2009_Orig from '../literature-in-english/2009/original/questions.json';
import literature_in_english_2010_Orig from '../literature-in-english/2010/original/questions.json';
import literature_in_english_2016_Orig from '../literature-in-english/2016/original/questions.json';
import literature_in_english_2017_Orig from '../literature-in-english/2017/original/questions.json';
import literature_in_english_2018_Orig from '../literature-in-english/2018/original/questions.json';
import literature_in_english_2019_Orig from '../literature-in-english/2019/original/questions.json';
import literature_in_english_2020_Orig from '../literature-in-english/2020/original/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  literature_in_english_2008_Orig as YearQuestionFileEnvelope,
  literature_in_english_2009_Orig as YearQuestionFileEnvelope,
  literature_in_english_2010_Orig as YearQuestionFileEnvelope,
  literature_in_english_2016_Orig as YearQuestionFileEnvelope,
  literature_in_english_2017_Orig as YearQuestionFileEnvelope,
  literature_in_english_2018_Orig as YearQuestionFileEnvelope,
  literature_in_english_2019_Orig as YearQuestionFileEnvelope,
  literature_in_english_2020_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [

];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
