import { canonicalizeJambSubject } from '../../shared/jamb';
import { getShortSubjectLabel } from '../data/curatedStarterQuestions';
import { apiPutJson, getAccessToken } from './apiClient';
import { requestStudyPlanCoach, type MasterySnapshotInput } from './sabiAiTutorClient';
import {
  getEvidenceGateState,
  getRealUserProgress,
  getSubjectActiveDaysCount,
  getWeightedSubjectTotals,
} from './userProgressStore';
import { classifyMasteryStage, computeBayesianSubjectMastery } from './adaptiveTwinEngine';
import { readScopedItem, writeScopedItem } from './accountStorage';

export type ConcentrationLevel = 'light' | 'balanced' | 'deep' | 'sprint';
export type ConcentrationMode = 'guided_first' | 'blitz_heavy' | 'balanced_mix' | 'cbt_readiness';
export type DifficultyPosture = 'confidence' | 'adaptive' | 'challenge';
export type ExplanationStyle = 'brief' | 'step_by_step' | 'pidgin_friendly';

export interface SabiAiBlueprint {
  headline: string;
  coachSummary: string;
  recommendedSubjectCanonical: string;
  recommendedSubjectLabel: string;
  recommendedTopic: string;
  recommendedPace: 'guided' | 'blitz';
  recommendedMinutes: number;
  dailyXpGoal: number;
  subjectAllocations: {
    subjectCanonical: string;
    subjectLabel: string;
    level: ConcentrationLevel;
    sharePercent: number;
  }[];
  actionSteps: string[];
  generatedAt: string;
  source: 'sabi-ai-api' | 'sabi-ai-engine';
}

export interface SabiPracticeAiConfig {
  focusSubjectCanonical: string;
  focusTopics: string[];
  subjectLevels: Record<string, ConcentrationLevel>;
  concentrationMode: ConcentrationMode;
  difficultyPosture: DifficultyPosture;
  explanationStyle: ExplanationStyle;
  dailyMinutes: number;
  customInstructions: string;
  blueprint: SabiAiBlueprint | null;
}

const STORAGE_KEY = 'sabi_ai_practice_config_v1';

