-- =============================================================================
-- Phase C: Atomic 3-Step Student Activity Sync Transaction RPC
-- =============================================================================
-- Commits `student_daily_usage`, `student_topic_mastery`, and
-- `student_activity_events` in a single atomic Postgres transaction so client
-- retries can never silently skip daily usage or topic mastery updates after a
-- partial network or database failure.

CREATE OR REPLACE FUNCTION public.sync_student_activity_batch(
  p_user_id uuid,
  p_events jsonb DEFAULT '[]'::jsonb,
  p_daily_upserts jsonb DEFAULT '[]'::jsonb,
  p_mastery_upserts jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_events_count integer := 0;
  v_daily_count integer := 0;
  v_mastery_count integer := 0;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_user_id is required for sync_student_activity_batch' USING ERRCODE = '22023';
  END IF;

  -- Serialize concurrent activity sync batches for the same student within the transaction
  PERFORM pg_advisory_xact_lock(hashtext('activity-sync:' || p_user_id::text)::bigint);

  -- 1. Upsert Africa/Lagos (WAT) daily usage rollups
  IF p_daily_upserts IS NOT NULL AND jsonb_typeof(p_daily_upserts) = 'array' AND jsonb_array_length(p_daily_upserts) > 0 THEN
    INSERT INTO public.student_daily_usage (
      user_id,
      activity_date,
      questions_practiced,
      correct_count,
      xp_earned,
      study_seconds,
      sessions_completed,
      subjects_practiced,
      updated_at
    )
    SELECT
      p_user_id,
      (item->>'activity_date')::date,
      GREATEST(0, COALESCE((item->>'questions_practiced')::integer, 0)),
      GREATEST(0, COALESCE((item->>'correct_count')::integer, 0)),
      GREATEST(0, COALESCE((item->>'xp_earned')::integer, 0)),
      GREATEST(0, COALESCE((item->>'study_seconds')::integer, 0)),
      GREATEST(0, COALESCE((item->>'sessions_completed')::integer, 0)),
      COALESCE(
        ARRAY(SELECT jsonb_array_elements_text(COALESCE(item->'subjects_practiced', '[]'::jsonb))),
        ARRAY[]::text[]
      ),
      COALESCE((item->>'updated_at')::timestamptz, timezone('utc', now()))
    FROM jsonb_array_elements(p_daily_upserts) AS item
    ON CONFLICT (user_id, activity_date) DO UPDATE SET
      questions_practiced = EXCLUDED.questions_practiced,
      correct_count = EXCLUDED.correct_count,
      xp_earned = EXCLUDED.xp_earned,
      study_seconds = EXCLUDED.study_seconds,
      sessions_completed = EXCLUDED.sessions_completed,
      subjects_practiced = EXCLUDED.subjects_practiced,
      updated_at = EXCLUDED.updated_at;

    GET DIAGNOSTICS v_daily_count = ROW_COUNT;
  END IF;

  -- 2. Upsert SM-2 spaced repetition & Bayesian topic mastery rows
  IF p_mastery_upserts IS NOT NULL AND jsonb_typeof(p_mastery_upserts) = 'array' AND jsonb_array_length(p_mastery_upserts) > 0 THEN
    INSERT INTO public.student_topic_mastery (
      user_id,
      subject,
      topic,
      attempted_count,
      correct_count,
      mastery_score,
      correct_streak,
      ease_factor,
      interval_days,
      last_result,
      last_attempt_at,
      next_review_at,
      updated_at
    )
    SELECT
      p_user_id,
      COALESCE(NULLIF(trim(item->>'subject'), ''), 'JAMB General'),
      COALESCE(NULLIF(trim(item->>'topic'), ''), 'Core Syllabus'),
      GREATEST(0, COALESCE((item->>'attempted_count')::integer, 0)),
      GREATEST(0, COALESCE((item->>'correct_count')::integer, 0)),
      COALESCE((item->>'mastery_score')::numeric(5,2), 50.00),
      GREATEST(0, COALESCE((item->>'correct_streak')::integer, 0)),
      COALESCE((item->>'ease_factor')::numeric(4,2), 2.50),
      GREATEST(1, COALESCE((item->>'interval_days')::integer, 1)),
      NULLIF(item->>'last_result', ''),
      COALESCE((item->>'last_attempt_at')::timestamptz, timezone('utc', now())),
      COALESCE((item->>'next_review_at')::timestamptz, timezone('utc', now())),
      COALESCE((item->>'updated_at')::timestamptz, timezone('utc', now()))
    FROM jsonb_array_elements(p_mastery_upserts) AS item
    ON CONFLICT (user_id, subject, topic) DO UPDATE SET
      attempted_count = EXCLUDED.attempted_count,
      correct_count = EXCLUDED.correct_count,
      mastery_score = EXCLUDED.mastery_score,
      correct_streak = EXCLUDED.correct_streak,
      ease_factor = EXCLUDED.ease_factor,
      interval_days = EXCLUDED.interval_days,
      last_result = EXCLUDED.last_result,
      last_attempt_at = EXCLUDED.last_attempt_at,
      next_review_at = EXCLUDED.next_review_at,
      updated_at = EXCLUDED.updated_at;

    GET DIAGNOSTICS v_mastery_count = ROW_COUNT;
  END IF;

  -- 3. Commit idempotency event rows last inside the same transaction
  IF p_events IS NOT NULL AND jsonb_typeof(p_events) = 'array' AND jsonb_array_length(p_events) > 0 THEN
    INSERT INTO public.student_activity_events (
      user_id,
      client_event_id,
      event_type,
      mode,
      question_id,
      subject,
      topic,
      selected_option,
      is_correct,
      elapsed_seconds,
      xp_awarded,
      activity_date_wat,
      occurred_at
    )
    SELECT
      p_user_id,
      item->>'client_event_id',
      item->>'event_type',
      item->>'mode',
      NULLIF(item->>'question_id', ''),
      COALESCE(NULLIF(trim(item->>'subject'), ''), 'JAMB General'),
      COALESCE(NULLIF(trim(item->>'topic'), ''), 'Core Syllabus'),
      NULLIF(item->>'selected_option', ''),
      CASE
        WHEN item ? 'is_correct' AND jsonb_typeof(item->'is_correct') = 'boolean'
        THEN (item->>'is_correct')::boolean
        ELSE NULL
      END,
      GREATEST(0, LEAST(7200, COALESCE((item->>'elapsed_seconds')::integer, 0))),
      GREATEST(0, LEAST(250, COALESCE((item->>'xp_awarded')::integer, 0))),
      (item->>'activity_date_wat')::date,
      COALESCE((item->>'occurred_at')::timestamptz, timezone('utc', now()))
    FROM jsonb_array_elements(p_events) AS item
    ON CONFLICT (user_id, client_event_id) DO NOTHING;

    GET DIAGNOSTICS v_events_count = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'atomic_sync', true,
    'events_count', v_events_count,
    'daily_count', v_daily_count,
    'mastery_count', v_mastery_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sync_student_activity_batch(uuid, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_student_activity_batch(uuid, jsonb, jsonb, jsonb) TO service_role;
