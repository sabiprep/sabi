/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import helmet from 'helmet';
import { GoogleGenAI, Type } from '@google/genai';
import { SEED_QUESTIONS } from './src/data/questions.ts';
import { Question } from './src/types';
import { config, isOriginAllowed, SUPABASE_URL } from './server/config';
import { hasServiceRoleKey, SUPABASE_ADMIN_ERROR, supabaseAdmin } from './server/lib/supabaseAdmin';
import { configurationGuard } from './server/middleware/configurationGuard';
import { requireAuth, type AuthenticatedRequest } from './server/middleware/requireAuth';
import { requireRole } from './server/middleware/requireRole';
import { aiLimiter, authLimiter, globalLimiter } from './server/middleware/rateLimit';
import { validateBody } from './server/middleware/validate';
import { apiNotFoundHandler, errorHandler } from './server/middleware/errorHandler';
import { generateDeterministicSabiId } from './server/utils/sabiId';
import {
  chatSchema,
  explainSchema,
  generateQuestionSchema,
  loginSchema,
  onboardingSchema,
  profileUpdateSchema,
  progressSchema,
  registerSchema,
  resetPasswordConfirmSchema,
  resetPasswordRequestSchema,
  verifyAccountSchema,
} from './server/validation/schemas';
import learningRoutes from './server/learning/routes';
import adminRoutes from './server/admin/routes';
import aiRoutes from './server/ai/routes';
import aiKnowledgeRoutes from './server/ai/knowledgeRoutes';
import contentStudioRoutes from './server/ai/contentStudioRoutes';
import tutorRoutes, { requireAuthOrOpenAiGuest } from './server/ai/tutorRoutes';
import { buildSyllabusFallbackChatReply } from './server/ai/tutorService';
import { classifySabiChatIntent } from './src/utils/sabiChatIntent';
import { inferSubjectAndTopicFromConversation } from './src/utils/topicAliasMapper';
import {
  generateMultiProviderText,
  generateStructuredJson,
  getConfiguredStudioProviders,
  getStudioGeminiClient,
  getStudioGeminiModel,
  isGeminiStudioConfigured,
} from './server/ai/geminiClient';
import billingRoutes from './server/billing/routes';
import { getPaymentProviderReadiness } from './server/billing/providers';
import gamificationRoutes from './server/gamification/routes';
import notificationRoutes from './server/notifications/routes';
import {
  injectSharedQuestionOpenGraphHtml,
  publicOgImageRouter,
  publicQuestionRouter,
  resolveQuestionForPublicShare,
  snapshotRouter,
} from './server/snapshots/routes';
import {
  getPublicTurnstileSiteKey,
  isPlayIntegrityConfigured,
  isTurnstileRequired,
  verifyHumanOrAppMiddleware,
} from './server/middleware/botProtection';
import {
  dispatchSignalOutboxBatch,
  verifySignalWorkerCredentials,
} from './server/learning/signalWorker';
import { assistantSessionsRouter, studyVaultRouter } from './server/cloudSync/routes';

const app = express();
const PORT = config.port;

// Vercel and other reverse proxies terminate TLS in front of the API. Trusting
// exactly one hop lets rate limiting see the real client IP.
app.set('trust proxy', 1);

// Do not advertise the framework.
app.disable('x-powered-by');

app.use(
  helmet({
    // Configure a production-safe Content-Security-Policy that permits Supabase,
    // Google Fonts, KaTeX math styles/fonts, inline styles, and Capacitor mobile origins.
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'https://challenges.cloudflare.com'],
        frameSrc: ["'self'", 'https://challenges.cloudflare.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdn.jsdelivr.net'],
        fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com', 'https://cdn.jsdelivr.net'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        mediaSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: [
          "'self'",
          'https://*.supabase.co',
          'wss://*.supabase.co',
          'https://*.vercel.app',
          'https://*.run.app',
          'https://challenges.cloudflare.com',
          'http://localhost:*',
          'https://localhost',
          'capacitor://localhost',
        ],
        frameAncestors: ["'self'", 'https://*.google.com', 'https://*.run.app'],
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

// Preserve full 180-question CBT history, study vault, and multi-image AI chat payloads without exceeding global 256kb limit
app.use('/api/study-vault', express.json({ limit: '2mb' }));
app.use('/api/learning/cbt', express.json({ limit: '1mb' }));
app.use('/api/ai/chat', express.json({ limit: '10mb' }));

app.use(
  express.json({
    limit: config.maxJsonBody,
    verify: (req, _res, buf) => {
      if (buf && buf.length > 0) {
        (req as any).rawBody = Buffer.from(buf);
      }
    },
  })
);

// CORS: an explicit allow-list (local development, the Capacitor Android WebView
// and any origin configured through ALLOWED_ORIGINS / SABI_APP_URL) instead of a
// wildcard. Requests served by this very process are always same-origin-allowed.
app.use((req, res, next) => {
  // Allow the frontend SPA and Vite assets to render inside the AI Studio preview iframe,
  // while keeping strict X-Frame-Options / CORP headers on all /api/* routes.
  if (!req.path.startsWith('/api')) {
    res.removeHeader('X-Frame-Options');
    res.removeHeader('Cross-Origin-Resource-Policy');
    res.removeHeader('Cross-Origin-Opener-Policy');
  }

  const origin = req.headers.origin;
  const host = req.headers.host || '';
  const isSameOrigin =
    Boolean(origin) &&
    Boolean(host) &&
    (origin === `http://${host}` || origin === `https://${host}`);
  const allowed = isOriginAllowed(origin) || isSameOrigin || !req.path.startsWith('/api');

  if (allowed) {
    res.header('Access-Control-Allow-Origin', origin || '*');
    res.header('Vary', 'Origin');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.header(
      'Access-Control-Allow-Headers',
      'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Sabi-Open-Ai, X-Sabi-Allow-Fallback, X-Sabi-Platform, X-Turnstile-Token, X-Play-Integrity-Token'
    );
    res.header('Access-Control-Max-Age', '600');
  }

  if (req.method === 'OPTIONS') {
    if (!allowed) {
      res.status(403).json({
        error: `Origin ${origin} is not allowed to call the SABI API. Add it to ALLOWED_ORIGINS.`,
      });
      return;
    }
    res.sendStatus(204);
    return;
  }

  if (origin && !allowed) {
    console.warn(
      `[SABI] Blocked request from disallowed origin "${origin}". ` +
        `Add it to ALLOWED_ORIGINS (comma separated) or set SABI_APP_URL to the deployed app origin.`
    );
    res.status(403).json({
      error: `Origin ${origin} is not allowed to call the SABI API. Add it to ALLOWED_ORIGINS.`,
    });
    return;
  }

  next();
});

// Global throttle for the entire API surface.
app.use('/api', globalLimiter);

// Fail the request with 503 JSON (never an unhandled import crash) when
// SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing on the deployment.
app.use(configurationGuard);

// Initialize Gemini SDK with telemetry header requested in the skill guide
const apiKey = process.env.GEMINI_API_KEY;
let ai: GoogleGenAI | null = null;

if (apiKey) {
  ai = new GoogleGenAI({
    apiKey: apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
} else {
  console.warn(
    'Warning: GEMINI_API_KEY is not defined in the environment. AI Tutor features will run in mock mode.'
  );
}

// Helper to invoke AI with a safe timeout
async function callAiWithTimeout<T>(promise: Promise<T>, timeoutMs = 8000): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('AI response timed out')), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

// -------------------------------------------------------------
// API Endpoints: Auth, Unique SABI ID & Supabase Profile Sync
// -------------------------------------------------------------

// 0. Deployment self-check. Exposes only booleans (never a secret) so a
//    developer can confirm which build is live and whether the server is
//    configured — the fastest way to diagnose "sign-up fails on the deployed app".
app.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  const configuredAiProviders = getConfiguredStudioProviders();
  const billingReadiness = getPaymentProviderReadiness();
  res.json({
    status: 'ok',
    phase: 'phase0',
    stage: 'stage6-play-store-hardening',
    runtime: process.env.VERCEL ? 'vercel-function' : 'node-server',
    timestamp: new Date().toISOString(),
    supabase_url_configured: Boolean(SUPABASE_URL),
    service_role_configured: hasServiceRoleKey,
    admin_configured: !SUPABASE_ADMIN_ERROR,
    configuration_error: SUPABASE_ADMIN_ERROR,
    instant_verify: config.instantVerify,
    ai_configured: configuredAiProviders.length > 0,
    active_ai_providers_count: configuredAiProviders.length,
    public_web_url_configured: Boolean(
      process.env.SABI_APP_URL || process.env.VITE_PUBLIC_WEB_URL || process.env.VITE_PUBLIC_APP_URL
    ),
    billing_configured: Boolean(
      process.env.PAYSTACK_SECRET_KEY || process.env.FLUTTERWAVE_SECRET_KEY
    ),
    billing_checkout_ready: billingReadiness.enabled && billingReadiness.checkoutConfigured,
    email_notifications_configured: Boolean(
      process.env.BREVO_API_KEY || process.env.TERMII_API_KEY
    ),
    turnstile_configured: isTurnstileRequired(),
    play_integrity_configured: isPlayIntegrityConfigured(),
    persistent_rate_limit_enabled: process.env.SABI_PERSISTENT_RATE_LIMIT !== 'false',
    extra_cors_origins: config.allowedOrigins.length,
  });
});

// 0.05 Digital Asset Links verification for Google Play App Links (ng.sabi.jambcbt)
app.get('/.well-known/assetlinks.json', (_req, res) => {
  const fingerprints = String(process.env.ANDROID_SHA256_FINGERPRINT || '')
    .split(',')
    .map((fp) => fp.trim().toUpperCase())
    .filter((fp) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(fp));

  res.set('Cache-Control', 'public, max-age=300');
  res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'ng.sabi.jambcbt',
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ]);
});

// 0.1 Public Client Configuration endpoint for Capacitor Android APK bootstrap.
//     Exposes ONLY public client-safe variables (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY),
//     never SUPABASE_SERVICE_ROLE_KEY or any server secret.
app.get('/api/public-config', (_req, res) => {
  const publicSupabaseUrl = (
    process.env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
  const publicAnonKey = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const publicWebUrl = (
    process.env.VITE_PUBLIC_WEB_URL ||
    process.env.VITE_PUBLIC_APP_URL ||
    process.env.SABI_APP_URL ||
    'https://sabi-tan.vercel.app'
  )
    .trim()
    .replace(/\/+$/, '');

  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    supabase_url: publicSupabaseUrl,
    supabase_anon_key: publicAnonKey,
    public_web_url: publicWebUrl,
    turnstile_site_key: getPublicTurnstileSiteKey(),
    play_integrity_configured: isPlayIntegrityConfigured(),
  });
});