export const SUBJECT_TOPICS_CATALOG: Record<string, string[]> = {
  'English Language': [
    'Antonyms & Synonyms',
    'Comprehension & Summary',
    'Oral Stress & Intonation',
    'Concord & Sentence Structure',
    'Idioms & Figurative Usage',
    'Vocabulary & Registers',
    'Grammar & Mechanics',
    'Prose & Drama Texts',
  ],
  Mathematics: [
    'Laws of Logarithms',
    'Quadratic Equations',
    'Trigonometry & Bearings',
    'Differentiation & Integration',
    'Probability & Statistics',
    'Geometry & Mensuration',
    'Number Bases & Percentages',
    'Sequences & Series',
    'Matrices & Vectors',
    'Binary Operations & Sets',
  ],
  Physics: [
    'Units & Measurement',
    'Projectile Motion & Vectors',
    'Electricity & Circuits',
    'Waves, Optics & Sound',
    'Nuclear & Modern Physics',
    'Thermal Physics & Heat',
    'Magnetism & Electromagnetism',
  ],
  Chemistry: [
    'Periodic Table Trends',
    'Organic Chemistry & Alkanes',
    'Stoichiometry & Mole Concept',
    'Electrolysis & Redox',
    'Acids, Bases & Salts',
    'Atomic Structure & Bonding',
    'States of Matter & Gas Laws',
    'Energetics & Chemical Equilibrium',
    'Separation Techniques & Industry',
  ],
  Biology: [
    'Genetics & Heredity',
    'Cell Structure & Division',
    'Ecology & Ecosystems',
    'Human Transport & Respiration',
    'Evolution & Adaptation',
    'Variety of Organisms',
    'Plant Biology & Nutrition',
    'Microbiology & Health',
  ],
  Economics: [
    'Demand, Supply & Elasticity',
    'National Income Accounting',
    'Money, Banking & Inflation',
    'International Trade',
    'Market Structures',
    'Microeconomics & Production',
    'Macroeconomics & Fiscal Policy',
    'Development & Financial Economics',
  ],
  Government: [
    'Nigerian Federalism',
    'Constitutional Development',
    'Arms of Government',
    'Pre-Colonial Political Systems',
    'International Organizations',
    'Political Concepts & Ideologies',
    'Public Service & Electoral Systems',
    'African Politics & Foreign Policy',
  ],
  'Literature-in-English': [
    'Literary Devices & Figures',
    'African Prose Texts',
    'Drama & Characterization',
    'Unseen Poetry Analysis',
    'Literary Appreciation',
    'Non-African Prose & Drama',
  ],
  Commerce: [
    'Money & Banking Systems',
    'Business Units & Structure',
    'Foreign Trade & Customs',
    'Insurance & Risk',
    'Consumer Protection',
    'Warehousing, Transport & Marketing',
  ],
  Geography: [
    'Map Reading & Contours',
    'Weather, Climate & Vegetation',
    'Rocks & Landforms',
    'Nigerian Population & Trade',
    'GIS & Remote Sensing',
    'Regional & Economic Geography',
  ],
  'Agricultural Science': [
    'Soil Fertility & Management',
    'Crop Production & Pests',
    'Animal Nutrition & Health',
    'Agricultural Economics',
    'Farm Mechanization',
    'Forestry, Genetics & Extension',
  ],
  'Christian Religious Studies': [
    'Synoptic Gospels',
    'Acts of the Apostles',
    'Old Testament Covenants',
    'Epistles & Christian Living',
    'Prophetic Teachings',
  ],
  'Islamic Religious Studies': [
    'Quranic Revelation & Tafsir',
    'Hadith Collections',
    'Fiqh & Ibadah',
    'Islamic History & Caliphs',
    'Moral Teachings in Islam',
  ],
  'Financial Accounting': [
    'Control Accounts',
    'Bank Reconciliation',
    'Depreciation & Final Accounts',
    'Partnership Accounts',
    'Incomplete Records',
    'Double Entry & Ledger Principles',
    'Cash Book & Bank Transactions',
    'Departmental, Branch & Cost Accounts',
    'Not-for-Profit & Sole Trader Accounts',
  ],
  History: [
    'Pre-Colonial Nigerian History',
    'Colonial Administration in Nigeria',
    'Nationalism & Independence',
    'Post-Independence Nigeria',
    'West African & African History',
    'ECOWAS, AU & Global Relations',
  ],
  Yoruba: [
    'Yoruba Phonology & Orthography',
    'Yoruba Grammar & Syntax',
    'Oral Literature (Ewì & Àlọ́)',
    'Written Prose & Drama',
    'Yoruba Culture & Traditions',
    'Translation & Comprehension',
  ],
  Igbo: [
    'Igbo Phonology & Orthography',
    'Igbo Grammar & Morphology',
    'Oral Literature (Ilu & Akụkọ Ifo)',
    'Written Prose & Drama',
    'Omenala (Igbo Culture & Institutions)',
    'Translation & Comprehension',
  ],
  Hausa: [
    'Hausa Phonology & Orthography',
    'Hausa Grammar & Syntax',
    'Oral Literature (Wakoki & Tatsuniya)',
    'Written Prose & Drama',
    "Al'adun Hausawa (Culture & History)",
    'Translation & Comprehension',
  ],
  Music: [
    'Rudiments & Music Notation',
    'Scales, Intervals & Chords',
    'Harmony & Counterpoint',
    'African Traditional Music',
    'Western Music History',
    'Musical Instruments & Acoustics',
  ],
  'Fine Art': [
    'Elements & Principles of Design',
    'Drawing, Painting & Colour Theory',
    'Nigerian Traditional & Contemporary Art',
    'Graphics, Textiles & Ceramics',
    'Sculpture & Art Appreciation',
  ],
  French: [
    'French Comprehension & Vocabulary',
    'French Grammar, Tenses & Agreement',
    'French Phonetics & Pronunciation',
    'Translation (French–English)',
    'Everyday Communication & Francophone Culture',
  ],
  Arabic: [
    'Arabic Comprehension & Vocabulary',
    'Arabic Grammar (Nahw & Sarf)',
    'Arabic Literature & Poetry',
    'Translation (Arabic–English)',
    'Islamic & Arabic Cultural Texts',
  ],
  'Home Economics': [
    'Food, Nutrition & Meal Planning',
    'Clothing, Textiles & Garment Care',
    'Family Living & Child Development',
    'Home Management & Consumer Education',
    'Housing, Interior & Sanitation',
  ],
};

