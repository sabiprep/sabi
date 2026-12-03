import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import economics_2009_Orig from '../economics/2009/original/questions.json';
import economics_2009_Twin1 from '../economics/2009/twin/twin1/questions.json';
import economics_2009_Twin2 from '../economics/2009/twin/twin2/questions.json';
import economics_2009_Twin3 from '../economics/2009/twin/twin3/questions.json';
import economics_2010_Orig from '../economics/2010/original/questions.json';
import economics_2010_Twin1 from '../economics/2010/twin/twin1/questions.json';
import economics_2010_Twin2 from '../economics/2010/twin/twin2/questions.json';
import economics_2010_Twin3 from '../economics/2010/twin/twin3/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  economics_2009_Orig as YearQuestionFileEnvelope,
  economics_2010_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  economics_2009_Twin1 as YearQuestionFileEnvelope,
  economics_2009_Twin2 as YearQuestionFileEnvelope,
  economics_2009_Twin3 as YearQuestionFileEnvelope,
  economics_2010_Twin1 as YearQuestionFileEnvelope,
  economics_2010_Twin2 as YearQuestionFileEnvelope,
  economics_2010_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
