import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import government_2019_Orig from '../government/2019/original/questions.json';
import government_2019_Twin1 from '../government/2019/twin/twin1/questions.json';
import government_2019_Twin2 from '../government/2019/twin/twin2/questions.json';
import government_2019_Twin3 from '../government/2019/twin/twin3/questions.json';
import government_2020_Orig from '../government/2020/original/questions.json';
import government_2020_Twin1 from '../government/2020/twin/twin1/questions.json';
import government_2020_Twin2 from '../government/2020/twin/twin2/questions.json';
import government_2020_Twin3 from '../government/2020/twin/twin3/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  government_2019_Orig as YearQuestionFileEnvelope,
  government_2020_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  government_2019_Twin1 as YearQuestionFileEnvelope,
  government_2019_Twin2 as YearQuestionFileEnvelope,
  government_2019_Twin3 as YearQuestionFileEnvelope,
  government_2020_Twin1 as YearQuestionFileEnvelope,
  government_2020_Twin2 as YearQuestionFileEnvelope,
  government_2020_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
