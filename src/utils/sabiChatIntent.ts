export type SabiChatIntent =
  | 'greeting'
  | 'acknowledgement'
  | 'coaching'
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

const COACHING_PATTERN =
  /\b(?:confused|don'?t\s+know\s+where\s+to\s+start|where\s+to\s+start|what\s+should\s+i\s+(?:read|study|do)|study\s+plan|revision\s+plan|timetable|schedule|how\s+am\s+i\s+doing|my\s+progress|my\s+(?:weak|mistakes?|score|accuracy)|days?\s+(?:to|left\s+for)\s+jamb|countdown|overwhelmed|ready\s+for\s+jamb)\b/i;

const VISUAL_REQUEST_PATTERN =
  /\b(?:plot|graph|draw|sketch|chart|pie\s+chart|bar\s+chart|line\s+graph|histogram|diagram|shape|curve|parabola|hyperbola|linear\s+graph|supply\s*(?:and|&)\s*demand|equilibrium|venn\s+diagram|number\s+line|triangle|circle|chord|tangent|sector|cylinder|cone|circuit|wave|bohr|table|compare|comparison|contrast|vs\.?)\b/i;

const EXPLICIT_VISUAL_VERB =
  /^(?:please\s+|can\s+you\s+|could\s+you\s+|help\s+me\s+)?(?:plot|graph|draw|sketch|illustrate|compare)\b|\b(?:pie\s+chart|bar\s+chart|line\s+graph|histogram|venn\s+diagram|number\s+line|supply\s*(?:and|&)\s*demand|in\s+a\s+(?:table|chart|graph|diagram))\b/i;

const PROBLEM_SOLVE_PATTERN =
  /(?:=|\^|\$\$|\$|Options?\s*:?\s*A\)|[A-D]\)\s*\S|\b(?:solve|calculate|compute|find\s+the\s+(?:value|roots?|area|volume|perimeter|gradient|equation|velocity|acceleration|moles?|mass|ph|concentration|mean|median|mode|probability|equilibrium)|evaluate|simplify|factori[sz]e|differentiate|integrate|balance\s+the\s+equation|derive|proof|prove)\b)/i;

const CONCEPT_PATTERN =
  /^\s*(?:what\s+is|what\s+are|define|explain|meaning\s+of|how\s+does|how\s+do|why\s+does|why\s+is|state\s+the|list\s+the|give\s+me\s+examples?\s+of|summarize|summary\s+of|difference\s+between)\b/i;

/**
 * Classifies an incoming SABI Assistant chat turn so conversational greetings,
 * quick confirmations, study coaching, visual requests, conceptual questions,
 * and full step-by-step problem solving each receive an appropriate response format.
 */
export function classifySabiChatIntent(
  lastUserText: string,
  messages: Array<{ role?: string; sender?: string; text?: string; content?: string }> = []
): SabiChatIntentResult {
  const cleaned = String(lastUserText || '').trim();
  const nonEmptyHistory = messages.filter(
    (m) => m && String(m.text || m.content || '').trim().length > 0
  );
  const previousTurns = nonEmptyHistory.slice(0, -1);
  const lastAssistantTurn = [...previousTurns]
    .reverse()
    .find((m) => m.role === 'assistant' || m.sender === 'sabi' || m.sender === 'assistant');
  const hasPriorAssistantTurn = Boolean(lastAssistantTurn);
  const priorAssistantQuestion = lastAssistantTurn
    ? String(lastAssistantTurn.text || lastAssistantTurn.content || '').slice(-320)
    : undefined;

  if (!cleaned || GREETING_PATTERN.test(cleaned)) {
    return { intent: 'greeting', hasPriorAssistantTurn, priorAssistantQuestion };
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

  if (PROBLEM_SOLVE_PATTERN.test(cleaned)) {
    return { intent: 'problem_solve', hasPriorAssistantTurn, priorAssistantQuestion };
  }

  if (CONCEPT_PATTERN.test(cleaned)) {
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
