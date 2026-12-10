import type { Question } from '../../types';

export interface CatalogSubjectYearMeta {
  year: number;
  originalQuestions: number;
}

export interface CatalogSubjectMeta {
  subject: string;
  subjectSlug: string;
  years: CatalogSubjectYearMeta[];
}

export const CATALOG_SUBJECT_METADATA: CatalogSubjectMeta[] = [
  {
    "subject": "English Language",
    "subjectSlug": "english-language",
    "years": [
      {
        "year": 2000,
        "originalQuestions": 98
      },
      {
        "year": 2001,
        "originalQuestions": 95
      },
      {
        "year": 2002,
        "originalQuestions": 96
      },
      {
        "year": 2003,
        "originalQuestions": 72
      },
      {
        "year": 2004,
        "originalQuestions": 72
      },
      {
        "year": 2005,
        "originalQuestions": 71
      },
      {
        "year": 2006,
        "originalQuestions": 73
      },
      {
        "year": 2007,
        "originalQuestions": 71
      },
      {
        "year": 2008,
        "originalQuestions": 71
      },
      {
        "year": 2009,
        "originalQuestions": 74
      },
      {
        "year": 2010,
        "originalQuestions": 75
      },
      {
        "year": 2011,
        "originalQuestions": 99
      },
      {
        "year": 2012,
        "originalQuestions": 97
      },
      {
        "year": 2013,
        "originalQuestions": 98
      },
      {
        "year": 2014,
        "originalQuestions": 82
      },
      {
        "year": 2015,
        "originalQuestions": 70
      },
      {
        "year": 2016,
        "originalQuestions": 75
      },
      {
        "year": 2017,
        "originalQuestions": 49
      },
      {
        "year": 2018,
        "originalQuestions": 79
      },
      {
        "year": 2019,
        "originalQuestions": 108
      },
      {
        "year": 2020,
        "originalQuestions": 58
      },
      {
        "year": 2021,
        "originalQuestions": 57
      },
      {
        "year": 2022,
        "originalQuestions": 58
      }
    ]
  },
  {
    "subject": "Mathematics",
    "subjectSlug": "mathematics",
    "years": [
      {
        "year": 2000,
        "originalQuestions": 37
      },
      {
        "year": 2001,
        "originalQuestions": 50
      },
      {
        "year": 2002,
        "originalQuestions": 50
      },
      {
        "year": 2003,
        "originalQuestions": 50
      },
      {
        "year": 2004,
        "originalQuestions": 49
      },
      {
        "year": 2005,
        "originalQuestions": 48
      },
      {
        "year": 2006,
        "originalQuestions": 49
      },
      {
        "year": 2007,
        "originalQuestions": 49
      },
      {
        "year": 2008,
        "originalQuestions": 50
      },
      {
        "year": 2009,
        "originalQuestions": 50
      },
      {
        "year": 2010,
        "originalQuestions": 48
      },
      {
        "year": 2011,
        "originalQuestions": 48
      },
      {
        "year": 2012,
        "originalQuestions": 48
      },
      {
        "year": 2013,
        "originalQuestions": 46
      },
      {
        "year": 2014,
        "originalQuestions": 47
      },
      {
        "year": 2015,
        "originalQuestions": 50
      },
      {
        "year": 2016,
        "originalQuestions": 50
      },
      {
        "year": 2017,
        "originalQuestions": 48
      },
      {
        "year": 2018,
        "originalQuestions": 49
      },
      {
        "year": 2019,
        "originalQuestions": 48
      },
      {
        "year": 2020,
        "originalQuestions": 50
      },
      {
        "year": 2021,
        "originalQuestions": 39
      },
      {
        "year": 2022,
        "originalQuestions": 39
      },
      {
        "year": 2023,
        "originalQuestions": 49
      },
      {
        "year": 2024,
        "originalQuestions": 40
      },
      {
        "year": 2025,
        "originalQuestions": 40
      },
      {
        "year": 2026,
        "originalQuestions": 40
      }
    ]
  },
  {
    "subject": "Physics",
    "subjectSlug": "physics",
    "years": [
      {
        "year": 2004,
        "originalQuestions": 50
      },
      {
        "year": 2005,
        "originalQuestions": 50
      },
      {
        "year": 2006,
        "originalQuestions": 50
      },
      {
        "year": 2007,
        "originalQuestions": 49
      },
      {
        "year": 2008,
        "originalQuestions": 50
      },
      {
        "year": 2009,
        "originalQuestions": 50
      },
      {
        "year": 2010,
        "originalQuestions": 50
      },
      {
        "year": 2011,
        "originalQuestions": 50
      },
      {
        "year": 2012,
        "originalQuestions": 40
      },
      {
        "year": 2013,
        "originalQuestions": 40
      },
      {
        "year": 2014,
        "originalQuestions": 40
      },
      {
        "year": 2015,
        "originalQuestions": 49
      },
      {
        "year": 2016,
        "originalQuestions": 50
      },
      {
        "year": 2017,
        "originalQuestions": 50
      },
      {
        "year": 2018,
        "originalQuestions": 50
      },
      {
        "year": 2019,
        "originalQuestions": 48
      },
      {
        "year": 2020,
        "originalQuestions": 39
      },
      {
        "year": 2021,
        "originalQuestions": 40
      },
      {
        "year": 2022,
        "originalQuestions": 40
      },
      {
        "year": 2023,
        "originalQuestions": 50
      },
      {
        "year": 2024,
        "originalQuestions": 50
      },
      {
        "year": 2025,
        "originalQuestions": 40
      },
      {
        "year": 2026,
        "originalQuestions": 40
      }
    ]
  },
  {
    "subject": "Chemistry",
    "subjectSlug": "chemistry",
    "years": [
      {
        "year": 2001,
        "originalQuestions": 43
      },
      {
        "year": 2002,
        "originalQuestions": 30
      },
      {
        "year": 2003,
        "originalQuestions": 48
      },
      {
        "year": 2004,
        "originalQuestions": 46
      },
      {
        "year": 2005,
        "originalQuestions": 47
      },
      {
        "year": 2006,
        "originalQuestions": 44
      },
      {
        "year": 2007,
        "originalQuestions": 50
      },
      {
        "year": 2008,
        "originalQuestions": 50
      },
      {
        "year": 2009,
        "originalQuestions": 50
      },
      {
        "year": 2010,
        "originalQuestions": 44
      },
      {
        "year": 2011,
        "originalQuestions": 50
      },
      {
        "year": 2012,
        "originalQuestions": 50
      },
      {
        "year": 2013,
        "originalQuestions": 50
      },
      {
        "year": 2014,
        "originalQuestions": 50
      },
      {
        "year": 2015,
        "originalQuestions": 50
      },
      {
        "year": 2016,
        "originalQuestions": 50
      },
      {
        "year": 2017,
        "originalQuestions": 50
      },
      {
        "year": 2018,
        "originalQuestions": 50
      },
      {
        "year": 2019,
        "originalQuestions": 50
      },
      {
        "year": 2020,
        "originalQuestions": 40
      },
      {
        "year": 2021,
        "originalQuestions": 40
      },
      {
        "year": 2022,
        "originalQuestions": 40
      },
      {
        "year": 2023,
        "originalQuestions": 40
      },
      {
        "year": 2024,
        "originalQuestions": 40
      },
      {
        "year": 2025,
        "originalQuestions": 40
      },
      {
        "year": 2026,
        "originalQuestions": 40
      }
    ]
  },
  {
    "subject": "Biology",
    "subjectSlug": "biology",
    "years": [
      {
        "year": 2003,
        "originalQuestions": 41
      },
      {
        "year": 2004,
        "originalQuestions": 40
      },
      {
        "year": 2005,
        "originalQuestions": 37
      },
      {
        "year": 2006,
        "originalQuestions": 31
      },
      {
        "year": 2007,
        "originalQuestions": 34
      },
      {
        "year": 2008,
        "originalQuestions": 36
      },
      {
        "year": 2009,
        "originalQuestions": 39
      },
      {
        "year": 2010,
        "originalQuestions": 40
      },
      {
        "year": 2011,
        "originalQuestions": 43
      },
      {
        "year": 2012,
        "originalQuestions": 39
      }
    ]
  },
  {
    "subject": "Economics",
    "subjectSlug": "economics",
    "years": [
      {
        "year": 2004,
        "originalQuestions": 50
      },
      {
        "year": 2005,
        "originalQuestions": 50
      },
      {
        "year": 2006,
        "originalQuestions": 50
      },
      {
        "year": 2007,
        "originalQuestions": 50
      },
      {
        "year": 2008,
        "originalQuestions": 50
      },
      {
        "year": 2009,
        "originalQuestions": 50
      },
      {
        "year": 2010,
        "originalQuestions": 48
      },
      {
        "year": 2011,
        "originalQuestions": 49
      },
      {
        "year": 2012,
        "originalQuestions": 49
      },
      {
        "year": 2013,
        "originalQuestions": 50
      },
      {
        "year": 2014,
        "originalQuestions": 50
      },
      {
        "year": 2015,
        "originalQuestions": 50
      },
      {
        "year": 2016,
        "originalQuestions": 50
      },
      {
        "year": 2017,
        "originalQuestions": 40
      },
      {
        "year": 2018,
        "originalQuestions": 50
      },
      {
        "year": 2019,
        "originalQuestions": 49
      },
      {
        "year": 2020,
        "originalQuestions": 40
      },
      {
        "year": 2021,
        "originalQuestions": 40
      },
      {
        "year": 2022,
        "originalQuestions": 40
      },
      {
        "year": 2023,
        "originalQuestions": 40
      },
      {
        "year": 2024,
        "originalQuestions": 40
      },
      {
        "year": 2025,
        "originalQuestions": 38
      },
      {
        "year": 2026,
        "originalQuestions": 45
      }
    ]
  },
  {
    "subject": "Financial Accounting",
    "subjectSlug": "accounting",
    "years": [
      {
        "year": 1997,
        "originalQuestions": 50
      },
      {
        "year": 1998,
        "originalQuestions": 16
      },
      {
        "year": 1999,
        "originalQuestions": 49
      },
      {
        "year": 2000,
        "originalQuestions": 49
      },
      {
        "year": 2001,
        "originalQuestions": 50
      },
      {
        "year": 2002,
        "originalQuestions": 50
      },
      {
        "year": 2003,
        "originalQuestions": 50
      },
      {
        "year": 2004,
        "originalQuestions": 89
      },
      {
        "year": 2005,
        "originalQuestions": 50
      },
      {
        "year": 2006,
        "originalQuestions": 49
      },
      {
        "year": 2007,
        "originalQuestions": 42
      },
      {
        "year": 2008,
        "originalQuestions": 50
      },
      {
        "year": 2009,
        "originalQuestions": 39
      },
      {
        "year": 2010,
        "originalQuestions": 33
      },
      {
        "year": 2011,
        "originalQuestions": 49
      },
      {
        "year": 2012,
        "originalQuestions": 49
      },
      {
        "year": 2013,
        "originalQuestions": 48
      },
      {
        "year": 2014,
        "originalQuestions": 50
      },
      {
        "year": 2015,
        "originalQuestions": 49
      },
      {
        "year": 2016,
        "originalQuestions": 74
      },
      {
        "year": 2017,
        "originalQuestions": 50
      },
      {
        "year": 2018,
        "originalQuestions": 50
      },
      {
        "year": 2019,
        "originalQuestions": 49
      },
      {
        "year": 2020,
        "originalQuestions": 40
      },
      {
        "year": 2021,
        "originalQuestions": 40
      },
      {
        "year": 2022,
        "originalQuestions": 40
      },
      {
        "year": 2023,
        "originalQuestions": 40
      },
      {
        "year": 2024,
        "originalQuestions": 40
      },
      {
        "year": 2025,
        "originalQuestions": 40
      }
    ]
  },
  {
    "subject": "Commerce",
    "subjectSlug": "commerce",
    "years": [
      {
        "year": 2000,
        "originalQuestions": 47
      },
      {
        "year": 2001,
        "originalQuestions": 48
      },
      {
        "year": 2002,
        "originalQuestions": 50
      },
      {
        "year": 2003,
        "originalQuestions": 48
      },
      {
        "year": 2004,
        "originalQuestions": 50
      },
      {
        "year": 2005,
        "originalQuestions": 49
      },
      {
        "year": 2006,
        "originalQuestions": 47
      },
      {
        "year": 2007,
        "originalQuestions": 48
      },
      {
        "year": 2008,
        "originalQuestions": 50
      },
      {
        "year": 2009,
        "originalQuestions": 48
      },
      {
        "year": 2010,
        "originalQuestions": 49
      },
      {
        "year": 2011,
        "originalQuestions": 48
      },
      {
        "year": 2012,
        "originalQuestions": 49
      },
      {
        "year": 2013,
        "originalQuestions": 48
      },
      {
        "year": 2016,
        "originalQuestions": 48
      }
    ]
  },
  {
    "subject": "Government",
    "subjectSlug": "government",
    "years": [
      {
        "year": 2001,
        "originalQuestions": 50
      },
      {
        "year": 2002,
        "originalQuestions": 50
      },
      {
        "year": 2003,
        "originalQuestions": 50
      },
      {
        "year": 2004,
        "originalQuestions": 50
      },
      {
        "year": 2005,
        "originalQuestions": 50
      },
      {
        "year": 2006,
        "originalQuestions": 50
      },
      {
        "year": 2007,
        "originalQuestions": 50
      },
      {
        "year": 2008,
        "originalQuestions": 49
      },
      {
        "year": 2009,
        "originalQuestions": 50
      },
      {
        "year": 2010,
        "originalQuestions": 49
      },
      {
        "year": 2011,
        "originalQuestions": 49
      },
      {
        "year": 2012,
        "originalQuestions": 49
      },
      {
        "year": 2013,
        "originalQuestions": 49
      },
      {
        "year": 2014,
        "originalQuestions": 49
      },
      {
        "year": 2015,
        "originalQuestions": 50
      },
      {
        "year": 2016,
        "originalQuestions": 50
      },
      {
        "year": 2017,
        "originalQuestions": 50
      },
      {
        "year": 2018,
        "originalQuestions": 50
      },
      {
        "year": 2019,
        "originalQuestions": 50
      },
      {
        "year": 2020,
        "originalQuestions": 40
      },
      {
        "year": 2021,
        "originalQuestions": 40
      },
      {
        "year": 2022,
        "originalQuestions": 40
      },
      {
        "year": 2023,
        "originalQuestions": 50
      },
      {
        "year": 2024,
        "originalQuestions": 50
      },
      {
        "year": 2025,
        "originalQuestions": 40
      },
      {
        "year": 2026,
        "originalQuestions": 50
      }
    ]
  },
  {
    "subject": "Literature-in-English",
    "subjectSlug": "literature-in-english",
    "years": [
      {
        "year": 2008,
        "originalQuestions": 50
      },
      {
        "year": 2009,
        "originalQuestions": 50
      },
      {
        "year": 2010,
        "originalQuestions": 38
      },
      {
        "year": 2016,
        "originalQuestions": 39
      },
      {
        "year": 2017,
        "originalQuestions": 40
      },
      {
        "year": 2018,
        "originalQuestions": 39
      },
      {
        "year": 2019,
        "originalQuestions": 37
      },
      {
        "year": 2020,
        "originalQuestions": 40
      }
    ]
  },
  {
    "subject": "Christian Religious Studies",
    "subjectSlug": "christian-religious-studies",
    "years": [
      {
        "year": 2009,
        "originalQuestions": 50
      },
      {
        "year": 2010,
        "originalQuestions": 50
      },
      {
        "year": 2011,
        "originalQuestions": 50
      },
      {
        "year": 2013,
        "originalQuestions": 49
      },
      {
        "year": 2015,
        "originalQuestions": 50
      },
      {
        "year": 2019,
        "originalQuestions": 94
      }
    ]
  },
  {
    "subject": "Islamic Religious Studies",
    "subjectSlug": "islamic-religious-studies",
    "years": [
      {
        "year": 2020,
        "originalQuestions": 5
      }
    ]
  },
  {
    "subject": "Geography",
    "subjectSlug": "geography",
    "years": [
      {
        "year": 2016,
        "originalQuestions": 40
      },
      {
        "year": 2017,
        "originalQuestions": 40
      },
      {
        "year": 2018,
        "originalQuestions": 40
      },
      {
        "year": 2019,
        "originalQuestions": 40
      },
      {
        "year": 2020,
        "originalQuestions": 40
      }
    ]
  },
  {
    "subject": "Agricultural Science",
    "subjectSlug": "agricultural-science",
    "years": [
      {
        "year": 2020,
        "originalQuestions": 5
      }
    ]
  }
];

