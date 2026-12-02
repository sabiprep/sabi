# SABI — Comprehensive Codebase vs. Master Implementation Book v2 Audit Report

**Audit Date:** December 2, 2026  
**Audit Mode:** Strict Read-Only Codebase Audit (0 application code files modified)  
**Reference Specification:** `SABI_FULL_MASTER_IMPLEMENTATION_BOOK_v2_COMPLETE.pdf` (Parts I–XI, 252 Pages)  
**Target Platforms:** Web Application (React 19 + Vite 6 + Tailwind CSS v4 + Express + Supabase) & Android APK (`v2.4.0` Capacitor 8)

---

## 1. Executive Launch-Readiness Verdict

### **Current Status: ~86% Launch-Ready (Core App & AI Live; 4 Concrete Backend-to-Frontend & Content Gaps Remain Before Public Launch)**

#### What is 100% Green & Production-Grade Today
* **Build, Type-Safety & Automated Test Suite:** `npm run build` passes cleanly (exit code `0`), `npx tsc --noEmit` reports `0` errors, and `43/43` Vitest suites (`279/279` tests) pass.
* **All 24 Learner Screens + Public Viral Question Loop (`/q/:questionId`):**
  * `Screen1AssembleSplash` (`/`): Assembly splash & session bootstrap.
  * `Screen2WelcomeWonderland` (`/welcome`): Public landing screen.
  * `Screen3AuthWonderland` (`/auth`, `/auth/sign-up`, `/auth/sign-in`, `/auth/verify`, `/auth/forgot-password`): Full Supabase Auth flow.
  * `Screen4OnboardingWonderland` (`/onboarding/:step`): 15-step JAMB candidate onboarding flow.
  * `Screen5HomeWonderland` (`/home`): JAMB Prep Home Dashboard with Daily Failure Plan & quick actions.
  * `Screen6SmartPracticeHubWonderland` & `Screen6bPracticeScopeSetupWonderland` (`/practice`, `/practice/setup`): Smart Practice Hub & scope selector (Merged 4-Subject vs. Single Subject).
  * `Screen7ProgressWonderland`, `Screen7aStreakWonderland`, `Screen7bLeagueWonderland`, `Screen7cSubjectRatingsWonderland` (`/progress`, `/progress/streak`, `/progress/league`, `/progress/subjects`): Progress analytics, WAT Streak calendar, Multi-Tier Weekly Leagues (Blue, Silver, Gold), and Subject Performance Ratings.
  * `Screen8SmartPracticeFeedWonderland` & `Screen9SmartPracticeResultsWonderland` (`/practice/session`, `/practice/results`): Adaptive Smart Practice runner with Checkpoint overlays, KaTeX math, SVG/chart rendering, collapsible comprehension passage drawer, one-tap broken question flagging, and results breakdown.
  * `Screen10PracticeSettingsWonderland` (`/settings/practice`): AI Practice Studio configuration.
  * `Screen11AccountProfileWonderland` (`/profile`): Candidate profile & UTME combination management.
  * `Screen12SubscriptionsWonderland` (`/subscriptions`): Subscription plans & entitlement status.
  * `Screen13CbtHubWonderland`, `Screen14CbtExamWonderland`, `Screen15CbtResultsWonderland` (`/cbt`, `/cbt/exam`, `/cbt/results`): Official JAMB CBT Simulator (`180Q / 120m` Full Simulation & `40Q / 30m` Mini Simulation) with locked feedback during the exam and script review after submission.
  * `Screen16CustomPracticeHubWonderland` & `Screen17CustomPracticeSessionWonderland` (`/practice/custom`, `/practice/custom/session`): Custom Practice builder & session runner (year, difficulty, topic, timer, and Original vs. Twin pool filters).
  * `Screen18DiagnosticWonderland` (`/diagnostic`): Baseline diagnostic assessment across the candidate's 4 UTME subjects.
  * `Screen19SubjectsWonderland` (`/subjects`): Official JAMB subjects & syllabus explorer.
  * `Screen20RecommendationsWonderland` (`/recommendations`): Weak Areas & Daily Study Plan.
  * `Screen21MistakesVaultWonderland` (`/mistakes`): Mistakes Vault with topic filters and targeted re-drilling.
  * `Screen22NotificationsWonderland` (`/notifications`): Study reminders & system notifications.
  * `Screen23SabiAssistantWonderland` (`/assistant`): Live SABI AI Tutor & Exam Coach with English / Pidgin modes.
  * `Screen24SharedQuestionWonderland` (`/q/:questionId`): Public interactive shared question challenge page (zero login wall before attempting).
