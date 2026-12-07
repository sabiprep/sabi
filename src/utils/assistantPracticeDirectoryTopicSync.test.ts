import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { inferSubjectAndTopicFromConversation } from './topicAliasMapper';
import { classifySabiChatIntent } from './sabiChatIntent';
import {
  buildClientSyllabusChatReply,
  detectPracticeDirectoryIntent,
  prepareAssistantPracticeDirectory,
} from './sabiAiTutorClient';
import { buildSyllabusFallbackChatReply } from '../../server/ai/tutorService';

vi.mock('./apiClient', () => ({
  apiPostJson: vi.fn(async () => ({ ok: false, status: 503, data: null })),
}));

describe('SABI Assistant Practice Directory Topic Sync & Auto-Creation', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('infers Chemistry / Atomic Structure & Bonding from electron prompts even when All Subjects is active and English Language is first', () => {
    const singleTurn = inferSubjectAndTopicFromConversation({
      selectedSubject: 'All Subjects',
      prompt: 'explain electrons',
      chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
    });
    expect(singleTurn.wasInferred).toBe(true);
    expect(singleTurn.subjectCanonical).toBe('Chemistry');
    expect(singleTurn.topicLabel).toBe('Atomic Structure & Bonding');

    const inSimpleEnglish = inferSubjectAndTopicFromConversation({
      selectedSubject: 'All Subjects',
      prompt: 'explain electrons in simple english',
      chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
    });
    expect(inSimpleEnglish.subjectCanonical).toBe('Chemistry');
    expect(inSimpleEnglish.topicLabel).toBe('Atomic Structure & Bonding');

    const followUp = inferSubjectAndTopicFromConversation({
      selectedSubject: 'All Subjects',
      prompt: 'give me practice questions on this',
      recentMessages: [
        { role: 'user', text: 'explain electrons and orbitals' },
        {
          role: 'assistant',
          text: 'Electrons occupy shells and subshells like 1s^2 2s^2 2p^4. Would you like to practice a few more examples together?',
        },
      ],
      chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
    });
    expect(followUp.subjectCanonical).toBe('Chemistry');
    expect(followUp.topicLabel).toBe('Atomic Structure & Bonding');

    const explicitEnglish = inferSubjectAndTopicFromConversation({
      selectedSubject: 'All Subjects',
      prompt: 'give me practice questions on English',
      chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
    });
    expect(explicitEnglish.subjectCanonical).toBe('English Language');
  });

  it('detects explicit and affirmative follow-up practice directory requests while excluding pasted MCQs', () => {
    expect(detectPracticeDirectoryIntent('give me practice questions on electrons')).toEqual({
      wantsPracticeDirectory: true,
      requestedCount: 15,
    });
    expect(detectPracticeDirectoryIntent('ask me practice questions')).toEqual({
      wantsPracticeDirectory: true,
      requestedCount: 15,
    });
    expect(detectPracticeDirectoryIntent('send me 20 questions on electrolysis')).toEqual({
      wantsPracticeDirectory: true,
      requestedCount: 20,
    });
    expect(detectPracticeDirectoryIntent('prepare 30 practice drills on quadratic equations')).toEqual({
      wantsPracticeDirectory: true,
      requestedCount: 30,
    });

    const affirmativeYes = detectPracticeDirectoryIntent('Yes', [
      {
        role: 'assistant',
        text: "So, oxygen's electron configuration is 1s^2 2s^2 2p^4. Would you like to practice a few more examples together?",
      },
      { role: 'user', text: 'Yes' },
    ]);
    expect(affirmativeYes.wantsPracticeDirectory).toBe(true);

    const pastedMcq = detectPracticeDirectoryIntent(
      'Explain why Option B is wrong: Options: A) 12 B) 24 C) 36 D) 48'
    );
    expect(pastedMcq.wantsPracticeDirectory).toBe(false);
    expect(classifySabiChatIntent('Explain why Option B is wrong: Options: A) 12 B) 24 C) 36 D) 48').intent).not.toBe(
      'practice_directory'
    );
  });

  it('builds a Chemistry electron-focused Smart Practice Directory instead of defaulting to English Language', async () => {
    const dir = await prepareAssistantPracticeDirectory({
      prompt: 'give me practice questions on electrons',
      subject: 'All Subjects',
      chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
      language: 'english',
      count: 15,
    });

    expect(dir.subjectCanonical).toBe('Chemistry');
    expect(dir.topicLabel).toBe('Atomic Structure & Bonding');
    expect(dir.questions).toHaveLength(15);
    expect(dir.questions.every((q) => q.subjectCanonical === 'Chemistry')).toBe(true);
    expect(dir.questions.some((q) => q.subjectCanonical === 'English Language')).toBe(false);
    expect(dir.questions[0].question.toLowerCase()).toMatch(/electron|orbital|shell|atomic|proton|neutron/);

    const followUpDir = await prepareAssistantPracticeDirectory({
      prompt: 'Yes',
      subject: 'All Subjects',
      recentMessages: [
        { role: 'user', text: 'teach me electron configuration' },
        {
          role: 'assistant',
          text: 'Would you like to practice a few more examples together?',
        },
      ],
      chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
      language: 'english',
      count: 15,
    });

    expect(followUpDir.subjectCanonical).toBe('Chemistry');
    expect(followUpDir.topicLabel).toBe('Atomic Structure & Bonding');
    expect(followUpDir.questions.every((q) => q.subjectCanonical === 'Chemistry')).toBe(true);
  });

  it('confirms the interactive directory card cleanly on server/client fallbacks and prevents manual question walls on /api/chat', () => {
    const clientReply = buildClientSyllabusChatReply({
      question: 'give me practice questions on electrons',
      subject: 'Chemistry',
      topic: 'Atomic Structure & Bonding',
      firstName: 'Ada',
      hasPreparedDirectory: true,
    });
    expect(clientReply.reply).toContain('Smart Practice Directory');
    expect(clientReply.reply).toContain('Chemistry');
    expect(clientReply.reply).toContain('Atomic Structure & Bonding');
    expect(clientReply.reply).not.toContain('Step 1 — Identify the Governing Principle');

    const serverReply = buildSyllabusFallbackChatReply({
      messages: [
        { role: 'assistant', text: 'Would you like to practice a few more examples together?' },
        { role: 'user', text: 'Yes' },
      ],
      currentSubject: 'Chemistry',
      currentTopic: 'Atomic Structure & Bonding',
      firstName: 'Ada',
    });
    expect(serverReply.reply).toContain('Smart Practice Directory');
    expect(serverReply.reply).toContain('Chemistry');
    expect(serverReply.reply).not.toContain('Step 1 — Identify the Governing Principle');

    const root = process.cwd();
    const serverTs = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
    const screen23 = fs.readFileSync(
      path.join(root, 'src/pages/Screen23SabiAssistantWonderland.tsx'),
      'utf8'
    );
    expect(serverTs).toContain("chatIntent.intent === 'practice_directory'");
    expect(serverTs).toContain('DO NOT manually write out a list of practice questions');
    expect(screen23).toContain('inferSubjectAndTopicFromConversation');
    expect(screen23).toContain('conversationContext');
  });
});
