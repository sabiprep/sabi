import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { onboardingSchema } from '../../server/validation/schemas';
import {
  LANGUAGE_STYLE_OPTIONS,
  TARGET_SCORE_PRESETS,
  YEARS_OUT_OF_SCHOOL_OPTIONS,
} from '../data/onboardingQuestions';
import {
  applyProfileToDeviceCache,
  clearUserDeviceCache,
} from '../context/AuthContext';
import {
  getActiveStorageUserId,
  readScopedItem,
  setActiveStorageUserId,
  writeScopedItem,
} from './accountStorage';
import {
  buildPracticeAiConfigFromOnboarding,
  loadPracticeAiConfig,
  savePracticeAiConfig,
} from './sabiAiPracticeConfig';
import {
  buildPostLoginAdaptiveQueue,
  isTopicInCooldown,
  recordTopicPracticeCooldown,
} from './dailyFailurePlan';
import { getWonderlandDashboardState } from './wonderlandStudentState';
import { buildLocalBoostSnapshot } from './learningBoostClient';
import { getRealUserProgress, recordStudyActivity } from './userProgressStore';
import {
  loadMistakesVault,
  recordMistakeInVault,
} from './cbtAndCustomEngine';
import {
  loadSavedQuestionSnapshots,
  toggleQuestionSnapshot,
} from './questionSnapshotStore';
import {
  createAssistantSession,
  loadAssistantSessions,
} from './sabiAssistantStore';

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

