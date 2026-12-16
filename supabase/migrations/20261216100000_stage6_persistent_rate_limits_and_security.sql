-- Stage 6: Persistent API Rate Limiting & Play Store Bot-Protection Storage
-- Ensures global, auth, AI, and public endpoints enforce consistent cross-instance
-- throttling on serverless / multi-node deployments instead of resetting on cold starts.

CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  window_seconds INTEGER NOT NULL CHECK (window_seconds > 0),
  hit_count INTEGER NOT NULL DEFAULT 1 CHECK (hit_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_api_rate_limits_updated_at
  ON public.api_rate_limits (updated_at);

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.api_rate_limits FROM anon, authenticated;
GRANT ALL ON TABLE public.api_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.consume_api_rate_limit(
  p_bucket_key TEXT,
  p_window_seconds INTEGER,
  p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS TABLE (
  total_hits INTEGER,
  reset_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := COALESCE(p_now, now());
  v_window INTEGER := GREATEST(1, COALESCE(p_window_seconds, 60));
BEGIN
  RETURN QUERY
  INSERT INTO public.api_rate_limits AS rl (
    bucket_key,
    window_started_at,
    window_seconds,
    hit_count,
    updated_at
  )
  VALUES (
    p_bucket_key,
    v_now,
    v_window,
    1,
    v_now
  )
  ON CONFLICT (bucket_key) DO UPDATE
  SET
    window_started_at = CASE
      WHEN rl.window_started_at + make_interval(secs => rl.window_seconds) <= v_now
        THEN v_now
      ELSE rl.window_started_at
    END,
    window_seconds = CASE
      WHEN rl.window_started_at + make_interval(secs => rl.window_seconds) <= v_now
        THEN v_window
      ELSE rl.window_seconds
    END,
    hit_count = CASE
      WHEN rl.window_started_at + make_interval(secs => rl.window_seconds) <= v_now
        THEN 1
      ELSE rl.hit_count + 1
    END,
    updated_at = v_now
  RETURNING
    rl.hit_count AS total_hits,
    (rl.window_started_at + make_interval(secs => rl.window_seconds)) AS reset_at;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_api_rate_limit(TEXT, INTEGER, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_api_rate_limit(TEXT, INTEGER, TIMESTAMPTZ) TO service_role;
