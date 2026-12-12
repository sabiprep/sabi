-- =============================================================================
-- Stage 3: Server-Authoritative Leagues & Rolling 14-Day Season Standings
-- =============================================================================
-- Replaces volatile in-memory Map & unindexed student_daily_usage full-table scans
-- with an indexed `league_season_standings` table, server-only inactivity decay/demotion
-- maintenance, and optional difficulty/variant persistence on `student_activity_events`.

-- 1. Persist question variant & difficulty metadata on student_activity_events so
-- Rolling 14-Day league scoring & weighted mastery remain consistent across reloads.
ALTER TABLE IF EXISTS public.student_activity_events
  ADD COLUMN IF NOT EXISTS variant text NULL CHECK (variant IS NULL OR variant IN ('original', 'twin1', 'twin2', 'twin3')),
  ADD COLUMN IF NOT EXISTS difficulty text NULL CHECK (difficulty IS NULL OR difficulty IN ('easy', 'medium', 'hard'));

CREATE INDEX IF NOT EXISTS idx_student_activity_events_user_occurred
  ON public.student_activity_events (user_id, occurred_at DESC);

-- 2. Create indexed `league_season_standings` table (server-authoritative writes only)
CREATE TABLE IF NOT EXISTS public.league_season_standings (
  season_key text NOT NULL DEFAULT 'utme-season-current',
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT 'Scholar',
  avatar_color text NOT NULL DEFAULT '#711AE3',
  league_tier text NOT NULL CHECK (league_tier IN ('novice', 'challenger', 'contender', 'master', 'legend')),
  previous_tier text NOT NULL DEFAULT 'unranked' CHECK (previous_tier IN ('unranked', 'novice', 'challenger', 'contender', 'master', 'legend')),
  movement text NOT NULL DEFAULT 'entered' CHECK (movement IN ('entered', 'promoted', 'demoted', 'stayed')),
  league_score integer NOT NULL DEFAULT 0 CHECK (league_score >= 0),
  rolling_14d_xp integer NOT NULL DEFAULT 0 CHECK (rolling_14d_xp >= 0),
  rolling_14d_solved integer NOT NULL DEFAULT 0 CHECK (rolling_14d_solved >= 0),
  rolling_14d_correct integer NOT NULL DEFAULT 0 CHECK (rolling_14d_correct >= 0),
  rolling_14d_accuracy integer NOT NULL DEFAULT 0 CHECK (rolling_14d_accuracy >= 0 AND rolling_14d_accuracy <= 100),
  difficulty_weighted_correct numeric(10,2) NOT NULL DEFAULT 0 CHECK (difficulty_weighted_correct >= 0),
  rolling_14d_active_days integer NOT NULL DEFAULT 0 CHECK (rolling_14d_active_days >= 0 AND rolling_14d_active_days <= 14),
  rolling_14d_cbt_mocks integer NOT NULL DEFAULT 0 CHECK (rolling_14d_cbt_mocks >= 0),
  sessions_completed integer NOT NULL DEFAULT 0 CHECK (sessions_completed >= 0),
  consistent_weeks integer NOT NULL DEFAULT 0 CHECK (consistent_weeks >= 0),
  streak_days integer NOT NULL DEFAULT 0 CHECK (streak_days >= 0),
  weekly_xp integer NOT NULL DEFAULT 0 CHECK (weekly_xp >= 0),
  total_xp integer NOT NULL DEFAULT 0 CHECK (total_xp >= 0),
  inactivity_days integer NOT NULL DEFAULT 0 CHECK (inactivity_days >= 0),
  inactivity_status text NOT NULL DEFAULT 'active' CHECK (inactivity_status IN ('active', 'warning_7d', 'decay_10d', 'demoted_14d')),
  decay_multiplier numeric(4,2) NOT NULL DEFAULT 1.00 CHECK (decay_multiplier >= 0.10 AND decay_multiplier <= 1.00),
  last_active_date date NULL,
  week_key text NOT NULL DEFAULT to_char(timezone('Africa/Lagos', now()), 'IYYY-"W"IW'),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (season_key, user_id)
);

