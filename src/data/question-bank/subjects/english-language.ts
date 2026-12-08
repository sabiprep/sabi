import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import english_language_2000_Orig from '../english-language/2000/original/questions.json';
import english_language_2000_Twin1 from '../english-language/2000/twin/twin1/questions.json';
import english_language_2000_Twin2 from '../english-language/2000/twin/twin2/questions.json';
import english_language_2000_Twin3 from '../english-language/2000/twin/twin3/questions.json';
import english_language_2001_Orig from '../english-language/2001/original/questions.json';
import english_language_2001_Twin1 from '../english-language/2001/twin/twin1/questions.json';
import english_language_2001_Twin2 from '../english-language/2001/twin/twin2/questions.json';
import english_language_2001_Twin3 from '../english-language/2001/twin/twin3/questions.json';
import english_language_2002_Orig from '../english-language/2002/original/questions.json';
import english_language_2002_Twin1 from '../english-language/2002/twin/twin1/questions.json';
import english_language_2002_Twin2 from '../english-language/2002/twin/twin2/questions.json';
import english_language_2002_Twin3 from '../english-language/2002/twin/twin3/questions.json';
import english_language_2003_Orig from '../english-language/2003/original/questions.json';
import english_language_2003_Twin1 from '../english-language/2003/twin/twin1/questions.json';
import english_language_2003_Twin2 from '../english-language/2003/twin/twin2/questions.json';
import english_language_2003_Twin3 from '../english-language/2003/twin/twin3/questions.json';
import english_language_2004_Orig from '../english-language/2004/original/questions.json';
import english_language_2004_Twin1 from '../english-language/2004/twin/twin1/questions.json';
import english_language_2004_Twin2 from '../english-language/2004/twin/twin2/questions.json';
import english_language_2004_Twin3 from '../english-language/2004/twin/twin3/questions.json';
import english_language_2005_Orig from '../english-language/2005/original/questions.json';
import english_language_2005_Twin1 from '../english-language/2005/twin/twin1/questions.json';
import english_language_2005_Twin2 from '../english-language/2005/twin/twin2/questions.json';
import english_language_2005_Twin3 from '../english-language/2005/twin/twin3/questions.json';
import english_language_2006_Orig from '../english-language/2006/original/questions.json';
import english_language_2006_Twin1 from '../english-language/2006/twin/twin1/questions.json';
import english_language_2006_Twin2 from '../english-language/2006/twin/twin2/questions.json';
import english_language_2006_Twin3 from '../english-language/2006/twin/twin3/questions.json';
import english_language_2007_Orig from '../english-language/2007/original/questions.json';
import english_language_2007_Twin1 from '../english-language/2007/twin/twin1/questions.json';
import english_language_2007_Twin2 from '../english-language/2007/twin/twin2/questions.json';
import english_language_2007_Twin3 from '../english-language/2007/twin/twin3/questions.json';
import english_language_2008_Orig from '../english-language/2008/original/questions.json';
import english_language_2008_Twin1 from '../english-language/2008/twin/twin1/questions.json';
import english_language_2008_Twin2 from '../english-language/2008/twin/twin2/questions.json';
import english_language_2008_Twin3 from '../english-language/2008/twin/twin3/questions.json';
import english_language_2009_Orig from '../english-language/2009/original/questions.json';
import english_language_2009_Twin1 from '../english-language/2009/twin/twin1/questions.json';
import english_language_2009_Twin2 from '../english-language/2009/twin/twin2/questions.json';
import english_language_2009_Twin3 from '../english-language/2009/twin/twin3/questions.json';
import english_language_2010_Orig from '../english-language/2010/original/questions.json';
import english_language_2010_Twin1 from '../english-language/2010/twin/twin1/questions.json';
import english_language_2010_Twin2 from '../english-language/2010/twin/twin2/questions.json';
import english_language_2010_Twin3 from '../english-language/2010/twin/twin3/questions.json';
import english_language_2011_Orig from '../english-language/2011/original/questions.json';
import english_language_2011_Twin1 from '../english-language/2011/twin/twin1/questions.json';
import english_language_2011_Twin2 from '../english-language/2011/twin/twin2/questions.json';
import english_language_2011_Twin3 from '../english-language/2011/twin/twin3/questions.json';
import english_language_2012_Orig from '../english-language/2012/original/questions.json';
import english_language_2012_Twin1 from '../english-language/2012/twin/twin1/questions.json';
import english_language_2012_Twin2 from '../english-language/2012/twin/twin2/questions.json';
import english_language_2012_Twin3 from '../english-language/2012/twin/twin3/questions.json';
import english_language_2013_Orig from '../english-language/2013/original/questions.json';
import english_language_2013_Twin1 from '../english-language/2013/twin/twin1/questions.json';
import english_language_2013_Twin2 from '../english-language/2013/twin/twin2/questions.json';
import english_language_2013_Twin3 from '../english-language/2013/twin/twin3/questions.json';
import english_language_2014_Orig from '../english-language/2014/original/questions.json';
import english_language_2014_Twin1 from '../english-language/2014/twin/twin1/questions.json';
import english_language_2014_Twin2 from '../english-language/2014/twin/twin2/questions.json';
import english_language_2014_Twin3 from '../english-language/2014/twin/twin3/questions.json';
import english_language_2015_Orig from '../english-language/2015/original/questions.json';
import english_language_2015_Twin1 from '../english-language/2015/twin/twin1/questions.json';
import english_language_2015_Twin2 from '../english-language/2015/twin/twin2/questions.json';
import english_language_2015_Twin3 from '../english-language/2015/twin/twin3/questions.json';
import english_language_2016_Orig from '../english-language/2016/original/questions.json';
import english_language_2016_Twin1 from '../english-language/2016/twin/twin1/questions.json';
import english_language_2016_Twin2 from '../english-language/2016/twin/twin2/questions.json';
import english_language_2016_Twin3 from '../english-language/2016/twin/twin3/questions.json';
import english_language_2017_Orig from '../english-language/2017/original/questions.json';
import english_language_2017_Twin1 from '../english-language/2017/twin/twin1/questions.json';
import english_language_2017_Twin2 from '../english-language/2017/twin/twin2/questions.json';
import english_language_2017_Twin3 from '../english-language/2017/twin/twin3/questions.json';
import english_language_2018_Orig from '../english-language/2018/original/questions.json';
import english_language_2018_Twin1 from '../english-language/2018/twin/twin1/questions.json';
import english_language_2018_Twin2 from '../english-language/2018/twin/twin2/questions.json';
import english_language_2018_Twin3 from '../english-language/2018/twin/twin3/questions.json';
import english_language_2019_Orig from '../english-language/2019/original/questions.json';
import english_language_2019_Twin1 from '../english-language/2019/twin/twin1/questions.json';
import english_language_2019_Twin2 from '../english-language/2019/twin/twin2/questions.json';
import english_language_2019_Twin3 from '../english-language/2019/twin/twin3/questions.json';
import english_language_2020_Orig from '../english-language/2020/original/questions.json';
import english_language_2020_Twin1 from '../english-language/2020/twin/twin1/questions.json';
import english_language_2020_Twin2 from '../english-language/2020/twin/twin2/questions.json';
import english_language_2020_Twin3 from '../english-language/2020/twin/twin3/questions.json';
import english_language_2021_Orig from '../english-language/2021/original/questions.json';
import english_language_2021_Twin1 from '../english-language/2021/twin/twin1/questions.json';
import english_language_2021_Twin2 from '../english-language/2021/twin/twin2/questions.json';
import english_language_2021_Twin3 from '../english-language/2021/twin/twin3/questions.json';
import english_language_2022_Orig from '../english-language/2022/original/questions.json';
import english_language_2022_Twin1 from '../english-language/2022/twin/twin1/questions.json';
import english_language_2022_Twin2 from '../english-language/2022/twin/twin2/questions.json';
import english_language_2022_Twin3 from '../english-language/2022/twin/twin3/questions.json';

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
  english_language_2000_Twin1 as YearQuestionFileEnvelope,
  english_language_2000_Twin2 as YearQuestionFileEnvelope,
  english_language_2000_Twin3 as YearQuestionFileEnvelope,
  english_language_2001_Twin1 as YearQuestionFileEnvelope,
  english_language_2001_Twin2 as YearQuestionFileEnvelope,
  english_language_2001_Twin3 as YearQuestionFileEnvelope,
  english_language_2002_Twin1 as YearQuestionFileEnvelope,
  english_language_2002_Twin2 as YearQuestionFileEnvelope,
  english_language_2002_Twin3 as YearQuestionFileEnvelope,
  english_language_2003_Twin1 as YearQuestionFileEnvelope,
  english_language_2003_Twin2 as YearQuestionFileEnvelope,
  english_language_2003_Twin3 as YearQuestionFileEnvelope,
  english_language_2004_Twin1 as YearQuestionFileEnvelope,
  english_language_2004_Twin2 as YearQuestionFileEnvelope,
  english_language_2004_Twin3 as YearQuestionFileEnvelope,
  english_language_2005_Twin1 as YearQuestionFileEnvelope,
  english_language_2005_Twin2 as YearQuestionFileEnvelope,
  english_language_2005_Twin3 as YearQuestionFileEnvelope,
  english_language_2006_Twin1 as YearQuestionFileEnvelope,
  english_language_2006_Twin2 as YearQuestionFileEnvelope,
  english_language_2006_Twin3 as YearQuestionFileEnvelope,
  english_language_2007_Twin1 as YearQuestionFileEnvelope,
  english_language_2007_Twin2 as YearQuestionFileEnvelope,
  english_language_2007_Twin3 as YearQuestionFileEnvelope,
  english_language_2008_Twin1 as YearQuestionFileEnvelope,
  english_language_2008_Twin2 as YearQuestionFileEnvelope,
  english_language_2008_Twin3 as YearQuestionFileEnvelope,
  english_language_2009_Twin1 as YearQuestionFileEnvelope,
  english_language_2009_Twin2 as YearQuestionFileEnvelope,
  english_language_2009_Twin3 as YearQuestionFileEnvelope,
  english_language_2010_Twin1 as YearQuestionFileEnvelope,
  english_language_2010_Twin2 as YearQuestionFileEnvelope,
  english_language_2010_Twin3 as YearQuestionFileEnvelope,
  english_language_2011_Twin1 as YearQuestionFileEnvelope,
  english_language_2011_Twin2 as YearQuestionFileEnvelope,
  english_language_2011_Twin3 as YearQuestionFileEnvelope,
  english_language_2012_Twin1 as YearQuestionFileEnvelope,
  english_language_2012_Twin2 as YearQuestionFileEnvelope,
  english_language_2012_Twin3 as YearQuestionFileEnvelope,
  english_language_2013_Twin1 as YearQuestionFileEnvelope,
  english_language_2013_Twin2 as YearQuestionFileEnvelope,
  english_language_2013_Twin3 as YearQuestionFileEnvelope,
  english_language_2014_Twin1 as YearQuestionFileEnvelope,
  english_language_2014_Twin2 as YearQuestionFileEnvelope,
  english_language_2014_Twin3 as YearQuestionFileEnvelope,
  english_language_2015_Twin1 as YearQuestionFileEnvelope,
  english_language_2015_Twin2 as YearQuestionFileEnvelope,
  english_language_2015_Twin3 as YearQuestionFileEnvelope,
  english_language_2016_Twin1 as YearQuestionFileEnvelope,
  english_language_2016_Twin2 as YearQuestionFileEnvelope,
  english_language_2016_Twin3 as YearQuestionFileEnvelope,
  english_language_2017_Twin1 as YearQuestionFileEnvelope,
  english_language_2017_Twin2 as YearQuestionFileEnvelope,
  english_language_2017_Twin3 as YearQuestionFileEnvelope,
  english_language_2018_Twin1 as YearQuestionFileEnvelope,
  english_language_2018_Twin2 as YearQuestionFileEnvelope,
  english_language_2018_Twin3 as YearQuestionFileEnvelope,
  english_language_2019_Twin1 as YearQuestionFileEnvelope,
  english_language_2019_Twin2 as YearQuestionFileEnvelope,
  english_language_2019_Twin3 as YearQuestionFileEnvelope,
  english_language_2020_Twin1 as YearQuestionFileEnvelope,
  english_language_2020_Twin2 as YearQuestionFileEnvelope,
  english_language_2020_Twin3 as YearQuestionFileEnvelope,
  english_language_2021_Twin1 as YearQuestionFileEnvelope,
  english_language_2021_Twin2 as YearQuestionFileEnvelope,
  english_language_2021_Twin3 as YearQuestionFileEnvelope,
  english_language_2022_Twin1 as YearQuestionFileEnvelope,
  english_language_2022_Twin2 as YearQuestionFileEnvelope,
  english_language_2022_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
