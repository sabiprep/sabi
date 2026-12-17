/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Stage 2 Cloud Sync Routes:
 * - /api/assistant/sessions (GET, POST, PATCH /:sessionId, DELETE /:sessionId, POST /bulk-delete)
 * - /api/study-vault (GET, PUT, PATCH)
 *
 * Every endpoint requires a verified Supabase Bearer token (`requireAuth`) and strictly
 * scopes all reads and writes to `req.user.id`.
 */
import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabaseAdmin';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { validateBody } from '../middleware/validate';

const AUTOMATED_COACH_SESSION_ID = 'sabi-automated-daily-coach';
const MAX_STORED_SESSIONS = 25;
const MAX_STORED_MESSAGES = 40;

const optionKeySchema = z.enum(['A', 'B', 'C', 'D']);

const optionsRecordSchema = z.strictObject({
  A: z.string().max(1200),
  B: z.string().max(1200),
  C: z.string().max(1200),
  D: z.string().max(1200),
});

const preparedQuestionItemSchema = z.strictObject({
  id: z.string().trim().min(1).max(140),
  subjectCanonical: z.string().trim().min(1).max(80),
  subjectLabel: z.string().trim().min(1).max(80),
  topicLabel: z.string().trim().min(1).max(180),
  question: z.string().min(1).max(4000),
  options: optionsRecordSchema,
  answer: optionKeySchema,
  explanationShort: z.string().max(2500).default(''),
  explanationFull: z.string().max(6000).default(''),
  explanationPidgin: z.string().max(6000).default(''),
  year: z.number().int().min(1970).max(2100).optional(),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
});

const preparedDirectorySchema = z.strictObject({
  directoryId: z.string().trim().min(1).max(160),
  subjectCanonical: z.string().trim().min(1).max(80),
  subjectLabel: z.string().trim().min(1).max(80),
  topicLabel: z.string().trim().min(1).max(180),
  targetCount: z.union([z.literal(15), z.literal(20), z.literal(30)]),
  questions: z.array(preparedQuestionItemSchema).max(30),
});

const attachedQuestionSchema = z.strictObject({
  questionId: z.string().trim().min(1).max(140),
  subject: z.string().trim().min(1).max(80),
  topic: z.string().trim().max(180),
  question: z.string().min(1).max(4000),
  options: optionsRecordSchema,
  correctOption: optionKeySchema,
  selectedOption: optionKeySchema.nullable(),
  section: z.string().max(4000).nullable().optional(),
  sourceMode: z.enum(['smart', 'custom', 'cbt_review', 'mistakes']),
});

const compactedAttachmentMetaSchema = z.strictObject({
  id: z.string().trim().min(1).max(120),
  kind: z.enum(['image', 'document']),
  name: z.string().trim().min(1).max(160),
  mimeType: z.string().trim().min(3).max(140),
  sizeBytes: z.number().int().min(0).max(12_000_000),
  thumbnailDataUrl: z.string().max(160_000).optional(),
  extractedText: z.string().max(6000).optional(),
});

const assistantMessageSchema = z.strictObject({
  id: z.string().trim().min(1).max(160),
  role: z.enum(['user', 'assistant']),
  text: z.string().min(1).max(24000),
  subject: z.string().trim().min(1).max(80).default('All Subjects'),
  topic: z.string().trim().max(180).nullable().optional(),
  createdAt: z.string().trim().max(64).optional(),
  creditSource: z
    .enum(['assistance', 'subscription', 'free_open_ai', 'free_fallback'])
    .nullable()
    .optional(),
  preparedDirectory: preparedDirectorySchema.nullable().optional(),
  attachedQuestion: attachedQuestionSchema.nullable().optional(),
  attachments: z.array(compactedAttachmentMetaSchema).max(6).optional(),
  isAutomatedCoachBriefing: z.boolean().optional(),
  coachBriefingDate: z.string().trim().max(32).nullable().optional(),
});

const assistantSessionSchema = z.strictObject({
  id: z.string().trim().min(1).max(140),
  title: z.string().trim().min(1).max(200),
  subject: z.string().trim().min(1).max(80).default('All Subjects'),
  topic: z.string().trim().max(180).nullable().optional(),
  createdAt: z.string().trim().max(64).optional(),
  updatedAt: z.string().trim().max(64).optional(),
  messages: z.array(assistantMessageSchema).max(MAX_STORED_MESSAGES).default([]),
  topicMemory: z.string().max(4000).nullable().optional(),
  isAutomatedCoach: z.boolean().optional(),
  isSaved: z.boolean().optional(),
  lastCoachBriefingDate: z.string().trim().max(32).nullable().optional(),
  awaitingUserReply: z.boolean().nullable().optional(),
  coachDayIndex: z.number().int().min(1).max(3650).nullable().optional(),
});

