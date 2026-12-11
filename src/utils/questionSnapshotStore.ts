import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  getClientSeedQuestions,
  resolveLocalSeedQuestionAsync,
} from '../data/clientQuestionBank';
import type {
  Question,
  QuestionChartPayload,
  QuestionMediaPayload,
  QuestionMediaType,
  QuestionTablePayload,
} from '../types';
import { stripMathToReadableText } from '../components/MathText';
import { extractInlineMarkdownTable } from '../components/common/QuestionContentRenderer';
import { apiFetch, apiPostJson, getAccessToken, isPreviewProxyHost, resolveApiUrl } from './apiClient';
import { getActiveStorageUserId, readScopedItem, writeScopedItem } from './accountStorage';
import {
  getCuratedStarterQuestions,
  getShortSubjectLabel,
  loadSavedQuestionIds,
  type PracticeFeedQuestion,
} from './smartPracticeSession';

export type SnapshotSourceMode = 'blitz' | 'smart' | 'custom' | 'cbt';

export interface QuestionSnapshotRecord {
  snapshotId: string;
  questionId: string;
  canonicalQuestionId: string;
  mode: SnapshotSourceMode;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  year?: number;
  section?: string | null;
  imageUrl?: string | null;
  mediaType?: QuestionMediaType;
  mediaPayload?: QuestionMediaPayload | null;
  question: string;
  options: Record<'A' | 'B' | 'C' | 'D', string>;
  answer: 'A' | 'B' | 'C' | 'D';
  explanationShort: string;
  explanationFull: string;
  explanationPidgin: string;
  /** True when the question was already answered at the moment it was saved */
  wasAnswered: boolean;
  selectedOption: 'A' | 'B' | 'C' | 'D' | null;
  isCorrect: boolean | null;
  explanationStyle: 'english' | 'pidgin';
  savedAt: string;
}

export interface SaveSnapshotInput {
  question: PracticeFeedQuestion & { year?: number };
  mode: SnapshotSourceMode;
  wasAnswered: boolean;
  selectedOption: 'A' | 'B' | 'C' | 'D' | null;
  isCorrect: boolean | null;
  explanationStyle?: 'english' | 'pidgin';
}

export interface RenderedSnapshotImage {
  dataUrl: string;
  base64Data: string;
  blob: Blob | null;
  filename: string;
}

export interface PublicSharedQuestionPayload {
  id: string;
  subjectCanonical: string;
  subjectLabel: string;
  topicLabel: string;
  year?: number;
  section?: string | null;
  imageUrl?: string | null;
  mediaType?: QuestionMediaType;
  mediaPayload?: QuestionMediaPayload | null;
  question: string;
  options: Record<'A' | 'B' | 'C' | 'D', string>;
}

export interface PublicAnswerCheckResult {
  questionId: string;
  selectedOption: 'A' | 'B' | 'C' | 'D';
  correctAnswer: 'A' | 'B' | 'C' | 'D';
  isCorrect: boolean;
  explanationShort: string;
  explanationFull: string;
  explanationPidgin: string;
}

const SNAPSHOTS_STORAGE_KEY = 'sabi_question_snapshots_v1';
const SAVED_IDS_STORAGE_KEY = 'sabi_saved_question_ids_v1';
const MAX_SNAPSHOTS = 100;
const FALLBACK_PUBLIC_WEB_ORIGIN = 'https://sabi-tan.vercel.app';

/**
 * Strips synthetic repetition suffixes (e.g. `-loop1`, `-y2`) and sanitizes raw
 * question IDs from URLs so public routes only accept clean alphanumeric IDs.
 */
export function normalizeCanonicalQuestionId(rawId: string): string {
  const trimmed = String(rawId || '').trim();
  if (!trimmed) return '';
  const withoutLoop = trimmed.replace(/-(?:loop|y)\d+$/i, '');
  const safe = withoutLoop.replace(/[^A-Za-z0-9_-]/g, '');
  return safe.slice(0, 80);
}

function normalizeSeedQuestion(q: Question): PracticeFeedQuestion & { year?: number } {
  return {
    id: q.id,
    subjectCanonical: q.subject,
    subjectLabel: getShortSubjectLabel(q.subject),
    topicLabel: q.topic || q.subtopic || 'Core Syllabus',
    section: q.section || null,
    imageUrl: q.image_url || null,
    mediaType: q.media_type || (q.image_url ? 'image' : 'none'),
    mediaPayload: q.media_payload || null,
    question: q.question,
    options: q.options,
    answer: q.answer,
    explanationShort:
      q.explanation_short ||
      `Option ${q.answer} is correct based on the official JAMB ${q.subject} syllabus.`,
    explanationFull:
      q.explanation ||
      q.explanation_short ||
      `Option ${q.answer} is the verified JAMB answer for ${q.topic || q.subject}.`,
    explanationPidgin:
      q.explanation_pidgin ||
      `Na Option ${q.answer} be the correct answer for dis ${q.subject} question.`,
    year: q.year,
  };
}

/**
 * Resolves any public shared question ID against both Curated Blitz/Smart Practice
 * starters and the full JAMB SEED_QUESTIONS bank. Returns null if not found locally.
 */
export function resolvePublicQuestionById(
  rawId: string
): (PracticeFeedQuestion & { year?: number }) | null {
  const cleanedRaw = String(rawId || '').trim();
  const canonical = normalizeCanonicalQuestionId(cleanedRaw);
  if (!canonical) return null;

  const curated = getCuratedStarterQuestions();
  const curatedMatch = curated.find(
    (q) =>
      q.id.toLowerCase() === cleanedRaw.toLowerCase() ||
      q.id.toLowerCase() === canonical.toLowerCase()
  );
  if (curatedMatch) return { ...curatedMatch };

  const seedMatch = getClientSeedQuestions().find(
    (q) =>
      q.id.toLowerCase() === cleanedRaw.toLowerCase() ||
      q.id.toLowerCase() === canonical.toLowerCase()
  );
  if (seedMatch) return normalizeSeedQuestion(seedMatch);

  return null;
}

/**
 * Async version of `resolvePublicQuestionById` that lazily loads the single
 * matching subject chunk if the shared ID belongs to a structured past paper.
 */
export async function resolvePublicQuestionByIdAsync(
  rawId: string
): Promise<(PracticeFeedQuestion & { year?: number }) | null> {
  const sync = resolvePublicQuestionById(rawId);
  if (sync) return sync;
  const canonical = normalizeCanonicalQuestionId(rawId);
  if (!canonical) return null;
  const lazyMatch = await resolveLocalSeedQuestionAsync(canonical);
  return lazyMatch ? normalizeSeedQuestion(lazyMatch) : null;
}

/**
 * Fetches a shared question from the live backend (`/api/public/questions/:id`)
 * which checks Supabase `question_bank` first and falls back to curated/seed banks.
 */
