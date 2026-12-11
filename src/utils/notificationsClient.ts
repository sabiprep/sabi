import { apiGetJson, apiPatchJson, apiPostJson, apiPutJson } from './apiClient';
import {
  loadNotifications,
  saveNotifications,
  type SabiNotificationItem,
} from './cbtAndCustomEngine';
import { readScopedItem, writeScopedItem } from './accountStorage';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const PREFS_STORAGE_KEY = 'sabi_wonderland_prefs_v1';

export interface ServerInAppNotificationRow {
  id: string;
  notification_key: string;
  title: string;
  body: string;
  data?: Record<string, unknown> | null;
  read_at?: string | null;
  created_at: string;
}

export interface ServerNotificationPreferenceRow {
  channel: 'email' | 'push' | 'in_app' | 'sms';
  notification_key: string;
  enabled: boolean;
  quiet_hours?: {
    enabled?: boolean;
    start?: string;
    end?: string;
    timezone?: string;
  } | null;
}

export interface NotificationPrefsSnapshot {
  dailyStreakReminders: boolean;
  quietHoursEnabled: boolean;
}

/**
 * Ensures notification action links only ever navigate to safe internal SPA routes.
 * Rejects external URLs, protocol-relative URLs, backslashes, and javascript:/data: schemes.
 */
export function sanitizeInternalActionPath(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /^[a-z]+:/i.test(trimmed)
  ) {
    return undefined;
  }
  return trimmed;
}

export function formatRelativeNotificationTime(
  iso: string | null | undefined,
  nowMs: number = Date.now(),
): string {
  if (!iso) return 'Recently';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
}

function inferNotificationCategory(
  key: string,
  data?: Record<string, unknown> | null,
): SabiNotificationItem['category'] {
  const explicit = typeof data?.category === 'string' ? data.category.toLowerCase() : '';
  if (explicit === 'streak' || explicit === 'cbt' || explicit === 'coach') {
    return explicit;
  }
  const normalizedKey = String(key || '').toLowerCase();
  if (normalizedKey.includes('streak')) return 'streak';
  if (normalizedKey.includes('cbt') || normalizedKey.includes('mock')) return 'cbt';
  return 'coach';
}

export function mapServerNotificationToItem(
  row: ServerInAppNotificationRow,
  nowMs?: number,
): SabiNotificationItem {
  const data = row.data && typeof row.data === 'object' ? row.data : {};
  const actionPath = sanitizeInternalActionPath(data.actionPath);
  const actionLabel =
    typeof data.actionLabel === 'string' && data.actionLabel.trim()
      ? data.actionLabel.trim().slice(0, 60)
      : undefined;

  return {
    id: String(row.id),
    category: inferNotificationCategory(row.notification_key, data),
    title: String(row.title || 'SABI Update'),
    body: String(row.body || ''),
    timeAgo: formatRelativeNotificationTime(row.created_at, nowMs),
    read: Boolean(row.read_at),
    ...(actionPath ? { actionPath } : {}),
    ...(actionLabel ? { actionLabel } : {}),
  };
}

function mirrorNotificationPrefsLocally(prefs: NotificationPrefsSnapshot): void {
  try {
    writeScopedItem('sabi_streak_alerts_v1', String(prefs.dailyStreakReminders));
    writeScopedItem('sabi_quiet_hours_v1', String(prefs.quietHoursEnabled));
    const raw = readScopedItem(PREFS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    writeScopedItem(
      PREFS_STORAGE_KEY,
      JSON.stringify({
        soundEnabled: true,
        aiExplanationsConsent: true,
        ...parsed,
        dailyReminder: prefs.dailyStreakReminders,
        quietHours: prefs.quietHoursEnabled,
      }),
    );
  } catch {
    // ignore storage errors
  }
}

export async function fetchNotificationsFromServer(limit = 30): Promise<{
  ok: boolean;
  items: SabiNotificationItem[];
  fromServer: boolean;
}> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const res = await apiGetJson<{ notifications?: ServerInAppNotificationRow[] }>(
    `/api/notifications?limit=${safeLimit}`,
  );
  if (!res.ok || !Array.isArray(res.data?.notifications)) {
    return { ok: false, items: loadNotifications(), fromServer: false };
  }

  const serverItems = res.data.notifications.map((row) => mapServerNotificationToItem(row));
  if (serverItems.length > 0) {
    saveNotifications(serverItems);
    return { ok: true, items: serverItems, fromServer: true };
  }

  return { ok: true, items: loadNotifications(), fromServer: true };
}

export async function markNotificationReadOnServer(id: string): Promise<boolean> {
  if (!UUID_REGEX.test(id)) return false;
  const res = await apiPatchJson(`/api/notifications/${encodeURIComponent(id)}/read`, {});
  return res.ok;
}

export async function markAllNotificationsReadOnServer(): Promise<boolean> {
  const res = await apiPatchJson('/api/notifications/read-all', {});
  return res.ok;
}

export async function fetchNotificationPreferencesFromServer(): Promise<NotificationPrefsSnapshot | null> {
  const res = await apiGetJson<{ preferences?: ServerNotificationPreferenceRow[] }>(
    '/api/notifications/preferences',
  );
  if (!res.ok || !Array.isArray(res.data?.preferences) || res.data.preferences.length === 0) {
    return null;
  }

  const primary =
    res.data.preferences.find(
      (p) => p.notification_key === 'daily_streak_reminder' && p.channel === 'in_app',
    ) ||
    res.data.preferences.find((p) => p.notification_key === 'daily_streak_reminder') ||
    res.data.preferences[0];

  const snapshot: NotificationPrefsSnapshot = {
    dailyStreakReminders: primary.enabled !== false,
    quietHoursEnabled: primary.quiet_hours?.enabled !== false,
  };
  mirrorNotificationPrefsLocally(snapshot);
  return snapshot;
}

export async function saveNotificationPreferencesToServer(
  prefs: NotificationPrefsSnapshot,
): Promise<boolean> {
  mirrorNotificationPrefsLocally(prefs);
  const quietHours = {
    enabled: prefs.quietHoursEnabled,
    start: '22:00',
    end: '06:00',
    timezone: 'Africa/Lagos',
  };

  const results = await Promise.all([
    apiPutJson('/api/notifications/preferences', {
      channel: 'in_app',
      notificationKey: 'daily_streak_reminder',
      enabled: prefs.dailyStreakReminders,
      quietHours,
    }),
    apiPutJson('/api/notifications/preferences', {
      channel: 'push',
      notificationKey: 'daily_streak_reminder',
      enabled: prefs.dailyStreakReminders,
      quietHours,
    }),
  ]);

  return results.some((r) => r.ok);
}

export async function fetchAiConsentFromServer(): Promise<{
  ok: boolean;
  granted: boolean | null;
}> {
  const res = await apiGetJson<{ granted?: boolean; recordedAt?: string | null }>(
    '/api/ai/consent',
  );
  if (!res.ok || !res.data) {
    return { ok: false, granted: null };
  }
  // If user has never recorded a consent row yet, recordedAt is null — do not force false.
  if (!res.data.recordedAt) {
    return { ok: true, granted: null };
  }
  return { ok: true, granted: res.data.granted === true };
}

export async function saveAiConsentToServer(granted: boolean): Promise<boolean> {
  const res = await apiPostJson('/api/ai/consent', { granted });
  return res.ok;
}
