import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import economics_2004_Orig from '../economics/2004/original/questions.json';
import economics_2005_Orig from '../economics/2005/original/questions.json';
import economics_2006_Orig from '../economics/2006/original/questions.json';
import economics_2007_Orig from '../economics/2007/original/questions.json';
import economics_2008_Orig from '../economics/2008/original/questions.json';
import economics_2009_Orig from '../economics/2009/original/questions.json';
import economics_2010_Orig from '../economics/2010/original/questions.json';
import economics_2011_Orig from '../economics/2011/original/questions.json';
import economics_2012_Orig from '../economics/2012/original/questions.json';
import economics_2013_Orig from '../economics/2013/original/questions.json';
import economics_2014_Orig from '../economics/2014/original/questions.json';
import economics_2015_Orig from '../economics/2015/original/questions.json';
import economics_2016_Orig from '../economics/2016/original/questions.json';
import economics_2017_Orig from '../economics/2017/original/questions.json';
import economics_2018_Orig from '../economics/2018/original/questions.json';
import economics_2019_Orig from '../economics/2019/original/questions.json';
import economics_2020_Orig from '../economics/2020/original/questions.json';
import economics_2021_Orig from '../economics/2021/original/questions.json';
import economics_2022_Orig from '../economics/2022/original/questions.json';
import economics_2023_Orig from '../economics/2023/original/questions.json';
import economics_2024_Orig from '../economics/2024/original/questions.json';
import economics_2025_Orig from '../economics/2025/original/questions.json';
import economics_2026_Orig from '../economics/2026/original/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  economics_2004_Orig as YearQuestionFileEnvelope,
  economics_2005_Orig as YearQuestionFileEnvelope,
  economics_2006_Orig as YearQuestionFileEnvelope,
  economics_2007_Orig as YearQuestionFileEnvelope,
  economics_2008_Orig as YearQuestionFileEnvelope,
  economics_2009_Orig as YearQuestionFileEnvelope,
  economics_2010_Orig as YearQuestionFileEnvelope,
  economics_2011_Orig as YearQuestionFileEnvelope,
  economics_2012_Orig as YearQuestionFileEnvelope,
  economics_2013_Orig as YearQuestionFileEnvelope,
  economics_2014_Orig as YearQuestionFileEnvelope,
  economics_2015_Orig as YearQuestionFileEnvelope,
  economics_2016_Orig as YearQuestionFileEnvelope,
  economics_2017_Orig as YearQuestionFileEnvelope,
  economics_2018_Orig as YearQuestionFileEnvelope,
  economics_2019_Orig as YearQuestionFileEnvelope,
  economics_2020_Orig as YearQuestionFileEnvelope,
  economics_2021_Orig as YearQuestionFileEnvelope,
  economics_2022_Orig as YearQuestionFileEnvelope,
  economics_2023_Orig as YearQuestionFileEnvelope,
  economics_2024_Orig as YearQuestionFileEnvelope,
  economics_2025_Orig as YearQuestionFileEnvelope,
  economics_2026_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [

];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
