import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JAMB_SUBJECTS } from '../../shared/jamb';
import {
  ONBOARDING_QUESTIONS,
  SUBJECTS_POOL,
  WONDERLAND_ONBOARDING_SUBJECTS,
} from '../data/onboardingQuestions';
import { CURATED_STARTER_QUESTIONS, getShortSubjectLabel } from '../data/curatedStarterQuestions';
import { ALL_JAMB_SUBJECTS, BANK_BACKED_JAMB_SUBJECTS } from './cbtAndCustomEngine';
import {
  SUBJECT_TOPICS_CATALOG,
  buildPracticeAiConfigFromOnboarding,
  getDynamicTroubleTopicsForWeakSubjects,
  getTopicsForSubject,
} from './sabiAiPracticeConfig';
import { CANONICAL_TOPIC_DEFINITIONS, resolveCanonicalTopic } from './topicAliasMapper';
import { toSubjectSlug } from './questionFingerprinting';
import {
  ACCOUNT_SCOPED_STORAGE_KEYS,
  applyProfileToDeviceCache,
  clearUserDeviceCache,
} from '../context/AuthContext';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Phase E — 23 Official JAMB Subjects, Full Topic Catalog Sync, Q8 Fix & Account Cache Hygiene', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', {
      localStorage: storage,
      location: { origin: 'https://sabi.example.ng' },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('syncs all 23 official JAMB subjects across Onboarding, Subjects Pool, Custom Hub, Slugs, Short Labels & Curated Starters', () => {
    const canonicalNames = JAMB_SUBJECTS.map((s) => s.name);
    expect(canonicalNames).toHaveLength(23);
    expect(BANK_BACKED_JAMB_SUBJECTS).toHaveLength(14);
    expect(ALL_JAMB_SUBJECTS).toHaveLength(23);
    expect(WONDERLAND_ONBOARDING_SUBJECTS).toHaveLength(23);
    expect(SUBJECTS_POOL).toHaveLength(23);

    const onboardingCanonicalSet = new Set(WONDERLAND_ONBOARDING_SUBJECTS.map((s) => s.canonicalName));
    const starterSubjectSet = new Set(CURATED_STARTER_QUESTIONS.map((q) => q.subjectCanonical));

    for (const subj of canonicalNames) {
      expect(ALL_JAMB_SUBJECTS).toContain(subj);
      expect(onboardingCanonicalSet.has(subj)).toBe(true);
      expect(starterSubjectSet.has(subj)).toBe(true);
      expect(getShortSubjectLabel(subj).length).toBeGreaterThan(0);
      expect(toSubjectSlug(subj).length).toBeGreaterThan(0);
      expect(SUBJECT_TOPICS_CATALOG[subj]?.length).toBeGreaterThanOrEqual(5);
    }

    // English Language remains first and locked for UTME registration rules
    expect(WONDERLAND_ONBOARDING_SUBJECTS[0]).toMatchObject({
      canonicalName: 'English Language',
      locked: true,
    });
  });

  it('keeps full topic parity across SUBJECT_TOPICS_CATALOG, CANONICAL_TOPIC_DEFINITIONS, and Onboarding Step 7 weak-topic groups', () => {
    for (const subj of JAMB_SUBJECTS) {
      const topics = getTopicsForSubject(subj.name);
      expect(topics.length).toBeGreaterThanOrEqual(5);
      expect(topics).not.toContain('Core Foundations');

      const slug = toSubjectSlug(subj.name);
      const canonicalDefs = CANONICAL_TOPIC_DEFINITIONS[slug];
      expect(Array.isArray(canonicalDefs)).toBe(true);
      expect(canonicalDefs.length).toBeGreaterThanOrEqual(5);

      const definedTopicNames = new Set(canonicalDefs.map((d) => d.canonicalTopic));
      for (const t of topics) {
        expect(definedTopicNames.has(t)).toBe(true);
      }

      for (const alias of subj.aliases) {
        expect(getTopicsForSubject(alias)).toEqual(topics);
      }
    }

    // Bank-synced extra topics resolve cleanly (Mathematics has Geometry, Sequences, Matrices; History works in Step 7)
    expect(getTopicsForSubject('Mathematics')).toContain('Geometry & Mensuration');
    expect(getTopicsForSubject('Mathematics')).toContain('Sequences & Series');
    expect(getTopicsForSubject('Mathematics')).toContain('Matrices & Vectors');
    expect(resolveCanonicalTopic('Mathematics', 'Determinants')).toBe('Matrices & Vectors');
    expect(resolveCanonicalTopic('History', 'Oyo Empire')).toBe('Pre-Colonial Nigerian History');

    const weakTopicGroups = getDynamicTroubleTopicsForWeakSubjects(
      ['History', 'French', 'Mathematics'],
      ['English Language', 'History', 'French', 'Mathematics']
    );
    expect(weakTopicGroups.map((g) => g.subjectCanonical)).toEqual([
      'History',
      'French',
      'Mathematics',
    ]);
    expect(weakTopicGroups[0].topics).toContain('Pre-Colonial Nigerian History');
    expect(weakTopicGroups[1].topics).toContain('French Grammar, Tenses & Agreement');
  });

  it('fixes Onboarding Q8 studyStyle options so every choice directly answers study approach', () => {
    const q8 = ONBOARDING_QUESTIONS.find((q) => q.id === 8 && q.key === 'studyStyle');
    expect(q8).toBeDefined();
    expect(q8?.question).toBe('How do you prefer to study?');
    expect(q8?.options).toHaveLength(3);
    expect(q8?.options?.join(' ')).not.toMatch(/difficult to study/i);
    expect(q8?.options).toEqual([
      'I prefer a structured study plan',
      'I prefer short, focused daily bursts',
      'I prefer to study flexibly at my own pace',
    ]);

    const burstConfig = buildPracticeAiConfigFromOnboarding({
      chosenSubjects: ['English Language', 'History', 'Government', 'Literature-in-English'],
      prioritySubjects: ['History'],
      studyStyle: 'I prefer short, focused daily bursts',
    });
    expect(burstConfig.concentrationMode).toBe('blitz_heavy');
    expect(burstConfig.focusSubjectCanonical).toBe('History');
  });

  it('includes v2 assistant threads and all account-scoped storage keys in ACCOUNT_SCOPED_STORAGE_KEYS and wipes them on account switch or sign-out', () => {
    const keySet = new Set<string>(ACCOUNT_SCOPED_STORAGE_KEYS);
    const criticalV2Keys = [
      'sabi_assistant_sessions_v2',
      'sabi_assistant_active_session_v2',
      'sabi_assistant_chat_v1',
      'sabi_assistant_settings_v1',
      'sabi_assistant_topic_memory_v1',
      'sabi_assistant_lang_v1',
      'sabi_ai_prepared_practice_directory_v1',
      'sabi_practice_selected_subjects_v1',
      'sabi_remote_league_cache_v1',
      'sabi_reported_questions_v1',
      'sabi_cbt_history_v1',
      'sabi_custom_run_history_v1',
      'sabi_quiet_hours_v1',
      'sabi_streak_alerts_v1',
    ];

    for (const k of criticalV2Keys) {
      expect(keySet.has(k)).toBe(true);
    }

    // Seed account A caches including v2 assistant sessions & league cache
    applyProfileToDeviceCache({
      id: 'user-A',
      sabi_unique_id: 'SABI-TEST-A',
      email: 'a@sabi.ng',
      full_name: 'Student A',
      phone: '+2348000000001',
      state_of_origin: 'Lagos',
      auth_providers: ['email'],
      onboarding_completed: true,
    });
    for (const k of criticalV2Keys) {
      localStorage.setItem(k, JSON.stringify({ owner: 'user-A' }));
    }

    // Switching to User B on same device wipes all v1 + v2 account caches cleanly
    applyProfileToDeviceCache({
      id: 'user-B',
      sabi_unique_id: 'SABI-TEST-B',
      email: 'b@sabi.ng',
      full_name: 'Student B',
      phone: '+2348000000002',
      state_of_origin: 'Abuja',
      auth_providers: ['email'],
      onboarding_completed: false,
    });
    for (const k of criticalV2Keys) {
      expect(localStorage.getItem(k)).toBeNull();
    }

    // Re-populate and verify clearUserDeviceCache() also removes all of them
    for (const k of criticalV2Keys) {
      localStorage.setItem(k, JSON.stringify({ owner: 'user-B' }));
    }
    clearUserDeviceCache();
    for (const k of criticalV2Keys) {
      expect(localStorage.getItem(k)).toBeNull();
    }
  });
});