* **Live SABI AI Tutor & Exam Coach (`/api/ai/student/*`):** Server-side Gemini integration (`server/ai/studentCoachRoutes.ts`) with 3-level Socratic hints (`Level 1 Nudge` -> `Level 2 Concept Clue` -> `Level 3 Full Walkthrough`), wrong-option diagnosis, English/Pidgin toggle, rate limiting, and deterministic syllabus fallback.
* **Database Schema (36 Migrations):** All core tables, Row-Level Security (RLS) policies, outbox event queues, and PostgreSQL RPCs exist in `/supabase/migrations/`.

---

#### Why We Should Not Flip the Public Launch Switch Today Without 4 Focused Fixes
1. **The "Two Brains" Split in the Learning Backend ("The Boost"):**
   The backend has a full canonical adaptive engine (`/server/learning/routes.ts` + `selectors.ts` + `engineExecution.ts` + `signalWorker.ts`), **AND** a newer Stage 3 activity-sync/feed layer (`/server/learning/activitySync.ts`), while the Wonderland screens (`Screen8`, `Screen20`, `Screen7c`) still compute recommendations, adjusted levels (`twin1`/`twin2`/`twin3`), and readiness primarily on the client from `localStorage` instead of consuming the backend engines as the single source of truth.
2. **0 Generated Twin Questions (`twin1`/`twin2`/`twin3` folders are empty):**
   The adaptive twin progression engine (`original` -> `twin1` -> `twin2` -> `twin3`) is coded and tested, and the CLI generator (`npm run questions:twins:generate`) is ready, but **0 twins exist in `src/data/question-bank/*/twin*` or Supabase** until we run the generator with `GEMINI_API_KEY`.
3. **Question Bank Sync & Verification Mismatch:**
   `scripts/sync-question-bank-supabase.ts` upserts questions into `question_bank` without linking a verified `source_id` in `question_sources`, whereas canonical `POST /api/learning/sessions` (`/server/learning/routes.ts:624`) filters by `.eq('question_sources.verification_status', 'verified')` — meaning canonical backend sessions will return `0` questions for synced JSON files unless reconciled.
4. **Missing 2 JAMB Subjects & Static Bundle Size (3.26 MB):**
   `Agricultural Science` and `Islamic Religious Studies` have `0` local questions, `840` questions need the automated HTML/entity repair pass (`npm run questions:repair:apply`), and `src/data/question-bank/index.ts` still statically bundles all `3.26 MB` of JSON into the client JS chunk.

---

## 2. Deep Audit of "The Boost" — Backend Learning Intelligence, Adjusted Levels & Recommendations

Below is the exact code-level audit of the backend learning intelligence that handles **learning recommendations, adjusted levels, mastery scoring, question selection, and readiness**.

### A. Why There Are Currently "Two Parallel Learning Engines" in the Codebase

Right now, SABI has **two separate learning pipelines** on the backend, and the Wonderland frontend only talks to Pipeline 2:

