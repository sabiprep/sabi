/**
 * Local-First Attachment Vault (IndexedDB + In-Memory Fallback)
 *
 * Stores high-resolution image data URLs and full extracted document text
 * locally per signed-in user (`getActiveStorageUserId()` || 'guest') so:
 * - Sent images & documents remain crisp and tap-to-viewable before & after send
 * - Regenerate & follow-up turns re-hydrate full-resolution media cleanly
 * - localStorage & cloud Postgres never bloat with heavy base64 blobs
 * - Total local cache stays strictly bounded (<= 80 MB / <= 120 items per user) via LRU eviction
 */
import { getActiveStorageUserId } from './accountStorage';
import type { AssistantAttachmentPayload } from './assistantAttachments';

export const ATTACHMENT_CACHE_DB_NAME = 'sabi_attachment_vault_v1';
export const ATTACHMENT_CACHE_STORE_NAME = 'attachments';
export const MAX_CACHE_ITEMS_PER_USER = 120;
export const MAX_CACHE_BYTES_PER_USER = 80 * 1024 * 1024;

export interface CachedAttachmentRecord extends AssistantAttachmentPayload {
  cacheKey: string;
  userScope: string;
  approxBytes: number;
  savedAt: number;
  lastAccessedAt: number;
}

const memoryFallbackCache = new Map<string, CachedAttachmentRecord>();

function resolveUserScope(explicitUserId?: string | null): string {
  const uid = explicitUserId !== undefined ? explicitUserId : getActiveStorageUserId();
  return uid && uid.trim() ? uid.trim() : 'guest';
}

function makeCacheKey(id: string, userScope: string): string {
  return `${userScope}::${id}`;
}

function estimateRecordBytes(att: AssistantAttachmentPayload): number {
  return (
    (att.dataUrl?.length || 0) +
    (att.thumbnailDataUrl?.length || 0) +
    (att.extractedText?.length || 0) +
    256
  );
}

function hasIndexedDb(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && Boolean(indexedDB?.open);
  } catch {
    return false;
  }
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(ATTACHMENT_CACHE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(ATTACHMENT_CACHE_STORE_NAME)) {
          const store = db.createObjectStore(ATTACHMENT_CACHE_STORE_NAME, {
            keyPath: 'cacheKey',
          });
          store.createIndex('userScope', 'userScope', { unique: false });
          store.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function pruneMemoryForUser(userScope: string): void {
  const records = Array.from(memoryFallbackCache.values())
    .filter((r) => r.userScope === userScope)
    .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);

  let totalBytes = records.reduce((sum, r) => sum + r.approxBytes, 0);
  let count = records.length;

  for (const rec of records) {
    if (count <= MAX_CACHE_ITEMS_PER_USER && totalBytes <= MAX_CACHE_BYTES_PER_USER) {
      break;
    }
    memoryFallbackCache.delete(rec.cacheKey);
    totalBytes -= rec.approxBytes;
    count -= 1;
  }
}

