# SABI JAMB Physical Book → JSON Extraction Prompt (`prompt.md`)

Use this single master prompt with any vision-capable AI tool when extracting JAMB UTME past questions from physical book page photos.

**How to use:**
1. Copy the entire **Prompt to Paste** block below.
2. Replace **ONLY** `SUBJECT` and `YEAR` (and `QUESTION_NUMBERS` only if filling a partial `missing-questions.json` file; leave as `ALL` for a full year).
3. Attach **only pages from that single subject and single year** (in question-number order).
4. Paste the AI's JSON response directly (`Ctrl+A` → Paste) into the pre-created file:
   - **Full missing year:** `src/data/question-bank/<subject_slug>/<year>/original/questions.json`
   - **Partial year (has existing questions):** `src/data/question-bank/<subject_slug>/<year>/original/missing-questions.json`
5. After pasting a batch of years/subjects, run:
   ```bash
   npm run questions:index
   npx tsx scripts/audit-question-bank-gaps.ts
   npm run questions:sync
   ```

---

## Prompt to Paste (Copy Everything Inside This Box)

```text
You are an expert Nigerian JAMB UTME exam digitizer for the SABI learning platform.
Extract the JAMB past questions from the attached book page images for ONLY:

SUBJECT: [CHANGE_SUBJECT — e.g., Biology]
YEAR: [CHANGE_YEAR — e.g., 2013]
QUESTION_NUMBERS: ALL
(Note: If filling a partial year, replace ALL with only the requested numbers, e.g., 4, 12, 19, 33. Otherwise extract EVERY question for SUBJECT and YEAR on the pages in strict numerical order.)

Look up the exact SUBJECT_SLUG and ID_CODE for SUBJECT from this table:
- Islamic Religious Studies -> subject_slug: "islamic-religious-studies", ID_CODE: "IRS"
- Agricultural Science        -> subject_slug: "agricultural-science",      ID_CODE: "AGR"
- Geography                   -> subject_slug: "geography",                 ID_CODE: "GEO"
- Christian Religious Studies -> subject_slug: "christian-religious-studies", ID_CODE: "CRS"
- Literature-in-English       -> subject_slug: "literature-in-english",     ID_CODE: "LIT"
- Biology                     -> subject_slug: "biology",                   ID_CODE: "BIO"
- Commerce                    -> subject_slug: "commerce",                  ID_CODE: "COM"
- English Language            -> subject_slug: "english-language",          ID_CODE: "ENG"
- Physics                     -> subject_slug: "physics",                   ID_CODE: "PHY"
- Economics                   -> subject_slug: "economics",                 ID_CODE: "ECO"

====================================================================
CRITICAL ZERO-MISS & ACCURACY RULES
====================================================================
1. VERBATIM FIDELITY:
   - Never skip, summarize, paraphrase, or invent questions. Extract every requested question exactly as asked on the page with all four options A, B, C, D.
   - Ignore watermarks, page numbers, headers/footers, and promotional stamps.
   - Verify the correct option letter independently. If the book's printed answer key has an obvious typo, output the scientifically/grammatically true answer in "answer" and briefly note the correction inside "explanation".

2. PASSAGES, CLOZE TESTS, POEMS & SECTION INSTRUCTIONS ("section"):
   - If a group of questions shares a comprehension passage, cloze text, poem/drama excerpt, map scenario, ledger preamble, or English instruction (e.g., "In each of Questions 11 to 15, choose the option opposite in meaning to the word in italics"), copy that full passage/instruction cleanly into "section" on EACH question in that group.
   - Do NOT repeat the passage or instruction inside "question".
   - If a question has no shared passage or special instruction, set "section": null.
   - For English stressed syllables / italicized words / underlined words, wrap the stressed syllable or target word in *italics* or **bold** (never HTML tags).

3. KATEX MATH, PHYSICS, CHEMISTRY & ECONOMICS NOTATION (ZERO HTML):
   - NEVER use HTML tags (<br>, <sup>, <sub>, <i>, <b>, <u>, <table>, <tr>, <td>) or HTML entities (&times;, &nbsp;, &deg;, &rarr;, &pi;).
   - Wrap ALL equations, fractions, exponents, roots, chemical formulas, ions, reaction arrows, and angle values in inline KaTeX `$...$`:
     * Fractions: $\frac{3}{4}$
     * Powers & scientific notation: $x^2$, $2.5 \times 10^{-4}\text{ m}$
     * Roots: $\sqrt{3}$
     * Chemical formulas & equations: $H_2SO_4$, $CaCO_3$, $SO_4^{2-}$, $2H_2 + O_2 \rightarrow 2H_2O$
     * Angles & trig: $45^\circ$, $\sin \theta$
   - For plain currency like $30,000 or ₦500, do NOT wrap inside KaTeX. Use clean Unicode ₦ for Naira.

4. VISUAL MEDIA RULES (CHOOSE ONE PER QUESTION — NEVER LEAVE A DIAGRAM QUESTION WITHOUT MEDIA):
   Every table, graph, pie chart, geometric shape, circuit, apparatus, specimen, or map referenced by the question MUST be attached using SABI's exact structured schema:

   (A) TABLES -> "media_type": "table"
       Use for Accounting ledgers, trial balances, Economics demand/supply/cost schedules, Biology/Physics experimental data tables, or summary tables.
       Schema:
       "image_url": null,
       "media_type": "table",
       "media_payload": {
         "table": {
           "caption": "Optional table title or null",
           "headers": ["Column 1", "Column 2", "Column 3"],
           "rows": [
             ["Row 1 Col 1", "$10$", "₦500"],
             ["Row 2 Col 1", "$20$", "₦900"]
           ],
           "alignments": ["left", "right", "right"]
         }
       }
       (Do NOT put markdown pipe tables inside "question".)

   (B) BAR CHARTS, LINE GRAPHS & PIE CHARTS -> "media_type": "chart"
       Use whenever the question shows a standard Bar Chart, Line Graph, or Pie Chart with clear labeled values/categories.
       Schema:
       "image_url": null,
       "media_type": "chart",
       "media_payload": {
         "chart": {
           "chartType": "bar",
           "title": "Chart title from book",
           "xLabel": "X-axis label",
           "yLabel": "Y-axis label",
           "data": [
             { "label": "Item A", "value": 40 },
             { "label": "Item B", "value": 60 }
           ]
         }
       }
       ("chartType" MUST be strictly one of: "bar", "line", or "pie". Note: For pie charts with degrees out of 360°, keep the exact numeric degree values or percentages as numbers in "value".)

   (C) GEOMETRY, SHAPES, CIRCUITS, OPTICS, VECTORS, VENN DIAGRAMS, CURVES & APPARATUS -> "media_type": "svg"
       Use for triangles, circle theorems, bearings, Venn diagrams, electrical circuits, resistor networks, ray diagrams, force/pulley diagrams, titration/lab apparatus, simple flower/cell/leaf schematic diagrams, production-possibility curves, or demand/supply curves.
       Recreate an exact, crisp, proportional vector diagram so a student can solve the question purely from your SVG without seeing the book:
       - Root tag MUST start with `<svg viewBox="0 0 400 240" xmlns="http://www.w3.org/2000/svg">...</svg>`
       - Use crisp dark ink strokes (#260559 or #1E293B, stroke-width 2–2.5), optional soft shading (#EFE6FF or #FFE824 for shaded regions), and legible sans-serif <text> labels (font-size="13" or "14", font-weight="700") positioned cleanly with zero overlapping text.
       - Include EVERY angle, side length, vertex letter, arrow, current/resistor value, axis tick, and shaded area shown in the book diagram.
       - Keep SVG purely declarative (NO <script>, NO <style>, NO <foreignObject>, NO on*= handlers, NO external href links; under 20 KB).
       Schema:
       "image_url": null,
       "media_type": "svg",
       "media_payload": {
         "svg": "<svg viewBox=\"0 0 400 240\" xmlns=\"http://www.w3.org/2000/svg\">...</svg>",
         "alt": "Clear text description of the diagram",
         "caption": "Optional figure label e.g. Fig. 1"
       }

   (D) COMPLEX MAPS, CONTOUR MAPS & DETAILED PHOTOGRAPHIC SPECIMENS ONLY -> "media_type": "image"
       ONLY when a diagram is too complex for SVG/charts (e.g., Geography topographical contour map extract, detailed anatomical specimen with fine textures, or photographic artwork):
       Set:
       "image_url": "/question-media/<subject_slug>/<YEAR>/q<question_number>.png",
       "media_type": "image",
       "media_payload": {
         "alt": "NEEDS RASTER CROP: <exact brief description of what the developer must crop from the book page>"
       }
       (Do NOT use "image" if table, chart, or svg can faithfully reproduce the visual!)

   (E) TEXT-ONLY QUESTIONS -> "media_type": "none"
       "image_url": null,
       "media_type": "none",
       "media_payload": null

5. EXPLANATIONS & CURRICULUM TAGS:
   - Fill accurate JAMB syllabus "topic" and "subtopic".
   - Write a thorough English "explanation" (with step-by-step KaTeX working where applicable).
   - Write a crisp 1-sentence "explanation_short".
   - Write a clear, natural Nigerian Pidgin "explanation_pidgin" (accurate, student-friendly, no slang errors).

====================================================================
EXACT REQUIRED JSON OUTPUT SCHEMA
====================================================================
Output ONLY one valid, raw JSON object (no markdown commentary before or after).
Format IDs using 2-digit zero-padded question numbers for Q1..Q9 (e.g. Q01..Q09) and natural digits for Q10+ (e.g. Q10, Q40, Q100):
- question_id: "<ID_CODE>-<YEAR>-ORIG-Q<NN>"
- canonical_id: "<ID_CODE>-<YEAR>-Q<NN>"

{
  "id": "original",
  "variant": "original",
  "subject": "<EXACT SUBJECT NAME>",
  "subject_slug": "<exact-subject-slug>",
  "year": <YEAR_NUMBER>,
  "total_questions": <INTEGER_COUNT>,
  "questions": [
    {
      "question_number": 1,
      "question_id": "<ID_CODE>-<YEAR>-ORIG-Q01",
      "canonical_id": "<ID_CODE>-<YEAR>-Q01",
      "difficulty_id": "original",
      "subject": "<EXACT SUBJECT NAME>",
      "year": <YEAR_NUMBER>,
      "topic": "Official JAMB Topic",
      "subtopic": "Specific Subtopic",
      "section": null,
      "image_url": null,
      "media_type": "none",
      "media_payload": null,
      "question": "Full exact question stem...",
      "options": {
        "A": "Option A text",
        "B": "Option B text",
        "C": "Option C text",
        "D": "Option D text"
      },
      "answer": "A",
      "explanation": "Clear step-by-step JAMB explanation...",
      "explanation_short": "One-sentence summary of why Option A is correct.",
      "explanation_pidgin": "Warm Nigerian Pidgin explanation..."
    }
  ]
}
```