const upsertAssistantSessionsBodySchema = z.union([
  z.strictObject({
    sessions: z.array(assistantSessionSchema).min(1).max(MAX_STORED_SESSIONS),
  }),
  z.strictObject({
    session: assistantSessionSchema,
  }),
  assistantSessionSchema,
]);

const patchAssistantSessionBodySchema = z
  .strictObject({
    title: z.string().trim().min(1).max(200).optional(),
    subject: z.string().trim().min(1).max(80).optional(),
    topic: z.string().trim().max(180).nullable().optional(),
    topicMemory: z.string().max(4000).nullable().optional(),
    isSaved: z.boolean().optional(),
    isAutomatedCoach: z.boolean().optional(),
    lastCoachBriefingDate: z.string().trim().max(32).nullable().optional(),
    awaitingUserReply: z.boolean().nullable().optional(),
    coachDayIndex: z.number().int().min(1).max(3650).nullable().optional(),
    updatedAt: z.string().trim().max(64).optional(),
    messages: z.array(assistantMessageSchema).max(MAX_STORED_MESSAGES).optional(),
    appendMessage: assistantMessageSchema.optional(),
  })
  .refine(
    (v) =>
      v.title !== undefined ||
      v.subject !== undefined ||
      v.topic !== undefined ||
      v.topicMemory !== undefined ||
      v.isSaved !== undefined ||
      v.lastCoachBriefingDate !== undefined ||
      v.awaitingUserReply !== undefined ||
      v.coachDayIndex !== undefined ||
      v.messages !== undefined ||
      v.appendMessage !== undefined,
    { message: 'Provide at least one session field or message update.' }
  );

const bulkDeleteSessionsSchema = z.strictObject({
  sessionIds: z.array(z.string().trim().min(1).max(140)).min(1).max(50),
});

const mistakeVaultEntrySchema = z.object({
  questionId: z.string().trim().min(1).max(140),
  subjectCanonical: z.string().trim().min(1).max(80),
  subjectLabel: z.string().trim().min(1).max(80),
  topicLabel: z.string().trim().min(1).max(180),
  section: z.string().max(4000).nullable().optional(),
  imageUrl: z.string().max(2000).nullable().optional(),
  mediaType: z.enum(['none', 'table', 'chart', 'svg', 'image']).optional(),
  mediaPayload: z.record(z.string(), z.unknown()).nullable().optional(),
  question: z.string().min(1).max(4000),
  options: optionsRecordSchema,
  answer: optionKeySchema,
  lastSelectedOption: optionKeySchema.optional(),
  explanationShort: z.string().max(2500).default(''),
  explanationFull: z.string().max(6000).default(''),
  explanationPidgin: z.string().max(6000).default(''),
  missedCount: z.number().int().min(1).max(1000),
  lastMissedAt: z.string().trim().max(64),
});

const cbtSubjectScoreSchema = z.object({
  subjectCanonical: z.string().trim().min(1).max(80),
  subjectLabel: z.string().trim().min(1).max(80),
  correct: z.number().int().min(0).max(200),
  total: z.number().int().min(0).max(200),
  answered: z.number().int().min(0).max(200),
  scaledScore100: z.number().min(0).max(100),
});

const cbtMockResultSchema = z.object({
  id: z.string().trim().min(1).max(140),
  preset: z.enum(['full_180', 'quick_40']),
  sourceMode: z.enum(['shuffle', 'year']).optional(),
  selectedYear: z.number().int().min(1970).max(2100).nullable().optional(),
  title: z.string().trim().min(1).max(200),
  completedAt: z.string().trim().max(64),
  totalQuestions: z.number().int().min(1).max(250),
  answeredCount: z.number().int().min(0).max(250),
  correctCount: z.number().int().min(0).max(250),
  accuracyPercent: z.number().min(0).max(100),
  scaledUtme400: z.number().min(0).max(400),
  durationUsedSeconds: z.number().int().min(0).max(86400),
  timeLimitSeconds: z.number().int().min(0).max(86400),
  subjectScores: z.array(cbtSubjectScoreSchema).max(6),
  weakestSubjectCanonical: z.string().trim().min(1).max(80),
  weakestSubjectLabel: z.string().trim().min(1).max(80),
  reviewItems: z.array(z.record(z.string(), z.unknown())).max(180).default([]),
});

const customPracticeConfigSchema = z.object({
  subjects: z.array(z.string().trim().min(1).max(80)).max(6),
  topics: z.array(z.string().trim().min(1).max(180)).max(30),
  questionCount: z.number().int().min(1).max(180),
  difficulty: z.enum(['mix', 'easy', 'medium', 'hard']),
  sourcePool: z.enum(['adaptive_twins', 'original_past_years']).optional(),
  feedbackTiming: z.enum(['instant', 'end']),
  timerMinutes: z.number().int().min(1).max(240).nullable(),
  onlyMistakesOrSaved: z.boolean().optional(),
});

