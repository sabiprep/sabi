import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import christian_religious_studies_2009_Orig from '../christian-religious-studies/2009/original/questions.json';
import christian_religious_studies_2010_Orig from '../christian-religious-studies/2010/original/questions.json';
import christian_religious_studies_2011_Orig from '../christian-religious-studies/2011/original/questions.json';
import christian_religious_studies_2013_Orig from '../christian-religious-studies/2013/original/questions.json';
import christian_religious_studies_2015_Orig from '../christian-religious-studies/2015/original/questions.json';
import christian_religious_studies_2019_Orig from '../christian-religious-studies/2019/original/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  christian_religious_studies_2009_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2010_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2011_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2013_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2015_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [

];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
