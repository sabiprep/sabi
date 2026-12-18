import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import type { Session, User } from '@supabase/supabase-js';
import { Navigate, useLocation } from 'react-router-dom';
import {
  completeSupabaseOAuthFromUrl,
  ensureSupabaseConfigured,
  isSupabaseConfigured,
  supabase,
  type SabiCandidateProfile,
} from '../lib/supabase';
import { apiGetJson, apiPostJson } from '../utils/apiClient';
import {
  clearPendingActivitySync,
  flushOfflineActivityQueue,
  hydrateProgressFromServer,
  scheduleBackgroundActivityFlush,
} from '../utils/activitySyncEngine';
import {
  claimDailyLoginXp,
  clearPendingProgressSync,
  saveRealUserProgress,
} from '../utils/userProgressStore';
import {
  buildPracticeAiConfigFromOnboarding,
  savePracticeAiConfig,
  type SabiPracticeAiConfig,
} from '../utils/sabiAiPracticeConfig';
import {
  clearPendingStudyVaultSync,
  flushStudyVaultCloudSync,
  hydrateAssistantSessionsFromServer,
  hydrateStudyVaultFromServer,
} from '../utils/studyVaultSync';
import { hydrateSavedSnapshotsFromServer } from '../utils/questionSnapshotStore';
import { hydrateBillingFromServer } from '../utils/billingClient';
import { resetInMemorySmartPracticeCaches } from '../utils/smartPracticeSession';
import { clearSessionSolutionRecords } from '../utils/sessionSolutionsStore';
import {
  getActiveStorageUserId,
  purgeAccountScopedStorageKeys,
  readScopedItem,
  removeScopedItem,
  setActiveStorageUserId,
  writeScopedItem,
} from '../utils/accountStorage';
import { clearUserAttachmentCache } from '../utils/sabiAttachmentCache';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';
export type ProfileHydrationStatus = 'idle' | 'hydrating' | 'verified' | 'degraded';

export interface SignOutOptions {
  skipCloudFlush?: boolean;
  clearLocalAttachments?: boolean;
  targetUserId?: string | null;
}