-- Primary division ranking index: O(log N) top-N division lookup with zero full-table scans
CREATE INDEX IF NOT EXISTS idx_league_season_standings_division_rank
  ON public.league_season_standings (season_key, league_tier, league_score DESC, rolling_14d_accuracy DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_league_season_standings_user_recent
  ON public.league_season_standings (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_league_season_standings_inactivity
  ON public.league_season_standings (season_key, last_active_date);

-- Strict Row Level Security: authenticated students can inspect division standings
-- (API routes still redact peer user IDs), while only server service_role writes standings.
ALTER TABLE public.league_season_standings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.league_season_standings FROM anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.league_season_standings FROM authenticated;
GRANT SELECT ON TABLE public.league_season_standings TO authenticated;

DROP POLICY IF EXISTS "Authenticated users can view league season standings"
  ON public.league_season_standings;
CREATE POLICY "Authenticated users can view league season standings"
  ON public.league_season_standings
  FOR SELECT
  TO authenticated
  USING (true);

-- Harden legacy `student_league_standings` so clients cannot write arbitrary scores directly
REVOKE INSERT, UPDATE, DELETE ON TABLE public.student_league_standings FROM authenticated;
DROP POLICY IF EXISTS "Users can insert own league standing" ON public.student_league_standings;
DROP POLICY IF EXISTS "Users can update own league standing" ON public.student_league_standings;

-- Backfill any existing student_league_standings records idempotently
INSERT INTO public.league_season_standings (
  season_key,
  user_id,
  display_name,
  avatar_color,
  league_tier,
  previous_tier,
  movement,
  league_score,
  rolling_14d_xp,
  rolling_14d_solved,
  rolling_14d_correct,
  rolling_14d_accuracy,
  difficulty_weighted_correct,
  rolling_14d_active_days,
  rolling_14d_cbt_mocks,
  sessions_completed,
  consistent_weeks,
  streak_days,
  weekly_xp,
  total_xp,
  inactivity_days,
  inactivity_status,
  decay_multiplier,
  last_active_date,
  week_key,
  updated_at
)
SELECT
  'utme-season-current',
  s.user_id,
  COALESCE(NULLIF(trim(s.display_name), ''), 'Scholar'),
  COALESCE(NULLIF(trim(s.avatar_color), ''), '#711AE3'),
  CASE s.league_tier
    WHEN 'blue' THEN 'novice'
    WHEN 'silver' THEN 'contender'
    WHEN 'gold' THEN 'legend'
    ELSE s.league_tier
  END,
  CASE COALESCE(s.previous_tier, 'unranked')
    WHEN 'blue' THEN 'novice'
    WHEN 'silver' THEN 'contender'
    WHEN 'gold' THEN 'legend'
    ELSE COALESCE(s.previous_tier, 'unranked')
  END,
  COALESCE(s.movement, 'entered'),
  GREATEST(0, COALESCE(s.league_score, 0)),
  GREATEST(0, COALESCE(s.weekly_xp, s.total_xp, 0)),
  GREATEST(0, COALESCE(s.questions_solved, 0)),
  GREATEST(0, COALESCE(s.correct_count, 0)),
  GREATEST(0, LEAST(100, COALESCE(s.accuracy_percent, 0))),
  GREATEST(0, COALESCE(s.correct_count, 0))::numeric(10,2),
  GREATEST(0, LEAST(14, COALESCE(s.active_days_count, 0))),
  0,
  GREATEST(0, COALESCE(s.sessions_completed, 0)),
  GREATEST(0, COALESCE(s.consistent_weeks, 0)),
  GREATEST(0, COALESCE(s.streak_days, 0)),
  GREATEST(0, COALESCE(s.weekly_xp, 0)),
  GREATEST(0, COALESCE(s.total_xp, 0)),
  0,
  'active',
  1.00,
  timezone('Africa/Lagos', COALESCE(s.updated_at, now()))::date,
  COALESCE(NULLIF(trim(s.week_key), ''), to_char(timezone('Africa/Lagos', now()), 'IYYY-"W"IW')),
  COALESCE(s.updated_at, timezone('utc', now()))
FROM public.student_league_standings s
WHERE s.league_tier IN ('novice', 'challenger', 'contender', 'master', 'legend', 'blue', 'silver', 'gold')
ON CONFLICT (season_key, user_id) DO NOTHING;

-- 3. Update `sync_student_activity_batch` RPC so variant & difficulty persist atomically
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

  PERFORM pg_advisory_xact_lock(hashtext('activity-sync:' || p_user_id::text)::bigint);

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
      variant,
      difficulty,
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
      CASE
        WHEN NULLIF(item->>'variant', '') IN ('original', 'twin1', 'twin2', 'twin3')
        THEN item->>'variant'
        ELSE NULL
      END,
      CASE
        WHEN NULLIF(item->>'difficulty', '') IN ('easy', 'medium', 'hard')
        THEN item->>'difficulty'
        ELSE NULL
      END,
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

-- 4. Server-only RPC to persist 7-day inactivity warnings, 10-day score decay (-15%),
-- and 14-day automatic 1-tier demotions across inactive accounts in the season table.
CREATE OR REPLACE FUNCTION public.refresh_stale_league_inactivity(
  p_season_key text DEFAULT 'utme-season-current',
  p_today_wat date DEFAULT (timezone('Africa/Lagos', now()))::date
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated integer := 0;
BEGIN
  UPDATE public.league_season_standings AS l
  SET
    inactivity_days = GREATEST(0, (p_today_wat - l.last_active_date)),
    inactivity_status = CASE
      WHEN (p_today_wat - l.last_active_date) >= 14 THEN 'demoted_14d'
      WHEN (p_today_wat - l.last_active_date) >= 10 THEN 'decay_10d'
      WHEN (p_today_wat - l.last_active_date) >= 7 THEN 'warning_7d'
      ELSE 'active'
    END,
    decay_multiplier = CASE
      WHEN (p_today_wat - l.last_active_date) >= 14 THEN 0.70
      WHEN (p_today_wat - l.last_active_date) >= 10 THEN 0.85
      ELSE 1.00
    END,
    league_score = CASE
      WHEN (p_today_wat - l.last_active_date) >= 14 AND l.inactivity_status <> 'demoted_14d'
        THEN GREATEST(1, ROUND((l.league_score / NULLIF(l.decay_multiplier, 0)) * 0.70)::integer)
      WHEN (p_today_wat - l.last_active_date) >= 10 AND (p_today_wat - l.last_active_date) < 14 AND l.inactivity_status NOT IN ('decay_10d', 'demoted_14d')
        THEN GREATEST(1, ROUND((l.league_score / NULLIF(l.decay_multiplier, 0)) * 0.85)::integer)
      ELSE l.league_score
    END,
    previous_tier = CASE
      WHEN (p_today_wat - l.last_active_date) >= 14 AND l.inactivity_status <> 'demoted_14d' AND l.league_tier <> 'novice'
        THEN l.league_tier
      ELSE l.previous_tier
    END,
    movement = CASE
      WHEN (p_today_wat - l.last_active_date) >= 14 AND l.inactivity_status <> 'demoted_14d' AND l.league_tier <> 'novice'
        THEN 'demoted'
      ELSE l.movement
    END,
    league_tier = CASE
      WHEN (p_today_wat - l.last_active_date) >= 14 AND l.inactivity_status <> 'demoted_14d' THEN
        CASE l.league_tier
          WHEN 'legend' THEN 'master'
          WHEN 'master' THEN 'contender'
          WHEN 'contender' THEN 'challenger'
          WHEN 'challenger' THEN 'novice'
          ELSE 'novice'
        END
      ELSE l.league_tier
    END,
    updated_at = timezone('utc', now())
  WHERE l.season_key = p_season_key
    AND l.last_active_date IS NOT NULL
    AND (p_today_wat - l.last_active_date) >= 7
    AND l.inactivity_days IS DISTINCT FROM GREATEST(0, (p_today_wat - l.last_active_date));

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_stale_league_inactivity(text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_stale_league_inactivity(text, date) TO service_role;
