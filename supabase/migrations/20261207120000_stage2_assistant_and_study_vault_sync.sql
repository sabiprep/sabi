-- Stage 2: Cloud Sync for SABI AI Assistant Chats, Study Vaults & AI Studio Config
-- Stores SABI Assistant threads, messages (including rolling topicMemory & preparedDirectory),
-- and per-user study vaults (Mistakes Vault, CBT History, Diagnostic Baseline, Custom Practice)
-- with strict Row-Level Security (RLS) scoped to (SELECT auth.uid()) = user_id.

-- ============================================================================
-- 1. SABI AI Assistant Conversations
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.assistant_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_session_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT 'New SABI Chat',
  subject TEXT NOT NULL DEFAULT 'All Subjects',
  topic TEXT,
  topic_memory TEXT,
  is_automated_coach BOOLEAN NOT NULL DEFAULT FALSE,
  is_saved BOOLEAN NOT NULL DEFAULT FALSE,
  last_coach_briefing_date TEXT,
  awaiting_user_reply BOOLEAN,
  coach_day_index INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT assistant_conversations_user_client_session_unique UNIQUE (user_id, client_session_id)
);

CREATE INDEX IF NOT EXISTS idx_assistant_conversations_user_updated_at
  ON public.assistant_conversations (user_id, updated_at DESC);

ALTER TABLE public.assistant_conversations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.assistant_conversations FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.assistant_conversations TO authenticated, service_role;

DROP POLICY IF EXISTS "Users can view their own assistant conversations" ON public.assistant_conversations;
CREATE POLICY "Users can view their own assistant conversations"
  ON public.assistant_conversations
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can insert their own assistant conversations" ON public.assistant_conversations;
CREATE POLICY "Users can insert their own assistant conversations"
  ON public.assistant_conversations
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can update their own assistant conversations" ON public.assistant_conversations;
CREATE POLICY "Users can update their own assistant conversations"
  ON public.assistant_conversations
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can delete their own assistant conversations" ON public.assistant_conversations;
CREATE POLICY "Users can delete their own assistant conversations"
  ON public.assistant_conversations
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

COMMENT ON TABLE public.assistant_conversations IS
  'Per-student SABI AI Assistant chat threads, rolling topic memory, and daily coach metadata synced across Web and Android.';

-- ============================================================================
-- 2. SABI AI Assistant Messages
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.assistant_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.assistant_conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_message_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  message_text TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT 'All Subjects',
  topic TEXT,
  credit_source TEXT CHECK (
    credit_source IS NULL OR
    credit_source IN ('assistance', 'subscription', 'free_open_ai', 'free_fallback')
  ),
  prepared_directory JSONB,
  attached_question JSONB,
  is_automated_coach_briefing BOOLEAN NOT NULL DEFAULT FALSE,
  coach_briefing_date TEXT,
  sequence_no INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT assistant_messages_user_conv_client_msg_unique UNIQUE (user_id, conversation_id, client_message_id)
);

CREATE INDEX IF NOT EXISTS idx_assistant_messages_conversation_order
  ON public.assistant_messages (conversation_id, sequence_no ASC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_assistant_messages_user_created_at
  ON public.assistant_messages (user_id, created_at DESC);

ALTER TABLE public.assistant_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.assistant_messages FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.assistant_messages TO authenticated, service_role;

DROP POLICY IF EXISTS "Users can view their own assistant messages" ON public.assistant_messages;
CREATE POLICY "Users can view their own assistant messages"
  ON public.assistant_messages
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can insert their own assistant messages" ON public.assistant_messages;
CREATE POLICY "Users can insert their own assistant messages"
  ON public.assistant_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1
      FROM public.assistant_conversations c
      WHERE c.id = conversation_id
        AND c.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Users can update their own assistant messages" ON public.assistant_messages;
CREATE POLICY "Users can update their own assistant messages"
  ON public.assistant_messages
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can delete their own assistant messages" ON public.assistant_messages;
CREATE POLICY "Users can delete their own assistant messages"
  ON public.assistant_messages
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

COMMENT ON TABLE public.assistant_messages IS
  'Ordered SABI AI Assistant messages including preparedDirectory practice decks and attached question handoffs.';

-- ============================================================================
-- 3. Per-User Study Vault State (Mistakes Vault, CBT History, Diagnostic Baseline)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_study_vault_state (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  mistakes_vault JSONB NOT NULL DEFAULT '[]'::jsonb,
  cbt_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  cbt_last_result JSONB,
  custom_practice_config JSONB,
  custom_practice_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  diagnostic_baseline JSONB,
  assistant_settings JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_study_vault_state_updated_at
  ON public.user_study_vault_state (updated_at DESC);

ALTER TABLE public.user_study_vault_state ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_study_vault_state FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_study_vault_state TO authenticated, service_role;

DROP POLICY IF EXISTS "Users can view their own study vault state" ON public.user_study_vault_state;
CREATE POLICY "Users can view their own study vault state"
  ON public.user_study_vault_state
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can insert their own study vault state" ON public.user_study_vault_state;
CREATE POLICY "Users can insert their own study vault state"
  ON public.user_study_vault_state
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can update their own study vault state" ON public.user_study_vault_state;
CREATE POLICY "Users can update their own study vault state"
  ON public.user_study_vault_state
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can delete their own study vault state" ON public.user_study_vault_state;
CREATE POLICY "Users can delete their own study vault state"
  ON public.user_study_vault_state
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

COMMENT ON TABLE public.user_study_vault_state IS
  'Cross-device cloud persistence for Mistakes Vault, CBT Mock History, Diagnostic Baseline, Custom Practice state, and Assistant preferences.';
