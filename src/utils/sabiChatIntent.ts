export type SabiChatIntent =
  | 'greeting'
  | 'acknowledgement'
  | 'coaching'
  | 'practice_directory'
  | 'visual_request'
  | 'concept_or_comparison'
  | 'problem_solve';

export interface SabiChatIntentResult {
  intent: SabiChatIntent;
  hasPriorAssistantTurn: boolean;
  priorAssistantQuestion?: string;
}

const GREETING_PATTERN =
  /^(?:hi+|hello+|hey+|yo+|sup+|good\s*(?:morning|afternoon|evening|day)|how\s*far|how\s*are\s*you|how\s*you\s*dey|wetin\s*dey|what'?s\s*up|greetings|sabi)(?:\s+(?:sabi|ai|tutor|bro|boss|there|friend|pal|ma|sir))?[!?.~\s]*$/i;

const ACKNOWLEDGEMENT_PATTERN =
  /^(?:yes+|yeah+|yep+|yup+|ok(?:ay)?|sure|alright|fine|cool|nice|great|thanks?(?:\s+you)?|thank\s*you|noted|got\s*it|understood|go\s*ahead|continue|proceed|please\s*do|let'?s\s*go|oya(?:\s+na)?|abeg)[!?.~\s]*$/i;

const AFFIRMATIVE_FOLLOWUP_PATTERN =
  /^(?:yes+(?:\s+please)?|yeah+|yep+|yup+|ok(?:ay)?|sure|alright|go\s*ahead|please\s*do|let'?s\s*go|let'?s\s*(?:practice|do\s+it|start)|bring\s+it(?:\s+on)?|start(?:\s+now)?|oya(?:\s+na)?|abeg)[!?.~\s]*$/i;

const ASSISTANT_OFFERED_PRACTICE_PATTERN =
  /\b(?:practice\s+(?:a\s+few|some|more)?\s*(?:examples?|questions?|drills?|together)?|try\s+(?:a\s+few|some)\s+(?:more\s+)?examples?|like\s+(?:a\s+)?(?:quiz|practice|drill|questions?)|test\s+yourself|open\s+(?:the\s+)?smart\s+practice|ready\s+for\s+(?:some\s+|a\s+)?(?:practice|questions?|quiz))\b/i;

const COACHING_PATTERN =
  /\b(?:confused|don'?t\s+know\s+where\s+to\s+start|where\s+to\s+start|what\s+should\s+i\s+(?:read|study|do)|study\s+plan|revision\s+plan|timetable|schedule|how\s+am\s+i\s+doing|my\s+progress|my\s+(?:weak|mistakes?|score|accuracy)|days?\s+(?:to|left\s+for)\s+jamb|countdown|overwhelmed|ready\s+for\s+jamb)\b/i;

const PASTED_MCQ_GUARD =
  /(?:Options?\s*:?\s*A\)|[A-D]\)\s*\S[\s\S]*[B-D]\)\s*\S|\b(?:why\s+is\s+option|explain\s+this\s+question|what\s+is\s+the\s+answer\s+to\s+this)\b)/i;

const BULK_PRACTICE_SET_PATTERN =
  /\b(?:(?:1[0-9]|[2-9]0?|[5-9])\s*(?:practice\s+)?(?:questions?|mcqs?|drills?)|smart\s+practice|practice\s+directory|quiz\s+me|test\s+me|drill\s+me|set\s+of\s+questions?|multiple\s+questions?|past\s+questions?\s+to\s+(?:practice|try))\b/i;

const FORM_AND_SOLVE_GUARD =
  /(?:\b(?:form|formulate|create|make|craft|write|invent|compose|give\s+me)\s+(?:a|an|one|1)\b[\s\S]{0,65}\b(?:question|problem|example)\b[\s\S]{0,65}\b(?:and\s+)?(?:solve|answer|work\s+it\s+out|explain|show\s+(?:the\s+)?(?:steps|working|solution)|step[- ]by[- ]step)\b|\b(?:solve\s+it|work\s+it\s+out|with\s+(?:full\s+)?(?:solution|steps|working))\b)/i;

