import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import {
  getApiBaseUrl,
  isPlaceholderOrInvalidApiBase,
  resolveApiRequestTimeoutMs,
} from './apiClient';

/**
 * Remote API base URL for the compiled Android APK, which cannot use a relative
 * `/api/*` path (its WebView origin is `https://localhost`).
 * Automatically rejects doc placeholders like `https://sabi-api-your-project.europe-west1.run.app`
 * and falls back to `https://sabi-tan.vercel.app`.
 */
const RAW_NATIVE_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const DEFAULT_NATIVE_API_BASE = !isPlaceholderOrInvalidApiBase(RAW_NATIVE_API_BASE)
  ? RAW_NATIVE_API_BASE
  : getApiBaseUrl() || 'https://sabi-tan.vercel.app';

let bridgeInitialized = false;

/**
 * Navigates inside the React Router SPA without forcing a full Android WebView page reload.
 */
export function navigateSpaRoute(route: string): boolean {
  if (typeof window === 'undefined' || !route) return false;
  const target = route.startsWith('/') ? route : `/${route}`;
  const current = `${window.location.pathname}${window.location.search}`;
  if (current === target) return false;
  if (typeof window.history?.pushState === 'function') {
    window.history.pushState({}, '', target);
    if (typeof PopStateEvent === 'function' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    return true;
  }
  window.location.assign(target);
  return true;
}

const SAFE_DEEP_LINK_QUERY_KEYS = new Set(['mode', 'src', 'ref']);

/**
 * Parses an incoming Capacitor Android deep link (`sabi://...` or universal `https://.../q/...`)
 * into a safe internal SPA route. Rejects unknown schemes, path traversal, and unsafe query keys.
 */
export function resolveDeepLinkRoute(rawUrl: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Reject path traversal attempts before WHATWG URL normalizes dot-segments
  if (/(^|\/)\.\.(\/|$)|%2e%2e/i.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    const pathSegments = parsed.pathname
      .split('/')
      .map((segment) => segment.trim())
      .filter(Boolean);

    const buildSafeQuery = () => {
      const next = new URLSearchParams();
      parsed.searchParams.forEach((value, key) => {
        if (SAFE_DEEP_LINK_QUERY_KEYS.has(key) && /^[A-Za-z0-9_-]{1,40}$/.test(value)) {
          next.set(key, value);
        }
      });
      const serialized = next.toString();
      return serialized ? `?${serialized}` : '';
    };

    // Custom scheme: sabi://q/<questionId>, sabi://assistant, sabi://auth
    if (protocol === 'sabi:') {
      if (host === 'q') {
        if (pathSegments.length !== 1) return null;
        const rawQuestionId = decodeURIComponent(pathSegments[0] || '').trim();
        if (!/^[A-Za-z0-9_-]{2,80}$/.test(rawQuestionId)) return null;
        return `/q/${encodeURIComponent(rawQuestionId)}${buildSafeQuery()}`;
      }
      if (host === 'assistant') {
        return pathSegments.length === 0 ? '/assistant' : null;
      }
      if (host === 'auth') {
        return '/auth/verify?verified=true';
      }
      return null;
    }

    // Universal web share link opened in app: https://<host>/q/<questionId>
    if (
      (protocol === 'https:' || protocol === 'http:') &&
      pathSegments.length === 2 &&
      pathSegments[0] === 'q' &&
      pathSegments[1]
    ) {
      const rawQuestionId = decodeURIComponent(pathSegments[1]).trim();
      if (!/^[A-Za-z0-9_-]{2,80}$/.test(rawQuestionId)) return null;
      return `/q/${encodeURIComponent(rawQuestionId)}${buildSafeQuery()}`;
    }

    return null;
  } catch {
    return null;
  }
}

export type HardwareBackGuard = () => boolean;
export type HardwareBackOutcome =
  | 'guard'
  | 'blocked_session'
  | 'history_back'
  | 'welcome_fallback'
  | 'exit_app';

const hardwareBackGuards: HardwareBackGuard[] = [];
let lastRecoverySyncMs = 0;
let activeRecoveryPromise: Promise<boolean> | null = null;

const ACTIVE_ASSESSMENT_PREFIXES = [
  '/cbt/exam',
  '/practice/session',
  '/practice/custom/session',
  '/diagnostic',
];

/**
 * Returns true when the current route hosts a live CBT exam or practice session
 * where blind Android hardware-back navigation could discard answers or XP.
 */
export function isActiveAssessmentRoute(pathname: string): boolean {
  const normalized = (pathname || '/').split('?')[0].toLowerCase();
  return ACTIVE_ASSESSMENT_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
}

/**
 * Registers an in-screen hardware back interceptor (LIFO priority).
 * Returning `true` from the guard consumes the back press (e.g. opens exit modal
 * or closes an overlay) and blocks unintended route pops.
 */
export function registerHardwareBackGuard(guard: HardwareBackGuard): () => void {
  hardwareBackGuards.push(guard);
  return () => {
    const idx = hardwareBackGuards.lastIndexOf(guard);
    if (idx !== -1) {
      hardwareBackGuards.splice(idx, 1);
    }
  };
}

/**
 * Handles a hardware back-button event safely across active exams, modals, deep links,
 * and root tabs. Exported for direct Vitest verification.
 */
export function dispatchHardwareBackPress(canGoBack = true): HardwareBackOutcome {
  for (let i = hardwareBackGuards.length - 1; i >= 0; i -= 1) {
    try {
      if (hardwareBackGuards[i]()) {
        return 'guard';
      }
    } catch {
      // Continue down the guard stack if a stale listener throws
    }
  }

  if (typeof window === 'undefined') return 'exit_app';

  const path = window.location.pathname || '/';
  if (isActiveAssessmentRoute(path)) {
    if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('sabi-hardware-back-blocked', { detail: { path } }));
    }
    return 'blocked_session';
  }

  const isRootScreen =
    path === '/' || path === '/welcome' || path === '/home' || path === '/auth';

  if (!isRootScreen && (canGoBack || window.history.length > 1)) {
    window.history.back();
    return 'history_back';
  }
  if (path.startsWith('/q/')) {
    navigateSpaRoute('/welcome');
    return 'welcome_fallback';
  }

  if (Capacitor.isNativePlatform()) {
    CapApp.exitApp().catch(() => {});
  }
  return 'exit_app';
}