export interface AuthContextValue {
  status: AuthStatus;
  profileHydrationStatus: ProfileHydrationStatus;
  profileSyncError: string | null;
  isConfigured: boolean;
  session: Session | null;
  user: User | null;
  profile: SabiCandidateProfile | null;
  onboardingCompleted: boolean;
  refreshProfile: () => Promise<SabiCandidateProfile | null>;
  markOnboardingCompleted: (updatedAnswers?: Record<string, any>, subjects?: string[]) => void;
  signOut: (options?: SignOutOptions) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const ACCOUNT_SCOPED_STORAGE_KEYS = [
  'sabi_active_user_id',
  'sabi_user_signed_in',
  'sabi_user_email',
  'sabi_user_name',
  'sabi_user_phone',
  'sabi_user_state',
  'sabi_unique_id',
  'sabi_auth_provider',
  'sabi_onboarding_completed',
  'sabi_onboarding_v3_answers',
  'sabi_onboarding_v2_answers',
  'sabi_onboarding_v2_10q',
  'sabi_onboarding_wonderland_v3_draft',
  'sabi_onboarding_profile_v1',
  'sabi_onboarding_submission_key',
  'sabi_real_user_progress_v1',
  'sabi_real_progress_v1',
  'sabi_offline_activity_queue_v1',
  'sabi_question_bank_cache_v1',
  'sabi_question_snapshots_v1',
  'sabi_saved_question_ids_v1',
  'sabi_saved_questions_v1',
  'sabi_mistakes_vault_v1',
  'sabi_plan_label',
  'sabi_plan_id',
  'sabi_wonderland_prefs_v1',
  'sabi_session_solutions_v1',
  'sabi_assistant_threads_v1',
  'sabi_assistant_active_thread_v1',
  'sabi_assistant_sessions_v2',
  'sabi_assistant_active_session_v2',
  'sabi_assistant_chat_v1',
  'sabi_assistant_settings_v1',
  'sabi_assistant_topic_memory_v1',
  'sabi_assistant_lang_v1',
  'sabi_ai_prepared_practice_directory_v1',
  'sabi_ai_practice_config_v1',
  'sabi_practice_ai_config_v1',
  'sabi_practice_scope_pref_v1',
  'sabi_practice_selected_subjects_v1',
  'sabi_cbt_last_result_v1',
  'sabi_cbt_mock_history_v1',
  'sabi_cbt_history_v1',
  'sabi_custom_practice_config_v1',
  'sabi_custom_practice_history_v1',
  'sabi_custom_run_history_v1',
  'sabi_diagnostic_baseline_v1',
  'sabi_last_smart_practice_result_v1',
  'sabi_smart_practice_last_result_v1',
  'sabi_smart_practice_active_session_v1',
  'sabi_seen_questions_v1',
  'sabi_reported_questions_v1',
  'sabi_notifications_v1',
  'sabi_quiet_hours_v1',
  'sabi_streak_alerts_v1',
  'sabi_league_last_tier_v1',
  'sabi_league_previous_tier_v1',
  'sabi_remote_league_cache_v1',
  'sabi_learning_boost_cache_v1',
  'sabi_topic_cooldown_v1',
] as const;

/**
 * Purges every account-scoped localStorage entry and pending in-memory caches/timers
 * so signing out or switching accounts on a shared device never leaks the previous student's data.
 */
export function clearUserDeviceCache(extraUserIds?: Array<string | null | undefined>): void {
  clearPendingStudyVaultSync();
  clearPendingProgressSync();
  clearPendingActivitySync();
  resetInMemorySmartPracticeCaches();
  clearSessionSolutionRecords();
  purgeAccountScopedStorageKeys(ACCOUNT_SCOPED_STORAGE_KEYS, extraUserIds);
}

/**
 * Executes the sign-out / post-deletion cleanup sequence safely:
 * - Captures the active user ID before localStorage keys are purged so scoped IndexedDB
 *   attachment cleanup targets the right account instead of falling back to 'guest'.
 * - Skips the Study Vault cloud flush and uses local-only Supabase sign-out when the
 *   account was just deleted server-side (preventing doomed requests and 1.5 s delays).
 */
export async function runSignOutFlow(
  options: SignOutOptions = {},
  deps: {
    currentUserId?: string | null;
    flushStudyVault?: () => Promise<boolean>;
    supabaseSignOut?: (opts?: { scope: 'local' | 'global' }) => Promise<unknown>;
    clearAttachments?: (userId?: string | null) => Promise<void>;
    clearDeviceCache?: (extraUserIds?: Array<string | null | undefined>) => void;
  } = {}
): Promise<void> {
  const rawUserId = options.targetUserId ?? deps.currentUserId ?? getActiveStorageUserId();
  const capturedUserId = typeof rawUserId === 'string' && rawUserId.trim() ? rawUserId.trim() : null;
  const shouldSkipFlush = options.skipCloudFlush === true;
  const flushFn = deps.flushStudyVault ?? flushStudyVaultCloudSync;
  const clearAttachmentsFn = deps.clearAttachments ?? clearUserAttachmentCache;
  const clearDeviceFn = deps.clearDeviceCache ?? clearUserDeviceCache;

  try {
    if (!shouldSkipFlush) {
      await Promise.race([
        flushFn().catch(() => false),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    }
    if (deps.supabaseSignOut) {
      await deps.supabaseSignOut(shouldSkipFlush ? { scope: 'local' } : undefined);
    } else if (isSupabaseConfigured) {
      await (shouldSkipFlush
        ? supabase.auth.signOut({ scope: 'local' })
        : supabase.auth.signOut());
    }
  } catch {
    // Always clear local session state even if network sign-out fails
  }

  if (options.clearLocalAttachments) {
    try {
      await clearAttachmentsFn(capturedUserId);
    } catch {
      // Non-blocking if IndexedDB is unavailable in constrained environments
    }
  }

  clearDeviceFn(capturedUserId ? [capturedUserId] : undefined);
}

/**
 * Hydrates the device's fast local cache from a real, server-verified Supabase profile.
 * If the signed-in user ID differs from the last cached user on this device, clears
 * stale data first to prevent cross-account bleed.
 */
export function applyProfileToDeviceCache(
  profile: SabiCandidateProfile,
  fallbackEmail?: string,
  options?: { verified?: boolean }
): void {
  if (typeof window === 'undefined') return;
  try {
    const isServerVerified = options?.verified !== false;
    const previousUserId = getActiveStorageUserId();
    const switchingAccounts = Boolean(profile.id && previousUserId && previousUserId !== profile.id);
    const freshUnonboardedAccount = Boolean(
      isServerVerified && profile.id && previousUserId !== profile.id && !profile.onboarding_completed
    );

    if (switchingAccounts || freshUnonboardedAccount) {
      clearUserDeviceCache([previousUserId]);
    }

    const email = (profile.email || fallbackEmail || '').trim().toLowerCase();
    if (profile.id) setActiveStorageUserId(profile.id);
    if (email) writeScopedItem('sabi_user_email', email, { mirrorUnscoped: true });
    if (profile.full_name) writeScopedItem('sabi_user_name', profile.full_name, { mirrorUnscoped: true });
    if (profile.phone) writeScopedItem('sabi_user_phone', profile.phone, { mirrorUnscoped: true });
    if (profile.state_of_origin) writeScopedItem('sabi_user_state', profile.state_of_origin, { mirrorUnscoped: true });
    if (profile.sabi_unique_id) writeScopedItem('sabi_unique_id', profile.sabi_unique_id, { mirrorUnscoped: true });
    if (Array.isArray(profile.auth_providers) && profile.auth_providers.length > 0) {
      writeScopedItem('sabi_auth_provider', profile.auth_providers.join(','), { mirrorUnscoped: true });
    }
    writeScopedItem('sabi_user_signed_in', 'true', { mirrorUnscoped: true });

    if (isServerVerified) {
      writeScopedItem(
        'sabi_onboarding_completed',
        profile.onboarding_completed ? 'true' : 'false',
        { mirrorUnscoped: true }
      );
    } else if (profile.onboarding_completed) {
      writeScopedItem('sabi_onboarding_completed', 'true', { mirrorUnscoped: true });
    }

    if (!profile.onboarding_completed) {
      if (!isServerVerified) {
        return;
      }
      // Guarantee a server-verified un-onboarded account starts cleanly without stale onboarding/AI configs
      removeScopedItem('sabi_onboarding_v3_answers', { mirrorUnscoped: true });
      removeScopedItem('sabi_onboarding_v2_answers', { mirrorUnscoped: true });
      removeScopedItem('sabi_onboarding_v2_10q', { mirrorUnscoped: true });
      removeScopedItem('sabi_onboarding_profile_v1', { mirrorUnscoped: true });
      removeScopedItem('sabi_ai_practice_config_v1', { mirrorUnscoped: true });
      if (switchingAccounts) {
        removeScopedItem('sabi_onboarding_wonderland_v3_draft', { mirrorUnscoped: true });
      }
      return;
    }

    if (profile.onboarding_answers && typeof profile.onboarding_answers === 'object') {
      const { live_progress, ai_config, ...onboardingOnly } = profile.onboarding_answers;
      let normalizedOnboarding: Record<string, any> | null = null;
      if (Object.keys(onboardingOnly).length > 0) {
        normalizedOnboarding = {
          ...onboardingOnly,
          ...(Array.isArray(profile.registered_subjects) && profile.registered_subjects.length === 4
            ? { chosenSubjects: profile.registered_subjects }
            : {}),
          ...(profile.full_name ? { fullName: profile.full_name } : {}),
        };
        const serializedOnboarding = JSON.stringify(normalizedOnboarding);
        writeScopedItem('sabi_onboarding_v3_answers', serializedOnboarding, { mirrorUnscoped: true });
        writeScopedItem('sabi_onboarding_v2_answers', serializedOnboarding, { mirrorUnscoped: true });
        writeScopedItem('sabi_onboarding_v2_10q', serializedOnboarding, { mirrorUnscoped: true });
      }

      if (ai_config && typeof ai_config === 'object' && 'focusSubjectCanonical' in ai_config) {
        savePracticeAiConfig(ai_config as SabiPracticeAiConfig);
      } else if (normalizedOnboarding && !readScopedItem('sabi_ai_practice_config_v1')) {
        savePracticeAiConfig(buildPracticeAiConfigFromOnboarding(normalizedOnboarding));
      }

      if (live_progress && typeof live_progress === 'object') {
        saveRealUserProgress(live_progress as any, { skipRemoteSync: true });
      }
    } else if (Array.isArray(profile.registered_subjects) && profile.registered_subjects.length === 4) {
      if (!readScopedItem('sabi_ai_practice_config_v1')) {
        savePracticeAiConfig(
          buildPracticeAiConfigFromOnboarding({
            fullName: profile.full_name,
            chosenSubjects: profile.registered_subjects,
          })
        );
      }
    }
  } catch {
    // Ignore storage quota issues
  }
}

/**
 * Validates an optional `?redirect=` query parameter so post-login navigation can ONLY
 * target safe internal app routes (never external URLs, protocol-relative URLs, or auth loops).
 */
export function sanitizeAuthRedirectPath(raw: string | null | undefined, fallback = '/home'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /^[a-z]+:/i.test(trimmed) ||
    trimmed.startsWith('/auth') ||
    trimmed === '/welcome' ||
    trimmed === '/'
  ) {
    return fallback;
  }
  return trimmed;
}

/**
 * Pure helper to determine whether a route guard should allow, wait, or redirect.
 */
export function resolveProtectedRouteTarget(params: {
  status: AuthStatus;
  onboardingCompleted: boolean;
  requireOnboarding: boolean;
  currentPath: string;
  profileHydrationStatus?: ProfileHydrationStatus;
}): 'loading' | 'degraded' | 'allow' | string {
  if (params.status === 'loading') return 'loading';
  if (params.status !== 'authenticated') {
    const safeRedirect = sanitizeAuthRedirectPath(params.currentPath, '/home');
    return `/auth/sign-in?redirect=${encodeURIComponent(safeRedirect)}`;
  }
  if (!params.onboardingCompleted && params.profileHydrationStatus === 'degraded') {
    return 'degraded';
  }
  if (params.requireOnboarding && !params.onboardingCompleted) {
    if (params.profileHydrationStatus === 'hydrating') {
      return 'loading';
    }
    return '/onboarding/1';
  }
  return 'allow';
}

function deriveDeterministicUniqueId(emailOrId: string): string {
  const normalized = (emailOrId || 'scholar@sabi.ng').trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const absHash = Math.abs(hash);
  const fourDigits = String((absHash % 9000) + 1000);
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const oneLetter = letters[absHash % letters.length];
  return `${fourDigits}${oneLetter}`;
}

function extractUserProviders(user: User): string[] {
  const appMeta = (user.app_metadata || {}) as Record<string, any>;
  const list = Array.isArray(appMeta.providers)
    ? appMeta.providers.filter((p): p is string => typeof p === 'string' && p.length > 0)
    : [];
  const primary = typeof appMeta.provider === 'string' && appMeta.provider ? [appMeta.provider] : [];
  const merged = Array.from(new Set([...list, ...primary]));
  return merged.length > 0 ? merged : ['email'];
}

export function canBootWithOptimisticProfile(userId?: string | null): boolean {
  if (typeof window === 'undefined' || !userId) return false;
  try {
    return (
      getActiveStorageUserId() === userId &&
      readScopedItem('sabi_user_signed_in', { userId, allowUnscopedFallback: true }) === 'true'
    );
  } catch {
    return false;
  }
}

function readCachedOnboardingSnapshot(
  isSameCachedUser: boolean,
  userId?: string | null
): {
  registeredSubjects?: string[];
  onboardingAnswers?: Record<string, any>;
} {
  if (!isSameCachedUser || typeof window === 'undefined') return {};
  try {
    const raw = readScopedItem('sabi_onboarding_v3_answers', {
      userId,
      allowUnscopedFallback: true,
    });
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, any>;
    const registeredSubjects = Array.isArray(parsed?.chosenSubjects)
      ? parsed.chosenSubjects.filter((s): s is string => typeof s === 'string' && s.length > 0)
      : undefined;
    return {
      onboardingAnswers: parsed && typeof parsed === 'object' ? parsed : undefined,
      registeredSubjects:
        registeredSubjects && registeredSubjects.length > 0 ? registeredSubjects : undefined,
    };
  } catch {
    return {};
  }
}

export function buildFallbackProfileFromUser(user: User): SabiCandidateProfile {
  const meta = (user.user_metadata || {}) as Record<string, any>;
  const email = (user.email || '').trim().toLowerCase();
  const isSameCachedUser =
    typeof window !== 'undefined' &&
    Boolean(user.id) &&
    getActiveStorageUserId() === user.id;
  const cachedReadOpts = { userId: user.id, allowUnscopedFallback: true };
  const cachedOnboardingCompleted =
    isSameCachedUser && readScopedItem('sabi_onboarding_completed', cachedReadOpts) === 'true';
  const cachedSnapshot = readCachedOnboardingSnapshot(isSameCachedUser, user.id);
  const metaName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    '';

  return {
    id: user.id,
    email,
    sabi_unique_id:
      (typeof meta.sabi_unique_id === 'string' && meta.sabi_unique_id) ||
      (isSameCachedUser && readScopedItem('sabi_unique_id', cachedReadOpts)) ||
      deriveDeterministicUniqueId(email || user.id),
    full_name:
      metaName ||
      (isSameCachedUser && readScopedItem('sabi_user_name', cachedReadOpts)) ||
      'Candidate',
    phone: typeof meta.phone === 'string' ? meta.phone : '',
    state_of_origin:
      (typeof meta.state_of_origin === 'string' && meta.state_of_origin.trim()) ||
      (isSameCachedUser && readScopedItem('sabi_user_state', cachedReadOpts)) ||
      null,
    auth_providers: extractUserProviders(user),
    onboarding_completed: cachedOnboardingCompleted,
    ...(cachedSnapshot.registeredSubjects
      ? { registered_subjects: cachedSnapshot.registeredSubjects }
      : {}),
    ...(cachedSnapshot.onboardingAnswers
      ? { onboarding_answers: cachedSnapshot.onboardingAnswers }
      : {}),
  };
}

const PROFILE_API_TIMEOUT_MS = 8000;
const PROFILE_API_RETRY_BACKOFF_MS = 600;
const PROFILE_RLS_TIMEOUT_MS = 5000;

type ProfileFetchAttemptOutcome =
  | { kind: 'verified'; profile: SabiCandidateProfile }
  | { kind: 'conflict'; error: string }
  | { kind: 'unauthorized'; error: string }
  | { kind: 'transient'; error: string };

async function fetchProfileMeWithRetry(): Promise<ProfileFetchAttemptOutcome> {
  const maxAttempts = 2;
  let lastError = 'Could not reach SABI servers to verify your profile.';

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const apiRes = await Promise.race([
      apiGetJson<{
        status?: string;
        profile?: SabiCandidateProfile;
        error?: string;
        code?: string;
      }>('/api/profile/me'),
      new Promise<{ ok: false; status: number; data?: undefined }>((resolve) =>
        setTimeout(() => resolve({ ok: false, status: 0 }), PROFILE_API_TIMEOUT_MS)
      ),
    ]);

    if (apiRes.ok && apiRes.data?.profile) {
      return { kind: 'verified', profile: apiRes.data.profile };
    }

    if (apiRes.status === 409) {
      return {
        kind: 'conflict',
        error:
          apiRes.data?.error ||
          'Your sign-in identity and SABI profile need reconciliation. Please contact support.',
      };
    }

    if (apiRes.status === 401 || apiRes.status === 403) {
      return {
        kind: 'unauthorized',
        error: apiRes.data?.error || 'Your session expired. Please sign in again.',
      };
    }

    lastError =
      apiRes.data?.error || 'We could not verify your SABI profile right now. Please try again.';

    if (attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, PROFILE_API_RETRY_BACKOFF_MS * attempt));
    }
  }

  return { kind: 'transient', error: lastError };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(() =>
    isSupabaseConfigured ? 'loading' : 'unauthenticated'
  );
  const [profileHydrationStatus, setProfileHydrationStatus] =
    useState<ProfileHydrationStatus>('idle');
  const [profileSyncError, setProfileSyncError] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<SabiCandidateProfile | null>(null);
  const inflightHydrationRef = useRef<{
    userId: string;
    promise: Promise<SabiCandidateProfile | null>;
  } | null>(null);

  const hydrateProfileForUser = useCallback(
    async (activeUser: User): Promise<SabiCandidateProfile | null> => {
      if (inflightHydrationRef.current?.userId === activeUser.id) {
        return inflightHydrationRef.current.promise;
      }

      const task = (async (): Promise<SabiCandidateProfile | null> => {
        setProfileHydrationStatus((prev) =>
          prev === 'verified' &&
          typeof window !== 'undefined' &&
          getActiveStorageUserId() === activeUser.id
            ? 'verified'
            : 'hydrating'
        );
        setProfileSyncError(null);

        try {
          // 1. Authoritative Express API with bounded retry + backoff
          const apiOutcome = await fetchProfileMeWithRetry();
          const hydrateCloudWorkspaces = () => {
            void hydrateProgressFromServer();
            void hydrateStudyVaultFromServer();
            void hydrateAssistantSessionsFromServer();
            void hydrateSavedSnapshotsFromServer().catch(() => {});
            void hydrateBillingFromServer();
          };

          if (apiOutcome.kind === 'verified') {
            applyProfileToDeviceCache(apiOutcome.profile, activeUser.email, { verified: true });
            setProfile(apiOutcome.profile);
            setProfileHydrationStatus('verified');
            setProfileSyncError(null);
            hydrateCloudWorkspaces();
            return apiOutcome.profile;
          }

          if (apiOutcome.kind === 'conflict') {
            setProfileHydrationStatus('degraded');
            setProfileSyncError(apiOutcome.error);
            return null;
          }

          if (apiOutcome.kind === 'unauthorized') {
            setProfileHydrationStatus('degraded');
            setProfileSyncError(apiOutcome.error);
            return null;
          }

          // 2. Direct RLS-protected fallback strictly scoped to auth.uid() = activeUser.id
          const selectCols =
            'id, email, sabi_unique_id, full_name, phone, state_of_origin, auth_providers, onboarding_completed, onboarding_answers, registered_subjects, target_score, updated_at';
          const rlsRes = await Promise.race([
            supabase
              .from('profiles')
              .select(selectCols)
              .eq('id', activeUser.id)
              .maybeSingle(),
            new Promise<{ data: null; error: { message: string } }>((resolve) =>
              setTimeout(
                () => resolve({ data: null, error: { message: 'Profile lookup timed out.' } }),
                PROFILE_RLS_TIMEOUT_MS
              )
            ),
          ]);

          const directProfile = rlsRes?.data;
          if (directProfile && directProfile.id === activeUser.id) {
            const providers = Array.from(
              new Set([
                ...(Array.isArray(directProfile.auth_providers) ? directProfile.auth_providers : []),
                ...extractUserProviders(activeUser),
              ])
            );
            const typedProfile: SabiCandidateProfile = {
              ...(directProfile as SabiCandidateProfile),
              auth_providers: providers,
            };
            applyProfileToDeviceCache(typedProfile, activeUser.email, { verified: true });
            setProfile(typedProfile);
            setProfileHydrationStatus('verified');
            setProfileSyncError(null);
            hydrateCloudWorkspaces();
            return typedProfile;
          }

          // 3. Both API and direct RLS failed transiently: NEVER fabricate onboarding_completed=false
          //    for a returning user whose cache was wiped on logout.
          if (canBootWithOptimisticProfile(activeUser.id)) {
            const optimistic = buildFallbackProfileFromUser(activeUser);
            setProfile((prev) => (prev?.id === activeUser.id ? prev : optimistic));
            if (optimistic.onboarding_completed) {
              setProfileHydrationStatus('verified');
              setProfileSyncError(null);
              hydrateCloudWorkspaces();
              return optimistic;
            }
          }

          setProfileHydrationStatus('degraded');
          setProfileSyncError(apiOutcome.error);
          return null;
        } catch {
          if (canBootWithOptimisticProfile(activeUser.id)) {
            const optimistic = buildFallbackProfileFromUser(activeUser);
            setProfile((prev) => (prev?.id === activeUser.id ? prev : optimistic));
            if (optimistic.onboarding_completed) {
              setProfileHydrationStatus('verified');
              setProfileSyncError(null);
              return optimistic;
            }
          }
          setProfileHydrationStatus('degraded');
          setProfileSyncError(
            'We could not verify your SABI profile right now. Check your internet connection and tap Retry.'
          );
          return null;
        } finally {
          if (inflightHydrationRef.current?.userId === activeUser.id) {
            inflightHydrationRef.current = null;
          }
        }
      })();

      inflightHydrationRef.current = { userId: activeUser.id, promise: task };
      return task;
    },
    []
  );

  const refreshProfile = useCallback(async (): Promise<SabiCandidateProfile | null> => {
    if (!isSupabaseConfigured) {
      setSession(null);
      setUser(null);
      setProfile(null);
      setProfileHydrationStatus('idle');
      setProfileSyncError(null);
      setStatus('unauthenticated');
      return null;
    }

    const { data } = await supabase.auth.getSession();
    const activeSession = data?.session ?? null;
    if (!activeSession?.user) {
      setSession(null);
      setUser(null);
      setProfile(null);
      setProfileHydrationStatus('idle');
      setProfileSyncError(null);
      setStatus('unauthenticated');
      return null;
    }

    setSession(activeSession);
    setUser(activeSession.user);
    const hydrated = await hydrateProfileForUser(activeSession.user);
    setStatus('authenticated');
    return hydrated;
  }, [hydrateProfileForUser]);

  const markOnboardingCompleted = useCallback(
    (updatedAnswers?: Record<string, any>, subjects?: string[]) => {
      if (typeof window !== 'undefined') {
        writeScopedItem('sabi_onboarding_completed', 'true', { mirrorUnscoped: true });
      }
      setProfileHydrationStatus('verified');
      setProfileSyncError(null);
      setProfile((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          onboarding_completed: true,
          ...(updatedAnswers
            ? { onboarding_answers: { ...(prev.onboarding_answers || {}), ...updatedAnswers } }
            : {}),
          ...(subjects ? { registered_subjects: subjects } : {}),
        };
      });
    },
    []
  );

  const signOut = useCallback(
    async (options?: SignOutOptions) => {
      inflightHydrationRef.current = null;
      await runSignOutFlow(options, {
        currentUserId: user?.id ?? profile?.id ?? null,
      });
      setSession(null);
      setUser(null);
      setProfile(null);
      setProfileHydrationStatus('idle');
      setProfileSyncError(null);
      setStatus('unauthenticated');
    },
    [user?.id, profile?.id]
  );

  useEffect(() => {
    let cancelled = false;
    let authSubscription: { subscription: { unsubscribe: () => void } } | null = null;

    const handleIncomingNativeUrl = async (rawIncomingUrl?: string | null) => {
      if (cancelled || !rawIncomingUrl) return;
      const incomingUrl = String(rawIncomingUrl);
      if (
        incomingUrl.includes('auth/callback') ||
        incomingUrl.includes('auth/verify') ||
        incomingUrl.includes('access_token=') ||
        incomingUrl.includes('code=')
      ) {
        setStatus('loading');
        await ensureSupabaseConfigured();
        const outcome = await completeSupabaseOAuthFromUrl(incomingUrl);
        if (outcome.ok) {
          const { data } = await supabase.auth.getSession();
          if (data?.session?.user) {
            await apiPostJson('/api/auth/verify', {
              email: data.session.user.email,
            }).catch(() => null);
            setSession(data.session);
            setUser(data.session.user);
            await hydrateProfileForUser(data.session.user);
            if (!cancelled) setStatus('authenticated');
            return;
          }
        }
        if (!cancelled) {
          await refreshProfile();
        }
        return;
      }

      // Handle question share deep link: sabi://q/<questionId>
      const questionMatch = incomingUrl.match(/sabi:\/\/q\/([^/?#]+)/i);
      if (questionMatch?.[1] && typeof window !== 'undefined') {
        const targetPath = `/q/${questionMatch[1]}`;
        if (window.location.pathname !== targetPath) {
          window.history.pushState({}, '', targetPath);
          window.dispatchEvent(new PopStateEvent('popstate'));
        }
      }
    };

    const bootstrapSession = async () => {
      try {
        const ready = await ensureSupabaseConfigured();
        if (cancelled) return;
        if (!ready) {
          setStatus('unauthenticated');
          return;
        }

        const sub = supabase.auth.onAuthStateChange((event, nextSession) => {
          if (cancelled) return;
          if (event === 'SIGNED_OUT' || !nextSession?.user) {
            if (event === 'SIGNED_OUT') {
              clearUserDeviceCache();
            }
            inflightHydrationRef.current = null;
            setSession(null);
            setUser(null);
            setProfile(null);
            setProfileHydrationStatus('idle');
            setProfileSyncError(null);
            setStatus('unauthenticated');
            return;
          }

          setSession(nextSession);
          setUser(nextSession.user);
          if (canBootWithOptimisticProfile(nextSession.user.id)) {
            const optimistic = buildFallbackProfileFromUser(nextSession.user);
            setProfile((prev) => (prev?.id === nextSession.user.id ? prev : optimistic));
            if (optimistic.onboarding_completed) {
              setProfileHydrationStatus('verified');
            } else {
              setProfileHydrationStatus('hydrating');
            }
            setStatus('authenticated');
            void hydrateProfileForUser(nextSession.user);
            return;
          }

          // Fresh session on device (e.g. post-logout re-login): hold route guards in
          // 'hydrating' until server verifies onboarding_completed so returning users
          // are never flashed or redirected to /onboarding/1.
          setProfileHydrationStatus('hydrating');
          void (async () => {
            await hydrateProfileForUser(nextSession.user);
            if (!cancelled) {
              setStatus('authenticated');
            }
          })();
        });
        authSubscription = sub.data;

        const { data } = await supabase.auth.getSession();
        if (cancelled) return;
        const activeSession = data?.session ?? null;
        if (activeSession?.user) {
          setSession(activeSession);
          setUser(activeSession.user);
          if (canBootWithOptimisticProfile(activeSession.user.id)) {
            const optimistic = buildFallbackProfileFromUser(activeSession.user);
            setProfile(optimistic);
            if (optimistic.onboarding_completed) {
              setProfileHydrationStatus('verified');
            } else {
              setProfileHydrationStatus('hydrating');
            }
            setStatus('authenticated');
            void hydrateProfileForUser(activeSession.user);
          } else {
            setProfileHydrationStatus('hydrating');
            await hydrateProfileForUser(activeSession.user);
            if (!cancelled) setStatus('authenticated');
          }
        } else {
          setSession(null);
          setUser(null);
          setProfile(null);
          setProfileHydrationStatus('idle');
          setProfileSyncError(null);
          setStatus('unauthenticated');
        }
      } catch {
        if (!cancelled) {
          setSession(null);
          setUser(null);
          setProfile(null);
          setProfileHydrationStatus('idle');
          setProfileSyncError(null);
          setStatus('unauthenticated');
        }
      }
    };

    void bootstrapSession();

    // Native Capacitor Android deep-link listener for Google OAuth (`sabi://auth/callback`)
    // Supports BOTH warm app resume (`appUrlOpen`) and cold Activity recreation (`getLaunchUrl`).
    let removeAppUrlListener: (() => void) | null = null;
    if (
      typeof window !== 'undefined' &&
      typeof Capacitor !== 'undefined' &&
      typeof Capacitor.isNativePlatform === 'function' &&
      Capacitor.isNativePlatform()
    ) {
      if (typeof CapApp.getLaunchUrl === 'function') {
        void CapApp.getLaunchUrl()
          .then((launch) => {
            if (launch?.url) {
              void handleIncomingNativeUrl(launch.url);
            }
          })
          .catch(() => {});
      }

      void CapApp.addListener('appUrlOpen', async (event) => {
        await handleIncomingNativeUrl(event?.url);
      })
        .then((handle) => {
          removeAppUrlListener = () => {
            void handle.remove();
          };
        })
        .catch(() => {
          // Ignore if App plugin is unavailable in test runner
        });
    }

    return () => {
      cancelled = true;
      authSubscription?.subscription?.unsubscribe();
      if (removeAppUrlListener) {
        removeAppUrlListener();
      }
    };
  }, [hydrateProfileForUser, refreshProfile]);

  // Stage 3 & 4: Claim +10 XP daily login reward once per WAT day and flush offline activity events
  useEffect(() => {
    if (status !== 'authenticated' || typeof window === 'undefined') return;
    if (user?.id) {
      claimDailyLoginXp();
    }

    const handleQueued = () => {
      scheduleBackgroundActivityFlush();
    };
    const handleOnline = () => {
      void hydrateProgressFromServer();
      if (profileHydrationStatus === 'degraded') {
        void refreshProfile();
      }
    };
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void flushOfflineActivityQueue();
      }
    };

    window.addEventListener('sabi-activity-queued', handleQueued);
    window.addEventListener('online', handleOnline);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      window.removeEventListener('sabi-activity-queued', handleQueued);
      window.removeEventListener('online', handleOnline);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, [status, user?.id, profileHydrationStatus, refreshProfile]);

  const onboardingCompleted = useMemo(() => {
    if (profile) return Boolean(profile.onboarding_completed);
    if (typeof window !== 'undefined' && user?.id) {
      return (
        getActiveStorageUserId() === user.id &&
        readScopedItem('sabi_onboarding_completed') === 'true'
      );
    }
    return false;
  }, [profile, user?.id]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      profileHydrationStatus,
      profileSyncError,
      isConfigured: isSupabaseConfigured,
      session,
      user,
      profile,
      onboardingCompleted,
      refreshProfile,
      markOnboardingCompleted,
      signOut,
    }),
    [
      status,
      profileHydrationStatus,
      profileSyncError,
      session,
      user,
      profile,
      onboardingCompleted,
      refreshProfile,
      markOnboardingCompleted,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return ctx;
}

function SabiAuthLoadingScreen() {
  return (
    <div
      className="min-h-[100dvh] w-full flex flex-col items-center justify-center px-6 text-center select-none"
      style={{
        fontFamily: "'Plus Jakarta Sans', sans-serif",
        background: 'linear-gradient(180deg, #FFEC2E 0%, #FFE61E 60%, #FFE014 100%)',
      }}
    >
      <div
        className="w-16 h-16 rounded-[22px] bg-[#6C19E5] text-[#FFE824] flex items-center justify-center font-extrabold text-[26px] animate-bounce mb-4"
        style={{
          fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
          boxShadow: '0 5px 0 #46099E',
        }}
      >
        S
      </div>
      <div
        className="text-[20px] font-bold text-[#260559] tracking-wide"
        style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
      >
        Syncing your SABI account...
      </div>
      <p className="mt-1 text-[13.5px] font-semibold text-[#463266]">
        Loading your JAMB profile and study progress.
      </p>
    </div>
  );
}

function SabiProfileReconnectScreen() {
  const { profileSyncError, refreshProfile, signOut } = useAuth();
  const [retrying, setRetrying] = useState(false);

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await refreshProfile();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div
      className="min-h-[100dvh] w-full flex flex-col items-center justify-center px-5 text-center select-none"
      style={{
        fontFamily: "'Plus Jakarta Sans', sans-serif",
        background: 'linear-gradient(180deg, #FFEC2E 0%, #FFE61E 60%, #FFE014 100%)',
      }}
    >
      <div
        className="w-full max-w-[420px] rounded-[26px] bg-white p-6 space-y-4"
        style={{ boxShadow: '0 6px 0 #E2C700' }}
      >
        <div
          className="w-14 h-14 mx-auto rounded-[18px] bg-[#6C19E5] text-[#FFE824] flex items-center justify-center font-extrabold text-[24px]"
          style={{
            fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
            boxShadow: '0 4px 0 #46099E',
          }}
        >
          S
        </div>
        <h1
          className="text-[22px] font-bold text-[#260559] leading-snug"
          style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
        >
          Reconnecting your profile...
        </h1>
        <p className="text-[13.5px] font-semibold text-[#5A467A] leading-relaxed">
          {profileSyncError ||
            'We could not verify your SABI profile yet. Your account and progress are safe — check your connection and tap retry.'}
        </p>
        <div className="flex flex-col gap-2.5 pt-1">
          <button
            type="button"
            disabled={retrying}
            onClick={() => void handleRetry()}
            className="w-full py-3.5 rounded-[16px] bg-[#6C19E5] hover:brightness-105 disabled:opacity-60 text-white font-extrabold text-[15px] uppercase tracking-wide cursor-pointer"
            style={{
              fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
              boxShadow: '0 4px 0 #46099E',
            }}
          >
            {retrying ? 'Reconnecting...' : 'Retry Sync'}
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full py-3 rounded-[16px] bg-[#F3EEFD] hover:bg-[#E7DCFA] text-[#260559] font-extrabold text-[13.5px] cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Protects all authenticated candidate screens. Redirects unauthenticated visitors
 * cleanly to `/auth/sign-in?redirect=<intended-path>` and optionally enforces
 * onboarding completion before entering the study dashboard.
 */
export function RequireAuthRoute({
  children,
  requireOnboarding = true,
}: {
  children: React.ReactElement;
  requireOnboarding?: boolean;
}) {
  const { status, onboardingCompleted, profileHydrationStatus } = useAuth();
  const location = useLocation();
  const currentPath = `${location.pathname}${location.search}`;
  const decision = resolveProtectedRouteTarget({
    status,
    onboardingCompleted,
    requireOnboarding,
    currentPath,
    profileHydrationStatus,
  });

  if (decision === 'loading') {
    return <SabiAuthLoadingScreen />;
  }
  if (decision === 'degraded') {
    return <SabiProfileReconnectScreen />;
  }
  if (decision !== 'allow') {
    return <Navigate to={decision} replace />;
  }
  return children;
}

/**
 * Wraps public-only entry screens (`/welcome`, `/auth/sign-in`, `/auth/sign-up`) so
 * already signed-in candidates skip straight into their real dashboard or onboarding.
 */
export function PublicOnlyAuthRoute({ children }: { children: React.ReactElement }) {
  const { status, onboardingCompleted, profileHydrationStatus } = useAuth();

  if (status === 'loading') {
    return <SabiAuthLoadingScreen />;
  }
  if (status === 'authenticated') {
    if (!onboardingCompleted && profileHydrationStatus === 'hydrating') {
      return <SabiAuthLoadingScreen />;
    }
    if (!onboardingCompleted && profileHydrationStatus === 'degraded') {
      return <SabiProfileReconnectScreen />;
    }
    return <Navigate to={onboardingCompleted ? '/home' : '/onboarding/1'} replace />;
  }
  return children;
}