const customRunSummarySchema = z.object({
  id: z.string().trim().min(1).max(140),
  completedAt: z.string().trim().max(64),
  subjectsLabel: z.string().trim().min(1).max(200),
  correctCount: z.number().int().min(0).max(250),
  totalQuestions: z.number().int().min(1).max(250),
  accuracyPercent: z.number().min(0).max(100),
});

const diagnosticBaselineSchema = z.object({
  completedAt: z.string().trim().max(64),
  overallPercent: z.number().min(0).max(100),
  subjectMastery: z.record(z.string().trim().min(1).max(80), z.number().min(0).max(100)),
  weakestSubjectCanonical: z.string().trim().min(1).max(80),
  weakestSubjectLabel: z.string().trim().min(1).max(80),
  totalQuestions: z.number().int().min(1).max(100),
  correctCount: z.number().int().min(0).max(100),
});

const assistantSettingsSchema = z.strictObject({
  language: z.enum(['english', 'pidgin']),
  explanationDepth: z.enum(['detailed', 'short']),
  defaultSubject: z.string().trim().min(1).max(80),
});

export const studyVaultUpdateSchema = z
  .strictObject({
    mistakesVault: z.array(mistakeVaultEntrySchema).max(60).optional(),
    cbtHistory: z.array(cbtMockResultSchema).max(12).optional(),
    cbtLastResult: cbtMockResultSchema.nullable().optional(),
    customPracticeConfig: customPracticeConfigSchema.nullable().optional(),
    customPracticeHistory: z.array(customRunSummarySchema).max(8).optional(),
    diagnosticBaseline: diagnosticBaselineSchema.nullable().optional(),
    assistantSettings: assistantSettingsSchema.nullable().optional(),
  })
  .refine(
    (v) =>
      v.mistakesVault !== undefined ||
      v.cbtHistory !== undefined ||
      v.cbtLastResult !== undefined ||
      v.customPracticeConfig !== undefined ||
      v.customPracticeHistory !== undefined ||
      v.diagnosticBaseline !== undefined ||
      v.assistantSettings !== undefined,
    { message: 'Provide at least one study vault section to sync.' }
  );

type ValidatedSession = z.infer<typeof assistantSessionSchema>;
type ValidatedMessage = z.infer<typeof assistantMessageSchema>;

function isMissingCloudSyncTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  return /relation .* does not exist|could not find the table .* in the schema cache/i.test(
    String(err.message || '')
  );
}

function normalizeIsoTimestamp(value?: string | null): string {
  if (value && !Number.isNaN(Date.parse(value))) {
    return new Date(value).toISOString();
  }
  return new Date().toISOString();
}

function mapMessageRowToClient(row: Record<string, any>) {
  return {
    id: String(row.client_message_id || row.id),
    role: row.role === 'user' ? 'user' : 'assistant',
    text: String(row.message_text || ''),
    subject: String(row.subject || 'All Subjects'),
    ...(row.topic ? { topic: String(row.topic) } : {}),
    createdAt: normalizeIsoTimestamp(row.created_at),
    ...(row.credit_source ? { creditSource: row.credit_source } : {}),
    ...(row.prepared_directory ? { preparedDirectory: row.prepared_directory } : {}),
    ...(row.attached_question ? { attachedQuestion: row.attached_question } : {}),
    ...(row.is_automated_coach_briefing ? { isAutomatedCoachBriefing: true } : {}),
    ...(row.coach_briefing_date ? { coachBriefingDate: String(row.coach_briefing_date) } : {}),
  };
}

function mapConversationRowToClient(row: Record<string, any>, messages: Record<string, any>[]) {
  const clientId = String(row.client_session_id || row.id);
  const isCoach = Boolean(row.is_automated_coach || clientId === AUTOMATED_COACH_SESSION_ID);
  return {
    id: clientId,
    title: String(row.title || 'New SABI Chat'),
    subject: String(row.subject || 'All Subjects'),
    ...(row.topic ? { topic: String(row.topic) } : {}),
    createdAt: normalizeIsoTimestamp(row.created_at),
    updatedAt: normalizeIsoTimestamp(row.updated_at),
    messages: messages.map(mapMessageRowToClient),
    ...(row.topic_memory ? { topicMemory: String(row.topic_memory) } : {}),
    isAutomatedCoach: isCoach,
    isSaved: Boolean(row.is_saved || isCoach),
    ...(row.last_coach_briefing_date
      ? { lastCoachBriefingDate: String(row.last_coach_briefing_date) }
      : {}),
    ...(typeof row.awaiting_user_reply === 'boolean'
      ? { awaitingUserReply: row.awaiting_user_reply }
      : {}),
    ...(typeof row.coach_day_index === 'number' ? { coachDayIndex: row.coach_day_index } : {}),
  };
}

