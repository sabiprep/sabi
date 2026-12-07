/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Stage 2 Server Tests:
 * - Supabase migration integrity (assistant_conversations, assistant_messages, user_study_vault_state + RLS)
 * - /api/assistant/sessions GET, POST, PATCH, DELETE, bulk-delete with strict user isolation
 * - /api/study-vault GET, PUT, PATCH partial-merge persistence
 * - PUT /api/profile/me aiConfig cloud persistence (preserving live_progress & rejecting privileged keys)
 */
process.env.NODE_ENV = 'test';
process.env.VERCEL = '1';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://test-project.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-role-key';
process.env.SABI_APP_URL = 'https://sabi-test-app.example.com';

import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

interface MockDbState {
  authUsersByToken: Record<string, { id: string; email: string }>;
  profilesById: Record<string, Record<string, any>>;
  conversations: Record<string, any>[];
  messages: Record<string, any>[];
  vaultsByUserId: Record<string, Record<string, any>>;
  nextUuidCounter: number;
}

const db: MockDbState = {
  authUsersByToken: {},
  profilesById: {},
  conversations: [],
  messages: [],
  vaultsByUserId: {},
  nextUuidCounter: 1,
};

function makeTableQuery(table: string) {
  let action: 'select' | 'upsert' | 'update' | 'delete' = 'select';
  let payload: any = null;
  const eqFilters: Record<string, unknown> = {};
  const inFilters: Record<string, unknown[]> = {};

  const matches = (row: Record<string, any>) => {
    for (const [k, v] of Object.entries(eqFilters)) {
      if (row[k] !== v) return false;
    }
    for (const [k, list] of Object.entries(inFilters)) {
      if (!list.includes(row[k])) return false;
    }
    return true;
  };

  const execute = async (): Promise<{ data: any; error: any }> => {
    if (table === 'profiles') {
      if (action === 'select') {
        const id = String(eqFilters.id || '');
        return { data: db.profilesById[id] || null, error: null };
      }
      if (action === 'update') {
        const id = String(eqFilters.id || '');
        if (!db.profilesById[id]) return { data: null, error: null };
        db.profilesById[id] = { ...db.profilesById[id], ...payload };
        return { data: db.profilesById[id], error: null };
      }
      return { data: null, error: null };
    }

    if (table === 'assistant_conversations') {
      if (action === 'select') {
        return { data: db.conversations.filter(matches), error: null };
      }
      if (action === 'upsert') {
        const rows = Array.isArray(payload) ? payload : [payload];
        const saved: any[] = [];
        for (const r of rows) {
          const idx = db.conversations.findIndex(
            (c) => c.user_id === r.user_id && c.client_session_id === r.client_session_id
          );
          if (idx >= 0) {
            db.conversations[idx] = { ...db.conversations[idx], ...r };
            saved.push(db.conversations[idx]);
          } else {
            const created = {
              id: `conv-uuid-${db.nextUuidCounter++}`,
              ...r,
            };
            db.conversations.push(created);
            saved.push(created);
          }
        }
        return { data: Array.isArray(payload) ? saved : saved[0], error: null };
      }
      if (action === 'update') {
        const updated: any[] = [];
        db.conversations = db.conversations.map((c) => {
          if (!matches(c)) return c;
          const next = { ...c, ...payload };
          updated.push(next);
          return next;
        });
        return { data: updated[0] || null, error: null };
      }
      if (action === 'delete') {
        const removedIds = db.conversations.filter(matches).map((c) => c.id);
        db.conversations = db.conversations.filter((c) => !matches(c));
        db.messages = db.messages.filter((m) => !removedIds.includes(m.conversation_id));
        return { data: null, error: null };
      }
    }

    if (table === 'assistant_messages') {
      if (action === 'select') {
        const rows = db.messages
          .filter(matches)
          .sort((a, b) => (a.sequence_no ?? 0) - (b.sequence_no ?? 0));
        return { data: rows, error: null };
      }
      if (action === 'upsert') {
        const rows = Array.isArray(payload) ? payload : [payload];
        for (const r of rows) {
          const idx = db.messages.findIndex(
            (m) =>
              m.user_id === r.user_id &&
              m.conversation_id === r.conversation_id &&
              m.client_message_id === r.client_message_id
          );
          if (idx >= 0) {
            db.messages[idx] = { ...db.messages[idx], ...r };
          } else {
            db.messages.push({ id: `msg-uuid-${db.nextUuidCounter++}`, ...r });
          }
        }
        return { data: rows, error: null };
      }
      if (action === 'delete') {
        db.messages = db.messages.filter((m) => !matches(m));
        return { data: null, error: null };
      }
    }

    if (table === 'user_study_vault_state') {
      if (action === 'select') {
        const uid = String(eqFilters.user_id || '');
        return { data: db.vaultsByUserId[uid] || null, error: null };
      }
      if (action === 'upsert') {
        const uid = String(payload.user_id || '');
        db.vaultsByUserId[uid] = { ...payload };
        return { data: db.vaultsByUserId[uid], error: null };
      }
    }

    return { data: null, error: null };
  };

  const query: any = {
    select: () => query,
    eq: (col: string, val: unknown) => {
      eqFilters[col] = val;
      return query;
    },
    in: (col: string, vals: unknown[]) => {
      inFilters[col] = vals;
      return query;
    },
    order: () => query,
    limit: () => query,
    upsert: (data: any) => {
      action = 'upsert';
      payload = data;
      return query;
    },
    update: (data: any) => {
      action = 'update';
      payload = data;
      return query;
    },
    delete: () => {
      action = 'delete';
      return query;
    },
    maybeSingle: async () => {
      const res = await execute();
      if (Array.isArray(res.data)) {
        return { data: res.data[0] || null, error: res.error };
      }
      return res;
    },
    single: async () => query.maybeSingle(),
    then: (resolve: any, reject?: any) => execute().then(resolve, reject),
  };

  return query;
}

