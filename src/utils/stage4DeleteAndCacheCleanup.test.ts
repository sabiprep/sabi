import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyProfileToDeviceCache,
  runSignOutFlow,
} from '../context/AuthContext';
import {
  clearUserAttachmentCache,
  getAttachmentFromLocalCache,
  saveAttachmentToLocalCache,
} from './sabiAttachmentCache';

function createMockStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
  };
}

describe('Stage 4 — Account Deletion Instant Cleanup & Scoped Attachment Cache Purge', () => {
  beforeEach(async () => {
    const storage = createMockStorage();
    Object.defineProperty(globalThis, 'window', {
      value: {
        location: { origin: 'https://sabi-tan.vercel.app', hostname: 'sabi-tan.vercel.app' },
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
    });
    await clearUserAttachmentCache('user-deleted');
    await clearUserAttachmentCache('user-other');
    await clearUserAttachmentCache('user-normal');
  });

  it('skips Study Vault flush, uses local Supabase sign-out, and wipes only the deleted user attachment cache', async () => {
    const callOrder: string[] = [];

    await saveAttachmentToLocalCache(
      {
        id: 'att-del-1',
        kind: 'image',
        name: 'deleted-photo.png',
        mimeType: 'image/png',
        sizeBytes: 128,
        dataUrl: 'data:image/png;base64,REVMRVRFRA==',
      },
      'user-deleted'
    );
    await saveAttachmentToLocalCache(
      {
        id: 'att-keep-1',
        kind: 'image',
        name: 'other-photo.png',
        mimeType: 'image/png',
        sizeBytes: 128,
        dataUrl: 'data:image/png;base64,S0VFUA==',
      },
      'user-other'
    );

    applyProfileToDeviceCache({
      id: 'user-deleted',
      email: 'gone@sabi.ng',
      sabi_unique_id: 'DEL123',
      full_name: 'Deleted Student',
      phone: '+2348000000001',
      state_of_origin: 'Lagos',
      auth_providers: ['email'],
      onboarding_completed: true,
    });

    const flushStudyVault = vi.fn(async () => {
      callOrder.push('flush');
      return true;
    });
    const supabaseSignOut = vi.fn(async (opts?: { scope: 'local' | 'global' }) => {
      callOrder.push(`supabaseSignOut:${opts?.scope ?? 'default'}`);
    });

    await runSignOutFlow(
      {
        skipCloudFlush: true,
        clearLocalAttachments: true,
        targetUserId: 'user-deleted',
      },
      {
        flushStudyVault,
        supabaseSignOut,
        clearAttachments: async (uid) => {
          callOrder.push(`clearAttachments:${uid ?? 'null'}`);
          await clearUserAttachmentCache(uid);
        },
        clearDeviceCache: (extraIds) => {
          callOrder.push(`clearDeviceCache:${(extraIds || []).join(',')}`);
          localStorage.clear();
        },
      }
    );

    expect(flushStudyVault).not.toHaveBeenCalled();
    expect(supabaseSignOut).toHaveBeenCalledTimes(1);
    expect(supabaseSignOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(callOrder).toEqual([
      'supabaseSignOut:local',
      'clearAttachments:user-deleted',
      'clearDeviceCache:user-deleted',
    ]);

    expect(await getAttachmentFromLocalCache('att-del-1', 'user-deleted')).toBeNull();
    const otherRecord = await getAttachmentFromLocalCache('att-keep-1', 'user-other');
    expect(otherRecord?.name).toBe('other-photo.png');
  });

  it('captures active storage user ID before clearing device cache when targetUserId is omitted', async () => {
    applyProfileToDeviceCache({
      id: 'user-deleted',
      email: 'fallback@sabi.ng',
      sabi_unique_id: 'FBL123',
      full_name: 'Fallback Student',
      phone: '+2348000000002',
      state_of_origin: 'Oyo',
      auth_providers: ['email'],
      onboarding_completed: true,
    });

    await saveAttachmentToLocalCache(
      {
        id: 'att-fallback',
        kind: 'document',
        name: 'notes.txt',
        mimeType: 'text/plain',
        sizeBytes: 64,
        extractedText: 'private notes',
      },
      'user-deleted'
    );

    const clearAttachments = vi.fn(async (uid?: string | null) => {
      await clearUserAttachmentCache(uid);
    });

    await runSignOutFlow(
      { skipCloudFlush: true, clearLocalAttachments: true },
      {
        supabaseSignOut: vi.fn(async () => {}),
        clearAttachments,
      }
    );

    expect(clearAttachments).toHaveBeenCalledWith('user-deleted');
    expect(await getAttachmentFromLocalCache('att-fallback', 'user-deleted')).toBeNull();
    expect(localStorage.getItem('sabi_active_user_id')).toBeNull();
  });

  it('keeps cloud flush and preserves scoped local attachments during normal sign-out', async () => {
    await saveAttachmentToLocalCache(
      {
        id: 'att-normal',
        kind: 'image',
        name: 'homework.png',
        mimeType: 'image/png',
        sizeBytes: 128,
        dataUrl: 'data:image/png;base64,Tk9STUFM',
      },
      'user-normal'
    );

    const flushStudyVault = vi.fn(async () => true);
    const supabaseSignOut = vi.fn(async () => {});
    const clearAttachments = vi.fn(async () => {});

    await runSignOutFlow(undefined, {
      currentUserId: 'user-normal',
      flushStudyVault,
      supabaseSignOut,
      clearAttachments,
    });

    expect(flushStudyVault).toHaveBeenCalledTimes(1);
    expect(supabaseSignOut).toHaveBeenCalledWith(undefined);
    expect(clearAttachments).not.toHaveBeenCalled();

    const preserved = await getAttachmentFromLocalCache('att-normal', 'user-normal');
    expect(preserved?.name).toBe('homework.png');
  });

  it('wires Screen11AccountProfileWonderland account deletion to skip flush and clear local attachments', () => {
    const profilePath = path.resolve(process.cwd(), 'src/pages/Screen11AccountProfileWonderland.tsx');
    const source = fs.readFileSync(profilePath, 'utf8');
    expect(source).toContain('const deletedUserId = user?.id ?? profile?.id ?? null;');
    expect(source).toContain('skipCloudFlush: true');
    expect(source).toContain('clearLocalAttachments: true');
    expect(source).toContain('targetUserId: deletedUserId');
  });
});
