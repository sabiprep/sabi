import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import mathematics_2000_Orig from '../mathematics/2000/original/questions.json';
import mathematics_2001_Orig from '../mathematics/2001/original/questions.json';
import mathematics_2002_Orig from '../mathematics/2002/original/questions.json';
import mathematics_2003_Orig from '../mathematics/2003/original/questions.json';
import mathematics_2004_Orig from '../mathematics/2004/original/questions.json';
import mathematics_2005_Orig from '../mathematics/2005/original/questions.json';
import mathematics_2006_Orig from '../mathematics/2006/original/questions.json';
import mathematics_2007_Orig from '../mathematics/2007/original/questions.json';
import mathematics_2008_Orig from '../mathematics/2008/original/questions.json';
import mathematics_2009_Orig from '../mathematics/2009/original/questions.json';
import mathematics_2010_Orig from '../mathematics/2010/original/questions.json';
import mathematics_2011_Orig from '../mathematics/2011/original/questions.json';
import mathematics_2012_Orig from '../mathematics/2012/original/questions.json';
import mathematics_2013_Orig from '../mathematics/2013/original/questions.json';
import mathematics_2014_Orig from '../mathematics/2014/original/questions.json';
import mathematics_2015_Orig from '../mathematics/2015/original/questions.json';
import mathematics_2016_Orig from '../mathematics/2016/original/questions.json';
import mathematics_2017_Orig from '../mathematics/2017/original/questions.json';
import mathematics_2018_Orig from '../mathematics/2018/original/questions.json';
import mathematics_2019_Orig from '../mathematics/2019/original/questions.json';
import mathematics_2020_Orig from '../mathematics/2020/original/questions.json';
import mathematics_2021_Orig from '../mathematics/2021/original/questions.json';
import mathematics_2022_Orig from '../mathematics/2022/original/questions.json';
import mathematics_2023_Orig from '../mathematics/2023/original/questions.json';
import mathematics_2024_Orig from '../mathematics/2024/original/questions.json';
import mathematics_2025_Orig from '../mathematics/2025/original/questions.json';
import mathematics_2026_Orig from '../mathematics/2026/original/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  mathematics_2000_Orig as YearQuestionFileEnvelope,
  mathematics_2001_Orig as YearQuestionFileEnvelope,
  mathematics_2002_Orig as YearQuestionFileEnvelope,
  mathematics_2003_Orig as YearQuestionFileEnvelope,
  mathematics_2004_Orig as YearQuestionFileEnvelope,
  mathematics_2005_Orig as YearQuestionFileEnvelope,
  mathematics_2006_Orig as YearQuestionFileEnvelope,
  mathematics_2007_Orig as YearQuestionFileEnvelope,
  mathematics_2008_Orig as YearQuestionFileEnvelope,
  mathematics_2009_Orig as YearQuestionFileEnvelope,
  mathematics_2010_Orig as YearQuestionFileEnvelope,
  mathematics_2011_Orig as YearQuestionFileEnvelope,
  mathematics_2012_Orig as YearQuestionFileEnvelope,
  mathematics_2013_Orig as YearQuestionFileEnvelope,
  mathematics_2014_Orig as YearQuestionFileEnvelope,
  mathematics_2015_Orig as YearQuestionFileEnvelope,
  mathematics_2016_Orig as YearQuestionFileEnvelope,
  mathematics_2017_Orig as YearQuestionFileEnvelope,
  mathematics_2018_Orig as YearQuestionFileEnvelope,
  mathematics_2019_Orig as YearQuestionFileEnvelope,
  mathematics_2020_Orig as YearQuestionFileEnvelope,
  mathematics_2021_Orig as YearQuestionFileEnvelope,
  mathematics_2022_Orig as YearQuestionFileEnvelope,
  mathematics_2023_Orig as YearQuestionFileEnvelope,
  mathematics_2024_Orig as YearQuestionFileEnvelope,
  mathematics_2025_Orig as YearQuestionFileEnvelope,
  mathematics_2026_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [

];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
