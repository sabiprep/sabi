/**
 * Stage 2 Cloud Sync Engine (Client)
 * Syncs SABI AI Assistant sessions (/api/assistant/sessions) and Study Vault state
 * (Mistakes Vault, CBT History, Diagnostic Baseline, Custom Practice, Assistant Settings)
 * via /api/study-vault so student work survives logout, cache clear, and Web <-> Android switches.
 */
import {
  apiDeleteJson,
  apiGetJson,
  apiPatchJson,
  apiPostJson,
  apiPutJson,
  getAccessToken,
} from './apiClient';
import {
  getActiveStorageUserId,
  readScopedItem,
  readScopedJson,
  writeScopedItem,
  writeScopedJson,
} from './accountStorage';
import type {
  AssistantChatMessage,
  AssistantChatSession,
  AssistantSettings,
} from './sabiAssistantStore';
import type {
  CbtMockResult,
  CustomPracticeConfig,
  CustomRunSummary,
  MistakeVaultEntry,
} from './cbtAndCustomEngine';
import type { DiagnosticBaselineResult } from './dailyFailurePlan';

export const STUDY_VAULT_UPDATED_EVENT = 'sabi-study-vault-updated';
export const ASSISTANT_SESSIONS_UPDATED_EVENT = 'sabi-assistant-sessions-updated';

const MISTAKES_VAULT_KEY = 'sabi_mistakes_vault_v1';
const CBT_HISTORY_KEY = 'sabi_cbt_mock_history_v1';
const CBT_LAST_RESULT_KEY = 'sabi_cbt_last_result_v1';
const CUSTOM_CONFIG_KEY = 'sabi_custom_practice_config_v1';
const CUSTOM_HISTORY_KEY = 'sabi_custom_practice_history_v1';
const DIAGNOSTIC_RESULT_KEY = 'sabi_diagnostic_baseline_v1';
const ASSISTANT_SETTINGS_KEY = 'sabi_assistant_settings_v1';
const ASSISTANT_LANGUAGE_KEY = 'sabi_assistant_lang_v1';
const ASSISTANT_SESSIONS_KEY = 'sabi_assistant_sessions_v2';
const ASSISTANT_ACTIVE_SESSION_KEY = 'sabi_assistant_active_session_v2';
const AUTOMATED_COACH_ID = 'sabi-automated-daily-coach';

export interface StudyVaultCloudPayload {
  mistakesVault?: MistakeVaultEntry[];
  cbtHistory?: CbtMockResult[];
  cbtLastResult?: CbtMockResult | null;
  customPracticeConfig?: CustomPracticeConfig | null;
  customPracticeHistory?: CustomRunSummary[];
  diagnosticBaseline?: DiagnosticBaselineResult | null;
  assistantSettings?: AssistantSettings | null;
}

interface StudyVaultGetResponse {
  status: string;
  synced?: boolean;
  vault?: StudyVaultCloudPayload & { updatedAt?: string | null };
}

interface AssistantSessionsGetResponse {
  status: string;
  synced?: boolean;
  sessions?: AssistantChatSession[];
}

function readJsonStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  return readScopedJson<T>(key, fallback);
}

function writeJsonStorage(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  writeScopedJson(key, value);
}

function dispatchWindowEvent(name: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent(name));
    }
  } catch {
    // ignore
  }
}

function parseTimestampMs(iso?: string | null): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

// ============================================================================
// Pure deterministic merge helpers (exported for unit testing)
// ============================================================================
export function mergeMistakesVaultLists(
  localList: MistakeVaultEntry[],
  remoteList: MistakeVaultEntry[]
): MistakeVaultEntry[] {
  const byId = new Map<string, MistakeVaultEntry>();
  for (const item of [...remoteList, ...localList]) {
    if (!item || typeof item.questionId !== 'string') continue;
    const prev = byId.get(item.questionId);
    if (!prev) {
      byId.set(item.questionId, item);
      continue;
    }
    const prevTime = parseTimestampMs(prev.lastMissedAt);
    const nextTime = parseTimestampMs(item.lastMissedAt);
    const preferred = nextTime >= prevTime ? item : prev;
    byId.set(item.questionId, {
      ...preferred,
      missedCount: Math.max(prev.missedCount || 1, item.missedCount || 1),
    });
  }
  return Array.from(byId.values())
    .sort((a, b) => parseTimestampMs(b.lastMissedAt) - parseTimestampMs(a.lastMissedAt))
    .slice(0, 60);
}

