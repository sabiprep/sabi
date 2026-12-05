import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';

function normalizeSupabaseUrl(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
}

export function isPlaceholderSupabaseUrl(raw: string): boolean {
  const cleaned = normalizeSupabaseUrl(raw);
  if (!cleaned) return true;
  if (!/^https?:\/\//i.test(cleaned)) return true;
  if (
    /your-project-id|your-project|unconfigured\.invalid|example\.supabase\.co|placeholder/i.test(
      cleaned
    )
  ) {
    return true;
  }
  return false;
}

export function isPlaceholderSupabaseKey(raw: string): boolean {
  const cleaned = (raw || '').trim();
  if (!cleaned || cleaned.length < 20) return true;
  if (
    /your-supabase-anon-key|your-anon-key|unconfigured-public-anon-key|placeholder/i.test(cleaned)
  ) {
    return true;
  }
  return false;
}

const env: Record<string, string | undefined> =
  typeof import.meta !== 'undefined' && (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ? (import.meta as unknown as { env: Record<string, string | undefined> }).env
    : {};

const rawEnvUrl = normalizeSupabaseUrl(env.VITE_SUPABASE_URL || '');
const rawEnvKey = (
  env.VITE_SUPABASE_ANON_KEY ||
  env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  ''
).trim();

let activeSupabaseUrl = !isPlaceholderSupabaseUrl(rawEnvUrl) ? rawEnvUrl : '';
let activeSupabaseKey = !isPlaceholderSupabaseKey(rawEnvKey) ? rawEnvKey : '';

export let isSupabaseConfigured = Boolean(activeSupabaseUrl && activeSupabaseKey);

function buildSupabaseClient(url: string, key: string): SupabaseClient {
  return createClient(
    url || 'https://unconfigured.invalid',
    key || 'unconfigured-public-anon-key',
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    }
  );
}

let activeClient: SupabaseClient = buildSupabaseClient(activeSupabaseUrl, activeSupabaseKey);

// Proxy delegates all property/method access to `activeClient`, allowing runtime
// recovery on Android APKs built with placeholder `.env` files.
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const value = (activeClient as any)[prop];
    return typeof value === 'function' ? value.bind(activeClient) : value;
  },
});

let bootstrapPromise: Promise<boolean> | null = null;

/**
 * Ensures the Supabase client is configured with real project credentials.
 * If the local Android APK build had placeholder `.env` values (`your-project-id.supabase.co`),
 * this fetches the public client config from `https://sabi-tan.vercel.app/api/public-config`
 * (never any secret keys) and hot-swaps the active Supabase client before authentication runs.
 */
export async function ensureSupabaseConfigured(): Promise<boolean> {
  if (isSupabaseConfigured) return true;
  if (bootstrapPromise) return bootstrapPromise;

  bootstrapPromise = (async () => {
    try {
      const publicOrigin = (
        env.VITE_PUBLIC_WEB_URL ||
        env.VITE_PUBLIC_APP_URL ||
        'https://sabi-tan.vercel.app'
      )
        .trim()
        .replace(/\/+$/, '');
      const base =
        /your-project|placeholder|localhost|127\.0\.0\.1|ais-(pre|dev)-/i.test(publicOrigin)
          ? 'https://sabi-tan.vercel.app'
          : publicOrigin;

      const resp = await fetch(`${base}/api/public-config`);
      if (resp.ok) {
        const data = await resp.json();
        const fetchedUrl = normalizeSupabaseUrl(String(data?.supabase_url || ''));
        const fetchedKey = String(data?.supabase_anon_key || '').trim();
        if (!isPlaceholderSupabaseUrl(fetchedUrl) && !isPlaceholderSupabaseKey(fetchedKey)) {
          activeSupabaseUrl = fetchedUrl;
          activeSupabaseKey = fetchedKey;
          activeClient = buildSupabaseClient(activeSupabaseUrl, activeSupabaseKey);
          isSupabaseConfigured = true;
          return true;
        }
      }
    } catch {
      // Ignore network failure during runtime config recovery
    } finally {
      bootstrapPromise = null;
    }
    return isSupabaseConfigured;
  })();

  return bootstrapPromise;
}

/**
 * Resolves the absolute redirect URL Supabase should send a candidate back to after
 * email confirmation, password recovery, or OAuth.
 * - On Capacitor Android APK, returns the registered custom deep-link scheme `sabi://auth/callback`.
 * - On Web, prefers `VITE_PUBLIC_WEB_URL` / `VITE_PUBLIC_APP_URL`, then falls back to a public
 *   non-localhost browser origin (skipping AI Studio preview proxies).
 */