describe('Stage 1 Overhaul — Onboarding, Per-Account Storage Isolation, Topic Rotation & Display Pricing', () => {
  beforeEach(() => {
    const storage = createMockStorage();
    Object.defineProperty(globalThis, 'window', {
      value: {
        location: { origin: 'https://sabi-tan.vercel.app', hostname: 'sabi-tan.vercel.app' },
        dispatchEvent: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
    });
    clearUserDeviceCache();
    setActiveStorageUserId(null);
  });

  it('validates v3 onboarding Out of school / re-sitting + yearsOutOfSchool, optional targetScore, and languagePreference', () => {
    expect(YEARS_OUT_OF_SCHOOL_OPTIONS).toEqual([
      'Less than 1 year',
      '1 year',
      '2 years',
      '3+ years',
    ]);
    expect(TARGET_SCORE_PRESETS).toEqual([220, 260, 300, 340]);
    expect(LANGUAGE_STYLE_OPTIONS.map((o) => o.id)).toEqual([
      'english',
      'mixed',
      'pidgin',
    ]);

    const baseV3Answers = {
      fullName: 'Ada Obi',
      currentClass: 'Out of school / re-sitting',
      attempts: '1',
      targetCourse: 'Medicine',
      targetUniversity: 'UI',
      subjectConfidence: {
        'English Language': 3,
        Mathematics: 3,
        Physics: 2,
        Chemistry: 2,
      },
      prioritySubject: 'Physics',
      struggleType: 'I struggle with methods, concepts or formulas',
      troubleTopic: 'Vectors',
      studyStyle: 'I prefer a structured study plan',
      dailyStudyHours: '2–3 hours',
      explanationPreference: 'Detailed, step-by-step explanations',
    };

    const missingYears = onboardingSchema.safeParse({
      questionSetVersion: 'v3',
      submissionKey: '550e8400-e29b-41d4-a716-446655440001',
      registeredSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
      onboardingAnswers: {
        ...baseV3Answers,
        languagePreference: 'mixed',
      },
    });
    expect(missingYears.success).toBe(false);

    const validOutOfSchool = onboardingSchema.safeParse({
      questionSetVersion: 'v3',
      submissionKey: '550e8400-e29b-41d4-a716-446655440002',
      registeredSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
      onboardingAnswers: {
        ...baseV3Answers,
        yearsOutOfSchool: '2 years',
        targetScore: 340,
        languagePreference: 'pidgin',
      },
    });
    expect(validOutOfSchool.success).toBe(true);
  });

  it('maps fixed dailyStudyHours, explanationPreference, targetScore, and languagePreference in sabiAiPracticeConfig', () => {
    const cfg = buildPracticeAiConfigFromOnboarding({
      chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
      targetCourse: 'Law',
      targetUniversity: 'UNILAG',
      targetScore: 300,
      languagePreference: 'mixed',
      dailyStudyHours: '2–3 hours',
      explanationPreference: 'Detailed, step-by-step explanations',
      prioritySubjects: ['Physics', 'Chemistry'],
      subjectConfidence: {
        'English Language': 4,
        Mathematics: 4,
        Physics: 2,
        Chemistry: 1,
      },
    });

    expect(cfg.dailyMinutes).toBe(60);
    expect(cfg.explanationStyle).toBe('step_by_step');
    expect(cfg.customInstructions).toContain('300/400');
    expect(cfg.customInstructions).toContain('English + relatable Naija Pidgin mix');
    expect(cfg.focusSubjectCanonical).toBe('Physics');

    expect(
      buildPracticeAiConfigFromOnboarding({
        chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
        dailyStudyHours: '1 hour or less',
      }).dailyMinutes
    ).toBe(30);
    expect(
      buildPracticeAiConfigFromOnboarding({
        chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
        dailyStudyHours: '4 hours or more',
      }).dailyMinutes
    ).toBe(90);
  });

  it('strictly isolates vault, snapshots, progress, assistant sessions, AI config, and cooldowns by userId (::userId)', () => {
    // Sign in User A
    applyProfileToDeviceCache({
      id: 'user-alpha',
      email: 'alpha@sabi.ng',
      sabi_unique_id: '1111A',
      full_name: 'Alpha Candidate',
      phone: '+2348011111111',
      state_of_origin: 'Lagos',
      auth_providers: ['email'],
      onboarding_completed: true,
      registered_subjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
      onboarding_answers: {
        fullName: 'Alpha Candidate',
        prioritySubjects: ['Physics'],
        troubleTopic: 'Projectile Motion & Vectors',
      },
    });

    expect(getActiveStorageUserId()).toBe('user-alpha');

    recordMistakeInVault({
      id: 'q-alpha-1',
      subjectCanonical: 'Physics',
      subjectLabel: 'Physics',
      topicLabel: 'Projectile Motion & Vectors',
      question: 'Sample Alpha Q',
      options: { A: '1', B: '2', C: '3', D: '4' },
      answer: 'A',
      explanationShort: 'Short',
      explanationFull: 'Full',
      explanationPidgin: 'Pidgin',
    });
    toggleQuestionSnapshot({
      question: {
        id: 'q-alpha-1',
        subjectCanonical: 'Physics',
        subjectLabel: 'Physics',
        topicLabel: 'Projectile Motion & Vectors',
        question: 'Sample Alpha Q',
        options: { A: '1', B: '2', C: '3', D: '4' },
        answer: 'A',
        explanationShort: 'Short',
        explanationFull: 'Full',
        explanationPidgin: 'Pidgin',
      },
      mode: 'smart',
      wasAnswered: false,
      selectedOption: null,
      isCorrect: null,
    });
    recordStudyActivity({
      subject: 'Physics',
      topic: 'Projectile Motion & Vectors',
      isCorrect: false,
      xpOverride: 15,
      elapsedSeconds: 30,
      mode: 'smart',
    });
    // Anti-farm check: wrong answers grant 0 XP even if xpOverride is passed
    expect(getRealUserProgress().totalXp).toBe(0);
    recordStudyActivity({
      subject: 'Physics',
      topic: 'Projectile Motion & Vectors',
      isCorrect: true,
      elapsedSeconds: 30,
      mode: 'smart',
    });
    createAssistantSession({ title: 'Alpha Optics Chat', subject: 'Physics' });
    recordTopicPracticeCooldown('Physics', 'Projectile Motion & Vectors');

    expect(loadMistakesVault()).toHaveLength(1);
    expect(loadSavedQuestionSnapshots()).toHaveLength(1);
    expect(getRealUserProgress().totalXp).toBeGreaterThan(0);
    expect(loadAssistantSessions()).toHaveLength(1);
    expect(isTopicInCooldown('Physics', 'Projectile Motion & Vectors')).toBe(true);

    // Switch to User B on the same device
    applyProfileToDeviceCache({
      id: 'user-beta',
      email: 'beta@sabi.ng',
      sabi_unique_id: '2222B',
      full_name: 'Beta Scholar',
      phone: '+2348022222222',
      state_of_origin: 'Abuja',
      auth_providers: ['email'],
      onboarding_completed: true,
      registered_subjects: ['English Language', 'Biology', 'Chemistry', 'Physics'],
      onboarding_answers: {
        fullName: 'Beta Scholar',
        prioritySubjects: ['Biology'],
      },
    });

    expect(getActiveStorageUserId()).toBe('user-beta');
    expect(loadMistakesVault()).toEqual([]);
    expect(loadSavedQuestionSnapshots()).toEqual([]);
    expect(getRealUserProgress().totalXp).toBe(0);
    expect(loadAssistantSessions()).toEqual([]);
    expect(loadPracticeAiConfig(['English Language', 'Biology', 'Chemistry', 'Physics']).focusSubjectCanonical).toBe('Biology');
    expect(isTopicInCooldown('Physics', 'Projectile Motion & Vectors')).toBe(false);

    // Ensure raw scoped keys don't leak across accounts even if localStorage has ::userId keys manually
    writeScopedItem('sabi_test_key', 'beta-only');
    setActiveStorageUserId('user-alpha');
    expect(readScopedItem('sabi_test_key')).toBeNull();
    setActiveStorageUserId('user-beta');
    expect(readScopedItem('sabi_test_key')).toBe('beta-only');

    // Save custom AI config for Beta and verify clean purge on sign-out
    savePracticeAiConfig(
      buildPracticeAiConfigFromOnboarding({
        chosenSubjects: ['English Language', 'Biology', 'Chemistry', 'Physics'],
        prioritySubjects: ['Biology'],
      })
    );
    clearUserDeviceCache(['user-beta']);
    expect(getActiveStorageUserId()).toBeNull();
    expect(readScopedItem('sabi_test_key')).toBeNull();
  });

  it('rotates cooled topics behind non-cooled alternatives across daily queue, dashboard, and boost snapshot for 24h', () => {
    const subjects = ['English Language', 'Mathematics', 'Physics', 'Chemistry'];
    const now = Date.UTC(2026, 11, 10, 10, 0, 0);

    localStorage.setItem(
      'sabi_onboarding_v3_answers',
      JSON.stringify({
        fullName: 'Ngozi Eze',
        chosenSubjects: subjects,
        subjectConfidence: {
          'English Language': 5,
          Mathematics: 4,
          Physics: 3,
          Chemistry: 1,
        },
        prioritySubjects: ['Chemistry', 'Physics'],
      })
    );

    const beforeCooldown = buildPostLoginAdaptiveQueue(subjects, new Date(now).toISOString());
    const topSyllabus = beforeCooldown.syllabusQueue[0];
    expect(topSyllabus.subjectCanonical).toBe('Chemistry');

    recordTopicPracticeCooldown(topSyllabus.subjectCanonical, topSyllabus.topicLabel, now);
    expect(isTopicInCooldown(topSyllabus.subjectCanonical, topSyllabus.topicLabel, now + 60 * 60 * 1000)).toBe(true);
    expect(isTopicInCooldown(topSyllabus.subjectCanonical, topSyllabus.topicLabel, now + 25 * 60 * 60 * 1000)).toBe(false);

    const duringCooldown = buildPostLoginAdaptiveQueue(
      subjects,
      new Date(now + 2 * 60 * 60 * 1000).toISOString()
    );
    expect(duringCooldown.syllabusQueue[0].topicLabel).not.toBe(topSyllabus.topicLabel);

    // Dashboard blueprint topic also steps aside during 24h cooldown
    savePracticeAiConfig(
      buildPracticeAiConfigFromOnboarding({
        chosenSubjects: subjects,
        prioritySubjects: ['Chemistry'],
        troubleTopic: 'Organic Chemistry',
      })
    );
    recordTopicPracticeCooldown('Chemistry', 'Organic Chemistry');
    const dash = getWonderlandDashboardState();
    expect(dash.recommendedTopic).not.toBe('Organic Chemistry');

    // Boost snapshot places non-cooled weak topics ahead of cooled weak topics
    recordStudyActivity({
      subject: 'Chemistry',
      topic: 'Stoichiometry',
      isCorrect: false,
      xpOverride: 0,
      elapsedSeconds: 20,
      mode: 'smart',
    });
    recordStudyActivity({
      subject: 'Chemistry',
      topic: 'Stoichiometry',
      isCorrect: false,
      xpOverride: 0,
      elapsedSeconds: 20,
      mode: 'smart',
    });
    recordStudyActivity({
      subject: 'Physics',
      topic: 'Optics',
      isCorrect: false,
      xpOverride: 0,
      elapsedSeconds: 20,
      mode: 'smart',
    });
    recordStudyActivity({
      subject: 'Physics',
      topic: 'Optics',
      isCorrect: true,
      xpOverride: 10,
      elapsedSeconds: 20,
      mode: 'smart',
    });

    recordTopicPracticeCooldown('Chemistry', 'Stoichiometry');
    const boost = buildLocalBoostSnapshot(subjects);
    expect(boost.focusTopics[0].topic).toBe('Optics');
  });

  it('displays updated Screen12 subscription plans and AI credit pack prices while keeping checkout on hold', () => {
    const screen12Source = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/Screen12SubscriptionsWonderland.tsx'),
      'utf8'
    );
    expect(screen12Source).toContain('Free Scholar');
    expect(screen12Source).toContain('Zero ads');
    expect(screen12Source).toContain('Basic Pass');
    expect(screen12Source).toContain('₦4,500');
    expect(screen12Source).toContain('Per 3 months');
    expect(screen12Source).toContain('Standard Pass');
    expect(screen12Source).toContain('₦9,500');
    expect(screen12Source).toContain('Per 6 months');
    expect(screen12Source).toContain('Premium / Jambite Pass');
    expect(screen12Source).toContain('₦19,500');
    expect(screen12Source).toContain('Full access until JAMB ends');
    expect(screen12Source).toContain('₦2,500');
  });
});