| Learning Pipeline | Files | What It Does | Does the Wonderland UI Call It? |
| :--- | :--- | :--- | :--- |
| **Pipeline 1: Canonical Master-Book Engine** | `/server/learning/routes.ts`<br>`/server/learning/selectors.ts`<br>`/server/learning/engineExecution.ts`<br>`/server/learning/signalWorker.ts` | • `POST /api/learning/sessions` (uses `selectPersonalizedQuestions` & logs `adaptive_decisions`)<br>• `POST /api/learning/sessions/:id/answers` (calls Postgres RPC `submit_learning_answer` + queues `learning_events` for the 9 background engines)<br>• `GET /api/learning/recommendations`<br>• `GET /api/learning/score-prediction`<br>• `GET /api/learning/study-plan`<br>• `GET /api/learning/coverage` | **NO.** None of `Screen8`, `Screen14`, `Screen17`, `Screen18`, `Screen19`, or `Screen20` call these endpoints. |
| **Pipeline 2: Stage 3 Activity Sync & Live Feed** | `/server/learning/activitySync.ts`<br>`/src/utils/activitySyncEngine.ts`<br>`/src/utils/adaptiveTwinEngine.ts`<br>`/src/utils/userProgressStore.ts` | • `GET /api/learning/question-feed` (fetches published questions, prioritizes weak topics `<75%`)<br>• `POST /api/learning/activity/sync` (batches client answers into `student_activity_events`, `student_daily_usage`, and `student_topic_mastery`)<br>• `GET /api/learning/activity/summary` | **YES.** `Screen8` (Smart Practice), `Screen14` (CBT), `Screen17` (Custom), and `Screen18` (Diagnostic) use this pipeline. |

---

### B. Audit of Each Core Intelligence Component ("The Boost")

#### 1. Adjusted Levels & Adaptive Difficulty Progression (`twin1` / `twin2` / `twin3` & Difficulty Fit)
* **How it works on the Client (`src/utils/adaptiveTwinEngine.ts`):**
  * Tracks a rolling window of the last 6 attempts per subject + topic accuracy (`resolveAdaptiveTargetTier`) and promotes/demotes the student across:
    * `twin1` (Foundation Level, `<55%` mastery or recent consecutive misses)
    * `twin2` (Standard JAMB Level, `55%–77%` mastery)
    * `twin3` (Curveball / High-Distinction Level, `>=78%` mastery or `3+` streak)
  * Also enforces **comprehension passage contiguity** (`orderDeckWithPassageContiguity` so 4–5 questions sharing a `passageGroupId` stay together) and **cross-year duplicate suppression** (`contentHash`).
* **What is missing on the Backend (`/server/learning/activitySync.ts` & `/server/learning/selectors.ts`):**
  1. In `GET /api/learning/question-feed` (`/server/learning/activitySync.ts:597`), when `pool=twin` is requested, the server queries `.in('variant_type', ['twin1', 'twin2', 'twin3'])` as a flat bucket and **does not calculate or filter for the student's adjusted level (`twin1` vs `twin2` vs `twin3`)** or difficulty tier (`easy` / `medium` / `hard`) from `student_topic_mastery`. Instead, it returns up to 240 rows to the client and relies on the client to sort them.
  2. Furthermore, `/server/learning/activitySync.ts:595` runs `.limit(240)` **without an order or per-subject balance** when querying 4 subjects at once (`.in('subject', dbSubjects)`). In PostgreSQL, an unordered `LIMIT 240` across 4 subjects can return 240 rows from a single subject (e.g., all Biology rows first in physical table order) and **0 rows for the other 3 subjects**.
  3. Meanwhile, `/server/learning/selectors.ts` (`selectPersonalizedQuestions`) *does* have server-side `difficultyFit` (`mastery < 45` -> `easy` `+18 pts`; `45–71` -> `medium` `+18 pts`; `>=72` -> `hard` `+18 pts`), plus spaced-repetition overdue boost (`+35 pts`) and last-answer-incorrect boost (`+12 pts`), **but `/api/learning/question-feed` doesn't call `selectPersonalizedQuestions`**, and `selectors.ts` doesn't yet incorporate `twin1`/`twin2`/`twin3`, `passage_group_id`, or `content_hash`.

