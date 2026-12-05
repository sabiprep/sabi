-- =============================================================================
-- SABI Phase A: Database Hardening — Supporting Foreign Key Index on shared_question_links
-- =============================================================================
-- `public.shared_question_links(shared_by_user_id)` references `auth.users(id) ON DELETE SET NULL`.
-- Without an index on `shared_by_user_id`, deleting a user in `auth.users` forces a sequential
-- scan across `public.shared_question_links`. This migration adds the supporting B-tree index.

CREATE INDEX IF NOT EXISTS idx_shared_question_links_shared_by_user
  ON public.shared_question_links (shared_by_user_id)
  WHERE shared_by_user_id IS NOT NULL;
