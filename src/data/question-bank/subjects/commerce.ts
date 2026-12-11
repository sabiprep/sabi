import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import commerce_2000_Orig from '../commerce/2000/original/questions.json';
import commerce_2001_Orig from '../commerce/2001/original/questions.json';
import commerce_2002_Orig from '../commerce/2002/original/questions.json';
import commerce_2003_Orig from '../commerce/2003/original/questions.json';
import commerce_2004_Orig from '../commerce/2004/original/questions.json';
import commerce_2005_Orig from '../commerce/2005/original/questions.json';
import commerce_2006_Orig from '../commerce/2006/original/questions.json';
import commerce_2007_Orig from '../commerce/2007/original/questions.json';
import commerce_2008_Orig from '../commerce/2008/original/questions.json';
import commerce_2009_Orig from '../commerce/2009/original/questions.json';
import commerce_2010_Orig from '../commerce/2010/original/questions.json';
import commerce_2011_Orig from '../commerce/2011/original/questions.json';
import commerce_2012_Orig from '../commerce/2012/original/questions.json';
import commerce_2013_Orig from '../commerce/2013/original/questions.json';
import commerce_2016_Orig from '../commerce/2016/original/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  commerce_2000_Orig as YearQuestionFileEnvelope,
  commerce_2001_Orig as YearQuestionFileEnvelope,
  commerce_2002_Orig as YearQuestionFileEnvelope,
  commerce_2003_Orig as YearQuestionFileEnvelope,
  commerce_2004_Orig as YearQuestionFileEnvelope,
  commerce_2005_Orig as YearQuestionFileEnvelope,
  commerce_2006_Orig as YearQuestionFileEnvelope,
  commerce_2007_Orig as YearQuestionFileEnvelope,
  commerce_2008_Orig as YearQuestionFileEnvelope,
  commerce_2009_Orig as YearQuestionFileEnvelope,
  commerce_2010_Orig as YearQuestionFileEnvelope,
  commerce_2011_Orig as YearQuestionFileEnvelope,
  commerce_2012_Orig as YearQuestionFileEnvelope,
  commerce_2013_Orig as YearQuestionFileEnvelope,
  commerce_2016_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [

];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
