import { beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  buildSmartPracticeBatchSlots,
  buildSmartPracticeDeck,
  buildSmartPracticeSessionSignature,
  clearActiveSmartPracticeSession,
  loadActiveSmartPracticeSession,
  resolveSmartPracticeNavBounds,
  saveActiveSmartPracticeSession,
  type PracticeAnswerRecord,
} from './smartPracticeSession';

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

describe('Stage 7 — Smart Practice Bidirectional Navigation & Persistent Screen', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
    });
    clearActiveSmartPracticeSession();
  });

  it('computes bidirectional navigation bounds cleanly for reviewing and finishing', () => {
    // At Q1 unanswered: cannot go prev or next
    expect(
      resolveSmartPracticeNavBounds({
        currentIndex: 0,
        frontierIndex: 0,
        totalQuestions: 20,
        answeredCount: 0,
        isCurrentAnswered: false,
      })
    ).toEqual({
      canGoPrevious: false,
      canGoNext: false,
      willFinishSessionOnNext: false,
      maxReachableIndex: 0,
    });

    // At Q4 unanswered frontier (Q1-Q3 answered): can go back to Q3, cannot skip past unanswered Q4
    expect(
      resolveSmartPracticeNavBounds({
        currentIndex: 3,
        frontierIndex: 3,
        totalQuestions: 20,
        answeredCount: 3,
        isCurrentAnswered: false,
      })
    ).toEqual({
      canGoPrevious: true,
      canGoNext: false,
      willFinishSessionOnNext: false,
      maxReachableIndex: 3,
    });

    // Reviewing Q2 while Q10 is already answered: Next must move forward to Q3 (NOT finish early)
    expect(
      resolveSmartPracticeNavBounds({
        currentIndex: 1,
        frontierIndex: 9,
        totalQuestions: 20,
        answeredCount: 10,
        isCurrentAnswered: true,
      })
    ).toEqual({
      canGoPrevious: true,
      canGoNext: true,
      willFinishSessionOnNext: false,
      maxReachableIndex: 9,
    });

    // On Q10 after answering all 10 questions: Next finishes the session
    expect(
      resolveSmartPracticeNavBounds({
        currentIndex: 9,
        frontierIndex: 9,
        totalQuestions: 20,
        answeredCount: 10,
        isCurrentAnswered: true,
      })
    ).toEqual({
      canGoPrevious: true,
      canGoNext: true,
      willFinishSessionOnNext: true,
      maxReachableIndex: 9,
    });
  });

  it('builds interactive 10-question batch slots allowing jumps across answered & frontier questions only', () => {
    const records: PracticeAnswerRecord[] = [
      {
        questionId: 'q1',
        subjectCanonical: 'Mathematics',
        subjectLabel: 'Maths',
        topicLabel: 'Algebra',
        selectedOption: 'A',
        isCorrect: true,
        xpEarned: 10,
        elapsedSeconds: 8,
      },
      {
        questionId: 'q2',
        subjectCanonical: 'Physics',
        subjectLabel: 'Physics',
        topicLabel: 'Motion',
        selectedOption: 'B',
        isCorrect: false,
        xpEarned: 0,
        elapsedSeconds: 11,
      },
      {
        questionId: 'q3',
        subjectCanonical: 'Chemistry',
        subjectLabel: 'Chemistry',
        topicLabel: 'Mole Concept',
        selectedOption: 'C',
        isCorrect: true,
        xpEarned: 10,
        elapsedSeconds: 9,
      },
    ];

    const slots = buildSmartPracticeBatchSlots({
      currentIndex: 1, // Reviewing Q2 while Q4 (index 3) is frontier
      frontierIndex: 3,
      records,
      interval: 10,
    });

    expect(slots).toHaveLength(10);
    expect(slots[0]).toMatchObject({ questionNumber: 1, status: 'correct', isActive: false, clickable: true });
    expect(slots[1]).toMatchObject({ questionNumber: 2, status: 'wrong', isActive: true, clickable: true });
    expect(slots[2]).toMatchObject({ questionNumber: 3, status: 'correct', isActive: false, clickable: true });
    expect(slots[3]).toMatchObject({ questionNumber: 4, status: 'current', isActive: false, clickable: true });
    expect(slots[4]).toMatchObject({ questionNumber: 5, status: 'upcoming', isActive: false, clickable: false });
  });

  it('persists and restores active Smart Practice sessions with hints, diagnoses, index, and deck order', () => {
    const selectedSubjects = ['English Language', 'Mathematics'];
    const deck = buildSmartPracticeDeck('Mathematics', selectedSubjects, {
      scope: 'merged',
      selectedSubjects,
    });
    const signature = buildSmartPracticeSessionSignature({
      scope: 'merged',
      mode: 'standard',
      focusSubject: 'Mathematics',
      selectedSubjects,
    });

    const firstRecord: PracticeAnswerRecord = {
      questionId: deck[0].id,
      subjectCanonical: deck[0].subjectCanonical,
      subjectLabel: deck[0].subjectLabel,
      topicLabel: deck[0].topicLabel,
      selectedOption: deck[0].answer,
      isCorrect: true,
      xpEarned: 10,
      elapsedSeconds: 7,
    };

    saveActiveSmartPracticeSession({
      version: 1,
      sessionSignature: signature,
      pace: 'guided',
      scope: 'merged',
      mode: 'standard',
      focusSubject: 'Mathematics',
      selectedSubjects,
      sessionStartMs: Date.now() - 30_000,
      currentIndex: 0,
      frontierIndex: 1,
      deck,
      records: [firstRecord],
      hintsByQuestionId: {
        [deck[0].id]: {
          keyConcept: 'Key formula',
          hint: 'Isolate the variable before substituting.',
        },
      },
      diagnosesByQuestionId: {
        [deck[0].id]: {
          diagnosis: 'Option matches direct substitution.',
          stepByStep: '1. Simplify.\n2. Solve.',
          jambExamTip: 'Check units before choosing.',
        },
      },
      currentStreak: 1,
      bestStreak: 1,
      sessionXp: 10,
      adaptiveTier: 'twin2',
      usePidgin: true,
      updatedAt: Date.now(),
    });

    const restored = loadActiveSmartPracticeSession(signature);
    expect(restored).not.toBeNull();
    expect(restored?.currentIndex).toBe(0);
    expect(restored?.frontierIndex).toBe(1);
    expect(restored?.records).toHaveLength(1);
    expect(restored?.hintsByQuestionId[deck[0].id]?.keyConcept).toBe('Key formula');
    expect(restored?.diagnosesByQuestionId[deck[0].id]?.diagnosis).toBe(
      'Option matches direct substitution.'
    );
    expect(restored?.usePidgin).toBe(true);

    // Different subject signature should not collide
    const otherSig = buildSmartPracticeSessionSignature({
      scope: 'single',
      mode: 'standard',
      focusSubject: 'Physics',
      selectedSubjects: ['Physics'],
    });
    expect(loadActiveSmartPracticeSession(otherSig)).toBeNull();

    clearActiveSmartPracticeSession();
    expect(loadActiveSmartPracticeSession(signature)).toBeNull();
  });

  it('removes accidental swipe/scroll-jump traps from Screen8SmartPracticeFeedWonderland', () => {
    const screen8Path = path.join(
      process.cwd(),
      'src/pages/Screen8SmartPracticeFeedWonderland.tsx'
    );
    const source = fs.readFileSync(screen8Path, 'utf8');

    expect(source).not.toContain('onTouchStart=');
    expect(source).not.toContain('onTouchEnd=');
    expect(source).not.toContain('SWIPE UP FOR NEXT');
    expect(source).not.toContain("key === 'arrowdown'");
    expect(source).not.toContain("key === ' '");
    expect(source).toContain('handleGoPrevious');
    expect(source).toContain('handleJumpToQuestion');
    expect(source).toContain('saveActiveSmartPracticeSession');
    expect(source).toContain("key === 'arrowleft'");
    expect(source).toContain("key === 'arrowright'");
  });
});
