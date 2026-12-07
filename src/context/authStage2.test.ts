import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyProfileToDeviceCache,
  clearUserDeviceCache,
  resolveProtectedRouteTarget,
  sanitizeAuthRedirectPath,
} from './AuthContext';
import { getSabiAuthRedirectUrl } from '../lib/supabase';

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

describe('Stage 2 — Client Auth Hydration, Route Guards & Device Cache Isolation', () => {
  beforeEach(() => {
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
  });

  it('sanitizes post-login redirect paths and blocks external or loop targets', () => {
    expect(sanitizeAuthRedirectPath('/practice/session?mode=blitz')).toBe(
      '/practice/session?mode=blitz'
    );
    expect(sanitizeAuthRedirectPath('/assistant')).toBe('/assistant');
    expect(sanitizeAuthRedirectPath('https://evil.example.com/phish')).toBe('/home');
    expect(sanitizeAuthRedirectPath('//evil.example.com')).toBe('/home');
    expect(sanitizeAuthRedirectPath('javascript:alert(1)')).toBe('/home');
    expect(sanitizeAuthRedirectPath('/auth/sign-in')).toBe('/home');
    expect(sanitizeAuthRedirectPath('/welcome')).toBe('/home');
    expect(sanitizeAuthRedirectPath(null)).toBe('/home');
  });

  it('computes protected route decisions cleanly across loading, unauthenticated, and onboarding states', () => {
    expect(
      resolveProtectedRouteTarget({
        status: 'loading',
        onboardingCompleted: false,
        requireOnboarding: true,
        currentPath: '/home',
      })
    ).toBe('loading');

    expect(
      resolveProtectedRouteTarget({
        status: 'unauthenticated',
        onboardingCompleted: false,
        requireOnboarding: true,
        currentPath: '/practice/setup?mode=smart',
      })
    ).toBe('/auth/sign-in?redirect=%2Fpractice%2Fsetup%3Fmode%3Dsmart');

    expect(
      resolveProtectedRouteTarget({
        status: 'authenticated',
        onboardingCompleted: false,
        requireOnboarding: true,
        currentPath: '/home',
      })
    ).toBe('/onboarding/1');

    expect(
      resolveProtectedRouteTarget({
        status: 'authenticated',
        onboardingCompleted: false,
        requireOnboarding: false,
        currentPath: '/onboarding/3',
      })
    ).toBe('allow');

    expect(
      resolveProtectedRouteTarget({
        status: 'authenticated',
        onboardingCompleted: true,
        requireOnboarding: true,
        currentPath: '/assistant',
      })
    ).toBe('allow');
  });

  it('wipes all account-scoped localStorage keys on sign-out and prevents cross-account bleed', () => {
    applyProfileToDeviceCache({
      id: 'user-A',
      email: 'ada@sabi.ng',
      sabi_unique_id: '1234A',
      full_name: 'Adaobi Nwosu',
      phone: '+2348011111111',
      state_of_origin: 'Enugu',
      auth_providers: ['email'],
      onboarding_completed: true,
      registered_subjects: ['English Language', 'Biology', 'Chemistry', 'Physics'],
      onboarding_answers: { targetCourse: 'Medicine', targetUniversity: 'UNN' },
    });
    localStorage.setItem('sabi_question_snapshots_v1', JSON.stringify([{ id: 'snap-A' }]));

    expect(localStorage.getItem('sabi_user_email')).toBe('ada@sabi.ng');
    expect(localStorage.getItem('sabi_unique_id')).toBe('1234A');

    // Switching to User B on the same device must wipe User A's snapshots first
    applyProfileToDeviceCache({
      id: 'user-B',
      email: 'musa@sabi.ng',
      sabi_unique_id: '5678B',
      full_name: 'Musa Ibrahim',
      phone: '+2348022222222',
      state_of_origin: 'Kano',
      auth_providers: ['email'],
      onboarding_completed: false,
    });

    expect(localStorage.getItem('sabi_user_email')).toBe('musa@sabi.ng');
    expect(localStorage.getItem('sabi_question_snapshots_v1')).toBeNull();

    // Explicit sign out clears everything
    clearUserDeviceCache();
    expect(localStorage.getItem('sabi_user_email')).toBeNull();
    expect(localStorage.getItem('sabi_user_signed_in')).toBeNull();
    expect(localStorage.getItem('sabi_unique_id')).toBeNull();
    expect(localStorage.getItem('sabi_active_user_id')).toBeNull();
  });

  it('resolves auth redirect URLs for Capacitor Android APK vs Web deployments', () => {
    expect(getSabiAuthRedirectUrl('/auth/verify', { isNativeOverride: true })).toBe(
      'sabi://auth/callback'
    );
    expect(
      getSabiAuthRedirectUrl('/auth/verify', {
        isNativeOverride: false,
        publicUrlOverride: 'https://sabi-tan.vercel.app/',
      })
    ).toBe('https://sabi-tan.vercel.app/auth/verify');
  });

  it('parses Google OAuth tokens and authorization codes from both Web URLs and Android sabi:// deep links', async () => {
    const { extractOAuthParamsFromUrl } = await import('../lib/supabase');

    const androidImplicit = extractOAuthParamsFromUrl(
      'sabi://auth/callback#access_token=jwt-acc-123&refresh_token=jwt-ref-456&token_type=bearer'
    );
    expect(androidImplicit.hasAuthPayload).toBe(true);
    expect(androidImplicit.accessToken).toBe('jwt-acc-123');
    expect(androidImplicit.refreshToken).toBe('jwt-ref-456');
    expect(androidImplicit.error).toBe('');

    const webPkce = extractOAuthParamsFromUrl(
      'https://sabi-tan.vercel.app/auth/verify?code=pkce-code-789'
    );
    expect(webPkce.hasAuthPayload).toBe(true);
    expect(webPkce.code).toBe('pkce-code-789');

    const oauthErr = extractOAuthParamsFromUrl(
      'sabi://auth/callback?error=access_denied&error_description=User+cancelled+sign+in'
    );
    expect(oauthErr.hasAuthPayload).toBe(true);
    expect(oauthErr.error).toBe('access_denied');
    expect(oauthErr.errorDescription).toBe('User cancelled sign in');
  });

  it('rejects documentation placeholder URLs and keys so local Android APK builds never hit your-project-id.supabase.co', async () => {
    const { isPlaceholderSupabaseUrl, isPlaceholderSupabaseKey } = await import('../lib/supabase');
    const { isPlaceholderOrInvalidApiBase } = await import('../utils/apiClient');

    expect(isPlaceholderSupabaseUrl('https://your-project-id.supabase.co')).toBe(true);
    expect(isPlaceholderSupabaseUrl('https://unconfigured.invalid')).toBe(true);
    expect(isPlaceholderSupabaseUrl('')).toBe(true);
    expect(isPlaceholderSupabaseUrl('https://dnrzixaasphxiswjyglj.supabase.co')).toBe(false);

    expect(isPlaceholderSupabaseKey('your-supabase-anon-key')).toBe(true);
    expect(isPlaceholderSupabaseKey('unconfigured-public-anon-key')).toBe(true);
    expect(isPlaceholderSupabaseKey('short')).toBe(true);
    expect(
      isPlaceholderSupabaseKey('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.real_payload_token_string')
    ).toBe(false);

    expect(
      isPlaceholderOrInvalidApiBase('https://sabi-api-your-project.europe-west1.run.app')
    ).toBe(true);
    expect(
      isPlaceholderOrInvalidApiBase('https://ais-pre-abc123.europe-west1.run.app')
    ).toBe(true);
    expect(isPlaceholderOrInvalidApiBase('https://sabi-tan.vercel.app')).toBe(false);
  });

  it('Stage 1: returns loading/degraded instead of ejecting returning users to /onboarding/1 during transient hydration failure', () => {
    expect(
      resolveProtectedRouteTarget({
        status: 'authenticated',
        onboardingCompleted: false,
        requireOnboarding: true,
        currentPath: '/home',
        profileHydrationStatus: 'hydrating',
      })
    ).toBe('loading');

    expect(
      resolveProtectedRouteTarget({
        status: 'authenticated',
        onboardingCompleted: false,
        requireOnboarding: true,
        currentPath: '/home',
        profileHydrationStatus: 'degraded',
      })
    ).toBe('degraded');

    expect(
      resolveProtectedRouteTarget({
        status: 'authenticated',
        onboardingCompleted: false,
        requireOnboarding: false,
        currentPath: '/onboarding/1',
        profileHydrationStatus: 'degraded',
      })
    ).toBe('degraded');

    expect(
      resolveProtectedRouteTarget({
        status: 'authenticated',
        onboardingCompleted: false,
        requireOnboarding: true,
        currentPath: '/home',
        profileHydrationStatus: 'verified',
      })
    ).toBe('/onboarding/1');

    expect(
      resolveProtectedRouteTarget({
        status: 'authenticated',
        onboardingCompleted: true,
        requireOnboarding: true,
        currentPath: '/home',
        profileHydrationStatus: 'verified',
      })
    ).toBe('allow');
  });

  it('Stage 1: unverified fallback profile never overwrites onboarding_completed to false or wipes returning-user cache', () => {
    applyProfileToDeviceCache(
      {
        id: 'user-returning-1',
        email: 'ada@sabi.ng',
        sabi_unique_id: '1234A',
        full_name: 'Adaobi Nwosu',
        phone: '+2348011111111',
        state_of_origin: 'Enugu',
        auth_providers: ['email'],
        onboarding_completed: true,
        registered_subjects: ['English Language', 'Biology', 'Chemistry', 'Physics'],
        onboarding_answers: { targetCourse: 'Medicine', targetUniversity: 'UNN' },
      },
      'ada@sabi.ng',
      { verified: true }
    );

    expect(localStorage.getItem('sabi_onboarding_completed')).toBe('true');
    expect(localStorage.getItem('sabi_onboarding_v3_answers')).toContain('Biology');

    // Simulate a degraded/unverified fallback profile with onboarding_completed: false
    applyProfileToDeviceCache(
      {
        id: 'user-returning-1',
        email: 'ada@sabi.ng',
        sabi_unique_id: '1234A',
        full_name: 'Adaobi Nwosu',
        phone: '',
        state_of_origin: null,
        auth_providers: ['email'],
        onboarding_completed: false,
      },
      'ada@sabi.ng',
      { verified: false }
    );

    // Must NOT overwrite or wipe the returning user's verified onboarding state
    expect(localStorage.getItem('sabi_onboarding_completed')).toBe('true');
    expect(localStorage.getItem('sabi_onboarding_v3_answers')).toContain('Biology');

    // A server-verified onboarding_completed: false DOES reset stale keys
    applyProfileToDeviceCache(
      {
        id: 'user-returning-1',
        email: 'ada@sabi.ng',
        sabi_unique_id: '1234A',
        full_name: 'Adaobi Nwosu',
        phone: '',
        state_of_origin: null,
        auth_providers: ['email'],
        onboarding_completed: false,
      },
      'ada@sabi.ng',
      { verified: true }
    );
    expect(localStorage.getItem('sabi_onboarding_completed')).toBe('false');
  });

  it('Stage 1: enforces fail-closed onboarding persistence on Screen4 and /subjects routing on Screen11', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const rootDir = process.cwd();

    const screen4Src = fs.readFileSync(
      path.join(rootDir, 'src/pages/Screen4OnboardingWonderland.tsx'),
      'utf8'
    );
    const screen11Src = fs.readFileSync(
      path.join(rootDir, 'src/pages/Screen11AccountProfileWonderland.tsx'),
      'utf8'
    );
    const screen3Src = fs.readFileSync(
      path.join(rootDir, 'src/pages/Screen3AuthWonderland.tsx'),
      'utf8'
    );

    // Screen4 must block on ANY !saveRes.ok (not only 4xx) and expose a Retry action
    expect(screen4Src).toContain('if (!saveRes.ok)');
    expect(screen4Src).not.toContain('if (!saveRes.ok && saveRes.status >= 400 && saveRes.status < 500)');
    expect(screen4Src).toContain('Retry Save');

    // Screen11 "Change subjects" must route to /subjects, never /onboarding/1
    expect(screen11Src).toContain("navigate('/subjects')");
    expect(screen11Src).not.toContain("navigate('/onboarding/1')");

    // Screen3 must only navigate to /onboarding/1 when onboarding_completed === false is verified
    expect(screen3Src).toContain('effectiveProfile && effectiveProfile.onboarding_completed === false');
  });
});