const EXPLICIT_PRACTICE_REQUEST_PATTERN =
  /(?:\b(?:create|generate|prepare|make|set\s*up|setup|build|give|send|bring|drop|ask|need|want|provide|formulate|craft|write)\b[\s\S]{0,65}\b(?:questions?|quiz|quizzes|drills?|practice|tests?|cbt|directory|examples?\s+to\s+solve)\b|\b(?:quiz\s+me|test\s+me|drill\s+me|smart\s+practice|practice\s+directory|practice\s+questions?|jamb\s+questions?|utme\s+questions?|past\s+questions?)\b|\b(?:let'?s|can\s+(?:we|i)|want\s+to|need\s+to|help\s+me|ready\s+to)\s+practice\b|\b\d{1,2}\s*(?:practice\s+)?questions?\s+(?:on|about|for)\b)/i;

const VISUAL_REQUEST_PATTERN =
  /\b(?:plot|graph|draw|sketch|chart|pie\s+chart|bar\s+chart|line\s+graph|histogram|diagram|shape|curve|parabola|hyperbola|linear\s+graph|supply\s*(?:and|&)\s*demand|equilibrium|venn\s+diagram|number\s+line|triangle|circle|chord|tangent|sector|cylinder|cone|circuit|wave|bohr|table|compare|comparison|contrast|vs\.?)\b/i;

const EXPLICIT_VISUAL_VERB =
  /^(?:please\s+|can\s+you\s+|could\s+you\s+|help\s+me\s+)?(?:plot|graph|draw|sketch|illustrate|compare)\b|\b(?:pie\s+chart|bar\s+chart|line\s+graph|histogram|venn\s+diagram|number\s+line|supply\s*(?:and|&)\s*demand|in\s+a\s+(?:table|chart|graph|diagram))\b/i;

const PROBLEM_SOLVE_PATTERN =
  /(?:=|\^|\$\$|\$|Options?\s*:?\s*A\)|[A-D]\)\s*\S|\b(?:solve|calculate|compute|find\s+the\s+(?:value|roots?|area|volume|perimeter|gradient|equation|velocity|acceleration|moles?|mass|ph|concentration|mean|median|mode|probability|equilibrium|limit|limits|derivative|integral|turning\s+point|stationary\s+point|maximum|minimum)|evaluate|simplify|factori[sz]e|differentiate|integrate|calculus|dy\/dx|d\/dx|derivative|integral|balance\s+the\s+equation|derive|proof|prove)\b)/i;

