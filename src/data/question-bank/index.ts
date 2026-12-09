import type { Question } from '../../types';
import {
  convertEnvelopesToRuntimeQuestions,
  toRuntimeQuestion,
  type QuestionVariantFolder,
  type StructuredJambQuestionItem,
  type TwinDifficultyId,
  type YearQuestionBundle,
  type YearQuestionFileEnvelope,
} from './runtimeTransform';

import english_language_2000_Orig from './english-language/2000/original/questions.json';
import english_language_2000_Twin1 from './english-language/2000/twin/twin1/questions.json';
import english_language_2000_Twin2 from './english-language/2000/twin/twin2/questions.json';
import english_language_2000_Twin3 from './english-language/2000/twin/twin3/questions.json';
import english_language_2001_Orig from './english-language/2001/original/questions.json';
import english_language_2001_Twin1 from './english-language/2001/twin/twin1/questions.json';
import english_language_2001_Twin2 from './english-language/2001/twin/twin2/questions.json';
import english_language_2001_Twin3 from './english-language/2001/twin/twin3/questions.json';
import english_language_2002_Orig from './english-language/2002/original/questions.json';
import english_language_2002_Twin1 from './english-language/2002/twin/twin1/questions.json';
import english_language_2002_Twin2 from './english-language/2002/twin/twin2/questions.json';
import english_language_2002_Twin3 from './english-language/2002/twin/twin3/questions.json';
import english_language_2003_Orig from './english-language/2003/original/questions.json';
import english_language_2003_Twin1 from './english-language/2003/twin/twin1/questions.json';
import english_language_2003_Twin2 from './english-language/2003/twin/twin2/questions.json';
import english_language_2003_Twin3 from './english-language/2003/twin/twin3/questions.json';
import english_language_2004_Orig from './english-language/2004/original/questions.json';
import english_language_2004_Twin1 from './english-language/2004/twin/twin1/questions.json';
import english_language_2004_Twin2 from './english-language/2004/twin/twin2/questions.json';
import english_language_2004_Twin3 from './english-language/2004/twin/twin3/questions.json';
import english_language_2005_Orig from './english-language/2005/original/questions.json';
import english_language_2005_Twin1 from './english-language/2005/twin/twin1/questions.json';
import english_language_2005_Twin2 from './english-language/2005/twin/twin2/questions.json';
import english_language_2005_Twin3 from './english-language/2005/twin/twin3/questions.json';
import english_language_2006_Orig from './english-language/2006/original/questions.json';
import english_language_2006_Twin1 from './english-language/2006/twin/twin1/questions.json';
import english_language_2006_Twin2 from './english-language/2006/twin/twin2/questions.json';
import english_language_2006_Twin3 from './english-language/2006/twin/twin3/questions.json';
import english_language_2007_Orig from './english-language/2007/original/questions.json';
import english_language_2007_Twin1 from './english-language/2007/twin/twin1/questions.json';
import english_language_2007_Twin2 from './english-language/2007/twin/twin2/questions.json';
import english_language_2007_Twin3 from './english-language/2007/twin/twin3/questions.json';
import english_language_2008_Orig from './english-language/2008/original/questions.json';
import english_language_2008_Twin1 from './english-language/2008/twin/twin1/questions.json';
import english_language_2008_Twin2 from './english-language/2008/twin/twin2/questions.json';
import english_language_2008_Twin3 from './english-language/2008/twin/twin3/questions.json';
import english_language_2009_Orig from './english-language/2009/original/questions.json';
import english_language_2009_Twin1 from './english-language/2009/twin/twin1/questions.json';
import english_language_2009_Twin2 from './english-language/2009/twin/twin2/questions.json';
import english_language_2009_Twin3 from './english-language/2009/twin/twin3/questions.json';
import english_language_2010_Orig from './english-language/2010/original/questions.json';
import english_language_2010_Twin1 from './english-language/2010/twin/twin1/questions.json';
import english_language_2010_Twin2 from './english-language/2010/twin/twin2/questions.json';
import english_language_2010_Twin3 from './english-language/2010/twin/twin3/questions.json';
import english_language_2011_Orig from './english-language/2011/original/questions.json';
import english_language_2011_Twin1 from './english-language/2011/twin/twin1/questions.json';
import english_language_2011_Twin2 from './english-language/2011/twin/twin2/questions.json';
import english_language_2011_Twin3 from './english-language/2011/twin/twin3/questions.json';
import english_language_2012_Orig from './english-language/2012/original/questions.json';
import english_language_2012_Twin1 from './english-language/2012/twin/twin1/questions.json';
import english_language_2012_Twin2 from './english-language/2012/twin/twin2/questions.json';
import english_language_2012_Twin3 from './english-language/2012/twin/twin3/questions.json';
import english_language_2013_Orig from './english-language/2013/original/questions.json';
import english_language_2013_Twin1 from './english-language/2013/twin/twin1/questions.json';
import english_language_2013_Twin2 from './english-language/2013/twin/twin2/questions.json';
import english_language_2013_Twin3 from './english-language/2013/twin/twin3/questions.json';
import english_language_2014_Orig from './english-language/2014/original/questions.json';
import english_language_2014_Twin1 from './english-language/2014/twin/twin1/questions.json';
import english_language_2014_Twin2 from './english-language/2014/twin/twin2/questions.json';
import english_language_2014_Twin3 from './english-language/2014/twin/twin3/questions.json';
import english_language_2015_Orig from './english-language/2015/original/questions.json';
import english_language_2015_Twin1 from './english-language/2015/twin/twin1/questions.json';
import english_language_2015_Twin2 from './english-language/2015/twin/twin2/questions.json';
import english_language_2015_Twin3 from './english-language/2015/twin/twin3/questions.json';
import english_language_2016_Orig from './english-language/2016/original/questions.json';
import english_language_2016_Twin1 from './english-language/2016/twin/twin1/questions.json';
import english_language_2016_Twin2 from './english-language/2016/twin/twin2/questions.json';
import english_language_2016_Twin3 from './english-language/2016/twin/twin3/questions.json';
import english_language_2017_Orig from './english-language/2017/original/questions.json';
import english_language_2017_Twin1 from './english-language/2017/twin/twin1/questions.json';
import english_language_2017_Twin2 from './english-language/2017/twin/twin2/questions.json';
import english_language_2017_Twin3 from './english-language/2017/twin/twin3/questions.json';
import english_language_2018_Orig from './english-language/2018/original/questions.json';
import english_language_2018_Twin1 from './english-language/2018/twin/twin1/questions.json';
import english_language_2018_Twin2 from './english-language/2018/twin/twin2/questions.json';
import english_language_2018_Twin3 from './english-language/2018/twin/twin3/questions.json';
import english_language_2019_Orig from './english-language/2019/original/questions.json';
import english_language_2019_Twin1 from './english-language/2019/twin/twin1/questions.json';
import english_language_2019_Twin2 from './english-language/2019/twin/twin2/questions.json';
import english_language_2019_Twin3 from './english-language/2019/twin/twin3/questions.json';
import english_language_2020_Orig from './english-language/2020/original/questions.json';
import english_language_2020_Twin1 from './english-language/2020/twin/twin1/questions.json';
import english_language_2020_Twin2 from './english-language/2020/twin/twin2/questions.json';
import english_language_2020_Twin3 from './english-language/2020/twin/twin3/questions.json';
import english_language_2021_Orig from './english-language/2021/original/questions.json';
import english_language_2021_Twin1 from './english-language/2021/twin/twin1/questions.json';
import english_language_2021_Twin2 from './english-language/2021/twin/twin2/questions.json';
import english_language_2021_Twin3 from './english-language/2021/twin/twin3/questions.json';
import english_language_2022_Orig from './english-language/2022/original/questions.json';
import english_language_2022_Twin1 from './english-language/2022/twin/twin1/questions.json';
import english_language_2022_Twin2 from './english-language/2022/twin/twin2/questions.json';
import english_language_2022_Twin3 from './english-language/2022/twin/twin3/questions.json';
import mathematics_2000_Orig from './mathematics/2000/original/questions.json';
import mathematics_2000_Twin1 from './mathematics/2000/twin/twin1/questions.json';
import mathematics_2000_Twin2 from './mathematics/2000/twin/twin2/questions.json';
import mathematics_2000_Twin3 from './mathematics/2000/twin/twin3/questions.json';
import mathematics_2001_Orig from './mathematics/2001/original/questions.json';
import mathematics_2001_Twin1 from './mathematics/2001/twin/twin1/questions.json';
import mathematics_2001_Twin2 from './mathematics/2001/twin/twin2/questions.json';
import mathematics_2001_Twin3 from './mathematics/2001/twin/twin3/questions.json';
import mathematics_2002_Orig from './mathematics/2002/original/questions.json';
import mathematics_2002_Twin1 from './mathematics/2002/twin/twin1/questions.json';
import mathematics_2002_Twin2 from './mathematics/2002/twin/twin2/questions.json';
import mathematics_2002_Twin3 from './mathematics/2002/twin/twin3/questions.json';
import mathematics_2003_Orig from './mathematics/2003/original/questions.json';
import mathematics_2003_Twin1 from './mathematics/2003/twin/twin1/questions.json';
import mathematics_2003_Twin2 from './mathematics/2003/twin/twin2/questions.json';
import mathematics_2003_Twin3 from './mathematics/2003/twin/twin3/questions.json';
import mathematics_2004_Orig from './mathematics/2004/original/questions.json';
import mathematics_2004_Twin1 from './mathematics/2004/twin/twin1/questions.json';
import mathematics_2004_Twin2 from './mathematics/2004/twin/twin2/questions.json';
import mathematics_2004_Twin3 from './mathematics/2004/twin/twin3/questions.json';
import mathematics_2005_Orig from './mathematics/2005/original/questions.json';
import mathematics_2005_Twin1 from './mathematics/2005/twin/twin1/questions.json';
import mathematics_2005_Twin2 from './mathematics/2005/twin/twin2/questions.json';
import mathematics_2005_Twin3 from './mathematics/2005/twin/twin3/questions.json';
import mathematics_2006_Orig from './mathematics/2006/original/questions.json';
import mathematics_2006_Twin1 from './mathematics/2006/twin/twin1/questions.json';
import mathematics_2006_Twin2 from './mathematics/2006/twin/twin2/questions.json';
import mathematics_2006_Twin3 from './mathematics/2006/twin/twin3/questions.json';
import mathematics_2007_Orig from './mathematics/2007/original/questions.json';
import mathematics_2007_Twin1 from './mathematics/2007/twin/twin1/questions.json';
import mathematics_2007_Twin2 from './mathematics/2007/twin/twin2/questions.json';
import mathematics_2007_Twin3 from './mathematics/2007/twin/twin3/questions.json';
import mathematics_2008_Orig from './mathematics/2008/original/questions.json';
import mathematics_2008_Twin1 from './mathematics/2008/twin/twin1/questions.json';
import mathematics_2008_Twin2 from './mathematics/2008/twin/twin2/questions.json';
import mathematics_2008_Twin3 from './mathematics/2008/twin/twin3/questions.json';
import mathematics_2009_Orig from './mathematics/2009/original/questions.json';
import mathematics_2009_Twin1 from './mathematics/2009/twin/twin1/questions.json';
import mathematics_2009_Twin2 from './mathematics/2009/twin/twin2/questions.json';
import mathematics_2009_Twin3 from './mathematics/2009/twin/twin3/questions.json';
import mathematics_2010_Orig from './mathematics/2010/original/questions.json';
import mathematics_2010_Twin1 from './mathematics/2010/twin/twin1/questions.json';
import mathematics_2010_Twin2 from './mathematics/2010/twin/twin2/questions.json';
import mathematics_2010_Twin3 from './mathematics/2010/twin/twin3/questions.json';
import mathematics_2011_Orig from './mathematics/2011/original/questions.json';
import mathematics_2011_Twin1 from './mathematics/2011/twin/twin1/questions.json';
import mathematics_2011_Twin2 from './mathematics/2011/twin/twin2/questions.json';
import mathematics_2011_Twin3 from './mathematics/2011/twin/twin3/questions.json';
import mathematics_2012_Orig from './mathematics/2012/original/questions.json';
import mathematics_2012_Twin1 from './mathematics/2012/twin/twin1/questions.json';
import mathematics_2012_Twin2 from './mathematics/2012/twin/twin2/questions.json';
import mathematics_2012_Twin3 from './mathematics/2012/twin/twin3/questions.json';
import mathematics_2013_Orig from './mathematics/2013/original/questions.json';
import mathematics_2013_Twin1 from './mathematics/2013/twin/twin1/questions.json';
import mathematics_2013_Twin2 from './mathematics/2013/twin/twin2/questions.json';
import mathematics_2013_Twin3 from './mathematics/2013/twin/twin3/questions.json';
import mathematics_2014_Orig from './mathematics/2014/original/questions.json';
import mathematics_2014_Twin1 from './mathematics/2014/twin/twin1/questions.json';
import mathematics_2014_Twin2 from './mathematics/2014/twin/twin2/questions.json';
import mathematics_2014_Twin3 from './mathematics/2014/twin/twin3/questions.json';
import mathematics_2015_Orig from './mathematics/2015/original/questions.json';
import mathematics_2015_Twin1 from './mathematics/2015/twin/twin1/questions.json';
import mathematics_2015_Twin2 from './mathematics/2015/twin/twin2/questions.json';
import mathematics_2015_Twin3 from './mathematics/2015/twin/twin3/questions.json';
import mathematics_2016_Orig from './mathematics/2016/original/questions.json';
import mathematics_2016_Twin1 from './mathematics/2016/twin/twin1/questions.json';
import mathematics_2016_Twin2 from './mathematics/2016/twin/twin2/questions.json';
import mathematics_2016_Twin3 from './mathematics/2016/twin/twin3/questions.json';
import mathematics_2017_Orig from './mathematics/2017/original/questions.json';
import mathematics_2017_Twin1 from './mathematics/2017/twin/twin1/questions.json';
import mathematics_2017_Twin2 from './mathematics/2017/twin/twin2/questions.json';
import mathematics_2017_Twin3 from './mathematics/2017/twin/twin3/questions.json';
import mathematics_2018_Orig from './mathematics/2018/original/questions.json';
import mathematics_2018_Twin1 from './mathematics/2018/twin/twin1/questions.json';
import mathematics_2018_Twin2 from './mathematics/2018/twin/twin2/questions.json';
import mathematics_2018_Twin3 from './mathematics/2018/twin/twin3/questions.json';
import mathematics_2019_Orig from './mathematics/2019/original/questions.json';
import mathematics_2019_Twin1 from './mathematics/2019/twin/twin1/questions.json';
import mathematics_2019_Twin2 from './mathematics/2019/twin/twin2/questions.json';
import mathematics_2019_Twin3 from './mathematics/2019/twin/twin3/questions.json';
import mathematics_2020_Orig from './mathematics/2020/original/questions.json';
import mathematics_2020_Twin1 from './mathematics/2020/twin/twin1/questions.json';
import mathematics_2020_Twin2 from './mathematics/2020/twin/twin2/questions.json';
import mathematics_2020_Twin3 from './mathematics/2020/twin/twin3/questions.json';
import mathematics_2021_Orig from './mathematics/2021/original/questions.json';
import mathematics_2021_Twin1 from './mathematics/2021/twin/twin1/questions.json';
import mathematics_2021_Twin2 from './mathematics/2021/twin/twin2/questions.json';
import mathematics_2021_Twin3 from './mathematics/2021/twin/twin3/questions.json';
import mathematics_2022_Orig from './mathematics/2022/original/questions.json';
import mathematics_2022_Twin1 from './mathematics/2022/twin/twin1/questions.json';
import mathematics_2022_Twin2 from './mathematics/2022/twin/twin2/questions.json';
import mathematics_2022_Twin3 from './mathematics/2022/twin/twin3/questions.json';
import mathematics_2023_Orig from './mathematics/2023/original/questions.json';
import mathematics_2023_Twin1 from './mathematics/2023/twin/twin1/questions.json';
import mathematics_2023_Twin2 from './mathematics/2023/twin/twin2/questions.json';
import mathematics_2023_Twin3 from './mathematics/2023/twin/twin3/questions.json';
import mathematics_2024_Orig from './mathematics/2024/original/questions.json';
import mathematics_2024_Twin1 from './mathematics/2024/twin/twin1/questions.json';
import mathematics_2024_Twin2 from './mathematics/2024/twin/twin2/questions.json';
import mathematics_2024_Twin3 from './mathematics/2024/twin/twin3/questions.json';
import mathematics_2025_Orig from './mathematics/2025/original/questions.json';
import mathematics_2025_Twin1 from './mathematics/2025/twin/twin1/questions.json';
import mathematics_2025_Twin2 from './mathematics/2025/twin/twin2/questions.json';
import mathematics_2025_Twin3 from './mathematics/2025/twin/twin3/questions.json';
import mathematics_2026_Orig from './mathematics/2026/original/questions.json';
import mathematics_2026_Twin1 from './mathematics/2026/twin/twin1/questions.json';
import mathematics_2026_Twin2 from './mathematics/2026/twin/twin2/questions.json';
import mathematics_2026_Twin3 from './mathematics/2026/twin/twin3/questions.json';
import physics_2004_Orig from './physics/2004/original/questions.json';
import physics_2004_Twin1 from './physics/2004/twin/twin1/questions.json';
import physics_2004_Twin2 from './physics/2004/twin/twin2/questions.json';
import physics_2004_Twin3 from './physics/2004/twin/twin3/questions.json';
import physics_2005_Orig from './physics/2005/original/questions.json';
import physics_2005_Twin1 from './physics/2005/twin/twin1/questions.json';
import physics_2005_Twin2 from './physics/2005/twin/twin2/questions.json';
import physics_2005_Twin3 from './physics/2005/twin/twin3/questions.json';
import physics_2006_Orig from './physics/2006/original/questions.json';
import physics_2006_Twin1 from './physics/2006/twin/twin1/questions.json';
import physics_2006_Twin2 from './physics/2006/twin/twin2/questions.json';
import physics_2006_Twin3 from './physics/2006/twin/twin3/questions.json';
import physics_2007_Orig from './physics/2007/original/questions.json';
import physics_2007_Twin1 from './physics/2007/twin/twin1/questions.json';
import physics_2007_Twin2 from './physics/2007/twin/twin2/questions.json';
import physics_2007_Twin3 from './physics/2007/twin/twin3/questions.json';
import physics_2008_Orig from './physics/2008/original/questions.json';
import physics_2008_Twin1 from './physics/2008/twin/twin1/questions.json';
import physics_2008_Twin2 from './physics/2008/twin/twin2/questions.json';
import physics_2008_Twin3 from './physics/2008/twin/twin3/questions.json';
import physics_2009_Orig from './physics/2009/original/questions.json';
import physics_2009_Twin1 from './physics/2009/twin/twin1/questions.json';
import physics_2009_Twin2 from './physics/2009/twin/twin2/questions.json';
import physics_2009_Twin3 from './physics/2009/twin/twin3/questions.json';
import physics_2010_Orig from './physics/2010/original/questions.json';
import physics_2010_Twin1 from './physics/2010/twin/twin1/questions.json';
import physics_2010_Twin2 from './physics/2010/twin/twin2/questions.json';
import physics_2010_Twin3 from './physics/2010/twin/twin3/questions.json';
import physics_2011_Orig from './physics/2011/original/questions.json';
import physics_2011_Twin1 from './physics/2011/twin/twin1/questions.json';
import physics_2011_Twin2 from './physics/2011/twin/twin2/questions.json';
import physics_2011_Twin3 from './physics/2011/twin/twin3/questions.json';
import physics_2012_Orig from './physics/2012/original/questions.json';
import physics_2012_Twin1 from './physics/2012/twin/twin1/questions.json';
import physics_2012_Twin2 from './physics/2012/twin/twin2/questions.json';
import physics_2012_Twin3 from './physics/2012/twin/twin3/questions.json';
import physics_2013_Orig from './physics/2013/original/questions.json';
import physics_2013_Twin1 from './physics/2013/twin/twin1/questions.json';
import physics_2013_Twin2 from './physics/2013/twin/twin2/questions.json';
import physics_2013_Twin3 from './physics/2013/twin/twin3/questions.json';
import physics_2014_Orig from './physics/2014/original/questions.json';
import physics_2014_Twin1 from './physics/2014/twin/twin1/questions.json';
import physics_2014_Twin2 from './physics/2014/twin/twin2/questions.json';
import physics_2014_Twin3 from './physics/2014/twin/twin3/questions.json';
import physics_2015_Orig from './physics/2015/original/questions.json';
import physics_2015_Twin1 from './physics/2015/twin/twin1/questions.json';
import physics_2015_Twin2 from './physics/2015/twin/twin2/questions.json';
import physics_2015_Twin3 from './physics/2015/twin/twin3/questions.json';
import physics_2016_Orig from './physics/2016/original/questions.json';
import physics_2016_Twin1 from './physics/2016/twin/twin1/questions.json';
import physics_2016_Twin2 from './physics/2016/twin/twin2/questions.json';
import physics_2016_Twin3 from './physics/2016/twin/twin3/questions.json';
import physics_2017_Orig from './physics/2017/original/questions.json';
import physics_2017_Twin1 from './physics/2017/twin/twin1/questions.json';
import physics_2017_Twin2 from './physics/2017/twin/twin2/questions.json';
import physics_2017_Twin3 from './physics/2017/twin/twin3/questions.json';
import physics_2018_Orig from './physics/2018/original/questions.json';
import physics_2018_Twin1 from './physics/2018/twin/twin1/questions.json';
import physics_2018_Twin2 from './physics/2018/twin/twin2/questions.json';
import physics_2018_Twin3 from './physics/2018/twin/twin3/questions.json';
import physics_2019_Orig from './physics/2019/original/questions.json';
import physics_2019_Twin1 from './physics/2019/twin/twin1/questions.json';
import physics_2019_Twin2 from './physics/2019/twin/twin2/questions.json';
import physics_2019_Twin3 from './physics/2019/twin/twin3/questions.json';
import physics_2020_Orig from './physics/2020/original/questions.json';
import physics_2020_Twin1 from './physics/2020/twin/twin1/questions.json';
import physics_2020_Twin2 from './physics/2020/twin/twin2/questions.json';
import physics_2020_Twin3 from './physics/2020/twin/twin3/questions.json';
import physics_2021_Orig from './physics/2021/original/questions.json';
import physics_2021_Twin1 from './physics/2021/twin/twin1/questions.json';
import physics_2021_Twin2 from './physics/2021/twin/twin2/questions.json';
import physics_2021_Twin3 from './physics/2021/twin/twin3/questions.json';
import physics_2022_Orig from './physics/2022/original/questions.json';
import physics_2022_Twin1 from './physics/2022/twin/twin1/questions.json';
import physics_2022_Twin2 from './physics/2022/twin/twin2/questions.json';
import physics_2022_Twin3 from './physics/2022/twin/twin3/questions.json';
import physics_2023_Orig from './physics/2023/original/questions.json';
import physics_2023_Twin1 from './physics/2023/twin/twin1/questions.json';
import physics_2023_Twin2 from './physics/2023/twin/twin2/questions.json';
import physics_2023_Twin3 from './physics/2023/twin/twin3/questions.json';
import physics_2024_Orig from './physics/2024/original/questions.json';
import physics_2024_Twin1 from './physics/2024/twin/twin1/questions.json';
import physics_2024_Twin2 from './physics/2024/twin/twin2/questions.json';
import physics_2024_Twin3 from './physics/2024/twin/twin3/questions.json';
import physics_2025_Orig from './physics/2025/original/questions.json';
import physics_2025_Twin1 from './physics/2025/twin/twin1/questions.json';
import physics_2025_Twin2 from './physics/2025/twin/twin2/questions.json';
import physics_2025_Twin3 from './physics/2025/twin/twin3/questions.json';
import physics_2026_Orig from './physics/2026/original/questions.json';
import physics_2026_Twin1 from './physics/2026/twin/twin1/questions.json';
import physics_2026_Twin2 from './physics/2026/twin/twin2/questions.json';
import physics_2026_Twin3 from './physics/2026/twin/twin3/questions.json';
import chemistry_2001_Orig from './chemistry/2001/original/questions.json';
import chemistry_2001_Twin1 from './chemistry/2001/twin/twin1/questions.json';
import chemistry_2001_Twin2 from './chemistry/2001/twin/twin2/questions.json';
import chemistry_2001_Twin3 from './chemistry/2001/twin/twin3/questions.json';
import chemistry_2002_Orig from './chemistry/2002/original/questions.json';
import chemistry_2002_Twin1 from './chemistry/2002/twin/twin1/questions.json';
import chemistry_2002_Twin2 from './chemistry/2002/twin/twin2/questions.json';
import chemistry_2002_Twin3 from './chemistry/2002/twin/twin3/questions.json';
import chemistry_2003_Orig from './chemistry/2003/original/questions.json';
import chemistry_2003_Twin1 from './chemistry/2003/twin/twin1/questions.json';
import chemistry_2003_Twin2 from './chemistry/2003/twin/twin2/questions.json';
import chemistry_2003_Twin3 from './chemistry/2003/twin/twin3/questions.json';
import chemistry_2004_Orig from './chemistry/2004/original/questions.json';
import chemistry_2004_Twin1 from './chemistry/2004/twin/twin1/questions.json';
import chemistry_2004_Twin2 from './chemistry/2004/twin/twin2/questions.json';
import chemistry_2004_Twin3 from './chemistry/2004/twin/twin3/questions.json';
import chemistry_2005_Orig from './chemistry/2005/original/questions.json';
import chemistry_2005_Twin1 from './chemistry/2005/twin/twin1/questions.json';
import chemistry_2005_Twin2 from './chemistry/2005/twin/twin2/questions.json';
import chemistry_2005_Twin3 from './chemistry/2005/twin/twin3/questions.json';
import chemistry_2006_Orig from './chemistry/2006/original/questions.json';
import chemistry_2006_Twin1 from './chemistry/2006/twin/twin1/questions.json';
import chemistry_2006_Twin2 from './chemistry/2006/twin/twin2/questions.json';
import chemistry_2006_Twin3 from './chemistry/2006/twin/twin3/questions.json';
import chemistry_2007_Orig from './chemistry/2007/original/questions.json';
import chemistry_2007_Twin1 from './chemistry/2007/twin/twin1/questions.json';
import chemistry_2007_Twin2 from './chemistry/2007/twin/twin2/questions.json';
import chemistry_2007_Twin3 from './chemistry/2007/twin/twin3/questions.json';
import chemistry_2008_Orig from './chemistry/2008/original/questions.json';
import chemistry_2008_Twin1 from './chemistry/2008/twin/twin1/questions.json';
import chemistry_2008_Twin2 from './chemistry/2008/twin/twin2/questions.json';
import chemistry_2008_Twin3 from './chemistry/2008/twin/twin3/questions.json';
import chemistry_2009_Orig from './chemistry/2009/original/questions.json';
import chemistry_2009_Twin1 from './chemistry/2009/twin/twin1/questions.json';
import chemistry_2009_Twin2 from './chemistry/2009/twin/twin2/questions.json';
import chemistry_2009_Twin3 from './chemistry/2009/twin/twin3/questions.json';
import chemistry_2010_Orig from './chemistry/2010/original/questions.json';
import chemistry_2010_Twin1 from './chemistry/2010/twin/twin1/questions.json';
import chemistry_2010_Twin2 from './chemistry/2010/twin/twin2/questions.json';
import chemistry_2010_Twin3 from './chemistry/2010/twin/twin3/questions.json';
import chemistry_2011_Orig from './chemistry/2011/original/questions.json';
import chemistry_2011_Twin1 from './chemistry/2011/twin/twin1/questions.json';
import chemistry_2011_Twin2 from './chemistry/2011/twin/twin2/questions.json';
import chemistry_2011_Twin3 from './chemistry/2011/twin/twin3/questions.json';
import chemistry_2012_Orig from './chemistry/2012/original/questions.json';
import chemistry_2012_Twin1 from './chemistry/2012/twin/twin1/questions.json';
import chemistry_2012_Twin2 from './chemistry/2012/twin/twin2/questions.json';
import chemistry_2012_Twin3 from './chemistry/2012/twin/twin3/questions.json';
import chemistry_2013_Orig from './chemistry/2013/original/questions.json';
import chemistry_2013_Twin1 from './chemistry/2013/twin/twin1/questions.json';
import chemistry_2013_Twin2 from './chemistry/2013/twin/twin2/questions.json';
import chemistry_2013_Twin3 from './chemistry/2013/twin/twin3/questions.json';
import chemistry_2014_Orig from './chemistry/2014/original/questions.json';
import chemistry_2014_Twin1 from './chemistry/2014/twin/twin1/questions.json';
import chemistry_2014_Twin2 from './chemistry/2014/twin/twin2/questions.json';
import chemistry_2014_Twin3 from './chemistry/2014/twin/twin3/questions.json';
import chemistry_2015_Orig from './chemistry/2015/original/questions.json';
import chemistry_2015_Twin1 from './chemistry/2015/twin/twin1/questions.json';
import chemistry_2015_Twin2 from './chemistry/2015/twin/twin2/questions.json';
import chemistry_2015_Twin3 from './chemistry/2015/twin/twin3/questions.json';
import chemistry_2016_Orig from './chemistry/2016/original/questions.json';
import chemistry_2016_Twin1 from './chemistry/2016/twin/twin1/questions.json';
import chemistry_2016_Twin2 from './chemistry/2016/twin/twin2/questions.json';
import chemistry_2016_Twin3 from './chemistry/2016/twin/twin3/questions.json';
import chemistry_2017_Orig from './chemistry/2017/original/questions.json';
import chemistry_2017_Twin1 from './chemistry/2017/twin/twin1/questions.json';
import chemistry_2017_Twin2 from './chemistry/2017/twin/twin2/questions.json';
import chemistry_2017_Twin3 from './chemistry/2017/twin/twin3/questions.json';
import chemistry_2018_Orig from './chemistry/2018/original/questions.json';
import chemistry_2018_Twin1 from './chemistry/2018/twin/twin1/questions.json';
import chemistry_2018_Twin2 from './chemistry/2018/twin/twin2/questions.json';
import chemistry_2018_Twin3 from './chemistry/2018/twin/twin3/questions.json';
import chemistry_2019_Orig from './chemistry/2019/original/questions.json';
import chemistry_2019_Twin1 from './chemistry/2019/twin/twin1/questions.json';
import chemistry_2019_Twin2 from './chemistry/2019/twin/twin2/questions.json';
import chemistry_2019_Twin3 from './chemistry/2019/twin/twin3/questions.json';
import chemistry_2020_Orig from './chemistry/2020/original/questions.json';
import chemistry_2020_Twin1 from './chemistry/2020/twin/twin1/questions.json';
import chemistry_2020_Twin2 from './chemistry/2020/twin/twin2/questions.json';
import chemistry_2020_Twin3 from './chemistry/2020/twin/twin3/questions.json';
import chemistry_2021_Orig from './chemistry/2021/original/questions.json';
import chemistry_2021_Twin1 from './chemistry/2021/twin/twin1/questions.json';
import chemistry_2021_Twin2 from './chemistry/2021/twin/twin2/questions.json';
import chemistry_2021_Twin3 from './chemistry/2021/twin/twin3/questions.json';
import chemistry_2022_Orig from './chemistry/2022/original/questions.json';
import chemistry_2022_Twin1 from './chemistry/2022/twin/twin1/questions.json';
import chemistry_2022_Twin2 from './chemistry/2022/twin/twin2/questions.json';
import chemistry_2022_Twin3 from './chemistry/2022/twin/twin3/questions.json';
import chemistry_2023_Orig from './chemistry/2023/original/questions.json';
import chemistry_2023_Twin1 from './chemistry/2023/twin/twin1/questions.json';
import chemistry_2023_Twin2 from './chemistry/2023/twin/twin2/questions.json';
import chemistry_2023_Twin3 from './chemistry/2023/twin/twin3/questions.json';
import chemistry_2024_Orig from './chemistry/2024/original/questions.json';
import chemistry_2024_Twin1 from './chemistry/2024/twin/twin1/questions.json';
import chemistry_2024_Twin2 from './chemistry/2024/twin/twin2/questions.json';
import chemistry_2024_Twin3 from './chemistry/2024/twin/twin3/questions.json';
import chemistry_2025_Orig from './chemistry/2025/original/questions.json';
import chemistry_2025_Twin1 from './chemistry/2025/twin/twin1/questions.json';
import chemistry_2025_Twin2 from './chemistry/2025/twin/twin2/questions.json';
import chemistry_2025_Twin3 from './chemistry/2025/twin/twin3/questions.json';
import chemistry_2026_Orig from './chemistry/2026/original/questions.json';
import chemistry_2026_Twin1 from './chemistry/2026/twin/twin1/questions.json';
import chemistry_2026_Twin2 from './chemistry/2026/twin/twin2/questions.json';
import chemistry_2026_Twin3 from './chemistry/2026/twin/twin3/questions.json';
import biology_2003_Orig from './biology/2003/original/questions.json';
import biology_2003_Twin1 from './biology/2003/twin/twin1/questions.json';
import biology_2003_Twin2 from './biology/2003/twin/twin2/questions.json';
import biology_2003_Twin3 from './biology/2003/twin/twin3/questions.json';
import biology_2004_Orig from './biology/2004/original/questions.json';
import biology_2004_Twin1 from './biology/2004/twin/twin1/questions.json';
import biology_2004_Twin2 from './biology/2004/twin/twin2/questions.json';
import biology_2004_Twin3 from './biology/2004/twin/twin3/questions.json';
import biology_2005_Orig from './biology/2005/original/questions.json';
import biology_2005_Twin1 from './biology/2005/twin/twin1/questions.json';
import biology_2005_Twin2 from './biology/2005/twin/twin2/questions.json';
import biology_2005_Twin3 from './biology/2005/twin/twin3/questions.json';
import biology_2006_Orig from './biology/2006/original/questions.json';
import biology_2006_Twin1 from './biology/2006/twin/twin1/questions.json';
import biology_2006_Twin2 from './biology/2006/twin/twin2/questions.json';
import biology_2006_Twin3 from './biology/2006/twin/twin3/questions.json';
import biology_2007_Orig from './biology/2007/original/questions.json';
import biology_2007_Twin1 from './biology/2007/twin/twin1/questions.json';
import biology_2007_Twin2 from './biology/2007/twin/twin2/questions.json';
import biology_2007_Twin3 from './biology/2007/twin/twin3/questions.json';
import biology_2008_Orig from './biology/2008/original/questions.json';
import biology_2008_Twin1 from './biology/2008/twin/twin1/questions.json';
import biology_2008_Twin2 from './biology/2008/twin/twin2/questions.json';
import biology_2008_Twin3 from './biology/2008/twin/twin3/questions.json';
import biology_2009_Orig from './biology/2009/original/questions.json';
import biology_2009_Twin1 from './biology/2009/twin/twin1/questions.json';
import biology_2009_Twin2 from './biology/2009/twin/twin2/questions.json';
import biology_2009_Twin3 from './biology/2009/twin/twin3/questions.json';
import biology_2010_Orig from './biology/2010/original/questions.json';
import biology_2010_Twin1 from './biology/2010/twin/twin1/questions.json';
import biology_2010_Twin2 from './biology/2010/twin/twin2/questions.json';
import biology_2010_Twin3 from './biology/2010/twin/twin3/questions.json';
import biology_2011_Orig from './biology/2011/original/questions.json';
import biology_2011_Twin1 from './biology/2011/twin/twin1/questions.json';
import biology_2011_Twin2 from './biology/2011/twin/twin2/questions.json';
import biology_2011_Twin3 from './biology/2011/twin/twin3/questions.json';
import biology_2012_Orig from './biology/2012/original/questions.json';
import biology_2012_Twin1 from './biology/2012/twin/twin1/questions.json';
import biology_2012_Twin2 from './biology/2012/twin/twin2/questions.json';
import biology_2012_Twin3 from './biology/2012/twin/twin3/questions.json';
import economics_2004_Orig from './economics/2004/original/questions.json';
import economics_2004_Twin1 from './economics/2004/twin/twin1/questions.json';
import economics_2004_Twin2 from './economics/2004/twin/twin2/questions.json';
import economics_2004_Twin3 from './economics/2004/twin/twin3/questions.json';
import economics_2005_Orig from './economics/2005/original/questions.json';
import economics_2005_Twin1 from './economics/2005/twin/twin1/questions.json';
import economics_2005_Twin2 from './economics/2005/twin/twin2/questions.json';
import economics_2005_Twin3 from './economics/2005/twin/twin3/questions.json';
import economics_2006_Orig from './economics/2006/original/questions.json';
import economics_2006_Twin1 from './economics/2006/twin/twin1/questions.json';
import economics_2006_Twin2 from './economics/2006/twin/twin2/questions.json';
import economics_2006_Twin3 from './economics/2006/twin/twin3/questions.json';
import economics_2007_Orig from './economics/2007/original/questions.json';
import economics_2007_Twin1 from './economics/2007/twin/twin1/questions.json';
import economics_2007_Twin2 from './economics/2007/twin/twin2/questions.json';
import economics_2007_Twin3 from './economics/2007/twin/twin3/questions.json';
import economics_2008_Orig from './economics/2008/original/questions.json';
import economics_2008_Twin1 from './economics/2008/twin/twin1/questions.json';
import economics_2008_Twin2 from './economics/2008/twin/twin2/questions.json';
import economics_2008_Twin3 from './economics/2008/twin/twin3/questions.json';
import economics_2009_Orig from './economics/2009/original/questions.json';
import economics_2009_Twin1 from './economics/2009/twin/twin1/questions.json';
import economics_2009_Twin2 from './economics/2009/twin/twin2/questions.json';
import economics_2009_Twin3 from './economics/2009/twin/twin3/questions.json';
import economics_2010_Orig from './economics/2010/original/questions.json';
import economics_2010_Twin1 from './economics/2010/twin/twin1/questions.json';
import economics_2010_Twin2 from './economics/2010/twin/twin2/questions.json';
import economics_2010_Twin3 from './economics/2010/twin/twin3/questions.json';
import economics_2011_Orig from './economics/2011/original/questions.json';
import economics_2011_Twin1 from './economics/2011/twin/twin1/questions.json';
import economics_2011_Twin2 from './economics/2011/twin/twin2/questions.json';
import economics_2011_Twin3 from './economics/2011/twin/twin3/questions.json';
import economics_2012_Orig from './economics/2012/original/questions.json';
import economics_2012_Twin1 from './economics/2012/twin/twin1/questions.json';
import economics_2012_Twin2 from './economics/2012/twin/twin2/questions.json';
import economics_2012_Twin3 from './economics/2012/twin/twin3/questions.json';
import economics_2013_Orig from './economics/2013/original/questions.json';
import economics_2013_Twin1 from './economics/2013/twin/twin1/questions.json';
import economics_2013_Twin2 from './economics/2013/twin/twin2/questions.json';
import economics_2013_Twin3 from './economics/2013/twin/twin3/questions.json';
import economics_2014_Orig from './economics/2014/original/questions.json';
import economics_2014_Twin1 from './economics/2014/twin/twin1/questions.json';
import economics_2014_Twin2 from './economics/2014/twin/twin2/questions.json';
import economics_2014_Twin3 from './economics/2014/twin/twin3/questions.json';
import economics_2015_Orig from './economics/2015/original/questions.json';
import economics_2015_Twin1 from './economics/2015/twin/twin1/questions.json';
import economics_2015_Twin2 from './economics/2015/twin/twin2/questions.json';
import economics_2015_Twin3 from './economics/2015/twin/twin3/questions.json';
import economics_2016_Orig from './economics/2016/original/questions.json';
import economics_2016_Twin1 from './economics/2016/twin/twin1/questions.json';
import economics_2016_Twin2 from './economics/2016/twin/twin2/questions.json';
import economics_2016_Twin3 from './economics/2016/twin/twin3/questions.json';
import economics_2017_Orig from './economics/2017/original/questions.json';
import economics_2017_Twin1 from './economics/2017/twin/twin1/questions.json';
import economics_2017_Twin2 from './economics/2017/twin/twin2/questions.json';
import economics_2017_Twin3 from './economics/2017/twin/twin3/questions.json';
import economics_2018_Orig from './economics/2018/original/questions.json';
import economics_2018_Twin1 from './economics/2018/twin/twin1/questions.json';
import economics_2018_Twin2 from './economics/2018/twin/twin2/questions.json';
import economics_2018_Twin3 from './economics/2018/twin/twin3/questions.json';
import economics_2019_Orig from './economics/2019/original/questions.json';
import economics_2019_Twin1 from './economics/2019/twin/twin1/questions.json';
import economics_2019_Twin2 from './economics/2019/twin/twin2/questions.json';
import economics_2019_Twin3 from './economics/2019/twin/twin3/questions.json';
import economics_2020_Orig from './economics/2020/original/questions.json';
import economics_2020_Twin1 from './economics/2020/twin/twin1/questions.json';
import economics_2020_Twin2 from './economics/2020/twin/twin2/questions.json';
import economics_2020_Twin3 from './economics/2020/twin/twin3/questions.json';
import economics_2021_Orig from './economics/2021/original/questions.json';
import economics_2021_Twin1 from './economics/2021/twin/twin1/questions.json';
import economics_2021_Twin2 from './economics/2021/twin/twin2/questions.json';
import economics_2021_Twin3 from './economics/2021/twin/twin3/questions.json';
import economics_2022_Orig from './economics/2022/original/questions.json';
import economics_2022_Twin1 from './economics/2022/twin/twin1/questions.json';
import economics_2022_Twin2 from './economics/2022/twin/twin2/questions.json';
import economics_2022_Twin3 from './economics/2022/twin/twin3/questions.json';
import economics_2023_Orig from './economics/2023/original/questions.json';
import economics_2023_Twin1 from './economics/2023/twin/twin1/questions.json';
import economics_2023_Twin2 from './economics/2023/twin/twin2/questions.json';
import economics_2023_Twin3 from './economics/2023/twin/twin3/questions.json';
import economics_2024_Orig from './economics/2024/original/questions.json';
import economics_2024_Twin1 from './economics/2024/twin/twin1/questions.json';
import economics_2024_Twin2 from './economics/2024/twin/twin2/questions.json';
import economics_2024_Twin3 from './economics/2024/twin/twin3/questions.json';
import economics_2025_Orig from './economics/2025/original/questions.json';
import economics_2025_Twin1 from './economics/2025/twin/twin1/questions.json';
import economics_2025_Twin2 from './economics/2025/twin/twin2/questions.json';
import economics_2025_Twin3 from './economics/2025/twin/twin3/questions.json';
import economics_2026_Orig from './economics/2026/original/questions.json';
import economics_2026_Twin1 from './economics/2026/twin/twin1/questions.json';
import economics_2026_Twin2 from './economics/2026/twin/twin2/questions.json';
import economics_2026_Twin3 from './economics/2026/twin/twin3/questions.json';
import accounting_1997_Orig from './accounting/1997/original/questions.json';
import accounting_1997_Twin1 from './accounting/1997/twin/twin1/questions.json';
import accounting_1997_Twin2 from './accounting/1997/twin/twin2/questions.json';
import accounting_1997_Twin3 from './accounting/1997/twin/twin3/questions.json';
import accounting_1998_Orig from './accounting/1998/original/questions.json';
import accounting_1998_Twin1 from './accounting/1998/twin/twin1/questions.json';
import accounting_1998_Twin2 from './accounting/1998/twin/twin2/questions.json';
import accounting_1998_Twin3 from './accounting/1998/twin/twin3/questions.json';
import accounting_1999_Orig from './accounting/1999/original/questions.json';
import accounting_1999_Twin1 from './accounting/1999/twin/twin1/questions.json';
import accounting_1999_Twin2 from './accounting/1999/twin/twin2/questions.json';
import accounting_1999_Twin3 from './accounting/1999/twin/twin3/questions.json';
import accounting_2000_Orig from './accounting/2000/original/questions.json';
import accounting_2000_Twin1 from './accounting/2000/twin/twin1/questions.json';
import accounting_2000_Twin2 from './accounting/2000/twin/twin2/questions.json';
import accounting_2000_Twin3 from './accounting/2000/twin/twin3/questions.json';
import accounting_2001_Orig from './accounting/2001/original/questions.json';
import accounting_2001_Twin1 from './accounting/2001/twin/twin1/questions.json';
import accounting_2001_Twin2 from './accounting/2001/twin/twin2/questions.json';
import accounting_2001_Twin3 from './accounting/2001/twin/twin3/questions.json';
import accounting_2002_Orig from './accounting/2002/original/questions.json';
import accounting_2002_Twin1 from './accounting/2002/twin/twin1/questions.json';
import accounting_2002_Twin2 from './accounting/2002/twin/twin2/questions.json';
import accounting_2002_Twin3 from './accounting/2002/twin/twin3/questions.json';
import accounting_2003_Orig from './accounting/2003/original/questions.json';
import accounting_2003_Twin1 from './accounting/2003/twin/twin1/questions.json';
import accounting_2003_Twin2 from './accounting/2003/twin/twin2/questions.json';
import accounting_2003_Twin3 from './accounting/2003/twin/twin3/questions.json';
import accounting_2004_Orig from './accounting/2004/original/questions.json';
import accounting_2004_Twin1 from './accounting/2004/twin/twin1/questions.json';
import accounting_2004_Twin2 from './accounting/2004/twin/twin2/questions.json';
import accounting_2004_Twin3 from './accounting/2004/twin/twin3/questions.json';
import accounting_2005_Orig from './accounting/2005/original/questions.json';
import accounting_2005_Twin1 from './accounting/2005/twin/twin1/questions.json';
import accounting_2005_Twin2 from './accounting/2005/twin/twin2/questions.json';
import accounting_2005_Twin3 from './accounting/2005/twin/twin3/questions.json';
import accounting_2006_Orig from './accounting/2006/original/questions.json';
import accounting_2006_Twin1 from './accounting/2006/twin/twin1/questions.json';
import accounting_2006_Twin2 from './accounting/2006/twin/twin2/questions.json';
import accounting_2006_Twin3 from './accounting/2006/twin/twin3/questions.json';
import accounting_2007_Orig from './accounting/2007/original/questions.json';
import accounting_2007_Twin1 from './accounting/2007/twin/twin1/questions.json';
import accounting_2007_Twin2 from './accounting/2007/twin/twin2/questions.json';
import accounting_2007_Twin3 from './accounting/2007/twin/twin3/questions.json';
import accounting_2008_Orig from './accounting/2008/original/questions.json';
import accounting_2008_Twin1 from './accounting/2008/twin/twin1/questions.json';
import accounting_2008_Twin2 from './accounting/2008/twin/twin2/questions.json';
import accounting_2008_Twin3 from './accounting/2008/twin/twin3/questions.json';
import accounting_2009_Orig from './accounting/2009/original/questions.json';
import accounting_2009_Twin1 from './accounting/2009/twin/twin1/questions.json';
import accounting_2009_Twin2 from './accounting/2009/twin/twin2/questions.json';
import accounting_2009_Twin3 from './accounting/2009/twin/twin3/questions.json';
import accounting_2010_Orig from './accounting/2010/original/questions.json';
import accounting_2010_Twin1 from './accounting/2010/twin/twin1/questions.json';
import accounting_2010_Twin2 from './accounting/2010/twin/twin2/questions.json';
import accounting_2010_Twin3 from './accounting/2010/twin/twin3/questions.json';
import accounting_2011_Orig from './accounting/2011/original/questions.json';
import accounting_2011_Twin1 from './accounting/2011/twin/twin1/questions.json';
import accounting_2011_Twin2 from './accounting/2011/twin/twin2/questions.json';
import accounting_2011_Twin3 from './accounting/2011/twin/twin3/questions.json';
import accounting_2012_Orig from './accounting/2012/original/questions.json';
import accounting_2012_Twin1 from './accounting/2012/twin/twin1/questions.json';
import accounting_2012_Twin2 from './accounting/2012/twin/twin2/questions.json';
import accounting_2012_Twin3 from './accounting/2012/twin/twin3/questions.json';
import accounting_2013_Orig from './accounting/2013/original/questions.json';
import accounting_2013_Twin1 from './accounting/2013/twin/twin1/questions.json';
import accounting_2013_Twin2 from './accounting/2013/twin/twin2/questions.json';
import accounting_2013_Twin3 from './accounting/2013/twin/twin3/questions.json';
import accounting_2014_Orig from './accounting/2014/original/questions.json';
import accounting_2014_Twin1 from './accounting/2014/twin/twin1/questions.json';
import accounting_2014_Twin2 from './accounting/2014/twin/twin2/questions.json';
import accounting_2014_Twin3 from './accounting/2014/twin/twin3/questions.json';
import accounting_2015_Orig from './accounting/2015/original/questions.json';
import accounting_2015_Twin1 from './accounting/2015/twin/twin1/questions.json';
import accounting_2015_Twin2 from './accounting/2015/twin/twin2/questions.json';
import accounting_2015_Twin3 from './accounting/2015/twin/twin3/questions.json';
import accounting_2016_Orig from './accounting/2016/original/questions.json';
import accounting_2016_Twin1 from './accounting/2016/twin/twin1/questions.json';
import accounting_2016_Twin2 from './accounting/2016/twin/twin2/questions.json';
import accounting_2016_Twin3 from './accounting/2016/twin/twin3/questions.json';
import accounting_2017_Orig from './accounting/2017/original/questions.json';
import accounting_2017_Twin1 from './accounting/2017/twin/twin1/questions.json';
import accounting_2017_Twin2 from './accounting/2017/twin/twin2/questions.json';
import accounting_2017_Twin3 from './accounting/2017/twin/twin3/questions.json';
import accounting_2018_Orig from './accounting/2018/original/questions.json';
import accounting_2018_Twin1 from './accounting/2018/twin/twin1/questions.json';
import accounting_2018_Twin2 from './accounting/2018/twin/twin2/questions.json';
import accounting_2018_Twin3 from './accounting/2018/twin/twin3/questions.json';
import accounting_2019_Orig from './accounting/2019/original/questions.json';
import accounting_2019_Twin1 from './accounting/2019/twin/twin1/questions.json';
import accounting_2019_Twin2 from './accounting/2019/twin/twin2/questions.json';
import accounting_2019_Twin3 from './accounting/2019/twin/twin3/questions.json';
import accounting_2020_Orig from './accounting/2020/original/questions.json';
import accounting_2020_Twin1 from './accounting/2020/twin/twin1/questions.json';
import accounting_2020_Twin2 from './accounting/2020/twin/twin2/questions.json';
import accounting_2020_Twin3 from './accounting/2020/twin/twin3/questions.json';
import accounting_2021_Orig from './accounting/2021/original/questions.json';
import accounting_2021_Twin1 from './accounting/2021/twin/twin1/questions.json';
import accounting_2021_Twin2 from './accounting/2021/twin/twin2/questions.json';
import accounting_2021_Twin3 from './accounting/2021/twin/twin3/questions.json';
import accounting_2022_Orig from './accounting/2022/original/questions.json';
import accounting_2022_Twin1 from './accounting/2022/twin/twin1/questions.json';
import accounting_2022_Twin2 from './accounting/2022/twin/twin2/questions.json';
import accounting_2022_Twin3 from './accounting/2022/twin/twin3/questions.json';
import accounting_2023_Orig from './accounting/2023/original/questions.json';
import accounting_2023_Twin1 from './accounting/2023/twin/twin1/questions.json';
import accounting_2023_Twin2 from './accounting/2023/twin/twin2/questions.json';
import accounting_2023_Twin3 from './accounting/2023/twin/twin3/questions.json';
import accounting_2024_Orig from './accounting/2024/original/questions.json';
import accounting_2024_Twin1 from './accounting/2024/twin/twin1/questions.json';
import accounting_2024_Twin2 from './accounting/2024/twin/twin2/questions.json';
import accounting_2024_Twin3 from './accounting/2024/twin/twin3/questions.json';
import accounting_2025_Orig from './accounting/2025/original/questions.json';
import accounting_2025_Twin1 from './accounting/2025/twin/twin1/questions.json';
import accounting_2025_Twin2 from './accounting/2025/twin/twin2/questions.json';
import accounting_2025_Twin3 from './accounting/2025/twin/twin3/questions.json';
import commerce_2000_Orig from './commerce/2000/original/questions.json';
import commerce_2000_Twin1 from './commerce/2000/twin/twin1/questions.json';
import commerce_2000_Twin2 from './commerce/2000/twin/twin2/questions.json';
import commerce_2000_Twin3 from './commerce/2000/twin/twin3/questions.json';
import commerce_2001_Orig from './commerce/2001/original/questions.json';
import commerce_2001_Twin1 from './commerce/2001/twin/twin1/questions.json';
import commerce_2001_Twin2 from './commerce/2001/twin/twin2/questions.json';
import commerce_2001_Twin3 from './commerce/2001/twin/twin3/questions.json';
import commerce_2002_Orig from './commerce/2002/original/questions.json';
import commerce_2002_Twin1 from './commerce/2002/twin/twin1/questions.json';
import commerce_2002_Twin2 from './commerce/2002/twin/twin2/questions.json';
import commerce_2002_Twin3 from './commerce/2002/twin/twin3/questions.json';
import commerce_2003_Orig from './commerce/2003/original/questions.json';
import commerce_2003_Twin1 from './commerce/2003/twin/twin1/questions.json';
import commerce_2003_Twin2 from './commerce/2003/twin/twin2/questions.json';
import commerce_2003_Twin3 from './commerce/2003/twin/twin3/questions.json';
import commerce_2004_Orig from './commerce/2004/original/questions.json';
import commerce_2004_Twin1 from './commerce/2004/twin/twin1/questions.json';
import commerce_2004_Twin2 from './commerce/2004/twin/twin2/questions.json';
import commerce_2004_Twin3 from './commerce/2004/twin/twin3/questions.json';
import commerce_2005_Orig from './commerce/2005/original/questions.json';
import commerce_2005_Twin1 from './commerce/2005/twin/twin1/questions.json';
import commerce_2005_Twin2 from './commerce/2005/twin/twin2/questions.json';
import commerce_2005_Twin3 from './commerce/2005/twin/twin3/questions.json';
import commerce_2006_Orig from './commerce/2006/original/questions.json';
import commerce_2006_Twin1 from './commerce/2006/twin/twin1/questions.json';
import commerce_2006_Twin2 from './commerce/2006/twin/twin2/questions.json';
import commerce_2006_Twin3 from './commerce/2006/twin/twin3/questions.json';
import commerce_2007_Orig from './commerce/2007/original/questions.json';
import commerce_2007_Twin1 from './commerce/2007/twin/twin1/questions.json';
import commerce_2007_Twin2 from './commerce/2007/twin/twin2/questions.json';
import commerce_2007_Twin3 from './commerce/2007/twin/twin3/questions.json';
import commerce_2008_Orig from './commerce/2008/original/questions.json';
import commerce_2008_Twin1 from './commerce/2008/twin/twin1/questions.json';
import commerce_2008_Twin2 from './commerce/2008/twin/twin2/questions.json';
import commerce_2008_Twin3 from './commerce/2008/twin/twin3/questions.json';
import commerce_2009_Orig from './commerce/2009/original/questions.json';
import commerce_2009_Twin1 from './commerce/2009/twin/twin1/questions.json';
import commerce_2009_Twin2 from './commerce/2009/twin/twin2/questions.json';
import commerce_2009_Twin3 from './commerce/2009/twin/twin3/questions.json';
import commerce_2010_Orig from './commerce/2010/original/questions.json';
import commerce_2010_Twin1 from './commerce/2010/twin/twin1/questions.json';
import commerce_2010_Twin2 from './commerce/2010/twin/twin2/questions.json';
import commerce_2010_Twin3 from './commerce/2010/twin/twin3/questions.json';
import commerce_2011_Orig from './commerce/2011/original/questions.json';
import commerce_2011_Twin1 from './commerce/2011/twin/twin1/questions.json';
import commerce_2011_Twin2 from './commerce/2011/twin/twin2/questions.json';
import commerce_2011_Twin3 from './commerce/2011/twin/twin3/questions.json';
import commerce_2012_Orig from './commerce/2012/original/questions.json';
import commerce_2012_Twin1 from './commerce/2012/twin/twin1/questions.json';
import commerce_2012_Twin2 from './commerce/2012/twin/twin2/questions.json';
import commerce_2012_Twin3 from './commerce/2012/twin/twin3/questions.json';
import commerce_2013_Orig from './commerce/2013/original/questions.json';
import commerce_2013_Twin1 from './commerce/2013/twin/twin1/questions.json';
import commerce_2013_Twin2 from './commerce/2013/twin/twin2/questions.json';
import commerce_2013_Twin3 from './commerce/2013/twin/twin3/questions.json';
import commerce_2016_Orig from './commerce/2016/original/questions.json';
import commerce_2016_Twin1 from './commerce/2016/twin/twin1/questions.json';
import commerce_2016_Twin2 from './commerce/2016/twin/twin2/questions.json';
import commerce_2016_Twin3 from './commerce/2016/twin/twin3/questions.json';
import government_2001_Orig from './government/2001/original/questions.json';
import government_2001_Twin1 from './government/2001/twin/twin1/questions.json';
import government_2001_Twin2 from './government/2001/twin/twin2/questions.json';
import government_2001_Twin3 from './government/2001/twin/twin3/questions.json';
import government_2002_Orig from './government/2002/original/questions.json';
import government_2002_Twin1 from './government/2002/twin/twin1/questions.json';
import government_2002_Twin2 from './government/2002/twin/twin2/questions.json';
import government_2002_Twin3 from './government/2002/twin/twin3/questions.json';
import government_2003_Orig from './government/2003/original/questions.json';
import government_2003_Twin1 from './government/2003/twin/twin1/questions.json';
import government_2003_Twin2 from './government/2003/twin/twin2/questions.json';
import government_2003_Twin3 from './government/2003/twin/twin3/questions.json';
import government_2004_Orig from './government/2004/original/questions.json';
import government_2004_Twin1 from './government/2004/twin/twin1/questions.json';
import government_2004_Twin2 from './government/2004/twin/twin2/questions.json';
import government_2004_Twin3 from './government/2004/twin/twin3/questions.json';
import government_2005_Orig from './government/2005/original/questions.json';
import government_2005_Twin1 from './government/2005/twin/twin1/questions.json';
import government_2005_Twin2 from './government/2005/twin/twin2/questions.json';
import government_2005_Twin3 from './government/2005/twin/twin3/questions.json';
import government_2006_Orig from './government/2006/original/questions.json';
import government_2006_Twin1 from './government/2006/twin/twin1/questions.json';
import government_2006_Twin2 from './government/2006/twin/twin2/questions.json';
import government_2006_Twin3 from './government/2006/twin/twin3/questions.json';
import government_2007_Orig from './government/2007/original/questions.json';
import government_2007_Twin1 from './government/2007/twin/twin1/questions.json';
import government_2007_Twin2 from './government/2007/twin/twin2/questions.json';
import government_2007_Twin3 from './government/2007/twin/twin3/questions.json';
import government_2008_Orig from './government/2008/original/questions.json';
import government_2008_Twin1 from './government/2008/twin/twin1/questions.json';
import government_2008_Twin2 from './government/2008/twin/twin2/questions.json';
import government_2008_Twin3 from './government/2008/twin/twin3/questions.json';
import government_2009_Orig from './government/2009/original/questions.json';
import government_2009_Twin1 from './government/2009/twin/twin1/questions.json';
import government_2009_Twin2 from './government/2009/twin/twin2/questions.json';
import government_2009_Twin3 from './government/2009/twin/twin3/questions.json';
import government_2010_Orig from './government/2010/original/questions.json';
import government_2010_Twin1 from './government/2010/twin/twin1/questions.json';
import government_2010_Twin2 from './government/2010/twin/twin2/questions.json';
import government_2010_Twin3 from './government/2010/twin/twin3/questions.json';
import government_2011_Orig from './government/2011/original/questions.json';
import government_2011_Twin1 from './government/2011/twin/twin1/questions.json';
import government_2011_Twin2 from './government/2011/twin/twin2/questions.json';
import government_2011_Twin3 from './government/2011/twin/twin3/questions.json';
import government_2012_Orig from './government/2012/original/questions.json';
import government_2012_Twin1 from './government/2012/twin/twin1/questions.json';
import government_2012_Twin2 from './government/2012/twin/twin2/questions.json';
import government_2012_Twin3 from './government/2012/twin/twin3/questions.json';
import government_2013_Orig from './government/2013/original/questions.json';
import government_2013_Twin1 from './government/2013/twin/twin1/questions.json';
import government_2013_Twin2 from './government/2013/twin/twin2/questions.json';
import government_2013_Twin3 from './government/2013/twin/twin3/questions.json';
import government_2014_Orig from './government/2014/original/questions.json';
import government_2014_Twin1 from './government/2014/twin/twin1/questions.json';
import government_2014_Twin2 from './government/2014/twin/twin2/questions.json';
import government_2014_Twin3 from './government/2014/twin/twin3/questions.json';
import government_2015_Orig from './government/2015/original/questions.json';
import government_2015_Twin1 from './government/2015/twin/twin1/questions.json';
import government_2015_Twin2 from './government/2015/twin/twin2/questions.json';
import government_2015_Twin3 from './government/2015/twin/twin3/questions.json';
import government_2016_Orig from './government/2016/original/questions.json';
import government_2016_Twin1 from './government/2016/twin/twin1/questions.json';
import government_2016_Twin2 from './government/2016/twin/twin2/questions.json';
import government_2016_Twin3 from './government/2016/twin/twin3/questions.json';
import government_2017_Orig from './government/2017/original/questions.json';
import government_2017_Twin1 from './government/2017/twin/twin1/questions.json';
import government_2017_Twin2 from './government/2017/twin/twin2/questions.json';
import government_2017_Twin3 from './government/2017/twin/twin3/questions.json';
import government_2018_Orig from './government/2018/original/questions.json';
import government_2018_Twin1 from './government/2018/twin/twin1/questions.json';
import government_2018_Twin2 from './government/2018/twin/twin2/questions.json';
import government_2018_Twin3 from './government/2018/twin/twin3/questions.json';
import government_2019_Orig from './government/2019/original/questions.json';
import government_2019_Twin1 from './government/2019/twin/twin1/questions.json';
import government_2019_Twin2 from './government/2019/twin/twin2/questions.json';
import government_2019_Twin3 from './government/2019/twin/twin3/questions.json';
import government_2020_Orig from './government/2020/original/questions.json';
import government_2020_Twin1 from './government/2020/twin/twin1/questions.json';
import government_2020_Twin2 from './government/2020/twin/twin2/questions.json';
import government_2020_Twin3 from './government/2020/twin/twin3/questions.json';
import government_2021_Orig from './government/2021/original/questions.json';
import government_2021_Twin1 from './government/2021/twin/twin1/questions.json';
import government_2021_Twin2 from './government/2021/twin/twin2/questions.json';
import government_2021_Twin3 from './government/2021/twin/twin3/questions.json';
import government_2022_Orig from './government/2022/original/questions.json';
import government_2022_Twin1 from './government/2022/twin/twin1/questions.json';
import government_2022_Twin2 from './government/2022/twin/twin2/questions.json';
import government_2022_Twin3 from './government/2022/twin/twin3/questions.json';
import government_2023_Orig from './government/2023/original/questions.json';
import government_2023_Twin1 from './government/2023/twin/twin1/questions.json';
import government_2023_Twin2 from './government/2023/twin/twin2/questions.json';
import government_2023_Twin3 from './government/2023/twin/twin3/questions.json';
import government_2024_Orig from './government/2024/original/questions.json';
import government_2024_Twin1 from './government/2024/twin/twin1/questions.json';
import government_2024_Twin2 from './government/2024/twin/twin2/questions.json';
import government_2024_Twin3 from './government/2024/twin/twin3/questions.json';
import government_2025_Orig from './government/2025/original/questions.json';
import government_2025_Twin1 from './government/2025/twin/twin1/questions.json';
import government_2025_Twin2 from './government/2025/twin/twin2/questions.json';
import government_2025_Twin3 from './government/2025/twin/twin3/questions.json';
import government_2026_Orig from './government/2026/original/questions.json';
import government_2026_Twin1 from './government/2026/twin/twin1/questions.json';
import government_2026_Twin2 from './government/2026/twin/twin2/questions.json';
import government_2026_Twin3 from './government/2026/twin/twin3/questions.json';
import literature_in_english_2008_Orig from './literature-in-english/2008/original/questions.json';
import literature_in_english_2008_Twin1 from './literature-in-english/2008/twin/twin1/questions.json';
import literature_in_english_2008_Twin2 from './literature-in-english/2008/twin/twin2/questions.json';
import literature_in_english_2008_Twin3 from './literature-in-english/2008/twin/twin3/questions.json';
import literature_in_english_2009_Orig from './literature-in-english/2009/original/questions.json';
import literature_in_english_2009_Twin1 from './literature-in-english/2009/twin/twin1/questions.json';
import literature_in_english_2009_Twin2 from './literature-in-english/2009/twin/twin2/questions.json';
import literature_in_english_2009_Twin3 from './literature-in-english/2009/twin/twin3/questions.json';
import literature_in_english_2010_Orig from './literature-in-english/2010/original/questions.json';
import literature_in_english_2010_Twin1 from './literature-in-english/2010/twin/twin1/questions.json';
import literature_in_english_2010_Twin2 from './literature-in-english/2010/twin/twin2/questions.json';
import literature_in_english_2010_Twin3 from './literature-in-english/2010/twin/twin3/questions.json';
import literature_in_english_2016_Orig from './literature-in-english/2016/original/questions.json';
import literature_in_english_2016_Twin1 from './literature-in-english/2016/twin/twin1/questions.json';
import literature_in_english_2016_Twin2 from './literature-in-english/2016/twin/twin2/questions.json';
import literature_in_english_2016_Twin3 from './literature-in-english/2016/twin/twin3/questions.json';
import literature_in_english_2017_Orig from './literature-in-english/2017/original/questions.json';
import literature_in_english_2017_Twin1 from './literature-in-english/2017/twin/twin1/questions.json';
import literature_in_english_2017_Twin2 from './literature-in-english/2017/twin/twin2/questions.json';
import literature_in_english_2017_Twin3 from './literature-in-english/2017/twin/twin3/questions.json';
import literature_in_english_2018_Orig from './literature-in-english/2018/original/questions.json';
import literature_in_english_2018_Twin1 from './literature-in-english/2018/twin/twin1/questions.json';
import literature_in_english_2018_Twin2 from './literature-in-english/2018/twin/twin2/questions.json';
import literature_in_english_2018_Twin3 from './literature-in-english/2018/twin/twin3/questions.json';
import literature_in_english_2019_Orig from './literature-in-english/2019/original/questions.json';
import literature_in_english_2019_Twin1 from './literature-in-english/2019/twin/twin1/questions.json';
import literature_in_english_2019_Twin2 from './literature-in-english/2019/twin/twin2/questions.json';
import literature_in_english_2019_Twin3 from './literature-in-english/2019/twin/twin3/questions.json';
import literature_in_english_2020_Orig from './literature-in-english/2020/original/questions.json';
import literature_in_english_2020_Twin1 from './literature-in-english/2020/twin/twin1/questions.json';
import literature_in_english_2020_Twin2 from './literature-in-english/2020/twin/twin2/questions.json';
import literature_in_english_2020_Twin3 from './literature-in-english/2020/twin/twin3/questions.json';
import christian_religious_studies_2009_Orig from './christian-religious-studies/2009/original/questions.json';
import christian_religious_studies_2009_Twin1 from './christian-religious-studies/2009/twin/twin1/questions.json';
import christian_religious_studies_2009_Twin2 from './christian-religious-studies/2009/twin/twin2/questions.json';
import christian_religious_studies_2009_Twin3 from './christian-religious-studies/2009/twin/twin3/questions.json';
import christian_religious_studies_2010_Orig from './christian-religious-studies/2010/original/questions.json';
import christian_religious_studies_2010_Twin1 from './christian-religious-studies/2010/twin/twin1/questions.json';
import christian_religious_studies_2010_Twin2 from './christian-religious-studies/2010/twin/twin2/questions.json';
import christian_religious_studies_2010_Twin3 from './christian-religious-studies/2010/twin/twin3/questions.json';
import christian_religious_studies_2011_Orig from './christian-religious-studies/2011/original/questions.json';
import christian_religious_studies_2011_Twin1 from './christian-religious-studies/2011/twin/twin1/questions.json';
import christian_religious_studies_2011_Twin2 from './christian-religious-studies/2011/twin/twin2/questions.json';
import christian_religious_studies_2011_Twin3 from './christian-religious-studies/2011/twin/twin3/questions.json';
import christian_religious_studies_2013_Orig from './christian-religious-studies/2013/original/questions.json';
import christian_religious_studies_2013_Twin1 from './christian-religious-studies/2013/twin/twin1/questions.json';
import christian_religious_studies_2013_Twin2 from './christian-religious-studies/2013/twin/twin2/questions.json';
import christian_religious_studies_2013_Twin3 from './christian-religious-studies/2013/twin/twin3/questions.json';
import christian_religious_studies_2015_Orig from './christian-religious-studies/2015/original/questions.json';
import christian_religious_studies_2015_Twin1 from './christian-religious-studies/2015/twin/twin1/questions.json';
import christian_religious_studies_2015_Twin2 from './christian-religious-studies/2015/twin/twin2/questions.json';
import christian_religious_studies_2015_Twin3 from './christian-religious-studies/2015/twin/twin3/questions.json';
import christian_religious_studies_2019_Orig from './christian-religious-studies/2019/original/questions.json';
import christian_religious_studies_2019_Twin1 from './christian-religious-studies/2019/twin/twin1/questions.json';
import christian_religious_studies_2019_Twin2 from './christian-religious-studies/2019/twin/twin2/questions.json';
import christian_religious_studies_2019_Twin3 from './christian-religious-studies/2019/twin/twin3/questions.json';
import islamic_religious_studies_2020_Orig from './islamic-religious-studies/2020/original/questions.json';
import islamic_religious_studies_2020_Twin1 from './islamic-religious-studies/2020/twin/twin1/questions.json';
import islamic_religious_studies_2020_Twin2 from './islamic-religious-studies/2020/twin/twin2/questions.json';
import islamic_religious_studies_2020_Twin3 from './islamic-religious-studies/2020/twin/twin3/questions.json';
import geography_2016_Orig from './geography/2016/original/questions.json';
import geography_2016_Twin1 from './geography/2016/twin/twin1/questions.json';
import geography_2016_Twin2 from './geography/2016/twin/twin2/questions.json';
import geography_2016_Twin3 from './geography/2016/twin/twin3/questions.json';
import geography_2017_Orig from './geography/2017/original/questions.json';
import geography_2017_Twin1 from './geography/2017/twin/twin1/questions.json';
import geography_2017_Twin2 from './geography/2017/twin/twin2/questions.json';
import geography_2017_Twin3 from './geography/2017/twin/twin3/questions.json';
import geography_2018_Orig from './geography/2018/original/questions.json';
import geography_2018_Twin1 from './geography/2018/twin/twin1/questions.json';
import geography_2018_Twin2 from './geography/2018/twin/twin2/questions.json';
import geography_2018_Twin3 from './geography/2018/twin/twin3/questions.json';
import geography_2019_Orig from './geography/2019/original/questions.json';
import geography_2019_Twin1 from './geography/2019/twin/twin1/questions.json';
import geography_2019_Twin2 from './geography/2019/twin/twin2/questions.json';
import geography_2019_Twin3 from './geography/2019/twin/twin3/questions.json';
import geography_2020_Orig from './geography/2020/original/questions.json';
import geography_2020_Twin1 from './geography/2020/twin/twin1/questions.json';
import geography_2020_Twin2 from './geography/2020/twin/twin2/questions.json';
import geography_2020_Twin3 from './geography/2020/twin/twin3/questions.json';
import agricultural_science_2020_Orig from './agricultural-science/2020/original/questions.json';
import agricultural_science_2020_Twin1 from './agricultural-science/2020/twin/twin1/questions.json';
import agricultural_science_2020_Twin2 from './agricultural-science/2020/twin/twin2/questions.json';
import agricultural_science_2020_Twin3 from './agricultural-science/2020/twin/twin3/questions.json';

