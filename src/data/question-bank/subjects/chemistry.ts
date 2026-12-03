import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import chemistry_2019_Orig from '../chemistry/2019/original/questions.json';
import chemistry_2019_Twin1 from '../chemistry/2019/twin/twin1/questions.json';
import chemistry_2019_Twin2 from '../chemistry/2019/twin/twin2/questions.json';
import chemistry_2019_Twin3 from '../chemistry/2019/twin/twin3/questions.json';
import chemistry_2020_Orig from '../chemistry/2020/original/questions.json';
import chemistry_2020_Twin1 from '../chemistry/2020/twin/twin1/questions.json';
import chemistry_2020_Twin2 from '../chemistry/2020/twin/twin2/questions.json';
import chemistry_2020_Twin3 from '../chemistry/2020/twin/twin3/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  chemistry_2019_Orig as YearQuestionFileEnvelope,
  chemistry_2020_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  chemistry_2019_Twin1 as YearQuestionFileEnvelope,
  chemistry_2019_Twin2 as YearQuestionFileEnvelope,
  chemistry_2019_Twin3 as YearQuestionFileEnvelope,
  chemistry_2020_Twin1 as YearQuestionFileEnvelope,
  chemistry_2020_Twin2 as YearQuestionFileEnvelope,
  chemistry_2020_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
