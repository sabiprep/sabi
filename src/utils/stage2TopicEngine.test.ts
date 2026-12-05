import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildSmartPracticeDeck,
  buildSmartPracticeSessionSignature,
  mergeLiveQuestionsIntoDeck,
  normalizeTopicDrillCount,
  resolveActivityDrivenScope,
  type PracticeFeedQuestion,
} from './smartPracticeSession';
import {
  buildAiTuneDirective,
  getDefaultPracticeAiConfig,
  syncPracticeAiConfigWithSubjects,
} from './sabiAiPracticeConfig';
import { resolveAdaptiveTargetTier } from './adaptiveTwinEngine';
import { buildClientVerifiedTwinFallback } from './sabiAiTutorClient';
import { topicsMatch } from './topicAliasMapper';

const DEFAULT_SUBJECTS = ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

describe('Stage 2 Engines — Topic Drill (15/20/30), Activity-Driven Scope, AI Tune & 14-Subject Anchor', () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    storage.clear();
    const mockStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
      clear: () => storage.clear(),
    };
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
      localStorage: mockStorage,
    });
    vi.stubGlobal('localStorage', mockStorage);
  });

  it('resolves scope automatically from user intent without forcing merged default', () => {
    // Specific topic or topicLock always resolves to single
    expect(
      resolveActivityDrivenScope({
        topic: 'Electrolysis & Redox',
        topicLock: true,
        selectedSubjectsCount: 4,
      })
    ).toBe('single');

    // Daily failure defaults to single unless merged is explicitly requested
    expect(
      resolveActivityDrivenScope({
        mode: 'daily-failure',
        selectedSubjectsCount: 4,
      })
    ).toBe('single');

    // Single subject selection resolves to single
    expect(
      resolveActivityDrivenScope({
        selectedSubjectsCount: 1,
      })
    ).toBe('single');

    // Ambiguous / empty launch never forces merged
    expect(resolveActivityDrivenScope({})).toBe('single');

    // Multi-subject explicitly chosen resolves to merged
    expect(
      resolveActivityDrivenScope({
        explicitScope: 'merged',
        selectedSubjectsCount: 3,
      })
    ).toBe('merged');
    expect(
      resolveActivityDrivenScope({
        selectedSubjectsCount: 2,
      })
    ).toBe('merged');
  });

  it('normalizes 15 / 20 / 30 topic drill question counts and builds locked session signatures', () => {
    expect(normalizeTopicDrillCount('15')).toBe(15);
    expect(normalizeTopicDrillCount('20')).toBe(20);
    expect(normalizeTopicDrillCount('30')).toBe(30);
    expect(normalizeTopicDrillCount('99', 15)).toBe(15);
    expect(normalizeTopicDrillCount(undefined, 20)).toBe(20);

    const sig15 = buildSmartPracticeSessionSignature({
      scope: 'single',
      mode: 'standard',
      focusSubject: 'Chemistry',
      preferredTopic: 'Electrolysis',
      topicLock: true,
      targetQuestionCount: 15,
      selectedSubjects: ['Chemistry'],
    });
    const sig30 = buildSmartPracticeSessionSignature({
      scope: 'single',
      mode: 'standard',
      focusSubject: 'Chemistry',
      preferredTopic: 'Electrolysis',
      topicLock: true,
      targetQuestionCount: 30,
      selectedSubjects: ['Chemistry'],
    });

    expect(sig15).not.toBe(sig30);
    expect(sig15).toContain('locked::15');
    expect(sig30).toContain('locked::30');
  });

  it('locks buildSmartPracticeDeck strictly to focusSubject + topicMatch when topicLock is enabled', () => {
    const deck = buildSmartPracticeDeck('Chemistry', DEFAULT_SUBJECTS, {
      scope: 'single',
      mode: 'standard',
      preferredTopic: 'Electrolysis & Redox',
      topicLock: true,
      questionTarget: 15,
    });

    expect(deck.length).toBeGreaterThan(0);
    expect(deck.every((q) => q.subjectCanonical === 'Chemistry')).toBe(true);
    expect(
      deck.every((q) =>
        topicsMatch('Chemistry', q.topicLabel, 'Electrolysis & Redox', q.question)
      )
    ).toBe(true);
  });

  it('rejects cross-subject or off-topic live questions in mergeLiveQuestionsIntoDeck under guard', () => {
    const baseDeck: PracticeFeedQuestion[] = [
      {
        id: 'chem-1',
        subjectCanonical: 'Chemistry',
        subjectLabel: 'Chemistry',
        topicLabel: 'Electrolysis & Redox',
        question: 'What happens at the anode during electrolysis?',
        options: { A: 'Oxidation', B: 'Reduction', C: 'Neutralization', D: 'Precipitation' },
        answer: 'A',
        explanationShort: 'Oxidation occurs at the anode.',
        explanationFull: 'Oxidation occurs at the anode.',
        explanationPidgin: 'Oxidation dey happen for anode.',
      },
    ];

    const incomingMixed: PracticeFeedQuestion[] = [
      {
        id: 'phy-leak-1',
        subjectCanonical: 'Physics',
        subjectLabel: 'Physics',
        topicLabel: 'Optics',
        question: 'What is the focal length of a converging lens?',
        options: { A: '10 cm', B: '20 cm', C: '30 cm', D: '40 cm' },
        answer: 'B',
        explanationShort: 'Lens formula.',
        explanationFull: 'Lens formula.',
        explanationPidgin: 'Lens formula.',
      },
      {
        id: 'chem-wrong-topic',
        subjectCanonical: 'Chemistry',
        subjectLabel: 'Chemistry',
        topicLabel: 'Organic Chemistry',
        question: 'Which functional group characterizes alkanoic acids?',
        options: { A: '-OH', B: '-COOH', C: '-CHO', D: '-NH2' },
        answer: 'B',
        explanationShort: 'Carboxyl group.',
        explanationFull: 'Carboxyl group.',
        explanationPidgin: 'Carboxyl group.',
      },
      {
        id: 'chem-valid-2',
        subjectCanonical: 'Chemistry',
        subjectLabel: 'Chemistry',
        topicLabel: 'Electrolysis',
        question: 'Which ion migrates to the cathode during electrolysis of dilute sulfuric acid?',
        options: { A: 'H+', B: 'OH-', C: 'SO4^2-', D: 'Cl-' },
        answer: 'A',
        explanationShort: 'Cations move to the cathode.',
        explanationFull: 'Hydrogen ions migrate to the cathode.',
        explanationPidgin: 'H+ ion dey go cathode.',
      },
    ];

    const merged = mergeLiveQuestionsIntoDeck(baseDeck, incomingMixed, 0, 'twin2', {
      scope: 'single',
      focusSubject: 'Chemistry',
      topicLock: true,
      preferredTopic: 'Electrolysis',
    });

    expect(merged.map((q) => q.id)).toEqual(['chem-1', 'chem-valid-2']);
  });

  it('wires AI Studio Tune difficultyPosture, subject weights, and Screen 19 subject sync', () => {
    const confidenceTier = resolveAdaptiveTargetTier({
      subjectCanonical: 'Physics',
      difficultyPosture: 'confidence',
    });
    expect(confidenceTier.targetTier).toBe('twin1');

    const challengeTier = resolveAdaptiveTargetTier({
      subjectCanonical: 'Physics',
      difficultyPosture: 'challenge',
    });
    expect(challengeTier.targetTier).toBe('twin3');

    const synced = syncPracticeAiConfigWithSubjects(
      ['English Language', 'Economics', 'Government', 'Literature-in-English'],
      'Amaka',
      'Economics'
    );
    expect(synced.focusSubjectCanonical).toBe('Economics');
    expect(Object.keys(synced.subjectLevels)).toEqual([
      'English Language',
      'Economics',
      'Government',
      'Literature-in-English',
    ]);
    expect(synced.blueprint?.recommendedSubjectCanonical).toBe('Economics');

    const directive = buildAiTuneDirective(
      getDefaultPracticeAiConfig(DEFAULT_SUBJECTS, 'Mathematics')
    );
    expect(directive?.difficultyPosture).toBe('adaptive');
    expect(directive?.focusTopics?.length).toBeGreaterThan(0);
  });

  it('keeps client verified twin fallback strictly anchored to non-core subjects and topicLock', () => {
    const econFallback = buildClientVerifiedTwinFallback({
      subject: 'Economics',
      topic: 'Demand, Supply & Elasticity',
      topicLock: true,
      targetTier: 'twin1',
    });
    expect(econFallback.question.subject).toBe('Economics');
    expect(econFallback.question.topic).toBe('Demand, Supply & Elasticity');
    expect(econFallback.question.variant).toBe('twin1');

    const govFallback = buildClientVerifiedTwinFallback({
      subject: 'Government',
      topic: 'Nigerian Federalism',
      topicLock: true,
      targetTier: 'twin3',
    });
    expect(govFallback.question.subject).toBe('Government');
    expect(govFallback.question.topic).toBe('Nigerian Federalism');
    expect(govFallback.question.variant).toBe('twin3');
  });
});