export type {
  QuestionVariantFolder,
  StructuredJambQuestionItem,
  TwinDifficultyId,
  YearQuestionBundle,
  YearQuestionFileEnvelope,
};
export { toRuntimeQuestion };

const REGISTERED_ORIGINAL_ENVELOPES: YearQuestionFileEnvelope[] = [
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
  mathematics_2000_Orig as YearQuestionFileEnvelope,
  mathematics_2001_Orig as YearQuestionFileEnvelope,
  mathematics_2002_Orig as YearQuestionFileEnvelope,
  mathematics_2003_Orig as YearQuestionFileEnvelope,
  mathematics_2004_Orig as YearQuestionFileEnvelope,
  mathematics_2005_Orig as YearQuestionFileEnvelope,
  mathematics_2006_Orig as YearQuestionFileEnvelope,
  mathematics_2007_Orig as YearQuestionFileEnvelope,
  mathematics_2008_Orig as YearQuestionFileEnvelope,
  mathematics_2009_Orig as YearQuestionFileEnvelope,
  mathematics_2010_Orig as YearQuestionFileEnvelope,
  mathematics_2011_Orig as YearQuestionFileEnvelope,
  mathematics_2012_Orig as YearQuestionFileEnvelope,
  mathematics_2013_Orig as YearQuestionFileEnvelope,
  mathematics_2014_Orig as YearQuestionFileEnvelope,
  mathematics_2015_Orig as YearQuestionFileEnvelope,
  mathematics_2016_Orig as YearQuestionFileEnvelope,
  mathematics_2017_Orig as YearQuestionFileEnvelope,
  mathematics_2018_Orig as YearQuestionFileEnvelope,
  mathematics_2019_Orig as YearQuestionFileEnvelope,
  mathematics_2020_Orig as YearQuestionFileEnvelope,
  mathematics_2021_Orig as YearQuestionFileEnvelope,
  mathematics_2022_Orig as YearQuestionFileEnvelope,
  mathematics_2023_Orig as YearQuestionFileEnvelope,
  mathematics_2024_Orig as YearQuestionFileEnvelope,
  mathematics_2025_Orig as YearQuestionFileEnvelope,
  mathematics_2026_Orig as YearQuestionFileEnvelope,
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
  literature_in_english_2008_Orig as YearQuestionFileEnvelope,
  literature_in_english_2009_Orig as YearQuestionFileEnvelope,
  literature_in_english_2010_Orig as YearQuestionFileEnvelope,
  literature_in_english_2016_Orig as YearQuestionFileEnvelope,
  literature_in_english_2017_Orig as YearQuestionFileEnvelope,
  literature_in_english_2018_Orig as YearQuestionFileEnvelope,
  literature_in_english_2019_Orig as YearQuestionFileEnvelope,
  literature_in_english_2020_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2009_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2010_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2011_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2013_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2015_Orig as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Orig as YearQuestionFileEnvelope,
  islamic_religious_studies_2020_Orig as YearQuestionFileEnvelope,
  geography_2016_Orig as YearQuestionFileEnvelope,
  geography_2017_Orig as YearQuestionFileEnvelope,
  geography_2018_Orig as YearQuestionFileEnvelope,
  geography_2019_Orig as YearQuestionFileEnvelope,
  geography_2020_Orig as YearQuestionFileEnvelope,
  agricultural_science_2020_Orig as YearQuestionFileEnvelope,
];

