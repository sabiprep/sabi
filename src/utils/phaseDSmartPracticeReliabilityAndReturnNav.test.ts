import { beforeEach, describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  buildSmartPracticeDeck,
  clearActiveSmartPracticeSession,
  clearAiPreparedSmartPracticeDirectory,
  consumeAiPreparedSmartPracticeDirectory,
  mergeLiveQuestionsIntoDeck,
  normalizePracticeFeedQuestion,
  peekAiPreparedSmartPracticeDirectory,
  queueAiPreparedSmartPracticeDirectory,
  resolveSmartPracticeNavBounds,
  sanitizeReturnToRoute,
} from './smartPracticeSession';
import { normalizeLiveAiDrillQuestion } from './sabiAiTutorClient';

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

describe('Phase D — Smart Practice Android Reliability & Return Navigation', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
    });
    clearActiveSmartPracticeSession();
    clearAiPreparedSmartPracticeDirectory();
  });

  it('prevents Next button deadlock when a deck finishes before nominal 15/20/30 count', () => {
    // 6-question offline niche topic deck, nominal checkpointInterval = 15, user answered final Q6
    const bounds = resolveSmartPracticeNavBounds({
      currentIndex: 5,
      frontierIndex: 5,
      totalQuestions: 6,
      answeredCount: 6,
      isCurrentAnswered: true,
      checkpointInterval: 15,
      isLoadingMoreQuestions: false,
    });

    expect(bounds.canGoPrevious).toBe(true);
    expect(bounds.canGoNext).toBe(true);
    expect(bounds.willFinishSessionOnNext).toBe(true);

    // While AI batch is still actively loading more questions, wait before forcing finish
    const loadingBounds = resolveSmartPracticeNavBounds({
      currentIndex: 5,
      frontierIndex: 5,
      totalQuestions: 6,
      answeredCount: 6,
      isCurrentAnswered: true,
      checkpointInterval: 15,
      isLoadingMoreQuestions: true,
    });

    expect(loadingBounds.willFinishSessionOnNext).toBe(false);
  });

  it('normalizes AI-generated and prepared drill questions with KaTeX math and valid A-D options', () => {
    const rawAiQuestion = normalizeLiveAiDrillQuestion(
      {
        id: 'ai-chem-1',
        question: 'Balance \\(2H_2 + O_2 \\rightarrow 2H_2O\\) and find the mole ratio.',
        options: {
          a: '\\(2:1\\)',
          b: '$1:2$',
          c: '3:2',
          d: '1:1',
        } as unknown as Record<'A' | 'B' | 'C' | 'D', string>,
        answer: 'a' as unknown as 'A',
        explanation: 'Use stoichiometric coefficients: $2$ moles $H_2$ to $1$ mole $O_2$.',
      },
      'Chemistry',
      'Stoichiometry'
    );

    expect(rawAiQuestion.answer).toBe('A');
    expect(rawAiQuestion.options.A).toContain('$2:1$');
    expect(rawAiQuestion.options.A).not.toContain('\\(');
    expect(rawAiQuestion.question).not.toContain('\\(');
    expect(rawAiQuestion.question).toContain('$2H_2');

    const normalizedFeed = normalizePracticeFeedQuestion({
      id: 'feed-math-1',
      subjectCanonical: 'Mathematics',
      topicLabel: 'Quadratic Equations',
      question: 'Solve \\(x^2 - 5x + 6 = 0\\).',
      options: {
        A: '2 or 3',
        B: '-2 or -3',
        C: '1 or 6',
        D: '-1 or 6',
      },
      answer: 'a',
      explanationFull: 'Factorize as $(x-2)(x-3)=0$.',
    });

    expect(normalizedFeed.answer).toBe('A');
    expect(normalizedFeed.question).toContain('$x^2 - 5x + 6 = 0$');
    expect(normalizedFeed.subjectLabel).toBe('Mathematics');
  });

  it('preserves AI-prepared Smart Practice Directory cards across mount + async bank hydration', () => {
    const preparedQuestions = [
      normalizePracticeFeedQuestion({
        id: 'ai-dir-q1',
        subjectCanonical: 'Chemistry',
        subjectLabel: 'Chemistry',
        topicLabel: 'Acids, Bases and Salts',
        question: 'Which salt gives an alkaline solution in water?',
        options: {
          A: '$Na_2CO_3$',
          B: '$NH_4Cl$',
          C: '$NaCl$',
          D: '$CuSO_4$',
        },
        answer: 'A',
        explanationFull: 'Sodium carbonate hydrolyzes in water to produce $OH^-$ ions.',
      }),
      normalizePracticeFeedQuestion({
        id: 'ai-dir-q2',
        subjectCanonical: 'Chemistry',
        subjectLabel: 'Chemistry',
        topicLabel: 'Acids, Bases and Salts',
        question: 'Calculate the pH of $0.001\\text{ M}$ HCl.',
        options: { A: '1', B: '2', C: '3', D: '4' },
        answer: 'C',
        explanationFull: '$\\text{pH} = -\\log(10^{-3}) = 3$.',
      }),
    ];

    queueAiPreparedSmartPracticeDirectory({
      subjectCanonical: 'Chemistry',
      subjectLabel: 'Chemistry',
      topicLabel: 'Acids, Bases and Salts',
      targetCount: 15,
      questions: preparedQuestions,
    });

    // First build with preservePreparedDirectory: true (mount useState) keeps AI cards non-destructively
    const initialDeck = buildSmartPracticeDeck('Chemistry', ['Chemistry'], {
      scope: 'single',
      preferredTopic: 'Acids, Bases and Salts',
      topicLock: true,
      questionTarget: 15,
      preservePreparedDirectory: true,
    });

    expect(initialDeck[0].id).toBe('ai-dir-q1');
    expect(initialDeck[1].id).toBe('ai-dir-q2');
    expect(
      peekAiPreparedSmartPracticeDirectory('Chemistry', 'Acids, Bases and Salts')
    ).toHaveLength(2);

    // Second build (async bank hydration) still sees the AI cards, and locking prefix preserves them on merge
    const hydratedDeck = buildSmartPracticeDeck('Chemistry', ['Chemistry'], {
      scope: 'single',
      preferredTopic: 'Acids, Bases and Salts',
      topicLock: true,
      questionTarget: 15,
      preservePreparedDirectory: true,
    });
    const merged = mergeLiveQuestionsIntoDeck(
      initialDeck,
      hydratedDeck,
      preparedQuestions.length - 1,
      'twin2',
      {
        scope: 'single',
        focusSubject: 'Chemistry',
        topicLock: true,
        preferredTopic: 'Acids, Bases and Salts',
      }
    );

    expect(merged[0].id).toBe('ai-dir-q1');
    expect(merged[1].id).toBe('ai-dir-q2');

    const consumed = consumeAiPreparedSmartPracticeDirectory(
      'Chemistry',
      'Acids, Bases and Salts'
    );
    expect(consumed).toHaveLength(2);
    expect(
      peekAiPreparedSmartPracticeDirectory('Chemistry', 'Acids, Bases and Salts')
    ).toBeNull();
  });

  it('sanitizes returnTo routes strictly to safe internal app paths', () => {
    expect(sanitizeReturnToRoute('/assistant')).toBe('/assistant');
    expect(sanitizeReturnToRoute('/practice/results?returnTo=%2Fassistant')).toBe(
      '/practice/results?returnTo=%2Fassistant'
    );
    expect(sanitizeReturnToRoute('https://evil.example/phish', '/home')).toBe('/home');
    expect(sanitizeReturnToRoute('//evil.example', '/home')).toBe('/home');
    expect(sanitizeReturnToRoute('/javascript:alert(1)', '/home')).toBe('/home');
    expect(sanitizeReturnToRoute('', '/home')).toBe('/home');
  });

  it('wires returnTo=/assistant through Assistant -> Smart Practice -> Results -> Solutions', () => {
    const readPage = (file: string) =>
      fs.readFileSync(path.join(process.cwd(), 'src/pages', file), 'utf8');

    const screen23 = readPage('Screen23SabiAssistantWonderland.tsx');
    const screen8 = readPage('Screen8SmartPracticeFeedWonderland.tsx');
    const screen9 = readPage('Screen9SmartPracticeResultsWonderland.tsx');
    const screen25 = readPage('Screen25SolutionsWonderland.tsx');

    // Screen 23 passes returnTo: '/assistant' for both Directory & Topic Drill launches
    expect(screen23).toContain("returnTo: '/assistant'");

    // Screen 8 removes volatile freshRequested/object deps, normalizes AI questions, and replaces into Results with returnTo
    expect(screen8).toContain('preservePreparedDirectory: true');
    expect(screen8).toContain('normalizePracticeFeedQuestion');
    expect(screen8).toContain("touchAction: 'manipulation'");
    expect(screen8).toContain('replace: true');
    expect(screen8).toContain("resultsParams.set('returnTo', returnTo)");

    // Screen 9 honors returnTo on close button and forwards returnTo to Solutions & follow-up drills
    expect(screen9).toContain('onClick={() => navigate(returnTo)}');
    expect(screen9).toContain("params.set('returnTo', returnTo)");

    // Screen 25 preserves returnTo back to Practice Results
    expect(screen25).toContain('/practice/results?returnTo=');
    expect(screen25).toContain("params.set('returnTo', queryReturnTo)");
  });
});
