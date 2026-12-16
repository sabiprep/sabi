import { Capacitor } from '@capacitor/core';
import { getApiBaseUrl, resolveApiUrl } from './apiClient';

interface PublicSecurityConfig {
  turnstileSiteKey: string;
}

declare global {
  interface Window {
    SabiNativeSecurity?: {
      requestIntegrityToken?: (nonceJson?: string) => string | Promise<string>;
      getPackageName?: () => string;
    };
  }
}

let cachedSecurityConfig: PublicSecurityConfig | null = null;
let inflightConfigPromise: Promise<PublicSecurityConfig> | null = null;

function readStaticTurnstileSiteKey(): string {
  try {
    return String(import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim();
  } catch {
    return '';
  }
}

export function isNativeAndroidRuntime(): boolean {
  try {
    return (
      typeof Capacitor !== 'undefined' &&
      typeof Capacitor.isNativePlatform === 'function' &&
      Capacitor.isNativePlatform()
    );
  } catch {
    return false;
  }
}

export function getClientPlatformHeader(): 'android' | 'web' {
  return isNativeAndroidRuntime() ? 'android' : 'web';
}

export async function getPublicSecurityConfig(): Promise<PublicSecurityConfig> {
  const staticKey = readStaticTurnstileSiteKey();
  if (staticKey) {
    cachedSecurityConfig = { turnstileSiteKey: staticKey };
    return cachedSecurityConfig;
  }
  if (cachedSecurityConfig) return cachedSecurityConfig;
  if (inflightConfigPromise) return inflightConfigPromise;

  inflightConfigPromise = (async () => {
    try {
      const targetUrl = resolveApiUrl('/api/public-config', getApiBaseUrl());
      const res = await fetch(targetUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = await res.json();
        const key = typeof data?.turnstile_site_key === 'string' ? data.turnstile_site_key.trim() : '';
        cachedSecurityConfig = { turnstileSiteKey: key };
        return cachedSecurityConfig;
      }
    } catch {
      // Offline fallback
    } finally {
      inflightConfigPromise = null;
    }
    cachedSecurityConfig = { turnstileSiteKey: '' };
    return cachedSecurityConfig;
  })();

  return inflightConfigPromise;
}

/**
 * Requests a Google Play Integrity token from the native Android WebView bridge when available.
 * Returns null cleanly on web browsers or debug APKs without Play Services integrity setup.
 */
export async function requestAndroidPlayIntegrityToken(action: string): Promise<string | null> {
  if (typeof window === 'undefined' || !isNativeAndroidRuntime()) {
    return null;
  }
  const bridge = window.SabiNativeSecurity;
  if (!bridge || typeof bridge.requestIntegrityToken !== 'function') {
    return null;
  }

  try {
    const nonce = JSON.stringify({
      action,
      ts: Date.now(),
      rand: Math.random().toString(36).slice(2, 10),
    });
    const rawResult = await Promise.resolve(bridge.requestIntegrityToken(nonce));
    const token = typeof rawResult === 'string' ? rawResult.trim() : '';
    return token || null;
  } catch {
    return null;
  }
}

export async function buildAuthSecurityHeaders(params: {
  action: 'register' | 'login' | 'reset-password';
  turnstileToken?: string | null;
}): Promise<Record<string, string>> {
  const platform = getClientPlatformHeader();
  const headers: Record<string, string> = {
    'X-Sabi-Platform': platform,
  };

  if (platform === 'android') {
    const integrityToken = await requestAndroidPlayIntegrityToken(params.action);
    if (integrityToken) {
      headers['X-Play-Integrity-Token'] = integrityToken;
    }
  } else if (params.turnstileToken && params.turnstileToken.trim()) {
    headers['X-Turnstile-Token'] = params.turnstileToken.trim();
  }

  return headers;
}
