# English Language — JAMB Original Questions & Gap Audit

- **Subject Slug**: `english-language`
- **ALOC Extraction Status**: Complete (all 23 ALOC years 2000–2022 extracted)
- **Years Extracted Locally**: **23** (2000–2022)
- **Total Original Questions Extracted**: **1798**
- **Total Missing Questions Inside Extracted Years (vs Standard JAMB Paper Counts)**: **352**
- **Missing Years in 2000–2026 Baseline**: 4 years (2023, 2024, 2025, 2026)

> Note: Missing question numbers listed below are gaps where ALOC either does not carry that item (e.g., diagram-heavy or omitted questions) or where a local item was quarantined/excluded. These exact question numbers can be backfilled later via past-question PDF/book import (`npm run questions:import-book`).

## Exact Missing Questions Summary (To Backfill Later)

- **2000**: Extracted **98** / 100 expected (ALOC count: 98) — Missing: `Q38, Q40`
- **2001**: Extracted **95** / 100 expected (ALOC count: 95) — Missing: `Q27, Q29, Q30, Q31, Q58`
- **2002**: Extracted **96** / 100 expected (ALOC count: 96) — Missing: `Q52, Q53, Q58, Q75`
- **2003**: Extracted **72** / 100 expected (ALOC count: 72) — Missing: `Q27, Q28, Q30, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100`
- **2004**: Extracted **72** / 100 expected (ALOC count: 72) — Missing: `Q35, Q73, Q75, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100`
- **2005**: Extracted **71** / 100 expected (ALOC count: 71) — Missing: `Q70, Q73, Q74, Q75, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100`
- **2006**: Extracted **73** / 100 expected (ALOC count: 73) — Missing: `Q24, Q29, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100`
- **2007**: Extracted **71** / 100 expected (ALOC count: 71) — Missing: `Q41, Q42, Q44, Q45, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100`
- **2008**: Extracted **71** / 100 expected (ALOC count: 71) — Missing: `Q68, Q69, Q71, Q72, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100`
- **2009**: Extracted **74** / 100 expected (ALOC count: 74) — Missing: `Q75, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100`
- **2010**: Extracted **75** / 100 expected (ALOC count: 75) — Missing: `Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100`
- **2011**: Extracted **99** / 100 expected (ALOC count: 99) — Missing: `Q1`
- **2012**: Extracted **97** / 100 expected (ALOC count: 97) — Missing: `Q1, Q96, Q97`
- **2013**: Extracted **98** / 100 expected (ALOC count: 98) — Missing: `Q1, Q76`
- **2014**: Extracted **82** / 100 expected (ALOC count: 82) — Missing: `Q72, Q74, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100`
- **2015**: Extracted **70** / 100 expected (ALOC count: 70) — Missing: `Q5, Q28, Q73, Q74, Q75, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100`
- **2016**: Extracted **75** / 100 expected (ALOC count: 75) — Missing: `Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100`
- **2017**: Extracted **49** / 60 expected (ALOC count: 49) — Missing: `Q50, Q51, Q52, Q53, Q54, Q55, Q56, Q57, Q58, Q59, Q60`
- **2018**: Extracted **79** / 100 expected (ALOC count: 79) — Missing: `Q55, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100`
- **2019**: Extracted **108** / 110 expected (ALOC count: 108) — Missing: `Q55, Q56`
- **2020**: Extracted **58** / 60 expected (ALOC count: 58) — Missing: `Q17, Q18`
- **2021**: Extracted **57** / 60 expected (ALOC count: 57) — Missing: `Q6, Q42, Q43`
- **2022**: Extracted **58** / 60 expected (ALOC count: 58) — Missing: `Q41, Q44`

## Year-by-Year Audit Table

| Year | Extracted (Local) | ALOC Available | Expected JAMB Paper | Missing Count | Missing Question Numbers | Status |
| ---: | ---: | ---: | ---: | ---: | :--- | :--- |
| 2000 | 98 | 98 | 100 | 2 | Q38, Q40 | Missing 2 |
| 2001 | 95 | 95 | 100 | 5 | Q27, Q29, Q30, Q31, Q58 | Missing 5 |
| 2002 | 96 | 96 | 100 | 4 | Q52, Q53, Q58, Q75 | Missing 4 |
| 2003 | 72 | 72 | 100 | 28 | Q27, Q28, Q30, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100 | Missing 28 |
| 2004 | 72 | 72 | 100 | 28 | Q35, Q73, Q75, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100 | Missing 28 |
| 2005 | 71 | 71 | 100 | 29 | Q70, Q73, Q74, Q75, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100 | Missing 29 |
| 2006 | 73 | 73 | 100 | 27 | Q24, Q29, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100 | Missing 27 |
| 2007 | 71 | 71 | 100 | 29 | Q41, Q42, Q44, Q45, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100 | Missing 29 |
| 2008 | 71 | 71 | 100 | 29 | Q68, Q69, Q71, Q72, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100 | Missing 29 |
| 2009 | 74 | 74 | 100 | 26 | Q75, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100 | Missing 26 |
| 2010 | 75 | 75 | 100 | 25 | Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100 | Missing 25 |
| 2011 | 99 | 99 | 100 | 1 | Q1 | Missing 1 |
| 2012 | 97 | 97 | 100 | 3 | Q1, Q96, Q97 | Missing 3 |
| 2013 | 98 | 98 | 100 | 2 | Q1, Q76 | Missing 2 |
| 2014 | 82 | 82 | 100 | 18 | Q72, Q74, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100 | Missing 18 |
| 2015 | 70 | 70 | 100 | 30 | Q5, Q28, Q73, Q74, Q75, Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100 | Missing 30 |
| 2016 | 75 | 75 | 100 | 25 | Q76, Q77, Q78, Q79, Q80, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100 | Missing 25 |
| 2017 | 49 | 49 | 60 | 11 | Q50, Q51, Q52, Q53, Q54, Q55, Q56, Q57, Q58, Q59, Q60 | Missing 11 |
| 2018 | 79 | 79 | 100 | 21 | Q55, Q81, Q82, Q83, Q84, Q85, Q86, Q87, Q88, Q89, Q90, Q91, Q92, Q93, Q94, Q95, Q96, Q97, Q98, Q99, Q100 | Missing 21 |
| 2019 | 108 | 108 | 110 | 2 | Q55, Q56 | Missing 2 |
| 2020 | 58 | 58 | 60 | 2 | Q17, Q18 | Missing 2 |
| 2021 | 57 | 57 | 60 | 3 | Q6, Q42, Q43 | Missing 3 |
| 2022 | 58 | 58 | 60 | 2 | Q41, Q44 | Missing 2 |
