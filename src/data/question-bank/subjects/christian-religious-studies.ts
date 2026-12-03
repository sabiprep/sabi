import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import christian_religious_studies_2019_Orig from '../christian-religious-studies/2019/original/questions.json';
import christian_religious_studies_2019_Twin1 from '../christian-religious-studies/2019/twin/twin1/questions.json';
import christian_religious_studies_2019_Twin2 from '../christian-religious-studies/2019/twin/twin2/questions.json';
import christian_religious_studies_2019_Twin3 from '../christian-religious-studies/2019/twin/twin3/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  christian_religious_studies_2019_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  christian_religious_studies_2019_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
