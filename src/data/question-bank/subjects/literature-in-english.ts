import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import literature_in_english_2008_Orig from '../literature-in-english/2008/original/questions.json';
import literature_in_english_2008_Twin1 from '../literature-in-english/2008/twin/twin1/questions.json';
import literature_in_english_2008_Twin2 from '../literature-in-english/2008/twin/twin2/questions.json';
import literature_in_english_2008_Twin3 from '../literature-in-english/2008/twin/twin3/questions.json';
import literature_in_english_2009_Orig from '../literature-in-english/2009/original/questions.json';
import literature_in_english_2009_Twin1 from '../literature-in-english/2009/twin/twin1/questions.json';
import literature_in_english_2009_Twin2 from '../literature-in-english/2009/twin/twin2/questions.json';
import literature_in_english_2009_Twin3 from '../literature-in-english/2009/twin/twin3/questions.json';
import literature_in_english_2010_Orig from '../literature-in-english/2010/original/questions.json';
import literature_in_english_2010_Twin1 from '../literature-in-english/2010/twin/twin1/questions.json';
import literature_in_english_2010_Twin2 from '../literature-in-english/2010/twin/twin2/questions.json';
import literature_in_english_2010_Twin3 from '../literature-in-english/2010/twin/twin3/questions.json';
import literature_in_english_2016_Orig from '../literature-in-english/2016/original/questions.json';
import literature_in_english_2016_Twin1 from '../literature-in-english/2016/twin/twin1/questions.json';
import literature_in_english_2016_Twin2 from '../literature-in-english/2016/twin/twin2/questions.json';
import literature_in_english_2016_Twin3 from '../literature-in-english/2016/twin/twin3/questions.json';
import literature_in_english_2017_Orig from '../literature-in-english/2017/original/questions.json';
import literature_in_english_2017_Twin1 from '../literature-in-english/2017/twin/twin1/questions.json';
import literature_in_english_2017_Twin2 from '../literature-in-english/2017/twin/twin2/questions.json';
import literature_in_english_2017_Twin3 from '../literature-in-english/2017/twin/twin3/questions.json';
import literature_in_english_2018_Orig from '../literature-in-english/2018/original/questions.json';
import literature_in_english_2018_Twin1 from '../literature-in-english/2018/twin/twin1/questions.json';
import literature_in_english_2018_Twin2 from '../literature-in-english/2018/twin/twin2/questions.json';
import literature_in_english_2018_Twin3 from '../literature-in-english/2018/twin/twin3/questions.json';
import literature_in_english_2019_Orig from '../literature-in-english/2019/original/questions.json';
import literature_in_english_2019_Twin1 from '../literature-in-english/2019/twin/twin1/questions.json';
import literature_in_english_2019_Twin2 from '../literature-in-english/2019/twin/twin2/questions.json';
import literature_in_english_2019_Twin3 from '../literature-in-english/2019/twin/twin3/questions.json';
import literature_in_english_2020_Orig from '../literature-in-english/2020/original/questions.json';
import literature_in_english_2020_Twin1 from '../literature-in-english/2020/twin/twin1/questions.json';
import literature_in_english_2020_Twin2 from '../literature-in-english/2020/twin/twin2/questions.json';
import literature_in_english_2020_Twin3 from '../literature-in-english/2020/twin/twin3/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  literature_in_english_2008_Orig as YearQuestionFileEnvelope,
  literature_in_english_2009_Orig as YearQuestionFileEnvelope,
  literature_in_english_2010_Orig as YearQuestionFileEnvelope,
  literature_in_english_2016_Orig as YearQuestionFileEnvelope,
  literature_in_english_2017_Orig as YearQuestionFileEnvelope,
  literature_in_english_2018_Orig as YearQuestionFileEnvelope,
  literature_in_english_2019_Orig as YearQuestionFileEnvelope,
  literature_in_english_2020_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
  literature_in_english_2008_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2008_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2008_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2009_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2009_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2009_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2010_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2010_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2010_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2016_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2016_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2016_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2017_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2017_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2017_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2018_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2018_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2018_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2019_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2019_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2019_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2020_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2020_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2020_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
