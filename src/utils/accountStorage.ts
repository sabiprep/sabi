/**
 * Per-account localStorage isolation utility.
 *
 * When a user is authenticated (`sabi_active_user_id` is set), all reads from
 * account-scoped keys target `${baseKey}::${userId}` strictly (zero fallback to
 * unscoped keys or another user's keys) so User B can never see or blindly merge
 * User A's local data.
 *
 * Selected identity/config keys may pass `mirrorUnscoped: true` on write/remove
 * to preserve compatibility with synchronous pre-hydration helpers, while
 * `clearAccountScopedKey` / `clearAllAccountScopedKeys` cleans both unscoped and
 * `::${userId}` buckets on sign-out or account switch.
 */

export const ACTIVE_USER_ID_KEY = 'sabi_active_user_id';

export interface ScopedReadOptions {
  userId?: string | null;
  allowUnscopedFallback?: boolean;
}

export interface ScopedWriteOptions {
  userId?: string | null;
  mirrorUnscoped?: boolean;
}

function resolveBrowserStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      return localStorage;
    }
  } catch {
    // ignore
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

export function getActiveStorageUserId(): string | null {
  const storage = resolveBrowserStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(ACTIVE_USER_ID_KEY);
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export function setActiveStorageUserId(userId: string | null | undefined): void {
  const storage = resolveBrowserStorage();
  if (!storage) return;
  try {
    const trimmed = typeof userId === 'string' ? userId.trim() : '';
    if (trimmed) {
      storage.setItem(ACTIVE_USER_ID_KEY, trimmed);
    } else {
      storage.removeItem(ACTIVE_USER_ID_KEY);
    }
  } catch {
    // ignore quota/security errors
  }
}

export function getScopedStorageKey(baseKey: string, userId?: string | null): string {
  if (baseKey === ACTIVE_USER_ID_KEY) return baseKey;
  const uid = userId !== undefined ? userId : getActiveStorageUserId();
  if (!uid) return baseKey;
  return `${baseKey}::${uid}`;
}

export function readScopedItem(baseKey: string, options?: ScopedReadOptions): string | null {
  const storage = resolveBrowserStorage();
  if (!storage) return null;
  try {
    const uid = options?.userId !== undefined ? options.userId : getActiveStorageUserId();
    if (!uid) {
      return storage.getItem(baseKey);
    }
    const scopedVal = storage.getItem(`${baseKey}::${uid}`);
    if (scopedVal !== null) {
      return scopedVal;
    }
    if (options?.allowUnscopedFallback === true) {
      return storage.getItem(baseKey);
    }
    return null;
  } catch {
    return null;
  }
}

export function writeScopedItem(
  baseKey: string,
  value: string,
  options?: ScopedWriteOptions
): void {
  const storage = resolveBrowserStorage();
  if (!storage) return;
  try {
    const uid = options?.userId !== undefined ? options.userId : getActiveStorageUserId();
    if (!uid) {
      storage.setItem(baseKey, value);
      return;
    }
    storage.setItem(`${baseKey}::${uid}`, value);
    if (options?.mirrorUnscoped) {
      storage.setItem(baseKey, value);
    }
  } catch {
    // ignore quota errors
  }
}

export function removeScopedItem(baseKey: string, options?: ScopedWriteOptions): void {
  const storage = resolveBrowserStorage();
  if (!storage) return;
  try {
    const uid = options?.userId !== undefined ? options.userId : getActiveStorageUserId();
    if (uid) {
      storage.removeItem(`${baseKey}::${uid}`);
    }
    if (!uid || options?.mirrorUnscoped) {
      storage.removeItem(baseKey);
    }
  } catch {
    // ignore storage errors
  }
}

export function readScopedJson<T>(
  baseKey: string,
  fallback: T,
  options?: ScopedReadOptions
): T {
  const raw = readScopedItem(baseKey, options);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeScopedJson(
  baseKey: string,
  value: unknown,
  options?: ScopedWriteOptions
): void {
  writeScopedItem(baseKey, JSON.stringify(value), options);
}

/**
 * Removes all keys in `keys` across both unscoped storage and `${key}::${userId}`
 * (including any provided previous userId) before clearing `sabi_active_user_id`.
 */
export function purgeAccountScopedStorageKeys(
  keys: readonly string[],
  extraUserIds: Array<string | null | undefined> = []
): void {
  const storage = resolveBrowserStorage();
  if (!storage) return;
  try {
    const activeId = getActiveStorageUserId();
    const userIdsToPurge = Array.from(
      new Set([activeId, ...extraUserIds].filter((id): id is string => Boolean(id && id.trim())))
    );
    for (const key of keys) {
      storage.removeItem(key);
      if (key !== ACTIVE_USER_ID_KEY) {
        for (const uid of userIdsToPurge) {
          storage.removeItem(`${key}::${uid}`);
        }
      }
    }
    storage.removeItem(ACTIVE_USER_ID_KEY);
  } catch {
    // ignore storage errors
  }
}
