/**
 * Stage 6 Bot & App Attestation Guard:
 *  - Web: Cloudflare Turnstile server-side token verification (when TURNSTILE_SECRET_KEY is set)
 *  - Android APK: Google Play Integrity API server-side decoding & package/device verdict verification
 *
 * Gracefully degrades only when credentials are intentionally unconfigured in dev/test,
 * and can be tested deterministically with SABI_FORCE_BOT_PROTECTION=true.
 */

import crypto from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { config } from '../config';

const DEFAULT_PACKAGE_NAME = 'ng.sabi.jambcbt';
const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const PLAY_INTEGRITY_SCOPE = 'https://www.googleapis.com/auth/playintegrity';

export interface TurnstileVerificationResult {
  ok: boolean;
  reason?: string;
  errorCodes?: string[];
}

export interface PlayIntegrityVerificationResult {
  ok: boolean;
  reason?: string;
  packageName?: string;
  appRecognitionVerdict?: string;
  deviceRecognitionVerdicts?: string[];
}

interface PlayServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export function getTurnstileSecretKey(): string {
  return (process.env.TURNSTILE_SECRET_KEY || '').trim();
}

export function getPublicTurnstileSiteKey(): string {
  return (
    process.env.TURNSTILE_SITE_KEY ||
    process.env.VITE_TURNSTILE_SITE_KEY ||
    ''
  ).trim();
}

export function isTurnstileRequired(): boolean {
  return Boolean(getTurnstileSecretKey()) || process.env.SABI_TURNSTILE_REQUIRED === 'true';
}

export function getPlayIntegrityPackageName(): string {
  return (process.env.PLAY_INTEGRITY_PACKAGE_NAME || DEFAULT_PACKAGE_NAME).trim();
}

export function isPlayIntegrityConfigured(): boolean {
  return Boolean(
    (process.env.GOOGLE_PLAY_INTEGRITY_CREDENTIALS_JSON || '').trim() ||
      (process.env.PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON || '').trim() ||
      (process.env.GOOGLE_PLAY_INTEGRITY_BEARER_TOKEN || '').trim()
  );
}

export function isPlayIntegrityRequired(): boolean {
  return (
    process.env.SABI_PLAY_INTEGRITY_REQUIRED === 'true' ||
    process.env.SABI_PLAY_INTEGRITY_ENABLED === 'true'
  );
}

function parseServiceAccountCredentials(): PlayServiceAccount | null {
  const raw = (
    process.env.GOOGLE_PLAY_INTEGRITY_CREDENTIALS_JSON ||
    process.env.PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON ||
    ''
  ).trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PlayServiceAccount>;
    if (
      typeof parsed.client_email === 'string' &&
      parsed.client_email &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key
    ) {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
        token_uri: typeof parsed.token_uri === 'string' ? parsed.token_uri : GOOGLE_TOKEN_URL,
      };
    }
    return null;
  } catch {
    return null;
  }
}

let cachedGoogleAccessToken: { token: string; expiresAtMs: number } | null = null;