const LEVEL_WEIGHTS: Record<ConcentrationLevel, number> = {
  light: 1,
  balanced: 2,
  deep: 3.5,
  sprint: 5,
};

export function getTopicsForSubject(canonical: string): string[] {
  const resolved = canonicalizeJambSubject(canonical || '') || canonical;
  return (
    SUBJECT_TOPICS_CATALOG[resolved] ||
    SUBJECT_TOPICS_CATALOG[canonical] || [
      'Core Foundations',
      'High-Yield Past Questions',
      'Problem Solving & Speed',
      'Common JAMB Traps',
    ]
  );
}

/**
 * Dynamically builds the grouped weak-topic catalog shown on Onboarding Step 7
 * based on the exact weak/priority subjects the student selected in Step 5.
 */
export function getDynamicTroubleTopicsForWeakSubjects(
  weakSubjects: string[],
  fallbackSubjects: string[] = ['English Language', 'Mathematics', 'Physics', 'Chemistry']
): {
  subjectCanonical: string;
  subjectLabel: string;
  topics: string[];
}[] {
  const cleanedWeak = weakSubjects
    .map((s) => s.trim())
    .filter(Boolean);
  const activeSubjects =
    cleanedWeak.length > 0
      ? Array.from(new Set(cleanedWeak))
      : Array.from(new Set(fallbackSubjects.filter(Boolean)));

  return activeSubjects.map((subjectCanonical) => ({
    subjectCanonical,
    subjectLabel: getShortSubjectLabel(subjectCanonical),
    topics: getTopicsForSubject(subjectCanonical),
  }));
}

export function getDefaultPracticeAiConfig(
  chosenSubjects: string[],
  defaultFocusSubject?: string
): SabiPracticeAiConfig {
  const subjects =
    chosenSubjects.length > 0
      ? chosenSubjects
      : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];
  const focusSubject =
    defaultFocusSubject && subjects.includes(defaultFocusSubject)
      ? defaultFocusSubject
      : subjects[subjects.length - 1];

  const subjectLevels: Record<string, ConcentrationLevel> = {};
  for (const subj of subjects) {
    subjectLevels[subj] = subj === focusSubject ? 'deep' : 'balanced';
  }

  return {
    focusSubjectCanonical: focusSubject,
    focusTopics: [getTopicsForSubject(focusSubject)[0]],
    subjectLevels,
    concentrationMode: 'balanced_mix',
    difficultyPosture: 'adaptive',
    explanationStyle: 'step_by_step',
    dailyMinutes: 30,
    customInstructions: '',
    blueprint: null,
  };
}

export function loadPracticeAiConfig(
  chosenSubjects: string[],
  defaultFocusSubject?: string
): SabiPracticeAiConfig {
  const fallback = getDefaultPracticeAiConfig(chosenSubjects, defaultFocusSubject);
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = readScopedItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SabiPracticeAiConfig>;
    return {
      ...fallback,
      ...parsed,
      subjectLevels: {
        ...fallback.subjectLevels,
        ...(parsed.subjectLevels || {}),
      },
      focusTopics:
        Array.isArray(parsed.focusTopics) && parsed.focusTopics.length > 0
          ? parsed.focusTopics
          : fallback.focusTopics,
    };
  } catch {
    return fallback;
  }
}

export function savePracticeAiConfig(config: SabiPracticeAiConfig): void {
  if (typeof window === 'undefined') return;
  try {
    writeScopedItem(STORAGE_KEY, JSON.stringify(config), { mirrorUnscoped: true });
    if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('sabi-ai-config-updated'));
    }
  } catch {
    // ignore quota errors
  }
}

/**
 * Persists the student's SABI AI Practice Studio config to Supabase via `PUT /api/profile/me`
 * so custom focus topics, concentration weights, explanation style, and blueprint survive
 * logout, cache clear, and Web <-> Android switches.
 */
export async function persistPracticeAiConfigToServer(
  config: SabiPracticeAiConfig
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const token = await getAccessToken();
    if (!token) return false;
    const res = await apiPutJson('/api/profile/me', { aiConfig: config });
    return res.ok;
  } catch {
    return false;
  }
}

