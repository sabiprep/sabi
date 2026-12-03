import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import commerce_2016_Orig from '../commerce/2016/original/questions.json';
import commerce_2016_Twin1 from '../commerce/2016/twin/twin1/questions.json';
import commerce_2016_Twin2 from '../commerce/2016/twin/twin2/questions.json';
import commerce_2016_Twin3 from '../commerce/2016/twin/twin3/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  commerce_2016_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  commerce_2016_Twin1 as YearQuestionFileEnvelope,
  commerce_2016_Twin2 as YearQuestionFileEnvelope,
  commerce_2016_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
