# Supabase Migration History and Production Catalog

## Canonical Timestamped Migration Ledger (48 Migrations)

Every schema, RLS, index, and RPC change is captured as an idempotent timestamped migration in `supabase/migrations/` and verified against disposable PostgreSQL 17 in `.github/workflows/backend-ci.yml`:

| # | Version | Migration File | Purpose |
| --- | --- | --- | --- |
| 1 | `20261105140638` | `20261105140638_create_question_bank.sql` | Core `question_bank` schema and indexes |
| 2 | `20261106185031` | `20261106185031_profile_privilege_hardening.sql` | Least-privilege grants on `profiles` |
| 3 | `20261106185050` | `20261106185050_phase1_foundation.sql` | Phase 1 owner-only RLS policies and `session_user` guard |
| 4 | `20261106185843` | `20261106185843_profile_public_acl_hardening.sql` | Remove inherited `PUBLIC` privileges on `profiles` |
| 5 | `20261107091631` | `20261107091631_phase1_3_catalog_acl_hardening.sql` | Catalog ACL and function privilege hardening |
| 6 | `20261107091641` | `20261107091641_phase1_4_syllabus_taxonomy_foundation.sql` | Official JAMB subject, syllabus version, topic, and subtopic taxonomy |
| 7 | `20261107094659` | `20261107094659_phase1_5_profiles_select_rls_initplan.sql` | InitPlan `(select auth.uid())` optimization on `profiles` RLS |
| 8 | `20261107202019` | `20261107202019_core_learning_attempts_and_mastery.sql` | `learning_sessions`, `learning_session_items`, and `student_topic_mastery` |
| 9 | `20261107202140` | `20261107202140_learning_data_read_policies.sql` | Authenticated student read policies on learning and mastery tables |
| 10 | `20261107202321` | `20261107202321_support_full_utme_cbt_sessions.sql` | Multi-subject 180-question UTME CBT session constraints |
| 11 | `20261108080305` | `20261108080305_phase2_adaptive_learning.sql` | Adaptive SM-2 spaced repetition columns and `submit_learning_answer` RPC |
| 12 | `20261108080415` | `20261108080415_phase2_atomic_mastery_upsert.sql` | Atomic `ON CONFLICT` mastery upsert inside `submit_learning_answer` |
| 13 | `20261108111318` | `20261108111318_phase1_5_intelligence_data_layer.sql` | Academic profiles, goals, preferences, consent history, telemetry, and engine registry |
| 14 | `20261108111356` | `20261108111356_phase1_6_universal_signal_layer.sql` | Universal signal registry, observations, engine contracts, and `signal_processing_outbox` |
| 15 | `20261108154532` | `20261108154532_adaptive_question_bank_foundation_v1.sql` | Question calibration stats, concept tags, and distractors |
| 16 | `20261108154655` | `20261108154655_adaptive_question_bank_fk_indexes_v1.sql` | Supporting foreign-key indexes for question intelligence tables |
| 17 | `20261108154801` | `20261108154801_capture_learning_question_attempts_v1.sql` | Question attempt capture and calibration rollups |
| 18 | `20261108171326` | `20261108171326_backend_service_foundations.sql` | Subscriptions, entitlements, payments, AI usage/credits, notifications, XP ledger, and streak state |
| 19 | `20261108171333` | `20261108171333_notification_worker.sql` | Notification queue worker claiming (`claim_notification_jobs`) and in-app notifications |
| 20 | `20261108173139` | `20261108173139_official_jamb_syllabus_ingestion_v1.sql` | Official JAMB syllabus ingestion and objective taxonomy |
| 21 | `20261108203403` | `20261108203403_harden_question_attempt_capture_v2.sql` | Idempotency and sequence hardening for question attempt capture |
| 22 | `20261109233858` | `20261109233858_ai_engine_controls.sql` | AI budget reservation (`reserve_ai_budget`), daily limits, and provider controls |
| 23 | `20261110070908` | `20261110070908_sabi_command_admin_rbac.sql` | Delegated admin RBAC (`admin_role_assignments`) and audit logs |
| 24 | `20261110145846` | `20261110145846_daily_study_streak_engine.sql` | Timezone-aware daily study streak RPC (`record_student_daily_study_activity`) |
| 25 | `20261110150131` | `20261110150131_activate_study_plan_and_learning_analytics_engines.sql` | Activate `study-plan-engine` and `learning-analytics-engine` in `engine_registry` |
| 26 | `20261110150316` | `20261110150316_activate_ai_tutor_context_engine.sql` | Activate `ai-tutor-engine` and signal subscriptions |
| 27 | `20261110170000` | `20261110170000_candidate_onboarding_v3.sql` | Publish 15-question candidate onboarding v3 schema |
| 28 | `20261110210000` | `20261110210000_foreign_key_supporting_indexes.sql` | Comprehensive foreign-key supporting indexes across all relational tables |
| 29 | `20261119014729` | `20261119014729_restore_auth_user_profile_trigger.sql` | Restore `on_auth_user_created` profile auto-provisioning trigger |
| 30 | `20261119014838` | `20261119014838_align_profiles_auth_foreign_key.sql` | Align `profiles.id` foreign key with `auth.users(id) ON DELETE CASCADE` |
| 31 | `20261125120000` | `20261125120000_student_league_standings.sql` | Weekly student league standings table and RLS |
| 32 | `20261127080000` | `20261127080000_saved_question_snapshots.sql` | Saved question snapshots (`saved_question_snapshots`) for offline vault sync |
| 33 | `20261127090000` | `20261127090000_stage2_auth_rls_and_session_hardening.sql` | Stage 2 auth, profile RLS, and session hardening |
| 34 | `20261127100000` | `20261127100000_shared_question_links.sql` | Public shared question links (`shared_question_links`) |
| 35 | `20261127110000` | `20261127110000_stage3_activity_usage_and_sync.sql` | Authoritative `student_activity_events` and WAT `student_daily_usage` |
| 36 | `20261202120000` | `20261202120000_question_bank_v2_twins_media_and_reports.sql` | Question Bank v2 twin questions, diagram/audio media columns, and `question_reports` |
| 37 | `20261203120000` | `20261203120000_stage_d_sm2_and_boost_alignment.sql` | SM-2 immediate incorrect-answer review and 90-day JAMB cycle cap |
| 38 | `20261204160000` | `20261204160000_saved_question_snapshots_media_columns.sql` | Add diagram/image/audio media columns to `saved_question_snapshots` |
| 39 | `20261205100000` | `20261205100000_stage4_school_xp_and_leagues.sql` | Stage 4 School-System XP Ledger event types (`daily_login`, `study_heartbeat`) and league consistency columns |
| 40 | `20261205120000` | `20261205120000_stage5_five_tier_performance_league.sql` | Stage 5 5-Tier performance-weighted league standings (`novice`, `challenger`, `contender`, `master`, `legend`) |
| 41 | `20261205140000` | `20261205140000_phase_a_shared_links_fk_index.sql` | Phase A supporting foreign-key index on `shared_question_links(shared_by_user_id)` |
| 42 | `20261205160000` | `20261205160000_phase_c_atomic_activity_sync_rpc.sql` | Phase C transactional `sync_student_activity_batch` RPC |
| 43 | `20261207120000` | `20261207120000_stage2_assistant_and_study_vault_sync.sql` | Stage 2 cloud sync tables (`assistant_conversations`, `assistant_messages`, `user_study_vault_state`) with RLS and indexes |
| 44 | `20261207140000` | `20261207140000_stage3_learning_consolidation_and_feed_rpc.sql` | Stage 3 unified evidence indexes and scalable `fetch_unseen_question_feed` RPC |
| 45 | `20261207160000` | `20261207160000_stage4_billing_catalog_and_verification.sql` | Stage 4 active billing catalog (entitlements, subscription plans, AI credit packs, task pricing) and verification indexes |
| 46 | `20261207180000` | `20261207180000_stage5_notifications_templates_and_deletion_safety.sql` | Stage 5 active notification templates and `payment_transactions` `ON DELETE SET NULL` account deletion safety |
| 47 | `20261212100000` | `20261212100000_stage3_league_season_standings.sql` | Stage 3 indexed `league_season_standings`, inactivity decay/demotion RPC, and event `variant`/`difficulty` persistence |
| 48 | `20261216100000` | `20261216100000_stage6_persistent_rate_limits_and_security.sql` | Stage 6 persistent `api_rate_limits` table and atomic `consume_api_rate_limit` RPC |

The Phase 0 security reference is preserved at `supabase/reference/phase0_security.sql`.

## Seeds & Verification

- **Engine Registry**: `supabase/seeds/phase1_5_engine_registry.sql` (10 engine records).
- **Legacy Question Provenance**: `supabase/seeds/legacy_question_provenance_backfill.sql`.
- **2026 JAMB Subject Catalogue**: `supabase/seeds/2026_jamb_subject_catalogue.sql` (25 subjects).
- **Signal Registry**: `supabase/seeds/phase1_6_signal_registry.sql` (13 signal definitions and 9 versioned engine contracts).
- **QA Personas (CI only)**: `supabase/seeds/simulation_personas.sql`.

All 48 migrations above are replayed in order and verified against PostgreSQL 17 in `.github/workflows/backend-ci.yml`.