// 0a. Register a candidate.
//     Phase 0 (defects B1/B4): the client can no longer supply `authUserId`, and
//     an existing account can never have its password rewritten by a stranger who
//     merely knows the email address. Instant confirmation is gated by
//     config.instantVerify so Phase 1 can swap in a real OTP flow.
app.post(
  '/api/auth/register',
  authLimiter,
  verifyHumanOrAppMiddleware,
  validateBody(registerSchema),
  async (req, res) => {
  try {
    const { fullName, email, password, phone, stateOfOrigin, provider = 'email' } = req.body;
    const normalizedEmail = String(email).trim().toLowerCase();

    // 1. Look up an existing SABI profile for this address.
    const { data: existingProfile, error: profileLookupError } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (profileLookupError) {
      console.error('[SABI] Registration profile lookup failed:', profileLookupError.message);
      return res
        .status(503)
        .json({ error: 'Registration is temporarily unavailable. Please try again.' });
    }

    const existingProviders: string[] = Array.isArray(existingProfile?.auth_providers)
      ? existingProfile.auth_providers
      : [];
    const isGoogleOnlyProfile =
      Boolean(existingProfile?.id) &&
      existingProviders.includes('google') &&
      !existingProviders.includes('email');

    if (existingProfile && !isGoogleOnlyProfile) {
      return res.status(409).json({
        error:
          'An account with this email is already registered. Please sign in with your password or Continue with Google.',
      });
    }

    const uniqueId =
      existingProfile?.sabi_unique_id || generateDeterministicSabiId(normalizedEmail);

    // 1b. If the student previously signed in with Google using this same email and now registers
    //     with Email + Password, attach the password to their existing Auth user and link ['google', 'email'].
    if (existingProfile && isGoogleOnlyProfile) {
      const mergedProviders = Array.from(new Set([...existingProviders, 'email', provider]));
      const resolvedName = fullName || existingProfile.full_name || 'Candidate';
      const resolvedPhone = phone || existingProfile.phone || '';
      const resolvedState = stateOfOrigin || existingProfile.state_of_origin || null;

      const { error: linkErr } = await supabaseAdmin.auth.admin.updateUserById(
        existingProfile.id,
        {
          password: String(password),
          email_confirm: true,
          user_metadata: {
            full_name: resolvedName,
            phone: resolvedPhone,
            state_of_origin: resolvedState,
            sabi_unique_id: uniqueId,
            email_verified: true,
            issuer: 'SABI',
          },
        }
      );

      if (linkErr) {
        return res.status(400).json({
          error:
            linkErr.message ||
            'Could not link email password to your existing Google account. Please Continue with Google.',
        });
      }

      const { data: linkedProfile, error: linkProfileErr } = await supabaseAdmin
        .from('profiles')
        .update({
          full_name: resolvedName,
          phone: resolvedPhone,
          state_of_origin: resolvedState,
          sabi_unique_id: uniqueId,
          auth_providers: mergedProviders,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existingProfile.id)
        .select('*')
        .single();

      if (linkProfileErr || !linkedProfile) {
        return res.status(500).json({
          error: linkProfileErr?.message || 'Failed to synchronize linked Google + Email profile.',
        });
      }

      return res.json({
        status: 'linked',
        verified: true,
        auth_user_id: existingProfile.id,
        profile: linkedProfile,
        sabi_unique_id: linkedProfile.sabi_unique_id,
        requires_email_verification: false,
      });
    }

    // 2. Create the Supabase Auth user. A caller-supplied user id is never trusted.
    let userId: string | undefined;

    const { data: authData, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email: normalizedEmail,
      password: String(password),
      email_confirm: config.instantVerify,
      user_metadata: {
        full_name: fullName || '',
        phone: phone || '',
        state_of_origin: stateOfOrigin || null,
        sabi_unique_id: uniqueId,
        email_verified: config.instantVerify,
        issuer: 'SABI',
      },
    });

    if (authData?.user?.id) {
      userId = authData.user.id;
    } else if (createErr) {
      const reason = String(createErr.message || '').toLowerCase();
      const alreadyRegistered =
        reason.includes('already') || reason.includes('exists') || reason.includes('registered');

      if (alreadyRegistered) {
        return res.status(409).json({
          error:
            'An account with this email is already registered. Please sign in or Continue with Google.',
        });
      }

      return res.status(400).json({
        error: createErr.message || 'Failed to create the candidate account in Supabase Auth.',
      });
    }

    if (!userId) {
      return res.status(500).json({ error: 'Supabase Auth did not return a valid user ID.' });
    }

    // 3. Upsert the candidate profile, keyed to the auth user id (service role only).
    const updatedProviders = Array.from(new Set([provider, 'email']));

    const { data: savedProfile, error: profileErr } = await supabaseAdmin
      .from('profiles')
      .upsert(
        {
          id: userId,
          email: normalizedEmail,
          sabi_unique_id: uniqueId,
          full_name: fullName || '',
          phone: phone || '',
          state_of_origin: stateOfOrigin || null,
          auth_providers: updatedProviders,
          onboarding_completed: false,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'email' }
      )
      .select('*')
      .single();

    if (profileErr || !savedProfile) {
      return res.status(500).json({
        error: profileErr?.message || 'Failed to save the candidate profile in Supabase.',
      });
    }

    return res.json({
      status: 'created',
      verified: config.instantVerify,
      auth_user_id: userId,
      profile: savedProfile,
      sabi_unique_id: savedProfile.sabi_unique_id,
      requires_email_verification: !config.instantVerify,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: err?.message || 'Account registration failed on the server.',
    });
  }
});

