import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import english_language_2000_Orig from '../english-language/2000/original/questions.json';
import english_language_2001_Orig from '../english-language/2001/original/questions.json';
import english_language_2002_Orig from '../english-language/2002/original/questions.json';
import english_language_2003_Orig from '../english-language/2003/original/questions.json';
import english_language_2004_Orig from '../english-language/2004/original/questions.json';
import english_language_2005_Orig from '../english-language/2005/original/questions.json';
import english_language_2006_Orig from '../english-language/2006/original/questions.json';
import english_language_2007_Orig from '../english-language/2007/original/questions.json';
import english_language_2008_Orig from '../english-language/2008/original/questions.json';
import english_language_2009_Orig from '../english-language/2009/original/questions.json';
import english_language_2010_Orig from '../english-language/2010/original/questions.json';
import english_language_2011_Orig from '../english-language/2011/original/questions.json';
import english_language_2012_Orig from '../english-language/2012/original/questions.json';
import english_language_2013_Orig from '../english-language/2013/original/questions.json';
import english_language_2014_Orig from '../english-language/2014/original/questions.json';
import english_language_2015_Orig from '../english-language/2015/original/questions.json';
import english_language_2016_Orig from '../english-language/2016/original/questions.json';
import english_language_2017_Orig from '../english-language/2017/original/questions.json';
import english_language_2018_Orig from '../english-language/2018/original/questions.json';
import english_language_2019_Orig from '../english-language/2019/original/questions.json';
import english_language_2020_Orig from '../english-language/2020/original/questions.json';
import english_language_2021_Orig from '../english-language/2021/original/questions.json';
import english_language_2022_Orig from '../english-language/2022/original/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  english_language_2000_Orig as YearQuestionFileEnvelope,
  english_language_2001_Orig as YearQuestionFileEnvelope,
  english_language_2002_Orig as YearQuestionFileEnvelope,
  english_language_2003_Orig as YearQuestionFileEnvelope,
  english_language_2004_Orig as YearQuestionFileEnvelope,
  english_language_2005_Orig as YearQuestionFileEnvelope,
  english_language_2006_Orig as YearQuestionFileEnvelope,
  english_language_2007_Orig as YearQuestionFileEnvelope,
  english_language_2008_Orig as YearQuestionFileEnvelope,
  english_language_2009_Orig as YearQuestionFileEnvelope,
  english_language_2010_Orig as YearQuestionFileEnvelope,
  english_language_2011_Orig as YearQuestionFileEnvelope,
  english_language_2012_Orig as YearQuestionFileEnvelope,
  english_language_2013_Orig as YearQuestionFileEnvelope,
  english_language_2014_Orig as YearQuestionFileEnvelope,
  english_language_2015_Orig as YearQuestionFileEnvelope,
  english_language_2016_Orig as YearQuestionFileEnvelope,
  english_language_2017_Orig as YearQuestionFileEnvelope,
  english_language_2018_Orig as YearQuestionFileEnvelope,
  english_language_2019_Orig as YearQuestionFileEnvelope,
  english_language_2020_Orig as YearQuestionFileEnvelope,
  english_language_2021_Orig as YearQuestionFileEnvelope,
  english_language_2022_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [

];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
