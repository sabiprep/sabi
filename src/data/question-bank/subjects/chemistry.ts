import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import chemistry_2001_Orig from '../chemistry/2001/original/questions.json';
import chemistry_2002_Orig from '../chemistry/2002/original/questions.json';
import chemistry_2003_Orig from '../chemistry/2003/original/questions.json';
import chemistry_2004_Orig from '../chemistry/2004/original/questions.json';
import chemistry_2005_Orig from '../chemistry/2005/original/questions.json';
import chemistry_2006_Orig from '../chemistry/2006/original/questions.json';
import chemistry_2007_Orig from '../chemistry/2007/original/questions.json';
import chemistry_2008_Orig from '../chemistry/2008/original/questions.json';
import chemistry_2009_Orig from '../chemistry/2009/original/questions.json';
import chemistry_2010_Orig from '../chemistry/2010/original/questions.json';
import chemistry_2011_Orig from '../chemistry/2011/original/questions.json';
import chemistry_2012_Orig from '../chemistry/2012/original/questions.json';
import chemistry_2013_Orig from '../chemistry/2013/original/questions.json';
import chemistry_2014_Orig from '../chemistry/2014/original/questions.json';
import chemistry_2015_Orig from '../chemistry/2015/original/questions.json';
import chemistry_2016_Orig from '../chemistry/2016/original/questions.json';
import chemistry_2017_Orig from '../chemistry/2017/original/questions.json';
import chemistry_2018_Orig from '../chemistry/2018/original/questions.json';
import chemistry_2019_Orig from '../chemistry/2019/original/questions.json';
import chemistry_2020_Orig from '../chemistry/2020/original/questions.json';
import chemistry_2021_Orig from '../chemistry/2021/original/questions.json';
import chemistry_2022_Orig from '../chemistry/2022/original/questions.json';
import chemistry_2023_Orig from '../chemistry/2023/original/questions.json';
import chemistry_2024_Orig from '../chemistry/2024/original/questions.json';
import chemistry_2025_Orig from '../chemistry/2025/original/questions.json';
import chemistry_2026_Orig from '../chemistry/2026/original/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  chemistry_2001_Orig as YearQuestionFileEnvelope,
  chemistry_2002_Orig as YearQuestionFileEnvelope,
  chemistry_2003_Orig as YearQuestionFileEnvelope,
  chemistry_2004_Orig as YearQuestionFileEnvelope,
  chemistry_2005_Orig as YearQuestionFileEnvelope,
  chemistry_2006_Orig as YearQuestionFileEnvelope,
  chemistry_2007_Orig as YearQuestionFileEnvelope,
  chemistry_2008_Orig as YearQuestionFileEnvelope,
  chemistry_2009_Orig as YearQuestionFileEnvelope,
  chemistry_2010_Orig as YearQuestionFileEnvelope,
  chemistry_2011_Orig as YearQuestionFileEnvelope,
  chemistry_2012_Orig as YearQuestionFileEnvelope,
  chemistry_2013_Orig as YearQuestionFileEnvelope,
  chemistry_2014_Orig as YearQuestionFileEnvelope,
  chemistry_2015_Orig as YearQuestionFileEnvelope,
  chemistry_2016_Orig as YearQuestionFileEnvelope,
  chemistry_2017_Orig as YearQuestionFileEnvelope,
  chemistry_2018_Orig as YearQuestionFileEnvelope,
  chemistry_2019_Orig as YearQuestionFileEnvelope,
  chemistry_2020_Orig as YearQuestionFileEnvelope,
  chemistry_2021_Orig as YearQuestionFileEnvelope,
  chemistry_2022_Orig as YearQuestionFileEnvelope,
  chemistry_2023_Orig as YearQuestionFileEnvelope,
  chemistry_2024_Orig as YearQuestionFileEnvelope,
  chemistry_2025_Orig as YearQuestionFileEnvelope,
  chemistry_2026_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [

];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
