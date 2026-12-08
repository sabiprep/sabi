import type { Question } from '../../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  type YearQuestionFileEnvelope,
} from '../runtimeTransform';

import physics_2004_Orig from '../physics/2004/original/questions.json';
import physics_2004_Twin1 from '../physics/2004/twin/twin1/questions.json';
import physics_2004_Twin2 from '../physics/2004/twin/twin2/questions.json';
import physics_2004_Twin3 from '../physics/2004/twin/twin3/questions.json';
import physics_2005_Orig from '../physics/2005/original/questions.json';
import physics_2005_Twin1 from '../physics/2005/twin/twin1/questions.json';
import physics_2005_Twin2 from '../physics/2005/twin/twin2/questions.json';
import physics_2005_Twin3 from '../physics/2005/twin/twin3/questions.json';
import physics_2006_Orig from '../physics/2006/original/questions.json';
import physics_2006_Twin1 from '../physics/2006/twin/twin1/questions.json';
import physics_2006_Twin2 from '../physics/2006/twin/twin2/questions.json';
import physics_2006_Twin3 from '../physics/2006/twin/twin3/questions.json';
import physics_2007_Orig from '../physics/2007/original/questions.json';
import physics_2007_Twin1 from '../physics/2007/twin/twin1/questions.json';
import physics_2007_Twin2 from '../physics/2007/twin/twin2/questions.json';
import physics_2007_Twin3 from '../physics/2007/twin/twin3/questions.json';
import physics_2008_Orig from '../physics/2008/original/questions.json';
import physics_2008_Twin1 from '../physics/2008/twin/twin1/questions.json';
import physics_2008_Twin2 from '../physics/2008/twin/twin2/questions.json';
import physics_2008_Twin3 from '../physics/2008/twin/twin3/questions.json';
import physics_2009_Orig from '../physics/2009/original/questions.json';
import physics_2009_Twin1 from '../physics/2009/twin/twin1/questions.json';
import physics_2009_Twin2 from '../physics/2009/twin/twin2/questions.json';
import physics_2009_Twin3 from '../physics/2009/twin/twin3/questions.json';
import physics_2010_Orig from '../physics/2010/original/questions.json';
import physics_2010_Twin1 from '../physics/2010/twin/twin1/questions.json';
import physics_2010_Twin2 from '../physics/2010/twin/twin2/questions.json';
import physics_2010_Twin3 from '../physics/2010/twin/twin3/questions.json';
import physics_2011_Orig from '../physics/2011/original/questions.json';
import physics_2011_Twin1 from '../physics/2011/twin/twin1/questions.json';
import physics_2011_Twin2 from '../physics/2011/twin/twin2/questions.json';
import physics_2011_Twin3 from '../physics/2011/twin/twin3/questions.json';
import physics_2012_Orig from '../physics/2012/original/questions.json';
import physics_2012_Twin1 from '../physics/2012/twin/twin1/questions.json';
import physics_2012_Twin2 from '../physics/2012/twin/twin2/questions.json';
import physics_2012_Twin3 from '../physics/2012/twin/twin3/questions.json';
import physics_2013_Orig from '../physics/2013/original/questions.json';
import physics_2013_Twin1 from '../physics/2013/twin/twin1/questions.json';
import physics_2013_Twin2 from '../physics/2013/twin/twin2/questions.json';
import physics_2013_Twin3 from '../physics/2013/twin/twin3/questions.json';
import physics_2014_Orig from '../physics/2014/original/questions.json';
import physics_2014_Twin1 from '../physics/2014/twin/twin1/questions.json';
import physics_2014_Twin2 from '../physics/2014/twin/twin2/questions.json';
import physics_2014_Twin3 from '../physics/2014/twin/twin3/questions.json';
import physics_2015_Orig from '../physics/2015/original/questions.json';
import physics_2015_Twin1 from '../physics/2015/twin/twin1/questions.json';
import physics_2015_Twin2 from '../physics/2015/twin/twin2/questions.json';
import physics_2015_Twin3 from '../physics/2015/twin/twin3/questions.json';
import physics_2016_Orig from '../physics/2016/original/questions.json';
import physics_2016_Twin1 from '../physics/2016/twin/twin1/questions.json';
import physics_2016_Twin2 from '../physics/2016/twin/twin2/questions.json';
import physics_2016_Twin3 from '../physics/2016/twin/twin3/questions.json';
import physics_2017_Orig from '../physics/2017/original/questions.json';
import physics_2017_Twin1 from '../physics/2017/twin/twin1/questions.json';
import physics_2017_Twin2 from '../physics/2017/twin/twin2/questions.json';
import physics_2017_Twin3 from '../physics/2017/twin/twin3/questions.json';
import physics_2018_Orig from '../physics/2018/original/questions.json';
import physics_2018_Twin1 from '../physics/2018/twin/twin1/questions.json';
import physics_2018_Twin2 from '../physics/2018/twin/twin2/questions.json';
import physics_2018_Twin3 from '../physics/2018/twin/twin3/questions.json';
import physics_2019_Orig from '../physics/2019/original/questions.json';
import physics_2019_Twin1 from '../physics/2019/twin/twin1/questions.json';
import physics_2019_Twin2 from '../physics/2019/twin/twin2/questions.json';
import physics_2019_Twin3 from '../physics/2019/twin/twin3/questions.json';
import physics_2020_Orig from '../physics/2020/original/questions.json';
import physics_2020_Twin1 from '../physics/2020/twin/twin1/questions.json';
import physics_2020_Twin2 from '../physics/2020/twin/twin2/questions.json';
import physics_2020_Twin3 from '../physics/2020/twin/twin3/questions.json';
import physics_2021_Orig from '../physics/2021/original/questions.json';
import physics_2021_Twin1 from '../physics/2021/twin/twin1/questions.json';
import physics_2021_Twin2 from '../physics/2021/twin/twin2/questions.json';
import physics_2021_Twin3 from '../physics/2021/twin/twin3/questions.json';
import physics_2022_Orig from '../physics/2022/original/questions.json';
import physics_2022_Twin1 from '../physics/2022/twin/twin1/questions.json';
import physics_2022_Twin2 from '../physics/2022/twin/twin2/questions.json';
import physics_2022_Twin3 from '../physics/2022/twin/twin3/questions.json';
import physics_2023_Orig from '../physics/2023/original/questions.json';
import physics_2023_Twin1 from '../physics/2023/twin/twin1/questions.json';
import physics_2023_Twin2 from '../physics/2023/twin/twin2/questions.json';
import physics_2023_Twin3 from '../physics/2023/twin/twin3/questions.json';
import physics_2024_Orig from '../physics/2024/original/questions.json';
import physics_2024_Twin1 from '../physics/2024/twin/twin1/questions.json';
import physics_2024_Twin2 from '../physics/2024/twin/twin2/questions.json';
import physics_2024_Twin3 from '../physics/2024/twin/twin3/questions.json';
import physics_2025_Orig from '../physics/2025/original/questions.json';
import physics_2025_Twin1 from '../physics/2025/twin/twin1/questions.json';
import physics_2025_Twin2 from '../physics/2025/twin/twin2/questions.json';
import physics_2025_Twin3 from '../physics/2025/twin/twin3/questions.json';
import physics_2026_Orig from '../physics/2026/original/questions.json';
import physics_2026_Twin1 from '../physics/2026/twin/twin1/questions.json';
import physics_2026_Twin2 from '../physics/2026/twin/twin2/questions.json';
import physics_2026_Twin3 from '../physics/2026/twin/twin3/questions.json';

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
  physics_2004_Twin1 as YearQuestionFileEnvelope,
  physics_2004_Twin2 as YearQuestionFileEnvelope,
  physics_2004_Twin3 as YearQuestionFileEnvelope,
  physics_2005_Twin1 as YearQuestionFileEnvelope,
  physics_2005_Twin2 as YearQuestionFileEnvelope,
  physics_2005_Twin3 as YearQuestionFileEnvelope,
  physics_2006_Twin1 as YearQuestionFileEnvelope,
  physics_2006_Twin2 as YearQuestionFileEnvelope,
  physics_2006_Twin3 as YearQuestionFileEnvelope,
  physics_2007_Twin1 as YearQuestionFileEnvelope,
  physics_2007_Twin2 as YearQuestionFileEnvelope,
  physics_2007_Twin3 as YearQuestionFileEnvelope,
  physics_2008_Twin1 as YearQuestionFileEnvelope,
  physics_2008_Twin2 as YearQuestionFileEnvelope,
  physics_2008_Twin3 as YearQuestionFileEnvelope,
  physics_2009_Twin1 as YearQuestionFileEnvelope,
  physics_2009_Twin2 as YearQuestionFileEnvelope,
  physics_2009_Twin3 as YearQuestionFileEnvelope,
  physics_2010_Twin1 as YearQuestionFileEnvelope,
  physics_2010_Twin2 as YearQuestionFileEnvelope,
  physics_2010_Twin3 as YearQuestionFileEnvelope,
  physics_2011_Twin1 as YearQuestionFileEnvelope,
  physics_2011_Twin2 as YearQuestionFileEnvelope,
  physics_2011_Twin3 as YearQuestionFileEnvelope,
  physics_2012_Twin1 as YearQuestionFileEnvelope,
  physics_2012_Twin2 as YearQuestionFileEnvelope,
  physics_2012_Twin3 as YearQuestionFileEnvelope,
  physics_2013_Twin1 as YearQuestionFileEnvelope,
  physics_2013_Twin2 as YearQuestionFileEnvelope,
  physics_2013_Twin3 as YearQuestionFileEnvelope,
  physics_2014_Twin1 as YearQuestionFileEnvelope,
  physics_2014_Twin2 as YearQuestionFileEnvelope,
  physics_2014_Twin3 as YearQuestionFileEnvelope,
  physics_2015_Twin1 as YearQuestionFileEnvelope,
  physics_2015_Twin2 as YearQuestionFileEnvelope,
  physics_2015_Twin3 as YearQuestionFileEnvelope,
  physics_2016_Twin1 as YearQuestionFileEnvelope,
  physics_2016_Twin2 as YearQuestionFileEnvelope,
  physics_2016_Twin3 as YearQuestionFileEnvelope,
  physics_2017_Twin1 as YearQuestionFileEnvelope,
  physics_2017_Twin2 as YearQuestionFileEnvelope,
  physics_2017_Twin3 as YearQuestionFileEnvelope,
  physics_2018_Twin1 as YearQuestionFileEnvelope,
  physics_2018_Twin2 as YearQuestionFileEnvelope,
  physics_2018_Twin3 as YearQuestionFileEnvelope,
  physics_2019_Twin1 as YearQuestionFileEnvelope,
  physics_2019_Twin2 as YearQuestionFileEnvelope,
  physics_2019_Twin3 as YearQuestionFileEnvelope,
  physics_2020_Twin1 as YearQuestionFileEnvelope,
  physics_2020_Twin2 as YearQuestionFileEnvelope,
  physics_2020_Twin3 as YearQuestionFileEnvelope,
  physics_2021_Twin1 as YearQuestionFileEnvelope,
  physics_2021_Twin2 as YearQuestionFileEnvelope,
  physics_2021_Twin3 as YearQuestionFileEnvelope,
  physics_2022_Twin1 as YearQuestionFileEnvelope,
  physics_2022_Twin2 as YearQuestionFileEnvelope,
  physics_2022_Twin3 as YearQuestionFileEnvelope,
  physics_2023_Twin1 as YearQuestionFileEnvelope,
  physics_2023_Twin2 as YearQuestionFileEnvelope,
  physics_2023_Twin3 as YearQuestionFileEnvelope,
  physics_2024_Twin1 as YearQuestionFileEnvelope,
  physics_2024_Twin2 as YearQuestionFileEnvelope,
  physics_2024_Twin3 as YearQuestionFileEnvelope,
  physics_2025_Twin1 as YearQuestionFileEnvelope,
  physics_2025_Twin2 as YearQuestionFileEnvelope,
  physics_2025_Twin3 as YearQuestionFileEnvelope,
  physics_2026_Twin1 as YearQuestionFileEnvelope,
  physics_2026_Twin2 as YearQuestionFileEnvelope,
  physics_2026_Twin3 as YearQuestionFileEnvelope,
];

export function loadSubjectQuestions(): Question[] {
  return convertEnvelopesToRuntimeQuestions(ORIGINAL_ENVELOPES, TWIN_ENVELOPES);
}
