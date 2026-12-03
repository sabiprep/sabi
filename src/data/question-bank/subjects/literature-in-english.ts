import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import literature_in_english_2020_Orig from '../literature-in-english/2020/original/questions.json';
import literature_in_english_2020_Twin1 from '../literature-in-english/2020/twin/twin1/questions.json';
import literature_in_english_2020_Twin2 from '../literature-in-english/2020/twin/twin2/questions.json';
import literature_in_english_2020_Twin3 from '../literature-in-english/2020/twin/twin3/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  literature_in_english_2020_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  literature_in_english_2020_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2020_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2020_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