let app: import('express').Express;
let supabaseAdminClient: typeof import('./lib/supabaseAdmin').supabaseAdmin;

beforeAll(async () => {
  const [serverMod, adminMod] = await Promise.all([
    import('../server'),
    import('./lib/supabaseAdmin'),
  ]);
  app = serverMod.app;
  supabaseAdminClient = adminMod.supabaseAdmin;
});

describe('Stage 2 — Cloud Sync for SABI AI Chats, Study Vaults & AI Studio Config', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    db.conversations = [];
    db.messages = [];
    db.vaultsByUserId = {};
    db.nextUuidCounter = 1;
    db.authUsersByToken = {
      'token-student-a': { id: 'student-a-uid', email: 'ada@sabi.ng' },
      'token-student-b': { id: 'student-b-uid', email: 'musa@sabi.ng' },
    };
    db.profilesById = {
      'student-a-uid': {
        id: 'student-a-uid',
        email: 'ada@sabi.ng',
        sabi_unique_id: '1234A',
        full_name: 'Adaobi Nwosu',
        phone: '+2348011111111',
        state_of_origin: 'Enugu',
        auth_providers: ['email'],
        onboarding_completed: true,
        registered_subjects: ['English Language', 'Biology', 'Chemistry', 'Physics'],
        target_score: 340,
        onboarding_answers: {
          targetCourse: 'Medicine',
          live_progress: { xp: 980, streakDays: 4 },
        },
      },
    };

    vi.spyOn(supabaseAdminClient.auth, 'getUser').mockImplementation(async (token?: string) => {
      const user = token ? db.authUsersByToken[token] : undefined;
      if (!user) return { data: { user: null }, error: { message: 'Invalid JWT' } } as any;
      return { data: { user }, error: null } as any;
    });

    vi.spyOn(supabaseAdminClient, 'from').mockImplementation((table: string) =>
      makeTableQuery(table)
    );
  });

  it('ships the Stage 2 Supabase migration with RLS, initplan policies, and (user_id, updated_at DESC) index', () => {
    const sqlPath = path.join(
      process.cwd(),
      'supabase/migrations/20261207120000_stage2_assistant_and_study_vault_sync.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.assistant_conversations');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.assistant_messages');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.user_study_vault_state');
    expect(sql).toContain('(user_id, updated_at DESC)');
    expect(sql).toContain('ALTER TABLE public.assistant_conversations ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('ALTER TABLE public.assistant_messages ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('ALTER TABLE public.user_study_vault_state ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('REVOKE ALL ON TABLE public.assistant_conversations FROM anon');
    expect(sql).toContain('REVOKE ALL ON TABLE public.user_study_vault_state FROM anon');
    expect(sql).toContain('(SELECT auth.uid()) = user_id');
  });

  it('rejects unauthenticated requests to /api/assistant/sessions and /api/study-vault with 401', async () => {
    expect((await request(app).get('/api/assistant/sessions')).status).toBe(401);
    expect((await request(app).post('/api/assistant/sessions').send({})).status).toBe(401);
    expect((await request(app).get('/api/study-vault')).status).toBe(401);
    expect((await request(app).put('/api/study-vault').send({})).status).toBe(401);
  });

  it('persists, hydrates, updates, and deletes SABI AI threads with topicMemory & preparedDirectory and enforces user isolation', async () => {
    const postRes = await request(app)
      .post('/api/assistant/sessions')
      .set('Authorization', 'Bearer token-student-a')
      .send({
        session: {
          id: 'chat-electrons-1',
          title: 'Electrons & Atomic Structure',
          subject: 'Chemistry',
          topic: 'Atomic Structure & Bonding',
          topicMemory: 'Student asked about valence electrons and orbital shells.',
          isSaved: false,
          createdAt: '2026-12-07T10:00:00.000Z',
          updatedAt: '2026-12-07T10:05:00.000Z',
          messages: [
            {
              id: 'm1',
              role: 'user',
              text: 'Explain valence electrons and prepare practice questions',
              subject: 'Chemistry',
              topic: 'Atomic Structure & Bonding',
              createdAt: '2026-12-07T10:01:00.000Z',
            },
            {
              id: 'm2',
              role: 'assistant',
              text: 'Valence electrons occupy the outermost shell.',
              subject: 'Chemistry',
              topic: 'Atomic Structure & Bonding',
              createdAt: '2026-12-07T10:02:00.000Z',
              preparedDirectory: {
                directoryId: 'dir-chem-electrons',
                subjectCanonical: 'Chemistry',
                subjectLabel: 'Chemistry',
                topicLabel: 'Atomic Structure & Bonding',
                targetCount: 15,
                questions: [
                  {
                    id: 'q-chem-1',
                    subjectCanonical: 'Chemistry',
                    subjectLabel: 'Chemistry',
                    topicLabel: 'Atomic Structure & Bonding',
                    question: 'How many valence electrons does Carbon (atomic number 6) have?',
                    options: { A: '2', B: '4', C: '6', D: '8' },
                    answer: 'B',
                    explanationShort: 'Carbon has electronic configuration 2,4 so 4 valence electrons.',
                    explanationFull: 'Atomic number 6 gives 1s2 2s2 2p2 -> 4 electrons in outer shell.',
                    explanationPidgin: 'Carbon get 4 electrons for outside shell.',
                  },
                ],
              },
            },
          ],
        },
      });

    expect(postRes.status).toBe(200);
    expect(postRes.body.status).toBe('saved');
    expect(postRes.body.savedSessionIds).toEqual(['chat-electrons-1']);

    // Hydrate for Student A
    const getA = await request(app)
      .get('/api/assistant/sessions')
      .set('Authorization', 'Bearer token-student-a');
    expect(getA.status).toBe(200);
    expect(getA.body.sessions).toHaveLength(1);
    expect(getA.body.sessions[0].topicMemory).toContain('valence electrons');
    expect(getA.body.sessions[0].messages).toHaveLength(2);
    expect(getA.body.sessions[0].messages[1].preparedDirectory.topicLabel).toBe(
      'Atomic Structure & Bonding'
    );

    // Student B must see zero of Student A's sessions
    const getB = await request(app)
      .get('/api/assistant/sessions')
      .set('Authorization', 'Bearer token-student-b');
    expect(getB.status).toBe(200);
    expect(getB.body.sessions).toEqual([]);

    // Patch session (bookmark + append message)
    const patchRes = await request(app)
      .patch('/api/assistant/sessions/chat-electrons-1')
      .set('Authorization', 'Bearer token-student-a')
      .send({
        isSaved: true,
        appendMessage: {
          id: 'm3',
          role: 'user',
          text: 'Thanks, quiz me on isotopes next!',
          subject: 'Chemistry',
          createdAt: '2026-12-07T10:06:00.000Z',
        },
      });
    expect(patchRes.status).toBe(200);

    const getAAfterPatch = await request(app)
      .get('/api/assistant/sessions')
      .set('Authorization', 'Bearer token-student-a');
    expect(getAAfterPatch.body.sessions[0].isSaved).toBe(true);
    expect(getAAfterPatch.body.sessions[0].messages).toHaveLength(3);

    // Student B cannot delete Student A's session
    await request(app)
      .delete('/api/assistant/sessions/chat-electrons-1')
      .set('Authorization', 'Bearer token-student-b');
    const stillThereForA = await request(app)
      .get('/api/assistant/sessions')
      .set('Authorization', 'Bearer token-student-a');
    expect(stillThereForA.body.sessions).toHaveLength(1);

    // Student A deletes their own session
    const delA = await request(app)
      .delete('/api/assistant/sessions/chat-electrons-1')
      .set('Authorization', 'Bearer token-student-a');
    expect(delA.status).toBe(200);

    const emptyForA = await request(app)
      .get('/api/assistant/sessions')
      .set('Authorization', 'Bearer token-student-a');
    expect(emptyForA.body.sessions).toEqual([]);
  });

  it('persists Mistakes Vault, CBT History, and Diagnostic Baseline via /api/study-vault with non-destructive partial merges', async () => {
    const putMistakes = await request(app)
      .put('/api/study-vault')
      .set('Authorization', 'Bearer token-student-a')
      .send({
        mistakesVault: [
          {
            questionId: 'phys-q-42',
            subjectCanonical: 'Physics',
            subjectLabel: 'Physics',
            topicLabel: 'Projectile Motion',
            question: 'At maximum height, the vertical velocity of a projectile is?',
            options: { A: '0 m/s', B: 'u sin θ', C: 'u cos θ', D: 'g' },
            answer: 'A',
            lastSelectedOption: 'B',
            explanationShort: 'Vertical velocity is zero at the highest point.',
            explanationFull: 'vy = u sin θ - gt = 0 at max height.',
            explanationPidgin: 'For top of flight, vertical velocity na zero.',
            missedCount: 2,
            lastMissedAt: '2026-12-07T09:00:00.000Z',
          },
        ],
      });
    expect(putMistakes.status).toBe(200);
    expect(putMistakes.body.vault.mistakesVault).toHaveLength(1);

    // Partial update with diagnosticBaseline must preserve mistakesVault
    const patchDiag = await request(app)
      .patch('/api/study-vault')
      .set('Authorization', 'Bearer token-student-a')
      .send({
        diagnosticBaseline: {
          completedAt: '2026-12-07T11:00:00.000Z',
          overallPercent: 75,
          subjectMastery: { 'English Language': 80, Physics: 67, Chemistry: 75, Biology: 78 },
          weakestSubjectCanonical: 'Physics',
          weakestSubjectLabel: 'Physics',
          totalQuestions: 12,
          correctCount: 9,
        },
      });
    expect(patchDiag.status).toBe(200);
    expect(patchDiag.body.vault.mistakesVault).toHaveLength(1);
    expect(patchDiag.body.vault.diagnosticBaseline.overallPercent).toBe(75);

    const getVault = await request(app)
      .get('/api/study-vault')
      .set('Authorization', 'Bearer token-student-a');
    expect(getVault.status).toBe(200);
    expect(getVault.body.vault.mistakesVault[0].questionId).toBe('phys-q-42');
    expect(getVault.body.vault.diagnosticBaseline.weakestSubjectCanonical).toBe('Physics');
  });

  it('persists Screen10 AI Practice Studio aiConfig via PUT /api/profile/me while preserving live_progress and rejecting privileged keys', async () => {
    const validAiConfig = {
      focusSubjectCanonical: 'Physics',
      focusTopics: ['Electricity & Circuits', 'Projectile Motion & Vectors'],
      subjectLevels: {
        'English Language': 'balanced',
        Biology: 'balanced',
        Chemistry: 'deep',
        Physics: 'sprint',
      },
      concentrationMode: 'cbt_readiness',
      difficultyPosture: 'challenge',
      explanationStyle: 'step_by_step',
      dailyMinutes: 60,
      customInstructions: 'Focus on WAEC/JAMB circuit calculations.',
      blueprint: {
        headline: 'Physics · Electricity & Circuits',
        coachSummary: 'Prioritizing Physics circuit calculations and JAMB speed drills.',
        recommendedSubjectCanonical: 'Physics',
        recommendedSubjectLabel: 'Physics',
        recommendedTopic: 'Electricity & Circuits',
        recommendedPace: 'guided',
        recommendedMinutes: 18,
        dailyXpGoal: 60,
        subjectAllocations: [
          { subjectCanonical: 'Physics', subjectLabel: 'Physics', level: 'sprint', sharePercent: 45 },
        ],
        actionSteps: ['Complete 15Q Electricity drill'],
        generatedAt: '2026-12-07T12:00:00.000Z',
        source: 'sabi-ai-engine',
      },
    };

    // Reject privileged fields even alongside valid aiConfig
    const tamperRes = await request(app)
      .put('/api/profile/me')
      .set('Authorization', 'Bearer token-student-a')
      .send({ aiConfig: validAiConfig, role: 'super_admin' });
    expect(tamperRes.status).toBe(400);

    // Accept valid PUT /api/profile/me with aiConfig
    const saveRes = await request(app)
      .put('/api/profile/me')
      .set('Authorization', 'Bearer token-student-a')
      .send({ aiConfig: validAiConfig });
    expect(saveRes.status).toBe(200);
    expect(saveRes.body.status).toBe('updated');
    expect(saveRes.body.profile.onboarding_answers.ai_config.focusSubjectCanonical).toBe('Physics');
    expect(saveRes.body.profile.onboarding_answers.ai_config.dailyMinutes).toBe(60);
    // Existing live_progress and targetCourse must remain untouched
    expect(saveRes.body.profile.onboarding_answers.live_progress).toEqual({
      xp: 980,
      streakDays: 4,
    });
    expect(saveRes.body.profile.onboarding_answers.targetCourse).toBe('Medicine');
  });
});