/**
 * Flushes offline-queued practice/CBT events and refreshes League + Progress sync
 * when connectivity returns or the native Android app resumes from background.
 */
export async function triggerOfflineSyncRecovery(
  reason: 'online' | 'resume' = 'online'
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const now = Date.now();
  if (now - lastRecoverySyncMs < 3000) return false;
  if (activeRecoveryPromise) return activeRecoveryPromise;

  lastRecoverySyncMs = now;
  activeRecoveryPromise = (async () => {
    try {
      const [{ flushOfflineActivityQueue }, { syncGamificationSnapshot }] = await Promise.all([
        import('./activitySyncEngine'),
        import('./progressInsightsEngine'),
      ]);
      const flushed = await flushOfflineActivityQueue();
      if (flushed.synced > 0 || reason === 'online') {
        await syncGamificationSnapshot().catch(() => null);
      }
      return true;
    } catch {
      return false;
    } finally {
      activeRecoveryPromise = null;
    }
  })();

  return activeRecoveryPromise;
}

/**
 * Initializes the SABI Capacitor Android Bridge:
 * 1. Applies the `.is-android-view` class on Android devices/WebViews so the top display
 *    sits comfortably below the Android system status bar (battery %, clock, network bar)
 *    while preserving the header background color all the way to the top edge.
 * 2. Rewrites relative `/api/...` fetch requests to the remote backend URL when running inside the native Android APK.
 * 3. Handles `sabi://auth` deep links for Android email confirmation & OAuth callbacks.
 * 4. Wires the Android hardware Back button with active-session exit confirmation guards.
 * 5. Configures the native Android StatusBar (`overlaysWebView: true`, aligned with SystemBars CSS inset handling),
 *    hides the SplashScreen, and attaches online/resume offline sync recovery listeners.
 */