async function pruneIndexedDbForUser(db: IDBDatabase, userScope: string): Promise<void> {
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(ATTACHMENT_CACHE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(ATTACHMENT_CACHE_STORE_NAME);
      const index = store.index('userScope');
      const req = index.getAll(IDBKeyRange.only(userScope));

      req.onsuccess = () => {
        const list = (Array.isArray(req.result) ? req.result : []) as CachedAttachmentRecord[];
        list.sort((a, b) => (a.lastAccessedAt || a.savedAt || 0) - (b.lastAccessedAt || b.savedAt || 0));
        let totalBytes = list.reduce((sum, item) => sum + (item.approxBytes || 0), 0);
        let count = list.length;

        for (const item of list) {
          if (count <= MAX_CACHE_ITEMS_PER_USER && totalBytes <= MAX_CACHE_BYTES_PER_USER) {
            break;
          }
          store.delete(item.cacheKey);
          totalBytes -= item.approxBytes || 0;
          count -= 1;
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveAttachmentToLocalCache(
  att: AssistantAttachmentPayload,
  userId?: string | null
): Promise<void> {
  if (!att?.id) return;
  const userScope = resolveUserScope(userId);
  const cacheKey = makeCacheKey(att.id, userScope);
  const now = Date.now();
  const record: CachedAttachmentRecord = {
    id: att.id,
    kind: att.kind,
    name: att.name,
    mimeType: att.mimeType,
    sizeBytes: att.sizeBytes,
    ...(att.dataUrl ? { dataUrl: att.dataUrl } : {}),
    ...(att.thumbnailDataUrl ? { thumbnailDataUrl: att.thumbnailDataUrl } : {}),
    ...(att.extractedText ? { extractedText: att.extractedText } : {}),
    cacheKey,
    userScope,
    approxBytes: estimateRecordBytes(att),
    savedAt: now,
    lastAccessedAt: now,
  };

  memoryFallbackCache.set(cacheKey, record);
  pruneMemoryForUser(userScope);

  const db = await openVaultDb();
  if (!db) return;

  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(ATTACHMENT_CACHE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(ATTACHMENT_CACHE_STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    await pruneIndexedDbForUser(db, userScope);
  } catch {
    // Non-fatal: memoryFallbackCache still preserves the current session
  } finally {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
}

export async function saveAttachmentsToLocalCache(
  attachments: AssistantAttachmentPayload[],
  userId?: string | null
): Promise<void> {
  if (!Array.isArray(attachments) || attachments.length === 0) return;
  await Promise.all(attachments.map((att) => saveAttachmentToLocalCache(att, userId)));
}

export async function getAttachmentFromLocalCache(
  id: string,
  userId?: string | null
): Promise<CachedAttachmentRecord | null> {
  if (!id) return null;
  const userScope = resolveUserScope(userId);
  const cacheKey = makeCacheKey(id, userScope);
  const memHit = memoryFallbackCache.get(cacheKey);

  const db = await openVaultDb();
  if (!db) {
    if (memHit) {
      memHit.lastAccessedAt = Date.now();
    }
    return memHit || null;
  }

  try {
    const dbRecord = await new Promise<CachedAttachmentRecord | null>((resolve) => {
      const tx = db.transaction(ATTACHMENT_CACHE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(ATTACHMENT_CACHE_STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const result = req.result as CachedAttachmentRecord | undefined;
        if (result) {
          result.lastAccessedAt = Date.now();
          store.put(result);
          resolve(result);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });

    if (dbRecord) {
      memoryFallbackCache.set(cacheKey, dbRecord);
      return dbRecord;
    }
    return memHit || null;
  } catch {
    return memHit || null;
  } finally {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
}

export async function hydrateAttachmentFromLocalCache(
  att: AssistantAttachmentPayload,
  userId?: string | null
): Promise<AssistantAttachmentPayload> {
  const cached = await getAttachmentFromLocalCache(att.id, userId);
  if (!cached) return att;

  const preferredDataUrl =
    cached.dataUrl && (!att.dataUrl || cached.dataUrl.length >= att.dataUrl.length)
      ? cached.dataUrl
      : att.dataUrl;
  const preferredThumb = cached.thumbnailDataUrl || att.thumbnailDataUrl;
  const preferredText =
    cached.extractedText &&
    (!att.extractedText || cached.extractedText.length >= att.extractedText.length)
      ? cached.extractedText
      : att.extractedText;

  return {
    id: att.id,
    kind: att.kind,
    name: att.name || cached.name,
    mimeType: att.mimeType || cached.mimeType,
    sizeBytes: att.sizeBytes || cached.sizeBytes,
    ...(preferredDataUrl ? { dataUrl: preferredDataUrl } : {}),
    ...(preferredThumb ? { thumbnailDataUrl: preferredThumb } : {}),
    ...(preferredText ? { extractedText: preferredText } : {}),
  };
}

export async function hydrateAttachmentsFromLocalCache(
  attachments: AssistantAttachmentPayload[],
  userId?: string | null
): Promise<AssistantAttachmentPayload[]> {
  if (!Array.isArray(attachments) || attachments.length === 0) return [];
  return Promise.all(attachments.map((att) => hydrateAttachmentFromLocalCache(att, userId)));
}

export async function clearUserAttachmentCache(userId?: string | null): Promise<void> {
  const userScope = resolveUserScope(userId);
  for (const [key, rec] of memoryFallbackCache.entries()) {
    if (rec.userScope === userScope) {
      memoryFallbackCache.delete(key);
    }
  }

  const db = await openVaultDb();
  if (!db) return;

  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(ATTACHMENT_CACHE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(ATTACHMENT_CACHE_STORE_NAME);
      const index = store.index('userScope');
      const req = index.getAllKeys(IDBKeyRange.only(userScope));
      req.onsuccess = () => {
        const keys = Array.isArray(req.result) ? req.result : [];
        for (const k of keys) {
          store.delete(k);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // ignore
  } finally {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
}