export function getSubjectAllocationWeight(
  config: Pick<SabiPracticeAiConfig, 'subjectLevels'> | null | undefined,
  subjectCanonical: string
): number {
  const levels = config?.subjectLevels || {};
  const matchedKey = Object.keys(levels).find(
    (k) => k.toLowerCase() === subjectCanonical.trim().toLowerCase()
  );
  const level: ConcentrationLevel = (matchedKey ? levels[matchedKey] : undefined) || 'balanced';
  return LEVEL_WEIGHTS[level] || 2;
}

export function buildAiTuneDirective(config?: SabiPracticeAiConfig | null): {
  difficultyPosture?: DifficultyPosture;
  explanationStyle?: ExplanationStyle;
  customInstructions?: string;
  focusTopics?: string[];
} | undefined {
  if (!config) return undefined;
  const trimmedNote = (config.customInstructions || '').trim().slice(0, 480);
  const cleanTopics = Array.isArray(config.focusTopics)
    ? config.focusTopics.map((t) => String(t).trim()).filter(Boolean).slice(0, 6)
    : [];
  return {
    difficultyPosture: config.difficultyPosture,
    explanationStyle: config.explanationStyle,
    ...(trimmedNote ? { customInstructions: trimmedNote } : {}),
    ...(cleanTopics.length > 0 ? { focusTopics: cleanTopics } : {}),
  };
}

/**
 * Re-aligns persisted AI Studio Tune configuration whenever the student updates
 * their 4 JAMB subjects in Screen 19 so focus subject, topic list, subject weights,
 * and active blueprint immediately reflect the new combination.
 */
export function syncPracticeAiConfigWithSubjects(
  chosenSubjects: string[],
  firstName = 'Scholar',
  preferredFocusSubject?: string
): SabiPracticeAiConfig {
  const validSubjects =
    chosenSubjects.length > 0
      ? Array.from(new Set(chosenSubjects.map((s) => s.trim()).filter(Boolean))).slice(0, 4)
      : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

  const current = loadPracticeAiConfig(validSubjects, preferredFocusSubject);
  const nextFocusSubject =
    (preferredFocusSubject &&
      validSubjects.find((s) => s.toLowerCase() === preferredFocusSubject.toLowerCase())) ||
    validSubjects.find((s) => s.toLowerCase() === current.focusSubjectCanonical.toLowerCase()) ||
    validSubjects[validSubjects.length - 1];

  const nextLevels: Record<string, ConcentrationLevel> = {};
  for (const subj of validSubjects) {
    const existingKey = Object.keys(current.subjectLevels || {}).find(
      (k) => k.toLowerCase() === subj.toLowerCase()
    );
    nextLevels[subj] = existingKey
      ? current.subjectLevels[existingKey]
      : subj === nextFocusSubject
      ? 'deep'
      : 'balanced';
  }

  const allowedTopicsForNewSubjects = new Set(
    validSubjects.flatMap((subj) => getTopicsForSubject(subj)).map((t) => t.toLowerCase())
  );
  const preservedTopics = (current.focusTopics || []).filter((t) =>
    allowedTopicsForNewSubjects.has(t.toLowerCase())
  );
  const nextFocusTopics =
    preservedTopics.length > 0
      ? preservedTopics.slice(0, 6)
      : [getTopicsForSubject(nextFocusSubject)[0]];

  const draft: SabiPracticeAiConfig = {
    ...current,
    focusSubjectCanonical: nextFocusSubject,
    focusTopics: nextFocusTopics,
    subjectLevels: nextLevels,
  };

  const deterministic = buildDeterministicAiBlueprint({
    config: draft,
    chosenSubjects: validSubjects,
    firstName: firstName || 'Scholar',
  });

  const nextConfig: SabiPracticeAiConfig = {
    ...draft,
    blueprint: deterministic.blueprint,
  };
  savePracticeAiConfig(nextConfig);
  return nextConfig;
}

