import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

const PUBLIC_WEB_ORIGIN = 'https://sabi-tan.vercel.app';

function isBadSupabaseUrl(val?: string): boolean {
  const s = (val || '').trim();
  if (!s || !/^https?:\/\//i.test(s)) return true;
  return /your-project-id|your-project|unconfigured|example\.supabase\.co|placeholder/i.test(s);
}

function isBadSupabaseKey(val?: string): boolean {
  const s = (val || '').trim();
  if (!s || s.length < 20) return true;
  return /your-supabase-anon-key|your-anon-key|unconfigured|placeholder/i.test(s);
}

function isBadApiBaseUrl(val?: string): boolean {
  const s = (val || '').trim();
  if (!s) return true;
  return /your-project|sabi-api-your-project|placeholder|unconfigured|ais-(pre|dev)-/i.test(s);
}

async function resolvePublicSupabaseFromLiveWeb(): Promise<{ url: string; key: string } | null> {
  try {
    // 1. Try /api/public-config first
    const cfgResp = await fetch(`${PUBLIC_WEB_ORIGIN}/api/public-config`, {
      signal: AbortSignal.timeout(6000),
    }).catch(() => null);
    if (cfgResp && cfgResp.ok) {
      const json = (await cfgResp.json().catch(() => null)) as any;
      if (
        json &&
        !isBadSupabaseUrl(json.supabase_url) &&
        !isBadSupabaseKey(json.supabase_anon_key)
      ) {
        return { url: json.supabase_url.trim(), key: json.supabase_anon_key.trim() };
      }
    }

    // 2. Fallback: extract public client URL & public anon key from live deployed bundle
    const htmlResp = await fetch(`${PUBLIC_WEB_ORIGIN}/`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!htmlResp.ok) return null;
    const html = await htmlResp.text();
    const assetMatch = html.match(/\/assets\/index-[A-Za-z0-9_-]+\.js/);
    if (!assetMatch) return null;

    const jsResp = await fetch(`${PUBLIC_WEB_ORIGIN}${assetMatch[0]}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!jsResp.ok) return null;
    const js = await jsResp.text();

    const urlMatch = js.match(/https:\/\/[a-z0-9]{15,25}\.supabase\.co/);
    const keyMatch = js.match(
      /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|sb_publishable_[A-Za-z0-9_-]+/
    );

    if (urlMatch?.[0] && keyMatch?.[0]) {
      return { url: urlMatch[0], key: keyMatch[0] };
    }
  } catch {
    // Offline build environment — leave existing env untouched
  }
  return null;
}

export default defineConfig(async ({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '');
  let resolvedSupabaseUrl = (
    process.env.VITE_SUPABASE_URL ||
    fileEnv.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    fileEnv.SUPABASE_URL ||
    ''
  ).trim();
  let resolvedSupabaseKey = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    fileEnv.VITE_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    fileEnv.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  let resolvedApiBase = (
    process.env.VITE_API_BASE_URL ||
    fileEnv.VITE_API_BASE_URL ||
    ''
  ).trim();

  if (isBadApiBaseUrl(resolvedApiBase)) {
    resolvedApiBase = '';
  }

  // If local .env has placeholder strings (e.g. `https://your-project-id.supabase.co`),
  // strip them immediately and auto-sync the real public credentials from live Vercel during build.
  if (isBadSupabaseUrl(resolvedSupabaseUrl) || isBadSupabaseKey(resolvedSupabaseKey)) {
    resolvedSupabaseUrl = '';
    resolvedSupabaseKey = '';
    if (mode === 'production') {
      const livePublic = await resolvePublicSupabaseFromLiveWeb();
      if (livePublic) {
        resolvedSupabaseUrl = livePublic.url;
        resolvedSupabaseKey = livePublic.key;
        console.log(
          `[SABI Build] Auto-synced public Supabase project (${resolvedSupabaseUrl}) from ${PUBLIC_WEB_ORIGIN}`
        );
      }
    }
  }

  const defineOverrides: Record<string, string> = {
    'import.meta.env.VITE_API_BASE_URL': JSON.stringify(resolvedApiBase),
  };
  if (resolvedSupabaseUrl && resolvedSupabaseKey) {
    defineOverrides['import.meta.env.VITE_SUPABASE_URL'] = JSON.stringify(resolvedSupabaseUrl);
    defineOverrides['import.meta.env.VITE_SUPABASE_ANON_KEY'] = JSON.stringify(resolvedSupabaseKey);
  }

  return {
    plugins: [react(), tailwindcss()],
    define: defineOverrides,
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts: true as const,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : {
              ignored: ['**/android/**', '**/dist/**'],
            },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('src/data/questions')) return 'seed-question-bank';
            if (id.includes('node_modules/@supabase')) return 'vendor-supabase';
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/react-router')
            ) {
              return 'vendor-react';
            }
            if (
              id.includes('node_modules/lucide-react') ||
              id.includes('node_modules/canvas-confetti') ||
              id.includes('node_modules/motion')
            ) {
              return 'vendor-ui';
            }
            return undefined;
          },
        },
      },
    },
    optimizeDeps: {
      entries: ['index.html'],
    },
  };
});
