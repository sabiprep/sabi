import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import islamic_religious_studies_2020_Orig from '../islamic-religious-studies/2020/original/questions.json';
import islamic_religious_studies_2020_Twin1 from '../islamic-religious-studies/2020/twin/twin1/questions.json';
import islamic_religious_studies_2020_Twin2 from '../islamic-religious-studies/2020/twin/twin2/questions.json';
import islamic_religious_studies_2020_Twin3 from '../islamic-religious-studies/2020/twin/twin3/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  islamic_religious_studies_2020_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  islamic_religious_studies_2020_Twin1 as YearQuestionFileEnvelope,
  islamic_religious_studies_2020_Twin2 as YearQuestionFileEnvelope,
  islamic_religious_studies_2020_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
