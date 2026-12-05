# SABI — JAMB UTME CBT & Adaptive Learning Platform

JAMB CBT & adaptive learning platform built with a React 19 + Vite SPA, Express API (`server.ts`), Capacitor 8 Android APK/AAB (`ng.sabi.jambcbt`), and Supabase (PostgreSQL 17 + Auth + RLS), deployed to Vercel as a static frontend plus a serverless API function (`api/index.ts`).

## Run & Verify Locally

```bash
npm ci
npm run dev                  # SPA + API on http://localhost:3000
npm run lint                 # tsc --noEmit
npm test                     # vitest run (all backend & frontend suites)
npm run build                # dist/ (SPA) + dist/server.cjs (API bundle)
npm run android:sync         # Build web assets & sync Capacitor Android project
npm run android:play:check   # 12-point Google Play release readiness audit
```

## Required Environment Variables

Local development and production deployments use the variables documented in [`.env.example`](.env.example):

- **Supabase Core (Server-Only)**: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- **Supabase Public (Client Build)**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
- **Multi-Provider AI Gateway (Server-Only)**:
  - Configure one or more of `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `OPENAI_API_KEY`, and `ANTHROPIC_API_KEY`.
  - Use `SABI_AI_PROVIDER_ORDER=gemini,deepseek,openai,anthropic` to control primary and failover provider routing across all AI Tutor, Sabi Assistant, and Content Studio routes.
- **Internal Worker Secrets (Server-Only)**:
  - `SIGNAL_WORKER_SECRET` / `SABI_INTERNAL_JOB_TOKEN` for `POST /api/internal/dispatch-signals`
  - `NOTIFICATION_WORKER_SECRET` for `POST /api/notifications/dispatch`

## Key Documentation & Reference Index

| Topic | Document |
| --- | --- |
| **Go-Live Checklist (Supabase + Vercel + Live Verification)** | [`docs/PHASE0-GO-LIVE.md`](docs/PHASE0-GO-LIVE.md) |
| **Canonical Database Migration Catalog (42 SQL Migrations)** | [`supabase/migrations/README.md`](supabase/migrations/README.md) |
| **OpenAPI 3.1 API Contract Snapshot** | [`docs/openapi.json`](docs/openapi.json) |
| **Contributor & Engineering Workflow Guide** | [`CONTRIBUTING.md`](CONTRIBUTING.md) |
| **Android APK & Google Play AAB Build Guide** | [`ANDROID_APK_BUILD_GUIDE.md`](ANDROID_APK_BUILD_GUIDE.md) |
| **Phase 0 Security Model & RLS Reference** | [`docs/security-phase0.md`](docs/security-phase0.md) |
| **Supabase Read-Only Security Audit Query** | [`supabase/verify_phase0.sql`](supabase/verify_phase0.sql) |

## Database Migrations & CI Verification

All 42 database migrations live in [`supabase/migrations/`](supabase/migrations/README.md) with canonical `YYYYMMDDHHMMSS_*.sql` timestamps. On every push and pull request to `main`, [`.github/workflows/backend-ci.yml`](.github/workflows/backend-ci.yml) provisions a disposable **PostgreSQL 17** service container, replays all 42 migrations in chronological order, runs the SQL assertion suites (`supabase/tests/*.sql`), and verifies that every foreign key has a supporting index.

## Branching & Release Model

`main` is the single release branch. CI runs on pushes to `main` and pull requests targeting `main`, and Vercel deploys directly from `main`. Keep feature branches short-lived and merge via pull request after `npm run lint`, `npm test`, `npm run build`, and `Backend CI` pass.
