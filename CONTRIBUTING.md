# Contributing to SABI

Thank you for contributing to **SABI**, the JAMB UTME CBT & Adaptive Learning Platform (`ng.sabi.jambcbt`). This document outlines our local development setup, database migration rules, multi-provider AI architecture, security baselines, and verification checklist.

---

## 1. Local Development Environment

### Prerequisites
- **Node.js**: v22 LTS (`node -v`)
- **npm**: v10+
- **PostgreSQL 17** (optional locally; automatically provisioned in `.github/workflows/backend-ci.yml`)
- **Java 21 & Android SDK 36** (only required when compiling native Android APK/AAB artifacts)

### Setup
1. Copy `.env.example` to `.env` and populate `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`.
2. Add at least one AI provider key (`GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY`) to test live AI Tutor & Content Studio routes.
3. Install dependencies and start the server:
   ```bash
   npm ci
   npm run dev
   ```

---

## 2. Database Migration Rules (`supabase/migrations/`)

1. **Append-Only Timestamped Files**: All schema, RLS policy, index, and RPC updates must be added as a new `YYYYMMDDHHMMSS_<descriptive_name>.sql` file in `supabase/migrations/`. Never edit or delete historical migrations that have already been applied to production.
2. **Idempotent SQL**: Use `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `DROP POLICY IF EXISTS`, and `CREATE OR REPLACE FUNCTION` so every migration can be replayed safely.
3. **Row Level Security (RLS) & Function ACLs**:
   - Every table in `public` must have `ALTER TABLE public.<table_name> ENABLE ROW LEVEL SECURITY;` and `REVOKE ALL ON TABLE public.<table_name> FROM anon, authenticated;` followed by explicit `GRANT` statements.
   - Use `(select auth.uid()) = user_id` in RLS policies for PostgreSQL InitPlan performance.
   - Any `SECURITY DEFINER` function must pin `SET search_path = public, pg_temp` and explicitly `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION ... TO service_role;`.
4. **Foreign Key Supporting Indexes**: Every foreign key constraint must have a covering index on its referencing column(s). This is enforced in CI by `supabase/tests/foreign_key_index_assertions.sql`.
5. **Catalog Registration**: Whenever you add a migration file, add it to:
   - `supabase/migrations/README.md`
   - `.github/workflows/backend-ci.yml`

---

## 3. API & Multi-Provider AI Guidelines

- **Strict Request Validation**: Validate every request body using `z.strictObject(...)` via `validateBody(...)` middleware (`server/validation/schemas.ts`).
- **Multi-Provider AI Gateway**: Route all AI features through `server/ai/gateway.ts` (`executeAITask`) or `server/ai/geminiClient.ts` (`generateStructuredJson` / `generateMultiProviderText`) and validate responses with `validateAIOutput()` (`server/ai/outputGuard.ts`). Never hardcode a single provider or leak internal provider errors to clients.
- **Exam Integrity**: Any AI Tutor or Explanation endpoint (`/api/ai/*`, `/api/explain`, `/api/chat`) must block active JAMB CBT mock exam sessions (`hasActiveServerCbtSession`) and verify question answers from `question_bank` when an authoritative question record exists.
- **Africa/Lagos (WAT) Timezone**: All daily study streaks, School-System XP Ledger caps, and daily usage rollups (`student_daily_usage`) operate in `Africa/Lagos` (`UTC+1`).

---

## 4. Pre-PR Verification Checklist

Before opening or merging a pull request into `main`, run the full verification suite and confirm zero errors:

```bash
npm run lint                 # TypeScript type-check (tsc --noEmit)
npx vitest run               # Full unit & integration test suite
npm run build                # Production SPA + dist/server.cjs API bundle
npm run android:sync         # Sync production web assets into Android Capacitor project
npm run android:play:check   # 12/12 Google Play Store compliance & security checks
```
