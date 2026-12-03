import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import biology_2011_Orig from '../biology/2011/original/questions.json';
import biology_2011_Twin1 from '../biology/2011/twin/twin1/questions.json';
import biology_2011_Twin2 from '../biology/2011/twin/twin2/questions.json';
import biology_2011_Twin3 from '../biology/2011/twin/twin3/questions.json';
import biology_2012_Orig from '../biology/2012/original/questions.json';
import biology_2012_Twin1 from '../biology/2012/twin/twin1/questions.json';
import biology_2012_Twin2 from '../biology/2012/twin/twin2/questions.json';
import biology_2012_Twin3 from '../biology/2012/twin/twin3/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  biology_2011_Orig as YearQuestionFileEnvelope,
  biology_2012_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  biology_2011_Twin1 as YearQuestionFileEnvelope,
  biology_2011_Twin2 as YearQuestionFileEnvelope,
  biology_2011_Twin3 as YearQuestionFileEnvelope,
  biology_2012_Twin1 as YearQuestionFileEnvelope,
  biology_2012_Twin2 as YearQuestionFileEnvelope,
  biology_2012_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
