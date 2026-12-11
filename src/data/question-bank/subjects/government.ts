import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import government_2001_Orig from '../government/2001/original/questions.json';
import government_2002_Orig from '../government/2002/original/questions.json';
import government_2003_Orig from '../government/2003/original/questions.json';
import government_2004_Orig from '../government/2004/original/questions.json';
import government_2005_Orig from '../government/2005/original/questions.json';
import government_2006_Orig from '../government/2006/original/questions.json';
import government_2007_Orig from '../government/2007/original/questions.json';
import government_2008_Orig from '../government/2008/original/questions.json';
import government_2009_Orig from '../government/2009/original/questions.json';
import government_2010_Orig from '../government/2010/original/questions.json';
import government_2011_Orig from '../government/2011/original/questions.json';
import government_2012_Orig from '../government/2012/original/questions.json';
import government_2013_Orig from '../government/2013/original/questions.json';
import government_2014_Orig from '../government/2014/original/questions.json';
import government_2015_Orig from '../government/2015/original/questions.json';
import government_2016_Orig from '../government/2016/original/questions.json';
import government_2017_Orig from '../government/2017/original/questions.json';
import government_2018_Orig from '../government/2018/original/questions.json';
import government_2019_Orig from '../government/2019/original/questions.json';
import government_2020_Orig from '../government/2020/original/questions.json';
import government_2021_Orig from '../government/2021/original/questions.json';
import government_2022_Orig from '../government/2022/original/questions.json';
import government_2023_Orig from '../government/2023/original/questions.json';
import government_2024_Orig from '../government/2024/original/questions.json';
import government_2025_Orig from '../government/2025/original/questions.json';
import government_2026_Orig from '../government/2026/original/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  government_2001_Orig as YearQuestionFileEnvelope,
  government_2002_Orig as YearQuestionFileEnvelope,
  government_2003_Orig as YearQuestionFileEnvelope,
  government_2004_Orig as YearQuestionFileEnvelope,
  government_2005_Orig as YearQuestionFileEnvelope,
  government_2006_Orig as YearQuestionFileEnvelope,
  government_2007_Orig as YearQuestionFileEnvelope,
  government_2008_Orig as YearQuestionFileEnvelope,
  government_2009_Orig as YearQuestionFileEnvelope,
  government_2010_Orig as YearQuestionFileEnvelope,
  government_2011_Orig as YearQuestionFileEnvelope,
  government_2012_Orig as YearQuestionFileEnvelope,
  government_2013_Orig as YearQuestionFileEnvelope,
  government_2014_Orig as YearQuestionFileEnvelope,
  government_2015_Orig as YearQuestionFileEnvelope,
  government_2016_Orig as YearQuestionFileEnvelope,
  government_2017_Orig as YearQuestionFileEnvelope,
  government_2018_Orig as YearQuestionFileEnvelope,
  government_2019_Orig as YearQuestionFileEnvelope,
  government_2020_Orig as YearQuestionFileEnvelope,
  government_2021_Orig as YearQuestionFileEnvelope,
  government_2022_Orig as YearQuestionFileEnvelope,
  government_2023_Orig as YearQuestionFileEnvelope,
  government_2024_Orig as YearQuestionFileEnvelope,
  government_2025_Orig as YearQuestionFileEnvelope,
  government_2026_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [

];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