export const SUBJECT_QUESTION_PACK_LOADERS: Record<string, () => Promise<Question[]>> = {
  'english-language': () => import('./subjects/english-language').then((mod) => mod.loadSubjectQuestions()),
  'mathematics': () => import('./subjects/mathematics').then((mod) => mod.loadSubjectQuestions()),
  'physics': () => import('./subjects/physics').then((mod) => mod.loadSubjectQuestions()),
  'chemistry': () => import('./subjects/chemistry').then((mod) => mod.loadSubjectQuestions()),
  'biology': () => import('./subjects/biology').then((mod) => mod.loadSubjectQuestions()),
  'economics': () => import('./subjects/economics').then((mod) => mod.loadSubjectQuestions()),
  'accounting': () => import('./subjects/accounting').then((mod) => mod.loadSubjectQuestions()),
  'commerce': () => import('./subjects/commerce').then((mod) => mod.loadSubjectQuestions()),
  'government': () => import('./subjects/government').then((mod) => mod.loadSubjectQuestions()),
  'literature-in-english': () => import('./subjects/literature-in-english').then((mod) => mod.loadSubjectQuestions()),
  'christian-religious-studies': () => import('./subjects/christian-religious-studies').then((mod) => mod.loadSubjectQuestions()),
  'islamic-religious-studies': () => import('./subjects/islamic-religious-studies').then((mod) => mod.loadSubjectQuestions()),
  'geography': () => import('./subjects/geography').then((mod) => mod.loadSubjectQuestions()),
  'agricultural-science': () => import('./subjects/agricultural-science').then((mod) => mod.loadSubjectQuestions()),
};

export async function loadSubjectQuestionPackBySlug(slug: string): Promise<Question[]> {
  const loader = SUBJECT_QUESTION_PACK_LOADERS[slug];
  if (!loader) return [];
  return loader();
}