export async function fetchPublicQuestionFromServer(
  rawId: string
): Promise<PublicSharedQuestionPayload | null> {
  const canonical = normalizeCanonicalQuestionId(rawId);
  if (!canonical) return null;

  try {
    const res = await fetch(resolveApiUrl(`/api/public/questions/${encodeURIComponent(canonical)}`), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const q = data?.question;
    if (q && typeof q.id === 'string' && typeof q.question === 'string' && q.options) {
      return q as PublicSharedQuestionPayload;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Verifies a visitor's answer on a public shared question via the backend
 * (`/api/public/questions/:id/check`), so answer keys are never leaked before answering.
 */
export async function checkPublicQuestionAnswerOnServer(
  rawId: string,
  selectedOption: 'A' | 'B' | 'C' | 'D'
): Promise<PublicAnswerCheckResult | null> {
  const canonical = normalizeCanonicalQuestionId(rawId);
  if (!canonical) return null;

  try {
    const res = await fetch(
      resolveApiUrl(`/api/public/questions/${encodeURIComponent(canonical)}/check`),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ selectedOption }),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (data && typeof data.correctAnswer === 'string') {
      return data as PublicAnswerCheckResult;
    }
    return null;
  } catch {
    return null;
  }
}

function syncLegacySavedIds(snapshots: QuestionSnapshotRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    const ids = Array.from(new Set(snapshots.map((s) => s.canonicalQuestionId || s.questionId)));
    writeScopedItem(SAVED_IDS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore
  }
}

function writeSnapshots(snapshots: QuestionSnapshotRecord[]): QuestionSnapshotRecord[] {
  const trimmed = snapshots.slice(0, MAX_SNAPSHOTS);
  if (typeof window !== 'undefined') {
    try {
      writeScopedItem(SNAPSHOTS_STORAGE_KEY, JSON.stringify(trimmed));
      syncLegacySavedIds(trimmed);
    } catch {
      // ignore storage quota errors
    }
  }
  return trimmed;
}

/**
 * Loads all saved Question Snapshots (newest first).
 * Automatically hydrates any legacy ID-only bookmarks as clean unanswered snapshots.
 */
export function loadSavedQuestionSnapshots(): QuestionSnapshotRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = readScopedItem(SNAPSHOTS_STORAGE_KEY);
    const stored: QuestionSnapshotRecord[] = raw ? JSON.parse(raw) : [];
    const validStored = Array.isArray(stored)
      ? stored.filter(
          (item): item is QuestionSnapshotRecord =>
            Boolean(item) &&
            typeof item.questionId === 'string' &&
            typeof item.question === 'string' &&
            Boolean(item.options)
        )
      : [];

    const existingIds = new Set(
      validStored.flatMap((s) => [s.questionId, s.canonicalQuestionId].filter(Boolean))
    );

    const legacyIds = loadSavedQuestionIds();
    const hydratedLegacy: QuestionSnapshotRecord[] = [];
    for (const id of legacyIds) {
      const canonical = normalizeCanonicalQuestionId(id);
      if (!canonical || existingIds.has(id) || existingIds.has(canonical)) continue;
      const resolved = resolvePublicQuestionById(canonical);
      if (!resolved) continue;
      existingIds.add(canonical);
      hydratedLegacy.push({
        snapshotId: `snap-${canonical}`,
        questionId: resolved.id,
        canonicalQuestionId: canonical,
        mode: 'smart',
        subjectCanonical: resolved.subjectCanonical,
        subjectLabel: resolved.subjectLabel,
        topicLabel: resolved.topicLabel,
        year: resolved.year,
        section: resolved.section || null,
        imageUrl: resolved.imageUrl || null,
        mediaType: resolved.mediaType || (resolved.imageUrl ? 'image' : 'none'),
        mediaPayload: resolved.mediaPayload || null,
        question: resolved.question,
        options: resolved.options,
        answer: resolved.answer,
        explanationShort: resolved.explanationShort,
        explanationFull: resolved.explanationFull,
        explanationPidgin: resolved.explanationPidgin,
        wasAnswered: false,
        selectedOption: null,
        isCorrect: null,
        explanationStyle: 'english',
        savedAt: new Date().toISOString(),
      });
    }

    const merged = [...validStored, ...hydratedLegacy].sort(
      (a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime()
    );
    if (hydratedLegacy.length > 0) {
      writeSnapshots(merged);
    }
    return merged;
  } catch {
    return [];
  }
}

export function isQuestionSnapshotSaved(questionId: string): boolean {
  const canonical = normalizeCanonicalQuestionId(questionId);
  if (!canonical) return false;
  return loadSavedQuestionSnapshots().some(
    (s) => s.canonicalQuestionId === canonical || s.questionId === questionId
  );
}

export const isQuestionSaved = isQuestionSnapshotSaved;

/**
 * Toggles or upgrades a Question Snapshot locally (instant response) and triggers
 * cross-device Supabase sync whenever the student is authenticated.
 * - Not saved yet -> captures a full snapshot of current display state (answered or unanswered).
 * - Already saved unanswered, now answered -> upgrades the snapshot to include answer & explanation.
 * - Already saved in the same state -> removes the snapshot.
 */
export function toggleQuestionSnapshot(input: SaveSnapshotInput): {
  action: 'saved' | 'updated' | 'removed';
  snapshot: QuestionSnapshotRecord | null;
  all: QuestionSnapshotRecord[];
} {
  const canonical = normalizeCanonicalQuestionId(input.question.id) || input.question.id;
  const current = loadSavedQuestionSnapshots();
  const existingIdx = current.findIndex(
    (s) => s.canonicalQuestionId === canonical || s.questionId === input.question.id
  );

  const buildRecord = (): QuestionSnapshotRecord => ({
    snapshotId: `snap-${canonical}-${Date.now()}`,
    questionId: input.question.id,
    canonicalQuestionId: canonical,
    mode: input.mode,
    subjectCanonical: input.question.subjectCanonical,
    subjectLabel: input.question.subjectLabel,
    topicLabel: input.question.topicLabel,
    year: input.question.year,
    section: input.question.section || null,
    imageUrl: input.question.imageUrl || null,
    mediaType: input.question.mediaType || (input.question.imageUrl ? 'image' : 'none'),
    mediaPayload: input.question.mediaPayload || null,
    question: input.question.question,
    options: input.question.options,
    answer: input.question.answer,
    explanationShort: input.question.explanationShort,
    explanationFull: input.question.explanationFull,
    explanationPidgin: input.question.explanationPidgin,
    wasAnswered: Boolean(input.wasAnswered && input.selectedOption),
    selectedOption: input.wasAnswered ? input.selectedOption : null,
    isCorrect: input.wasAnswered ? input.isCorrect : null,
    explanationStyle: input.explanationStyle || 'english',
    savedAt: new Date().toISOString(),
  });

  if (existingIdx !== -1) {
    const existing = current[existingIdx];
    // Upgrade unanswered snapshot into answered snapshot when user saves again after answering
    if (!existing.wasAnswered && input.wasAnswered && input.selectedOption) {
      const upgraded = buildRecord();
      const others = current.filter((_, i) => i !== existingIdx);
      const savedList = writeSnapshots([upgraded, ...others]);
      void syncUpsertSnapshotToServer(upgraded);
      return { action: 'updated', snapshot: upgraded, all: savedList };
    }

    const remaining = current.filter((_, i) => i !== existingIdx);
    const savedList = writeSnapshots(remaining);
    void syncDeleteSnapshotFromServer(canonical);
    return { action: 'removed', snapshot: null, all: savedList };
  }

  const created = buildRecord();
  const savedList = writeSnapshots([created, ...current]);
  void syncUpsertSnapshotToServer(created);
  return { action: 'saved', snapshot: created, all: savedList };
}

export function removeQuestionSnapshot(questionIdOrSnapshotId: string): QuestionSnapshotRecord[] {
  const current = loadSavedQuestionSnapshots();
  const canonical = normalizeCanonicalQuestionId(questionIdOrSnapshotId);
  const removed = current.find(
    (s) =>
      s.snapshotId === questionIdOrSnapshotId ||
      s.questionId === questionIdOrSnapshotId ||
      s.canonicalQuestionId === canonical
  );
  const remaining = current.filter(
    (s) =>
      s.snapshotId !== questionIdOrSnapshotId &&
      s.questionId !== questionIdOrSnapshotId &&
      s.canonicalQuestionId !== canonical
  );
  if (removed?.canonicalQuestionId) {
    void syncDeleteSnapshotFromServer(removed.canonicalQuestionId);
  }
  return writeSnapshots(remaining);
}

/**
 * Allows a student opening an unanswered snapshot in the Saved Vault to attempt it
 * and persist the answered display state locally and to Supabase.
 */
export function recordSnapshotAttempt(
  snapshotId: string,
  selectedOption: 'A' | 'B' | 'C' | 'D'
): QuestionSnapshotRecord[] {
  const current = loadSavedQuestionSnapshots();
  let targetCanonical: string | null = null;
  const next = current.map((s) => {
    if (s.snapshotId === snapshotId) {
      targetCanonical = s.canonicalQuestionId;
      return {
        ...s,
        wasAnswered: true,
        selectedOption,
        isCorrect: selectedOption === s.answer,
        savedAt: new Date().toISOString(),
      };
    }
    return s;
  });
  if (targetCanonical) {
    void syncAttemptSnapshotToServer(targetCanonical, selectedOption);
  }
  return writeSnapshots(next);
}

// =============================================================================
// CROSS-DEVICE CLOUD SYNC (Supabase via `/api/snapshots`)
// =============================================================================

export async function syncUpsertSnapshotToServer(
  snapshot: QuestionSnapshotRecord
): Promise<boolean> {
  try {
    const token = await getAccessToken();
    if (!token) return false;
    const result = await apiPostJson('/api/snapshots', {
      snapshotId: snapshot.snapshotId,
      questionId: snapshot.questionId,
      canonicalQuestionId: snapshot.canonicalQuestionId,
      mode: snapshot.mode,
      subjectCanonical: snapshot.subjectCanonical,
      subjectLabel: snapshot.subjectLabel,
      topicLabel: snapshot.topicLabel,
      year: snapshot.year,
      ...(snapshot.section ? { section: snapshot.section } : {}),
      ...(snapshot.imageUrl ? { imageUrl: snapshot.imageUrl } : {}),
      ...(snapshot.mediaType ? { mediaType: snapshot.mediaType } : {}),
      ...(snapshot.mediaPayload ? { mediaPayload: snapshot.mediaPayload } : {}),
      question: snapshot.question,
      options: snapshot.options,
      answer: snapshot.answer,
      explanationShort: snapshot.explanationShort,
      explanationFull: snapshot.explanationFull,
      explanationPidgin: snapshot.explanationPidgin,
      wasAnswered: snapshot.wasAnswered,
      selectedOption: snapshot.selectedOption,
      isCorrect: snapshot.isCorrect,
      explanationStyle: snapshot.explanationStyle,
      savedAt: snapshot.savedAt,
    });
    return result.ok;
  } catch {
    return false;
  }
}

export async function syncDeleteSnapshotFromServer(canonicalQuestionId: string): Promise<boolean> {
  const canonical = normalizeCanonicalQuestionId(canonicalQuestionId);
  if (!canonical) return false;
  try {
    const token = await getAccessToken();
    if (!token) return false;
    const res = await apiFetch(`/api/snapshots/${encodeURIComponent(canonical)}`, {
      method: 'DELETE',
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function syncAttemptSnapshotToServer(
  canonicalQuestionId: string,
  selectedOption: 'A' | 'B' | 'C' | 'D'
): Promise<boolean> {
  const canonical = normalizeCanonicalQuestionId(canonicalQuestionId);
  if (!canonical) return false;
  try {
    const token = await getAccessToken();
    if (!token) return false;
    const res = await apiFetch(`/api/snapshots/${encodeURIComponent(canonical)}/attempt`, {
      method: 'PATCH',
      body: JSON.stringify({ selectedOption }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Hydrates saved snapshots from Supabase and merges them with local cache
 * (newest savedAt wins per canonicalQuestionId). Safe when signed out or offline.
 */
export async function hydrateSavedSnapshotsFromServer(): Promise<{
  source: 'supabase' | 'local';
  snapshots: QuestionSnapshotRecord[];
}> {
  const userIdAtStart = getActiveStorageUserId();
  const local = loadSavedQuestionSnapshots();
  try {
    const token = await getAccessToken();
    if (!token) return { source: 'local', snapshots: local };

    const res = await apiFetch('/api/snapshots', { method: 'GET' });
    if (!res.ok) return { source: 'local', snapshots: local };
    if (getActiveStorageUserId() !== userIdAtStart) {
      return { source: 'local', snapshots: [] };
    }

    const data = await res.json();
    const remote: QuestionSnapshotRecord[] = Array.isArray(data?.snapshots) ? data.snapshots : [];

    const mergedByCanonical = new Map<string, QuestionSnapshotRecord>();
    for (const snap of local) {
      mergedByCanonical.set(snap.canonicalQuestionId, snap);
    }
    for (const snap of remote) {
      const existing = mergedByCanonical.get(snap.canonicalQuestionId);
      if (!existing) {
        mergedByCanonical.set(snap.canonicalQuestionId, snap);
      } else {
        const remoteTs = new Date(snap.savedAt).getTime() || 0;
        const localTs = new Date(existing.savedAt).getTime() || 0;
        // Prefer answered over unanswered or newer timestamp
        if (
          (snap.wasAnswered && !existing.wasAnswered) ||
          (snap.wasAnswered === existing.wasAnswered && remoteTs >= localTs)
        ) {
          mergedByCanonical.set(snap.canonicalQuestionId, snap);
        }
      }
    }

    const merged = Array.from(mergedByCanonical.values()).sort(
      (a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime()
    );
    const saved = writeSnapshots(merged);
    return { source: 'supabase', snapshots: saved };
  } catch {
    return { source: 'local', snapshots: local };
  }
}

// =============================================================================
// PUBLIC SHARE URL & DEVICE/WEB SHARE UTILITIES
// =============================================================================

function isLocalOrNativeOrigin(origin: string): boolean {
  const lower = (origin || '').trim().toLowerCase();
  if (!lower) return true;
  if (
    lower.startsWith('capacitor://') ||
    lower.startsWith('file://') ||
    lower.startsWith('ionic://')
  ) {
    return true;
  }
  try {
    const parsed = new URL(lower);
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '10.0.2.2' ||
      host.endsWith('.local') ||
      host.startsWith('192.168.') ||
      /^10\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * Registers a shared question (including future AI-generated questions) on the
 * backend (`/api/snapshots/share-link`) so its permanent `/q/:id` route resolves
 * for external WhatsApp / social recipients even if it isn't in `question_bank` yet.
 */
export async function publishSharedQuestionLink(
  question: PracticeFeedQuestion & { year?: number },
  mode: SnapshotSourceMode = 'blitz'
): Promise<boolean> {
  const canonical = normalizeCanonicalQuestionId(question.id) || question.id;
  if (!canonical) return false;
  try {
    const token = await getAccessToken();
    if (!token) return false;
    const res = await apiPostJson('/api/snapshots/share-link', {
      questionId: question.id,
      canonicalQuestionId: canonical,
      mode,
      subjectCanonical: question.subjectCanonical,
      subjectLabel: question.subjectLabel,
      topicLabel: question.topicLabel,
      year: question.year,
      ...(question.section ? { section: question.section } : {}),
      ...(question.imageUrl ? { imageUrl: question.imageUrl } : {}),
      ...(question.mediaType ? { mediaType: question.mediaType } : {}),
      ...(question.mediaPayload ? { mediaPayload: question.mediaPayload } : {}),
      question: question.question,
      options: question.options,
      answer: question.answer,
      explanationShort: question.explanationShort,
      explanationFull: question.explanationFull,
      explanationPidgin: question.explanationPidgin,
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Returns a real, externally reachable public base URL for share links (`/q/:id`).
 * Never returns `https://localhost`, `capacitor://`, LAN IPs, or private AI Studio
 * preview proxy URLs (`ais-pre-...`, `ais-dev-...`).
 */
export function getPublicShareOrigin(options?: {
  envPublicOverride?: string;
  windowOriginOverride?: string;
}): string {
  const envObj =
    typeof import.meta !== 'undefined' && (import.meta as any).env
      ? (import.meta as any).env
      : {};

  const envPublic =
    options?.envPublicOverride ??
    envObj.VITE_PUBLIC_WEB_URL ??
    envObj.VITE_PUBLIC_APP_URL ??
    '';
  const cleanedPublic = String(envPublic).trim().replace(/\/+$/, '');
  if (
    cleanedPublic &&
    /^https?:\/\//i.test(cleanedPublic) &&
    !isLocalOrNativeOrigin(cleanedPublic) &&
    !isPreviewProxyHost(cleanedPublic)
  ) {
    return cleanedPublic;
  }

  const envApi = envObj.VITE_API_BASE_URL || '';
  const cleanedApi = String(envApi).trim().replace(/\/+$/, '');
  if (
    cleanedApi &&
    /^https?:\/\//i.test(cleanedApi) &&
    !isLocalOrNativeOrigin(cleanedApi) &&
    !isPreviewProxyHost(cleanedApi)
  ) {
    return cleanedApi;
  }

  const isNative =
    !options?.windowOriginOverride &&
    typeof Capacitor !== 'undefined' &&
    typeof Capacitor.isNativePlatform === 'function' &&
    Capacitor.isNativePlatform();

  if (!isNative) {
    const winOriginRaw =
      options?.windowOriginOverride ??
      (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
    const winOrigin = String(winOriginRaw).trim().replace(/\/+$/, '');
    if (winOrigin && !isLocalOrNativeOrigin(winOrigin) && !isPreviewProxyHost(winOrigin)) {
      return winOrigin;
    }
  }

  return FALLBACK_PUBLIC_WEB_ORIGIN;
}

/**
 * Detects whether a `/q/:questionId` visitor is on Android, iOS, or Desktop PC
 * so the post-answer prompt routes mobile users toward the SABI Android App (Play Store)
 * and desktop users cleanly toward the SABI Desktop WebApp.
 */
export function detectVisitorDevice(userAgentOverride?: string): 'android' | 'ios' | 'desktop' {
  const ua =
    userAgentOverride ??
    (typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : '');
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  return 'desktop';
}

/**
 * Builds the native SABI Android custom-scheme deep link (`sabi://q/<id>`) so
 * mobile visitors who already have the SABI APK installed can jump straight into the app.
 */
export function buildSabiAppDeepLink(
  questionId: string,
  _mode: SnapshotSourceMode = 'blitz'
): string {
  const canonical = normalizeCanonicalQuestionId(questionId) || questionId;
  return `sabi://q/${encodeURIComponent(canonical)}`;
}

/**
 * Optional Google Play Store URL (set via VITE_PLAY_STORE_URL once Android listing is published).
 * Empty string defaults cleanly to the WebApp Sign-Up flow with a Play Store launch notice.
 */
export function getPlayStoreAppUrl(): string {
  const raw =
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_PLAY_STORE_URL) || '';
  const trimmed = String(raw).trim();
  return /^https:\/\/play\.google\.com\//i.test(trimmed) ? trimmed : '';
}

/**
 * Builds a 100% clean, standalone clickable public question link:
 * e.g. `https://sabi-tan.vercel.app/q/SABI-CHM-PT-1`
 * Never includes localhost, query-string clutter, or messy text.
 */
export function buildQuestionShareUrl(
  questionId: string,
  _mode: SnapshotSourceMode = 'blitz',
  originOverride?: string
): string {
  const canonical = normalizeCanonicalQuestionId(questionId) || questionId;
  const candidateOrigin = (originOverride || '').trim().replace(/\/+$/, '');
  const safeOrigin =
    candidateOrigin &&
    /^https?:\/\//i.test(candidateOrigin) &&
    !isLocalOrNativeOrigin(candidateOrigin) &&
    !isPreviewProxyHost(candidateOrigin)
      ? candidateOrigin
      : getPublicShareOrigin(
          candidateOrigin ? { windowOriginOverride: candidateOrigin } : undefined
        );
  return `${safeOrigin}/q/${encodeURIComponent(canonical)}`;
}

/**
 * Returns the clean standalone share link for clipboard, WhatsApp, and native Android/Web share.
 * Keep `text` equal to the clean URL (`https://sabi-tan.vercel.app/q/<id>`) so recipients can
 * tap the link cleanly without messy question text dumped into the chat.
 */
export function buildQuestionShareCopy(params: {
  questionId: string;
  subjectLabel: string;
  topicLabel: string;
  questionText: string;
  mode: SnapshotSourceMode;
  originOverride?: string;
}): { url: string; text: string; whatsappUrl: string } {
  const url = buildQuestionShareUrl(params.questionId, params.mode, params.originOverride);
  const text = url;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(url)}`;
  return { url, text, whatsappUrl };
}

/**
 * Reliably copies text to the clipboard on Desktop Web, Mobile Web, iframe previews,
 * and Android WebView (falls back to off-screen textarea when Clipboard API is blocked).
 */
export async function copyTextReliably(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return Boolean(copied);
  } catch {
    return false;
  }
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const [header, base64] = dataUrl.split(',');
    if (!header || !base64) return null;
    const mimeMatch = /data:([^;]+);/i.exec(header);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

function triggerWebBlobDownload(blob: Blob, filename: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  try {
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
    }, 10000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Saves a rendered PNG Snapshot reliably on BOTH Android APK (via Capacitor Filesystem + Share)
 * and Desktop/Mobile Web (via Blob Object URL download, avoiding blocked data: URLs).
 */
export async function saveSnapshotImageToDevice(
  rendered: RenderedSnapshotImage
): Promise<{ ok: boolean; message: string }> {
  // 1. Native Android / iOS via Capacitor Filesystem + Native OS Share Sheet
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    const safeFilename =
      rendered.filename.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/\.png$/i, '') + '.png';
    try {
      const cached = await Filesystem.writeFile({
        path: safeFilename,
        data: rendered.base64Data,
        directory: Directory.Cache,
      });
      // Also attempt saving a copy into Documents/SABI-Snapshots when allowed by Android OS
      await Filesystem.writeFile({
        path: `SABI-Snapshots/${safeFilename}`,
        data: rendered.base64Data,
        directory: Directory.Documents,
        recursive: true,
      }).catch(() => null);

      await Share.share({
        title: 'Save SABI Question Snapshot',
        files: [cached.uri],
        dialogTitle: 'Save or Share SABI Snapshot',
      });
      return {
        ok: true,
        message: 'Snapshot image ready to save or share!',
      };
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('cancel') || err?.name === 'AbortError') {
        return {
          ok: true,
          message: `Snapshot saved to Documents/SABI-Snapshots/${safeFilename}`,
        };
      }
      return {
        ok: false,
        message: 'Could not save snapshot image on this device. Try Share Snapshot instead.',
      };
    }
  }

  // 2. Desktop & Mobile Web via Blob Object URL
  const blob = rendered.blob || dataUrlToBlob(rendered.dataUrl);
  if (blob && triggerWebBlobDownload(blob, rendered.filename)) {
    return {
      ok: true,
      message: 'Snapshot PNG downloaded — ready to post anywhere!',
    };
  }

  return {
    ok: false,
    message: 'Your browser blocked automatic download. Long-press the snapshot or copy the link.',
  };
}

/**
 * Shares a rendered PNG Snapshot + clean standalone `/q/:id` link natively on Android APK
 * (via Capacitor Filesystem + Capacitor Share external OS chooser) or Web (via Web Share API ->
 * reliable Clipboard + PNG download fallback so desktop users always get both image and clean link).
 */
export async function shareSnapshotNativeOrWeb(params: {
  rendered: RenderedSnapshotImage | null;
  title: string;
  text: string;
  url: string;
}): Promise<{ ok: boolean; cancelled?: boolean; message: string }> {
  const { rendered, title, url } = params;
  const cleanUrl = buildQuestionShareUrl(
    url.split('/q/')[1]?.split(/[?#]/)[0] || '',
    'blitz'
  );
  const finalUrl = url.includes('/q/') ? cleanUrl : url;

  // 1. Native Android / iOS Capacitor Share with real PNG attachment + clean standalone URL.
  //    Always opens the external Android OS Share Sheet (WhatsApp, Telegram, X, Messages, etc.)
  //    and never navigates the internal WebView.
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    try {
      if (rendered?.base64Data) {
        const safeFilename =
          rendered.filename.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/\.png$/i, '') + '.png';
        const written = await Filesystem.writeFile({
          path: safeFilename,
          data: rendered.base64Data,
          directory: Directory.Cache,
        });
        // On Android Capacitor SharePlugin, when `files` is provided, `text` supplies
        // Intent.EXTRA_TEXT (the image caption in WhatsApp/Telegram) and `files` supplies
        // Intent.EXTRA_STREAM (`image/png`).
        await Share.share({
          title,
          text: finalUrl,
          files: [written.uri],
          dialogTitle: 'Share SABI Question Snapshot',
        });
        return { ok: true, message: 'Shared snapshot image & clean question link!' };
      }

      await Share.share({
        title,
        text: finalUrl,
        dialogTitle: 'Share SABI Question',
      });
      return { ok: true, message: 'Shared clean question link!' };
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('cancel') || err?.name === 'AbortError') {
        return { ok: false, cancelled: true, message: '' };
      }
      // Fallback to clean URL-only native Android share sheet if file attachment was rejected
      try {
        await Share.share({ title, text: finalUrl, dialogTitle: 'Share SABI Question' });
        return { ok: true, message: 'Shared clean question link!' };
      } catch (fallbackErr: any) {
        const fbMsg = String(fallbackErr?.message || '').toLowerCase();
        if (fbMsg.includes('cancel') || fallbackErr?.name === 'AbortError') {
          return { ok: false, cancelled: true, message: '' };
        }
        const copied = await copyTextReliably(finalUrl);
        return {
          ok: copied,
          message: copied
            ? 'Clean question link copied — paste in WhatsApp or any app!'
            : 'Use the Copy button above to share this question link.',
        };
      }
    }
  }

  // 2. Web Share API (Mobile Chrome/Safari & supported Desktop browsers)
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const blob = rendered?.blob || (rendered ? dataUrlToBlob(rendered.dataUrl) : null);
    if (blob && rendered && typeof File !== 'undefined') {
      try {
        const file = new File([blob], rendered.filename, { type: 'image/png' });
        const navAny = navigator as Navigator & {
          canShare?: (data: ShareData) => boolean;
        };
        if (navAny.canShare && navAny.canShare({ files: [file] })) {
          await navigator.share({
            title,
            url: finalUrl,
            files: [file],
          });
          return { ok: true, message: 'Shared snapshot image & clean question link!' };
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          return { ok: false, cancelled: true, message: '' };
        }
        // Fall through to link share or desktop fallback
      }
    }

    try {
      await navigator.share({ title, url: finalUrl });
      return { ok: true, message: 'Shared clean question link!' };
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { ok: false, cancelled: true, message: '' };
      }
      // Fall through to desktop fallback (e.g. iframe blocks navigator.share with NotAllowedError)
    }
  }

  // 3. Desktop Web / Restricted Frame Bulletproof Fallback:
  // Copy ONLY the clean standalone link AND download the PNG snapshot image immediately.
  const copied = await copyTextReliably(finalUrl);
  const downloaded = rendered
    ? (await saveSnapshotImageToDevice(rendered)).ok
    : false;

  if (copied && downloaded) {
    return {
      ok: true,
      message: 'Snapshot PNG downloaded & clean link copied — paste anywhere!',
    };
  }
  if (copied) {
    return {
      ok: true,
      message: 'Clean question link copied to clipboard!',
    };
  }
  if (downloaded) {
    return {
      ok: true,
      message: 'Snapshot PNG downloaded! Copy the link above to share with friends.',
    };
  }
  return {
    ok: false,
    message: 'Copy the link above or tap WhatsApp to share this question.',
  };
}

// =============================================================================
// CANVAS PNG SNAPSHOT RENDERER (1080x1350 Crisp Branded Social Card)
// =============================================================================

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const normalized = stripMathToReadableText(text).replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const words = normalized.split(' ');
  const lines: string[] = [];
  let current = '';
  let truncated = false;

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) {
          truncated = true;
          current = '';
          break;
        }
      }
      // Handle unusually long single word (e.g., chemical formula or URL)
      if (ctx.measureText(word).width > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch + '…').width > maxWidth) break;
          chunk += ch;
        }
        current = chunk || word.slice(0, 12);
      } else {
        current = word;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  } else if (current) {
    truncated = true;
  }

  if (truncated && lines.length > 0) {
    const lastIdx = lines.length - 1;
    let last = lines[lastIdx];
    while (last.length > 4 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[lastIdx] = `${last}…`;
  }

  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

async function waitForWebFontsBriefly(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document) || !document.fonts?.ready) return;
  try {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => window.setTimeout(resolve, 500)),
    ]);
  } catch {
    // ignore
  }
}

function getCanvasModeLabel(mode: SnapshotSourceMode): string {
  switch (mode) {
    case 'blitz':
      return 'BLITZ SNAPSHOT';
    case 'custom':
      return 'CUSTOM PRACTICE';
    case 'cbt':
      return 'CBT REVIEW';
    default:
      return 'SMART PRACTICE';
  }
}

/**
 * Sanitizes inline `<svg>` markup and guarantees explicit `xmlns`, `width`, and `height`
 * attributes so `new Image()` data-URL decoding onto a 2D Canvas works across Chrome,
 * Safari, Firefox, and Android WebView.
 */
export function sanitizeSvgForSnapshot(rawSvg: string): {
  svg: string;
  viewBoxW: number;
  viewBoxH: number;
} {
  let clean = String(rawSvg || '')
    .trim()
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');

  const vbMatch = clean.match(/viewBox\s*=\s*["']\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*["']/i);
  const viewBoxW = vbMatch ? Math.max(60, Number(vbMatch[3]) || 360) : 360;
  const viewBoxH = vbMatch ? Math.max(60, Number(vbMatch[4]) || 200) : 200;

  if (!/xmlns\s*=/i.test(clean)) {
    clean = clean.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\bwidth\s*=/i.test(clean)) {
    clean = clean.replace(/<svg\b/i, `<svg width="${viewBoxW}"`);
  }
  if (!/\bheight\s*=/i.test(clean)) {
    clean = clean.replace(/<svg\b/i, `<svg height="${viewBoxH}"`);
  }

  return { svg: clean, viewBoxW, viewBoxH };
}

async function loadSnapshotMediaImage(srcUrl: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined' || !srcUrl) return null;
  const isJsdom =
    typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
  const timeoutMs = isJsdom ? 25 : 700;

  return new Promise<HTMLImageElement | null>((resolve) => {
    let settled = false;
    const img = new Image();
    if (!srcUrl.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    const finish = (result: HTMLImageElement | null) => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve(result);
      }
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = srcUrl;
  });
}

/**
 * Direct 2D Canvas vector primitive renderer for `<svg>` shapes & diagrams.
 * Draws `<line>`, `<rect>`, `<circle>`, `<polygon>`, `<polyline>`, `<path>`, and `<text>`
 * directly onto `ctx` whenever image rasterization is unavailable (e.g. headless/offline)
 * or alongside the diagram frame so geometric shapes, triangles, circles, vectors, and
 * scientific diagrams are always captured in the PNG snapshot.
 */
export function drawCanvasVectorPrimitivesFromSvg(
  ctx: CanvasRenderingContext2D,
  rawSvg: string,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): number {
  const { svg, viewBoxW, viewBoxH } = sanitizeSvgForSnapshot(rawSvg);
  const scale = Math.min((boxW - 36) / viewBoxW, (boxH - 28) / viewBoxH);
  const offsetX = boxX + (boxW - viewBoxW * scale) / 2;
  const offsetY = boxY + (boxH - viewBoxH * scale) / 2;

  const getAttr = (tag: string, name: string): string => {
    const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
    return m ? m[1].trim() : '';
  };

  let drawnCount = 0;
  ctx.save();

  // 1. <rect ...>
  const rectTags = svg.match(/<rect\b[^>]*\/?>/gi) || [];
  for (const tag of rectTags) {
    const x = offsetX + (Number(getAttr(tag, 'x')) || 0) * scale;
    const y = offsetY + (Number(getAttr(tag, 'y')) || 0) * scale;
    const w = (Number(getAttr(tag, 'width')) || 0) * scale;
    const h = (Number(getAttr(tag, 'height')) || 0) * scale;
    if (w <= 0 || h <= 0) continue;
    const fill = getAttr(tag, 'fill') || 'none';
    const stroke = getAttr(tag, 'stroke') || '#260559';
    const sw = Math.max(1.5, (Number(getAttr(tag, 'stroke-width')) || 2) * scale * 0.7);
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    if (fill && fill !== 'none') {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke && stroke !== 'none') {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = sw;
      ctx.stroke();
    }
    drawnCount += 1;
  }

  // 2. <circle ...>
  const circleTags = svg.match(/<circle\b[^>]*\/?>/gi) || [];
  for (const tag of circleTags) {
    const cx = offsetX + (Number(getAttr(tag, 'cx')) || 0) * scale;
    const cy = offsetY + (Number(getAttr(tag, 'cy')) || 0) * scale;
    const r = (Number(getAttr(tag, 'r')) || 0) * scale;
    if (r <= 0) continue;
    const fill = getAttr(tag, 'fill') || 'none';
    const stroke = getAttr(tag, 'stroke') || '#6C19E5';
    const sw = Math.max(1.5, (Number(getAttr(tag, 'stroke-width')) || 2) * scale * 0.7);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    if (fill && fill !== 'none') {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke && stroke !== 'none') {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = sw;
      ctx.stroke();
    }
    drawnCount += 1;
  }

  // 3. <line ...>
  const lineTags = svg.match(/<line\b[^>]*\/?>/gi) || [];
  for (const tag of lineTags) {
    const x1 = offsetX + (Number(getAttr(tag, 'x1')) || 0) * scale;
    const y1 = offsetY + (Number(getAttr(tag, 'y1')) || 0) * scale;
    const x2 = offsetX + (Number(getAttr(tag, 'x2')) || 0) * scale;
    const y2 = offsetY + (Number(getAttr(tag, 'y2')) || 0) * scale;
    const stroke = getAttr(tag, 'stroke') || '#260559';
    const sw = Math.max(1.8, (Number(getAttr(tag, 'stroke-width')) || 2) * scale * 0.75);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = sw;
    ctx.stroke();
    drawnCount += 1;
  }

  // 4. <polygon ...> and <polyline ...>
  const polyTags = svg.match(/<(?:polygon|polyline)\b[^>]*\/?>/gi) || [];
  for (const tag of polyTags) {
    const isClosed = /^<polygon/i.test(tag);
    const ptsRaw = getAttr(tag, 'points');
    const pairs = ptsRaw
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => !Number.isNaN(n));
    if (pairs.length < 4) continue;
    ctx.beginPath();
    for (let i = 0; i < pairs.length - 1; i += 2) {
      const px = offsetX + pairs[i] * scale;
      const py = offsetY + pairs[i + 1] * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    if (isClosed) ctx.closePath();
    const fill = getAttr(tag, 'fill') || (isClosed ? 'rgba(108, 25, 229, 0.10)' : 'none');
    const stroke = getAttr(tag, 'stroke') || '#6C19E5';
    const sw = Math.max(2, (Number(getAttr(tag, 'stroke-width')) || 2.5) * scale * 0.75);
    if (fill && fill !== 'none') {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke && stroke !== 'none') {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = sw;
      ctx.stroke();
    }
    drawnCount += 1;
  }

  // 5. Simple <path d="M ... L ... Z"> segments
  const pathTags = svg.match(/<path\b[^>]*\/?>/gi) || [];
  for (const tag of pathTags) {
    const d = getAttr(tag, 'd');
    if (!d) continue;
    const tokens = d.match(/[MLZmlz]|-?\d+(?:\.\d+)?/g) || [];
    let idx = 0;
    let cmd = 'M';
    let started = false;
    ctx.beginPath();
    while (idx < tokens.length) {
      const t = tokens[idx];
      if (/^[MLZmlz]$/.test(t)) {
        cmd = t.toUpperCase();
        idx += 1;
        if (cmd === 'Z') {
          ctx.closePath();
        }
        continue;
      }
      const xVal = Number(tokens[idx]);
      const yVal = Number(tokens[idx + 1]);
      if (!Number.isNaN(xVal) && !Number.isNaN(yVal)) {
        const px = offsetX + xVal * scale;
        const py = offsetY + yVal * scale;
        if (cmd === 'M' || !started) {
          ctx.moveTo(px, py);
          started = true;
          cmd = 'L';
        } else if (cmd === 'L') {
          ctx.lineTo(px, py);
        }
      }
      idx += 2;
    }
    if (started) {
      const fill = getAttr(tag, 'fill') || 'none';
      const stroke = getAttr(tag, 'stroke') || '#6C19E5';
      const sw = Math.max(2, (Number(getAttr(tag, 'stroke-width')) || 2.2) * scale * 0.75);
      if (fill && fill !== 'none') {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke && stroke !== 'none') {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = sw;
        ctx.stroke();
      }
      drawnCount += 1;
    }
  }

  // 6. <text ...>inner</text>
  const textRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let tm: RegExpExecArray | null;
  while ((tm = textRegex.exec(svg)) !== null) {
    const attrs = tm[1] || '';
    const rawContent = stripMathToReadableText(tm[2].replace(/<[^>]+>/g, '').trim());
    if (!rawContent) continue;
    const tx = offsetX + (Number(getAttr(attrs, 'x')) || 0) * scale;
    const ty = offsetY + (Number(getAttr(attrs, 'y')) || 0) * scale;
    const anchor = getAttr(attrs, 'text-anchor').toLowerCase();
    const fill = getAttr(attrs, 'fill') || '#260559';
    ctx.fillStyle = fill;
    ctx.font = '800 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign =
      anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left';
    ctx.fillText(rawContent, tx, ty);
    drawnCount += 1;
  }

  ctx.textAlign = 'left';
  ctx.restore();
  return drawnCount;
}

/**
 * Draws a structured JAMB exam table (or extracted Markdown pipe table) directly onto the 2D Canvas.
 */
export function drawCanvasTableBlock(
  ctx: CanvasRenderingContext2D,
  table: QuestionTablePayload,
  x: number,
  y: number,
  w: number
): number {
  const headers = Array.isArray(table.headers) ? table.headers : [];
  const rows = Array.isArray(table.rows) ? table.rows.slice(0, 6) : [];
  const colCount = Math.max(
    headers.length,
    ...rows.map((r) => (Array.isArray(r) ? r.length : 0)),
    1
  );
  const captionH = table.caption ? 42 : 0;
  const headerH = headers.length > 0 ? 48 : 0;
  const rowH = 44;
  const totalH = captionH + headerH + rows.length * rowH + 12;

  drawRoundedRect(ctx, x, y, w, totalH, 20);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#DFCFFA';
  ctx.lineWidth = 2;
  ctx.stroke();

  let curY = y;
  if (table.caption) {
    drawRoundedRect(ctx, x, curY, w, captionH, 18);
    ctx.fillStyle = '#EFE6FF';
    ctx.fill();
    ctx.fillStyle = '#6C19E5';
    ctx.font = '800 19px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(stripMathToReadableText(table.caption).slice(0, 64), x + 22, curY + 28);
    curY += captionH;
  }

  const colW = (w - 32) / colCount;
  if (headers.length > 0) {
    ctx.fillStyle = '#F2EAFF';
    ctx.fillRect(x + 4, curY, w - 8, headerH);
    ctx.fillStyle = '#260559';
    ctx.font = '800 21px "Plus Jakarta Sans", system-ui, sans-serif';
    headers.forEach((hText, cIdx) => {
      const cellX = x + 18 + cIdx * colW;
      const clean = stripMathToReadableText(hText);
      const lines = wrapCanvasText(ctx, clean, colW - 12, 1);
      if (lines[0]) ctx.fillText(lines[0], cellX, curY + 31);
    });
    curY += headerH;
  }

  rows.forEach((row, rIdx) => {
    ctx.fillStyle = rIdx % 2 === 0 ? '#FFFFFF' : '#FAF7FF';
    ctx.fillRect(x + 4, curY, w - 8, rowH);
    ctx.strokeStyle = '#EDE4FC';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + 12, curY);
    ctx.lineTo(x + w - 12, curY);
    ctx.stroke();

    ctx.fillStyle = '#260559';
    ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
    row.forEach((cell, cIdx) => {
      const cellX = x + 18 + cIdx * colW;
      const clean = stripMathToReadableText(cell);
      const lines = wrapCanvasText(ctx, clean, colW - 12, 1);
      if (lines[0]) ctx.fillText(lines[0], cellX, curY + 29);
    });
    curY += rowH;
  });

  return totalH;
}

/**
 * Draws a Bar Chart, Line Graph, or Pie Chart directly onto the 2D Canvas for PNG snapshot export.
 */
export function drawCanvasChartBlock(
  ctx: CanvasRenderingContext2D,
  chart: QuestionChartPayload,
  x: number,
  y: number,
  w: number
): number {
  const points = Array.isArray(chart.data) ? chart.data : [];
  if (points.length === 0) return 0;

  const boxH = 270;
  const palette = ['#6C19E5', '#FF7A00', '#059669', '#260559', '#DC2626', '#D97706'];

  drawRoundedRect(ctx, x, y, w, boxH, 22);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#DFCFFA';
  ctx.lineWidth = 2;
  ctx.stroke();

  let plotTop = y + 26;
  if (chart.title) {
    ctx.fillStyle = '#260559';
    ctx.font = '800 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(stripMathToReadableText(chart.title).slice(0, 62), x + w / 2, y + 34);
    ctx.textAlign = 'left';
    plotTop = y + 54;
  }

  if (chart.chartType === 'pie') {
    const total = Math.max(
      points.reduce((sum, p) => sum + Math.max(0, Number(p.value) || 0), 0),
      1
    );
    const cx = x + 210;
    const cy = plotTop + (boxH - (plotTop - y)) / 2 - 4;
    const r = Math.min(86, (boxH - (plotTop - y)) / 2 - 14);
    let angle = -Math.PI / 2;

    points.forEach((pt, idx) => {
      const val = Math.max(0, Number(pt.value) || 0);
      const slice = (val / total) * Math.PI * 2;
      const fill = pt.color || palette[idx % palette.length];
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, angle, angle + slice);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      const pct = Math.round((val / total) * 100);
      if (pct >= 10) {
        const mid = angle + slice / 2;
        const lx = cx + r * 0.62 * Math.cos(mid);
        const ly = cy + r * 0.62 * Math.sin(mid) + 6;
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '800 18px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${pct}%`, lx, ly);
      }
      angle += slice;
    });
    ctx.textAlign = 'left';

    // Pie Legend on the right
    const legendX = x + 360;
    let legendY = plotTop + 24;
    points.slice(0, 6).forEach((pt, idx) => {
      const val = Math.max(0, Number(pt.value) || 0);
      const pct = Math.round((val / total) * 100);
      const fill = pt.color || palette[idx % palette.length];

      drawRoundedRect(ctx, legendX, legendY - 16, 20, 20, 6);
      ctx.fillStyle = fill;
      ctx.fill();

      ctx.fillStyle = '#260559';
      ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
      const labelText = `${stripMathToReadableText(pt.label)}: ${pt.value} (${pct}%)`;
      ctx.fillText(labelText.slice(0, 36), legendX + 30, legendY + 1);
      legendY += 32;
    });

    return boxH;
  }

  // Bar or Line Graph
  const axisLeft = x + 84;
  const axisRight = x + w - 48;
  const axisBottom = y + boxH - 42;
  const plotH = Math.max(90, axisBottom - plotTop - 10);
  const plotW = Math.max(200, axisRight - axisLeft);
  const maxVal = Math.max(...points.map((p) => Number(p.value) || 0), 1);

  // Horizontal grid lines
  [0, 0.5, 1].forEach((ratio) => {
    const gy = axisBottom - ratio * plotH;
    ctx.strokeStyle = '#E5DCF7';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(axisLeft, gy);
    ctx.lineTo(axisRight, gy);
    ctx.stroke();

    const tickVal = Math.round(ratio * maxVal * 10) / 10;
    ctx.fillStyle = '#5A467A';
    ctx.font = '700 17px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(tickVal), axisLeft - 12, gy + 6);
  });

  // Main Axes
  ctx.strokeStyle = '#4A356E';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(axisLeft, plotTop);
  ctx.lineTo(axisLeft, axisBottom);
  ctx.lineTo(axisRight, axisBottom);
  ctx.stroke();

  if (chart.chartType === 'bar') {
    const slotW = plotW / points.length;
    const barW = Math.min(64, slotW * 0.58);
    points.forEach((pt, idx) => {
      const val = Number(pt.value) || 0;
      const bh = Math.max(4, (val / maxVal) * plotH);
      const bx = axisLeft + idx * slotW + (slotW - barW) / 2;
      const by = axisBottom - bh;
      const fill = pt.color || palette[idx % palette.length];

      drawRoundedRect(ctx, bx, by, barW, bh, 6);
      ctx.fillStyle = fill;
      ctx.fill();

      ctx.fillStyle = '#260559';
      ctx.font = '800 17px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(pt.value), bx + barW / 2, by - 6);

      ctx.fillStyle = '#3B2264';
      ctx.font = '700 17px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(
        stripMathToReadableText(pt.label).slice(0, 12),
        bx + barW / 2,
        axisBottom + 24
      );
    });
  } else {
    // Line graph
    ctx.strokeStyle = '#6C19E5';
    ctx.lineWidth = 4;
    ctx.beginPath();
    points.forEach((pt, idx) => {
      const step = points.length > 1 ? (plotW - 40) / (points.length - 1) : 0;
      const px = axisLeft + 20 + idx * step;
      const py = axisBottom - ((Number(pt.value) || 0) / maxVal) * plotH;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    points.forEach((pt, idx) => {
      const step = points.length > 1 ? (plotW - 40) / (points.length - 1) : 0;
      const px = axisLeft + 20 + idx * step;
      const py = axisBottom - ((Number(pt.value) || 0) / maxVal) * plotH;

      ctx.beginPath();
      ctx.arc(px, py, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#FF7A00';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#260559';
      ctx.font = '800 17px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(pt.value), px, py - 11);

      ctx.fillStyle = '#3B2264';
      ctx.font = '700 17px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(stripMathToReadableText(pt.label).slice(0, 12), px, axisBottom + 24);
    });
  }

  ctx.textAlign = 'left';
  return boxH;
}

/**
 * Generates a high-resolution PNG snapshot of the full SABI question & answer card
 * ready for external sharing (WhatsApp, X, Telegram, Instagram) or direct device save.
 * Phase 11: Captures reading passages, KaTeX math/chemistry, structured & inline tables,
 * bar/line/pie charts, SVG vector shapes, and raster diagrams with dynamic canvas height.
 */
export async function renderQuestionSnapshotPng(params: {
  question: PracticeFeedQuestion & { year?: number };
  mode: SnapshotSourceMode;
  includeAnswer: boolean;
  selectedOption: 'A' | 'B' | 'C' | 'D' | null;
  explanationStyle?: 'english' | 'pidgin';
  shareUrl: string;
}): Promise<RenderedSnapshotImage | null> {
  if (typeof document === 'undefined') return null;

  await waitForWebFontsBriefly();

  const { cleanedText, inlineTable } = extractInlineMarkdownTable(params.question.question);
  const mediaPayload = params.question.mediaPayload || null;
  const effectiveTable = mediaPayload?.table || inlineTable || null;
  const effectiveChart =
    mediaPayload?.chart && Array.isArray(mediaPayload.chart.data) && mediaPayload.chart.data.length > 0
      ? mediaPayload.chart
      : null;
  const effectiveSvg =
    mediaPayload?.svg && mediaPayload.svg.trim().startsWith('<svg')
      ? mediaPayload.svg.trim()
      : null;
  const effectiveImageUrl =
    params.question.imageUrl && params.question.imageUrl.trim().length > 0
      ? params.question.imageUrl.trim()
      : null;
  const trimmedSection = (params.question.section || '').trim();

  // Preload raster image or SVG data URL if present
  let loadedDiagramImg: HTMLImageElement | null = null;
  if (effectiveImageUrl) {
    loadedDiagramImg = await loadSnapshotMediaImage(effectiveImageUrl);
  } else if (effectiveSvg) {
    const { svg } = sanitizeSvgForSnapshot(effectiveSvg);
    const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    loadedDiagramImg = await loadSnapshotMediaImage(svgDataUrl);
  }

  // Estimate extra vertical height needed for passage, diagram/shape, chart, or table
  let extraMediaHeight = 0;
  if (trimmedSection) extraMediaHeight += 130;
  if (effectiveImageUrl || effectiveSvg) extraMediaHeight += 285;
  if (effectiveChart) extraMediaHeight += 290;
  if (effectiveTable) {
    const rowCount = Math.min(6, effectiveTable.rows?.length || 0);
    extraMediaHeight += (effectiveTable.caption ? 42 : 0) + 60 + rowCount * 44 + 24;
  }

  const width = 1080;
  const height = Math.max(1350, 1350 + extraMediaHeight);
  const highDpiScale =
    typeof window !== 'undefined' && typeof window.devicePixelRatio === 'number'
      ? Math.max(2, Math.min(3, Math.ceil(window.devicePixelRatio)))
      : 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * highDpiScale;
  canvas.height = height * highDpiScale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(highDpiScale, highDpiScale);
  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) {
    ctx.imageSmoothingQuality = 'high';
  }

  // 1. Background Midnight Purple Gradient (matches Screen 8 Blitz/Smart Practice)
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, '#23054F');
  bgGrad.addColorStop(0.55, '#1B033D');
  bgGrad.addColorStop(1, '#14022E');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Decorative ambient circles
  ctx.fillStyle = 'rgba(113, 26, 227, 0.24)';
  ctx.beginPath();
  ctx.arc(width - 60, 260, 220, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(113, 26, 227, 0.22)';
  ctx.lineWidth = 34;
  ctx.beginPath();
  ctx.arc(40, height - 240, 170, 0, Math.PI * 2);
  ctx.stroke();

  const padX = 68;
  const contentW = width - padX * 2;

  // 2. Top Brand Strip
  drawRoundedRect(ctx, padX, 56, 200, 62, 18);
  ctx.fillStyle = '#FFE824';
  ctx.fill();
  ctx.fillStyle = '#260559';
  ctx.font = '800 32px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('SABI', padX + 26, 98);
  ctx.font = '800 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#6C19E5';
  ctx.fillText('JAMB', padX + 118, 95);

  const modeLabel = getCanvasModeLabel(params.mode);
  drawRoundedRect(ctx, width - padX - 280, 62, 280, 50, 25);
  ctx.fillStyle = '#320D68';
  ctx.fill();
  ctx.fillStyle = '#FFE51E';
  ctx.font = '800 19px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(modeLabel, width - padX - 140, 94);
  ctx.textAlign = 'left';

  // 3. Subject Pill & Topic
  const subjectText = params.question.subjectLabel.toUpperCase();
  ctx.font = '800 22px "Plus Jakarta Sans", system-ui, sans-serif';
  const pillW = Math.min(340, ctx.measureText(subjectText).width + 48);
  drawRoundedRect(ctx, padX, 152, pillW, 48, 24);
  ctx.fillStyle = '#FFE51E';
  ctx.fill();
  ctx.fillStyle = '#260559';
  ctx.fillText(subjectText, padX + 24, 184);

  ctx.fillStyle = '#D5C3F4';
  ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
  const topicMeta = `${params.question.topicLabel}${
    params.question.year ? ` · UTME ${params.question.year}` : ''
  }`;
  ctx.fillText(topicMeta.slice(0, 42), padX + pillW + 20, 184);

  let cursorY = 236;

  // 3b. Optional Comprehension Passage / Context Banner
  if (trimmedSection) {
    ctx.font = '600 22px "Plus Jakarta Sans", system-ui, sans-serif';
    const sectionLines = wrapCanvasText(ctx, trimmedSection, contentW - 44, 3);
    const boxH = 44 + sectionLines.length * 30;
    drawRoundedRect(ctx, padX, cursorY, contentW, boxH, 18);
    ctx.fillStyle = 'rgba(44, 10, 94, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 229, 30, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#FFE51E';
    ctx.font = '800 16px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      trimmedSection.length > 200 ? 'READING PASSAGE / CONTEXT' : 'INSTRUCTION',
      padX + 22,
      cursorY + 26
    );

    ctx.fillStyle = '#EDE3FF';
    ctx.font = '600 21px "Plus Jakarta Sans", system-ui, sans-serif';
    let sy = cursorY + 54;
    for (const sLine of sectionLines) {
      ctx.fillText(sLine, padX + 22, sy);
      sy += 29;
    }
    cursorY += boxH + 22;
  } else {
    cursorY = 262;
  }

  // 4. Question Stem (KaTeX normalized to crisp Unicode math/chemistry)
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 37px "Plus Jakarta Sans", system-ui, sans-serif';
  const questionLines = wrapCanvasText(ctx, cleanedText || params.question.question, contentW, 6);
  for (const line of questionLines) {
    ctx.fillText(line, padX, cursorY);
    cursorY += 49;
  }

  // 4b. Visual Media Blocks: Raster Diagram / Vector SVG Shape / Table / Chart & Graph
  if (effectiveImageUrl || effectiveSvg) {
    cursorY += 8;
    const diagBoxH = mediaPayload?.caption ? 268 : 244;
    drawRoundedRect(ctx, padX, cursorY, contentW, diagBoxH, 22);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#DFCFFA';
    ctx.lineWidth = 2;
    ctx.stroke();

    const innerH = mediaPayload?.caption ? diagBoxH - 36 : diagBoxH - 16;
    if (
      loadedDiagramImg &&
      loadedDiagramImg.width > 0 &&
      loadedDiagramImg.height > 0
    ) {
      const scale = Math.min(
        (contentW - 48) / loadedDiagramImg.width,
        (innerH - 16) / loadedDiagramImg.height
      );
      const dw = loadedDiagramImg.width * scale;
      const dh = loadedDiagramImg.height * scale;
      const dx = padX + (contentW - dw) / 2;
      const dy = cursorY + 12 + (innerH - 16 - dh) / 2;
      ctx.drawImage(loadedDiagramImg, dx, dy, dw, dh);
    } else if (effectiveSvg) {
      drawCanvasVectorPrimitivesFromSvg(ctx, effectiveSvg, padX, cursorY + 6, contentW, innerH);
    } else if (effectiveImageUrl) {
      ctx.fillStyle = '#6C19E5';
      ctx.font = '800 22px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        stripMathToReadableText(mediaPayload?.alt || 'JAMB Question Diagram'),
        padX + contentW / 2,
        cursorY + innerH / 2
      );
      ctx.textAlign = 'left';
    }

    if (mediaPayload?.caption) {
      ctx.fillStyle = '#5A467A';
      ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        stripMathToReadableText(mediaPayload.caption).slice(0, 72),
        padX + contentW / 2,
        cursorY + diagBoxH - 14
      );
      ctx.textAlign = 'left';
    }

    cursorY += diagBoxH + 18;
  }

  if (effectiveTable) {
    cursorY += 6;
    const tableH = drawCanvasTableBlock(ctx, effectiveTable, padX, cursorY, contentW);
    cursorY += tableH + 18;
  }

  if (effectiveChart) {
    cursorY += 6;
    const chartH = drawCanvasChartBlock(ctx, effectiveChart, padX, cursorY, contentW);
    cursorY += chartH + 18;
  }

  // 5. Options A–D
  cursorY = Math.max(cursorY + 16, 456);
  const letters: ('A' | 'B' | 'C' | 'D')[] = ['A', 'B', 'C', 'D'];
  const optionH = 104;
  const optionGap = 20;

  for (const letter of letters) {
    const isCorrectOpt = letter === params.question.answer;
    const isSelectedOpt = params.selectedOption === letter;

    let cardBg = '#FFFFFF';
    let shadowColor = '#A88EE0';
    let textColor = '#260559';
    let badgeBg = '#F1E8FF';
    let badgeText = '#6C19E5';

    if (params.includeAnswer) {
      if (isCorrectOpt) {
        cardBg = '#10B968';
        shadowColor = '#088247';
        textColor = '#FFFFFF';
        badgeBg = '#FFFFFF';
        badgeText = '#088247';
      } else if (isSelectedOpt) {
        cardBg = '#E5484D';
        shadowColor = '#A82328';
        textColor = '#FFFFFF';
        badgeBg = '#FFFFFF';
        badgeText = '#A82328';
      } else {
        cardBg = 'rgba(255,255,255,0.42)';
        shadowColor = 'rgba(168,142,224,0.3)';
        textColor = '#260559';
        badgeBg = 'rgba(38,5,89,0.12)';
        badgeText = '#260559';
      }
    }

    // Shadow layer
    drawRoundedRect(ctx, padX, cursorY + 7, contentW, optionH, 24);
    ctx.fillStyle = shadowColor;
    ctx.fill();

    // Card surface
    drawRoundedRect(ctx, padX, cursorY, contentW, optionH, 24);
    ctx.fillStyle = cardBg;
    ctx.fill();

    // Letter Badge
    drawRoundedRect(ctx, padX + 22, cursorY + 24, 56, 56, 16);
    ctx.fillStyle = badgeBg;
    ctx.fill();
    ctx.fillStyle = badgeText;
    ctx.font = '800 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(letter, padX + 50, cursorY + 62);
    ctx.textAlign = 'left';

    // Option text (up to 2 lines)
    ctx.fillStyle = textColor;
    ctx.font = '700 27px "Plus Jakarta Sans", system-ui, sans-serif';
    const optLines = wrapCanvasText(ctx, params.question.options[letter], contentW - 140, 2);
    if (optLines.length === 1) {
      ctx.fillText(optLines[0], padX + 98, cursorY + 62);
    } else if (optLines.length >= 2) {
      ctx.fillText(optLines[0], padX + 98, cursorY + 46);
      ctx.fillText(optLines[1], padX + 98, cursorY + 80);
    }

    cursorY += optionH + optionGap;
  }

  // 6. Bottom Panel: Explanation (if answered) OR Challenge CTA (if unanswered)
  const panelY = Math.max(cursorY + 12, 976);
  const panelH = 224;
  if (params.includeAnswer) {
    const answeredRight =
      params.selectedOption === null || params.selectedOption === params.question.answer;
    drawRoundedRect(ctx, padX, panelY, contentW, panelH, 26);
    ctx.fillStyle = answeredRight ? '#B7F7D4' : '#FFD9DC';
    ctx.fill();

    ctx.fillStyle = '#1D0547';
    ctx.font = '800 28px "Plus Jakarta Sans", system-ui, sans-serif';
    const verdictHeadline =
      params.selectedOption === null
        ? `Verified Answer: Option ${params.question.answer}`
        : answeredRight
        ? `You picked ${params.selectedOption} · Correct!`
        : `You picked ${params.selectedOption} · Correct is Option ${params.question.answer}`;
    ctx.fillText(verdictHeadline, padX + 28, panelY + 48);

    const exp =
      params.explanationStyle === 'pidgin'
        ? params.question.explanationPidgin
        : params.question.explanationShort;
    ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
    const expLines = wrapCanvasText(ctx, exp, contentW - 56, 4);
    let expY = panelY + 90;
    for (const l of expLines) {
      ctx.fillText(l, padX + 28, expY);
      expY += 34;
    }
  } else {
    drawRoundedRect(ctx, padX, panelY + 10, contentW, 180, 26);
    ctx.fillStyle = '#FFE824';
    ctx.fill();

    ctx.fillStyle = '#260559';
    ctx.font = '800 32px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Think you sabi the answer?', padX + 32, panelY + 74);

    ctx.font = '700 24px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = '#4B2882';
    ctx.fillText(
      'Tap the SABI question link to pick A, B, C, or D and check your score!',
      padX + 32,
      panelY + 122
    );
  }

  // 7. Footer URL Strip
  const footerY = Math.max(height - 48, panelY + panelH + 46);
  ctx.fillStyle = '#C9B5F5';
  ctx.font = '700 21px "Plus Jakarta Sans", system-ui, sans-serif';
  const cleanDisplayUrl = params.shareUrl.replace(/^https?:\/\//i, '').slice(0, 68);
  ctx.fillText(`Play on SABI → ${cleanDisplayUrl}`, padX, footerY);

  const dataUrl = canvas.toDataURL('image/png', 1.0);
  const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
  const asyncBlob =
    typeof canvas.toBlob === 'function'
      ? await new Promise<Blob | null>((resolve) => {
          let settled = false;
          const timer = window.setTimeout(() => {
            if (!settled) {
              settled = true;
              resolve(null);
            }
          }, 800);
          try {
            canvas.toBlob(
              (result) => {
                if (!settled) {
                  settled = true;
                  window.clearTimeout(timer);
                  resolve(result);
                }
              },
              'image/png',
              1.0
            );
          } catch {
            if (!settled) {
              settled = true;
              window.clearTimeout(timer);
              resolve(null);
            }
          }
        })
      : null;
  const blob = asyncBlob || dataUrlToBlob(dataUrl);
  const canonical = normalizeCanonicalQuestionId(params.question.id) || 'question';

  return {
    dataUrl,
    base64Data,
    blob,
    filename: `sabi-${canonical.toLowerCase()}.png`,
  };
}
