import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import biology_2003_Orig from '../biology/2003/original/questions.json';
import biology_2003_Twin1 from '../biology/2003/twin/twin1/questions.json';
import biology_2003_Twin2 from '../biology/2003/twin/twin2/questions.json';
import biology_2003_Twin3 from '../biology/2003/twin/twin3/questions.json';
import biology_2004_Orig from '../biology/2004/original/questions.json';
import biology_2004_Twin1 from '../biology/2004/twin/twin1/questions.json';
import biology_2004_Twin2 from '../biology/2004/twin/twin2/questions.json';
import biology_2004_Twin3 from '../biology/2004/twin/twin3/questions.json';
import biology_2005_Orig from '../biology/2005/original/questions.json';
import biology_2005_Twin1 from '../biology/2005/twin/twin1/questions.json';
import biology_2005_Twin2 from '../biology/2005/twin/twin2/questions.json';
import biology_2005_Twin3 from '../biology/2005/twin/twin3/questions.json';
import biology_2006_Orig from '../biology/2006/original/questions.json';
import biology_2006_Twin1 from '../biology/2006/twin/twin1/questions.json';
import biology_2006_Twin2 from '../biology/2006/twin/twin2/questions.json';
import biology_2006_Twin3 from '../biology/2006/twin/twin3/questions.json';
import biology_2007_Orig from '../biology/2007/original/questions.json';
import biology_2007_Twin1 from '../biology/2007/twin/twin1/questions.json';
import biology_2007_Twin2 from '../biology/2007/twin/twin2/questions.json';
import biology_2007_Twin3 from '../biology/2007/twin/twin3/questions.json';
import biology_2008_Orig from '../biology/2008/original/questions.json';
import biology_2008_Twin1 from '../biology/2008/twin/twin1/questions.json';
import biology_2008_Twin2 from '../biology/2008/twin/twin2/questions.json';
import biology_2008_Twin3 from '../biology/2008/twin/twin3/questions.json';
import biology_2009_Orig from '../biology/2009/original/questions.json';
import biology_2009_Twin1 from '../biology/2009/twin/twin1/questions.json';
import biology_2009_Twin2 from '../biology/2009/twin/twin2/questions.json';
import biology_2009_Twin3 from '../biology/2009/twin/twin3/questions.json';
import biology_2010_Orig from '../biology/2010/original/questions.json';
import biology_2010_Twin1 from '../biology/2010/twin/twin1/questions.json';
import biology_2010_Twin2 from '../biology/2010/twin/twin2/questions.json';
import biology_2010_Twin3 from '../biology/2010/twin/twin3/questions.json';
import biology_2011_Orig from '../biology/2011/original/questions.json';
import biology_2011_Twin1 from '../biology/2011/twin/twin1/questions.json';
import biology_2011_Twin2 from '../biology/2011/twin/twin2/questions.json';
import biology_2011_Twin3 from '../biology/2011/twin/twin3/questions.json';
import biology_2012_Orig from '../biology/2012/original/questions.json';
import biology_2012_Twin1 from '../biology/2012/twin/twin1/questions.json';
import biology_2012_Twin2 from '../biology/2012/twin/twin2/questions.json';
import biology_2012_Twin3 from '../biology/2012/twin/twin3/questions.json';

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
  biology_2003_Twin1 as YearQuestionFileEnvelope,
  biology_2003_Twin2 as YearQuestionFileEnvelope,
  biology_2003_Twin3 as YearQuestionFileEnvelope,
  biology_2004_Twin1 as YearQuestionFileEnvelope,
  biology_2004_Twin2 as YearQuestionFileEnvelope,
  biology_2004_Twin3 as YearQuestionFileEnvelope,
  biology_2005_Twin1 as YearQuestionFileEnvelope,
  biology_2005_Twin2 as YearQuestionFileEnvelope,
  biology_2005_Twin3 as YearQuestionFileEnvelope,
  biology_2006_Twin1 as YearQuestionFileEnvelope,
  biology_2006_Twin2 as YearQuestionFileEnvelope,
  biology_2006_Twin3 as YearQuestionFileEnvelope,
  biology_2007_Twin1 as YearQuestionFileEnvelope,
  biology_2007_Twin2 as YearQuestionFileEnvelope,
  biology_2007_Twin3 as YearQuestionFileEnvelope,
  biology_2008_Twin1 as YearQuestionFileEnvelope,
  biology_2008_Twin2 as YearQuestionFileEnvelope,
  biology_2008_Twin3 as YearQuestionFileEnvelope,
  biology_2009_Twin1 as YearQuestionFileEnvelope,
  biology_2009_Twin2 as YearQuestionFileEnvelope,
  biology_2009_Twin3 as YearQuestionFileEnvelope,
  biology_2010_Twin1 as YearQuestionFileEnvelope,
  biology_2010_Twin2 as YearQuestionFileEnvelope,
  biology_2010_Twin3 as YearQuestionFileEnvelope,
  biology_2011_Twin1 as YearQuestionFileEnvelope,
  biology_2011_Twin2 as YearQuestionFileEnvelope,
  biology_2011_Twin3 as YearQuestionFileEnvelope,
  biology_2012_Twin1 as YearQuestionFileEnvelope,
  biology_2012_Twin2 as YearQuestionFileEnvelope,
  biology_2012_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
