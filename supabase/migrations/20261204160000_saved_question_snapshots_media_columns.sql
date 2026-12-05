-- =============================================================================
-- SABI Stage 1 — Saved Question Snapshots & Shared Links Media / Passage Columns
-- Adds passage/section, image_url, media_type, media_payload, and variant columns
-- so original questions, pre-verified twins (twin1/twin2/twin3), and live SABI AI
-- drill questions preserve 100% of their rich content when saved to the Vault.
-- =============================================================================

alter table public.saved_question_snapshots
  add column if not exists section text,
  add column if not exists image_url text,
  add column if not exists media_type text not null default 'none',
  add column if not exists media_payload jsonb,
  add column if not exists variant text not null default 'original';

alter table public.shared_question_links
  add column if not exists section text,
  add column if not exists image_url text,
  add column if not exists media_type text not null default 'none',
  add column if not exists media_payload jsonb,
  add column if not exists variant text not null default 'original';
