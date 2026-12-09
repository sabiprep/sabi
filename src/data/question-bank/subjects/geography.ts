import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import geography_2016_Orig from '../geography/2016/original/questions.json';
import geography_2016_Twin1 from '../geography/2016/twin/twin1/questions.json';
import geography_2016_Twin2 from '../geography/2016/twin/twin2/questions.json';
import geography_2016_Twin3 from '../geography/2016/twin/twin3/questions.json';
import geography_2017_Orig from '../geography/2017/original/questions.json';
import geography_2017_Twin1 from '../geography/2017/twin/twin1/questions.json';
import geography_2017_Twin2 from '../geography/2017/twin/twin2/questions.json';
import geography_2017_Twin3 from '../geography/2017/twin/twin3/questions.json';
import geography_2018_Orig from '../geography/2018/original/questions.json';
import geography_2018_Twin1 from '../geography/2018/twin/twin1/questions.json';
import geography_2018_Twin2 from '../geography/2018/twin/twin2/questions.json';
import geography_2018_Twin3 from '../geography/2018/twin/twin3/questions.json';
import geography_2019_Orig from '../geography/2019/original/questions.json';
import geography_2019_Twin1 from '../geography/2019/twin/twin1/questions.json';
import geography_2019_Twin2 from '../geography/2019/twin/twin2/questions.json';
import geography_2019_Twin3 from '../geography/2019/twin/twin3/questions.json';
import geography_2020_Orig from '../geography/2020/original/questions.json';
import geography_2020_Twin1 from '../geography/2020/twin/twin1/questions.json';
import geography_2020_Twin2 from '../geography/2020/twin/twin2/questions.json';
import geography_2020_Twin3 from '../geography/2020/twin/twin3/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  geography_2016_Orig as YearQuestionFileEnvelope,
  geography_2017_Orig as YearQuestionFileEnvelope,
  geography_2018_Orig as YearQuestionFileEnvelope,
  geography_2019_Orig as YearQuestionFileEnvelope,
  geography_2020_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  geography_2016_Twin1 as YearQuestionFileEnvelope,
  geography_2016_Twin2 as YearQuestionFileEnvelope,
  geography_2016_Twin3 as YearQuestionFileEnvelope,
  geography_2017_Twin1 as YearQuestionFileEnvelope,
  geography_2017_Twin2 as YearQuestionFileEnvelope,
  geography_2017_Twin3 as YearQuestionFileEnvelope,
  geography_2018_Twin1 as YearQuestionFileEnvelope,
  geography_2018_Twin2 as YearQuestionFileEnvelope,
  geography_2018_Twin3 as YearQuestionFileEnvelope,
  geography_2019_Twin1 as YearQuestionFileEnvelope,
  geography_2019_Twin2 as YearQuestionFileEnvelope,
  geography_2019_Twin3 as YearQuestionFileEnvelope,
  geography_2020_Twin1 as YearQuestionFileEnvelope,
  geography_2020_Twin2 as YearQuestionFileEnvelope,
  geography_2020_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
