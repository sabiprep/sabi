-- =============================================================================
-- Stage D: Align SM-2 Spaced Repetition Immediate Review & JAMB Cycle Cap
-- =============================================================================
-- Updates `submit_learning_answer` so incorrect answers become immediately due
-- (`next_review_at = now()`) in the recommendation/review queue instead of hiding
-- for 24 hours, and bounds SM-2 interval progression cleanly to a 90-day UTME cycle.

CREATE OR REPLACE FUNCTION public.submit_learning_answer(
  p_session_id uuid,
  p_question_id text,
  p_selected_option text,
  p_elapsed_ms integer,
  p_user_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_session public.learning_sessions%rowtype;
  v_item public.learning_session_items%rowtype;
  v_question public.question_bank%rowtype;
  v_correct boolean;
  v_answered integer;
  v_score numeric(5,2);
  v_interval integer;
  v_streak integer;
BEGIN
  IF p_selected_option NOT IN ('A', 'B', 'C', 'D') THEN
    RAISE EXCEPTION 'Invalid answer option' USING errcode = '22023';
  END IF;
  IF p_elapsed_ms IS NOT NULL AND (p_elapsed_ms < 0 OR p_elapsed_ms > 3600000) THEN
    RAISE EXCEPTION 'Invalid elapsed time' USING errcode = '22023';
  END IF;

  SELECT * INTO v_session
  FROM public.learning_sessions
  WHERE id = p_session_id AND user_id = p_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Learning session not found' USING errcode = 'P0002';
  END IF;
  IF v_session.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Learning session is not active' USING errcode = '55000';
  END IF;

  SELECT * INTO v_item
  FROM public.learning_session_items
  WHERE session_id = p_session_id
    AND user_id = p_user_id
    AND question_id = p_question_id
    AND answered_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Question is not part of this active session or was already answered' USING errcode = 'P0002';
  END IF;

  SELECT * INTO v_question
  FROM public.question_bank
  WHERE id = p_question_id AND status = 'published';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Question is no longer available' USING errcode = 'P0002';
  END IF;

  v_correct := lower(trim(v_question.answer)) = lower(p_selected_option);

  UPDATE public.learning_session_items
  SET selected_option = p_selected_option,
      is_correct = v_correct,
      elapsed_ms = p_elapsed_ms,
      answered_at = now()
  WHERE id = v_item.id;

  UPDATE public.learning_sessions
  SET answered_count = answered_count + 1,
      correct_count = correct_count + CASE WHEN v_correct THEN 1 ELSE 0 END,
      status = CASE WHEN answered_count + 1 >= total_questions THEN 'completed' ELSE status END,
      completed_at = CASE WHEN answered_count + 1 >= total_questions THEN now() ELSE completed_at END
  WHERE id = p_session_id
  RETURNING answered_count INTO v_answered;

  IF coalesce(v_question.topic, '') <> '' THEN
    INSERT INTO public.student_topic_mastery (
      user_id, subject, topic, attempted_count, correct_count, mastery_score,
      last_attempt_at, next_review_at, updated_at, correct_streak, ease_factor,
      interval_days, last_result
    ) VALUES (
      p_user_id,
      v_question.subject,
      v_question.topic,
      1,
      CASE WHEN v_correct THEN 1 ELSE 0 END,
      round(100.0 * (CASE WHEN v_correct THEN 3 ELSE 2 END) / 5.0, 2),
      now(),
      CASE WHEN v_correct THEN now() + interval '1 day' ELSE now() END,
      now(),
      CASE WHEN v_correct THEN 1 ELSE 0 END,
      greatest(1.30, least(2.80, 2.50 + CASE WHEN v_correct THEN 0.05 ELSE -0.20 END)),
      1,
      CASE WHEN v_correct THEN 'correct' ELSE 'incorrect' END
    )
    ON CONFLICT (user_id, subject, topic) DO UPDATE SET
      attempted_count = public.student_topic_mastery.attempted_count + 1,
      correct_count = public.student_topic_mastery.correct_count + CASE WHEN v_correct THEN 1 ELSE 0 END,
      mastery_score = round(
        100.0 * (public.student_topic_mastery.correct_count + CASE WHEN v_correct THEN 1 ELSE 0 END + 2) /
        (public.student_topic_mastery.attempted_count + 1 + 4),
        2
      ),
      correct_streak = CASE
        WHEN v_correct THEN public.student_topic_mastery.correct_streak + 1
        ELSE 0
      END,
      ease_factor = greatest(
        1.30,
        least(2.80, public.student_topic_mastery.ease_factor + CASE WHEN v_correct THEN 0.05 ELSE -0.20 END)
      ),
      interval_days = CASE
        WHEN NOT v_correct THEN 1
        WHEN public.student_topic_mastery.correct_streak = 0 THEN 1
        WHEN public.student_topic_mastery.correct_streak = 1 THEN 3
        ELSE least(
          90,
          greatest(
            public.student_topic_mastery.interval_days + 1,
            round(
              public.student_topic_mastery.interval_days *
              greatest(1.30, least(2.80, public.student_topic_mastery.ease_factor + 0.05))
            )::integer
          )
        )
      END,
      next_review_at = CASE
        WHEN NOT v_correct THEN now()
        ELSE now() + make_interval(
          days => CASE
            WHEN public.student_topic_mastery.correct_streak = 0 THEN 1
            WHEN public.student_topic_mastery.correct_streak = 1 THEN 3
            ELSE least(
              90,
              greatest(
                public.student_topic_mastery.interval_days + 1,
                round(
                  public.student_topic_mastery.interval_days *
                  greatest(1.30, least(2.80, public.student_topic_mastery.ease_factor + 0.05))
                )::integer
              )
            )
          END
        )
      END,
      last_attempt_at = now(),
      updated_at = now(),
      last_result = CASE WHEN v_correct THEN 'correct' ELSE 'incorrect' END
    RETURNING mastery_score, interval_days, correct_streak INTO v_score, v_interval, v_streak;
  END IF;

  RETURN jsonb_build_object(
    'correct', v_correct,
    'correct_option', upper(trim(v_question.answer)),
    'explanation', coalesce(v_question.explanation_short, v_question.explanation, ''),
    'answered_count', v_answered,
    'total_questions', v_session.total_questions,
    'session_completed', v_answered >= v_session.total_questions,
    'mastery_score', v_score,
    'next_review_days', v_interval,
    'correct_streak', v_streak
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_learning_answer(uuid, text, text, integer, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_learning_answer(uuid, text, text, integer, uuid) TO service_role;