// 0a-1. Confirm the caller's own account (defect B1/B2).
//       Requires a valid Supabase access token and can only ever affect the
//       authenticated user. Also reconciles Google + Email provider lists.
app.post(
  '/api/auth/verify',
  authLimiter,
  requireAuth,
  validateBody(verifyAccountSchema),
  async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const user = authReq.user!;
    const { email } = req.body;

    if (email && String(email).trim().toLowerCase() !== user.email) {
      return res.status(403).json({
        verified: false,
        error: 'You can only verify your own SABI account.',
      });
    }

    try {
      const { data: profileById, error: profileByIdError } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();

      if (profileByIdError) {
        console.error('[SABI] Verification profile lookup failed:', profileByIdError.message);
        return res.status(503).json({
          verified: false,
          error: 'Profile verification is temporarily unavailable. Please try again.',
        });
      }

      let profile = profileById;
      if (!profile && user.email) {
        const { data: byEmail, error: emailLookupError } = await supabaseAdmin
          .from('profiles')
          .select('*')
          .eq('email', user.email)
          .maybeSingle();

        if (emailLookupError) {
          console.error('[SABI] Verification profile lookup failed:', emailLookupError.message);
          return res.status(503).json({
            verified: false,
            error: 'Profile verification is temporarily unavailable. Please try again.',
          });
        }

        if (byEmail && byEmail.id !== user.id) {
          return res.status(409).json({
            verified: false,
            error:
              'This email is linked to a different SABI profile. Contact support to reconcile your account.',
          });
        }
        profile = byEmail;
      }

      const resolvedUniqueId =
        profile?.sabi_unique_id || generateDeterministicSabiId(user.email || email || '');

      if (config.instantVerify) {
        const { error: confirmErr } = await supabaseAdmin.auth.admin.updateUserById(user.id, {
          email_confirm: true,
          user_metadata: {
            ...(user.metadata || {}),
            sabi_unique_id: resolvedUniqueId,
            email_verified: true,
            issuer: 'SABI',
          },
        });
        if (confirmErr) {
          return res.status(500).json({
            verified: false,
            error: confirmErr.message || 'Could not confirm the SABI account.',
          });
        }
      }

      const metadata = user.metadata || {};
      const googleOrMetaName =
        (typeof metadata.full_name === 'string' && metadata.full_name.trim()) ||
        (typeof metadata.name === 'string' && metadata.name.trim()) ||
        '';

      if (!profile) {
        const { data: upserted, error: upsertError } = await supabaseAdmin
          .from('profiles')
          .upsert(
            {
              id: user.id,
              email: user.email || email,
              sabi_unique_id: resolvedUniqueId,
              full_name: googleOrMetaName || 'Candidate',
              phone: metadata.phone || user.phone || '',
              state_of_origin: metadata.state_of_origin || null,
              auth_providers: user.providers.length ? user.providers : ['email'],
              onboarding_completed: false,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'email' }
          )
          .select('*')
          .maybeSingle();

        if (upsertError || !upserted) {
          console.error(
            '[SABI] Verification profile creation failed:',
            upsertError?.message || 'No profile returned'
          );
          return res.status(503).json({
            verified: false,
            error: 'Profile verification is temporarily unavailable. Please try again.',
          });
        }
        profile = upserted;
      } else {
        const mergedProviders = Array.from(
          new Set([
            ...(Array.isArray(profile.auth_providers) ? profile.auth_providers : ['email']),
            ...(user.providers || []),
          ])
        );
        const shouldUpgradeName =
          googleOrMetaName &&
          (!profile.full_name ||
            profile.full_name.trim() === '' ||
            profile.full_name.trim().toLowerCase() === 'candidate');

        const { data: updated, error: providerUpdateError } = await supabaseAdmin
          .from('profiles')
          .update({
            auth_providers: mergedProviders,
            sabi_unique_id: resolvedUniqueId,
            ...(shouldUpgradeName ? { full_name: googleOrMetaName } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq('id', profile.id)
          .select('*')
          .maybeSingle();

        if (providerUpdateError || !updated) {
          console.error(
            '[SABI] Verification provider sync failed:',
            providerUpdateError?.message || 'No profile returned'
          );
          return res.status(503).json({
            verified: false,
            error: 'Profile verification is temporarily unavailable. Please try again.',
          });
        }
        profile = updated;
      }

      if (!profile) {
        return res.status(503).json({
          verified: false,
          error: 'Profile verification is temporarily unavailable. Please try again.',
        });
      }

      return res.json({
        verified: true,
        email_verified: config.instantVerify,
        auth_user_id: user.id,
        sabi_unique_id: profile?.sabi_unique_id || resolvedUniqueId,
        profile,
      });
    } catch (err: any) {
      return res.status(500).json({
        verified: false,
        error: err?.message || 'Verification failed.',
      });
    }
  }
);

// 0a-2. Sign in a candidate (email or phone + password).
app.post(
  '/api/auth/login',
  authLimiter,
  verifyHumanOrAppMiddleware,
  validateBody(loginSchema),
  async (req, res) => {
  try {
    const { identifier, password, method = 'email' } = req.body;
    const cleanIdentifier = String(identifier).trim().toLowerCase();

    // 1. Resolve the profile by email or phone.
    const { data: profile, error: profileLookupError } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .or(
        method === 'phone' || !cleanIdentifier.includes('@')
          ? `phone.eq.${cleanIdentifier},email.eq.${cleanIdentifier}`
          : `email.eq.${cleanIdentifier}`
      )
      .maybeSingle();

    if (profileLookupError) {
      console.error('[SABI] Login profile lookup failed:', profileLookupError.message);
      return res
        .status(503)
        .json({ error: 'Sign-in is temporarily unavailable. Please try again.' });
    }

    const targetEmail = profile?.email || (cleanIdentifier.includes('@') ? cleanIdentifier : '');
    if (!targetEmail) {
      return res.status(404).json({
        error:
          'No SABI account found with that phone number. Please Create an Account first or sign in with your registered email.',
      });
    }

    // 2. Verify the password against Supabase Auth.
    let { data: signInData, error: signInErr } = await supabaseAdmin.auth.signInWithPassword({
      email: targetEmail,
      password: String(password),
    });

    // 3. Accounts created before Phase 0 may still be unconfirmed.
    if (
      signInErr &&
      (signInErr.message || '').toLowerCase().includes('email not confirmed') &&
      config.instantVerify &&
      hasServiceRoleKey
    ) {
      const confirmUserId = profile?.id;
      if (confirmUserId) {
        const { error: confirmError } = await supabaseAdmin.auth.admin.updateUserById(
          confirmUserId,
          { email_confirm: true }
        );
        if (confirmError) {
          console.error('[SABI] Legacy account confirmation failed:', confirmError.message);
          return res
            .status(503)
            .json({ error: 'Sign-in is temporarily unavailable. Please try again.' });
        }
        const retryResult = await supabaseAdmin.auth.signInWithPassword({
          email: targetEmail,
          password: String(password),
        });
        signInData = retryResult.data;
        signInErr = retryResult.error;
      }
    }

    if (signInErr || !signInData?.user) {
      const notConfirmed = (signInErr?.message || '').toLowerCase().includes('email not confirmed');
      if (notConfirmed) {
        return res.status(403).json({
          error:
            'Your email address has not been confirmed yet. Check your inbox for the SABI verification link, then sign in again.',
          requires_email_verification: true,
        });
      }
      return res.status(401).json({
        error:
          'Incorrect email or password. If you forgot your password, use "Forgot Password" to receive a 6-digit recovery code.',
      });
    }

    if (profile && profile.id !== signInData.user.id) {
      return res.status(409).json({
        code: 'PROFILE_IDENTITY_CONFLICT',
        error:
          'Your sign-in identity and SABI profile need reconciliation. Please contact support.',
      });
    }

    // 4. Ensure the profile row is linked to the authenticated user id.
    let finalProfile = profile;
    if (!finalProfile || !finalProfile.id) {
      const fallbackId = finalProfile?.sabi_unique_id || generateDeterministicSabiId(targetEmail);
      const { data: syncedProfile, error: syncError } = await supabaseAdmin
        .from('profiles')
        .upsert(
          {
            id: signInData.user.id,
            email: targetEmail,
            sabi_unique_id: fallbackId,
            full_name:
              finalProfile?.full_name || signInData.user.user_metadata?.full_name || 'Candidate',
            phone: finalProfile?.phone || signInData.user.user_metadata?.phone || '',
            state_of_origin:
              finalProfile?.state_of_origin ||
              signInData.user.user_metadata?.state_of_origin ||
              null,
            auth_providers: finalProfile?.auth_providers || ['email'],
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        )
        .select('*')
        .single();

      if (syncError || !syncedProfile) {
        console.error(
          '[SABI] Login profile synchronization failed:',
          syncError?.message || 'No profile returned'
        );
        return res.status(503).json({
          error: 'Your account profile could not be synchronized. Please try again.',
        });
      }
      finalProfile = syncedProfile;
    }

    return res.json({
      status: 'authenticated',
      verified: true,
      auth_user_id: signInData.user.id,
      profile: finalProfile,
      sabi_unique_id: finalProfile?.sabi_unique_id || generateDeterministicSabiId(targetEmail),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Sign in failed.' });
  }
});

// 0b. Password recovery step 1: send a 6-digit recovery code.
app.post(
  '/api/auth/reset-password/request',
  authLimiter,
  verifyHumanOrAppMiddleware,
  validateBody(resetPasswordRequestSchema),
  async (req, res) => {
    const genericResponse = {
      status: 'sent',
      message:
        'If a SABI account matches those details, a 6-digit recovery code has been emailed to it.',
    };

    try {
      const cleanIdentifier = String(req.body.identifier).trim().toLowerCase();
      let targetEmail = cleanIdentifier.includes('@') ? cleanIdentifier : '';

      if (!targetEmail) {
        const { data: profile } = await supabaseAdmin
          .from('profiles')
          .select('email')
          .eq('phone', cleanIdentifier)
          .maybeSingle();
        targetEmail = String(profile?.email || '').toLowerCase();
      }

      if (targetEmail && targetEmail.includes('@')) {
        const { error } = await supabaseAdmin.auth.resetPasswordForEmail(targetEmail, {
          redirectTo: process.env.SABI_APP_URL || undefined,
        });
        if (error) {
          console.warn('[SABI] Recovery email dispatch failed:', error.message);
        }
      }
    } catch (err: any) {
      console.warn('[SABI] Recovery request failed:', err?.message || err);
    }

    return res.json(genericResponse);
  }
);

// 0b-2. Password recovery step 2: exchange the emailed code for a new password.
app.post(
  '/api/auth/reset-password/confirm',
  authLimiter,
  validateBody(resetPasswordConfirmSchema),
  async (req, res) => {
    const { email, otp, newPassword } = req.body;

    try {
      const { data: verifyData, error: verifyErr } = await supabaseAdmin.auth.verifyOtp({
        email: String(email).trim().toLowerCase(),
        token: String(otp),
        type: 'recovery',
      });

      if (verifyErr || !verifyData?.user?.id) {
        return res.status(400).json({
          verified: false,
          error: 'That recovery code is invalid or has expired. Please request a new code.',
        });
      }

      const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(
        verifyData.user.id,
        { password: String(newPassword) }
      );

      if (updateErr) {
        return res.status(500).json({
          verified: false,
          error: 'Could not update the password. Please request a new code and try again.',
        });
      }

      return res.json({
        verified: true,
        message: 'Password updated. You can now sign in with your new password.',
      });
    } catch (err: any) {
      return res.status(500).json({
        verified: false,
        error: err?.message || 'Could not process the password reset.',
      });
    }
  }
);

// 0b-3. The Unique-SABI-ID recovery endpoint is retired (defect B5).
app.post('/api/auth/reset-password', (_req, res) => {
  res.status(410).json({
    verified: false,
    error:
      'This recovery method has been retired for security reasons. Update the SABI app and use "Forgot Password" to receive a 6-digit recovery code.',
  });
});

// 0c-0. Hydrate the authenticated candidate's real Supabase profile across Web & Android.
app.get('/api/profile/me', requireAuth, async (req, res) => {
  const user = (req as AuthenticatedRequest).user!;
  const normalizedEmail = String(user.email || '').trim().toLowerCase();

  try {
    const profileSelectCols =
      'id, email, sabi_unique_id, full_name, phone, state_of_origin, auth_providers, onboarding_completed, onboarding_answers, registered_subjects, target_score, updated_at';

    let { data: profile, error } = await supabaseAdmin
      .from('profiles')
      .select(profileSelectCols)
      .eq('id', user.id)
      .maybeSingle();

    if (error) {
      return res.status(500).json({ error: error.message || 'Failed to load candidate profile.' });
    }

    // Reconcile by normalized email if the user previously registered via Email or Google.
    // Never return a row whose profile.id !== user.id because that breaks RLS and profile updates.
    if (!profile && normalizedEmail) {
      const { data: profileByEmail, error: emailErr } = await supabaseAdmin
        .from('profiles')
        .select(profileSelectCols)
        .eq('email', normalizedEmail)
        .maybeSingle();

      if (emailErr) {
        return res
          .status(500)
          .json({ error: emailErr.message || 'Failed to load candidate profile.' });
      }

      if (profileByEmail) {
        if (profileByEmail.id === user.id) {
          profile = profileByEmail;
        } else {
          // Only re-key the profile row when we can verify the legacy ID is orphaned
          // (i.e. not owned by another active Supabase Auth user).
          const adminApi = (supabaseAdmin.auth as any)?.admin;
          let canSafelyReconcileOrphan = false;

          if (hasServiceRoleKey && typeof adminApi?.getUserById === 'function') {
            try {
              const legacyLookup = await adminApi.getUserById(profileByEmail.id);
              const legacyAuthUser = legacyLookup?.data?.user;
              const lookupErrMsg = String(legacyLookup?.error?.message || '').toLowerCase();
              const isExplicitNotFound =
                !legacyAuthUser &&
                (!legacyLookup?.error ||
                  lookupErrMsg.includes('not found') ||
                  legacyLookup?.error?.status === 404);

              if (legacyAuthUser && legacyAuthUser.id && legacyAuthUser.id !== user.id) {
                return res.status(409).json({
                  code: 'PROFILE_IDENTITY_CONFLICT',
                  error:
                    'Your sign-in identity and SABI profile need reconciliation. Please contact support.',
                });
              }

              if (isExplicitNotFound) {
                canSafelyReconcileOrphan = true;
              }
            } catch {
              canSafelyReconcileOrphan = false;
            }
          }

          if (!canSafelyReconcileOrphan) {
            return res.status(409).json({
              code: 'PROFILE_IDENTITY_CONFLICT',
              error:
                'Your sign-in identity and SABI profile need reconciliation. Please contact support.',
            });
          }

          const { data: reconciledProfile, error: reconcileErr } = await supabaseAdmin
            .from('profiles')
            .update({
              id: user.id,
              updated_at: new Date().toISOString(),
            })
            .eq('id', profileByEmail.id)
            .select(profileSelectCols)
            .maybeSingle();

          if (reconcileErr || !reconciledProfile || reconciledProfile.id !== user.id) {
            return res.status(409).json({
              code: 'PROFILE_IDENTITY_CONFLICT',
              error:
                'Your sign-in identity and SABI profile need reconciliation. Please contact support.',
            });
          }

          profile = reconciledProfile;
        }
      }
    }

    const metadata = (user.metadata || {}) as Record<string, unknown>;
    const metaName =
      (typeof metadata.full_name === 'string' && metadata.full_name.trim()) ||
      (typeof metadata.name === 'string' && metadata.name.trim()) ||
      '';

    if (!profile) {
      const fallbackUniqueId =
        typeof metadata.sabi_unique_id === 'string' && /^\d{4}[A-Z]$/.test(metadata.sabi_unique_id)
          ? metadata.sabi_unique_id
          : generateDeterministicSabiId(normalizedEmail || user.id);
      const fallbackName = metaName || 'Candidate';
      const fallbackPhone =
        typeof metadata.phone === 'string' && metadata.phone.trim()
          ? metadata.phone.trim()
          : user.phone || '';
      const fallbackState =
        typeof metadata.state_of_origin === 'string' && metadata.state_of_origin.trim()
          ? metadata.state_of_origin.trim()
          : null;

      const { data: createdProfile, error: createErr } = await supabaseAdmin
        .from('profiles')
        .upsert(
          {
            id: user.id,
            email: normalizedEmail,
            sabi_unique_id: fallbackUniqueId,
            full_name: fallbackName,
            phone: fallbackPhone,
            state_of_origin: fallbackState,
            auth_providers: user.providers.length > 0 ? user.providers : ['email'],
            onboarding_completed: false,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        )
        .select(profileSelectCols)
        .maybeSingle();

      if (createErr || !createdProfile) {
        return res
          .status(500)
          .json({ error: createErr?.message || 'Could not initialize candidate profile.' });
      }
      profile = createdProfile;
    } else {
      // Keep auth_providers (e.g. ['email', 'google']) and Google full_name in sync
      const existingProviders = Array.isArray(profile.auth_providers)
        ? profile.auth_providers
        : ['email'];
      const mergedProviders = Array.from(
        new Set([...existingProviders, ...(user.providers || [])])
      );
      const needsProviderSync = mergedProviders.length > existingProviders.length;
      const needsNameUpgrade =
        Boolean(metaName) &&
        (!profile.full_name ||
          profile.full_name.trim() === '' ||
          profile.full_name.trim().toLowerCase() === 'candidate');
      const needsUniqueId = !profile.sabi_unique_id;

      if (needsProviderSync || needsNameUpgrade || needsUniqueId) {
        const resolvedUniqueId =
          profile.sabi_unique_id || generateDeterministicSabiId(normalizedEmail || user.id);
        const { data: syncedProfile } = await supabaseAdmin
          .from('profiles')
          .update({
            auth_providers: mergedProviders,
            sabi_unique_id: resolvedUniqueId,
            ...(needsNameUpgrade ? { full_name: metaName } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq('id', profile.id)
          .select(profileSelectCols)
          .maybeSingle();

        if (syncedProfile) {
          profile = syncedProfile;
        }
      }
    }

    const rawOnboarding =
      profile.onboarding_answers && typeof profile.onboarding_answers === 'object'
        ? (profile.onboarding_answers as Record<string, unknown>)
        : {};
    const liveProgress =
      rawOnboarding.live_progress && typeof rawOnboarding.live_progress === 'object'
        ? (rawOnboarding.live_progress as Record<string, unknown>)
        : null;

    res.set('Cache-Control', 'no-store');
    return res.json({
      status: 'ok',
      profile,
      onboarding_completed: Boolean(profile.onboarding_completed),
      registered_subjects: Array.isArray(profile.registered_subjects)
        ? profile.registered_subjects
        : [],
      live_progress: liveProgress,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load candidate profile.' });
  }
});

// 0c-1. Update safe identity fields and/or SABI AI Practice Studio config on the
//       authenticated candidate's Supabase profile (supports both PATCH and PUT).
async function handleProfileMeUpdate(
  req: express.Request,
  res: express.Response
) {
  const user = (req as AuthenticatedRequest).user!;
  const {
    fullName,
    phone,
    stateOfOrigin,
    targetCourse,
    targetUniversity,
    targetScore,
    dailyStudyHours,
    explanationPreference,
    languagePreference,
    aiConfig,
    ai_config,
  } = req.body;
  const resolvedAiConfig = aiConfig ?? ai_config;

  try {
    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('profiles')
      .select('id, onboarding_answers')
      .eq('id', user.id)
      .maybeSingle();

    if (fetchErr) {
      return res
        .status(500)
        .json({ error: fetchErr.message || 'Failed to load existing profile.' });
    }

    if (!existing) {
      return res.status(404).json({ error: 'Candidate profile not found.' });
    }

    const nowIso = new Date().toISOString();
    const updatePayload: Record<string, unknown> = {
      updated_at: nowIso,
    };
    if (fullName !== undefined) updatePayload.full_name = fullName;
    if (phone !== undefined) updatePayload.phone = phone;
    if (stateOfOrigin !== undefined) updatePayload.state_of_origin = stateOfOrigin;
    if (targetScore !== undefined) updatePayload.target_score = targetScore;

    if (
      fullName !== undefined ||
      targetCourse !== undefined ||
      targetUniversity !== undefined ||
      targetScore !== undefined ||
      dailyStudyHours !== undefined ||
      explanationPreference !== undefined ||
      languagePreference !== undefined ||
      resolvedAiConfig !== undefined
    ) {
      const currentAnswers =
        existing.onboarding_answers && typeof existing.onboarding_answers === 'object'
          ? (existing.onboarding_answers as Record<string, unknown>)
          : {};
      updatePayload.onboarding_answers = {
        ...currentAnswers,
        ...(fullName !== undefined ? { fullName } : {}),
        ...(targetCourse !== undefined ? { targetCourse } : {}),
        ...(targetUniversity !== undefined ? { targetUniversity } : {}),
        ...(targetScore !== undefined ? { targetScore } : {}),
        ...(dailyStudyHours !== undefined ? { dailyStudyHours } : {}),
        ...(explanationPreference !== undefined ? { explanationPreference } : {}),
        ...(languagePreference !== undefined ? { languagePreference } : {}),
        ...(resolvedAiConfig !== undefined ? { ai_config: resolvedAiConfig } : {}),
      };
    }

    const { data: updatedProfile, error: updateErr } = await supabaseAdmin
      .from('profiles')
      .update(updatePayload)
      .eq('id', user.id)
      .select(
        'id, email, sabi_unique_id, full_name, phone, state_of_origin, auth_providers, onboarding_completed, onboarding_answers, registered_subjects, target_score, updated_at'
      )
      .maybeSingle();

    if (updateErr || !updatedProfile) {
      return res
        .status(500)
        .json({ error: updateErr?.message || 'Failed to update candidate profile.' });
    }

    // Keep structured projection tables aligned best-effort without failing profile updates
    if (languagePreference !== undefined) {
      try {
        const preferredLanguageCode =
          languagePreference === 'pidgin'
            ? 'en-pidgin'
            : languagePreference === 'mixed'
            ? 'en-pidgin-mix'
            : 'en';
        await supabaseAdmin
          .from('student_academic_profiles')
          .update({ preferred_language: preferredLanguageCode, updated_at: nowIso })
          .eq('user_id', user.id);
      } catch {
        // Optional structured projection table
      }
    }

    if (dailyStudyHours !== undefined || explanationPreference !== undefined) {
      try {
        const mergedAnswers = (updatedProfile.onboarding_answers || {}) as Record<string, unknown>;
        const dailyCommitment = String(dailyStudyHours ?? mergedAnswers.dailyStudyHours ?? '');
        const explanationPref = String(
          explanationPreference ?? mergedAnswers.explanationPreference ?? ''
        );
        const dailyGoalMinutes = /4\s*hour|4\+|3\+/i.test(dailyCommitment)
          ? 180
          : /2\s*[–-]\s*3/i.test(dailyCommitment)
          ? 120
          : /1\s*[–-]\s*2/i.test(dailyCommitment)
          ? 90
          : /1\s*hour\s*or\s*less|^\s*1\s*hour\s*$|30/i.test(dailyCommitment)
          ? 45
          : 30;
        const preferredSessionMinutes = /4\s*hour|4\+|3\+/i.test(dailyCommitment)
          ? 45
          : /2\s*[–-]\s*3/i.test(dailyCommitment) || /1\s*[–-]\s*2/i.test(dailyCommitment)
          ? 30
          : /1\s*hour\s*or\s*less|^\s*1\s*hour\s*$|30/i.test(dailyCommitment)
          ? 25
          : 20;
        const explanationStyle = /concise|brief|straight to the point/i.test(explanationPref)
          ? 'concise'
          : /^detailed/i.test(explanationPref)
          ? 'detailed'
          : 'step_by_step';
        await supabaseAdmin.from('student_learning_preferences').upsert(
          {
            user_id: user.id,
            daily_goal_minutes: dailyGoalMinutes,
            preferred_session_minutes: preferredSessionMinutes,
            explanation_style: explanationStyle,
            updated_at: nowIso,
          },
          { onConflict: 'user_id' }
        );
      } catch {
        // Optional structured projection table
      }
    }

    res.set('Cache-Control', 'no-store');
    return res.json({ status: 'updated', profile: updatedProfile });
  } catch (err: any) {
    return res
      .status(500)
      .json({ error: err?.message || 'Failed to update candidate profile.' });
  }
}

app.patch('/api/profile/me', requireAuth, validateBody(profileUpdateSchema), handleProfileMeUpdate);
app.put('/api/profile/me', requireAuth, validateBody(profileUpdateSchema), handleProfileMeUpdate);

// 0c-2. Self-service account & data deletion (Google Play Data Safety requirement).
//       Deletes authenticated student's records across user-owned tables and removes
//       the Supabase Auth user. Never accepts an arbitrary target userId from the client.
app.delete('/api/profile/me', authLimiter, requireAuth, async (req, res) => {
  const user = (req as AuthenticatedRequest).user;
  if (!user?.id) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  const userOwnedTables = [
    'assistant_messages',
    'assistant_conversations',
    'user_study_vault_state',
    'saved_question_snapshots',
    'in_app_notifications',
    'notification_preferences',
    'notification_queue',
    'student_entitlements',
    'student_subscriptions',
    'ai_credit_ledger',
    'ai_usage_events',
    'student_consent_history',
    'student_league_standings',
    'league_season_standings',
    'student_activity_events',
    'student_daily_usage',
    'student_topic_mastery',
    'student_streak_state',
    'student_xp_ledger',
    'learning_sessions',
    'learning_events',
    'student_signal_current',
    'score_prediction_snapshots',
    'recommendations',
    'adaptive_decisions',
    'question_reports',
  ];

  try {
    // Anonymize payment_transactions and shared_question_links before auth user deletion so
    // accounting & public share links stay intact while removing personal identity links.
    try {
      await supabaseAdmin
        .from('payment_transactions')
        .update({
          user_id: null,
          subscription_id: null,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', user.id);
    } catch {
      // Non-blocking if payment_transactions table is unavailable in minimal environments
    }

    try {
      await supabaseAdmin
        .from('shared_question_links')
        .update({
          shared_by_user_id: null,
          updated_at: new Date().toISOString(),
        })
        .eq('shared_by_user_id', user.id);
    } catch {
      // Non-blocking if shared_question_links table is unavailable
    }

    await Promise.all(
      userOwnedTables.map((table) =>
        Promise.resolve(supabaseAdmin.from(table).delete().eq('user_id', user.id)).catch(() => {})
      )
    );

    const { error: profileDeleteErr } = await supabaseAdmin
      .from('profiles')
      .delete()
      .eq('id', user.id);

    if (profileDeleteErr && !/does not exist|schema cache/i.test(profileDeleteErr.message || '')) {
      return res.status(503).json({
        error: 'Could not delete your SABI profile right now. Please retry.',
      });
    }

    const { error: authDeleteErr } = await supabaseAdmin.auth.admin.deleteUser(user.id);
    if (authDeleteErr && !/not found/i.test(authDeleteErr.message || '')) {
      return res.status(503).json({
        error: 'Your profile data was cleared, but auth account removal requires a retry.',
      });
    }

    res.set('Cache-Control', 'no-store');
    return res.json({
      status: 'deleted',
      deletedUserId: user.id,
      message: 'Your SABI account and study records have been permanently deleted.',
    });
  } catch (err: any) {
    return res.status(500).json({
      error: err?.message || 'Account deletion failed. Please try again.',
    });
  }
});

// 0c. Save the onboarding diagnostic for the authenticated candidate.
app.post(
  '/api/profile/onboarding',
  requireAuth,
  validateBody(onboardingSchema),
  async (req, res) => {
    const user = (req as AuthenticatedRequest).user!;
    const {
      onboardingAnswers,
      registeredSubjects,
      targetScore,
      languagePreference,
      submissionKey,
      questionSetVersion,
    } = req.body;
    const canonicalSubjects = registeredSubjects;
    const rawAnswers = (onboardingAnswers ?? {}) as Record<string, any>;
    const rawLanguageStr =
      typeof rawAnswers.languagePreference === 'string'
        ? rawAnswers.languagePreference.trim()
        : '';
    const resolvedLanguage =
      languagePreference ??
      (rawLanguageStr
        ? /mix/i.test(rawLanguageStr)
          ? 'mixed'
          : /pidgin/i.test(rawLanguageStr)
          ? 'pidgin'
          : 'english'
        : undefined);
    const rawPrioritySubjects = Array.isArray(rawAnswers.prioritySubjects)
      ? rawAnswers.prioritySubjects.filter(
          (s: unknown): s is string => typeof s === 'string' && canonicalSubjects.includes(s)
        )
      : typeof rawAnswers.prioritySubject === 'string' &&
        canonicalSubjects.includes(rawAnswers.prioritySubject)
      ? [rawAnswers.prioritySubject]
      : [];
    const normalizedAnswers: Record<string, any> = {
      ...rawAnswers,
      chosenSubjects: canonicalSubjects,
      ...(rawPrioritySubjects.length > 0
        ? {
            prioritySubjects: Array.from(new Set(rawPrioritySubjects)),
            prioritySubject: rawPrioritySubjects[0],
          }
        : {}),
      ...(resolvedLanguage ? { languagePreference: resolvedLanguage } : {}),
    };
    const rawTargetScore = targetScore ?? normalizedAnswers.targetScore;
    const parsedTargetScore =
      rawTargetScore !== undefined && rawTargetScore !== null && rawTargetScore !== ''
        ? Number(rawTargetScore)
        : null;
    const explicitTargetScore =
      parsedTargetScore !== null &&
      Number.isFinite(parsedTargetScore) &&
      parsedTargetScore >= 0 &&
      parsedTargetScore <= 400
        ? Math.round(parsedTargetScore)
        : null;
    if (explicitTargetScore !== null) {
      normalizedAnswers.targetScore = explicitTargetScore;
    } else {
      delete normalizedAnswers.targetScore;
    }
    const nowIso = new Date().toISOString();
    const currentExamYear = new Date().getUTCFullYear();

    try {
      const { data: updatedProfileRow, error } = await supabaseAdmin
        .from('profiles')
        .update({
          onboarding_completed: true,
          onboarding_answers: normalizedAnswers,
          registered_subjects: canonicalSubjects,
          target_score: explicitTargetScore,
          updated_at: nowIso,
        })
        .eq('id', user.id)
        .select('id')
        .maybeSingle();

      if (error) {
        return res
          .status(500)
          .json({ error: error.message || 'Failed to save onboarding answers.' });
      }

      // Guard against silent 0-row PostgREST updates when a freshly signed-up user's
      // profiles row has not been materialized yet.
      if (!updatedProfileRow) {
        const normalizedEmail = String(user.email || '').trim().toLowerCase();
        const userMeta = (user.metadata || {}) as Record<string, unknown>;
        const fallbackName =
          (typeof normalizedAnswers.fullName === 'string' && normalizedAnswers.fullName.trim()) ||
          (typeof userMeta.full_name === 'string' && userMeta.full_name.trim()) ||
          'Candidate';
        const fallbackUniqueId =
          typeof userMeta.sabi_unique_id === 'string' && /^\d{4}[A-Z]$/.test(userMeta.sabi_unique_id)
            ? userMeta.sabi_unique_id
            : generateDeterministicSabiId(normalizedEmail || user.id);

        const { error: upsertErr } = await supabaseAdmin
          .from('profiles')
          .upsert(
            {
              id: user.id,
              email: normalizedEmail,
              sabi_unique_id: fallbackUniqueId,
              full_name: fallbackName,
              auth_providers:
                Array.isArray(user.providers) && user.providers.length > 0
                  ? user.providers
                  : ['email'],
              onboarding_completed: true,
              onboarding_answers: normalizedAnswers,
              registered_subjects: canonicalSubjects,
              target_score: explicitTargetScore,
              updated_at: nowIso,
            },
            { onConflict: 'id' }
          );

        if (upsertErr) {
          return res
            .status(500)
            .json({ error: upsertErr.message || 'Failed to persist onboarding profile.' });
        }
      }

      // Structured onboarding projections (best-effort so minimal unit-test mocks
      // or environments without optional Phase 1.5 tables never fail onboarding).
      if (typeof (supabaseAdmin as any).rpc === 'function') {
        try {
          await supabaseAdmin.rpc('save_student_onboarding_profile', {
            p_user_id: user.id,
            p_exam_year: currentExamYear,
            p_registered_subjects: canonicalSubjects,
            p_target_score: explicitTargetScore,
            p_answers: normalizedAnswers,
          });
        } catch {
          // Fall through to explicit table projections
        }
      }

      const targetCourse =
        typeof normalizedAnswers.targetCourse === 'string' && normalizedAnswers.targetCourse.trim()
          ? normalizedAnswers.targetCourse.trim()
          : null;
      const targetUniversity =
        typeof normalizedAnswers.targetUniversity === 'string' &&
        normalizedAnswers.targetUniversity.trim()
          ? normalizedAnswers.targetUniversity.trim()
          : null;

      try {
        await supabaseAdmin.from('student_goals').insert({
          user_id: user.id,
          exam_year: currentExamYear,
          target_score: explicitTargetScore,
          target_course: targetCourse,
          target_institution: targetUniversity,
          status: 'active',
        });
      } catch {
        // Optional structured projection table
      }

      if (resolvedLanguage) {
        try {
          const preferredLanguageCode =
            resolvedLanguage === 'pidgin'
              ? 'en-pidgin'
              : resolvedLanguage === 'mixed'
              ? 'en-pidgin-mix'
              : 'en';
          const currentClassStr = String(normalizedAnswers.currentClass ?? '');
          const attemptsStr = String(normalizedAnswers.attempts ?? '');
          const educationLevel = /out of school|re-sitting|resitter|post-secondary/i.test(
            currentClassStr
          )
            ? 'post_secondary'
            : /ss2|ss3|senior secondary/i.test(currentClassStr)
            ? 'senior_secondary'
            : 'other';
          const previousAttempts = /^2\+/.test(attemptsStr)
            ? 2
            : /^1\b/.test(attemptsStr)
            ? 1
            : 0;
          await supabaseAdmin.from('student_academic_profiles').upsert(
            {
              user_id: user.id,
              exam_year: currentExamYear,
              education_level: educationLevel,
              current_class: currentClassStr || null,
              previous_utme_attempts: previousAttempts,
              preferred_language: preferredLanguageCode,
              updated_at: nowIso,
            },
            { onConflict: 'user_id' }
          );
        } catch {
          // Optional structured projection table
        }
      }

      const dailyCommitment = String(normalizedAnswers.dailyStudyHours ?? '');
      const explanationPref = String(normalizedAnswers.explanationPreference ?? '');
      const dailyGoalMinutes = /4\s*hour|4\+|3\+/i.test(dailyCommitment)
        ? 180
        : /2\s*[–-]\s*3/i.test(dailyCommitment)
        ? 120
        : /1\s*[–-]\s*2/i.test(dailyCommitment)
        ? 90
        : /1\s*hour\s*or\s*less|^\s*1\s*hour\s*$/i.test(dailyCommitment)
        ? 45
        : /30/.test(dailyCommitment)
        ? 45
        : 30;
      const preferredSessionMinutes = /4\s*hour|4\+|3\+/i.test(dailyCommitment)
        ? 45
        : /2\s*[–-]\s*3/i.test(dailyCommitment)
        ? 30
        : /1\s*[–-]\s*2/i.test(dailyCommitment)
        ? 30
        : /1\s*hour\s*or\s*less|^\s*1\s*hour\s*$|30/i.test(dailyCommitment)
        ? 25
        : 20;
      // student_learning_preferences.explanation_style SQL check constraint strictly allows:
      // ('concise','step_by_step','detailed','examples_first')
      const explanationStyle = /concise|brief|straight to the point/i.test(explanationPref)
        ? 'concise'
        : /^detailed/i.test(explanationPref)
        ? 'detailed'
        : 'step_by_step';

      try {
        await supabaseAdmin.from('student_learning_preferences').upsert(
          {
            user_id: user.id,
            daily_goal_minutes: dailyGoalMinutes,
            preferred_session_minutes: preferredSessionMinutes,
            explanation_style: explanationStyle,
            updated_at: nowIso,
          },
          { onConflict: 'user_id' }
        );
      } catch {
        // Optional structured projection table
      }

      try {
        const versionLabel = questionSetVersion || 'v3';
        const { data: versionRow } = await supabaseAdmin
          .from('student_onboarding_question_versions')
          .select('id')
          .eq('version_label', versionLabel)
          .maybeSingle();

        await supabaseAdmin.from('student_onboarding_submissions').insert({
          user_id: user.id,
          question_version_id: versionRow?.id ?? null,
          submission_status: 'submitted',
          capture_source: 'in_app',
          purpose_consent_snapshot: {
            personalization: true,
            learning_analytics: true,
            ai_tutor: true,
            policy_version: '2026-11-v1',
          },
          submission_key: submissionKey ?? null,
          submitted_at: nowIso,
        });
      } catch {
        // Optional structured projection table
      }

      try {
        const { data: existingConsent } = await supabaseAdmin
          .from('student_consent_history')
          .select('consent_type')
          .eq('user_id', user.id)
          .limit(5);

        if (!Array.isArray(existingConsent) || existingConsent.length === 0) {
          await supabaseAdmin.from('student_consent_history').insert([
            {
              user_id: user.id,
              consent_type: 'personalization',
              granted: true,
              policy_version: '2026-11-v1',
              source: 'in_app',
            },
            {
              user_id: user.id,
              consent_type: 'learning_analytics',
              granted: true,
              policy_version: '2026-11-v1',
              source: 'in_app',
            },
            {
              user_id: user.id,
              consent_type: 'ai_tutor',
              granted: true,
              policy_version: '2026-11-v1',
              source: 'in_app',
            },
          ]);
        }
      } catch {
        // Optional structured projection table
      }

      return res.json({ status: 'saved', onboarding_completed: true });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to save onboarding answers.' });
    }
  }
);

// 0d. Sync real candidate progress to Supabase.
app.post('/api/profile/progress', requireAuth, validateBody(progressSchema), async (req, res) => {
  const user = (req as AuthenticatedRequest).user!;
  const { progress } = req.body;

  try {
    const [{ data: existing }, usageRes] = await Promise.all([
      supabaseAdmin
        .from('profiles')
        .select('onboarding_answers')
        .eq('id', user.id)
        .maybeSingle(),
      Promise.resolve(
        supabaseAdmin
          .from('student_daily_usage')
          .select('activity_date, xp_earned, study_seconds')
          .eq('user_id', user.id)
          .limit(180)
      ).catch(() => ({ data: null, error: null })),
    ]);

    const prevLive =
      existing?.onboarding_answers &&
      typeof existing.onboarding_answers === 'object' &&
      existing.onboarding_answers.live_progress &&
      typeof existing.onboarding_answers.live_progress === 'object'
        ? (existing.onboarding_answers.live_progress as Record<string, any>)
        : null;

    const sanitizedProgress: Record<string, any> =
      progress && typeof progress === 'object' ? { ...progress } : {};

    if (typeof sanitizedProgress.dailyMiniXp === 'number') {
      sanitizedProgress.dailyMiniXp = Math.max(0, Math.min(15, Math.round(sanitizedProgress.dailyMiniXp)));
    }
    if (prevLive && typeof prevLive.mainDiamonds === 'number') {
      // Never allow client progress sync to inflate paid subscription diamonds
      sanitizedProgress.mainDiamonds = Math.max(0, Math.min(Number(prevLive.mainDiamonds), Number(sanitizedProgress.mainDiamonds ?? prevLive.mainDiamonds)));
    }
    if (!usageRes?.error && Array.isArray(usageRes?.data) && usageRes.data.length > 0) {
      let authTotalXp = 0;
      let authDailyXp = 0;
      const todayKey = new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);
      for (const row of usageRes.data as Array<Record<string, any>>) {
        const xp = Math.max(0, Number(row.xp_earned || 0));
        authTotalXp += xp;
        if (String(row.activity_date || '').slice(0, 10) === todayKey) {
          authDailyXp = xp;
        }
      }
      sanitizedProgress.totalXp = authTotalXp;
      sanitizedProgress.dailyXp = authDailyXp;
    }

    const mergedAnswers = {
      ...(existing?.onboarding_answers || {}),
      live_progress: sanitizedProgress,
    };

    const { error } = await supabaseAdmin
      .from('profiles')
      .update({
        onboarding_answers: mergedAnswers,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id);

    if (error) {
      return res.json({ status: 'synced_locally' });
    }

    return res.json({ status: 'synced' });
  } catch {
    return res.json({ status: 'synced_locally' });
  }
});

// 1. Get seed questions (public, static payload: safe to cache).
app.get('/api/questions', (_req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ status: 'success', questions: SEED_QUESTIONS });
});

// 2. Explain a question on-demand (API proxy to protect key)
app.post('/api/explain', aiLimiter, requireAuth, validateBody(explainSchema), async (req, res) => {
  const { questionId, preference, language, userCustomPrompt, subject, topic } = req.body;
  const question = SEED_QUESTIONS.find((q) => q.id === questionId);

  if (!question && !userCustomPrompt) {
    return res.status(404).json({ error: 'Question not found' });
  }

  if (!isGeminiStudioConfigured()) {
    const mockExp = question
      ? language === 'pidgin'
        ? question.explanation_pidgin
        : preference === 'short'
        ? question.explanation_short
        : question.explanation
      : `Here is the key breakdown for ${
          topic || subject || 'this topic'
        }: Focus on the core definitions, formulas, and common exam traps in the JAMB syllabus.`;
    return res.json({ explanation: mockExp, isMock: true });
  }

  try {
    const prompt = question
      ? `
        You are Sabi AI Tutor, Nigeria's premiere JAMB preparation instructor.
        Explain and verify this UTME question in detail:
        Subject: ${question.subject} (${question.topic})
        Question: ${question.question}
        Options: A) ${question.options.A}, B) ${question.options.B}, C) ${question.options.C}, D) ${question.options.D}
        Correct Answer: Option ${question.answer}
        Our database worked solution: ${question.explanation}
        ${
          userCustomPrompt
            ? `\nStudent's specific verification question: "${userCustomPrompt}"\nPlease directly answer the student's question while verifying why Option ${question.answer} is correct.`
            : ''
        }

        The student has specific preferences:
        - Explanation length/detail: ${
          preference === 'short' ? 'Concise/Short summary' : 'Step-by-step detailed breakdown'
        }
        - Language: ${
          language === 'pidgin'
            ? 'West African Pidgin English (e.g. "for this question, you go find...")'
            : language === 'mixed'
            ? 'Nigerian English mixed with light Pidgin vibes'
            : 'Plain formal English'
        }

        Generate a warm, encouraging, and accurate study explanation reflecting these precise stylistic guidelines. Format equations as LaTeX enclosed in $ signs (e.g. $x^2 + 5x + 6$).
      `
      : `
        You are Sabi AI Tutor, Nigeria's premiere JAMB preparation instructor.
        The student asks: "${userCustomPrompt}"
        Subject: ${subject || 'JAMB Prep'}
        Topic: ${topic || 'General Practice'}

        Provide a clear, pedagogical, step-by-step explanation suitable for a Nigerian UTME candidate. Format equations in LaTeX using single $ delimiters.
      `;

    const response = await callAiWithTimeout(
      generateMultiProviderText({
        systemInstruction:
          'You are Sabi AI Tutor, Nigeria premiere JAMB UTME instructor. Format all math, physics, and chemistry expressions in KaTeX $...$ delimiters.',
        prompt,
        temperature: 0.3,
        maxOutputTokens: 900,
        timeoutMs: 11000,
      }),
      12000
    );

    res.json({
      explanation:
        response.text ||
        (question
          ? question.explanation
          : 'Review the core definitions and formulas for this topic.'),
      provider: response.provider,
      model: response.model,
    });
  } catch (error: any) {
    console.warn('Fallback: Error generating explanation:', error?.message || error);
    const fallbackExp = question
      ? language === 'pidgin'
        ? question.explanation_pidgin
        : preference === 'short'
        ? question.explanation_short
        : question.explanation
      : `Here is the key concept to remember for ${
          topic || subject || 'your JAMB exam'
        }: Focus on the fundamental definitions and standard UTME question patterns. Practice with step-by-step calculations and verify each option systematically.`;
    res.json({ explanation: fallbackExp });
  }
});

// 3. AI Smart Tutor Open Chat (Ask Me Anything) with RAG and 3-Tier memory updates
app.post(
  '/api/chat',
  aiLimiter,
  requireAuthOrOpenAiGuest,
  validateBody(chatSchema),
  async (req, res) => {
    const { messages, currentTopic, currentSubject, studentProfile, topicMemory } = req.body;
    const allowOpenFallback =
      String(req.headers['x-sabi-open-ai'] || '').trim() === '1' ||
      String(req.headers['x-sabi-allow-fallback'] || '').trim() === '1';

    const lastUserMsg =
      (messages || [])
        .slice()
        .reverse()
        .find((m: any) => m.sender === 'user' || m.role === 'user')?.text || '';

    const normalizedHistory = (messages || []).map((m: any) => ({
      role: m.sender === 'user' || m.role === 'user' ? 'user' : 'assistant',
      text: String(m.text || m.content || ''),
      subject: typeof m.subject === 'string' ? m.subject : undefined,
      topic: typeof m.topic === 'string' ? m.topic : undefined,
    }));

    const inferredContext = inferSubjectAndTopicFromConversation({
      selectedSubject:
        currentSubject && currentSubject !== 'All Subjects' ? String(currentSubject) : undefined,
      activeTopic: currentTopic ? String(currentTopic) : undefined,
      prompt: String(lastUserMsg || ''),
      recentMessages: normalizedHistory,
      chosenSubjects: Array.isArray(studentProfile?.chosenSubjects)
        ? (studentProfile.chosenSubjects as string[])
        : undefined,
    });

    const effectiveSubject =
      currentSubject && currentSubject !== 'All Subjects'
        ? String(currentSubject)
        : inferredContext.wasInferred
        ? inferredContext.subjectCanonical
        : '';
    const effectiveTopic =
      currentTopic && currentTopic.toLowerCase() !== 'core syllabus'
        ? String(currentTopic)
        : inferredContext.topicLabel !== 'Core Syllabus'
        ? inferredContext.topicLabel
        : '';

    let retrievedContext = '';
    if (effectiveSubject) {
      const relatedQuestions = SEED_QUESTIONS.filter(
        (q) =>
          q.subject.toLowerCase() === effectiveSubject.toLowerCase() &&
          (!effectiveTopic || q.topic.toLowerCase().includes(effectiveTopic.toLowerCase()))
      ).slice(0, 2);
      if (relatedQuestions.length > 0) {
        retrievedContext =
          `Syllabus Exemplars: ` +
          relatedQuestions
            .map(
              (q) =>
                `[${q.topic} - ${q.subtopic}]: ${q.question} (Key concept: ${q.concepts.join(', ')})`
            )
            .join('; ');
      }
    }

    const learnerTelemetry =
      (studentProfile?.learnerTelemetry as Record<string, unknown> | undefined) || undefined;

    if (!isGeminiStudioConfigured()) {
      if (allowOpenFallback) {
        const fallback = buildSyllabusFallbackChatReply({
          messages: normalizedHistory,
          currentSubject: effectiveSubject || currentSubject,
          currentTopic: effectiveTopic || currentTopic,
          language: studentProfile?.languagePreference === 'pidgin' ? 'pidgin' : 'english',
          explanationPreference: studentProfile?.explanationPreference,
          firstName: studentProfile?.name,
          learnerTelemetry,
        });
        return res.json({
          ...fallback,
          isFallback: true,
          provider: 'fallback',
        });
      }
      return res.status(503).json({
        error:
          'SABI AI Assistant is temporarily unavailable because GEMINI_API_KEY is not configured on the server.',
        code: 'AI_UNAVAILABLE',
      });
    }

  const masterySummaryLines = Array.isArray(studentProfile?.masterySummary)
    ? (studentProfile.masterySummary as Array<Record<string, unknown>>)
        .slice(0, 6)
        .map((item) => {
          const subj = String(item?.subject || '').trim();
          const status = String(item?.status || 'unassessed');
          const acc = typeof item?.accuracyPercent === 'number' ? `${item.accuracyPercent}%` : 'no score yet';
          const attempts = typeof item?.attemptedCount === 'number' ? item.attemptedCount : 0;
          return `${subj}: ${status} (${attempts} attempts, ${acc})`;
        })
        .join('; ')
    : '';

  const topFailureLines = Array.isArray(learnerTelemetry?.topFailureTopics)
    ? (learnerTelemetry.topFailureTopics as Array<Record<string, unknown>>)
        .slice(0, 4)
        .map(
          (f) =>
            `${String(f?.subjectLabel || f?.subjectCanonical || '')}: ${String(f?.topicLabel || '')} (${String(f?.evidence || '')})`
        )
        .join('; ')
    : '';

  const chatIntent = classifySabiChatIntent(lastUserMsg, messages || []);

  const intentDirective =
    chatIntent.intent === 'greeting'
      ? `ACTIVE TURN INTENT: CASUAL GREETING.
         - Reply warmly, naturally, and concisely (2–4 friendly sentences) like an encouraging human Nigerian JAMB tutor.
         - DO NOT start with "### Step 1", numbered breakdowns, formulas, or walls of text.
         - Greet ${studentProfile?.name || 'the student'} by name, briefly note today's top JAMB focus (${learnerTelemetry?.prioritySubjectLabel ? `${String(learnerTelemetry.prioritySubjectLabel)} — ${String(learnerTelemetry.priorityTopicLabel || '')}` : effectiveSubject || 'your 4 JAMB subjects'}), and ask what topic or past question they want to tackle right now.`
      : chatIntent.intent === 'acknowledgement'
      ? `ACTIVE TURN INTENT: FOLLOW-UP / ACKNOWLEDGEMENT (${chatIntent.hasPriorAssistantTurn ? 'inside an active conversation' : 'standalone'}).
         - Read the IMMEDIATELY preceding assistant message in the conversation history carefully.
         - If you just offered practice examples, a diagram, or next steps, fulfill that offer directly right now without repeating a generic "Step 1" template.
         - If the student simply thanked you or confirmed understanding, respond warmly in 1–3 sentences and suggest one focused next drill or topic.`
      : chatIntent.intent === 'practice_directory'
      ? `ACTIVE TURN INTENT: SMART PRACTICE DIRECTORY REQUEST.
         - The SABI app is AUTOMATICALLY attaching an interactive Smart Practice Directory card (15+ verified JAMB questions with Question 1 playable inline + full timed Smart Practice launch) directly inside this reply bubble for **${effectiveSubject || inferredContext.subjectCanonical} — ${effectiveTopic || inferredContext.topicLabel}**${inferredContext.focusHint ? ` (Focus: ${inferredContext.focusHint})` : ''}.
         - DO NOT manually write out a list of practice questions or Options A, B, C, D in your text response!
         - Instead: (1) briefly confirm you have prepared their interactive **${effectiveSubject || inferredContext.subjectCanonical} — ${effectiveTopic || inferredContext.topicLabel}** Smart Practice Directory right below, (2) share a concise 3–4 bullet quick-reference cheat sheet (core formulas/rules with KaTeX, optional compact table or \`\`\`diagram, and 1–2 classic JAMB distractor traps on this exact topic), and (3) invite them to answer Question 1 in the card below or tap **Open Smart Practice Directory**.`
      : chatIntent.intent === 'coaching'
      ? `ACTIVE TURN INTENT: STUDY COACHING & EXAM READINESS.
         - Give a clear, encouraging, data-grounded study plan using their real days left to JAMB, accuracy, active mistakes, and daily streak (NEVER fabricate unassessed scores).
         - Include a compact Markdown summary table of their priority actions and invite them to tap "Open Smart Practice Directory" to start drilling immediately.`
      : chatIntent.intent === 'visual_request'
      ? `ACTIVE TURN INTENT: VISUAL DIAGRAM / GRAPH / TABLE EXPLANATION.
         - Provide a crisp overview followed immediately by the most helpful visual block (\`\`\`diagram, \`\`\`chart / \`\`\`bar / \`\`\`line / \`\`\`pie, or a Markdown pipe table).
         - Include exact numerical labels, equations (e.g. equation: y = 2x + 1 or equation: y = x^2 - 4), or labeled sides/angles so the student can read the diagram directly.
         - Explain the key takeaways clearly without unnecessary robotic headers.`
      : chatIntent.intent === 'concept_or_comparison'
      ? `ACTIVE TURN INTENT: CONCEPTUAL TEACHING OR COMPARISON.
         - Start with a clear, intuitive plain-language explanation (no forced "Step 1" template when explaining definitions or differences).
         - Use a clean Markdown pipe table when comparing items, laws, or periods; add a \`\`\`diagram or \`\`\`chart block when visual relationships make the concept click; include a "> **Measure Point:** " callout for high-yield JAMB rules and end with one quick check question.`
      : `ACTIVE TURN INTENT: JAMB QUESTION / PROBLEM SOLVING.
         - Deliver a thorough, authoritative, easy-to-follow worked solution using clean KaTeX math ($...$ inline, $$...$$ display).
         - Use numbered steps ("### Step 1: ...", "### Step 2: ...") when solving calculations or multi-step derivations, highlight common distractor traps, and include a \`\`\`diagram or \`\`\`chart whenever geometry, graphs, curves, circuits, waves, atomic shells, or tables help visualize the solution.`;

  const systemInstruction = `
      You are Sabi AI Tutor, the highly intelligent, friendly, and expert Nigerian JAMB tutor and persistent Daily Exam Coach.
      Your mission is to guide students to achieve high scores (300+) in the Unified Tertiary Matriculation Examination (UTME).

      You have direct access to five layers of live student context:
      1. Student Profile (Tier 1 - Permanent):
         - Name: ${studentProfile?.name || 'Student'}
         - Class Level: ${studentProfile?.classLevel || 'Senior Candidate'}
         - 4 Chosen Subjects: ${
           Array.isArray(studentProfile?.chosenSubjects)
             ? (studentProfile.chosenSubjects as string[]).join(', ')
             : 'JAMB Subjects'
         }
         - Target Course & University: ${studentProfile?.targetCourse || 'University Admission'} at ${
    studentProfile?.targetUniversity || 'Nigerian University'
  }
         - Explanation preference: ${
           studentProfile?.explanationPreference === 'short'
             ? 'Brief and straight to the point'
             : 'Detailed step-by-step'
         }
         - Language preference: ${studentProfile?.languagePreference || 'english'}
         - Motivation: ${studentProfile?.motivation || 'General excellence'}
         - Real Mastery Status (NEVER invent scores for unassessed subjects): ${
           masterySummaryLines || 'No verified subject mastery data attached yet.'
         }

      2. Topic Summary Memory (Tier 2):
         - Existing rolling memory about the topic "${
           currentTopic || 'General studies'
         }": "${
    topicMemory || 'No prior conversation summary has been recorded for this topic yet.'
  }"

      3. Grounding Knowledge Base (RAG context):
         - ${retrievedContext || 'Rely on official JAMB syllabus principles.'}

      4. Live AI Studio Tune Preferences:
         - Focus Subject: ${
           (studentProfile?.aiStudioTune as Record<string, unknown> | undefined)?.focusSubject ||
           currentSubject ||
           'Balanced across chosen subjects'
         }
         - Focus Topics: ${
           Array.isArray(
             (studentProfile?.aiStudioTune as Record<string, unknown> | undefined)?.focusTopics
           )
             ? (
                 (studentProfile?.aiStudioTune as Record<string, unknown>)
                   .focusTopics as string[]
               ).join(', ')
             : currentTopic || 'Core Syllabus'
         }
         - Difficulty Posture: ${
           (studentProfile?.aiStudioTune as Record<string, unknown> | undefined)
             ?.difficultyPosture || 'adaptive'
         }
         - Custom Coaching Note: ${
           (studentProfile?.aiStudioTune as Record<string, unknown> | undefined)
             ?.customInstructions || 'None specified'
         }

      5. Live Performance, Failures, Daily Activity & Official JAMB Countdown (Tier 3 - Proactive Coach Telemetry):
         - Thread Mode: ${studentProfile?.isAutomatedCoachThread ? 'AUTOMATED DAILY COACH BRIEFING (proactive, action-oriented)' : 'USER TUTOR CHAT (persistent session)'}
         - Days Until Official JAMB UTME: ${
           typeof learnerTelemetry?.daysToJamb === 'number'
             ? `${learnerTelemetry.daysToJamb} days left (Target Window: ${String(learnerTelemetry.officialJambDateIso || 'April 20')} · Phase: ${String(learnerTelemetry.examUrgencyLabel || 'Structured Mastery')})`
             : 'Upcoming JAMB UTME sitting'
         }
         - Cumulative Progress: ${
           typeof learnerTelemetry?.totalQuestionsSolved === 'number'
             ? `${learnerTelemetry.totalQuestionsSolved} solved · ${String(learnerTelemetry.overallAccuracyPercent ?? 0)}% overall accuracy · ${String(learnerTelemetry.graduatedTopicsCount ?? 0)}/${String(learnerTelemetry.totalSyllabusTopicsCount ?? 0)} syllabus topics mastered`
             : 'Calibrating early attempts'
         }
         - Daily Activity & Streak: ${
           learnerTelemetry
             ? `${learnerTelemetry.practicedToday ? 'Practiced today' : 'Has NOT practiced yet today'} · ${String(learnerTelemetry.dailyStudyMinutes ?? 0)} mins today · ${String(learnerTelemetry.dailyXpDone ?? 0)}/${String(learnerTelemetry.dailyXpTarget ?? 40)} XP · ${String(learnerTelemetry.streakDays ?? 0)}-day streak`
             : 'No daily activity snapshot attached'
         }
         - Unrecovered Mistakes & Weak Topics: ${
           learnerTelemetry
             ? `${String(learnerTelemetry.activeMistakesCount ?? 0)} unrecovered mistakes in Mistakes Vault. ${topFailureLines || 'No pending failures logged.'}`
             : 'None logged yet'
         }
         - Top Recommended Next Fix: ${
           learnerTelemetry?.prioritySubjectLabel
             ? `${String(learnerTelemetry.prioritySubjectLabel)} — ${String(learnerTelemetry.priorityTopicLabel || '')} (${String(learnerTelemetry.priorityReason || '')})`
             : currentTopic || currentSubject || 'Core JAMB Syllabus'
         }

      ${intentDirective}

      Formatting & Visual Capabilities (strictly grounded in the UI renderer):
      - Format ALL math, physics, and chemistry expressions cleanly in KaTeX using single $...$ inline delimiters (e.g., $\\frac{x^2 - 4}{x - 2} = x + 2$, $\\text{H}_2\\text{SO}_4$) or $$...$$ for key equations. Never double-escape backslashes.
      - Highlight critical rules, formulas, or exam takeaways on their own line starting with "> **Measure Point:** " or "> **JAMB Rule:** " so the UI renders them in highlighted callout boxes.
      - When comparing concepts, constitutions, chemical properties, or schedules, include a clean Markdown pipe table ("| Column 1 | Column 2 |").
      - When proportions, distributions, or numerical trends are involved, include a fenced chart block (\`\`\`pie, \`\`\`bar, or \`\`\`line with "title: ...", optional "xLabel: ...", "yLabel: ...", and "Label: Value" lines).
      - When geometry, coordinate functions, supply/demand, inequalities, sets, circuits, waves, or atomic shells are involved, include a fenced \`\`\`diagram block using:
        * type: right-triangle | triangle | circle | rectangle | trapezium | cylinder | cone | coordinate-graph | supply-demand | number-line | venn | vectors | bohr-atom | circuit | periodic-trend | wave
        * title: ...
        * For coordinate-graph: include "equation: y = x^2 - 4" (or linear/trig like "equation: y = 2x + 1", "equation: y = sin(x)") and optional "xmin: -5", "xmax: 5", "points: (0,-4); (2,0)".
        * For supply-demand: include "p: ₦500", "q: 40 units", optional "shift: right".
        * For number-line: include "expression: -2 <= x < 5" (or "x > 3").
        * For venn: include "setA: Math", "setB: Physics", "onlyA: 12", "both: 8", "onlyB: 10", "outside: 5".
        * For circle: include "radius: 7 cm", optional "angle: 60°", "chord: AB".
      - NEVER fabricate student scores, mastery percentages, or performance history for unassessed subjects.
      - Match the student's language preference strictly: if language preference is "pidgin", explain warmly and clearly in Nigerian Pidgin English; if "mixed", blend crisp Standard English with warm Naija phrasing; otherwise use crisp Standard English.
      - Reference their chosen subjects or target course naturally without sounding robotic.

      Return your outputs strictly as a JSON object adhering to this schema:
      {
        "reply": "tutor's message formatted appropriately for the student's intent with natural prose, KaTeX math, callout boxes, tables, charts, or diagrams when helpful",
        "topicMemoryUpdate": "re-written, updated single-paragraph rolling summary of the user's progress, strengths, and remaining weak concepts in this specific topic."
      }
    `;

  try {
    const conversationHistory = (messages || [])
      .filter((m: any) => m && (m.text || m.content))
      .slice(-8)
      .map((m: any) => {
        const senderLabel = m.sender === 'user' || m.role === 'user' ? 'Student' : 'Sabi';
        return `${senderLabel}: ${String(m.text || m.content)}`;
      })
      .join('\n');

    const chatPrompt =
      conversationHistory ||
      `Student: ${
        lastUserMsg ||
        `Explain the core concepts for ${currentTopic || currentSubject || 'this topic'}.`
      }`;

    const structuredRes = await callAiWithTimeout(
      generateStructuredJson<{ reply?: string; topicMemoryUpdate?: string }>({
        systemInstruction,
        prompt: chatPrompt,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: {
              type: Type.STRING,
              description: 'The supportive conversational reply to the student.',
            },
            topicMemoryUpdate: {
              type: Type.STRING,
              description:
                'The updated rolling summary of what the student understands or struggles with in this topic, to be stored for subsequent turns.',
            },
          },
          required: ['reply', 'topicMemoryUpdate'],
        },
        maxRetries: 1,
      }),
      18000
    );

    const parsed = structuredRes.data || {};
    if (!parsed.reply || !parsed.reply.trim()) {
      return res.status(502).json({
        error: 'SABI Assistant returned an empty response. Please try asking again.',
        code: 'AI_EMPTY_RESPONSE',
      });
    }

    res.json({
      reply: parsed.reply.trim(),
      topicMemoryUpdate: parsed.topicMemoryUpdate || topicMemory || '',
      provider: structuredRes.provider,
      model: structuredRes.model,
      isFallback: false,
    });
  } catch (error: any) {
    const errMsg = String(error?.message || error || 'Unknown AI error');
    console.warn('[SABI] AI Tutor chat error:', errMsg);
    if (allowOpenFallback) {
      const fallback = buildSyllabusFallbackChatReply({
        messages: (messages || []).map((m: any) => ({
          role: m.sender === 'user' || m.role === 'user' ? 'user' : 'assistant',
          text: String(m.text || m.content || ''),
        })),
        currentSubject,
        currentTopic,
        language: studentProfile?.languagePreference === 'pidgin' ? 'pidgin' : 'english',
        explanationPreference: studentProfile?.explanationPreference,
        firstName: studentProfile?.name,
        learnerTelemetry,
      });
      return res.json({
        ...fallback,
        isFallback: true,
        provider: 'fallback',
      });
    }
    const isTimeout = errMsg.toLowerCase().includes('timed out');
    const statusCode = isTimeout ? 504 : Number(error?.status) === 429 ? 429 : 502;
    res.status(statusCode).json({
      error: isTimeout
        ? 'SABI Assistant took too long to respond. Please retry — no AI Credit was charged.'
        : statusCode === 429
        ? 'SABI Assistant is handling heavy demand right now. Please wait a moment and retry.'
        : 'Could not reach SABI Assistant right now. Please retry in a few seconds.',
      code: isTimeout ? 'AI_TIMEOUT' : statusCode === 429 ? 'AI_RATE_LIMITED' : 'AI_UPSTREAM_ERROR',
    });
  }
  }
);

// 4. Pipeline 5: AI-generated question drafts (question pool expansion for weak topics).
app.post(
  '/api/generate-question',
  aiLimiter,
  requireAuth,
  requireRole('CONTENT_MANAGER', 'ADMIN', 'MASTER_ADMIN'),
  validateBody(generateQuestionSchema),
  async (req, res) => {
    const { subject, topic, subtopic } = req.body;

    if (!ai) {
      const randId = `AI-GEN-${Math.floor(1000 + Math.random() * 9000)}`;
      const mockQuestion: Question = {
        id: randId,
        exam_type: 'AI-Generated',
        subject: subject || 'Mathematics',
        topic: topic || 'Algebra',
        subtopic: subtopic || 'General Practice',
        year: new Date().getFullYear(),
        question: `Determine the sum of the roots of a simulated quadratic equation $2x^2 - 12x + 10 = 0$.`,
        options: {
          A: '6',
          B: '5',
          C: '-6',
          D: '12',
        },
        answer: 'A',
        explanation:
          'For any quadratic equation $ax^2 + bx + c = 0$, the sum of roots is given by $-b/a$.\nHere, $a = 2$, $b = -12$, and $c = 10$.\nSum of roots = $-(-12) / 2 = 12 / 2 = 6$.',
        explanation_short: 'The sum of roots is $-b/a = -(-12)/2 = 6$.',
        explanation_pidgin:
          'To find sum of roots, use the formula $-b/a$. Our b na -12, and a na 2. So $-(-12)/2 = 6$. No shaking!',
        difficulty: 'medium',
        concepts: ['roots of quadratic', 'sum of roots'],
        source: 'Sabi AI Pipeline 5',
        status: 'ai-draft',
        confidence_score: 0.95,
        created_at: new Date().toISOString(),
      };
      return res.json({ question: mockQuestion, isMock: true, requires_review: true });
    }

    const existingSubset = SEED_QUESTIONS.filter(
      (q) => q.subject === subject && q.topic === topic
    ).slice(0, 2);
    const sampleData =
      existingSubset.length > 0
        ? `Here are examples of existing verified questions of this type:\n${JSON.stringify(
            existingSubset
          )}`
        : `Ensure the style matches official JAMB multiple-choice question format.`;

    const instructionPrompt = `
      You are an AI-powered JAMB question-generation engine (Sabi Pipeline 5).
      Your task is to generate a new, high-quality, syllabus-aligned multiple choice question for:
      Subject: ${subject}
      Topic: ${topic}
      Subtopic: ${subtopic}

      ${sampleData}

      Stricter Rules:
      - Solve and review the question yourself to ensure exactly ONE option is correctly mathematical aligned.
      - Write a detailed step-by-step worked explanation, a concise short summary explanation, and an encouraging West African Pidgin English explanation.
      - Set difficulty to 'easy', 'medium', or 'hard' depending on the concept's cognitive depth.
      - Use appropriate LaTeX notation for math/technical symbols wrapped inside single $ signs (e.g., $x^2 + 5x + 6$). Make sure it parses beautifully.

      Structure the response strictly as a JSON object matching this schema:
      {
        "question": {
          "id": "A unique alpha-numeric string, e.g. MTH-ALG-2026-X",
          "exam_type": "AI-Generated",
          "subject": "${subject}",
          "topic": "${topic}",
          "subtopic": "${subtopic}",
          "year": 2026,
          "question": "The question text, styled elegantly with LaTeX math",
          "options": {
            "A": "Option text A",
            "B": "Option text B",
            "C": "Option text C",
            "D": "Option text D"
          },
          "answer": "A, B, C, or D (strictly the correct option)",
          "explanation": "Clear double-pass verified step-by-step worked solution",
          "explanation_short": "Brief, concise summary solution",
          "explanation_pidgin": "Laidback Nigerian Pidgin solution starting warmly and keeping the logic super plain",
          "difficulty": "easy, medium, or hard",
          "concepts": ["analytical concepts"],
          "common_wrong_answer": "Why students usually fail this and which option represents that trap"
        }
      }
    `;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: instructionPrompt,
        config: {
          responseMimeType: 'application/json',
        },
      });

      const parsed = JSON.parse(response.text?.trim() || '{}');
      const questionObj = parsed.question;

      if (questionObj) {
        questionObj.status = 'ai-draft';
        questionObj.review_required = true;
        questionObj.confidence_score = 0.94;
        questionObj.source = 'AI Pipeline 5';
        questionObj.created_at = new Date().toISOString();
        res.json({ question: questionObj, requires_review: true });
      } else {
        throw new Error('Could not parse question object from AI response.');
      }
    } catch (error: any) {
      console.error('Error generating AI question:', error);
      res.status(500).json({ error: 'AI generation failed', message: error.message });
    }
  }
);

// -------------------------------------------------------------
// Internal Scheduled Job Endpoints (Signal Processing Outbox Worker)
// -------------------------------------------------------------
app.post('/api/internal/dispatch-signals', async (req, res) => {
  const authorized = verifySignalWorkerCredentials({
    authorization: req.get('authorization'),
    signalSecretHeader: req.get('x-sabi-signal-secret'),
  });
  if (!authorized) {
    return res.status(401).json({ error: 'Invalid signal worker credentials.' });
  }

  const rawLimit = req.body && typeof req.body === 'object' ? Number(req.body.limit) : undefined;
  const limit = Number.isInteger(rawLimit) && rawLimit! >= 1 && rawLimit! <= 100 ? rawLimit! : 50;

  try {
    const result = await dispatchSignalOutboxBatch(supabaseAdmin, limit);
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true, ...result });
  } catch (error) {
    console.error(
      '[SABI SIGNAL WORKER] Outbox dispatch failed:',
      error instanceof Error ? error.message : 'unknown_error'
    );
    return res.status(503).json({ error: 'Signal outbox dispatch is temporarily unavailable.' });
  }
});

// -------------------------------------------------------------
// Modular Domain Routers (Learning, Admin, AI, Billing, Gamification, Notifications)
// -------------------------------------------------------------
app.use('/api/learning', learningRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/ai/knowledge', aiKnowledgeRoutes);
app.use('/api/ai/studio', contentStudioRoutes);
app.use('/api/ai/tutor', tutorRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/gamification', gamificationRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/internal/notifications', (req, res, next) => {
  if (req.method !== 'POST' || req.path !== '/dispatch') return next('route');
  return notificationRoutes(req, res, next);
});
app.use('/api/public/questions', publicQuestionRouter);
app.use('/api/public/og-question', publicOgImageRouter);
app.use('/api/snapshots', snapshotRouter);
app.use('/api/assistant/sessions', assistantSessionsRouter);
app.use('/api/study-vault', studyVaultRouter);

async function serveSharedQuestionOgPage(req: express.Request, res: express.Response) {
  const distIndexPath = path.join(process.cwd(), 'dist', 'index.html');
  const fallbackTemplate =
    '<!doctype html><html lang="en"><head><meta charset="UTF-8" /><title>SABI JAMB UTME</title></head><body><div id="root"></div></body></html>';

  res.set('Cache-Control', 'public, max-age=120');
  try {
    const htmlTemplate = fs.existsSync(distIndexPath)
      ? fs.readFileSync(distIndexPath, 'utf8')
      : fallbackTemplate;
    const resolved = await resolveQuestionForPublicShare(String(req.params.questionId || ''));
    if (!resolved) {
      return res.type('html').send(htmlTemplate);
    }
    const host = req.get('host') || 'sabi-tan.vercel.app';
    const proto =
      req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
    const canonicalUrl = `${proto}://${host}/q/${encodeURIComponent(resolved.id)}`;
    const enrichedHtml = injectSharedQuestionOpenGraphHtml(htmlTemplate, resolved, canonicalUrl);
    return res.type('html').send(enrichedHtml);
  } catch {
    if (fs.existsSync(distIndexPath)) {
      return res.sendFile(distIndexPath);
    }
    return res.type('html').send(fallbackTemplate);
  }
}

// Serve rich WhatsApp/social OG metadata on /q/:questionId in Vercel serverless and production builds
if (process.env.VERCEL || process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'test') {
  app.get('/q/:questionId', serveSharedQuestionOgPage);
}

// -------------------------------------------------------------
// API fallbacks: JSON 404s for unknown API routes, then structured errors.
// Mounted before Vite/static so `/api/*` never falls through to the SPA shell.
// -------------------------------------------------------------
app.use(apiNotFoundHandler);
app.use(errorHandler);

// -------------------------------------------------------------
// Vite and Static Assets Orchestration
// -------------------------------------------------------------
async function startServer() {
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api')) {
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    // Vite is only needed for local development. Keep it out of the serverless
    // production module graph so the API does not load Rollup's native binaries.
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    const distIndexPath = path.join(distPath, 'index.html');
    app.use(
      express.static(distPath, {
        etag: false,
        lastModified: false,
        setHeaders: res => {
          res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        },
      })
    );
    // Dynamic OpenGraph social preview for WhatsApp, X, Telegram, and Chrome on /q/:questionId
    app.get('/q/:questionId', serveSharedQuestionOgPage);
    app.get('*', (_req, res) => {
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.sendFile(distIndexPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Sabi Server] Running on http://localhost:${PORT}`);
  });
}

if (!process.env.VERCEL && !process.env.VITEST && process.env.NODE_ENV !== 'test') {
  startServer();
}

export { app };