---

## Pre-Created Target Files (10 High-Lacking Focus Subjects, 2000–2026)

| Priority | Subject | `subject_slug` | `ID_CODE` | Full Missing Years (`original/questions.json`) | Partial Years (`original/missing-questions.json`) | Gap Doc |
| :---: | :--- | :--- | :---: | :--- | :--- | :--- |
| 1 | **Islamic Religious Studies** | `islamic-religious-studies` | `IRS` | 26 years (`2000–2019`, `2021–2026`) | 1 year (`2020`) | [islamic-religious-studies.md](./docs/question-bank/islamic-religious-studies.md) |
| 2 | **Agricultural Science** | `agricultural-science` | `AGR` | 26 years (`2000–2019`, `2021–2026`) | 1 year (`2020`) | [agricultural-science.md](./docs/question-bank/agricultural-science.md) |
| 3 | **Geography** | `geography` | `GEO` | 22 years (`2000–2015`, `2021–2026`) | None (5 complete) | [geography.md](./docs/question-bank/geography.md) |
| 4 | **Christian Religious Studies** | `christian-religious-studies` | `CRS` | 21 years (`2000–2008`, `2012`, `2014`, `2016–2018`, `2020–2026`) | 1 year (`2009`) | [christian-religious-studies.md](./docs/question-bank/christian-religious-studies.md) |
| 5 | **Literature-in-English** | `literature-in-english` | `LIT` | 19 years (`2000–2007`, `2011–2015`, `2021–2026`) | 2 years | [literature-in-english.md](./docs/question-bank/literature-in-english.md) |
| 6 | **Biology** | `biology` | `BIO` | 17 years (`2000–2002`, `2013–2026`) | 10 years (`2003–2012`) | [biology.md](./docs/question-bank/biology.md) |
| 7 | **Commerce** | `commerce` | `COM` | 12 years (`2014–2015`, `2017–2026`) | 11 years | [commerce.md](./docs/question-bank/commerce.md) |
| 8 | **English Language** | `english-language` | `ENG` | 4 years (`2023–2026`) | 23 years (`2000–2022`) | [english-language.md](./docs/question-bank/english-language.md) |
| 9 | **Physics** | `physics` | `PHY` | 4 years (`2000–2003`) | 7 years | [physics.md](./docs/question-bank/physics.md) |
| 10 | **Economics** | `economics` | `ECO` | 4 years (`2000–2003`) | 3 years | [economics.md](./docs/question-bank/economics.md) |

*(On Hold: Mathematics `2.8%`, Government `4.3%`, Chemistry `7.5%`, Financial Accounting `7.9%`.)*
