import { beforeEach, describe, expect, it } from 'vitest';
import { CURATED_STARTER_QUESTIONS } from '../data/curatedStarterQuestions';
import {
  buildStructuredStepByStepSolution,
  clearSessionSolutionRecords,
  loadSessionSolutionRecords,
  recordCbtResultSolutions,
  recordCustomPracticeSolutions,
  recordSmartPracticeSolutions,
  resolveActiveSessionSolutionRecord,
} from './sessionSolutionsStore';
import type { CbtMockResult, CustomPracticeConfig } from './cbtAndCustomEngine';

describe('Stage 2 — Dedicated Main Solutions Store & Step-by-Step Worked Solutions', () => {
  beforeEach(() => {
    clearSessionSolutionRecords();
  });

  it('builds structured step-by-step worked solutions in both English and Naija Pidgin with distractor trap analysis', () => {
    const sample = CURATED_STARTER_QUESTIONS[0];
    const wrongOption = (['A', 'B', 'C', 'D'] as const).find((k) => k !== sample.answer) || 'B';

    const breakdown = buildStructuredStepByStepSolution({
      subjectCanonical: sample.subjectCanonical,
      subjectLabel: sample.subjectLabel,
      topicLabel: sample.topicLabel,
      question: sample.question,
      options: sample.options,
      correctOption: sample.answer,
      selectedOption: wrongOption,
      explanationShort: sample.explanationShort,
      explanationFull: sample.explanationFull,
      explanationPidgin: sample.explanationPidgin,
    });

    expect(breakdown.conceptPrinciple.length).toBeGreaterThan(10);
    expect(breakdown.steps.length).toBeGreaterThanOrEqual(3);
    expect(breakdown.whySelectedFailed).toContain(`Option ${wrongOption}`);
    expect(breakdown.examTip).toContain(sample.topicLabel);

    expect(breakdown.pidginConceptPrinciple.length).toBeGreaterThan(10);
    expect(breakdown.pidginSteps.length).toBeGreaterThanOrEqual(3);
    expect(breakdown.pidginWhySelectedFailed).toContain(`Option ${wrongOption}`);
    expect(breakdown.pidginExamTip).toContain(sample.topicLabel);
  });

  it('records Smart Practice session solutions with 1..N numbering and subject navigation tabs', () => {
    const deck = CURATED_STARTER_QUESTIONS.slice(0, 4);
    const records = deck.map((q, idx) => ({
      questionId: q.id,
      subjectCanonical: q.subjectCanonical,
      subjectLabel: q.subjectLabel,
      topicLabel: q.topicLabel,
      selectedOption: idx % 2 === 0 ? q.answer : (('A' === q.answer ? 'B' : 'A') as 'A' | 'B'),
      isCorrect: idx % 2 === 0,
      xpEarned: idx % 2 === 0 ? 10 : 0,
      elapsedSeconds: 14,
    }));

    const saved = recordSmartPracticeSolutions({
      sessionId: 'smart-test-session',
      pace: 'guided',
      deck,
      records,
      durationMinutes: 4,
    });

    expect(saved.sessionId).toBe('smart-test-session');
    expect(saved.mode).toBe('smart');
    expect(saved.totalQuestions).toBe(4);
    expect(saved.correctCount).toBe(2);
    expect(saved.missedCount).toBe(2);
    expect(saved.items.map((i) => i.number)).toEqual([1, 2, 3, 4]);
    expect(saved.subjectTabs.length).toBeGreaterThan(0);

    const loaded = loadSessionSolutionRecords();
    expect(loaded[0]?.sessionId).toBe('smart-test-session');
  });

  it('records Custom Practice session solutions including skipped and answered questions', () => {
    const deck = CURATED_STARTER_QUESTIONS.slice(0, 3);
    const config: CustomPracticeConfig = {
      subjects: [deck[0].subjectCanonical],
      topics: [],
      questionCount: 3,
      difficulty: 'mix',
      timerMinutes: null,
      feedbackTiming: 'end',
      onlyMistakesOrSaved: false,
    };

    const saved = recordCustomPracticeSolutions({
      sessionId: 'custom-test-session',
      config,
      deck,
      answers: {
        0: deck[0].answer,
        1: deck[1].answer === 'A' ? 'B' : 'A',
      },
      durationSeconds: 95,
    });

    expect(saved.mode).toBe('custom');
    expect(saved.totalQuestions).toBe(3);
    expect(saved.correctCount).toBe(1);
    expect(saved.missedCount).toBe(1);
    expect(saved.unansweredCount).toBe(1);
    expect(saved.items[2].selectedOption).toBeNull();
    expect(saved.items[2].stepByStepBreakdown.whySelectedFailed).toContain('unanswered');
  });

  it('records CBT Simulator results with subject tabs, flagged status, and scaled /400 score', () => {
    const sample = CURATED_STARTER_QUESTIONS.slice(0, 2);
    const mockCbtResult: CbtMockResult = {
      id: 'cbt-mock-101',
      preset: 'quick_40',
      sourceMode: 'shuffle',
      selectedYear: null,
      title: 'Quick 40-Q CBT Mock',
      completedAt: new Date().toISOString(),
      durationUsedSeconds: 600,
      timeLimitSeconds: 1800,
      totalQuestions: 2,
      answeredCount: 2,
      correctCount: 1,
      accuracyPercent: 50,
      scaledUtme400: 210,
      weakestSubjectCanonical: sample[1].subjectCanonical,
      weakestSubjectLabel: sample[1].subjectLabel,
      subjectScores: [
        {
          subjectCanonical: sample[0].subjectCanonical,
          subjectLabel: sample[0].subjectLabel,
          correct: 1,
          total: 1,
          answered: 1,
          scaledScore100: 100,
        },
        {
          subjectCanonical: sample[1].subjectCanonical,
          subjectLabel: sample[1].subjectLabel,
          correct: 0,
          total: 1,
          answered: 1,
          scaledScore100: 0,
        },
      ],
      reviewItems: [
        {
          question: {
            ...sample[0],
            difficulty: sample[0].difficulty || 'medium',
            examIndex: 0,
            subjectOrderIndex: 0,
          },
          selectedOption: sample[0].answer,
          isCorrect: true,
          isFlagged: false,
        },
        {
          question: {
            ...sample[1],
            difficulty: sample[1].difficulty || 'medium',
            examIndex: 1,
            subjectOrderIndex: 0,
          },
          selectedOption: sample[1].answer === 'A' ? 'B' : 'A',
          isCorrect: false,
          isFlagged: true,
        },
      ],
    };

    const saved = recordCbtResultSolutions(mockCbtResult);
    expect(saved.mode).toBe('cbt');
    expect(saved.scaledUtme400).toBe(210);
    expect(saved.flaggedCount).toBe(1);
    expect(saved.items[1].isFlagged).toBe(true);

    const resolved = resolveActiveSessionSolutionRecord({ mode: 'cbt' });
    expect(resolved.activeRecord.sessionId).toBe('cbt-mock-101');
  });
});