export function mergeCbtHistoryLists(
  localList: CbtMockResult[],
  remoteList: CbtMockResult[]
): CbtMockResult[] {
  const byId = new Map<string, CbtMockResult>();
  for (const item of [...remoteList, ...localList]) {
    if (!item || typeof item.id !== 'string') continue;
    const prev = byId.get(item.id);
    if (!prev || parseTimestampMs(item.completedAt) >= parseTimestampMs(prev.completedAt)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => parseTimestampMs(b.completedAt) - parseTimestampMs(a.completedAt))
    .slice(0, 12);
}

export function mergeCustomRunHistoryLists(
  localList: CustomRunSummary[],
  remoteList: CustomRunSummary[]
): CustomRunSummary[] {
  const byId = new Map<string, CustomRunSummary>();
  for (const item of [...remoteList, ...localList]) {
    if (!item || typeof item.id !== 'string') continue;
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => parseTimestampMs(b.completedAt) - parseTimestampMs(a.completedAt))
    .slice(0, 8);
}

function mergeSessionMessages(
  localMessages: AssistantChatMessage[],
  remoteMessages: AssistantChatMessage[]
): AssistantChatMessage[] {
  const byId = new Map<string, AssistantChatMessage>();
  for (const msg of [...remoteMessages, ...localMessages]) {
    if (!msg || typeof msg.id !== 'string') continue;
    const prev = byId.get(msg.id);
    if (!prev) {
      byId.set(msg.id, msg);
    } else {
      byId.set(msg.id, {
        ...prev,
        ...msg,
        preparedDirectory: msg.preparedDirectory || prev.preparedDirectory,
        attachedQuestion: msg.attachedQuestion || prev.attachedQuestion,
        attachments: msg.attachments || prev.attachments,
      });
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => parseTimestampMs(a.createdAt) - parseTimestampMs(b.createdAt))
    .slice(-40);
}

export function mergeAssistantSessionLists(
  localSessions: AssistantChatSession[],
  remoteSessions: AssistantChatSession[]
): AssistantChatSession[] {
  const byId = new Map<string, AssistantChatSession>();

  // Remote is authoritative baseline when hydrating onto a freshly wiped device
  for (const remote of remoteSessions) {
    if (!remote || typeof remote.id !== 'string') continue;
    byId.set(remote.id, remote);
  }

  for (const local of localSessions) {
    if (!local || typeof local.id !== 'string') continue;
    const remote = byId.get(local.id);
    if (!remote) {
      // Skip empty auto-seeded generic placeholder chats when remote already has real threads
      if (
        remoteSessions.length > 0 &&
        !local.isAutomatedCoach &&
        local.id !== AUTOMATED_COACH_ID &&
        local.messages.length === 0
      ) {
        continue;
      }
      byId.set(local.id, local);
      continue;
    }

    const localTime = parseTimestampMs(local.updatedAt);
    const remoteTime = parseTimestampMs(remote.updatedAt);
    const newer = localTime >= remoteTime ? local : remote;
    const older = localTime >= remoteTime ? remote : local;

    byId.set(local.id, {
      ...older,
      ...newer,
      messages: mergeSessionMessages(local.messages || [], remote.messages || []),
      topicMemory: newer.topicMemory || older.topicMemory,
      isAutomatedCoach: Boolean(
        local.isAutomatedCoach || remote.isAutomatedCoach || local.id === AUTOMATED_COACH_ID
      ),
      isSaved: Boolean(
        newer.isSaved ||
          local.isAutomatedCoach ||
          remote.isAutomatedCoach ||
          local.id === AUTOMATED_COACH_ID
      ),
    });
  }

  return Array.from(byId.values())
    .sort((a, b) => {
      const aCoach = Boolean(a.isAutomatedCoach || a.id === AUTOMATED_COACH_ID);
      const bCoach = Boolean(b.isAutomatedCoach || b.id === AUTOMATED_COACH_ID);
      if (aCoach !== bCoach) return aCoach ? -1 : 1;
      const aSaved = Boolean(a.isSaved);
      const bSaved = Boolean(b.isSaved);
      if (aSaved !== bSaved) return aSaved ? -1 : 1;
      return parseTimestampMs(b.updatedAt) - parseTimestampMs(a.updatedAt);
    })
    .slice(0, 25);
}

// ============================================================================
// Debounced Study Vault Cloud Sync
// ============================================================================
let pendingVaultPatch: StudyVaultCloudPayload = {};
let vaultSyncTimer: ReturnType<typeof setTimeout> | null = null;
let inflightVaultHydration: Promise<boolean> | null = null;

export function clearPendingStudyVaultSync(): void {
  if (vaultSyncTimer !== null) {
    clearTimeout(vaultSyncTimer);
    vaultSyncTimer = null;
  }
  pendingVaultPatch = {};
  inflightVaultHydration = null;
  for (const timer of pendingSessionTimers.values()) {
    clearTimeout(timer);
  }
  pendingSessionTimers.clear();
  inflightSessionsHydration = null;
}

export async function flushStudyVaultCloudSync(): Promise<boolean> {
  if (vaultSyncTimer !== null) {
    clearTimeout(vaultSyncTimer);
    vaultSyncTimer = null;
  }
  const payload = { ...pendingVaultPatch };
  pendingVaultPatch = {};
  if (Object.keys(payload).length === 0) return false;
  if (typeof window === 'undefined') return false;

  try {
    const token = await getAccessToken();
    if (!token) return false;
    const res = await apiPutJson('/api/study-vault', payload);
    return res.ok;
  } catch {
    return false;
  }
}

export function scheduleStudyVaultCloudSync(partial: StudyVaultCloudPayload): void {
  if (typeof window === 'undefined') return;
  pendingVaultPatch = { ...pendingVaultPatch, ...partial };
  if (vaultSyncTimer !== null) {
    clearTimeout(vaultSyncTimer);
  }
  vaultSyncTimer = setTimeout(() => {
    void flushStudyVaultCloudSync();
  }, 450);
}

export async function hydrateStudyVaultFromServer(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (inflightVaultHydration) return inflightVaultHydration;

  inflightVaultHydration = (async () => {
    const userIdAtStart = getActiveStorageUserId();
    try {
      const token = await getAccessToken();
      if (!token) return false;

      const res = await apiGetJson<StudyVaultGetResponse>('/api/study-vault');
      if (!res.ok || !res.data?.vault || res.data.synced === false) {
        return false;
      }
      if (getActiveStorageUserId() !== userIdAtStart) {
        return false;
      }

      const remote = res.data.vault;
      const localMistakes = readJsonStorage<MistakeVaultEntry[]>(MISTAKES_VAULT_KEY, []);
      const localCbtHistory = readJsonStorage<CbtMockResult[]>(CBT_HISTORY_KEY, []);
      const localCbtLast = readJsonStorage<CbtMockResult | null>(CBT_LAST_RESULT_KEY, null);
      const localCustomConfig = readJsonStorage<CustomPracticeConfig | null>(
        CUSTOM_CONFIG_KEY,
        null
      );
      const localCustomHistory = readJsonStorage<CustomRunSummary[]>(CUSTOM_HISTORY_KEY, []);
      const localDiagnostic = readJsonStorage<DiagnosticBaselineResult | null>(
        DIAGNOSTIC_RESULT_KEY,
        null
      );
      const localAssistantSettings = readJsonStorage<AssistantSettings | null>(
        ASSISTANT_SETTINGS_KEY,
        null
      );

      const mergedMistakes = mergeMistakesVaultLists(
        Array.isArray(localMistakes) ? localMistakes : [],
        Array.isArray(remote.mistakesVault) ? remote.mistakesVault : []
      );
      const mergedCbtHistory = mergeCbtHistoryLists(
        Array.isArray(localCbtHistory) ? localCbtHistory : [],
        Array.isArray(remote.cbtHistory) ? remote.cbtHistory : []
      );
      const mergedCbtLast =
        parseTimestampMs(localCbtLast?.completedAt) >=
        parseTimestampMs(remote.cbtLastResult?.completedAt)
          ? localCbtLast || remote.cbtLastResult || null
          : remote.cbtLastResult || localCbtLast || null;
      const mergedCustomConfig = localCustomConfig || remote.customPracticeConfig || null;
      const mergedCustomHistory = mergeCustomRunHistoryLists(
        Array.isArray(localCustomHistory) ? localCustomHistory : [],
        Array.isArray(remote.customPracticeHistory) ? remote.customPracticeHistory : []
      );
      const mergedDiagnostic =
        parseTimestampMs(localDiagnostic?.completedAt) >=
        parseTimestampMs(remote.diagnosticBaseline?.completedAt)
          ? localDiagnostic || remote.diagnosticBaseline || null
          : remote.diagnosticBaseline || localDiagnostic || null;
      const mergedAssistantSettings = remote.assistantSettings || localAssistantSettings || null;

      writeJsonStorage(MISTAKES_VAULT_KEY, mergedMistakes);
      writeJsonStorage(CBT_HISTORY_KEY, mergedCbtHistory);
      if (mergedCbtLast) {
        writeJsonStorage(CBT_LAST_RESULT_KEY, mergedCbtLast);
      }
      if (mergedCustomConfig) {
        writeJsonStorage(CUSTOM_CONFIG_KEY, mergedCustomConfig);
      }
      writeJsonStorage(CUSTOM_HISTORY_KEY, mergedCustomHistory);
      if (mergedDiagnostic) {
        writeJsonStorage(DIAGNOSTIC_RESULT_KEY, mergedDiagnostic);
      }
      if (mergedAssistantSettings) {
        writeJsonStorage(ASSISTANT_SETTINGS_KEY, mergedAssistantSettings);
        try {
          writeScopedItem(ASSISTANT_LANGUAGE_KEY, mergedAssistantSettings.language);
        } catch {
          // ignore
        }
      }

      dispatchWindowEvent(STUDY_VAULT_UPDATED_EVENT);
      dispatchWindowEvent('sabi-progress-updated');

      // If local device had newer unsynced items than cloud, push merged snapshot back once
      const remoteMistakeCount = Array.isArray(remote.mistakesVault) ? remote.mistakesVault.length : 0;
      const remoteCbtCount = Array.isArray(remote.cbtHistory) ? remote.cbtHistory.length : 0;
      const localNewerDiag =
        Boolean(localDiagnostic) &&
        parseTimestampMs(localDiagnostic?.completedAt) >
          parseTimestampMs(remote.diagnosticBaseline?.completedAt);

      if (
        mergedMistakes.length > remoteMistakeCount ||
        mergedCbtHistory.length > remoteCbtCount ||
        localNewerDiag
      ) {
        scheduleStudyVaultCloudSync({
          mistakesVault: mergedMistakes,
          cbtHistory: mergedCbtHistory,
          cbtLastResult: mergedCbtLast,
          customPracticeConfig: mergedCustomConfig,
          customPracticeHistory: mergedCustomHistory,
          diagnosticBaseline: mergedDiagnostic,
          assistantSettings: mergedAssistantSettings,
        });
      }

      return true;
    } catch {
      return false;
    } finally {
      inflightVaultHydration = null;
    }
  })();

  return inflightVaultHydration;
}

// ============================================================================
// SABI AI Assistant Sessions Cloud Sync
// ============================================================================
const pendingSessionTimers = new Map<string, ReturnType<typeof setTimeout>>();
let inflightSessionsHydration: Promise<AssistantChatSession[] | null> | null = null;

export function syncAssistantSessionToServer(session: AssistantChatSession): void {
  if (typeof window === 'undefined' || !session?.id) return;
  const existingTimer = pendingSessionTimers.get(session.id);
  if (existingTimer) {
    clearTimeout(existingTimer);
  }
  const timer = setTimeout(() => {
    pendingSessionTimers.delete(session.id);
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        await apiPostJson('/api/assistant/sessions', { session });
      } catch {
        // Offline-tolerant: localStorage already has the latest session
      }
    })();
  }, 300);
  pendingSessionTimers.set(session.id, timer);
}

