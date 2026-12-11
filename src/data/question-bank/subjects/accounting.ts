import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import accounting_1997_Orig from '../accounting/1997/original/questions.json';
import accounting_1998_Orig from '../accounting/1998/original/questions.json';
import accounting_1999_Orig from '../accounting/1999/original/questions.json';
import accounting_2000_Orig from '../accounting/2000/original/questions.json';
import accounting_2001_Orig from '../accounting/2001/original/questions.json';
import accounting_2002_Orig from '../accounting/2002/original/questions.json';
import accounting_2003_Orig from '../accounting/2003/original/questions.json';
import accounting_2004_Orig from '../accounting/2004/original/questions.json';
import accounting_2005_Orig from '../accounting/2005/original/questions.json';
import accounting_2006_Orig from '../accounting/2006/original/questions.json';
import accounting_2007_Orig from '../accounting/2007/original/questions.json';
import accounting_2008_Orig from '../accounting/2008/original/questions.json';
import accounting_2009_Orig from '../accounting/2009/original/questions.json';
import accounting_2010_Orig from '../accounting/2010/original/questions.json';
import accounting_2011_Orig from '../accounting/2011/original/questions.json';
import accounting_2012_Orig from '../accounting/2012/original/questions.json';
import accounting_2013_Orig from '../accounting/2013/original/questions.json';
import accounting_2014_Orig from '../accounting/2014/original/questions.json';
import accounting_2015_Orig from '../accounting/2015/original/questions.json';
import accounting_2016_Orig from '../accounting/2016/original/questions.json';
import accounting_2017_Orig from '../accounting/2017/original/questions.json';
import accounting_2018_Orig from '../accounting/2018/original/questions.json';
import accounting_2019_Orig from '../accounting/2019/original/questions.json';
import accounting_2020_Orig from '../accounting/2020/original/questions.json';
import accounting_2021_Orig from '../accounting/2021/original/questions.json';
import accounting_2022_Orig from '../accounting/2022/original/questions.json';
import accounting_2023_Orig from '../accounting/2023/original/questions.json';
import accounting_2024_Orig from '../accounting/2024/original/questions.json';
import accounting_2025_Orig from '../accounting/2025/original/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  accounting_1997_Orig as YearQuestionFileEnvelope,
  accounting_1998_Orig as YearQuestionFileEnvelope,
  accounting_1999_Orig as YearQuestionFileEnvelope,
  accounting_2000_Orig as YearQuestionFileEnvelope,
  accounting_2001_Orig as YearQuestionFileEnvelope,
  accounting_2002_Orig as YearQuestionFileEnvelope,
  accounting_2003_Orig as YearQuestionFileEnvelope,
  accounting_2004_Orig as YearQuestionFileEnvelope,
  accounting_2005_Orig as YearQuestionFileEnvelope,
  accounting_2006_Orig as YearQuestionFileEnvelope,
  accounting_2007_Orig as YearQuestionFileEnvelope,
  accounting_2008_Orig as YearQuestionFileEnvelope,
  accounting_2009_Orig as YearQuestionFileEnvelope,
  accounting_2010_Orig as YearQuestionFileEnvelope,
  accounting_2011_Orig as YearQuestionFileEnvelope,
  accounting_2012_Orig as YearQuestionFileEnvelope,
  accounting_2013_Orig as YearQuestionFileEnvelope,
  accounting_2014_Orig as YearQuestionFileEnvelope,
  accounting_2015_Orig as YearQuestionFileEnvelope,
  accounting_2016_Orig as YearQuestionFileEnvelope,
  accounting_2017_Orig as YearQuestionFileEnvelope,
  accounting_2018_Orig as YearQuestionFileEnvelope,
  accounting_2019_Orig as YearQuestionFileEnvelope,
  accounting_2020_Orig as YearQuestionFileEnvelope,
  accounting_2021_Orig as YearQuestionFileEnvelope,
  accounting_2022_Orig as YearQuestionFileEnvelope,
  accounting_2023_Orig as YearQuestionFileEnvelope,
  accounting_2024_Orig as YearQuestionFileEnvelope,
  accounting_2025_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [

];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