function buildDeterministicAiBlueprint(params: {
  config: SabiPracticeAiConfig;
  chosenSubjects: string[];
  firstName: string;
}): {
  blueprint: SabiAiBlueprint;
  dailyXpGoal: number;
  recommendedMinutes: number;
  primarySubjectLabel: string;
  primaryTopic: string;
  modePhrase: Record<ConcentrationMode, string>;
  posturePhrase: Record<DifficultyPosture, string>;
  stylePhrase: Record<ExplanationStyle, string>;
  subjectAllocations: SabiAiBlueprint['subjectAllocations'];
} {
  const { config, chosenSubjects, firstName } = params;
  const subjects =
    chosenSubjects.length > 0
      ? chosenSubjects
      : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

  const weighted = subjects.map(subj => {
    const level: ConcentrationLevel = config.subjectLevels[subj] || 'balanced';
    return {
      subjectCanonical: subj,
      subjectLabel: getShortSubjectLabel(subj),
      level,
      weight: LEVEL_WEIGHTS[level] || 2,
    };
  });
  const totalWeight = weighted.reduce((sum, item) => sum + item.weight, 0) || 1;
  const subjectAllocations = weighted.map(item => ({
    subjectCanonical: item.subjectCanonical,
    subjectLabel: item.subjectLabel,
    level: item.level,
    sharePercent: Math.round((item.weight / totalWeight) * 100),
  }));

  const primarySubjectLabel = getShortSubjectLabel(config.focusSubjectCanonical);
  const primaryTopic =
    config.focusTopics[0] || getTopicsForSubject(config.focusSubjectCanonical)[0];

  const recommendedPace: 'guided' | 'blitz' =
    config.concentrationMode === 'blitz_heavy' ? 'blitz' : 'guided';

  const dailyXpGoal =
    config.dailyMinutes <= 15
      ? 20
      : config.dailyMinutes <= 30
      ? 30
      : config.dailyMinutes <= 45
      ? 45
      : config.dailyMinutes <= 60
      ? 60
      : 80;

  const recommendedMinutes = Math.max(6, Math.min(18, Math.round(config.dailyMinutes * 0.35)));

  const modePhrase: Record<ConcentrationMode, string> = {
    guided_first: 'step-by-step Smart Practice sessions with full worked explanations',
    blitz_heavy: 'high-frequency adaptive Smart Practice sprints with concise takeaways',
    balanced_mix: 'Smart Practice mastery drills paired with targeted topic sweeps',
    cbt_readiness: 'exam-paced accuracy sets leading into timed CBT mocks',
  };

  const posturePhrase: Record<DifficultyPosture, string> = {
    confidence: 'foundational confidence builders first, then medium JAMB items',
    adaptive: 'adaptive difficulty that stretches you only as accuracy rises',
    challenge: 'harder JAMB past-question traps and multi-step derivations',
  };

  const stylePhrase: Record<ExplanationStyle, string> = {
    brief: 'crisp 2-line takeaways',
    step_by_step: 'full worked step-by-step breakdowns',
    pidgin_friendly: 'clear Naija Pidgin + standard English explanations',
  };

  let coachSummary = `${firstName}, SABI AI has restructured your workspace around ${primarySubjectLabel} (${config.focusTopics.join(', ')}). We will run ${modePhrase[config.concentrationMode]} using ${posturePhrase[config.difficultyPosture]}, with ${stylePhrase[config.explanationStyle]}.`;

  if (config.customInstructions.trim()) {
    coachSummary = `${firstName}, your note has been locked in. SABI AI is now prioritizing ${primarySubjectLabel} — especially ${config.focusTopics.join(', ')} — via ${modePhrase[config.concentrationMode]} and ${stylePhrase[config.explanationStyle]}.`;
  }

  const actionSteps: string[] = [
    `Focus block: ${primarySubjectLabel} · ${primaryTopic} (~${recommendedMinutes} min Smart Practice set)`,
    `Daily rhythm: ${config.dailyMinutes} min/day targeting ${dailyXpGoal} XP with ${stylePhrase[config.explanationStyle]}`,
    `Subject balance: ${subjectAllocations
      .map(s => `${s.subjectLabel} ${s.sharePercent}%`)
      .join(' · ')}`,
  ];

  return {
    blueprint: {
      headline: `${primarySubjectLabel} · ${primaryTopic}`,
      coachSummary,
      recommendedSubjectCanonical: config.focusSubjectCanonical,
      recommendedSubjectLabel: primarySubjectLabel,
      recommendedTopic: primaryTopic,
      recommendedPace,
      recommendedMinutes,
      dailyXpGoal,
      subjectAllocations,
      actionSteps,
      generatedAt: new Date().toISOString(),
      source: 'sabi-ai-engine',
    },
    dailyXpGoal,
    recommendedMinutes,
    primarySubjectLabel,
    primaryTopic,
    modePhrase,
    posturePhrase,
    stylePhrase,
    subjectAllocations,
  };
}

