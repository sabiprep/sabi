-- Stage 4: School-System XP Ledger event types & Competitive League consistency columns
ALTER TABLE IF EXISTS public.student_activity_events
  DROP CONSTRAINT IF EXISTS student_activity_events_event_type_check;

ALTER TABLE IF EXISTS public.student_activity_events
  ADD CONSTRAINT student_activity_events_event_type_check
  CHECK (event_type IN ('question_attempt', 'session_completed', 'daily_login', 'study_heartbeat'));

ALTER TABLE IF EXISTS public.student_league_standings
  ADD COLUMN IF NOT EXISTS consistent_weeks integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS accuracy_percent integer NOT NULL DEFAULT 0;
