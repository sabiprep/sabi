import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT_SCOPED_STORAGE_KEYS,
  applyProfileToDeviceCache,
  resolveProtectedRouteTarget,
} from '../context/AuthContext';
import {
  buildPracticeAiConfigFromOnboarding,
  initializeAiPracticeConfigFromOnboarding,
  loadPracticeAiConfig,
  type OnboardingAiSeed,
} from './sabiAiPracticeConfig';
import { getWonderlandDashboardState } from './wonderlandStudentState';
import { onboardingSchema } from '../../server/validation/schemas';

function createMockStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
  };
}

describe('Stage C — New User Flow (Auth Guard -> Automatic Onboarding -> SABI AI Config Engine)', () => {
  beforeEach(() => {
    const storage = createMockStorage();
    Object.defineProperty(globalThis, 'window', {
      value: {
        location: { origin: 'https://sabi-tan.vercel.app', hostname: 'sabi-tan.vercel.app' },
        dispatchEvent: vi.fn(),
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
    });
  });

  it('automatically funnels authenticated un-onboarded users straight to /onboarding/1', () => {
    expect(
      resolveProtectedRouteTarget({
        status: 'authenticated',
        onboardingCompleted: false,
        requireOnboarding: true,
        currentPath: '/home',
      })
    ).toBe('/onboarding/1');

    expect(
      resolveProtectedRouteTarget({
        status: 'authenticated',
        onboardingCompleted: false,
        requireOnboarding: true,
        currentPath: '/practice',
      })
    ).toBe('/onboarding/1');

    expect(
      resolveProtectedRouteTarget({
        status: 'authenticated',
        onboardingCompleted: false,
        requireOnboarding: false,
        currentPath: '/onboarding/1',
      })
    ).toBe('allow');

    expect(
      resolveProtectedRouteTarget({
        status: 'authenticated',
        onboardingCompleted: true,
        requireOnboarding: true,
        currentPath: '/home',
      })
    ).toBe('allow');
  });

  it('includes active AI config, seen memory, and league tier keys in ACCOUNT_SCOPED_STORAGE_KEYS and prevents bleed', () => {
    expect(ACCOUNT_SCOPED_STORAGE_KEYS).toContain('sabi_ai_practice_config_v1');
    expect(ACCOUNT_SCOPED_STORAGE_KEYS).toContain('sabi_league_last_tier_v1');
    expect(ACCOUNT_SCOPED_STORAGE_KEYS).toContain('sabi_seen_questions_v1');
    expect(ACCOUNT_SCOPED_STORAGE_KEYS).toContain('sabi_practice_scope_pref_v1');

    // Simulate previous user data or orphan guest cache on shared browser/APK
    localStorage.setItem('sabi_active_user_id', 'user-prev');
    localStorage.setItem('sabi_ai_practice_config_v1', JSON.stringify({ focusSubjectCanonical: 'Biology' }));
    localStorage.setItem('sabi_league_last_tier_v1', 'gold');
    localStorage.setItem('sabi_seen_questions_v1', JSON.stringify({ q1: 1 }));
    localStorage.setItem('sabi_onboarding_v3_answers', JSON.stringify({ prioritySubject: 'Biology' }));
    localStorage.setItem('sabi_onboarding_wonderland_v3_draft', JSON.stringify({ prioritySubject: 'Biology' }));

    // Fresh user signs up / signs in on same device
    applyProfileToDeviceCache({
      id: 'user-fresh',
      email: 'tunde@sabi.ng',
      sabi_unique_id: '7391M',
      full_name: 'Tunde Bakare',
      phone: '+2348099999999',
      state_of_origin: 'Oyo',
      auth_providers: ['email'],
      onboarding_completed: false,
    });

    expect(localStorage.getItem('sabi_active_user_id')).toBe('user-fresh');
    expect(localStorage.getItem('sabi_onboarding_completed')).toBe('false');
    expect(localStorage.getItem('sabi_ai_practice_config_v1')).toBeNull();
    expect(localStorage.getItem('sabi_league_last_tier_v1')).toBeNull();
    expect(localStorage.getItem('sabi_seen_questions_v1')).toBeNull();
    expect(localStorage.getItem('sabi_onboarding_v3_answers')).toBeNull();
    expect(localStorage.getItem('sabi_onboarding_wonderland_v3_draft')).toBeNull();
  });

  it('maps 10-step onboarding answers into SabiPracticeAiConfig & SabiAiBlueprint and drives Dashboard state', async () => {
    const onboardingAnswers: OnboardingAiSeed = {
      fullName: 'Chinedu Okafor',
      chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
      currentClass: 'Senior Secondary 3 (SS3)',
      attempts: '0',
      targetCourse: 'Chemical Engineering',
      targetUniversity: 'UNILAG',
      subjectConfidence: {
        'English Language': 4,
        Mathematics: 3,
        Physics: 2,
        Chemistry: 1,
      },
      prioritySubject: 'Chemistry',
      struggleType: 'I run out of time',
      troubleTopic: 'Organic Chemistry & Alkanes',
      studyStyle: 'I prefer a structured study plan',
      dailyStudyHours: '2–3 hours',
      explanationPreference: 'Brief and straight to the point',
    };

    const built = buildPracticeAiConfigFromOnboarding(onboardingAnswers);
    expect(built.focusSubjectCanonical).toBe('Chemistry');
    expect(built.focusTopics[0]).toBe('Organic Chemistry & Alkanes');
    expect(built.subjectLevels).toEqual({
      'English Language': 'light',
      Mathematics: 'balanced',
      Physics: 'deep',
      Chemistry: 'sprint',
    });
    expect(built.concentrationMode).toBe('cbt_readiness');
    expect(built.difficultyPosture).toBe('confidence');
    expect(built.explanationStyle).toBe('brief');
    expect(built.dailyMinutes).toBe(60);
    expect(built.customInstructions).toContain('Chemical Engineering');
    expect(built.customInstructions).toContain('UNILAG');
    expect(built.blueprint?.dailyXpGoal).toBe(60);
    expect(built.blueprint?.recommendedSubjectCanonical).toBe('Chemistry');
    expect(built.blueprint?.recommendedTopic).toBe('Organic Chemistry & Alkanes');

    // Simulate offline / unauthenticated AI endpoint during initialization
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Offline during onboarding'));

    try {
      const initialized = await initializeAiPracticeConfigFromOnboarding(onboardingAnswers);
      expect(initialized.blueprint?.source).toBe('sabi-ai-engine');
    } finally {
      fetchSpy.mockRestore();
    }

    localStorage.setItem('sabi_onboarding_v3_answers', JSON.stringify(onboardingAnswers));
    localStorage.setItem('sabi_user_name', 'Chinedu Okafor');

    const loaded = loadPracticeAiConfig(onboardingAnswers.chosenSubjects!);
    expect(loaded.blueprint?.recommendedSubjectCanonical).toBe('Chemistry');
    expect(loaded.explanationStyle).toBe('brief');

    const dashboard = getWonderlandDashboardState();
    expect(dashboard.firstName).toBe('Chinedu');
    expect(dashboard.recommendedSubjectCanonical).toBe('Chemistry');
    expect(dashboard.recommendedTopic).toBe('Organic Chemistry & Alkanes');
    expect(dashboard.dailyGoalTarget).toBe(60);
    expect(dashboard.recommendedEvidence).toContain('structured by SABI AI');

    // Verify full onboarding payload including ai_config passes backend v3 Zod schema
    const schemaCheck = onboardingSchema.safeParse({
      questionSetVersion: 'v3',
      submissionKey: '550e8400-e29b-41d4-a716-446655440000',
      registeredSubjects: onboardingAnswers.chosenSubjects,
      onboardingAnswers: {
        ...onboardingAnswers,
        ai_config: built,
      },
    });
    expect(schemaCheck.success).toBe(true);
  });

  it('rehydrates SABI AI config automatically when an onboarded user signs in on a new device', () => {
    applyProfileToDeviceCache({
      id: 'user-returning',
      email: 'zainab@sabi.ng',
      sabi_unique_id: '2468Z',
      full_name: 'Zainab Bello',
      phone: '+2348033333333',
      state_of_origin: 'Kaduna',
      auth_providers: ['google'],
      onboarding_completed: true,
      registered_subjects: ['English Language', 'Biology', 'Chemistry', 'Physics'],
      onboarding_answers: {
        fullName: 'Zainab Bello',
        chosenSubjects: ['English Language', 'Biology', 'Chemistry', 'Physics'],
        currentClass: 'Senior Secondary 3 (SS3)',
        attempts: '1',
        targetCourse: 'Medicine',
        targetUniversity: 'ABU Zaria',
        subjectConfidence: {
          'English Language': 4,
          Biology: 3,
          Chemistry: 2,
          Physics: 1,
        },
        prioritySubject: 'Physics',
        struggleType: 'I struggle with methods, concepts or formulas',
        troubleTopic: 'Projectile Motion',
        studyStyle: 'I prefer a structured study plan',
        dailyStudyHours: '4 hours or more',
        explanationPreference: 'Detailed, step-by-step explanations',
      },
    });

    const restored = loadPracticeAiConfig(['English Language', 'Biology', 'Chemistry', 'Physics']);
    expect(restored.focusSubjectCanonical).toBe('Physics');
    expect(restored.focusTopics[0]).toBe('Projectile Motion');
    expect(restored.dailyMinutes).toBe(90);
    expect(restored.blueprint?.dailyXpGoal).toBe(80);
  });
});
