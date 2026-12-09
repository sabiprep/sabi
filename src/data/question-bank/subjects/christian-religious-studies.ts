import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import christian_religious_studies_2009_Orig from '../christian-religious-studies/2009/original/questions.json';
import christian_religious_studies_2009_Twin1 from '../christian-religious-studies/2009/twin/twin1/questions.json';
import christian_religious_studies_2009_Twin2 from '../christian-religious-studies/2009/twin/twin2/questions.json';
import christian_religious_studies_2009_Twin3 from '../christian-religious-studies/2009/twin/twin3/questions.json';
import christian_religious_studies_2010_Orig from '../christian-religious-studies/2010/original/questions.json';
import christian_religious_studies_2010_Twin1 from '../christian-religious-studies/2010/twin/twin1/questions.json';
import christian_religious_studies_2010_Twin2 from '../christian-religious-studies/2010/twin/twin2/questions.json';
import christian_religious_studies_2010_Twin3 from '../christian-religious-studies/2010/twin/twin3/questions.json';
import christian_religious_studies_2011_Orig from '../christian-religious-studies/2011/original/questions.json';
import christian_religious_studies_2011_Twin1 from '../christian-religious-studies/2011/twin/twin1/questions.json';
import christian_religious_studies_2011_Twin2 from '../christian-religious-studies/2011/twin/twin2/questions.json';
import christian_religious_studies_2011_Twin3 from '../christian-religious-studies/2011/twin/twin3/questions.json';
import christian_religious_studies_2013_Orig from '../christian-religious-studies/2013/original/questions.json';
import christian_religious_studies_2013_Twin1 from '../christian-religious-studies/2013/twin/twin1/questions.json';
import christian_religious_studies_2013_Twin2 from '../christian-religious-studies/2013/twin/twin2/questions.json';
import christian_religious_studies_2013_Twin3 from '../christian-religious-studies/2013/twin/twin3/questions.json';
import christian_religious_studies_2015_Orig from '../christian-religious-studies/2015/original/questions.json';
import christian_religious_studies_2015_Twin1 from '../christian-religious-studies/2015/twin/twin1/questions.json';
import christian_religious_studies_2015_Twin2 from '../christian-religious-studies/2015/twin/twin2/questions.json';
import christian_religious_studies_2015_Twin3 from '../christian-religious-studies/2015/twin/twin3/questions.json';
import christian_religious_studies_2019_Orig from '../christian-religious-studies/2019/original/questions.json';
import christian_religious_studies_2019_Twin1 from '../christian-religious-studies/2019/twin/twin1/questions.json';
import christian_religious_studies_2019_Twin2 from '../christian-religious-studies/2019/twin/twin2/questions.json';
import christian_religious_studies_2019_Twin3 from '../christian-religious-studies/2019/twin/twin3/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  christian_religious_studies_2009_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2010_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2011_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2013_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2015_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  christian_religious_studies_2009_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2009_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2009_Twin3 as YearQuestionFileEnvelope,
  christian_religious_studies_2010_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2010_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2010_Twin3 as YearQuestionFileEnvelope,
  christian_religious_studies_2011_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2011_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2011_Twin3 as YearQuestionFileEnvelope,
  christian_religious_studies_2013_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2013_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2013_Twin3 as YearQuestionFileEnvelope,
  christian_religious_studies_2015_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2015_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2015_Twin3 as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
