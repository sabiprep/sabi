import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import biology_2003_Orig from '../biology/2003/original/questions.json';
import biology_2004_Orig from '../biology/2004/original/questions.json';
import biology_2005_Orig from '../biology/2005/original/questions.json';
import biology_2006_Orig from '../biology/2006/original/questions.json';
import biology_2007_Orig from '../biology/2007/original/questions.json';
import biology_2008_Orig from '../biology/2008/original/questions.json';
import biology_2009_Orig from '../biology/2009/original/questions.json';
import biology_2010_Orig from '../biology/2010/original/questions.json';
import biology_2011_Orig from '../biology/2011/original/questions.json';
import biology_2012_Orig from '../biology/2012/original/questions.json';

const ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
  biology_2003_Orig as YearQuestionFileEnvelope,
  biology_2004_Orig as YearQuestionFileEnvelope,
  biology_2005_Orig as YearQuestionFileEnvelope,
  biology_2006_Orig as YearQuestionFileEnvelope,
  biology_2007_Orig as YearQuestionFileEnvelope,
  biology_2008_Orig as YearQuestionFileEnvelope,
  biology_2009_Orig as YearQuestionFileEnvelope,
  biology_2010_Orig as YearQuestionFileEnvelope,
  biology_2011_Orig as YearQuestionFileEnvelope,
  biology_2012_Orig as YearQuestionFileEnvelope,
];

const TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [

];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