export function initCapacitorAndroidBridge(): void {
  if (typeof window === 'undefined' || bridgeInitialized) return;
  bridgeInitialized = true;

  // Recover queued offline study events automatically whenever connectivity returns (Web & Android)
  window.addEventListener('online', () => {
    void triggerOfflineSyncRecovery('online');
  });

  const isNative = Capacitor.isNativePlatform();
  const isAndroidDevice =
    isNative ||
    Capacitor.getPlatform() === 'android' ||
    (typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent));

  if (isAndroidDevice) {
    document.documentElement.classList.add('is-android-view');
    document.body?.classList.add('is-android-view');
  }
  if (isNative) {
    document.documentElement.classList.add('is-native-android');
  }

  // 1. Intercept relative `/api/*` calls inside the native Android WebView.
  if (isNative && !DEFAULT_NATIVE_API_BASE) {
    console.error(
      '[SABI] This APK was built without VITE_API_BASE_URL, so /api/* cannot be reached from the ' +
        'WebView. Rebuild with VITE_API_BASE_URL set to the deployed API origin ' +
        '(e.g. https://sabi-api-xxxx.europe-west1.run.app).'
    );
  }

  if (isNative && DEFAULT_NATIVE_API_BASE) {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof input === 'string' && input.startsWith('/api/')) {
        const resolvedUrl = `${DEFAULT_NATIVE_API_BASE}${input}`;
        const controller = !init?.signal ? new AbortController() : null;
        // AI routes (/api/chat, /api/ai/*) use an 18s+ server budget, so allow 30s on mobile networks.
        const timeoutMs = resolveApiRequestTimeoutMs(input);
        const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
        try {
          const resp = await originalFetch(resolvedUrl, {
            ...init,
            signal: init?.signal || controller?.signal,
          });
          if (timer !== null) clearTimeout(timer);
          const contentType = (resp.headers.get('content-type') || '').toLowerCase();
          if (!contentType.includes('application/json')) {
            console.warn(
              `[SABI] ${resolvedUrl} answered "${contentType || 'no content-type'}" instead of ` +
                'JSON. Check that VITE_API_BASE_URL is the host running server.ts.'
            );
          }
          return resp;
        } catch (err) {
          if (timer !== null) clearTimeout(timer);
          throw err;
        }
      }
      return originalFetch(input, init);
    };
  }

  if (!isNative) return;

  // 2. Hide native splash screen smoothly once WebView finishes first paint frame
  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => {
      SplashScreen.hide().catch(() => {});
    });
  } else {
    SplashScreen.hide().catch(() => {});
  }

  // 3. Configure initial status bar aligned with Capacitor 8 SystemBars CSS inset handling
  StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
  const initialDark =
    localStorage.getItem('sabi-theme') === 'dark' &&
    document.documentElement.classList.contains('dark');
  syncAndroidStatusBar(initialDark);

  // 4. Handle Android Deep Links (sabi://q/<id>, sabi://assistant, https://.../q/<id>)
  CapApp.addListener('appUrlOpen', async ({ url }) => {
    if (!url) return;
    try {
      if (
        url.includes('auth/callback') ||
        url.includes('auth/verify') ||
        url.includes('access_token=') ||
        url.includes('code=')
      ) {
        return;
      }

      const resolvedRoute = resolveDeepLinkRoute(url);
      if (resolvedRoute) {
        navigateSpaRoute(resolvedRoute);
      }
    } catch {
      // Ignore malformed deep link URLs
    }
  }).catch(() => {});

  // 5. Handle Android Hardware Back Button with Active Exam/Practice Guard
  CapApp.addListener('backButton', ({ canGoBack }) => {
    dispatchHardwareBackPress(canGoBack);
  }).catch(() => {});

  // 6. Flush offline progress when returning to foreground on Android
  CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) {
      void triggerOfflineSyncRecovery('resume');
    }
  }).catch(() => {});
}

/**
 * Synchronizes the native Android system status bar with SABI Wonderland Yellow (Light)
 * or Midnight Purple (Dark) mode.
 */
export function syncAndroidStatusBar(isDark: boolean): void {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) return;
  StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
  StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light }).catch(() => {});
  StatusBar.setBackgroundColor({ color: isDark ? '#1E0342' : '#FFE51E' }).catch(() => {});
}
