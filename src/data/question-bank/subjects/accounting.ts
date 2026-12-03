import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import accounting_2019_Orig from '../accounting/2019/original/questions.json';
import accounting_2019_Twin1 from '../accounting/2019/twin/twin1/questions.json';
import accounting_2019_Twin2 from '../accounting/2019/twin/twin2/questions.json';
import accounting_2019_Twin3 from '../accounting/2019/twin/twin3/questions.json';
import accounting_2020_Orig from '../accounting/2020/original/questions.json';
import accounting_2020_Twin1 from '../accounting/2020/twin/twin1/questions.json';
import accounting_2020_Twin2 from '../accounting/2020/twin/twin2/questions.json';
import accounting_2020_Twin3 from '../accounting/2020/twin/twin3/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  accounting_2019_Orig as YearQuestionFileEnvelope,
  accounting_2020_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  accounting_2019_Twin1 as YearQuestionFileEnvelope,
  accounting_2019_Twin2 as YearQuestionFileEnvelope,
  accounting_2019_Twin3 as YearQuestionFileEnvelope,
  accounting_2020_Twin1 as YearQuestionFileEnvelope,
  accounting_2020_Twin2 as YearQuestionFileEnvelope,
  accounting_2020_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