export interface OnboardingAiSeed {
  fullName?: string;
  chosenSubjects?: string[];
  currentClass?: string;
  yearsOutOfSchool?: string;
  attempts?: string;
  targetCourse?: string;
  targetUniversity?: string;
  targetScore?: number;
  subjectConfidence?: Record<string, number>;
  prioritySubject?: string;
  prioritySubjects?: string[];
  struggleType?: string;
  troubleTopic?: string;
  troubleTopics?: string[];
  studyStyle?: string;
  dailyStudyHours?: string;
  explanationPreference?: string;
  languagePreference?: 'english' | 'mixed' | 'pidgin' | string;
}

/**
 * Translates a candidate's 10-step onboarding answers into a complete SabiPracticeAiConfig
 * with an initial SabiAiBlueprint so Home, Smart Practice, and AI Studio adapt immediately.
 */
export function buildPracticeAiConfigFromOnboarding(
  answers: OnboardingAiSeed
): SabiPracticeAiConfig {
  const subjects =
    Array.isArray(answers.chosenSubjects) && answers.chosenSubjects.length > 0
      ? answers.chosenSubjects.slice(0, 4)
      : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

  const confidence = answers.subjectConfidence || {};
  const lowestConfidenceSubj =
    [...subjects].sort((a, b) => (confidence[a] || 3) - (confidence[b] || 3))[0] ||
    subjects[subjects.length - 1];

  const validPrioritySubjects = Array.isArray(answers.prioritySubjects)
    ? answers.prioritySubjects.filter((s) => subjects.includes(s))
    : answers.prioritySubject && subjects.includes(answers.prioritySubject)
    ? [answers.prioritySubject]
    : [];

  const focusSubjectCanonical =
    validPrioritySubjects[0] ||
    (answers.prioritySubject && subjects.includes(answers.prioritySubject)
      ? answers.prioritySubject
      : lowestConfidenceSubj);

  const prioritySet = new Set(validPrioritySubjects);

  const subjectLevels: Record<string, ConcentrationLevel> = {};
  for (const subj of subjects) {
    const rating = Number(confidence[subj] || 3);
    if (subj === focusSubjectCanonical || prioritySet.has(subj)) {
      subjectLevels[subj] = rating <= 2 ? 'sprint' : 'deep';
    } else if (rating <= 2) {
      subjectLevels[subj] = 'deep';
    } else if (rating >= 4) {
      subjectLevels[subj] = 'light';
    } else {
      subjectLevels[subj] = 'balanced';
    }
  }

  const explicitTroubleTopics = Array.isArray(answers.troubleTopics)
    ? answers.troubleTopics.map((t) => String(t).trim()).filter(Boolean)
    : [];
  const trimmedTroubleTopic = (answers.troubleTopic || '').trim();
  const splitFromString = trimmedTroubleTopic
    ? trimmedTroubleTopic
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    : [];
  const combinedTroubleTopics = Array.from(
    new Set([...explicitTroubleTopics, ...splitFromString])
  );

  const catalogDefaultTopic = getTopicsForSubject(focusSubjectCanonical)[0];
  const focusTopics =
    combinedTroubleTopics.length > 0
      ? Array.from(new Set([...combinedTroubleTopics, catalogDefaultTopic])).slice(0, 6)
      : [catalogDefaultTopic];

  const struggleLower = (answers.struggleType || '').toLowerCase();
  const studyStyleLower = (answers.studyStyle || '').toLowerCase();
  const concentrationMode: ConcentrationMode = struggleLower.includes('time')
    ? 'cbt_readiness'
    : struggleLower.includes('method') ||
      struggleLower.includes('concept') ||
      struggleLower.includes('formula')
    ? 'guided_first'
    : studyStyleLower.includes('burst') || studyStyleLower.includes('short')
    ? 'blitz_heavy'
    : studyStyleLower.includes('structured')
    ? 'balanced_mix'
    : 'guided_first';

  const focusRating = Number(confidence[focusSubjectCanonical] || 3);
  const explicitTargetScore =
    typeof answers.targetScore === 'number' &&
    Number.isFinite(answers.targetScore) &&
    answers.targetScore >= 100 &&
    answers.targetScore <= 400
      ? Math.round(answers.targetScore)
      : null;
  const difficultyPosture: DifficultyPosture =
    focusRating <= 2 || struggleLower.includes('method') || struggleLower.includes('concept')
      ? 'confidence'
      : focusRating >= 4 || (explicitTargetScore !== null && explicitTargetScore >= 300)
      ? 'challenge'
      : 'adaptive';

  const explLower = (answers.explanationPreference || '').toLowerCase();
  const langLower = String(answers.languagePreference || '').toLowerCase();
  const explanationStyle: ExplanationStyle =
    langLower === 'pidgin'
      ? 'pidgin_friendly'
      : explLower.includes('brief') || explLower.includes('straight')
      ? 'brief'
      : explLower.includes('pidgin')
      ? 'pidgin_friendly'
      : 'step_by_step';

  const hoursLower = (answers.dailyStudyHours || '').toLowerCase();
  const dailyMinutes = /4\s*hour|4\+|\b4\b/i.test(hoursLower)
    ? 90
    : /2\s*[–-]\s*3|\b2\b|\b3\b/i.test(hoursLower)
    ? 60
    : 30;

  const instructionParts: string[] = [];
  if (answers.targetCourse?.trim() || answers.targetUniversity?.trim()) {
    const coursePart = answers.targetCourse?.trim() || 'JAMB UTME target';
    const uniPart = answers.targetUniversity?.trim()
      ? ` at ${answers.targetUniversity.trim()}`
      : '';
    instructionParts.push(`Goal: ${coursePart}${uniPart}`);
  }
  if (explicitTargetScore !== null) {
    instructionParts.push(`Target UTME: ${explicitTargetScore}/400`);
  }
  if (answers.currentClass?.trim()) {
    const outDetail = answers.yearsOutOfSchool?.trim()
      ? ` (${answers.yearsOutOfSchool.trim()})`
      : '';
    instructionParts.push(`Status: ${answers.currentClass.trim()}${outDetail}`);
  }
  if (langLower === 'mixed') {
    instructionParts.push('Language: English + relatable Naija Pidgin mix');
  } else if (langLower === 'pidgin') {
    instructionParts.push('Language: Naija Pidgin friendly');
  }
  if (answers.struggleType?.trim()) {
    instructionParts.push(`Main challenge: ${answers.struggleType.trim()}`);
  }
  if (trimmedTroubleTopic) {
    instructionParts.push(`Priority topic: ${trimmedTroubleTopic}`);
  }

  const baseConfig: SabiPracticeAiConfig = {
    focusSubjectCanonical,
    focusTopics,
    subjectLevels,
    concentrationMode,
    difficultyPosture,
    explanationStyle,
    dailyMinutes,
    customInstructions: instructionParts.join(' · '),
    blueprint: null,
  };

  const firstName =
    (answers.fullName || '').trim() &&
    (answers.fullName || '').trim().toLowerCase() !== 'candidate'
      ? (answers.fullName || '').trim().split(/\s+/)[0]
      : 'Scholar';

  const deterministic = buildDeterministicAiBlueprint({
    config: baseConfig,
    chosenSubjects: subjects,
    firstName,
  });

  return {
    ...baseConfig,
    blueprint: deterministic.blueprint,
  };
}