const REGISTERED_TWIN_ENVELOPES: YearQuestionFileEnvelope[] = [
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
  mathematics_2000_Twin1 as YearQuestionFileEnvelope,
  mathematics_2000_Twin2 as YearQuestionFileEnvelope,
  mathematics_2000_Twin3 as YearQuestionFileEnvelope,
  mathematics_2001_Twin1 as YearQuestionFileEnvelope,
  mathematics_2001_Twin2 as YearQuestionFileEnvelope,
  mathematics_2001_Twin3 as YearQuestionFileEnvelope,
  mathematics_2002_Twin1 as YearQuestionFileEnvelope,
  mathematics_2002_Twin2 as YearQuestionFileEnvelope,
  mathematics_2002_Twin3 as YearQuestionFileEnvelope,
  mathematics_2003_Twin1 as YearQuestionFileEnvelope,
  mathematics_2003_Twin2 as YearQuestionFileEnvelope,
  mathematics_2003_Twin3 as YearQuestionFileEnvelope,
  mathematics_2004_Twin1 as YearQuestionFileEnvelope,
  mathematics_2004_Twin2 as YearQuestionFileEnvelope,
  mathematics_2004_Twin3 as YearQuestionFileEnvelope,
  mathematics_2005_Twin1 as YearQuestionFileEnvelope,
  mathematics_2005_Twin2 as YearQuestionFileEnvelope,
  mathematics_2005_Twin3 as YearQuestionFileEnvelope,
  mathematics_2006_Twin1 as YearQuestionFileEnvelope,
  mathematics_2006_Twin2 as YearQuestionFileEnvelope,
  mathematics_2006_Twin3 as YearQuestionFileEnvelope,
  mathematics_2007_Twin1 as YearQuestionFileEnvelope,
  mathematics_2007_Twin2 as YearQuestionFileEnvelope,
  mathematics_2007_Twin3 as YearQuestionFileEnvelope,
  mathematics_2008_Twin1 as YearQuestionFileEnvelope,
  mathematics_2008_Twin2 as YearQuestionFileEnvelope,
  mathematics_2008_Twin3 as YearQuestionFileEnvelope,
  mathematics_2009_Twin1 as YearQuestionFileEnvelope,
  mathematics_2009_Twin2 as YearQuestionFileEnvelope,
  mathematics_2009_Twin3 as YearQuestionFileEnvelope,
  mathematics_2010_Twin1 as YearQuestionFileEnvelope,
  mathematics_2010_Twin2 as YearQuestionFileEnvelope,
  mathematics_2010_Twin3 as YearQuestionFileEnvelope,
  mathematics_2011_Twin1 as YearQuestionFileEnvelope,
  mathematics_2011_Twin2 as YearQuestionFileEnvelope,
  mathematics_2011_Twin3 as YearQuestionFileEnvelope,
  mathematics_2012_Twin1 as YearQuestionFileEnvelope,
  mathematics_2012_Twin2 as YearQuestionFileEnvelope,
  mathematics_2012_Twin3 as YearQuestionFileEnvelope,
  mathematics_2013_Twin1 as YearQuestionFileEnvelope,
  mathematics_2013_Twin2 as YearQuestionFileEnvelope,
  mathematics_2013_Twin3 as YearQuestionFileEnvelope,
  mathematics_2014_Twin1 as YearQuestionFileEnvelope,
  mathematics_2014_Twin2 as YearQuestionFileEnvelope,
  mathematics_2014_Twin3 as YearQuestionFileEnvelope,
  mathematics_2015_Twin1 as YearQuestionFileEnvelope,
  mathematics_2015_Twin2 as YearQuestionFileEnvelope,
  mathematics_2015_Twin3 as YearQuestionFileEnvelope,
  mathematics_2016_Twin1 as YearQuestionFileEnvelope,
  mathematics_2016_Twin2 as YearQuestionFileEnvelope,
  mathematics_2016_Twin3 as YearQuestionFileEnvelope,
  mathematics_2017_Twin1 as YearQuestionFileEnvelope,
  mathematics_2017_Twin2 as YearQuestionFileEnvelope,
  mathematics_2017_Twin3 as YearQuestionFileEnvelope,
  mathematics_2018_Twin1 as YearQuestionFileEnvelope,
  mathematics_2018_Twin2 as YearQuestionFileEnvelope,
  mathematics_2018_Twin3 as YearQuestionFileEnvelope,
  mathematics_2019_Twin1 as YearQuestionFileEnvelope,
  mathematics_2019_Twin2 as YearQuestionFileEnvelope,
  mathematics_2019_Twin3 as YearQuestionFileEnvelope,
  mathematics_2020_Twin1 as YearQuestionFileEnvelope,
  mathematics_2020_Twin2 as YearQuestionFileEnvelope,
  mathematics_2020_Twin3 as YearQuestionFileEnvelope,
  mathematics_2021_Twin1 as YearQuestionFileEnvelope,
  mathematics_2021_Twin2 as YearQuestionFileEnvelope,
  mathematics_2021_Twin3 as YearQuestionFileEnvelope,
  mathematics_2022_Twin1 as YearQuestionFileEnvelope,
  mathematics_2022_Twin2 as YearQuestionFileEnvelope,
  mathematics_2022_Twin3 as YearQuestionFileEnvelope,
  mathematics_2023_Twin1 as YearQuestionFileEnvelope,
  mathematics_2023_Twin2 as YearQuestionFileEnvelope,
  mathematics_2023_Twin3 as YearQuestionFileEnvelope,
  mathematics_2024_Twin1 as YearQuestionFileEnvelope,
  mathematics_2024_Twin2 as YearQuestionFileEnvelope,
  mathematics_2024_Twin3 as YearQuestionFileEnvelope,
  mathematics_2025_Twin1 as YearQuestionFileEnvelope,
  mathematics_2025_Twin2 as YearQuestionFileEnvelope,
  mathematics_2025_Twin3 as YearQuestionFileEnvelope,
  mathematics_2026_Twin1 as YearQuestionFileEnvelope,
  mathematics_2026_Twin2 as YearQuestionFileEnvelope,
  mathematics_2026_Twin3 as YearQuestionFileEnvelope,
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
  chemistry_2001_Twin1 as YearQuestionFileEnvelope,
  chemistry_2001_Twin2 as YearQuestionFileEnvelope,
  chemistry_2001_Twin3 as YearQuestionFileEnvelope,
  chemistry_2002_Twin1 as YearQuestionFileEnvelope,
  chemistry_2002_Twin2 as YearQuestionFileEnvelope,
  chemistry_2002_Twin3 as YearQuestionFileEnvelope,
  chemistry_2003_Twin1 as YearQuestionFileEnvelope,
  chemistry_2003_Twin2 as YearQuestionFileEnvelope,
  chemistry_2003_Twin3 as YearQuestionFileEnvelope,
  chemistry_2004_Twin1 as YearQuestionFileEnvelope,
  chemistry_2004_Twin2 as YearQuestionFileEnvelope,
  chemistry_2004_Twin3 as YearQuestionFileEnvelope,
  chemistry_2005_Twin1 as YearQuestionFileEnvelope,
  chemistry_2005_Twin2 as YearQuestionFileEnvelope,
  chemistry_2005_Twin3 as YearQuestionFileEnvelope,
  chemistry_2006_Twin1 as YearQuestionFileEnvelope,
  chemistry_2006_Twin2 as YearQuestionFileEnvelope,
  chemistry_2006_Twin3 as YearQuestionFileEnvelope,
  chemistry_2007_Twin1 as YearQuestionFileEnvelope,
  chemistry_2007_Twin2 as YearQuestionFileEnvelope,
  chemistry_2007_Twin3 as YearQuestionFileEnvelope,
  chemistry_2008_Twin1 as YearQuestionFileEnvelope,
  chemistry_2008_Twin2 as YearQuestionFileEnvelope,
  chemistry_2008_Twin3 as YearQuestionFileEnvelope,
  chemistry_2009_Twin1 as YearQuestionFileEnvelope,
  chemistry_2009_Twin2 as YearQuestionFileEnvelope,
  chemistry_2009_Twin3 as YearQuestionFileEnvelope,
  chemistry_2010_Twin1 as YearQuestionFileEnvelope,
  chemistry_2010_Twin2 as YearQuestionFileEnvelope,
  chemistry_2010_Twin3 as YearQuestionFileEnvelope,
  chemistry_2011_Twin1 as YearQuestionFileEnvelope,
  chemistry_2011_Twin2 as YearQuestionFileEnvelope,
  chemistry_2011_Twin3 as YearQuestionFileEnvelope,
  chemistry_2012_Twin1 as YearQuestionFileEnvelope,
  chemistry_2012_Twin2 as YearQuestionFileEnvelope,
  chemistry_2012_Twin3 as YearQuestionFileEnvelope,
  chemistry_2013_Twin1 as YearQuestionFileEnvelope,
  chemistry_2013_Twin2 as YearQuestionFileEnvelope,
  chemistry_2013_Twin3 as YearQuestionFileEnvelope,
  chemistry_2014_Twin1 as YearQuestionFileEnvelope,
  chemistry_2014_Twin2 as YearQuestionFileEnvelope,
  chemistry_2014_Twin3 as YearQuestionFileEnvelope,
  chemistry_2015_Twin1 as YearQuestionFileEnvelope,
  chemistry_2015_Twin2 as YearQuestionFileEnvelope,
  chemistry_2015_Twin3 as YearQuestionFileEnvelope,
  chemistry_2016_Twin1 as YearQuestionFileEnvelope,
  chemistry_2016_Twin2 as YearQuestionFileEnvelope,
  chemistry_2016_Twin3 as YearQuestionFileEnvelope,
  chemistry_2017_Twin1 as YearQuestionFileEnvelope,
  chemistry_2017_Twin2 as YearQuestionFileEnvelope,
  chemistry_2017_Twin3 as YearQuestionFileEnvelope,
  chemistry_2018_Twin1 as YearQuestionFileEnvelope,
  chemistry_2018_Twin2 as YearQuestionFileEnvelope,
  chemistry_2018_Twin3 as YearQuestionFileEnvelope,
  chemistry_2019_Twin1 as YearQuestionFileEnvelope,
  chemistry_2019_Twin2 as YearQuestionFileEnvelope,
  chemistry_2019_Twin3 as YearQuestionFileEnvelope,
  chemistry_2020_Twin1 as YearQuestionFileEnvelope,
  chemistry_2020_Twin2 as YearQuestionFileEnvelope,
  chemistry_2020_Twin3 as YearQuestionFileEnvelope,
  chemistry_2021_Twin1 as YearQuestionFileEnvelope,
  chemistry_2021_Twin2 as YearQuestionFileEnvelope,
  chemistry_2021_Twin3 as YearQuestionFileEnvelope,
  chemistry_2022_Twin1 as YearQuestionFileEnvelope,
  chemistry_2022_Twin2 as YearQuestionFileEnvelope,
  chemistry_2022_Twin3 as YearQuestionFileEnvelope,
  chemistry_2023_Twin1 as YearQuestionFileEnvelope,
  chemistry_2023_Twin2 as YearQuestionFileEnvelope,
  chemistry_2023_Twin3 as YearQuestionFileEnvelope,
  chemistry_2024_Twin1 as YearQuestionFileEnvelope,
  chemistry_2024_Twin2 as YearQuestionFileEnvelope,
  chemistry_2024_Twin3 as YearQuestionFileEnvelope,
  chemistry_2025_Twin1 as YearQuestionFileEnvelope,
  chemistry_2025_Twin2 as YearQuestionFileEnvelope,
  chemistry_2025_Twin3 as YearQuestionFileEnvelope,
  chemistry_2026_Twin1 as YearQuestionFileEnvelope,
  chemistry_2026_Twin2 as YearQuestionFileEnvelope,
  chemistry_2026_Twin3 as YearQuestionFileEnvelope,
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
  economics_2004_Twin1 as YearQuestionFileEnvelope,
  economics_2004_Twin2 as YearQuestionFileEnvelope,
  economics_2004_Twin3 as YearQuestionFileEnvelope,
  economics_2005_Twin1 as YearQuestionFileEnvelope,
  economics_2005_Twin2 as YearQuestionFileEnvelope,
  economics_2005_Twin3 as YearQuestionFileEnvelope,
  economics_2006_Twin1 as YearQuestionFileEnvelope,
  economics_2006_Twin2 as YearQuestionFileEnvelope,
  economics_2006_Twin3 as YearQuestionFileEnvelope,
  economics_2007_Twin1 as YearQuestionFileEnvelope,
  economics_2007_Twin2 as YearQuestionFileEnvelope,
  economics_2007_Twin3 as YearQuestionFileEnvelope,
  economics_2008_Twin1 as YearQuestionFileEnvelope,
  economics_2008_Twin2 as YearQuestionFileEnvelope,
  economics_2008_Twin3 as YearQuestionFileEnvelope,
  economics_2009_Twin1 as YearQuestionFileEnvelope,
  economics_2009_Twin2 as YearQuestionFileEnvelope,
  economics_2009_Twin3 as YearQuestionFileEnvelope,
  economics_2010_Twin1 as YearQuestionFileEnvelope,
  economics_2010_Twin2 as YearQuestionFileEnvelope,
  economics_2010_Twin3 as YearQuestionFileEnvelope,
  economics_2011_Twin1 as YearQuestionFileEnvelope,
  economics_2011_Twin2 as YearQuestionFileEnvelope,
  economics_2011_Twin3 as YearQuestionFileEnvelope,
  economics_2012_Twin1 as YearQuestionFileEnvelope,
  economics_2012_Twin2 as YearQuestionFileEnvelope,
  economics_2012_Twin3 as YearQuestionFileEnvelope,
  economics_2013_Twin1 as YearQuestionFileEnvelope,
  economics_2013_Twin2 as YearQuestionFileEnvelope,
  economics_2013_Twin3 as YearQuestionFileEnvelope,
  economics_2014_Twin1 as YearQuestionFileEnvelope,
  economics_2014_Twin2 as YearQuestionFileEnvelope,
  economics_2014_Twin3 as YearQuestionFileEnvelope,
  economics_2015_Twin1 as YearQuestionFileEnvelope,
  economics_2015_Twin2 as YearQuestionFileEnvelope,
  economics_2015_Twin3 as YearQuestionFileEnvelope,
  economics_2016_Twin1 as YearQuestionFileEnvelope,
  economics_2016_Twin2 as YearQuestionFileEnvelope,
  economics_2016_Twin3 as YearQuestionFileEnvelope,
  economics_2017_Twin1 as YearQuestionFileEnvelope,
  economics_2017_Twin2 as YearQuestionFileEnvelope,
  economics_2017_Twin3 as YearQuestionFileEnvelope,
  economics_2018_Twin1 as YearQuestionFileEnvelope,
  economics_2018_Twin2 as YearQuestionFileEnvelope,
  economics_2018_Twin3 as YearQuestionFileEnvelope,
  economics_2019_Twin1 as YearQuestionFileEnvelope,
  economics_2019_Twin2 as YearQuestionFileEnvelope,
  economics_2019_Twin3 as YearQuestionFileEnvelope,
  economics_2020_Twin1 as YearQuestionFileEnvelope,
  economics_2020_Twin2 as YearQuestionFileEnvelope,
  economics_2020_Twin3 as YearQuestionFileEnvelope,
  economics_2021_Twin1 as YearQuestionFileEnvelope,
  economics_2021_Twin2 as YearQuestionFileEnvelope,
  economics_2021_Twin3 as YearQuestionFileEnvelope,
  economics_2022_Twin1 as YearQuestionFileEnvelope,
  economics_2022_Twin2 as YearQuestionFileEnvelope,
  economics_2022_Twin3 as YearQuestionFileEnvelope,
  economics_2023_Twin1 as YearQuestionFileEnvelope,
  economics_2023_Twin2 as YearQuestionFileEnvelope,
  economics_2023_Twin3 as YearQuestionFileEnvelope,
  economics_2024_Twin1 as YearQuestionFileEnvelope,
  economics_2024_Twin2 as YearQuestionFileEnvelope,
  economics_2024_Twin3 as YearQuestionFileEnvelope,
  economics_2025_Twin1 as YearQuestionFileEnvelope,
  economics_2025_Twin2 as YearQuestionFileEnvelope,
  economics_2025_Twin3 as YearQuestionFileEnvelope,
  economics_2026_Twin1 as YearQuestionFileEnvelope,
  economics_2026_Twin2 as YearQuestionFileEnvelope,
  economics_2026_Twin3 as YearQuestionFileEnvelope,
  accounting_1997_Twin1 as YearQuestionFileEnvelope,
  accounting_1997_Twin2 as YearQuestionFileEnvelope,
  accounting_1997_Twin3 as YearQuestionFileEnvelope,
  accounting_1998_Twin1 as YearQuestionFileEnvelope,
  accounting_1998_Twin2 as YearQuestionFileEnvelope,
  accounting_1998_Twin3 as YearQuestionFileEnvelope,
  accounting_1999_Twin1 as YearQuestionFileEnvelope,
  accounting_1999_Twin2 as YearQuestionFileEnvelope,
  accounting_1999_Twin3 as YearQuestionFileEnvelope,
  accounting_2000_Twin1 as YearQuestionFileEnvelope,
  accounting_2000_Twin2 as YearQuestionFileEnvelope,
  accounting_2000_Twin3 as YearQuestionFileEnvelope,
  accounting_2001_Twin1 as YearQuestionFileEnvelope,
  accounting_2001_Twin2 as YearQuestionFileEnvelope,
  accounting_2001_Twin3 as YearQuestionFileEnvelope,
  accounting_2002_Twin1 as YearQuestionFileEnvelope,
  accounting_2002_Twin2 as YearQuestionFileEnvelope,
  accounting_2002_Twin3 as YearQuestionFileEnvelope,
  accounting_2003_Twin1 as YearQuestionFileEnvelope,
  accounting_2003_Twin2 as YearQuestionFileEnvelope,
  accounting_2003_Twin3 as YearQuestionFileEnvelope,
  accounting_2004_Twin1 as YearQuestionFileEnvelope,
  accounting_2004_Twin2 as YearQuestionFileEnvelope,
  accounting_2004_Twin3 as YearQuestionFileEnvelope,
  accounting_2005_Twin1 as YearQuestionFileEnvelope,
  accounting_2005_Twin2 as YearQuestionFileEnvelope,
  accounting_2005_Twin3 as YearQuestionFileEnvelope,
  accounting_2006_Twin1 as YearQuestionFileEnvelope,
  accounting_2006_Twin2 as YearQuestionFileEnvelope,
  accounting_2006_Twin3 as YearQuestionFileEnvelope,
  accounting_2007_Twin1 as YearQuestionFileEnvelope,
  accounting_2007_Twin2 as YearQuestionFileEnvelope,
  accounting_2007_Twin3 as YearQuestionFileEnvelope,
  accounting_2008_Twin1 as YearQuestionFileEnvelope,
  accounting_2008_Twin2 as YearQuestionFileEnvelope,
  accounting_2008_Twin3 as YearQuestionFileEnvelope,
  accounting_2009_Twin1 as YearQuestionFileEnvelope,
  accounting_2009_Twin2 as YearQuestionFileEnvelope,
  accounting_2009_Twin3 as YearQuestionFileEnvelope,
  accounting_2010_Twin1 as YearQuestionFileEnvelope,
  accounting_2010_Twin2 as YearQuestionFileEnvelope,
  accounting_2010_Twin3 as YearQuestionFileEnvelope,
  accounting_2011_Twin1 as YearQuestionFileEnvelope,
  accounting_2011_Twin2 as YearQuestionFileEnvelope,
  accounting_2011_Twin3 as YearQuestionFileEnvelope,
  accounting_2012_Twin1 as YearQuestionFileEnvelope,
  accounting_2012_Twin2 as YearQuestionFileEnvelope,
  accounting_2012_Twin3 as YearQuestionFileEnvelope,
  accounting_2013_Twin1 as YearQuestionFileEnvelope,
  accounting_2013_Twin2 as YearQuestionFileEnvelope,
  accounting_2013_Twin3 as YearQuestionFileEnvelope,
  accounting_2014_Twin1 as YearQuestionFileEnvelope,
  accounting_2014_Twin2 as YearQuestionFileEnvelope,
  accounting_2014_Twin3 as YearQuestionFileEnvelope,
  accounting_2015_Twin1 as YearQuestionFileEnvelope,
  accounting_2015_Twin2 as YearQuestionFileEnvelope,
  accounting_2015_Twin3 as YearQuestionFileEnvelope,
  accounting_2016_Twin1 as YearQuestionFileEnvelope,
  accounting_2016_Twin2 as YearQuestionFileEnvelope,
  accounting_2016_Twin3 as YearQuestionFileEnvelope,
  accounting_2017_Twin1 as YearQuestionFileEnvelope,
  accounting_2017_Twin2 as YearQuestionFileEnvelope,
  accounting_2017_Twin3 as YearQuestionFileEnvelope,
  accounting_2018_Twin1 as YearQuestionFileEnvelope,
  accounting_2018_Twin2 as YearQuestionFileEnvelope,
  accounting_2018_Twin3 as YearQuestionFileEnvelope,
  accounting_2019_Twin1 as YearQuestionFileEnvelope,
  accounting_2019_Twin2 as YearQuestionFileEnvelope,
  accounting_2019_Twin3 as YearQuestionFileEnvelope,
  accounting_2020_Twin1 as YearQuestionFileEnvelope,
  accounting_2020_Twin2 as YearQuestionFileEnvelope,
  accounting_2020_Twin3 as YearQuestionFileEnvelope,
  accounting_2021_Twin1 as YearQuestionFileEnvelope,
  accounting_2021_Twin2 as YearQuestionFileEnvelope,
  accounting_2021_Twin3 as YearQuestionFileEnvelope,
  accounting_2022_Twin1 as YearQuestionFileEnvelope,
  accounting_2022_Twin2 as YearQuestionFileEnvelope,
  accounting_2022_Twin3 as YearQuestionFileEnvelope,
  accounting_2023_Twin1 as YearQuestionFileEnvelope,
  accounting_2023_Twin2 as YearQuestionFileEnvelope,
  accounting_2023_Twin3 as YearQuestionFileEnvelope,
  accounting_2024_Twin1 as YearQuestionFileEnvelope,
  accounting_2024_Twin2 as YearQuestionFileEnvelope,
  accounting_2024_Twin3 as YearQuestionFileEnvelope,
  accounting_2025_Twin1 as YearQuestionFileEnvelope,
  accounting_2025_Twin2 as YearQuestionFileEnvelope,
  accounting_2025_Twin3 as YearQuestionFileEnvelope,
  commerce_2000_Twin1 as YearQuestionFileEnvelope,
  commerce_2000_Twin2 as YearQuestionFileEnvelope,
  commerce_2000_Twin3 as YearQuestionFileEnvelope,
  commerce_2001_Twin1 as YearQuestionFileEnvelope,
  commerce_2001_Twin2 as YearQuestionFileEnvelope,
  commerce_2001_Twin3 as YearQuestionFileEnvelope,
  commerce_2002_Twin1 as YearQuestionFileEnvelope,
  commerce_2002_Twin2 as YearQuestionFileEnvelope,
  commerce_2002_Twin3 as YearQuestionFileEnvelope,
  commerce_2003_Twin1 as YearQuestionFileEnvelope,
  commerce_2003_Twin2 as YearQuestionFileEnvelope,
  commerce_2003_Twin3 as YearQuestionFileEnvelope,
  commerce_2004_Twin1 as YearQuestionFileEnvelope,
  commerce_2004_Twin2 as YearQuestionFileEnvelope,
  commerce_2004_Twin3 as YearQuestionFileEnvelope,
  commerce_2005_Twin1 as YearQuestionFileEnvelope,
  commerce_2005_Twin2 as YearQuestionFileEnvelope,
  commerce_2005_Twin3 as YearQuestionFileEnvelope,
  commerce_2006_Twin1 as YearQuestionFileEnvelope,
  commerce_2006_Twin2 as YearQuestionFileEnvelope,
  commerce_2006_Twin3 as YearQuestionFileEnvelope,
  commerce_2007_Twin1 as YearQuestionFileEnvelope,
  commerce_2007_Twin2 as YearQuestionFileEnvelope,
  commerce_2007_Twin3 as YearQuestionFileEnvelope,
  commerce_2008_Twin1 as YearQuestionFileEnvelope,
  commerce_2008_Twin2 as YearQuestionFileEnvelope,
  commerce_2008_Twin3 as YearQuestionFileEnvelope,
  commerce_2009_Twin1 as YearQuestionFileEnvelope,
  commerce_2009_Twin2 as YearQuestionFileEnvelope,
  commerce_2009_Twin3 as YearQuestionFileEnvelope,
  commerce_2010_Twin1 as YearQuestionFileEnvelope,
  commerce_2010_Twin2 as YearQuestionFileEnvelope,
  commerce_2010_Twin3 as YearQuestionFileEnvelope,
  commerce_2011_Twin1 as YearQuestionFileEnvelope,
  commerce_2011_Twin2 as YearQuestionFileEnvelope,
  commerce_2011_Twin3 as YearQuestionFileEnvelope,
  commerce_2012_Twin1 as YearQuestionFileEnvelope,
  commerce_2012_Twin2 as YearQuestionFileEnvelope,
  commerce_2012_Twin3 as YearQuestionFileEnvelope,
  commerce_2013_Twin1 as YearQuestionFileEnvelope,
  commerce_2013_Twin2 as YearQuestionFileEnvelope,
  commerce_2013_Twin3 as YearQuestionFileEnvelope,
  commerce_2016_Twin1 as YearQuestionFileEnvelope,
  commerce_2016_Twin2 as YearQuestionFileEnvelope,
  commerce_2016_Twin3 as YearQuestionFileEnvelope,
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
  literature_in_english_2008_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2008_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2008_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2009_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2009_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2009_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2010_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2010_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2010_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2016_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2016_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2016_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2017_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2017_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2017_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2018_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2018_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2018_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2019_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2019_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2019_Twin3 as YearQuestionFileEnvelope,
  literature_in_english_2020_Twin1 as YearQuestionFileEnvelope,
  literature_in_english_2020_Twin2 as YearQuestionFileEnvelope,
  literature_in_english_2020_Twin3 as YearQuestionFileEnvelope,
  christian_religious_studies_2009_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2009_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2009_Twin3 as YearQuestionFileEnvelope,
  christian_religious_studies_2010_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2010_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2010_Twin3 as YearQuestionFileEnvelope,
  christian_religious_studies_2011_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2011_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2011_Twin3 as YearQuestionFileEnvelope,
  christian_religious_studies_2013_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2013_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2013_Twin3 as YearQuestionFileEnvelope,
  christian_religious_studies_2015_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2015_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2015_Twin3 as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Twin1 as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Twin2 as YearQuestionFileEnvelope,
  christian_religious_studies_2019_Twin3 as YearQuestionFileEnvelope,
  islamic_religious_studies_2020_Twin1 as YearQuestionFileEnvelope,
  islamic_religious_studies_2020_Twin2 as YearQuestionFileEnvelope,
  islamic_religious_studies_2020_Twin3 as YearQuestionFileEnvelope,
  geography_2016_Twin1 as YearQuestionFileEnvelope,
  geography_2016_Twin2 as YearQuestionFileEnvelope,
  geography_2016_Twin3 as YearQuestionFileEnvelope,
  geography_2017_Twin1 as YearQuestionFileEnvelope,
  geography_2017_Twin2 as YearQuestionFileEnvelope,
  geography_2017_Twin3 as YearQuestionFileEnvelope,
  geography_2018_Twin1 as YearQuestionFileEnvelope,
  geography_2018_Twin2 as YearQuestionFileEnvelope,
  geography_2018_Twin3 as YearQuestionFileEnvelope,
  geography_2019_Twin1 as YearQuestionFileEnvelope,
  geography_2019_Twin2 as YearQuestionFileEnvelope,
  geography_2019_Twin3 as YearQuestionFileEnvelope,
  geography_2020_Twin1 as YearQuestionFileEnvelope,
  geography_2020_Twin2 as YearQuestionFileEnvelope,
  geography_2020_Twin3 as YearQuestionFileEnvelope,
  agricultural_science_2020_Twin1 as YearQuestionFileEnvelope,
  agricultural_science_2020_Twin2 as YearQuestionFileEnvelope,
  agricultural_science_2020_Twin3 as YearQuestionFileEnvelope,
];

