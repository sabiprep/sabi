import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import physics_2004_Orig from '../physics/2004/original/questions.json';
import physics_2005_Orig from '../physics/2005/original/questions.json';
import physics_2006_Orig from '../physics/2006/original/questions.json';
import physics_2007_Orig from '../physics/2007/original/questions.json';
import physics_2008_Orig from '../physics/2008/original/questions.json';
import physics_2009_Orig from '../physics/2009/original/questions.json';
import physics_2010_Orig from '../physics/2010/original/questions.json';
import physics_2011_Orig from '../physics/2011/original/questions.json';
import physics_2012_Orig from '../physics/2012/original/questions.json';
import physics_2013_Orig from '../physics/2013/original/questions.json';
import physics_2014_Orig from '../physics/2014/original/questions.json';
import physics_2015_Orig from '../physics/2015/original/questions.json';
import physics_2016_Orig from '../physics/2016/original/questions.json';
import physics_2017_Orig from '../physics/2017/original/questions.json';
import physics_2018_Orig from '../physics/2018/original/questions.json';
import physics_2019_Orig from '../physics/2019/original/questions.json';
import physics_2020_Orig from '../physics/2020/original/questions.json';
import physics_2021_Orig from '../physics/2021/original/questions.json';
import physics_2022_Orig from '../physics/2022/original/questions.json';
import physics_2023_Orig from '../physics/2023/original/questions.json';
import physics_2024_Orig from '../physics/2024/original/questions.json';
import physics_2025_Orig from '../physics/2025/original/questions.json';
import physics_2026_Orig from '../physics/2026/original/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  physics_2004_Orig as YearQuestionFileEnvelope,
  physics_2005_Orig as YearQuestionFileEnvelope,
  physics_2006_Orig as YearQuestionFileEnvelope,
  physics_2007_Orig as YearQuestionFileEnvelope,
  physics_2008_Orig as YearQuestionFileEnvelope,
  physics_2009_Orig as YearQuestionFileEnvelope,
  physics_2010_Orig as YearQuestionFileEnvelope,
  physics_2011_Orig as YearQuestionFileEnvelope,
  physics_2012_Orig as YearQuestionFileEnvelope,
  physics_2013_Orig as YearQuestionFileEnvelope,
  physics_2014_Orig as YearQuestionFileEnvelope,
  physics_2015_Orig as YearQuestionFileEnvelope,
  physics_2016_Orig as YearQuestionFileEnvelope,
  physics_2017_Orig as YearQuestionFileEnvelope,
  physics_2018_Orig as YearQuestionFileEnvelope,
  physics_2019_Orig as YearQuestionFileEnvelope,
  physics_2020_Orig as YearQuestionFileEnvelope,
  physics_2021_Orig as YearQuestionFileEnvelope,
  physics_2022_Orig as YearQuestionFileEnvelope,
  physics_2023_Orig as YearQuestionFileEnvelope,
  physics_2024_Orig as YearQuestionFileEnvelope,
  physics_2025_Orig as YearQuestionFileEnvelope,
  physics_2026_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [

];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