/**
 * Generates a structured SABI AI Study Blueprint from the student's practice settings.
 * Consults `/api/ai/tutor/study-plan` if an authenticated session + live AI key is available,
 * and always falls back smoothly to SABI's deterministic Study Architect so the app
 * immediately restructures Home, Smart Practice Hub, and study recommendations.
 */
export async function submitPracticeConfigToSabiAi(params: {
  config: SabiPracticeAiConfig;
  chosenSubjects: string[];
  firstName: string;
}): Promise<SabiPracticeAiConfig> {
  const { config, chosenSubjects, firstName } = params;
  const subjects =
    chosenSubjects.length > 0
      ? chosenSubjects
      : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

  const deterministic = buildDeterministicAiBlueprint({
    config,
    chosenSubjects: subjects,
    firstName,
  });

  let coachSummary = deterministic.blueprint.coachSummary;
  let source: 'sabi-ai-api' | 'sabi-ai-engine' = 'sabi-ai-engine';
  let aiActionSteps: string[] | null = null;
  let aiHeadline: string | null = null;

  // Consult live SABI Exam Coach (/api/ai/tutor/study-plan) with real mastery data
  try {
    const progress = getRealUserProgress();
    const evidenceGate = getEvidenceGateState(progress);
    const masterySnapshots: MasterySnapshotInput[] = subjects.map(subj => {
      const stats = progress.subjectStats?.[subj];
      const attempted = stats?.solved ?? 0;
      const correct = stats?.correct ?? 0;
      const subjectActiveDays = getSubjectActiveDaysCount(subj, progress);
      const weightedTotals = getWeightedSubjectTotals(subj, progress);
      const stage = classifyMasteryStage(
        attempted,
        false,
        evidenceGate.activePracticeDays,
        subjectActiveDays
      );
      const accuracyPercent =
        attempted > 0
          ? computeBayesianSubjectMastery(
              correct,
              attempted,
              undefined,
              evidenceGate.activePracticeDays,
              subjectActiveDays,
              weightedTotals
            ).smoothedPercent
          : null;
      return {
        subject: subj,
        status: stage,
        accuracyPercent,
        attemptedCount: attempted,
      };
    });

    const aiRes = await requestStudyPlanCoach({
      firstName,
      chosenSubjects: subjects,
      masterySnapshots,
      dailyMinutes: config.dailyMinutes,
      focusSubject: config.focusSubjectCanonical,
      focusTopics: config.focusTopics,
      explanationStyle: config.explanationStyle,
      customNote: config.customInstructions.trim() || undefined,
    });

    if (aiRes.ok && aiRes.data && aiRes.data.coachSummary.length >= 20) {
      coachSummary = aiRes.data.coachSummary;
      aiHeadline = aiRes.data.headline || null;
      if (aiRes.data.actionSteps.length > 0) {
        aiActionSteps = aiRes.data.actionSteps;
      }
      source = aiRes.data.model === 'sabi-syllabus-tutor-v1' ? 'sabi-ai-engine' : 'sabi-ai-api';
    }
  } catch {
    // Offline or unauthenticated preview — deterministic blueprint remains active
  }

  const blueprint: SabiAiBlueprint = {
    ...deterministic.blueprint,
    headline: aiHeadline || deterministic.blueprint.headline,
    coachSummary,
    actionSteps: aiActionSteps || deterministic.blueprint.actionSteps,
    generatedAt: new Date().toISOString(),
    source,
  };

  const nextConfig: SabiPracticeAiConfig = {
    ...config,
    blueprint,
  };
  savePracticeAiConfig(nextConfig);
  await persistPracticeAiConfigToServer(nextConfig).catch(() => false);
  return nextConfig;
}