async function fetchGooglePlayIntegrityAccessToken(): Promise<string | null> {
  const directBearer = (process.env.GOOGLE_PLAY_INTEGRITY_BEARER_TOKEN || '').trim();
  if (directBearer) return directBearer;

  if (cachedGoogleAccessToken && Date.now() < cachedGoogleAccessToken.expiresAtMs - 60_000) {
    return cachedGoogleAccessToken.token;
  }

  const creds = parseServiceAccountCredentials();
  if (!creds) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claimB64 = Buffer.from(
    JSON.stringify({
      iss: creds.client_email,
      scope: PLAY_INTEGRITY_SCOPE,
      aud: creds.token_uri || GOOGLE_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  ).toString('base64url');

  const unsigned = `${headerB64}.${claimB64}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const signatureB64 = signer.sign(creds.private_key).toString('base64url');
  const assertion = `${unsigned}.${signatureB64}`;

  const tokenRes = await fetch(creds.token_uri || GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(6000),
  });
  if (!tokenRes.ok) return null;
  const tokenData = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenData.access_token) return null;

  cachedGoogleAccessToken = {
    token: tokenData.access_token,
    expiresAtMs: Date.now() + (Number(tokenData.expires_in) || 3600) * 1000,
  };
  return tokenData.access_token;
}

export async function verifyTurnstileToken(params: {
  token: string;
  remoteIp?: string;
}): Promise<TurnstileVerificationResult> {
  const secret = getTurnstileSecretKey();
  if (!secret) {
    return process.env.SABI_TURNSTILE_REQUIRED === 'true'
      ? { ok: false, reason: 'turnstile_secret_missing' }
      : { ok: true, reason: 'turnstile_not_configured' };
  }

  const cleanedToken = String(params.token || '').trim();
  if (!cleanedToken || cleanedToken.length > 2048) {
    return { ok: false, reason: 'missing_turnstile_token' };
  }

  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', cleanedToken);
    if (params.remoteIp) {
      form.set('remoteip', params.remoteIp);
    }

    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      return { ok: false, reason: `turnstile_http_${res.status}` };
    }

    const data = (await res.json()) as {
      success?: boolean;
      'error-codes'?: string[];
    };

    if (!data?.success) {
      return {
        ok: false,
        reason: 'turnstile_rejected',
        errorCodes: Array.isArray(data?.['error-codes']) ? data['error-codes'] : [],
      };
    }

    return { ok: true };
  } catch {
    return { ok: false, reason: 'turnstile_network_error' };
  }
}

export async function verifyPlayIntegrityToken(params: {
  token: string;
  expectedPackageName?: string;
}): Promise<PlayIntegrityVerificationResult> {
  const expectedPkg = (params.expectedPackageName || getPlayIntegrityPackageName()).trim();
  const cleanedToken = String(params.token || '').trim();
  if (!cleanedToken || cleanedToken.length > 8192) {
    return { ok: false, reason: 'missing_integrity_token' };
  }

  const bearer = await fetchGooglePlayIntegrityAccessToken().catch(() => null);
  if (!bearer) {
    return isPlayIntegrityRequired()
      ? { ok: false, reason: 'play_integrity_credentials_missing' }
      : { ok: true, reason: 'play_integrity_not_configured' };
  }

  try {
    const decodeUrl = `https://playintegrity.googleapis.com/v1/${encodeURIComponent(
      expectedPkg
    )}:decodeIntegrityToken`;
    const res = await fetch(decodeUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ integrity_token: cleanedToken }),
      signal: AbortSignal.timeout(6000),
    });

    if (!res.ok) {
      return { ok: false, reason: `play_integrity_http_${res.status}` };
    }

    const payload = (await res.json()) as {
      tokenPayloadExternal?: {
        requestDetails?: {
          requestPackageName?: string;
          timestampMillis?: string;
        };
        appIntegrity?: {
          appRecognitionVerdict?: string;
        };
        deviceIntegrity?: {
          deviceRecognitionVerdict?: string[];
        };
      };
    };

    const external = payload?.tokenPayloadExternal;
    if (!external) {
      return { ok: false, reason: 'empty_integrity_payload' };
    }

    const reqPkg = external.requestDetails?.requestPackageName;
    if (reqPkg !== expectedPkg) {
      return { ok: false, reason: 'package_mismatch', packageName: reqPkg };
    }

    const tsMs = Number(external.requestDetails?.timestampMillis || 0);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 10 * 60 * 1000) {
      return { ok: false, reason: 'stale_integrity_token' };
    }

    const appVerdict = external.appIntegrity?.appRecognitionVerdict || 'UNKNOWN';
    const allowUnrecognized = process.env.SABI_PLAY_INTEGRITY_ALLOW_UNRECOGNIZED === 'true';
    const appOk =
      appVerdict === 'PLAY_RECOGNIZED' ||
      (allowUnrecognized && appVerdict === 'UNRECOGNIZED_VERSION');
    if (!appOk) {
      return { ok: false, reason: 'app_not_recognized', appRecognitionVerdict: appVerdict };
    }

    const deviceVerdicts = Array.isArray(external.deviceIntegrity?.deviceRecognitionVerdict)
      ? external.deviceIntegrity!.deviceRecognitionVerdict!
      : [];
    const deviceOk =
      deviceVerdicts.includes('MEETS_DEVICE_INTEGRITY') ||
      deviceVerdicts.includes('MEETS_STRONG_INTEGRITY') ||
      deviceVerdicts.includes('MEETS_BASIC_INTEGRITY');
    if (!deviceOk) {
      return {
        ok: false,
        reason: 'device_integrity_failed',
        appRecognitionVerdict: appVerdict,
        deviceRecognitionVerdicts: deviceVerdicts,
      };
    }

    return {
      ok: true,
      packageName: reqPkg,
      appRecognitionVerdict: appVerdict,
      deviceRecognitionVerdicts: deviceVerdicts,
    };
  } catch {
    return { ok: false, reason: 'play_integrity_network_error' };
  }
}

function readClientToken(req: Request, headerName: string, bodyField: string): string {
  const fromHeader = req.get(headerName);
  if (typeof fromHeader === 'string' && fromHeader.trim()) return fromHeader.trim();
  const body = req.body as Record<string, unknown> | undefined;
  if (body && typeof body[bodyField] === 'string' && (body[bodyField] as string).trim()) {
    return (body[bodyField] as string).trim();
  }
  return '';
}

function stripBotChallengeFields(req: Request): void {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    delete (req.body as Record<string, unknown>).turnstileToken;
    delete (req.body as Record<string, unknown>).playIntegrityToken;
    delete (req.body as Record<string, unknown>).clientPlatform;
  }
}

/**
 * Middleware enforcing Cloudflare Turnstile (Web) or Google Play Integrity (Android APK)
 * on public credential endpoints without breaking unconfigured dev/unit-test environments.
 */
export const verifyHumanOrAppMiddleware: RequestHandler = async (req, res, next) => {
  const turnstileToken = readClientToken(req, 'x-turnstile-token', 'turnstileToken');
  const integrityToken = readClientToken(req, 'x-play-integrity-token', 'playIntegrityToken');
  const rawPlatform = (
    req.get('x-sabi-platform') ||
    (req.body && typeof (req.body as Record<string, unknown>).clientPlatform === 'string'
      ? String((req.body as Record<string, unknown>).clientPlatform)
      : '')
  )
    .trim()
    .toLowerCase();

  // Keep strict Joi/Zod z.strictObject schemas happy after extracting security metadata.
  stripBotChallengeFields(req);

  const testBypass =
    config.isTest && process.env.SABI_FORCE_BOT_PROTECTION !== 'true';
  if (testBypass) {
    next();
    return;
  }

  const isAndroidClient = rawPlatform === 'android' || Boolean(integrityToken);

  if (isAndroidClient) {
    if (isPlayIntegrityRequired() || (isPlayIntegrityConfigured() && Boolean(integrityToken))) {
      const verdict = await verifyPlayIntegrityToken({ token: integrityToken });
      if (!verdict.ok) {
        res.status(403).json({
          code: 'PLAY_INTEGRITY_FAILED',
          error: 'Could not verify this Android app installation with Google Play Integrity.',
        });
        return;
      }
      next();
      return;
    }

    // Android APK without Play Integrity server credentials configured yet
    next();
    return;
  }

  if (isTurnstileRequired()) {
    const remoteIp =
      (req.headers['cf-connecting-ip'] as string) ||
      req.ip ||
      undefined;
    const verdict = await verifyTurnstileToken({
      token: turnstileToken,
      remoteIp,
    });
    if (!verdict.ok) {
      res.status(403).json({
        code: 'TURNSTILE_VERIFICATION_FAILED',
        error: 'Please complete the human verification check and try again.',
      });
      return;
    }
  }

  next();
};
