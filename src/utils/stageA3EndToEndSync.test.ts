// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { profileUpdateSchema } from '../../server/validation/schemas';
import { buildSabiChatSystemInstruction } from '../../server/ai/routes';
import { setActiveStorageUserId, writeScopedItem } from './accountStorage';
import { getWonderlandDashboardState } from './wonderlandStudentState';
import {
  buildAssistantStarterPrompts,
  buildLearnerCoachTelemetry,
  loadAssistantSettings,
  readOnboardingPostureFromStorage,
} from './sabiAssistantStore';

describe('Stage A3 — End-to-End Onboarding, Profile, Storage & Question Bank Sync', () => {
  beforeEach(() => {
    localStorage.clear();
    setActiveStorageUserId('user-stage-a3');
  });

  it('1. counts primary synced CBT & Custom history keys alongside ID-deduplicated legacy keys in dashboard state', () => {
    writeScopedItem(
      'sabi_cbt_mock_history_v1',
      JSON.stringify([
        { id: 'cbt-1', score: 290 },
        { id: 'cbt-2', score: 310 },
      ])
    );
    writeScopedItem(
      'sabi_cbt_history_v1',
      JSON.stringify([
        { id: 'cbt-2', score: 310 }, // duplicate ID should not double-count
        { id: 'cbt-legacy-3', score: 270 },
      ])
    );
    writeScopedItem(
      'sabi_custom_practice_history_v1',
      JSON.stringify([{ id: 'custom-1', accuracy: 80 }])
    );
    writeScopedItem(
      'sabi_custom_run_history_v1',
      JSON.stringify([
        { id: 'custom-1', accuracy: 80 }, // duplicate ID should not double-count
        { id: 'custom-legacy-2', accuracy: 75 },
      ])
    );

    const dashboard = getWonderlandDashboardState();
    // 3 unique CBT + 2 unique Custom = 5 sessions
    expect(dashboard.sessionsCompleted).toBeGreaterThanOrEqual(5);
    expect(dashboard.sessionsCompleted).toBe(5);
  });

  it('2. accepts targetScore, dailyStudyHours, explanationPreference, and languagePreference in profileUpdateSchema', () => {
    const valid = profileUpdateSchema.safeParse({
      fullName: 'Chinedu Okafor',
      targetCourse: 'Computer Science',
      targetUniversity: 'UI',
      targetScore: 345,
      dailyStudyHours: '2 - 3 hours daily',
      explanationPreference: 'Step-by-step detailed breakdown',
      languagePreference: 'mixed',
    });
    expect(valid.success).toBe(true);

    const invalidScore = profileUpdateSchema.safeParse({
      targetScore: 95,
    });
    expect(invalidScore.success).toBe(false);

    const invalidLanguage = profileUpdateSchema.safeParse({
      languagePreference: 'yoruba',
    });
    expect(invalidLanguage.success).toBe(false);
  });

  it('3. injects complete onboarding posture into SABI AI system instructions (with telemetry fallback)', () => {
    const fromProfile = buildSabiChatSystemInstruction({
      firstName: 'Zainab',
      targetScore: 340,
      targetCourse: 'Medicine and Surgery',
      targetUniversity: 'ABU Zaria',
      chosenSubjects: ['English Language', 'Biology', 'Chemistry', 'Physics'],
      language: 'mixed',
      explanationPreference: 'detailed',
      effectiveSubject: 'Chemistry',
      effectiveTopic: 'Electrolysis',
      intent: 'problem_solve',
      hasPriorAssistantTurn: false,
      masteryLines: 'Early calibration',
      approvedRagContext: '',
      exemplarContext: '',
      onboardingAnswers: {
        currentClass: 'Currently out of school',
        attempts: '1st repeat attempt',
        yearsOutOfSchool: '1 year',
        subjectConfidence: { Chemistry: 2, Physics: 3, Biology: 4, 'English Language': 4 },
        prioritySubjects: ['Chemistry', 'Physics'],
        troubleTopics: ['Electrolysis', 'Mole Concept'],
        struggleType: 'Calculation & formula traps',
        studyStyle: 'Short daily sprints',
        dailyStudyHours: '2 hours',
        explanationPreference: 'Step-by-step with formulas',
        languagePreference: 'mixed',
      },
      useGoogleSearch: false,
    });

    expect(fromProfile).toContain('Onboarding Posture & Preferences:');
    expect(fromProfile).toContain('Class=Currently out of school');
    expect(fromProfile).toContain('PrevUTME=1st repeat attempt');
    expect(fromProfile).toContain('OutOfSchool=1 year');
    expect(fromProfile).toContain('Confidence(Chemistry=2/5, Physics=3/5, Biology=4/5, English Language=4/5)');
    expect(fromProfile).toContain('PriorityWeakSubjects=Chemistry, Physics');
    expect(fromProfile).toContain('TroubleTopics=Electrolysis, Mole Concept');
    expect(fromProfile).toContain('Struggle=Calculation & formula traps');
    expect(fromProfile).toContain('StudyStyle=Short daily sprints');
    expect(fromProfile).toContain('DailyHours=2 hours');
    expect(fromProfile).toContain('OnboardingExplanation=Step-by-step with formulas');
    expect(fromProfile).toContain('OnboardingLanguage=mixed');

    const fromTelemetryFallback = buildSabiChatSystemInstruction({
      firstName: 'Tunde',
      chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
      language: 'english',
      explanationPreference: 'short',
      effectiveSubject: 'Mathematics',
      effectiveTopic: 'Calculus',
      intent: 'concept_or_comparison',
      hasPriorAssistantTurn: false,
      masteryLines: '',
      approvedRagContext: '',
      exemplarContext: '',
      learnerTelemetry: {
        onboardingPosture: {
          prioritySubjects: ['Mathematics'],
          troubleTopics: ['Differentiation'],
          dailyStudyHours: '1.5 hours',
        },
      },
      useGoogleSearch: false,
    });

    expect(fromTelemetryFallback).toContain('PriorityWeakSubjects=Mathematics');
    expect(fromTelemetryFallback).toContain('TroubleTopics=Differentiation');
    expect(fromTelemetryFallback).toContain('DailyHours=1.5 hours');
  });

  it('4. derives assistant settings, learner telemetry, and Day-1 starter prompts from onboarding answers', () => {
    writeScopedItem(
      'sabi_onboarding_v3_answers',
      JSON.stringify({
        targetScore: 330,
        targetCourse: 'Engineering',
        targetUniversity: 'OAU',
        currentClass: 'SS3',
        attempts: 'First attempt',
        subjectConfidence: {
          'English Language': 4,
          Mathematics: 2,
          Physics: 2,
          Chemistry: 3,
        },
        prioritySubjects: ['Mathematics', 'Physics'],
        troubleTopics: ['Integration', 'Projectile Motion'],
        struggleType: 'Word problems',
        studyStyle: 'Evening revision',
        dailyStudyHours: '2 hours',
        explanationPreference: 'Brief & straight to the point',
        languagePreference: 'pidgin',
      })
    );

    const posture = readOnboardingPostureFromStorage();
    expect(posture?.targetScore).toBe(330);
    expect(posture?.prioritySubjects).toEqual(['Mathematics', 'Physics']);
    expect(posture?.troubleTopics).toEqual(['Integration', 'Projectile Motion']);

    const settings = loadAssistantSettings();
    expect(settings.language).toBe('pidgin');
    expect(settings.explanationDepth).toBe('short');

    const telemetry = buildLearnerCoachTelemetry(new Date('2026-03-01T10:00:00.000Z'));
    expect(telemetry.onboardingPosture?.targetCourse).toBe('Engineering');
    expect(telemetry.onboardingPosture?.troubleTopics).toEqual(['Integration', 'Projectile Motion']);

    const starters = buildAssistantStarterPrompts('All Subjects');
    const labelsAndPrompts = starters.map((s) => `${s.label} :: ${s.prompt}`).join('\n');
    expect(labelsAndPrompts).toContain('Integration');
    expect(labelsAndPrompts).toContain('Mathematics');
  });

  it('5. uses --index-only in live build scripts so manually pasted question-bank .json files are never modified', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')
    ) as { scripts?: Record<string, string> };

    expect(pkg.scripts?.['questions:index:live']).toContain('--index-only');
    expect(pkg.scripts?.prebuild).toContain('update-question-bank-index.ts --index-only');
    expect(pkg.scripts?.['android:sync']).toContain('update-question-bank-index.ts --index-only');
    expect(pkg.scripts?.['android:apk:debug']).toContain('update-question-bank-index.ts --index-only');
    expect(pkg.scripts?.['android:apk:release']).toContain('update-question-bank-index.ts --index-only');
    expect(pkg.scripts?.['android:aab:release']).toContain('update-question-bank-index.ts --index-only');
  });
});
