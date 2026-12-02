-- Stage 2: Question Bank v2 (3-Tier Twins, Rich Media/Passages, Concept Fingerprinting & Broken-Question Reporting)
-- Safe, additive, idempotent migration designed for existing production Supabase deployments.

BEGIN;

-- 1. Extend public.question_bank with structured folder hierarchy, twin lineage, rich media, passage grouping, and fingerprinting
ALTER TABLE public.question_bank
  ADD COLUMN IF NOT EXISTS subject_slug TEXT,
  ADD COLUMN IF NOT EXISTS variant_type TEXT NOT NULL DEFAULT 'original',
  ADD COLUMN IF NOT EXISTS parent_question_id TEXT,
  ADD COLUMN IF NOT EXISTS section TEXT,
  ADD COLUMN IF NOT EXISTS passage_group_id TEXT,
  ADD COLUMN IF NOT EXISTS image_url TEXT,
  ADD COLUMN IF NOT EXISTS media_type TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS media_payload JSONB,
  ADD COLUMN IF NOT EXISTS explanation_pidgin TEXT,
  ADD COLUMN IF NOT EXISTS content_hash TEXT,
  ADD COLUMN IF NOT EXISTS appeared_years INTEGER[] NOT NULL DEFAULT '{}'::INTEGER[],
  ADD COLUMN IF NOT EXISTS quarantined_at TIMESTAMPTZ;

-- Add check constraints safely if not already present
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'question_bank_variant_type_check'
      AND conrelid = 'public.question_bank'::regclass
  ) THEN
    ALTER TABLE public.question_bank
      ADD CONSTRAINT question_bank_variant_type_check
      CHECK (variant_type IN ('original', 'twin1', 'twin2', 'twin3'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'question_bank_media_type_check'
      AND conrelid = 'public.question_bank'::regclass
  ) THEN
    ALTER TABLE public.question_bank
      ADD CONSTRAINT question_bank_media_type_check
      CHECK (media_type IN ('none', 'image', 'svg', 'table', 'chart'));
  END IF;
END $$;

-- Allow service_role to upsert and update flag/quarantine state safely (anon/authenticated remain revoked)
GRANT SELECT, INSERT, UPDATE ON TABLE public.question_bank TO service_role;

-- High-performance indexes for adaptive twin selection, year-based CBT mocks, passage grouping, and duplicate fingerprinting
CREATE INDEX IF NOT EXISTS idx_question_bank_subject_variant_status
  ON public.question_bank (subject_slug, variant_type, status);

CREATE INDEX IF NOT EXISTS idx_question_bank_subject_year_variant
  ON public.question_bank (subject_slug, year, variant_type);

CREATE INDEX IF NOT EXISTS idx_question_bank_parent_question_id
  ON public.question_bank (parent_question_id)
  WHERE parent_question_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_question_bank_passage_group_id
  ON public.question_bank (passage_group_id)
  WHERE passage_group_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_question_bank_content_hash
  ON public.question_bank (content_hash)
  WHERE content_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_question_bank_flag_count
  ON public.question_bank (flag_count DESC)
  WHERE flag_count > 0;

-- 2. Student Broken-Question Reports table (1 report per user per question prevents spam-quarantining)
CREATE TABLE IF NOT EXISTS public.question_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (
    reason IN (
      'wrong_answer',
      'broken_math',
      'missing_diagram',
      'missing_passage',
      'typo',
      'other'
    )
  ),
  details TEXT CHECK (details IS NULL OR char_length(details) <= 500),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'resolved', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (question_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_question_reports_question_status
  ON public.question_reports (question_id, status);

CREATE INDEX IF NOT EXISTS idx_question_reports_user_created
  ON public.question_reports (user_id, created_at DESC);

ALTER TABLE public.question_reports ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.question_reports FROM anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.question_reports TO service_role;
GRANT SELECT ON TABLE public.question_reports TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'question_reports'
      AND policyname = 'question_reports_select_own'
  ) THEN
    CREATE POLICY question_reports_select_own
      ON public.question_reports
      FOR SELECT
      TO authenticated
      USING ((SELECT auth.uid()) = user_id);
  END IF;
END $$;

-- 3. Atomic RPC to record a broken-question flag, recompute distinct reporter count,
--    and auto-quarantine heavily flagged items (flag_count >= 3) out of student feeds.
CREATE OR REPLACE FUNCTION public.report_question_issue(
  p_question_id TEXT,
  p_user_id UUID,
  p_reason TEXT,
  p_details TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_already_reported BOOLEAN := FALSE;
  v_flag_count INTEGER := 0;
  v_quarantined BOOLEAN := FALSE;
  v_clean_details TEXT := NULLIF(left(btrim(COALESCE(p_details, '')), 500), '');
BEGIN
  IF p_question_id IS NULL OR btrim(p_question_id) = '' THEN
    RAISE EXCEPTION 'question_id is required';
  END IF;

  IF p_reason NOT IN ('wrong_answer', 'broken_math', 'missing_diagram', 'missing_passage', 'typo', 'other') THEN
    RAISE EXCEPTION 'invalid report reason';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.question_reports
    WHERE question_id = p_question_id AND user_id = p_user_id
  ) INTO v_already_reported;

  INSERT INTO public.question_reports (question_id, user_id, reason, details, status, updated_at)
  VALUES (p_question_id, p_user_id, p_reason, v_clean_details, 'open', NOW())
  ON CONFLICT (question_id, user_id)
  DO UPDATE SET
    reason = EXCLUDED.reason,
    details = COALESCE(EXCLUDED.details, public.question_reports.details),
    updated_at = NOW();

  SELECT COUNT(*)::INTEGER
    INTO v_flag_count
    FROM public.question_reports
   WHERE question_id = p_question_id
     AND status IN ('open', 'reviewed');

  v_quarantined := (v_flag_count >= 3);

  UPDATE public.question_bank
     SET flag_count = v_flag_count,
         status = CASE
           WHEN v_flag_count >= 3 AND status = 'published' THEN 'flagged'
           ELSE status
         END,
         quarantined_at = CASE
           WHEN v_flag_count >= 3 AND quarantined_at IS NULL THEN NOW()
           ELSE quarantined_at
         END,
         updated_at = NOW()
   WHERE id = p_question_id;

  RETURN jsonb_build_object(
    'question_id', p_question_id,
    'flag_count', v_flag_count,
    'quarantined', v_quarantined,
    'already_reported', v_already_reported
  );
END;
$$;

REVOKE ALL ON FUNCTION public.report_question_issue(TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.report_question_issue(TEXT, UUID, TEXT, TEXT) TO service_role;

COMMENT ON TABLE public.question_reports IS
  'Student-submitted reports of broken math, missing diagrams, wrong answer keys, or typos. Auto-quarantines items in question_bank at 3 unique reports.';

COMMIT;