/**
 * Builds the complete indexed hierarchy:
 * Subject -> Year -> { original, twin: { twin1 (simple), twin2 (medium), twin3 (hard) } }
 */
export function getStructuredQuestionBank(): Record<string, Record<number, YearQuestionBundle>> {
  const tree: Record<string, Record<number, YearQuestionBundle>> = {};

  const ensureNode = (env: YearQuestionFileEnvelope): YearQuestionBundle => {
    const slug = env.subject_slug;
    if (!tree[slug]) tree[slug] = {};
    if (!tree[slug][env.year]) {
      tree[slug][env.year] = {
        subject: env.subject,
        subjectSlug: slug,
        year: env.year,
        original: [],
        twin: {
          twin1: [],
          twin2: [],
          twin3: [],
        },
      };
    }
    return tree[slug][env.year];
  };

  REGISTERED_ORIGINAL_ENVELOPES.forEach((env) => {
    if (!env || !Array.isArray(env.questions)) return;
    const node = ensureNode(env);
    node.original.push(...env.questions);
  });

  REGISTERED_TWIN_ENVELOPES.forEach((env) => {
    if (!env || !Array.isArray(env.questions)) return;
    const node = ensureNode(env);
    if (env.variant === 'twin1' || env.id === 'simple') {
      node.twin.twin1.push(...env.questions);
    } else if (env.variant === 'twin2' || env.id === 'medium') {
      node.twin.twin2.push(...env.questions);
    } else if (env.variant === 'twin3' || env.id === 'hard') {
      node.twin.twin3.push(...env.questions);
    }
  });

  return tree;
}

/**
 * Returns all questions (Originals + Simple/Medium/Hard Twins) flattened into runtime Question objects,
 * enriched with cross-year concept fingerprints (`content_hash`, `appeared_years`) and `passage_group_id`.
 */
export function getAllStructuredQuestionsAsRuntime(): Question[] {
  return convertEnvelopesToRuntimeQuestions(
    REGISTERED_ORIGINAL_ENVELOPES,
    REGISTERED_TWIN_ENVELOPES
  );
}