export function patchAssistantSessionOnServer(
  sessionId: string,
  patch: Record<string, unknown>
): void {
  if (typeof window === 'undefined' || !sessionId) return;
  void (async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      await apiPatchJson(`/api/assistant/sessions/${encodeURIComponent(sessionId)}`, patch);
    } catch {
      // ignore offline failure
    }
  })();
}

export function deleteAssistantSessionOnServer(sessionId: string): void {
  if (typeof window === 'undefined' || !sessionId) return;
  const pending = pendingSessionTimers.get(sessionId);
  if (pending) {
    clearTimeout(pending);
    pendingSessionTimers.delete(sessionId);
  }
  void (async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      await apiDeleteJson(`/api/assistant/sessions/${encodeURIComponent(sessionId)}`);
    } catch {
      // ignore offline failure
    }
  })();
}

export function bulkDeleteAssistantSessionsOnServer(sessionIds: string[]): void {
  if (typeof window === 'undefined' || sessionIds.length === 0) return;
  for (const id of sessionIds) {
    const pending = pendingSessionTimers.get(id);
    if (pending) {
      clearTimeout(pending);
      pendingSessionTimers.delete(id);
    }
  }
  void (async () => {
    try {
      const token = await getAccessToken();
      if (!token) return;
      await apiPostJson('/api/assistant/sessions/bulk-delete', { sessionIds });
    } catch {
      // ignore offline failure
    }
  })();
}

