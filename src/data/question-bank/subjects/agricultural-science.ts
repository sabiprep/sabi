import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import agricultural_science_2020_Orig from '../agricultural-science/2020/original/questions.json';
import agricultural_science_2020_Twin1 from '../agricultural-science/2020/twin/twin1/questions.json';
import agricultural_science_2020_Twin2 from '../agricultural-science/2020/twin/twin2/questions.json';
import agricultural_science_2020_Twin3 from '../agricultural-science/2020/twin/twin3/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  agricultural_science_2020_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  agricultural_science_2020_Twin1 as YearQuestionFileEnvelope,
  agricultural_science_2020_Twin2 as YearQuestionFileEnvelope,
  agricultural_science_2020_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