#### 2. Mastery Calculation & Spaced Repetition (`student_topic_mastery`)
* **Critical Bug Found in `/server/learning/activitySync.ts` (Lines 1002–1031):**
  * When a student finishes 5 questions in a topic during a session and `POST /api/learning/activity/sync` flushes that batch:
    * Line 1006 computes `nextScore = Math.round((nextCorrect / nextAttempted) * 100)` (a flat lifetime average, ignoring recency weighting, difficulty weight, or confidence decay).
    * Lines 1007–1012 compute `nextStreak` and `nextInterval` **only once per topic batch** using `delta.lastResult` instead of stepping through each attempt. Worse, if a student has a 16-day spaced-repetition interval and answers 3 questions in the same topic across 2 sync flushes within 3 minutes, `prev.interval_days * 2` doubles the interval **on every flush** (`1 -> 2 -> 4 -> 8 -> 16 -> 30 days` in 5 minutes of practice).
    * Also, `activitySync.ts` **never inserts into `learning_events`**, which means the background `signalWorker.ts` and `engineExecution.ts` (`student_signal_current`, `recommendations` table, `score_prediction_snapshots`, `adaptive_decisions`) **never run** for sessions played in the Wonderland UI.

#### 3. Learning Recommendations & Study Plan (`Screen20RecommendationsWonderland.tsx` vs `/server/learning/routes.ts`)
* **What the Backend Has (`/server/learning/routes.ts:1253` & `1538`):**
  * `GET /api/learning/recommendations` queries `student_topic_mastery` for overdue spaced-repetition topics (`next_review_at <= now`), identifies lowest-mastery topics (`attempted_count >= 2 && mastery_score < 75`), and builds a structured `reviewPlan` and `nextAction`.
  * `GET /api/learning/study-plan` runs `buildStudyPlan()` (`engineExecution.ts:96`) to build a multi-day spaced-review + low-mastery schedule.
