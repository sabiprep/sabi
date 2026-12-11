import type {
  QuestionMediaPayload,
  QuestionMediaType,
  QuestionTablePayload,
} from '../types';

/**
 * Pure deterministic dual-lane 64-bit FNV-1a hash (16 hex chars).
 * Runs identically in Browser, Android WebView, Vitest, Express, and Node CLI
 * with zero polyfills or async SubtleCrypto dependencies.
 */
function deterministicHexHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= c + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * Normalizes a question stem or option string for cross-year duplicate fingerprinting.
 * Strips HTML tags, LaTeX delimiters, whitespace variance, and non-alphanumeric noise
 * while preserving mathematical digits, variables, and operators.
 */
export function normalizeTextForFingerprint(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .toLowerCase()
    .replace(/<[^>]+>/g, ' ')
    .replace(/\$\$/g, ' ')
    .replace(/\$/g, ' ')
    .replace(/\\[a-z]+/g, (cmd) => cmd.slice(1))
    .replace(/[^a-z0-9=+\-*/^]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Computes a stable concept/stem fingerprint for a JAMB question so identical
 * questions repeated across multiple past years (e.g., JAMB 2012 & 2019) resolve
 * to the exact same `content_hash`.
 */
export function computeQuestionContentHash(
  subject: string,
  questionText: string,
  options?: Partial<Record<'A' | 'B' | 'C' | 'D', string>> | null
): string {
  const normSubject = normalizeTextForFingerprint(subject);
  const normStem = normalizeTextForFingerprint(questionText);

  // Include sorted normalized options when stem is very short (e.g., "Choose the nearest in meaning:")
  // so distinct short-stem questions never collide.
  let optionKey = '';
  if (normStem.length < 48 && options) {
    const vals = [options.A, options.B, options.C, options.D]
      .map((v) => normalizeTextForFingerprint(v))
      .filter(Boolean)
      .sort();
    optionKey = vals.join('|');
  }

  return `qfp_${deterministicHexHash(`${normSubject}::${normStem}::${optionKey}`)}`;
}

/**
 * Computes a deterministic `passage_group_id` for questions sharing the same
 * comprehension, cloze, or multi-question instruction passage (`section`).
 * Short generic instructions (< 55 chars) are not grouped as passages.
 */
export function computePassageGroupId(
  subjectSlug: string,
  year: number | null | undefined,
  sectionText: string | null | undefined
): string | null {
  if (!sectionText) return null;
  const normalized = normalizeTextForFingerprint(sectionText);
  if (normalized.length < 55) return null;
  const cleanSlug = (subjectSlug || 'jamb').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const yr = typeof year === 'number' && Number.isFinite(year) ? String(year) : 'any';
  return `pass_${cleanSlug}_${yr}_${deterministicHexHash(normalized).slice(0, 10)}`;
}

/**
 * Infers the canonical `media_type` for a question from its image URL and structured media payload.
 */
export function inferQuestionMediaType(input: {
  image_url?: string | null;
  media_type?: QuestionMediaType | string | null;
  media_payload?: QuestionMediaPayload | null;
}): QuestionMediaType {
  if (
    input.media_type === 'image' ||
    input.media_type === 'svg' ||
    input.media_type === 'table' ||
    input.media_type === 'chart'
  ) {
    return input.media_type;
  }
  if (input.media_payload?.svg) return 'svg';
  if (input.media_payload?.table) return 'table';
  if (input.media_payload?.chart) return 'chart';
  if (input.image_url && String(input.image_url).trim().length > 0) return 'image';
  return 'none';
}

/**
 * Given a collection of questions with `contentHash` and `year`, builds a lookup map
 * of sorted unique exam years per fingerprint so repeated JAMB concepts can surface
 * "High-Yield · Appeared in JAMB 2012 & 2019" badges while avoiding duplicate delivery.
 */
export function buildAppearedYearsIndex(
  items: Array<{ contentHash: string; year?: number | null }>
): Map<string, number[]> {
  const sets = new Map<string, Set<number>>();
  for (const item of items) {
    if (!item.contentHash) continue;
    if (typeof item.year !== 'number' || !Number.isInteger(item.year) || item.year < 1978 || item.year > 2100) {
      continue;
    }
    let bucket = sets.get(item.contentHash);
    if (!bucket) {
      bucket = new Set<number>();
      sets.set(item.contentHash, bucket);
    }
    bucket.add(item.year);
  }

  const result = new Map<string, number[]>();
  for (const [hash, yearsSet] of sets.entries()) {
    result.set(
      hash,
      Array.from(yearsSet).sort((a, b) => a - b)
    );
  }
  return result;
}

/**
 * Formats a sorted list of exam years into a compact student-facing high-yield label,
 * or returns null when the question only appeared in a single year.
 */
export function formatHighYieldYearsBadge(years?: number[] | null): string | null {
  if (!Array.isArray(years)) return null;
  const unique = Array.from(
    new Set(years.filter((y) => Number.isInteger(y) && y >= 1978 && y <= 2100))
  ).sort((a, b) => a - b);
  if (unique.length < 2) return null;
  if (unique.length === 2) {
    return `High-Yield · JAMB ${unique[0]} & ${unique[1]}`;
  }
  return `High-Yield · JAMB ${unique[0]}, ${unique[1]} +${unique.length - 2} more`;
}

/**
 * Canonical slug mapping for all 23 official JAMB subjects.
 */
export const OFFICIAL_JAMB_SUBJECT_SLUGS: Record<string, string> = {
  'English Language': 'english-language',
  'Use of English': 'english-language',
  Mathematics: 'mathematics',
  Physics: 'physics',
  Chemistry: 'chemistry',
  Biology: 'biology',
  Economics: 'economics',
  'Financial Accounting': 'accounting',
  'Principles of Accounts': 'accounting',
  Accounting: 'accounting',
  Commerce: 'commerce',
  Government: 'government',
  'Literature-in-English': 'literature-in-english',
  'Literature in English': 'literature-in-english',
  'Christian Religious Studies': 'christian-religious-studies',
  'Islamic Religious Studies': 'islamic-religious-studies',
  'Islamic Studies': 'islamic-religious-studies',
  Geography: 'geography',
  'Agricultural Science': 'agricultural-science',
  History: 'history',
  Yoruba: 'yoruba',
  Igbo: 'igbo',
  Hausa: 'hausa',
  Music: 'music',
  'Fine Art': 'fine-art',
  'Visual Arts': 'fine-art',
  French: 'french',
  Arabic: 'arabic',
  'Home Economics': 'home-economics',
};

export function toSubjectSlug(subjectName: string): string {
  const direct = OFFICIAL_JAMB_SUBJECT_SLUGS[subjectName.trim()];
  if (direct) return direct;
  return subjectName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Detects whether a question text explicitly depends on an external diagram, figure, graph,
 * or circuit that was not attached (`image_url` is null and `media_payload` has no visual).
 */
export function isQuestionMissingRequiredMedia(
  questionText: string,
  imageUrl?: string | null,
  mediaPayload?: QuestionMediaPayload | null
): boolean {
  const hasAttachedMedia = Boolean(
    (imageUrl && imageUrl.trim().length > 0) ||
      mediaPayload?.svg ||
      mediaPayload?.table ||
      mediaPayload?.chart
  );
  if (hasAttachedMedia) return false;

  const text = String(questionText || '').trim();
  if (!text) return false;

  // Self-contained inline data or markdown pipe tables do not need an external image
  if (/showing\s*:/i.test(text) || /\|.+\|.+\|/.test(text)) {
    return false;
  }

  const requiresVisualPattern =
    /\b(?:in the diagram|from the diagram|the diagram (?:above|below|shows|represents)|in the figure|from the figure|the figure (?:above|below|shows)|in the graph|from the graph|the graph (?:above|below|shows)|circuit diagram|the circuit (?:above|below|shown|diagram)|shaded (?:portion|region|area|part)|bar chart (?:above|below|shows)|pie chart (?:above|below|shows)|histogram (?:above|below|shows)|venn diagram (?:above|below|shows))\b/i;

  return requiresVisualPattern.test(text);
}

/**
 * Extracts a markdown pipe table from question text if present so it can be rendered as a
 * structured JAMB exam table alongside the stem.
 */
export function extractInlineMarkdownTable(rawText: string): {
  cleanedText: string;
  inlineTable: QuestionTablePayload | null;
} {
  if (!rawText || !rawText.includes('|')) {
    return { cleanedText: rawText, inlineTable: null };
  }

  const lines = rawText.split('\n');
  const tableLines: string[] = [];
  const otherLines: string[] = [];
  let inTable = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const pipeCount = (trimmed.match(/\|/g) || []).length;
    if (pipeCount >= 2) {
      inTable = true;
      tableLines.push(trimmed);
    } else {
      if (inTable && trimmed === '') {
        inTable = false;
      }
      otherLines.push(line);
    }
  }

  if (tableLines.length < 2) {
    return { cleanedText: rawText, inlineTable: null };
  }

  const parseRow = (rowStr: string) =>
    rowStr
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());

  const headers = parseRow(tableLines[0]);
  const dataLines = tableLines.slice(1).filter((l) => !/^[\s|:-]+$/.test(l));
  if (dataLines.length === 0) {
    return { cleanedText: rawText, inlineTable: null };
  }

  const rows = dataLines.map(parseRow);
  return {
    cleanedText: otherLines.join('\n').trim(),
    inlineTable: {
      headers,
      rows,
    },
  };
}


