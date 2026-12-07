-- =============================================================================
-- Stage 3: Learning Engine Consolidation, Unified Evidence Indexes & Scalable
--          Unseen Question Feed RPC
-- =============================================================================
-- 1. Adds supporting composite indexes for cross-source unified evidence reads
--    (`student_activity_events` + `learning_session_items`) and published
--    question-bank filtering across 100k+ questions.
-- 2. Adds `public.fetch_unseen_question_feed(...)` to eliminate Postgres
--    heap-order query-window starvation by filtering out questions already
--    answered in EITHER `student_activity_events` OR `learning_session_items`
--    inside the database before returning a randomized, tier-prioritized slice.

BEGIN;

CREATE INDEX IF NOT EXISTS idx_student_activity_events_user_type_question
  ON public.student_activity_events (user_id, event_type, question_id)
  WHERE question_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_student_activity_events_user_mistakes
  ON public.student_activity_events (user_id, occurred_at DESC)
  WHERE event_type = 'question_attempt' AND is_correct = FALSE;

CREATE INDEX IF NOT EXISTS idx_learning_session_items_user_answered_question
  ON public.learning_session_items (user_id, question_id)
  WHERE answered_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_question_bank_published_subject_variant
  ON public.question_bank (subject, variant_type, year)
  WHERE status = 'published';

CREATE OR REPLACE FUNCTION public.fetch_unseen_question_feed(
  p_user_id UUID,
  p_subjects TEXT[],
  p_pool TEXT DEFAULT 'all',
  p_year INTEGER DEFAULT NULL,
  p_difficulty TEXT DEFAULT NULL,
  p_target_tier TEXT DEFAULT 'twin2',
  p_topic_terms TEXT[] DEFAULT NULL,
  p_exclude_ids TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_limit INTEGER DEFAULT 240
)
RETURNS TABLE (
  id TEXT,
  subject TEXT,
  subject_slug TEXT,
  topic TEXT,
  subtopic TEXT,
  year INTEGER,
  variant_type TEXT,
  parent_question_id TEXT,
  section TEXT,
  passage_group_id TEXT,
  image_url TEXT,
  media_type TEXT,
  media_payload JSONB,
  difficulty TEXT,
  question TEXT,
  option_a TEXT,
  option_b TEXT,
  option_c TEXT,
  option_d TEXT,
  answer TEXT,
  explanation TEXT,
  explanation_short TEXT,
  explanation_pidgin TEXT,
  content_hash TEXT,
  appeared_years INTEGER[],
  flag_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit INTEGER := GREATEST(1, LEAST(600, COALESCE(p_limit, 240)));
  v_pool TEXT := CASE WHEN p_pool IN ('original', 'twin', 'all') THEN p_pool ELSE 'all' END;
  v_tier TEXT := CASE WHEN p_target_tier IN ('twin1', 'twin2', 'twin3') THEN p_target_tier ELSE 'twin2' END;
  v_exclude TEXT[] := COALESCE(p_exclude_ids, ARRAY[]::TEXT[]);
  v_bucket_salt TEXT := COALESCE(p_user_id::TEXT, 'anon') || ':' || to_char(timezone('utc', now()), 'YYYY-MM-DD-HH24');
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id is required for fetch_unseen_question_feed' USING ERRCODE = '22023';
  END IF;

  IF p_subjects IS NULL OR cardinality(p_subjects) = 0 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    qb.id,
    qb.subject,
    qb.subject_slug,
    qb.topic,
    qb.subtopic,
    qb.year,
    qb.variant_type,
    qb.parent_question_id,
    qb.section,
    qb.passage_group_id,
    qb.image_url,
    qb.media_type,
    qb.media_payload,
    qb.difficulty,
    qb.question,
    qb.option_a,
    qb.option_b,
    qb.option_c,
    qb.option_d,
    qb.answer,
    qb.explanation,
    qb.explanation_short,
    qb.explanation_pidgin,
    qb.content_hash,
    qb.appeared_years,
    qb.flag_count
  FROM public.question_bank AS qb
  WHERE qb.status = 'published'
    AND COALESCE(qb.flag_count, 0) < 3
    AND qb.subject = ANY(p_subjects)
    AND (
      v_pool = 'all'
      OR (v_pool = 'original' AND qb.variant_type = 'original')
      OR (v_pool = 'twin' AND qb.variant_type IN ('twin1', 'twin2', 'twin3'))
    )
    AND (p_year IS NULL OR qb.year = p_year)
    AND (p_difficulty IS NULL OR lower(COALESCE(qb.difficulty, '')) = lower(p_difficulty))
    AND (
      p_topic_terms IS NULL
      OR cardinality(p_topic_terms) = 0
      OR EXISTS (
        SELECT 1
        FROM unnest(p_topic_terms) AS term
        WHERE length(btrim(term)) >= 3
          AND (
            COALESCE(qb.topic, '') ILIKE ('%' || btrim(term) || '%')
            OR COALESCE(qb.subtopic, '') ILIKE ('%' || btrim(term) || '%')
            OR COALESCE(qb.question, '') ILIKE ('%' || btrim(term) || '%')
          )
      )
    )
    AND NOT (qb.id = ANY(v_exclude))
    AND NOT EXISTS (
      SELECT 1
      FROM public.student_activity_events AS sae
      WHERE sae.user_id = p_user_id
        AND sae.event_type = 'question_attempt'
        AND sae.question_id IS NOT NULL
        AND (
          sae.question_id = qb.id
          OR regexp_replace(sae.question_id, '-cbt-[0-9]+$', '') = qb.id
        )
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.learning_session_items AS lsi
      WHERE lsi.user_id = p_user_id
        AND lsi.answered_at IS NOT NULL
        AND lsi.question_id = qb.id
    )
  ORDER BY
    CASE
      WHEN v_pool = 'original' THEN 0
      WHEN qb.variant_type = v_tier THEN 0
      WHEN qb.variant_type IN ('twin1', 'twin2', 'twin3') THEN 1
      ELSE 2
    END ASC,
    md5(qb.id || ':' || v_bucket_salt) ASC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.fetch_unseen_question_feed(
  UUID, TEXT[], TEXT, INTEGER, TEXT, TEXT, TEXT[], TEXT[], INTEGER
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.fetch_unseen_question_feed(
  UUID, TEXT[], TEXT, INTEGER, TEXT, TEXT, TEXT[], TEXT[], INTEGER
) TO service_role;

COMMIT;