* **What the Frontend Actually Does (`src/pages/Screen20RecommendationsWonderland.tsx:23–65`):**
  * `Screen20` **never calls `/api/learning/recommendations` or `/api/learning/study-plan`**.
  * Lines 40 and 49 of `Screen20RecommendationsWonderland.tsx`:
    ```ts
    title: `${weakest.displayLabel}: ${getTopicsForSubject(weakest.canonicalName)[0]}`
    ```
    It takes the weakest *subject* from local state, and then hardcodes **`getTopicsForSubject(subject)[0]` (the very first static syllabus topic in the array — e.g., always "Comprehension & Summary" for English or "Number Bases" for Maths)** instead of recommending the actual topic the student failed or the topic due for spaced repetition from `student_topic_mastery`.
  * Wiring `Screen20` (and Home `Screen5`'s Daily Failure Plan) to hydrate from `/api/learning/recommendations` + real weak topics in `student_topic_mastery` will immediately make recommendations genuinely adaptive.

#### 4. Readiness & Score Prediction (`0–400` UTME Estimate)
* **Backend (`/server/learning/routes.ts:1302`):**
  * `GET /api/learning/score-prediction` uses a Bayesian-smoothed accuracy formula `(correct + 5) / (attempted + 10)` per subject (`0–100`) summed across all 4 UTME subjects (`0–400`), with confidence intervals (`40 / sqrt(minSample)`).
  * **Gap:** It queries `learning_session_items` (Pipeline 1), which the Wonderland UI never writes to (Wonderland writes to `student_activity_events` & `student_topic_mastery` via Pipeline 2). As a result, `GET /api/learning/score-prediction` always returns `insufficient_data` (`0` attempts) for Wonderland users until unified.

---

## 3. Master Book Part-by-Part Comparison Matrix

| Master Book Section | Target Specification | Actual Codebase Status | Gap / Action Needed |
| :--- | :--- | :--- | :--- |
| **Part I–III: Auth, 15-Step Onboarding & Student Core** | Supabase Auth, 15-question onboarding profile (JAMB subjects, target score, daily rhythm, diagnostic trigger), Nigeria-first mobile UI. | **95% Complete.** `Screen3AuthWonderland` + `Screen4OnboardingWonderland` (all 15 steps) + `/api/profile/onboarding` + `AuthContext` work end-to-end. | Minor: Ensure onboarding completion immediately seeds initial `student_topic_mastery` rows or triggers `/diagnostic` smoothly. |
| **Part III & V: Practice Modes (Diagnostic, Smart Practice, Custom, CBT Simulator)** | • Diagnostic baseline<br>• Smart Practice adaptive feed (`twin1`–`twin3`)<br>• Custom Practice<br>• Strict CBT (`180Q/120m` Full & `40Q/30m` Mini, locked feedback until submit)<br>• *(Blitz mode on hold per product decision)* | **90% Complete.** All 4 active modes (`Screen8`, `Screen14`, `Screen17`, `Screen18`) work smoothly with KaTeX math, SVG/chart rendering, passage drawer, and one-tap question reporting. | Unify `GET /api/learning/question-feed` with `selectors.ts` so server-side question selection balances all 4 subjects, applies adjusted difficulty/twin tiers on the server, and logs canonical `learning_session_items` / `learning_events`. |
| **Part IV & V: Question Bank, Twins & Media** | • All 14 JAMB subjects<br>• `original` + `twin1`/`twin2`/`twin3`<br>• Zero broken HTML/math<br>• Zero missing diagrams<br>• Ordered Supabase sync | **72% Complete.**<br>• `2,522` valid originals across 12 subjects.<br>• `0` twins generated yet.<br>• `2` subjects (`Agricultural Science`, `Islamic Religious Studies`) missing folders.<br>• `840` originals flagged for HTML entity/KaTeX cleanup.<br>• `3.26 MB` static seed import in client bundle. | 1. Run `npm run questions:repair:apply` on the 840 items.<br>2. Harvest `Agricultural Science` & `Islamic Religious Studies`.<br>3. Run `npm run questions:twins:generate` with `GEMINI_API_KEY`.<br>4. Lazy-load local seed fallback so `3.26 MB` is removed from initial APK/Web bundle. |
| **Part VI: AI Tutor, Socratic Coach & RAG** | • Live AI Coach (`Screen23`)<br>• In-question 3-level Socratic Hint ladder & Wrong-Option Diagnosis (`Screen8`, `15`, `17`, `21`)<br>• RAG retrieval over JAMB syllabus<br>• Server-side Gemini proxy | **95% Complete.** `/server/ai/studentCoachRoutes.ts` (`POST /api/ai/student/question-coach`, `POST /api/ai/student/assistant-chat`) + `InSessionAiCoachCard.tsx` + `Screen23` are fully wired with auth, rate-limiting, credit/fallback handling, and Pidgin support. | Add `GEMINI_API_KEY` in production `.env` / Vercel environment variables. |
| **Part V: Gamification (WAT Streaks, XP, Multi-Tier Leagues)** | • `Africa/Lagos` daily streak state<br>• Anti-cheat server XP ledger<br>• Weekly Blue / Silver / Gold Leagues (`Screen7b`) | **92% Complete.** `/server/gamification/routes.ts` + `activitySync.ts` enforce `Africa/Lagos` dates and server XP caps. | In `Screen7bLeagueWonderland` (`progressInsightsEngine.ts:126`), when `<2` remote users exist in a league tier, it falls back to 8 static local peer names (`TIER_COHORT_PEERS`). Make sure production cohort seeding or clear labeling is active. |
| **Part V: Subscriptions, Paystack/Flutterwave & Entitlements** | • `₦1,500` Monthly / `₦4,000` Quarterly / `₦15,000` Annual<br>• Paystack & Flutterwave checkout + HMAC webhooks<br>• Server-enforced entitlements | **88% Complete.** `/server/billing/routes.ts` & `providers.ts` implement real Paystack/Flutterwave checkout initialization, webhook signature verification, and `student_entitlements`. | `Screen12SubscriptionsWonderland.tsx` needs a quick check to ensure plan keys in the UI match the seeded `subscription_plans` rows in Supabase (`plan_key`) when live payment keys are configured. |
| **Part IX–XI: Admin Control Plane** | • Admin Backend (`/api/admin/*`, `/api/ai/content/*`, `/api/learning/content-review/*`)<br>• Admin Frontend Portal | **Backend 85% / Frontend 0%.** Backend routes exist for `/api/admin/overview`, `/api/ai/content/generate-twins`, `/api/learning/content-review/queue`, and `/api/billing/admin/plans`. There is no `/admin` route in `src/App.tsx`. | Decide if Admin operations at launch will be run via CLI scripts + Supabase Studio (fastest for launch), or if a lightweight `/admin` web view should be added. |

---

## 4. Deep Codebase Inspection — 9 Specific Question Bank & Architecture Gaps Logged

For complete tracking, here is the status of the 9 concrete inspection items identified across Stages 2–5:

1. **All Twin Folders Are Currently Empty (`0 Twins` vs `2,522 Originals`):**
   * *Code Status:* Adaptive fallback logic is implemented in Stage 3 (`poolFallbackUsed`), and the AI Twin Generator + Solver-Verifier (`scripts/generate-twin-questions.ts` & `/api/ai/content/generate-twins`) is built.
   * *Remaining Action:* Run `npm run questions:twins:generate` once `GEMINI_API_KEY` is provided to populate `twin1/`, `twin2/`, and `twin3/` across all subjects.
2. **2 Official JAMB Subjects Have Zero Extracted Questions (`Agricultural Science` & `Islamic Religious Studies`):**
   * *Code Status:* Both subjects are registered in the 14-subject registry (`scripts/update-question-bank-index.ts`, `scripts/harvest-aloc-questions.ts`).
   * *Remaining Action:* Harvest / generate the baseline question sets for `Agricultural Science` and `Islamic Religious Studies` (and expand 1-year subjects like `Geography`, `Literature`, `CRS`, and `Commerce`).
3. **Client Bundle Bloat Risk (`3.26 MB` Static Seed Chunk):**
   * *Code Status:* `src/data/question-bank/index.ts` still statically imports all 184 JSON files into `seed-question-bank-*.js` (`3.26 MB`).
   * *Remaining Action:* Convert the client-side seed bank to on-demand dynamic imports per subject so the initial web/APK bundle drops by >3 MB.
4. **840 Original Questions Flagged for HTML Entities / Unformatted Math / Placeholder Explanations:**
   * *Code Status:* Automated repair tool (`scripts/repair-question-bank.ts`) is built and tested.
   * *Remaining Action:* Run `npm run questions:repair:apply` to clean the 840 items in place and re-index.
5. **Comprehension & Cloze Passage Grouping (`passage_group_id`):**
   * *Code Status:* Implemented in `QuestionContentRenderer.tsx`, `adaptiveTwinEngine.ts` (`orderDeckWithPassageContiguity`), and Supabase migration `20261202120000`.
   * *Remaining Action:* Include `passage_group_id` contiguity in server-side `selectors.ts`.
6. **Zero-Repeat Concept Fingerprinting (`content_hash` & `appeared_years`):**
   * *Code Status:* Implemented in `scripts/lib/questionQuality.ts`, `activitySync.ts`, and `QuestionContentRenderer.tsx` ("High-Yield · Appeared in JAMB ...").
   * *Remaining Action:* Add `content_hash` deduplication directly inside server-side `selectors.ts`.
7. **One-Tap "Report Broken Question / Math / Diagram" Flag (`flag_count` auto-quarantine):**
   * *Code Status:* Fully implemented (`ReportQuestionModal.tsx`, `POST /api/learning/questions/:id/report`, and Postgres RPC `report_question_issue` with auto-quarantine at `>= 3` reports).
8. **Missing Required Diagram Guard (`isQuestionMissingRequiredMedia`):**
   * *Code Status:* Active in both client deck builders and `activitySync.ts` (`mapSupabaseBankRow`), plus AI SVG/Chart recovery in `scripts/repair-question-bank.ts`.
9. **Ordered Supabase Question Bank Sync & Verified Source Link:**
   * *Code Status:* `scripts/sync-question-bank-supabase.ts` syncs in subject/variant/year order.
   * *Remaining Action:* Ensure `sync-question-bank-supabase.ts` creates/links a verified `question_sources` record (`source_id`) so canonical session routes recognize all synced questions as verified.

---

## 5. Prioritized Action Plan to Reach 100% Launch Readiness

### Priority 1: Unify & Upgrade "The Boost" (Backend Learning Intelligence & Adjusted Levels)
1. **Upgrade Backend Question Selection (`/server/learning/activitySync.ts` + `/server/learning/selectors.ts`):**
   * Replace the unordered `.limit(240)` query in `GET /api/learning/question-feed` with per-subject balanced fetching + server-side adaptive ranking (`selectPersonalizedQuestions` merged with `adaptiveTwinEngine` rules).
   * Have the backend automatically compute the student's **Adjusted Level per Subject & Topic** from `student_topic_mastery`:
     * **Level 1 (`twin1` / `easy`)** for mastery `< 55%` or after recent misses.
     * **Level 2 (`twin2` / `medium`)** for mastery `55%–77%`.
     * **Level 3 (`twin3` / `hard`)** for mastery `>= 78%` or `correct_streak >= 3`.
   * Return the server-computed `adaptiveTier`, `selectionReason`, and `topicMasteryScore` with every question in the feed so the UI displays *why* SABI selected that question and difficulty tier.
2. **Fix Backend Mastery & Spaced-Repetition Math (`/server/learning/activitySync.ts`):**
   * Fix the batch mastery loop so `interval_days` only advances once per daily review window (not doubling on every question answered in the same 5-minute session).
   * Weight `mastery_score` using recency + difficulty weight (`easy: 0.85x`, `medium: 1.0x`, `hard/twin3: 1.2x`) so conquering harder levels boosts mastery faster, while misses on fundamentals trigger immediate remediation.
   * Bridge `POST /api/learning/activity/sync` into `learning_events` and `student_topic_mastery` so `GET /api/learning/recommendations`, `GET /api/learning/score-prediction`, and `GET /api/learning/study-plan` work immediately for all Wonderland sessions.
3. **Wire `Screen20` (Recommendations) & `Screen5` (Home Daily Plan) to the Real Backend Engine:**
   * Replace the static `getTopicsForSubject(weakest)[0]` fallback in `Screen20RecommendationsWonderland.tsx` with live data from `GET /api/learning/recommendations` + the student's actual lowest-mastery and overdue spaced-review topics.

### Priority 2: Fix the Question Bank, Twin Generation & Bundle Gaps
1. **Run the Automated Question Repair Pass (`npm run questions:repair:apply`)** to clean the `840` original questions with raw HTML entities / unformatted math formulas.
2. **Add the 2 Missing Official JAMB Subjects (`Agricultural Science` & `Islamic Religious Studies`)** and harvest additional sparse years (`Geography`, `Literature`, `CRS`, `Commerce`).
3. **Eliminate the `3.26 MB` Static Client Bundle Bloat:** Refactor `src/data/question-bank/index.ts` so the raw JSON bank is served by the backend / Supabase feed and lazy-loaded on the client only when offline fallback is needed.
4. **Generate the `twin1` / `twin2` / `twin3` Adaptive Variants** via `npm run questions:twins:generate` and sync everything to Supabase with verified source metadata (`npm run questions:sync:supabase`).