function sortSessionsForClient<T extends { id: string; isAutomatedCoach?: boolean; isSaved?: boolean; updatedAt: string }>(
  sessions: T[]
): T[] {
  return [...sessions].sort((a, b) => {
    const aCoach = Boolean(a.isAutomatedCoach || a.id === AUTOMATED_COACH_SESSION_ID);
    const bCoach = Boolean(b.isAutomatedCoach || b.id === AUTOMATED_COACH_SESSION_ID);
    if (aCoach !== bCoach) return aCoach ? -1 : 1;

    const aSaved = Boolean(a.isSaved);
    const bSaved = Boolean(b.isSaved);
    if (aSaved !== bSaved) return aSaved ? -1 : 1;

    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

async function syncConversationMessages(
  userId: string,
  conversationUuid: string,
  messages: ValidatedMessage[]
): Promise<{ error: any }> {
  const trimmed = messages.slice(-MAX_STORED_MESSAGES);
  if (trimmed.length === 0) {
    const { error: clearErr } = await supabaseAdmin
      .from('assistant_messages')
      .delete()
      .eq('user_id', userId)
      .eq('conversation_id', conversationUuid);
    return { error: clearErr };
  }

  const rows = trimmed.map((msg, idx) => ({
    conversation_id: conversationUuid,
    user_id: userId,
    client_message_id: msg.id,
    role: msg.role,
    message_text: msg.text,
    subject: msg.subject || 'All Subjects',
    topic: msg.topic ?? null,
    credit_source: msg.creditSource ?? null,
    prepared_directory: msg.preparedDirectory ?? null,
    attached_question: msg.attachedQuestion ?? null,
    is_automated_coach_briefing: Boolean(msg.isAutomatedCoachBriefing),
    coach_briefing_date: msg.coachBriefingDate ?? null,
    sequence_no: idx,
    created_at: normalizeIsoTimestamp(msg.createdAt),
  }));

  const { error: upsertErr } = await supabaseAdmin
    .from('assistant_messages')
    .upsert(rows, { onConflict: 'user_id,conversation_id,client_message_id' });

  return { error: upsertErr };
}

async function upsertSingleAssistantSession(
  userId: string,
  session: ValidatedSession
): Promise<{ conversationId: string | null; error: any }> {
  const isCoach = Boolean(session.isAutomatedCoach || session.id === AUTOMATED_COACH_SESSION_ID);
  const convRow = {
    user_id: userId,
    client_session_id: session.id,
    title: session.title,
    subject: session.subject || 'All Subjects',
    topic: session.topic ?? null,
    topic_memory: session.topicMemory ?? null,
    is_automated_coach: isCoach,
    is_saved: Boolean(session.isSaved || isCoach),
    last_coach_briefing_date: session.lastCoachBriefingDate ?? null,
    awaiting_user_reply:
      typeof session.awaitingUserReply === 'boolean' ? session.awaitingUserReply : null,
    coach_day_index: typeof session.coachDayIndex === 'number' ? session.coachDayIndex : null,
    created_at: normalizeIsoTimestamp(session.createdAt),
    updated_at: normalizeIsoTimestamp(session.updatedAt),
  };

  const { data: upsertedConv, error: convErr } = await supabaseAdmin
    .from('assistant_conversations')
    .upsert(convRow, { onConflict: 'user_id,client_session_id' })
    .select('id, client_session_id')
    .maybeSingle();

  if (convErr || !upsertedConv?.id) {
    return { conversationId: null, error: convErr || new Error('Failed to save assistant conversation.') };
  }

  const { error: msgErr } = await syncConversationMessages(
    userId,
    String(upsertedConv.id),
    session.messages || []
  );

  if (msgErr) {
    return { conversationId: String(upsertedConv.id), error: msgErr };
  }

  return { conversationId: String(upsertedConv.id), error: null };
}

function mapVaultRowToClient(row: Record<string, any> | null) {
  if (!row) {
    return {
      mistakesVault: [],
      cbtHistory: [],
      cbtLastResult: null,
      customPracticeConfig: null,
      customPracticeHistory: [],
      diagnosticBaseline: null,
      assistantSettings: null,
      updatedAt: null,
    };
  }
  return {
    mistakesVault: Array.isArray(row.mistakes_vault) ? row.mistakes_vault : [],
    cbtHistory: Array.isArray(row.cbt_history) ? row.cbt_history : [],
    cbtLastResult: row.cbt_last_result && typeof row.cbt_last_result === 'object' ? row.cbt_last_result : null,
    customPracticeConfig:
      row.custom_practice_config && typeof row.custom_practice_config === 'object'
        ? row.custom_practice_config
        : null,
    customPracticeHistory: Array.isArray(row.custom_practice_history)
      ? row.custom_practice_history
      : [],
    diagnosticBaseline:
      row.diagnostic_baseline && typeof row.diagnostic_baseline === 'object'
        ? row.diagnostic_baseline
        : null,
    assistantSettings:
      row.assistant_settings && typeof row.assistant_settings === 'object'
        ? row.assistant_settings
        : null,
    updatedAt: row.updated_at ? normalizeIsoTimestamp(row.updated_at) : null,
  };
}

// ============================================================================
// 1. SABI AI Assistant Sessions Router (/api/assistant/sessions)
// ============================================================================
export const assistantSessionsRouter = Router();

assistantSessionsRouter.get('/', requireAuth, async (req, res) => {
  const user = (req as AuthenticatedRequest).user!;
  try {
    const { data: conversations, error: convErr } = await supabaseAdmin
      .from('assistant_conversations')
      .select(
        'id, client_session_id, title, subject, topic, topic_memory, is_automated_coach, is_saved, last_coach_briefing_date, awaiting_user_reply, coach_day_index, created_at, updated_at'
      )
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(MAX_STORED_SESSIONS);

    if (convErr) {
      if (isMissingCloudSyncTableError(convErr)) {
        res.set('Cache-Control', 'no-store');
        return res.json({ status: 'ok', synced: false, sessions: [] });
      }
      return res
        .status(500)
        .json({ error: convErr.message || 'Failed to load assistant sessions.' });
    }

    const convList = Array.isArray(conversations) ? conversations : [];
    if (convList.length === 0) {
      res.set('Cache-Control', 'no-store');
      return res.json({ status: 'ok', synced: true, sessions: [] });
    }

    const convIds = convList.map((c: any) => String(c.id));
    const { data: messages, error: msgErr } = await supabaseAdmin
      .from('assistant_messages')
      .select(
        'id, conversation_id, client_message_id, role, message_text, subject, topic, credit_source, prepared_directory, attached_question, is_automated_coach_briefing, coach_briefing_date, sequence_no, created_at'
      )
      .eq('user_id', user.id)
      .in('conversation_id', convIds)
      .order('sequence_no', { ascending: true })
      .order('created_at', { ascending: true });

    if (msgErr) {
      if (isMissingCloudSyncTableError(msgErr)) {
        res.set('Cache-Control', 'no-store');
        return res.json({ status: 'ok', synced: false, sessions: [] });
      }
      return res
        .status(500)
        .json({ error: msgErr.message || 'Failed to load assistant messages.' });
    }

    const byConvId = new Map<string, Record<string, any>[]>();
    for (const msg of Array.isArray(messages) ? messages : []) {
      const cid = String((msg as any).conversation_id);
      const list = byConvId.get(cid) || [];
      list.push(msg as Record<string, any>);
      byConvId.set(cid, list);
    }

    const hydrated = sortSessionsForClient(
      convList.map((conv: any) =>
        mapConversationRowToClient(conv, byConvId.get(String(conv.id)) || [])
      )
    );

    res.set('Cache-Control', 'no-store');
    return res.json({ status: 'ok', synced: true, sessions: hydrated });
  } catch (err: any) {
    return res
      .status(500)
      .json({ error: err?.message || 'Failed to load assistant sessions.' });
  }
});

assistantSessionsRouter.post(
  '/',
  requireAuth,
  validateBody(upsertAssistantSessionsBodySchema),
  async (req, res) => {
    const user = (req as AuthenticatedRequest).user!;
    const body = req.body as z.infer<typeof upsertAssistantSessionsBodySchema>;
    const sessionsToSave: ValidatedSession[] =
      'sessions' in body ? body.sessions : 'session' in body ? [body.session] : [body];

    try {
      const savedIds: string[] = [];
      for (const session of sessionsToSave.slice(0, MAX_STORED_SESSIONS)) {
        const { error } = await upsertSingleAssistantSession(user.id, session);
        if (error) {
          if (isMissingCloudSyncTableError(error)) {
            res.set('Cache-Control', 'no-store');
            return res.status(503).json({
              code: 'CLOUD_SYNC_SCHEMA_PENDING',
              error: 'Cloud chat sync tables are pending database migration.',
            });
          }
          return res
            .status(500)
            .json({ error: error.message || 'Failed to save assistant session.' });
        }
        savedIds.push(session.id);
      }

      res.set('Cache-Control', 'no-store');
      return res.json({
        status: 'saved',
        synced: true,
        savedSessionIds: savedIds,
      });
    } catch (err: any) {
      return res
        .status(500)
        .json({ error: err?.message || 'Failed to save assistant session.' });
    }
  }
);

assistantSessionsRouter.post(
  '/bulk-delete',
  requireAuth,
  validateBody(bulkDeleteSessionsSchema),
  async (req, res) => {
    const user = (req as AuthenticatedRequest).user!;
    const rawIds: string[] = req.body.sessionIds;
    const deletableIds = rawIds.filter((id) => id !== AUTOMATED_COACH_SESSION_ID);

    if (deletableIds.length === 0) {
      res.set('Cache-Control', 'no-store');
      return res.json({ status: 'deleted', deletedSessionIds: [] });
    }

    try {
      const { error } = await supabaseAdmin
        .from('assistant_conversations')
        .delete()
        .eq('user_id', user.id)
        .in('client_session_id', deletableIds);

      if (error) {
        if (isMissingCloudSyncTableError(error)) {
          res.set('Cache-Control', 'no-store');
          return res.json({ status: 'deleted', synced: false, deletedSessionIds: [] });
        }
        return res
          .status(500)
          .json({ error: error.message || 'Failed to delete assistant sessions.' });
      }

      res.set('Cache-Control', 'no-store');
      return res.json({ status: 'deleted', synced: true, deletedSessionIds: deletableIds });
    } catch (err: any) {
      return res
        .status(500)
        .json({ error: err?.message || 'Failed to delete assistant sessions.' });
    }
  }
);

assistantSessionsRouter.patch(
  '/:sessionId',
  requireAuth,
  validateBody(patchAssistantSessionBodySchema),
  async (req, res) => {
    const user = (req as AuthenticatedRequest).user!;
    const sessionId = String(req.params.sessionId || '').trim().slice(0, 140);
    if (!sessionId) {
      return res.status(400).json({ error: 'A valid sessionId is required.' });
    }

    const patch = req.body as z.infer<typeof patchAssistantSessionBodySchema>;
    const nowIso = normalizeIsoTimestamp(patch.updatedAt);

    try {
      const { data: existingConv, error: lookupErr } = await supabaseAdmin
        .from('assistant_conversations')
        .select('id, client_session_id, is_automated_coach')
        .eq('user_id', user.id)
        .eq('client_session_id', sessionId)
        .maybeSingle();

      if (lookupErr) {
        if (isMissingCloudSyncTableError(lookupErr)) {
          res.set('Cache-Control', 'no-store');
          return res.status(503).json({
            code: 'CLOUD_SYNC_SCHEMA_PENDING',
            error: 'Cloud chat sync tables are pending database migration.',
          });
        }
        return res
          .status(500)
          .json({ error: lookupErr.message || 'Failed to locate assistant session.' });
      }

      let conversationUuid = existingConv?.id ? String(existingConv.id) : null;
      const isCoach = Boolean(
        existingConv?.is_automated_coach ||
          patch.isAutomatedCoach ||
          sessionId === AUTOMATED_COACH_SESSION_ID
      );

      if (!conversationUuid) {
        const { data: created, error: createErr } = await supabaseAdmin
          .from('assistant_conversations')
          .upsert(
            {
              user_id: user.id,
              client_session_id: sessionId,
              title: patch.title || (isCoach ? 'SABI AI Daily Coach' : 'New SABI Chat'),
              subject: patch.subject || 'All Subjects',
              topic: patch.topic ?? null,
              topic_memory: patch.topicMemory ?? null,
              is_automated_coach: isCoach,
              is_saved: Boolean(patch.isSaved || isCoach),
              last_coach_briefing_date: patch.lastCoachBriefingDate ?? null,
              awaiting_user_reply:
                typeof patch.awaitingUserReply === 'boolean' ? patch.awaitingUserReply : null,
              coach_day_index:
                typeof patch.coachDayIndex === 'number' ? patch.coachDayIndex : null,
              created_at: nowIso,
              updated_at: nowIso,
            },
            { onConflict: 'user_id,client_session_id' }
          )
          .select('id')
          .maybeSingle();

        if (createErr || !created?.id) {
          return res
            .status(500)
            .json({ error: createErr?.message || 'Failed to create assistant session.' });
        }
        conversationUuid = String(created.id);
      } else {
        const updateFields: Record<string, unknown> = {
          updated_at: nowIso,
        };
        if (patch.title !== undefined) updateFields.title = patch.title;
        if (patch.subject !== undefined) updateFields.subject = patch.subject;
        if (patch.topic !== undefined) updateFields.topic = patch.topic;
        if (patch.topicMemory !== undefined) updateFields.topic_memory = patch.topicMemory;
        if (patch.isSaved !== undefined) updateFields.is_saved = isCoach ? true : patch.isSaved;
        if (patch.lastCoachBriefingDate !== undefined) {
          updateFields.last_coach_briefing_date = patch.lastCoachBriefingDate;
        }
        if (patch.awaitingUserReply !== undefined) {
          updateFields.awaiting_user_reply = patch.awaitingUserReply;
        }
        if (patch.coachDayIndex !== undefined) {
          updateFields.coach_day_index = patch.coachDayIndex;
        }

        const { error: updateErr } = await supabaseAdmin
          .from('assistant_conversations')
          .update(updateFields)
          .eq('user_id', user.id)
          .eq('id', conversationUuid);

        if (updateErr) {
          return res
            .status(500)
            .json({ error: updateErr.message || 'Failed to update assistant session.' });
        }
      }

      if (patch.messages !== undefined) {
        const { error: syncErr } = await syncConversationMessages(
          user.id,
          conversationUuid,
          patch.messages
        );
        if (syncErr) {
          return res
            .status(500)
            .json({ error: syncErr.message || 'Failed to sync session messages.' });
        }
      } else if (patch.appendMessage) {
        const msg = patch.appendMessage;
        const { error: appendErr } = await supabaseAdmin
          .from('assistant_messages')
          .upsert(
            {
              conversation_id: conversationUuid,
              user_id: user.id,
              client_message_id: msg.id,
              role: msg.role,
              message_text: msg.text,
              subject: msg.subject || 'All Subjects',
              topic: msg.topic ?? null,
              credit_source: msg.creditSource ?? null,
              prepared_directory: msg.preparedDirectory ?? null,
              attached_question: msg.attachedQuestion ?? null,
              is_automated_coach_briefing: Boolean(msg.isAutomatedCoachBriefing),
              coach_briefing_date: msg.coachBriefingDate ?? null,
              sequence_no: Math.floor(Date.now() / 1000) % 2147483647,
              created_at: normalizeIsoTimestamp(msg.createdAt),
            },
            { onConflict: 'user_id,conversation_id,client_message_id' }
          );

        if (appendErr) {
          return res
            .status(500)
            .json({ error: appendErr.message || 'Failed to append assistant message.' });
        }
      }

      res.set('Cache-Control', 'no-store');
      return res.json({ status: 'updated', synced: true, sessionId });
    } catch (err: any) {
      return res
        .status(500)
        .json({ error: err?.message || 'Failed to update assistant session.' });
    }
  }
);

assistantSessionsRouter.delete('/:sessionId', requireAuth, async (req, res) => {
  const user = (req as AuthenticatedRequest).user!;
  const sessionId = String(req.params.sessionId || '').trim().slice(0, 140);
  if (!sessionId) {
    return res.status(400).json({ error: 'A valid sessionId is required.' });
  }

  try {
    if (sessionId === AUTOMATED_COACH_SESSION_ID) {
      const { data: coachConv, error: lookupErr } = await supabaseAdmin
        .from('assistant_conversations')
        .select('id')
        .eq('user_id', user.id)
        .eq('client_session_id', AUTOMATED_COACH_SESSION_ID)
        .maybeSingle();

      if (lookupErr) {
        if (isMissingCloudSyncTableError(lookupErr)) {
          res.set('Cache-Control', 'no-store');
          return res.json({ status: 'cleared', synced: false, sessionId });
        }
        return res
          .status(500)
          .json({ error: lookupErr.message || 'Failed to clear coach session.' });
      }

      if (coachConv?.id) {
        await supabaseAdmin
          .from('assistant_messages')
          .delete()
          .eq('user_id', user.id)
          .eq('conversation_id', coachConv.id);
      }

      res.set('Cache-Control', 'no-store');
      return res.json({ status: 'cleared', synced: true, sessionId });
    }

    const { error } = await supabaseAdmin
      .from('assistant_conversations')
      .delete()
      .eq('user_id', user.id)
      .eq('client_session_id', sessionId);

    if (error) {
      if (isMissingCloudSyncTableError(error)) {
        res.set('Cache-Control', 'no-store');
        return res.json({ status: 'deleted', synced: false, sessionId });
      }
      return res
        .status(500)
        .json({ error: error.message || 'Failed to delete assistant session.' });
    }

    res.set('Cache-Control', 'no-store');
    return res.json({ status: 'deleted', synced: true, sessionId });
  } catch (err: any) {
    return res
      .status(500)
      .json({ error: err?.message || 'Failed to delete assistant session.' });
  }
});

// ============================================================================
// 2. Per-User Study Vault Router (/api/study-vault)
//    Persists Mistakes Vault, CBT History, Diagnostic Baseline & Custom Config
// ============================================================================
export const studyVaultRouter = Router();

studyVaultRouter.get('/', requireAuth, async (req, res) => {
  const user = (req as AuthenticatedRequest).user!;
  try {
    const { data, error } = await supabaseAdmin
      .from('user_study_vault_state')
      .select(
        'user_id, mistakes_vault, cbt_history, cbt_last_result, custom_practice_config, custom_practice_history, diagnostic_baseline, assistant_settings, updated_at'
      )
      .eq('user_id', user.id)
      .maybeSingle();

    if (error) {
      if (isMissingCloudSyncTableError(error)) {
        res.set('Cache-Control', 'no-store');
        return res.json({ status: 'ok', synced: false, vault: mapVaultRowToClient(null) });
      }
      return res
        .status(500)
        .json({ error: error.message || 'Failed to load study vault state.' });
    }

    res.set('Cache-Control', 'no-store');
    return res.json({
      status: 'ok',
      synced: true,
      vault: mapVaultRowToClient(data as Record<string, any> | null),
    });
  } catch (err: any) {
    return res
      .status(500)
      .json({ error: err?.message || 'Failed to load study vault state.' });
  }
});

async function handleUpsertStudyVault(
  req: import('express').Request,
  res: import('express').Response
) {
  const user = (req as AuthenticatedRequest).user!;
  const body = req.body as z.infer<typeof studyVaultUpdateSchema>;

  try {
    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('user_study_vault_state')
      .select(
        'user_id, mistakes_vault, cbt_history, cbt_last_result, custom_practice_config, custom_practice_history, diagnostic_baseline, assistant_settings'
      )
      .eq('user_id', user.id)
      .maybeSingle();

    if (fetchErr) {
      if (isMissingCloudSyncTableError(fetchErr)) {
        res.set('Cache-Control', 'no-store');
        return res.status(503).json({
          code: 'CLOUD_SYNC_SCHEMA_PENDING',
          error: 'Study vault cloud sync table is pending database migration.',
        });
      }
      return res
        .status(500)
        .json({ error: fetchErr.message || 'Failed to read existing study vault state.' });
    }

    const base = (existing || {}) as Record<string, any>;
    const nowIso = new Date().toISOString();
    const upsertRow = {
      user_id: user.id,
      mistakes_vault:
        body.mistakesVault !== undefined
          ? body.mistakesVault
          : Array.isArray(base.mistakes_vault)
          ? base.mistakes_vault
          : [],
      cbt_history:
        body.cbtHistory !== undefined
          ? body.cbtHistory
          : Array.isArray(base.cbt_history)
          ? base.cbt_history
          : [],
      cbt_last_result:
        body.cbtLastResult !== undefined ? body.cbtLastResult : base.cbt_last_result ?? null,
      custom_practice_config:
        body.customPracticeConfig !== undefined
          ? body.customPracticeConfig
          : base.custom_practice_config ?? null,
      custom_practice_history:
        body.customPracticeHistory !== undefined
          ? body.customPracticeHistory
          : Array.isArray(base.custom_practice_history)
          ? base.custom_practice_history
          : [],
      diagnostic_baseline:
        body.diagnosticBaseline !== undefined
          ? body.diagnosticBaseline
          : base.diagnostic_baseline ?? null,
      assistant_settings:
        body.assistantSettings !== undefined
          ? body.assistantSettings
          : base.assistant_settings ?? null,
      updated_at: nowIso,
    };

    const { data: saved, error: saveErr } = await supabaseAdmin
      .from('user_study_vault_state')
      .upsert(upsertRow, { onConflict: 'user_id' })
      .select(
        'user_id, mistakes_vault, cbt_history, cbt_last_result, custom_practice_config, custom_practice_history, diagnostic_baseline, assistant_settings, updated_at'
      )
      .maybeSingle();

    if (saveErr) {
      if (isMissingCloudSyncTableError(saveErr)) {
        res.set('Cache-Control', 'no-store');
        return res.status(503).json({
          code: 'CLOUD_SYNC_SCHEMA_PENDING',
          error: 'Study vault cloud sync table is pending database migration.',
        });
      }
      return res
        .status(500)
        .json({ error: saveErr.message || 'Failed to persist study vault state.' });
    }

    res.set('Cache-Control', 'no-store');
    return res.json({
      status: 'saved',
      synced: true,
      vault: mapVaultRowToClient((saved as Record<string, any> | null) || upsertRow),
    });
  } catch (err: any) {
    return res
      .status(500)
      .json({ error: err?.message || 'Failed to persist study vault state.' });
  }
}

studyVaultRouter.put('/', requireAuth, validateBody(studyVaultUpdateSchema), handleUpsertStudyVault);
studyVaultRouter.patch(
  '/',
  requireAuth,
  validateBody(studyVaultUpdateSchema),
  handleUpsertStudyVault
);
