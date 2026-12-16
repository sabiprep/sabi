/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Persistent API rate limiting (Stage 6):
 * Uses Supabase `consume_api_rate_limit` RPC (`public.api_rate_limits`) so limits
 * survive serverless cold starts and horizontal instances, with an automatic
 * MemoryStore fallback during offline/unit-test runs or prior to migration.
 */

import { MemoryStore, rateLimit, type ClientRateLimitInfo, type Options, type Store } from 'express-rate-limit';
import { config } from '../config';
import { hasServiceRoleKey, supabaseAdmin } from '../lib/supabaseAdmin';

export class SupabaseRateLimitStore implements Store {
  readonly prefix: string;
  readonly localKeys = false;
  private windowMs = 60_000;
  private readonly fallback = new MemoryStore();

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  init(options: Options): void {
    this.windowMs = Math.max(1000, options.windowMs || 60_000);
    this.fallback.init(options);
  }

  private shouldUsePersistentStore(): boolean {
    if (process.env.SABI_PERSISTENT_RATE_LIMIT === 'false') return false;
    if (config.isTest && process.env.SABI_FORCE_PERSISTENT_RATE_LIMIT !== 'true') return false;
    return hasServiceRoleKey && typeof (supabaseAdmin as any)?.rpc === 'function';
  }

  private bucketKey(key: string): string {
    return `${this.prefix}:${key}`.slice(0, 220);
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    if (!this.shouldUsePersistentStore()) {
      return this.fallback.increment(key);
    }

    const windowSeconds = Math.max(1, Math.ceil(this.windowMs / 1000));
    try {
      const { data, error } = await supabaseAdmin.rpc('consume_api_rate_limit', {
        p_bucket_key: this.bucketKey(key),
        p_window_seconds: windowSeconds,
      });

      const row = Array.isArray(data) ? data[0] : data;
      const totalHits = Number((row as { total_hits?: unknown } | null)?.total_hits);
      const resetRaw = (row as { reset_at?: unknown } | null)?.reset_at;
      const resetTime =
        typeof resetRaw === 'string' && Number.isFinite(Date.parse(resetRaw))
          ? new Date(resetRaw)
          : new Date(Date.now() + this.windowMs);

      if (!error && Number.isFinite(totalHits) && totalHits >= 1) {
        return {
          totalHits,
          resetTime,
        };
      }
    } catch {
      // Fall back seamlessly to MemoryStore when RPC is unavailable
    }

    return this.fallback.increment(key);
  }

  async decrement(key: string): Promise<void> {
    await this.fallback.decrement(key);
  }

  async resetKey(key: string): Promise<void> {
    await this.fallback.resetKey(key);
    if (!this.shouldUsePersistentStore()) return;
    try {
      await supabaseAdmin.from('api_rate_limits').delete().eq('bucket_key', this.bucketKey(key));
    } catch {
      // ignore cleanup failures
    }
  }
}

const sharedOptions = {
  standardHeaders: 'draft-7' as const,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down and try again shortly.' },
};

/** Broad protection for every API route. */
export const globalLimiter = rateLimit({
  ...sharedOptions,
  windowMs: config.rateLimitWindowMs,
  limit: config.rateLimitMax,
  store: new SupabaseRateLimitStore('global'),
});

/** Stricter persistent budget for credential endpoints (register, login, password reset, delete). */
export const authLimiter = rateLimit({
  ...sharedOptions,
  windowMs: 15 * 60 * 1000,
  limit: config.authRateLimitMax,
  store: new SupabaseRateLimitStore('auth'),
});

/** Stricter persistent budget for AI-backed endpoints (cost control). */
export const aiLimiter = rateLimit({
  ...sharedOptions,
  windowMs: config.rateLimitWindowMs,
  limit: config.aiRateLimitMax,
  store: new SupabaseRateLimitStore('ai'),
});
