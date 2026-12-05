import { describe, expect, it } from 'vitest';
import {
  buildPracticeAiConfigFromOnboarding,
  getDynamicTroubleTopicsForWeakSubjects,
} from './sabiAiPracticeConfig';
import {
  buildSmartPracticeDeck,
  loadSavedPracticeSubjects,
  savePracticeSubjectsPref,
  togglePracticeSubjectSelection,
} from './smartPracticeSession';

describe('Stage 3: Multi-Select Onboarding & Multi-Subject Smart Practice', () => {
  it('dynamically generates weak topic groups in Step 7 exclusively from the weak subjects chosen in Step 5', () => {
    const groupsForTwo = getDynamicTroubleTopicsForWeakSubjects(
      ['Physics', 'Chemistry'],
      ['English Language', 'Mathematics', 'Physics', 'Chemistry']
    );

    expect(groupsForTwo.map((g) => g.subjectCanonical)).toEqual(['Physics', 'Chemistry']);
    expect(groupsForTwo[0].topics).toContain('Electricity & Circuits');
    expect(groupsForTwo[1].topics).toContain('Organic Chemistry & Alkanes');

    const groupsForThree = getDynamicTroubleTopicsForWeakSubjects(
      ['English Language', 'Mathematics', 'Biology'],
      ['English Language', 'Mathematics', 'Biology', 'Chemistry']
    );
    expect(groupsForThree.map((g) => g.subjectCanonical)).toEqual([
      'English Language',
      'Mathematics',
      'Biology',
    ]);
  });

  it('boosts AI practice config subject levels for all selected prioritySubjects and includes all troubleTopics', () => {
    const config = buildPracticeAiConfigFromOnboarding({
      chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
      prioritySubjects: ['Physics', 'Chemistry'],
      prioritySubject: 'Physics',
      troubleTopics: [
        'Electricity & Circuits',
        'Organic Chemistry & Alkanes',
        'Stoichiometry & Mole Concept',
      ],
      troubleTopic: 'Electricity & Circuits, Organic Chemistry & Alkanes',
      subjectConfidence: {
        'English Language': 4,
        Mathematics: 3,
        Physics: 2,
        Chemistry: 3,
      },
    });

    expect(config.focusSubjectCanonical).toBe('Physics');
    expect(config.subjectLevels['Physics']).toBe('sprint');
    expect(config.subjectLevels['Chemistry']).toBe('deep');
    expect(config.focusTopics).toContain('Electricity & Circuits');
    expect(config.focusTopics).toContain('Organic Chemistry & Alkanes');
    expect(config.focusTopics).toContain('Stoichiometry & Mole Concept');
  });

  it('supports toggling 1, 2, 3, or 4 subjects in Smart Practice while preventing 0-subject selection', () => {
    const available = ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

    // Start with 1 subject, toggle 2nd and 3rd on
    const afterSecond = togglePracticeSubjectSelection(['Physics'], 'Chemistry', available);
    expect(afterSecond).toEqual(['Physics', 'Chemistry']);

    const afterThird = togglePracticeSubjectSelection(afterSecond, 'Mathematics', available);
    expect(afterThird).toEqual(['Physics', 'Chemistry', 'Mathematics']);

    // Toggling off when multiple are selected removes the subject
    const backToTwo = togglePracticeSubjectSelection(afterThird, 'Physics', available);
    expect(backToTwo).toEqual(['Chemistry', 'Mathematics']);

    const backToOne = togglePracticeSubjectSelection(backToTwo, 'Chemistry', available);
    expect(backToOne).toEqual(['Mathematics']);

    // Toggling the last remaining subject keeps at least 1 selected
    const neverZero = togglePracticeSubjectSelection(backToOne, 'Mathematics', available);
    expect(neverZero).toEqual(['Mathematics']);

    // Persistence round-trip
    savePracticeSubjectsPref(['Physics', 'Chemistry']);
    expect(loadSavedPracticeSubjects(available)).toEqual(['Physics', 'Chemistry']);
  });

  it('builds Smart Practice decks strictly filtered to the 1, 2, or 3 selected subjects', () => {
    const allChosen = ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

    const singleDeck = buildSmartPracticeDeck('Physics', allChosen, {
      selectedSubjects: ['Physics'],
    });
    expect(singleDeck.length).toBeGreaterThan(0);
    expect(new Set(singleDeck.map((q) => q.subjectCanonical))).toEqual(new Set(['Physics']));

    const dualDeck = buildSmartPracticeDeck('Physics', allChosen, {
      selectedSubjects: ['Physics', 'Chemistry'],
    });
    expect(dualDeck.length).toBeGreaterThan(0);
    for (const q of dualDeck) {
      expect(['Physics', 'Chemistry']).toContain(q.subjectCanonical);
    }

    const tripleDeck = buildSmartPracticeDeck('English Language', allChosen, {
      selectedSubjects: ['English Language', 'Mathematics', 'Physics'],
    });
    expect(tripleDeck.length).toBeGreaterThan(0);
    for (const q of tripleDeck) {
      expect(['English Language', 'Mathematics', 'Physics']).toContain(q.subjectCanonical);
    }
  });
});