export function getSabiAuthRedirectUrl(
  path = '/auth/verify',
  options?: { isNativeOverride?: boolean; publicUrlOverride?: string }
): string {
  const isNative =
    typeof options?.isNativeOverride === 'boolean'
      ? options.isNativeOverride
      : typeof Capacitor !== 'undefined' &&
        typeof Capacitor.isNativePlatform === 'function' &&
        Capacitor.isNativePlatform();

  if (isNative) {
    return 'sabi://auth/callback';
  }

  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const configuredPublicUrl = (
    options?.publicUrlOverride ??
    env.VITE_PUBLIC_WEB_URL ??
    env.VITE_PUBLIC_APP_URL ??
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  if (
    configuredPublicUrl &&
    /^https?:\/\//i.test(configuredPublicUrl) &&
    !configuredPublicUrl.includes('localhost') &&
    !configuredPublicUrl.includes('127.0.0.1')
  ) {
    return `${configuredPublicUrl}${cleanPath}`;
  }

  if (typeof window !== 'undefined' && window.location?.origin) {
    const origin = window.location.origin.replace(/\/+$/, '');
    const host = window.location.hostname;
    const isPrivateLan =
      host.startsWith('192.168.') ||
      /^10\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host);
    const isPreviewProxy = /^ais-(pre|dev)-/i.test(host);
    const isPublicHost =
      Boolean(host) &&
      host !== 'localhost' &&
      host !== '127.0.0.1' &&
      !isPrivateLan &&
      !isPreviewProxy;
    if (isPublicHost) {
      return `${origin}${cleanPath}`;
    }
  }

  return '';
}

export interface ParsedOAuthCallbackParams {
  code: string;
  accessToken: string;
  refreshToken: string;
  error: string;
  errorDescription: string;
  hasAuthPayload: boolean;
}

/**
 * Extracts Supabase OAuth / email verification parameters from any callback URL,
 * including both Web URLs (`https://sabi-tan.vercel.app/auth/verify#access_token=...`)
 * and Capacitor Android deep links (`sabi://auth/callback?code=...` or `#access_token=...`).
 */
export function extractOAuthParamsFromUrl(rawUrl: string): ParsedOAuthCallbackParams {
  const empty: ParsedOAuthCallbackParams = {
    code: '',
    accessToken: '',
    refreshToken: '',
    error: '',
    errorDescription: '',
    hasAuthPayload: false,
  };
  if (!rawUrl || typeof rawUrl !== 'string') return empty;

  try {
    const qIndex = rawUrl.indexOf('?');
    const hIndex = rawUrl.indexOf('#');

    const queryPart =
      qIndex !== -1
        ? rawUrl.slice(qIndex + 1, hIndex !== -1 && hIndex > qIndex ? hIndex : undefined)
        : '';
    const hashPart = hIndex !== -1 ? rawUrl.slice(hIndex + 1) : '';

    const queryParams = new URLSearchParams(queryPart);
    const hashParams = new URLSearchParams(hashPart);

    const getParam = (key: string): string =>
      (hashParams.get(key) || queryParams.get(key) || '').trim();

    const code = getParam('code');
    const accessToken = getParam('access_token');
    const refreshToken = getParam('refresh_token');
    const error = getParam('error') || getParam('error_code');
    const errorDescription = getParam('error_description');

    const hasAuthPayload = Boolean(code || (accessToken && refreshToken) || error);

    return {
      code,
      accessToken,
      refreshToken,
      error,
      errorDescription,
      hasAuthPayload,
    };
  } catch {
    return empty;
  }
}

/**
 * Exchanges a Supabase OAuth callback URL (`?code=...` or `#access_token=...&refresh_token=...`)
 * into an active persisted Supabase session on both Web and Capacitor Android APK.
 */
export async function completeSupabaseOAuthFromUrl(rawUrl: string): Promise<{
  handled: boolean;
  ok: boolean;
  error?: string;
}> {
  const parsed = extractOAuthParamsFromUrl(rawUrl);
  if (!parsed.hasAuthPayload) {
    return { handled: false, ok: false };
  }

  if (parsed.error) {
    return {
      handled: true,
      ok: false,
      error: parsed.errorDescription || parsed.error || 'Google authentication was cancelled or failed.',
    };
  }

  if (!isSupabaseConfigured) {
    return {
      handled: true,
      ok: false,
      error: 'Supabase authentication is not configured for this build.',
    };
  }

  try {
    if (parsed.accessToken && parsed.refreshToken) {
      const { data, error } = await supabase.auth.setSession({
        access_token: parsed.accessToken,
        refresh_token: parsed.refreshToken,
      });
      if (error || !data?.session) {
        return {
          handled: true,
          ok: false,
          error: error?.message || 'Could not establish your SABI session from Google Sign-In.',
        };
      }
      return { handled: true, ok: true };
    }

    if (parsed.code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(parsed.code);
      if (error || !data?.session) {
        // Check if detectSessionInUrl already exchanged the code automatically
        const existing = await supabase.auth.getSession();
        if (existing.data?.session) {
          return { handled: true, ok: true };
        }
        return {
          handled: true,
          ok: false,
          error: error?.message || 'Could not complete Google Sign-In code exchange.',
        };
      }
      return { handled: true, ok: true };
    }
  } catch (err: any) {
    return {
      handled: true,
      ok: false,
      error: err?.message || 'Unexpected error completing Google Sign-In.',
    };
  }

  return { handled: false, ok: false };
}

export interface SabiCandidateProfile {
  id?: string;
  email: string;
  sabi_unique_id: string;
  full_name: string;
  phone: string;
  state_of_origin: string | null;
  auth_providers: string[];
  onboarding_completed: boolean;
  onboarding_answers?: Record<string, any>;
  registered_subjects?: string[];
  target_score?: number;
  updated_at?: string;
}