/**
 * Automatically initializes and persists SABI AI Practice Configuration straight from
 * onboarding completion. Uses live `/api/ai/tutor/study-plan` with a bounded timeout and
 * seamless deterministic fallback so onboarding never stalls offline or without an AI key.
 */
export async function initializeAiPracticeConfigFromOnboarding(
  answers: OnboardingAiSeed
): Promise<SabiPracticeAiConfig> {
  const initialConfig = buildPracticeAiConfigFromOnboarding(answers);
  savePracticeAiConfig(initialConfig);

  const subjects =
    Array.isArray(answers.chosenSubjects) && answers.chosenSubjects.length > 0
      ? answers.chosenSubjects.slice(0, 4)
      : ['English Language', 'Mathematics', 'Physics', 'Chemistry'];

  const firstName =
    (answers.fullName || '').trim() &&
    (answers.fullName || '').trim().toLowerCase() !== 'candidate'
      ? (answers.fullName || '').trim().split(/\s+/)[0]
      : 'Scholar';

  try {
    const liveOrTimedOut = await Promise.race<SabiPracticeAiConfig>([
      submitPracticeConfigToSabiAi({
        config: initialConfig,
        chosenSubjects: subjects,
        firstName,
      }),
      new Promise<SabiPracticeAiConfig>(resolve =>
        setTimeout(() => resolve(initialConfig), 4500)
      ),
    ]);
    savePracticeAiConfig(liveOrTimedOut);
    return liveOrTimedOut;
  } catch {
    savePracticeAiConfig(initialConfig);
    return initialConfig;
  }
}