export async function hydrateAssistantSessionsFromServer(): Promise<AssistantChatSession[] | null> {
  if (typeof window === 'undefined') return null;
  if (inflightSessionsHydration) return inflightSessionsHydration;

  inflightSessionsHydration = (async () => {
    const userIdAtStart = getActiveStorageUserId();
    try {
      const token = await getAccessToken();
      if (!token) return null;

      const res = await apiGetJson<AssistantSessionsGetResponse>('/api/assistant/sessions');
      if (!res.ok || !Array.isArray(res.data?.sessions) || res.data?.synced === false) {
        return null;
      }
      if (getActiveStorageUserId() !== userIdAtStart) {
        return null;
      }

      const remoteSessions = res.data.sessions;
      const localSessions = readJsonStorage<AssistantChatSession[]>(ASSISTANT_SESSIONS_KEY, []);
      const merged = mergeAssistantSessionLists(
        Array.isArray(localSessions) ? localSessions : [],
        remoteSessions
      );

      writeJsonStorage(ASSISTANT_SESSIONS_KEY, merged);

      const activeId = readScopedItem(ASSISTANT_ACTIVE_SESSION_KEY);
      if ((!activeId || !merged.some((s) => s.id === activeId)) && merged[0]) {
        writeScopedItem(ASSISTANT_ACTIVE_SESSION_KEY, merged[0].id);
      }

      dispatchWindowEvent(ASSISTANT_SESSIONS_UPDATED_EVENT);

      // Push any locally-created non-empty sessions not yet present on the server
      const remoteIds = new Set(remoteSessions.map((s) => s.id));
      const unsyncedLocal = merged.filter(
        (s) => !remoteIds.has(s.id) && s.messages && s.messages.length > 0
      );
      if (unsyncedLocal.length > 0) {
        void apiPostJson('/api/assistant/sessions', { sessions: unsyncedLocal }).catch(() => {});
      }

      return merged;
    } catch {
      return null;
    } finally {
      inflightSessionsHydration = null;
    }
  })();

  return inflightSessionsHydration;
}
