import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import government_2001_Orig from '../government/2001/original/questions.json';
import government_2001_Twin1 from '../government/2001/twin/twin1/questions.json';
import government_2001_Twin2 from '../government/2001/twin/twin2/questions.json';
import government_2001_Twin3 from '../government/2001/twin/twin3/questions.json';
import government_2002_Orig from '../government/2002/original/questions.json';
import government_2002_Twin1 from '../government/2002/twin/twin1/questions.json';
import government_2002_Twin2 from '../government/2002/twin/twin2/questions.json';
import government_2002_Twin3 from '../government/2002/twin/twin3/questions.json';
import government_2003_Orig from '../government/2003/original/questions.json';
import government_2003_Twin1 from '../government/2003/twin/twin1/questions.json';
import government_2003_Twin2 from '../government/2003/twin/twin2/questions.json';
import government_2003_Twin3 from '../government/2003/twin/twin3/questions.json';
import government_2004_Orig from '../government/2004/original/questions.json';
import government_2004_Twin1 from '../government/2004/twin/twin1/questions.json';
import government_2004_Twin2 from '../government/2004/twin/twin2/questions.json';
import government_2004_Twin3 from '../government/2004/twin/twin3/questions.json';
import government_2005_Orig from '../government/2005/original/questions.json';
import government_2005_Twin1 from '../government/2005/twin/twin1/questions.json';
import government_2005_Twin2 from '../government/2005/twin/twin2/questions.json';
import government_2005_Twin3 from '../government/2005/twin/twin3/questions.json';
import government_2006_Orig from '../government/2006/original/questions.json';
import government_2006_Twin1 from '../government/2006/twin/twin1/questions.json';
import government_2006_Twin2 from '../government/2006/twin/twin2/questions.json';
import government_2006_Twin3 from '../government/2006/twin/twin3/questions.json';
import government_2007_Orig from '../government/2007/original/questions.json';
import government_2007_Twin1 from '../government/2007/twin/twin1/questions.json';
import government_2007_Twin2 from '../government/2007/twin/twin2/questions.json';
import government_2007_Twin3 from '../government/2007/twin/twin3/questions.json';
import government_2008_Orig from '../government/2008/original/questions.json';
import government_2008_Twin1 from '../government/2008/twin/twin1/questions.json';
import government_2008_Twin2 from '../government/2008/twin/twin2/questions.json';
import government_2008_Twin3 from '../government/2008/twin/twin3/questions.json';
import government_2009_Orig from '../government/2009/original/questions.json';
import government_2009_Twin1 from '../government/2009/twin/twin1/questions.json';
import government_2009_Twin2 from '../government/2009/twin/twin2/questions.json';
import government_2009_Twin3 from '../government/2009/twin/twin3/questions.json';
import government_2010_Orig from '../government/2010/original/questions.json';
import government_2010_Twin1 from '../government/2010/twin/twin1/questions.json';
import government_2010_Twin2 from '../government/2010/twin/twin2/questions.json';
import government_2010_Twin3 from '../government/2010/twin/twin3/questions.json';
import government_2011_Orig from '../government/2011/original/questions.json';
import government_2011_Twin1 from '../government/2011/twin/twin1/questions.json';
import government_2011_Twin2 from '../government/2011/twin/twin2/questions.json';
import government_2011_Twin3 from '../government/2011/twin/twin3/questions.json';
import government_2012_Orig from '../government/2012/original/questions.json';
import government_2012_Twin1 from '../government/2012/twin/twin1/questions.json';
import government_2012_Twin2 from '../government/2012/twin/twin2/questions.json';
import government_2012_Twin3 from '../government/2012/twin/twin3/questions.json';
import government_2013_Orig from '../government/2013/original/questions.json';
import government_2013_Twin1 from '../government/2013/twin/twin1/questions.json';
import government_2013_Twin2 from '../government/2013/twin/twin2/questions.json';
import government_2013_Twin3 from '../government/2013/twin/twin3/questions.json';
import government_2014_Orig from '../government/2014/original/questions.json';
import government_2014_Twin1 from '../government/2014/twin/twin1/questions.json';
import government_2014_Twin2 from '../government/2014/twin/twin2/questions.json';
import government_2014_Twin3 from '../government/2014/twin/twin3/questions.json';
import government_2015_Orig from '../government/2015/original/questions.json';
import government_2015_Twin1 from '../government/2015/twin/twin1/questions.json';
import government_2015_Twin2 from '../government/2015/twin/twin2/questions.json';
import government_2015_Twin3 from '../government/2015/twin/twin3/questions.json';
import government_2016_Orig from '../government/2016/original/questions.json';
import government_2016_Twin1 from '../government/2016/twin/twin1/questions.json';
import government_2016_Twin2 from '../government/2016/twin/twin2/questions.json';
import government_2016_Twin3 from '../government/2016/twin/twin3/questions.json';
import government_2017_Orig from '../government/2017/original/questions.json';
import government_2017_Twin1 from '../government/2017/twin/twin1/questions.json';
import government_2017_Twin2 from '../government/2017/twin/twin2/questions.json';
import government_2017_Twin3 from '../government/2017/twin/twin3/questions.json';
import government_2018_Orig from '../government/2018/original/questions.json';
import government_2018_Twin1 from '../government/2018/twin/twin1/questions.json';
import government_2018_Twin2 from '../government/2018/twin/twin2/questions.json';
import government_2018_Twin3 from '../government/2018/twin/twin3/questions.json';
import government_2019_Orig from '../government/2019/original/questions.json';
import government_2019_Twin1 from '../government/2019/twin/twin1/questions.json';
import government_2019_Twin2 from '../government/2019/twin/twin2/questions.json';
import government_2019_Twin3 from '../government/2019/twin/twin3/questions.json';
import government_2020_Orig from '../government/2020/original/questions.json';
import government_2020_Twin1 from '../government/2020/twin/twin1/questions.json';
import government_2020_Twin2 from '../government/2020/twin/twin2/questions.json';
import government_2020_Twin3 from '../government/2020/twin/twin3/questions.json';
import government_2021_Orig from '../government/2021/original/questions.json';
import government_2021_Twin1 from '../government/2021/twin/twin1/questions.json';
import government_2021_Twin2 from '../government/2021/twin/twin2/questions.json';
import government_2021_Twin3 from '../government/2021/twin/twin3/questions.json';
import government_2022_Orig from '../government/2022/original/questions.json';
import government_2022_Twin1 from '../government/2022/twin/twin1/questions.json';
import government_2022_Twin2 from '../government/2022/twin/twin2/questions.json';
import government_2022_Twin3 from '../government/2022/twin/twin3/questions.json';
import government_2023_Orig from '../government/2023/original/questions.json';
import government_2023_Twin1 from '../government/2023/twin/twin1/questions.json';
import government_2023_Twin2 from '../government/2023/twin/twin2/questions.json';
import government_2023_Twin3 from '../government/2023/twin/twin3/questions.json';
import government_2024_Orig from '../government/2024/original/questions.json';
import government_2024_Twin1 from '../government/2024/twin/twin1/questions.json';
import government_2024_Twin2 from '../government/2024/twin/twin2/questions.json';
import government_2024_Twin3 from '../government/2024/twin/twin3/questions.json';
import government_2025_Orig from '../government/2025/original/questions.json';
import government_2025_Twin1 from '../government/2025/twin/twin1/questions.json';
import government_2025_Twin2 from '../government/2025/twin/twin2/questions.json';
import government_2025_Twin3 from '../government/2025/twin/twin3/questions.json';
import government_2026_Orig from '../government/2026/original/questions.json';
import government_2026_Twin1 from '../government/2026/twin/twin1/questions.json';
import government_2026_Twin2 from '../government/2026/twin/twin2/questions.json';
import government_2026_Twin3 from '../government/2026/twin/twin3/questions.json';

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
  government_2001_Twin1 as YearQuestionFileEnvelope,
  government_2001_Twin2 as YearQuestionFileEnvelope,
  government_2001_Twin3 as YearQuestionFileEnvelope,
  government_2002_Twin1 as YearQuestionFileEnvelope,
  government_2002_Twin2 as YearQuestionFileEnvelope,
  government_2002_Twin3 as YearQuestionFileEnvelope,
  government_2003_Twin1 as YearQuestionFileEnvelope,
  government_2003_Twin2 as YearQuestionFileEnvelope,
  government_2003_Twin3 as YearQuestionFileEnvelope,
  government_2004_Twin1 as YearQuestionFileEnvelope,
  government_2004_Twin2 as YearQuestionFileEnvelope,
  government_2004_Twin3 as YearQuestionFileEnvelope,
  government_2005_Twin1 as YearQuestionFileEnvelope,
  government_2005_Twin2 as YearQuestionFileEnvelope,
  government_2005_Twin3 as YearQuestionFileEnvelope,
  government_2006_Twin1 as YearQuestionFileEnvelope,
  government_2006_Twin2 as YearQuestionFileEnvelope,
  government_2006_Twin3 as YearQuestionFileEnvelope,
  government_2007_Twin1 as YearQuestionFileEnvelope,
  government_2007_Twin2 as YearQuestionFileEnvelope,
  government_2007_Twin3 as YearQuestionFileEnvelope,
  government_2008_Twin1 as YearQuestionFileEnvelope,
  government_2008_Twin2 as YearQuestionFileEnvelope,
  government_2008_Twin3 as YearQuestionFileEnvelope,
  government_2009_Twin1 as YearQuestionFileEnvelope,
  government_2009_Twin2 as YearQuestionFileEnvelope,
  government_2009_Twin3 as YearQuestionFileEnvelope,
  government_2010_Twin1 as YearQuestionFileEnvelope,
  government_2010_Twin2 as YearQuestionFileEnvelope,
  government_2010_Twin3 as YearQuestionFileEnvelope,
  government_2011_Twin1 as YearQuestionFileEnvelope,
  government_2011_Twin2 as YearQuestionFileEnvelope,
  government_2011_Twin3 as YearQuestionFileEnvelope,
  government_2012_Twin1 as YearQuestionFileEnvelope,
  government_2012_Twin2 as YearQuestionFileEnvelope,
  government_2012_Twin3 as YearQuestionFileEnvelope,
  government_2013_Twin1 as YearQuestionFileEnvelope,
  government_2013_Twin2 as YearQuestionFileEnvelope,
  government_2013_Twin3 as YearQuestionFileEnvelope,
  government_2014_Twin1 as YearQuestionFileEnvelope,
  government_2014_Twin2 as YearQuestionFileEnvelope,
  government_2014_Twin3 as YearQuestionFileEnvelope,
  government_2015_Twin1 as YearQuestionFileEnvelope,
  government_2015_Twin2 as YearQuestionFileEnvelope,
  government_2015_Twin3 as YearQuestionFileEnvelope,
  government_2016_Twin1 as YearQuestionFileEnvelope,
  government_2016_Twin2 as YearQuestionFileEnvelope,
  government_2016_Twin3 as YearQuestionFileEnvelope,
  government_2017_Twin1 as YearQuestionFileEnvelope,
  government_2017_Twin2 as YearQuestionFileEnvelope,
  government_2017_Twin3 as YearQuestionFileEnvelope,
  government_2018_Twin1 as YearQuestionFileEnvelope,
  government_2018_Twin2 as YearQuestionFileEnvelope,
  government_2018_Twin3 as YearQuestionFileEnvelope,
  government_2019_Twin1 as YearQuestionFileEnvelope,
  government_2019_Twin2 as YearQuestionFileEnvelope,
  government_2019_Twin3 as YearQuestionFileEnvelope,
  government_2020_Twin1 as YearQuestionFileEnvelope,
  government_2020_Twin2 as YearQuestionFileEnvelope,
  government_2020_Twin3 as YearQuestionFileEnvelope,
  government_2021_Twin1 as YearQuestionFileEnvelope,
  government_2021_Twin2 as YearQuestionFileEnvelope,
  government_2021_Twin3 as YearQuestionFileEnvelope,
  government_2022_Twin1 as YearQuestionFileEnvelope,
  government_2022_Twin2 as YearQuestionFileEnvelope,
  government_2022_Twin3 as YearQuestionFileEnvelope,
  government_2023_Twin1 as YearQuestionFileEnvelope,
  government_2023_Twin2 as YearQuestionFileEnvelope,
  government_2023_Twin3 as YearQuestionFileEnvelope,
  government_2024_Twin1 as YearQuestionFileEnvelope,
  government_2024_Twin2 as YearQuestionFileEnvelope,
  government_2024_Twin3 as YearQuestionFileEnvelope,
  government_2025_Twin1 as YearQuestionFileEnvelope,
  government_2025_Twin2 as YearQuestionFileEnvelope,
  government_2025_Twin3 as YearQuestionFileEnvelope,
  government_2026_Twin1 as YearQuestionFileEnvelope,
  government_2026_Twin2 as YearQuestionFileEnvelope,
  government_2026_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
