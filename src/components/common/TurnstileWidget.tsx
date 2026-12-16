import React, { useEffect, useRef, useState } from 'react';
import { getPublicSecurityConfig, isNativeAndroidRuntime } from '../../utils/securityClient';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement | string,
        options: {
          sitekey: string;
          theme?: 'light' | 'dark' | 'auto';
          size?: 'normal' | 'compact' | 'flexible';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

const TURNSTILE_SCRIPT_ID = 'sabi-cloudflare-turnstile-script';
const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Turnstile failed to load')), {
        once: true,
      });
      return;
    }

    const script = document.createElement('script');
    script.id = TURNSTILE_SCRIPT_ID;
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('Turnstile failed to load'));
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

interface TurnstileWidgetProps {
  onTokenChange: (token: string | null) => void;
  resetTrigger?: number;
}

/**
 * Renders Cloudflare Turnstile verification on Web auth forms whenever a
 * site key is configured (`VITE_TURNSTILE_SITE_KEY` or `/api/public-config`).
 * Renders nothing on Android APK or when Turnstile is unconfigured.
 */
export function TurnstileWidget({ onTokenChange, resetTrigger = 0 }: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [siteKey, setSiteKey] = useState<string>('');

  useEffect(() => {
    if (isNativeAndroidRuntime()) return;
    let active = true;
    void getPublicSecurityConfig().then((cfg) => {
      if (active && cfg.turnstileSiteKey) {
        setSiteKey(cfg.turnstileSiteKey);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!siteKey || isNativeAndroidRuntime() || !containerRef.current) return;
    let active = true;

    void loadTurnstileScript()
      .then(() => {
        if (!active || !containerRef.current || !window.turnstile) return;
        if (widgetIdRef.current) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // ignore
          }
          widgetIdRef.current = null;
        }
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: 'light',
          size: 'flexible',
          callback: (token: string) => onTokenChange(token),
          'expired-callback': () => onTokenChange(null),
          'error-callback': () => onTokenChange(null),
        });
      })
      .catch(() => {
        // Non-blocking in offline environments; backend enforces policy when active.
      });

    return () => {
      active = false;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, onTokenChange]);

  useEffect(() => {
    if (resetTrigger > 0 && widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
        onTokenChange(null);
      } catch {
        // ignore
      }
    }
  }, [resetTrigger, onTokenChange]);

  if (!siteKey || isNativeAndroidRuntime()) {
    return null;
  }

  return (
    <div className="flex justify-center pt-1">
      <div ref={containerRef} data-testid="sabi-turnstile-widget" />
    </div>
  );
}