const URL_IN_PROMPT_PATTERN = /https?:\/\/[^\s<>"')]+/i;

const CONCEPT_PATTERN =
  /^\s*(?:what\s+is|what\s+are|define|explain|meaning\s+of|how\s+does|how\s+do|why\s+does|why\s+is|state\s+the|list\s+the|give\s+me\s+examples?\s+of|summarize|summarise|summary\s+of|read|check|analyze|analyse|difference\s+between)\b/i;

/**
 * Classifies an incoming SABI Assistant chat turn so conversational greetings,
 * quick confirmations, practice directory generation requests, study coaching,
 * visual requests, conceptual questions, and full step-by-step problem solving
 * each receive an appropriate response format.
 */
export function classifySabiChatIntent(
  lastUserText: string,
  messages: Array<{ role?: string; sender?: string; text?: string; content?: string }> = []
): SabiChatIntentResult {
  const cleaned = String(lastUserText || '').trim();
  const nonEmptyHistory = messages.filter(
    (m) => m && String(m.text || m.content || '').trim().length > 0
  );
  const lastTurn = nonEmptyHistory[nonEmptyHistory.length - 1];
  const lastTurnText = lastTurn ? String(lastTurn.text || lastTurn.content || '').trim() : '';
  const historyBeforeCurrent =
    lastTurn &&
    (lastTurn.role === 'user' || lastTurn.sender === 'user') &&
    lastTurnText === cleaned
      ? nonEmptyHistory.slice(0, -1)
      : nonEmptyHistory;

  const lastAssistantTurn = [...historyBeforeCurrent]
    .reverse()
    .find((m) => m.role === 'assistant' || m.sender === 'sabi' || m.sender === 'assistant');
  const hasPriorAssistantTurn = Boolean(lastAssistantTurn);
  const priorAssistantFull = lastAssistantTurn
    ? String(lastAssistantTurn.text || lastAssistantTurn.content || '')
    : '';
  const priorAssistantQuestion = priorAssistantFull
    ? priorAssistantFull.slice(-320)
    : undefined;

  if (!cleaned || GREETING_PATTERN.test(cleaned)) {
    return { intent: 'greeting', hasPriorAssistantTurn, priorAssistantQuestion };
  }

  const wantsSingleQuestionSolved =
    FORM_AND_SOLVE_GUARD.test(cleaned) && !BULK_PRACTICE_SET_PATTERN.test(cleaned);

  if (
    !PASTED_MCQ_GUARD.test(cleaned) &&
    !wantsSingleQuestionSolved &&
    (EXPLICIT_PRACTICE_REQUEST_PATTERN.test(cleaned) ||
      (hasPriorAssistantTurn &&
        AFFIRMATIVE_FOLLOWUP_PATTERN.test(cleaned) &&
        ASSISTANT_OFFERED_PRACTICE_PATTERN.test(priorAssistantFull)))
  ) {
    return { intent: 'practice_directory', hasPriorAssistantTurn, priorAssistantQuestion };
  }

  if (ACKNOWLEDGEMENT_PATTERN.test(cleaned)) {
    return { intent: 'acknowledgement', hasPriorAssistantTurn, priorAssistantQuestion };
  }

  if (COACHING_PATTERN.test(cleaned)) {
    return { intent: 'coaching', hasPriorAssistantTurn, priorAssistantQuestion };
  }

  if (EXPLICIT_VISUAL_VERB.test(cleaned)) {
    return { intent: 'visual_request', hasPriorAssistantTurn, priorAssistantQuestion };
  }

  if (VISUAL_REQUEST_PATTERN.test(cleaned) && !PROBLEM_SOLVE_PATTERN.test(cleaned)) {
    return { intent: 'visual_request', hasPriorAssistantTurn, priorAssistantQuestion };
  }

  if (wantsSingleQuestionSolved || PROBLEM_SOLVE_PATTERN.test(cleaned)) {
    return { intent: 'problem_solve', hasPriorAssistantTurn, priorAssistantQuestion };
  }

  if (CONCEPT_PATTERN.test(cleaned) || URL_IN_PROMPT_PATTERN.test(cleaned)) {
    return { intent: 'concept_or_comparison', hasPriorAssistantTurn, priorAssistantQuestion };
  }

  if (VISUAL_REQUEST_PATTERN.test(cleaned)) {
    return { intent: 'visual_request', hasPriorAssistantTurn, priorAssistantQuestion };
  }

  if (cleaned.split(/\s+/).length <= 5 && !/[0-9?=]/.test(cleaned)) {
    return { intent: 'concept_or_comparison', hasPriorAssistantTurn, priorAssistantQuestion };
  }

  return { intent: 'problem_solve', hasPriorAssistantTurn, priorAssistantQuestion };
}

export interface AssistantGroundingSource {
  title: string;
  url: string;
  domain?: string;
}

export interface AssistantLauncherCard {
  id: string;
  kind: 'smart' | 'custom' | 'cbt';
  title: string;
  subtitle: string;
  route: string;
  ctaLabel: string;
  subject?: string;
  topic?: string;
}

/**
 * Generates contextual Smart Practice, Custom Practice, and CBT Mock Exam launcher cards
 * for SABI AI replies based on the active subject, topic, and conversational intent.
 */
export function buildAssistantActionLaunchers(input: {
  intent: SabiChatIntent;
  subject?: string;
  topic?: string;
  promptText?: string;
  isAutomatedCoach?: boolean;
}): AssistantLauncherCard[] {
  const rawSubject = String(input.subject || '').trim();
  const hasSpecificSubject =
    Boolean(rawSubject) && rawSubject.toLowerCase() !== 'all subjects' && rawSubject.toLowerCase() !== 'jamb utme';
  const topic = String(input.topic || '').trim();
  const hasSpecificTopic = Boolean(topic) && topic.toLowerCase() !== 'core syllabus';
  const promptLower = String(input.promptText || '').toLowerCase();

  const wantsExamOrMock = /\b(cbt|mock|exam|timed|180|simulation|time management|countdown|days)\b/i.test(promptLower);
  const wantsCustomDrill = /\b(custom|filter|year|past question|topic drill|specific topic)\b/i.test(promptLower);

  // Avoid cluttering trivial greetings or 1-word acknowledgements unless explicitly coach/practice focused
  if (
    !input.isAutomatedCoach &&
    (input.intent === 'greeting' || input.intent === 'acknowledgement') &&
    !hasSpecificSubject &&
    !wantsExamOrMock
  ) {
    return [];
  }

  const subjectDisplay = hasSpecificSubject ? rawSubject : 'All 4 Subjects';
  const smartParams = new URLSearchParams({
    pace: 'smart',
    count: '15',
    returnTo: '/assistant',
    fresh: '1',
  });
  if (hasSpecificSubject) {
    smartParams.set('scope', 'single');
    smartParams.set('focus', rawSubject);
    if (hasSpecificTopic) {
      smartParams.set('topic', topic);
      smartParams.set('topicLock', '1');
    }
  } else {
    smartParams.set('scope', 'all');
  }

  const smartRoute = hasSpecificSubject
    ? `/practice/session?${smartParams.toString()}`
    : '/practice/setup';

  const customParams = new URLSearchParams();
  if (hasSpecificSubject) customParams.set('subject', rawSubject);
  if (hasSpecificTopic) customParams.set('topic', topic);
  const customQuery = customParams.toString();
  const customRoute = customQuery ? `/practice/custom?${customQuery}` : '/practice/custom';

  const cbtParams = new URLSearchParams();
  if (hasSpecificSubject) cbtParams.set('subject', rawSubject);
  const cbtQuery = cbtParams.toString();
  const cbtRoute = cbtQuery ? `/cbt?${cbtQuery}` : '/cbt';

  const cards: AssistantLauncherCard[] = [
    {
      id: `launcher-smart-${rawSubject || 'all'}-${topic || 'core'}`,
      kind: 'smart',
      title: hasSpecificTopic ? `Smart Practice · ${topic}` : `Smart Practice · ${subjectDisplay}`,
      subtitle: hasSpecificSubject
        ? `Adaptive 15Q drill with instant solutions`
        : `Adaptive mixed drill across your 4 subjects`,
      route: smartRoute,
      ctaLabel: 'Start Smart',
      ...(hasSpecificSubject ? { subject: rawSubject } : {}),
      ...(hasSpecificTopic ? { topic } : {}),
    },
    {
      id: `launcher-custom-${rawSubject || 'all'}-${topic || 'core'}`,
      kind: 'custom',
      title: `Custom Practice`,
      subtitle: hasSpecificSubject
        ? `Filter ${rawSubject} by year, difficulty & topic`
        : `Choose subjects, topics & question count`,
      route: customRoute,
      ctaLabel: 'Customize',
      ...(hasSpecificSubject ? { subject: rawSubject } : {}),
      ...(hasSpecificTopic ? { topic } : {}),
    },
    {
      id: `launcher-cbt-${rawSubject || 'all'}`,
      kind: 'cbt',
      title: wantsExamOrMock ? 'Full UTME CBT Mock' : 'Timed CBT Simulator',
      subtitle: 'Strict 180Q / 120-min JAMB exam pacing',
      route: cbtRoute,
      ctaLabel: 'Open CBT',
      ...(hasSpecificSubject ? { subject: rawSubject } : {}),
    },
  ];

  // Prioritize order dynamically so the most relevant card comes first
  if (wantsExamOrMock || input.intent === 'coaching') {
    return [cards[0], cards[2], cards[1]];
  }
  if (wantsCustomDrill) {
    return [cards[1], cards[0], cards[2]];
  }
  return cards;
}

