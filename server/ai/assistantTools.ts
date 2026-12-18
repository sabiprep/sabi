import dns from 'node:dns/promises';
import net from 'node:net';
import zlib from 'node:zlib';
import { CURATED_STARTER_QUESTIONS } from '../../src/data/curatedStarterQuestions';
import { SEED_QUESTIONS } from '../../src/data/questions';
import { isQuestionMissingRequiredMedia } from '../../src/utils/questionFingerprinting';
import { normalizeTopicToken, topicsMatch } from '../../src/utils/topicAliasMapper';

export interface ToolGroundingSource {
  title: string;
  url: string;
  domain?: string;
}

export interface FetchedUrlDocument {
  ok: boolean;
  url: string;
  domain: string;
  title: string;
  excerpt: string;
  error?: string;
}

export interface VerifiedBankExemplar {
  id: string;
  subject: string;
  topic: string;
  question: string;
  options?: { A?: string; B?: string; C?: string; D?: string };
  answer?: string;
  explanation?: string;
}

const MAX_URL_READ_BYTES = 512 * 1024;
const MAX_EXCERPT_CHARS = 5500;
const URL_FETCH_TIMEOUT_MS = 6500;

const URL_IN_TEXT_REGEX = /https?:\/\/[^\s<>"'`\])]+/gi;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
]);

/**
 * Extracts up to `maxUrls` unique HTTP/HTTPS URLs from user prompt text.
 */
export function extractHttpUrls(text: string, maxUrls = 3): string[] {
  const raw = String(text || '');
  const matches = raw.match(URL_IN_TEXT_REGEX);
  if (!matches) return [];

  const seen = new Set<string>();
  const urls: string[] = [];
  for (const candidate of matches) {
    const cleaned = candidate.replace(/[.,;:!?)]+$/g, '').trim();
    if (!/^https?:\/\//i.test(cleaned)) continue;
    if (seen.has(cleaned)) continue;
    seen.add(cleaned);
    urls.push(cleaned);
    if (urls.length >= maxUrls) break;
  }
  return urls;
}

function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    value = (value << 8) | octet;
  }
  return value >>> 0;
}

function inCidr4(ipNum: number, networkIp: string, prefixLen: number): boolean {
  const netNum = ipv4ToUint32(networkIp);
  if (netNum === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipNum & mask) === (netNum & mask);
}

/**
 * Returns true if an IPv4 or IPv6 address belongs to loopback, private, link-local,
 * carrier-grade NAT, metadata, multicast, or reserved ranges (SSRF protection).
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = String(rawIp || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .split('%')[0]
    .toLowerCase();
  const family = net.isIP(ip);
  if (family === 0) return true;

  if (family === 4) {
    const n = ipv4ToUint32(ip);
    if (n === null) return true;
    return (
      inCidr4(n, '0.0.0.0', 8) ||
      inCidr4(n, '10.0.0.0', 8) ||
      inCidr4(n, '100.64.0.0', 10) ||
      inCidr4(n, '127.0.0.0', 8) ||
      inCidr4(n, '169.254.0.0', 16) ||
      inCidr4(n, '172.16.0.0', 12) ||
      inCidr4(n, '192.0.0.0', 24) ||
      inCidr4(n, '192.0.2.0', 24) ||
      inCidr4(n, '192.168.0.0', 16) ||
      inCidr4(n, '198.18.0.0', 15) ||
      inCidr4(n, '198.51.100.0', 24) ||
      inCidr4(n, '203.0.113.0', 24) ||
      inCidr4(n, '224.0.0.0', 4) ||
      inCidr4(n, '240.0.0.0', 4)
    );
  }

  // IPv6 checks
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('::ffff:')) {
    const mappedV4 = ip.slice(7);
    if (net.isIPv4(mappedV4)) {
      return isPrivateOrReservedIp(mappedV4);
    }
  }
  const firstHextetHex = ip.split(':')[0] || '0';
  const firstHextet = parseInt(firstHextetHex, 16);
  if (Number.isFinite(firstHextet)) {
    // fc00::/7 (Unique Local Addresses: fc00–fdff)
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    // fe80::/10 (Link-Local)
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    // ff00::/8 (Multicast)
    if ((firstHextet & 0xff00) === 0xff00) return true;
  }
  return false;
}

export interface UrlSafetyResult {
  safe: boolean;
  reason?: string;
  normalizedUrl?: string;
  domain?: string;
}

/**
 * Validates that a URL uses http/https, carries no embedded credentials, does not target
 * localhost/internal hostnames, and resolves strictly to public IP addresses.
 */
export async function validatePublicUrlSafety(
  rawUrl: string,
  options?: { skipDnsLookup?: boolean; dnsLookupFn?: typeof dns.lookup }
): Promise<UrlSafetyResult> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { safe: false, reason: 'Invalid URL syntax.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { safe: false, reason: 'Only http:// and https:// URLs are allowed.' };
  }

  if (parsed.username || parsed.password) {
    return { safe: false, reason: 'URLs with embedded credentials are not permitted.' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    return { safe: false, reason: 'Missing hostname.' };
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.home') ||
    hostname.endsWith('.arpa')
  ) {
    return { safe: false, reason: 'Private or internal hostnames cannot be fetched.' };
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      return { safe: false, reason: 'Private, loopback, or metadata IP addresses are blocked.' };
    }
    return {
      safe: true,
      normalizedUrl: parsed.toString(),
      domain: hostname,
    };
  }

  if (!options?.skipDnsLookup) {
    const lookupFn = options?.dnsLookupFn || dns.lookup;
    try {
      const records = await lookupFn(hostname, { all: true });
      const list = Array.isArray(records) ? records : [records];
      if (list.length === 0) {
        return { safe: false, reason: 'Hostname could not be resolved.' };
      }
      for (const rec of list) {
        if (!rec?.address || isPrivateOrReservedIp(rec.address)) {
          return {
            safe: false,
            reason: 'Hostname resolves to a private, loopback, or reserved network address.',
          };
        }
      }
    } catch {
      return { safe: false, reason: 'DNS resolution failed for this hostname.' };
    }
  }

  return {
    safe: true,
    normalizedUrl: parsed.toString(),
    domain: hostname.replace(/^www\./, ''),
  };
}

function decodeBasicHtmlEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

/**
 * Extracts a page title and clean readable text from raw HTML or plain text.
 */
export function htmlToReadableText(
  rawBody: string,
  fallbackTitle = 'Web Page',
  maxChars = MAX_EXCERPT_CHARS
): { title: string; excerpt: string } {
  const input = String(rawBody || '');
  const titleMatch = input.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const extractedTitle = titleMatch
    ? decodeBasicHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ''))
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140)
    : fallbackTitle;

  const stripped = input
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|object|embed)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h1|h2|h3|h4|h5|h6|tr|section|article|blockquote|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const decoded = decodeBasicHtmlEntities(stripped)
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .trim();

  return {
    title: extractedTitle || fallbackTitle,
    excerpt: decoded.slice(0, maxChars),
  };
}

async function readResponseWithByteCap(response: Response, maxBytes: number): Promise<string> {
  if (!response.body?.getReader) {
    const txt = await response.text();
    return txt.slice(0, maxBytes);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let totalBytes = 0;
  let result = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        const excess = totalBytes - maxBytes;
        const allowedSlice = value.subarray(0, Math.max(0, value.byteLength - excess));
        result += decoder.decode(allowedSlice, { stream: false });
        try {
          await reader.cancel();
        } catch {
          // ignore stream cancel errors
        }
        break;
      }
      result += decoder.decode(value, { stream: true });
    }
  }
  result += decoder.decode();
  return result;
}

/**
 * Safely fetches public webpage content with full SSRF validation on both initial URL and redirects.
 */
export async function fetchUrlReadableContent(
  rawUrl: string,
  options?: {
    fetchImpl?: typeof fetch;
    dnsLookupFn?: typeof dns.lookup;
  }
): Promise<FetchedUrlDocument> {
  const fetchFn = options?.fetchImpl || globalThis.fetch;
  let currentUrl = String(rawUrl || '').trim();
  let lastDomain = 'web';

  for (let hop = 0; hop < 3; hop += 1) {
    const check = await validatePublicUrlSafety(currentUrl, {
      dnsLookupFn: options?.dnsLookupFn,
    });
    if (!check.safe || !check.normalizedUrl) {
      return {
        ok: false,
        url: rawUrl,
        domain: lastDomain,
        title: lastDomain,
        excerpt: '',
        error: check.reason || 'Blocked unsafe URL.',
      };
    }
    lastDomain = check.domain || lastDomain;

    try {
      const response = await fetchFn(check.normalizedUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(URL_FETCH_TIMEOUT_MS),
        headers: {
          'User-Agent': 'SABI-Tutor-Reader/1.0 (+https://sabi.ng)',
          Accept: 'text/html, application/xhtml+xml, text/plain, application/json;q=0.9',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const locationHeader = response.headers.get('location');
        if (!locationHeader) {
          return {
            ok: false,
            url: check.normalizedUrl,
            domain: lastDomain,
            title: lastDomain,
            excerpt: '',
            error: 'Redirect target missing.',
          };
        }
        currentUrl = new URL(locationHeader, check.normalizedUrl).toString();
        continue;
      }

      if (!response.ok) {
        return {
          ok: false,
          url: check.normalizedUrl,
          domain: lastDomain,
          title: lastDomain,
          excerpt: '',
          error: `HTTP ${response.status}`,
        };
      }

      const contentType = String(response.headers.get('content-type') || '').toLowerCase();
      const isTextLike =
        !contentType ||
        contentType.includes('text/') ||
        contentType.includes('application/xhtml+xml') ||
        contentType.includes('application/json') ||
        contentType.includes('application/xml');

      if (!isTextLike) {
        return {
          ok: false,
          url: check.normalizedUrl,
          domain: lastDomain,
          title: lastDomain,
          excerpt: '',
          error: `Unsupported content type (${contentType}).`,
        };
      }

      const rawBody = await readResponseWithByteCap(response, MAX_URL_READ_BYTES);
      const parsed = htmlToReadableText(rawBody, lastDomain);

      return {
        ok: Boolean(parsed.excerpt),
        url: check.normalizedUrl,
        domain: lastDomain,
        title: parsed.title,
        excerpt: parsed.excerpt,
      };
    } catch (err: any) {
      return {
        ok: false,
        url: check.normalizedUrl,
        domain: lastDomain,
        title: lastDomain,
        excerpt: '',
        error: err?.message || 'Fetch failed',
      };
    }
  }

  return {
    ok: false,
    url: rawUrl,
    domain: lastDomain,
    title: lastDomain,
    excerpt: '',
    error: 'Too many redirects.',
  };
}

/**
 * Extracts and safely reads any URLs mentioned in recent student messages.
 */
export async function fetchUrlsFromConversation(
  messages: Array<{ role: string; content: string }>,
  options?: { fetchImpl?: typeof fetch; dnsLookupFn?: typeof dns.lookup }
): Promise<{
  fetchedUrls: FetchedUrlDocument[];
  groundingSources: ToolGroundingSource[];
  urlToolContext: string;
}> {
  const recentUserTexts = [...messages]
    .reverse()
    .filter((m) => m.role === 'user')
    .slice(0, 2)
    .map((m) => m.content)
    .join('\n');

  const urls = extractHttpUrls(recentUserTexts, 2);
  if (urls.length === 0) {
    return { fetchedUrls: [], groundingSources: [], urlToolContext: '' };
  }

  const fetchedUrls = await Promise.all(
    urls.map((url) => fetchUrlReadableContent(url, options))
  );

  const groundingSources: ToolGroundingSource[] = fetchedUrls
    .filter((item) => item.ok)
    .map((item) => ({
      title: item.title || item.domain,
      url: item.url,
      domain: item.domain,
    }));

  const contextLines = fetchedUrls.map((item) => {
    if (!item.ok) {
      return `[URL Tool Read Failed for ${item.url}: ${item.error || 'unreadable'}]`;
    }
    return [
      `[URL Tool Read: "${item.title}" (${item.url})]`,
      item.excerpt.slice(0, 3600),
      `[End URL Tool Read]`,
    ].join('\n');
  });

  return {
    fetchedUrls,
    groundingSources,
    urlToolContext: contextLines.join('\n\n'),
  };
}

/**
 * Retrieves verified JAMB question-bank exemplars from Supabase (`question_bank`) and
 * bundled verified banks, prioritizing topic & keyword matches and filtering out broken media.
 */
export async function lookupVerifiedBankToolContext(input: {
  db: any;
  subject: string;
  topic?: string;
  query: string;
  isGuest?: boolean;
}): Promise<VerifiedBankExemplar[]> {
  const targetSubject = String(input.subject || '').trim();
  const targetTopic = String(input.topic || '').trim();
  const hasSubject =
    Boolean(targetSubject) && targetSubject.toLowerCase() !== 'all subjects';
  const queryNorm = normalizeTopicToken(input.query);
  const queryWords = queryNorm.split(' ').filter((w) => w.length >= 4);

  const collected: VerifiedBankExemplar[] = [];
  const seenIds = new Set<string>();

  if (!input.isGuest && input.db && hasSubject) {
    try {
      const res = await input.db
        .from('question_bank')
        .select(
          'id, subject, topic, question, option_a, option_b, option_c, option_d, answer, explanation_short, explanation'
        )
        .eq('status', 'published')
        .eq('subject', targetSubject)
        .limit(12);

      if (!res?.error && Array.isArray(res?.data)) {
        const rows = res.data as Array<Record<string, any>>;
        const scored = rows
          .filter(
            (row) =>
              row?.question &&
              !isQuestionMissingRequiredMedia(String(row.question), row.image_url, row.media_payload)
          )
          .map((row) => {
            const topicMatchScore =
              targetTopic && targetTopic !== 'Core Syllabus'
                ? topicsMatch(targetSubject, row.topic, targetTopic, row.question)
                  ? 5
                  : 0
                : 1;
            const hay = normalizeTopicToken(`${row.topic || ''} ${row.question || ''}`);
            const kwScore = queryWords.reduce(
              (acc, word) => acc + (hay.includes(word) ? 2 : 0),
              0
            );
            return { row, score: topicMatchScore + kwScore };
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, 3);

        for (const { row } of scored) {
          const id = String(row.id || `qb-${collected.length + 1}`);
          if (seenIds.has(id)) continue;
          seenIds.add(id);
          collected.push({
            id,
            subject: String(row.subject || targetSubject),
            topic: String(row.topic || targetTopic || 'Core Syllabus'),
            question: String(row.question || ''),
            ...(row.option_a && row.option_b && row.option_c && row.option_d
              ? {
                  options: {
                    A: String(row.option_a),
                    B: String(row.option_b),
                    C: String(row.option_c),
                    D: String(row.option_d),
                  },
                }
              : {}),
            ...(row.answer ? { answer: String(row.answer) } : {}),
            explanation: String(row.explanation_short || row.explanation || ''),
          });
        }
      }
    } catch {
      // Safe fallback to local verified seeds below
    }
  }

  if (collected.length < 3 && hasSubject) {
    const localSeeds = [
      ...CURATED_STARTER_QUESTIONS.filter(
        (q) => q.subjectCanonical.toLowerCase() === targetSubject.toLowerCase()
      ).map((q) => ({
        id: q.id,
        subject: q.subjectCanonical,
        topic: q.topicLabel,
        question: q.question,
        options: q.options,
        answer: q.answer,
        explanation: q.explanationShort || q.explanationFull,
      })),
      ...SEED_QUESTIONS.filter(
        (q) =>
          q.subject.toLowerCase() === targetSubject.toLowerCase() &&
          !isQuestionMissingRequiredMedia(q.question, q.image_url, q.media_payload)
      ).map((q) => ({
        id: q.id,
        subject: q.subject,
        topic: q.topic || q.subtopic || 'Core Syllabus',
        question: q.question,
        options: q.options,
        answer: q.answer,
        explanation: q.explanation_short || q.explanation || '',
      })),
    ];

    const ranked = localSeeds
      .map((item) => {
        const topicHit =
          targetTopic && targetTopic !== 'Core Syllabus'
            ? topicsMatch(targetSubject, item.topic, targetTopic, item.question)
              ? 6
              : 0
            : 1;
        const hay = normalizeTopicToken(`${item.topic} ${item.question}`);
        const kwHit = queryWords.reduce((acc, w) => acc + (hay.includes(w) ? 2 : 0), 0);
        return { item, score: topicHit + kwHit };
      })
      .sort((a, b) => b.score - a.score);

    for (const { item } of ranked) {
      if (collected.length >= 3) break;
      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      collected.push(item);
    }
  }

  return collected;
}

// ============================================================================
// Stage A4 — Server File-Reading & Deep Vision Inspection Pre-Tools
// ============================================================================

export interface ServerAttachmentInput {
  id: string;
  kind: 'image' | 'document';
  name: string;
  mimeType: string;
  sizeBytes?: number;
  dataUrl?: string;
  thumbnailDataUrl?: string;
  extractedText?: string;
}

export interface InspectedImageReport {
  id: string;
  name: string;
  mimeType: string;
  valid: boolean;
  byteLength: number;
  width?: number;
  height?: number;
  issue?: string;
}

export interface InspectedDocReport {
  id: string;
  name: string;
  mimeType: string;
  extractionMethod: 'server_pdf_zlib' | 'server_docx_zip' | 'structured_text' | 'client_text' | 'native_binary';
  extractedChars: number;
  hasNativeBinary: boolean;
}

export interface ProcessedAttachmentsToolResult {
  enrichedAttachments: ServerAttachmentInput[];
  inspectedImages: InspectedImageReport[];
  inspectedDocs: InspectedDocReport[];
  hasValidImages: boolean;
  hasBinaryPdf: boolean;
  attachmentPromptBlock: string;
  manifestSummary: string;
}

const MAX_SERVER_DOC_TEXT_CHARS = 28_000;

export function decodeBase64DataUrl(
  rawDataUrl?: string | null
): { mimeType: string; normalizedBase64: string; normalizedDataUrl: string; buffer: Buffer } | null {
  if (!rawDataUrl || typeof rawDataUrl !== 'string') return null;
  const trimmed = rawDataUrl.trim();
  const match = trimmed.match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;[^,;]*)?;base64,([\s\S]+)$/i);
  if (!match) return null;

  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const normalizedBase64 = match[2].replace(/\s+/g, '');
  if (!normalizedBase64 || !/^[A-Za-z0-9+/=]+$/.test(normalizedBase64)) {
    return null;
  }
  try {
    const buffer = Buffer.from(normalizedBase64, 'base64');
    if (buffer.length === 0) return null;
    return {
      mimeType,
      normalizedBase64,
      normalizedDataUrl: `data:${mimeType};base64,${normalizedBase64}`,
      buffer,
    };
  } catch {
    return null;
  }
}

function unescapePdfLiteral(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next === undefined) break;
    if (next === 'n') {
      out += '\n';
      i += 1;
    } else if (next === 'r') {
      out += '\r';
      i += 1;
    } else if (next === 't') {
      out += '\t';
      i += 1;
    } else if (next === 'b' || next === 'f') {
      out += ' ';
      i += 1;
    } else if (next === '\\' || next === '(' || next === ')') {
      out += next;
      i += 1;
    } else if (/[0-7]/.test(next)) {
      const oct = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] || next;
      const code = parseInt(oct, 8);
      if (code >= 32 && code <= 126) {
        out += String.fromCharCode(code);
      }
      i += oct.length;
    } else {
      out += next;
      i += 1;
    }
  }
  return out;
}

function decodePdfHexString(hexRaw: string): string {
  const clean = hexRaw.replace(/[^0-9A-Fa-f]/g, '');
  if (clean.length < 2) return '';
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const buf = Buffer.from(padded, 'hex');
  // UTF-16BE BOM: FE FF
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    let text = '';
    for (let i = 2; i + 1 < buf.length; i += 2) {
      const code = (buf[i] << 8) | buf[i + 1];
      if (code >= 32 && code !== 0xfffd) {
        text += String.fromCharCode(code);
      }
    }
    return text;
  }
  return buf.toString('latin1').replace(/[^\x20-\x7E\n\r\t]/g, '');
}

function extractTextFromPdfContentStream(contentStr: string): string {
  const chunks: string[] = [];

  // Parse parenthesized literals (supports 1-level nested parens inside PDF literal) + hex strings before Tj / TJ / '
  const opRegex = /(\[(?:[^[\]]|\[[^\]]*\])*\])\s*TJ|(\((?:\\.|[^()\\]|\([^()]*\))*\))\s*(?:Tj|'|")|<([0-9A-Fa-f\s]+)>\s*(?:Tj|')/g;
  let match: RegExpExecArray | null;
  while ((match = opRegex.exec(contentStr)) !== null) {
    if (match[1]) {
      // TJ array: [(hello) -120 (world)] or [<0041> -20 <0042>]
      const arrayBody = match[1];
      const partRegex = /\((?:\\.|[^()\\]|\([^()]*\))*\)|<([0-9A-Fa-f\s]+)>/g;
      let partMatch: RegExpExecArray | null;
      let line = '';
      while ((partMatch = partRegex.exec(arrayBody)) !== null) {
        if (partMatch[1]) {
          line += decodePdfHexString(partMatch[1]);
        } else {
          line += unescapePdfLiteral(partMatch[0].slice(1, -1));
        }
      }
      if (line.trim()) chunks.push(line.trim());
    } else if (match[2]) {
      const decoded = unescapePdfLiteral(match[2].slice(1, -1)).trim();
      if (decoded) chunks.push(decoded);
    } else if (match[3]) {
      const decoded = decodePdfHexString(match[3]).trim();
      if (decoded) chunks.push(decoded);
    }
    if (chunks.length >= 2500) break;
  }

  return chunks
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts text cleanly from both uncompressed and FlateDecode-compressed PDFs
 * using Node's native `zlib.inflateSync` / `zlib.inflateRawSync`.
 */
export function extractPdfTextFromBuffer(buffer: Buffer): string {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return '';
  const latin1 = buffer.toString('latin1');
  const sections: string[] = [];

  // 1. Scan any uncompressed literal operators directly
  const direct = extractTextFromPdfContentStream(latin1);
  if (direct && /[A-Za-z0-9]/.test(direct)) {
    sections.push(direct);
  }

  // 2. Decompress all PDF stream objects (FlateDecode / compressed content streams)
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\n?endstream/g;
  let streamMatch: RegExpExecArray | null;
  let inflatedStreams = 0;

  while ((streamMatch = streamRegex.exec(latin1)) !== null && inflatedStreams < 80) {
    const bodyLatin1 = streamMatch[1];
    if (!bodyLatin1 || bodyLatin1.length > 2_500_000) continue;

    // Locate start byte offset in original binary Buffer to preserve exact binary bytes
    const headerStart = streamMatch.index;
    const lineBreakOffset = latin1.indexOf('\n', headerStart);
    if (lineBreakOffset === -1) continue;
    const startByte = lineBreakOffset + 1;
    let endByte = streamMatch.index + streamMatch[0].length - 'endstream'.length;
    while (endByte > startByte && (buffer[endByte - 1] === 0x0a || buffer[endByte - 1] === 0x0d)) {
      endByte -= 1;
    }
    if (endByte <= startByte) continue;

    const compressedSlice = buffer.subarray(startByte, endByte);
    let decompressed: Buffer | null = null;
    try {
      decompressed = zlib.inflateSync(compressedSlice);
    } catch {
      try {
        decompressed = zlib.inflateRawSync(compressedSlice);
      } catch {
        decompressed = null;
      }
    }

    if (decompressed && decompressed.length > 0) {
      inflatedStreams += 1;
      const streamText = decompressed.toString('latin1');
      if (/\b(?:BT|Tj|TJ|Tf)\b/.test(streamText)) {
        const parsed = extractTextFromPdfContentStream(streamText);
        if (parsed && /[A-Za-z0-9]/.test(parsed)) {
          sections.push(parsed);
        }
      }
    }
  }

  return sections
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_SERVER_DOC_TEXT_CHARS);
}

function decodeServerXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

function wordXmlToServerMarkdown(xmlText: string): string {
  const withTables = xmlText.replace(/<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>/gi, (_tbl, tableBody) => {
    const rows: string[] = [];
    const trMatches = String(tableBody).match(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/gi) || [];
    for (const tr of trMatches) {
      const cells: string[] = [];
      const tcMatches = tr.match(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/gi) || [];
      for (const tc of tcMatches) {
        const cellText = decodeServerXmlEntities(
          tc
            .replace(/<w:p\b[^>]*>/gi, ' ')
            .replace(/<[^>]+>/g, '')
            .replace(/\s+/g, ' ')
            .trim()
        );
        cells.push(cellText.replace(/\|/g, '/'));
      }
      if (cells.some(Boolean)) {
        rows.push(`| ${cells.join(' | ')} |`);
      }
    }
    if (rows.length >= 2) {
      const colCount = rows[0].split('|').length - 2;
      rows.splice(1, 0, `| ${Array(Math.max(1, colCount)).fill('---').join(' | ')} |`);
    }
    return `\n${rows.join('\n')}\n`;
  });

  return decodeServerXmlEntities(
    withTables
      .replace(/<w:p\b[^>]*>/gi, '\n')
      .replace(/<w:tab\s*\/>/gi, '\t')
      .replace(/<w:br\s*[^>]*\/>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extracts paragraphs, headers/footers, and Word tables cleanly from a `.docx` buffer on the server
 * via ZIP central directory + `zlib.inflateRawSync`.
 */
export function extractDocxTextFromBuffer(buffer: Buffer): string {
  if (!Buffer.isBuffer(buffer) || buffer.length < 30) return '';

  const readSlice = (dataStart: number, compSize: number, compression: number): string => {
    if (compSize <= 0 || dataStart + compSize > buffer.length) return '';
    const slice = buffer.subarray(dataStart, dataStart + compSize);
    if (compression === 0) return slice.toString('utf8');
    if (compression === 8) {
      try {
        return zlib.inflateRawSync(slice).toString('utf8');
      } catch {
        return '';
      }
    }
    return '';
  };

  // Search EOCD (PK\x05\x06)
  let eocdOffset = -1;
  const searchStart = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= searchStart; i -= 1) {
    if (buffer[i] === 0x50 && buffer[i + 1] === 0x4b && buffer[i + 2] === 0x05 && buffer[i + 3] === 0x06) {
      eocdOffset = i;
      break;
    }
  }

  const xmlParts: Array<{ name: string; xml: string }> = [];

  if (eocdOffset !== -1) {
    const cdSize = buffer.readUInt32LE(eocdOffset + 12);
    const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
    let ptr = cdOffset;
    const end = Math.min(buffer.length, cdOffset + cdSize);

    while (ptr + 46 <= end) {
      if (buffer[ptr] === 0x50 && buffer[ptr + 1] === 0x4b && buffer[ptr + 2] === 0x01 && buffer[ptr + 3] === 0x02) {
        const compression = buffer.readUInt16LE(ptr + 10);
        const compSize = buffer.readUInt32LE(ptr + 20);
        const nameLen = buffer.readUInt16LE(ptr + 28);
        const extraLen = buffer.readUInt16LE(ptr + 30);
        const commentLen = buffer.readUInt16LE(ptr + 32);
        const loc = buffer.readUInt32LE(ptr + 42);
        const name = buffer.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');

        if (/^word\/(document|header\d*|footer\d*)\.xml$/i.test(name) && loc + 30 <= buffer.length) {
          const lNameLen = buffer.readUInt16LE(loc + 26);
          const lExtraLen = buffer.readUInt16LE(loc + 28);
          const dataStart = loc + 30 + lNameLen + lExtraLen;
          const xml = readSlice(dataStart, compSize, compression);
          if (xml) xmlParts.push({ name, xml });
        }
        ptr += 46 + nameLen + extraLen + commentLen;
      } else {
        break;
      }
    }
  }

  if (xmlParts.length === 0) {
    // Local file header scan fallback
    let offset = 0;
    while (offset + 30 <= buffer.length) {
      if (buffer[offset] === 0x50 && buffer[offset + 1] === 0x4b && buffer[offset + 2] === 0x03 && buffer[offset + 3] === 0x04) {
        const compression = buffer.readUInt16LE(offset + 8);
        const compSize = buffer.readUInt32LE(offset + 18);
        const nameLen = buffer.readUInt16LE(offset + 26);
        const extraLen = buffer.readUInt16LE(offset + 28);
        const nameStart = offset + 30;
        const dataStart = nameStart + nameLen + extraLen;
        const name = buffer.subarray(nameStart, nameStart + nameLen).toString('utf8');
        if (/^word\/(document|header\d*|footer\d*)\.xml$/i.test(name)) {
          const xml = readSlice(dataStart, compSize, compression);
          if (xml) xmlParts.push({ name, xml });
        }
        offset = Math.max(offset + 30, dataStart + Math.max(0, compSize));
      } else {
        offset += 1;
      }
    }
  }

  xmlParts.sort((a, b) => {
    if (a.name === 'word/document.xml') return -1;
    if (b.name === 'word/document.xml') return 1;
    return a.name.localeCompare(b.name);
  });

  return xmlParts
    .map((p) => wordXmlToServerMarkdown(p.xml))
    .filter(Boolean)
    .join('\n\n')
    .slice(0, MAX_SERVER_DOC_TEXT_CHARS);
}

function parseImageDimensionsFromBuffer(
  buffer: Buffer,
  declaredMime: string
): { validFormat: boolean; detectedMime: string; width?: number; height?: number } {
  if (buffer.length < 12) {
    return { validFormat: false, detectedMime: declaredMime };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A + IHDR
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    const width = buffer.length >= 24 ? buffer.readUInt32BE(16) : undefined;
    const height = buffer.length >= 24 ? buffer.readUInt32BE(20) : undefined;
    return { validFormat: true, detectedMime: 'image/png', width, height };
  }

  // JPEG: FF D8 FF ... SOF0 (C0) / SOF2 (C2)
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    let i = 2;
    let width: number | undefined;
    let height: number | undefined;
    while (i + 9 < buffer.length) {
      if (buffer[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = buffer[i + 1];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      if (i + 4 > buffer.length) break;
      const segLen = buffer.readUInt16BE(i + 2);
      if (segLen < 2) break;
      if (
        (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) &&
        i + 9 <= buffer.length
      ) {
        height = buffer.readUInt16BE(i + 5);
        width = buffer.readUInt16BE(i + 7);
        break;
      }
      i += 2 + segLen;
    }
    return { validFormat: true, detectedMime: 'image/jpeg', width, height };
  }

  // GIF: GIF87a / GIF89a
  if (buffer.subarray(0, 4).toString('ascii') === 'GIF8' && buffer.length >= 10) {
    return {
      validFormat: true,
      detectedMime: 'image/gif',
      width: buffer.readUInt16LE(6),
      height: buffer.readUInt16LE(8),
    };
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    let width: number | undefined;
    let height: number | undefined;
    const chunk = buffer.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X' && buffer.length >= 30) {
      width = 1 + buffer.readUIntLE(24, 3);
      height = 1 + buffer.readUIntLE(27, 3);
    } else if (chunk === 'VP8 ' && buffer.length >= 30) {
      width = buffer.readUInt16LE(26) & 0x3fff;
      height = buffer.readUInt16LE(28) & 0x3fff;
    }
    return { validFormat: true, detectedMime: 'image/webp', width, height };
  }

  return { validFormat: false, detectedMime: declaredMime };
}

/**
 * Validates attached image pixel buffers and builds an explicit verified manifest so the model
 * knows exact delivered pixel dimensions/formats and can never mistakenly report missing images.
 */
export function inspectAttachedVisualsTool(
  attachments: ServerAttachmentInput[]
): {
  inspectedImages: InspectedImageReport[];
  normalizedAttachments: ServerAttachmentInput[];
  hasValidImages: boolean;
} {
  const inspectedImages: InspectedImageReport[] = [];
  const normalizedAttachments: ServerAttachmentInput[] = [];

  for (const att of attachments) {
    if (att.kind !== 'image') {
      normalizedAttachments.push(att);
      continue;
    }
    const candidateUrl = att.dataUrl || att.thumbnailDataUrl;
    const decoded = decodeBase64DataUrl(candidateUrl);
    if (!decoded) {
      inspectedImages.push({
        id: att.id,
        name: att.name,
        mimeType: att.mimeType,
        valid: false,
        byteLength: 0,
        issue: 'Missing or invalid base64 image payload.',
      });
      normalizedAttachments.push(att);
      continue;
    }

    const probe = parseImageDimensionsFromBuffer(decoded.buffer, decoded.mimeType);
    if (!probe.validFormat || decoded.buffer.length < 32) {
      inspectedImages.push({
        id: att.id,
        name: att.name,
        mimeType: decoded.mimeType,
        valid: false,
        byteLength: decoded.buffer.length,
        issue: 'Image buffer header is truncated or unreadable.',
      });
      normalizedAttachments.push(att);
      continue;
    }

    inspectedImages.push({
      id: att.id,
      name: att.name,
      mimeType: probe.detectedMime,
      valid: true,
      byteLength: decoded.buffer.length,
      width: probe.width,
      height: probe.height,
    });
    normalizedAttachments.push({
      ...att,
      mimeType: probe.detectedMime,
      dataUrl: `data:${probe.detectedMime};base64,${decoded.normalizedBase64}`,
    });
  }

  return {
    inspectedImages,
    normalizedAttachments,
    hasValidImages: inspectedImages.some((r) => r.valid),
  };
}

/**
 * Server Attachment Pre-Tool:
 * - Inspects and validates every attached image pixel buffer (`inspectAttachedVisualsTool`)
 * - Decompresses FlateDecode PDFs & extracts Word tables/paragraphs from DOCX buffers
 * - Formats structured attachment context blocks cleanly for Gemini, DeepSeek, OpenAI, and Anthropic
 */
export function processUploadedAttachmentsTool(
  attachments?: ServerAttachmentInput[] | null
): ProcessedAttachmentsToolResult {
  const list = Array.isArray(attachments) ? attachments : [];
  if (list.length === 0) {
    return {
      enrichedAttachments: [],
      inspectedImages: [],
      inspectedDocs: [],
      hasValidImages: false,
      hasBinaryPdf: false,
      attachmentPromptBlock: '',
      manifestSummary: 'None',
    };
  }

  const visualResult = inspectAttachedVisualsTool(list);
  const enrichedAttachments: ServerAttachmentInput[] = [];
  const inspectedDocs: InspectedDocReport[] = [];
  const contextLines: string[] = [];
  let hasBinaryPdf = false;
  let imageIdx = 0;
  let docIdx = 0;

  for (const item of visualResult.normalizedAttachments) {
    if (item.kind === 'image') {
      imageIdx += 1;
      const report = visualResult.inspectedImages.find((r) => r.id === item.id);
      if (report?.valid) {
        const dims =
          report.width && report.height ? ` ${report.width}x${report.height}px,` : '';
        const kb = Math.max(1, Math.round(report.byteLength / 1024));
        contextLines.push(
          `[Attached Photo ${imageIdx}: "${item.name}" (${report.mimeType},${dims} ${kb} KB) — VALID pixel buffer delivered directly. Read ALL visible text, math, equations, diagrams, tables, and handwriting carefully.]`
        );
      } else {
        contextLines.push(
          `[Attached Photo ${imageIdx}: "${item.name}" (${item.mimeType}) — Warning: ${report?.issue || 'unreadable image buffer'}.]`
        );
      }
      enrichedAttachments.push(item);
      continue;
    }

    docIdx += 1;
    let finalExtracted = (item.extractedText || '').trim();
    let finalDataUrl = item.dataUrl;
    let extractionMethod: InspectedDocReport['extractionMethod'] = finalExtracted
      ? 'client_text'
      : 'native_binary';

    const decodedDoc = decodeBase64DataUrl(item.dataUrl);
    const isPdf =
      item.mimeType.toLowerCase().includes('pdf') || item.name.toLowerCase().endsWith('.pdf');
    const isDocx =
      item.mimeType.toLowerCase().includes('wordprocessingml') ||
      item.name.toLowerCase().endsWith('.docx');

    if (decodedDoc) {
      finalDataUrl = decodedDoc.normalizedDataUrl;
      if (isPdf) {
        hasBinaryPdf = true;
        const serverPdfText = extractPdfTextFromBuffer(decodedDoc.buffer);
        if (serverPdfText.length > finalExtracted.length) {
          finalExtracted = serverPdfText;
          extractionMethod = 'server_pdf_zlib';
        }
      } else if (isDocx) {
        const serverDocxText = extractDocxTextFromBuffer(decodedDoc.buffer);
        if (serverDocxText.length > finalExtracted.length) {
          finalExtracted = serverDocxText;
          extractionMethod = 'server_docx_zip';
        }
      }
    } else if (finalExtracted) {
      extractionMethod =
        item.name.toLowerCase().endsWith('.csv') || item.name.toLowerCase().endsWith('.json')
          ? 'structured_text'
          : 'client_text';
    }

    const enrichedDoc: ServerAttachmentInput = {
      ...item,
      ...(finalDataUrl ? { dataUrl: finalDataUrl } : {}),
      ...(finalExtracted ? { extractedText: finalExtracted } : {}),
    };
    enrichedAttachments.push(enrichedDoc);

    inspectedDocs.push({
      id: item.id,
      name: item.name,
      mimeType: item.mimeType,
      extractionMethod,
      extractedChars: finalExtracted.length,
      hasNativeBinary: Boolean(decodedDoc),
    });

    if (finalExtracted) {
      contextLines.push(
        `--- Begin File ${docIdx}: "${item.name}" (${item.mimeType}, extracted via ${extractionMethod}, ${finalExtracted.length} chars) ---\n${finalExtracted.slice(0, 18000)}\n--- End File "${item.name}" ---`
      );
    } else {
      contextLines.push(
        `[Attached Document ${docIdx}: "${item.name}" (${item.mimeType}) — binary PDF attached for direct multimodal/OCR page inspection.]`
      );
    }
  }

  const validImgCount = visualResult.inspectedImages.filter((r) => r.valid).length;
  const manifestSummary = `${validImgCount} image(s) verified, ${inspectedDocs.length} document(s) processed`;

  return {
    enrichedAttachments,
    inspectedImages: visualResult.inspectedImages,
    inspectedDocs,
    hasValidImages: visualResult.hasValidImages,
    hasBinaryPdf,
    attachmentPromptBlock: contextLines.join('\n\n'),
    manifestSummary,
  };
}

export interface StudyIllustrationToolInput {
  title: string;
  prompt: string;
  subject?: string;
  aspectRatio?: '1:1' | '4:3' | '16:9' | '3:4';
}

export interface StudyIllustrationToolResult {
  ok: boolean;
  imageDataUrl?: string;
  mimeType?: string;
  model?: string;
  error?: string;
  statusCode?: number;
}

/**
 * Generates an educational textbook-style illustration using Gemini Interactions API
 * (`gemini-3.1-flash-lite-image`). Returns an honest error when API key or image quota is unavailable.
 */
export async function generateStudyIllustrationTool(
  input: StudyIllustrationToolInput
): Promise<StudyIllustrationToolResult> {
  const cleanTitle = String(input.title || '').trim().slice(0, 120);
  const cleanPrompt = String(input.prompt || '').trim().slice(0, 1000);
  const cleanSubject = String(input.subject || 'JAMB UTME').trim().slice(0, 80);
  const aspectRatio =
    input.aspectRatio === '1:1' ||
    input.aspectRatio === '4:3' ||
    input.aspectRatio === '16:9' ||
    input.aspectRatio === '3:4'
      ? input.aspectRatio
      : '4:3';

  if (!cleanPrompt) {
    return {
      ok: false,
      statusCode: 400,
      error: 'An illustration prompt is required.',
    };
  }

  if (!process.env.GEMINI_API_KEY?.trim()) {
    return {
      ok: false,
      statusCode: 503,
      error: 'GEMINI_API_KEY is not configured on the server for illustration generation.',
    };
  }

  const styledPrompt = [
    `Create a clean, accurate, high-contrast educational textbook diagram for Nigerian JAMB UTME (${cleanSubject}).`,
    cleanTitle ? `Title: ${cleanTitle}.` : '',
    `Description: ${cleanPrompt}`,
    'Style: flat crisp scientific/academic vector illustration on a pure white background, clear legible English labels, distinct violet/orange/emerald/navy accent colors, zero watermarks, zero photographic clutter.',
  ]
    .filter(Boolean)
    .join(' ');

  try {
    const { getStudioGeminiClient } = await import('./geminiClient');
    const ai = getStudioGeminiClient();
    const interaction: any = await ai.interactions.create({
      model: 'gemini-3.1-flash-lite-image',
      input: styledPrompt,
      response_format: {
        type: 'image',
        aspect_ratio: aspectRatio,
      },
      store: false,
    });

    let base64Data: string | undefined;
    let mimeType = 'image/png';

    if (interaction?.output_image?.data && typeof interaction.output_image.data === 'string') {
      base64Data = interaction.output_image.data;
      if (typeof interaction.output_image.mime_type === 'string') {
        mimeType = interaction.output_image.mime_type;
      }
    } else if (Array.isArray(interaction?.outputs)) {
      const imgOut = interaction.outputs.find(
        (o: any) => o?.type === 'image' && typeof o?.data === 'string'
      );
      if (imgOut) {
        base64Data = imgOut.data;
        if (typeof imgOut.mime_type === 'string') mimeType = imgOut.mime_type;
      }
    } else if (Array.isArray(interaction?.steps)) {
      for (const step of interaction.steps) {
        const blocks = Array.isArray(step?.content)
          ? step.content
          : Array.isArray(step?.model_output?.content)
          ? step.model_output.content
          : [];
        const imgBlock = blocks.find(
          (b: any) => b?.type === 'image' && (typeof b?.data === 'string' || typeof b?.source?.data === 'string')
        );
        if (imgBlock) {
          base64Data = imgBlock.data || imgBlock.source?.data;
          mimeType = imgBlock.mime_type || imgBlock.source?.media_type || mimeType;
          break;
        }
      }
    }

    if (!base64Data) {
      return {
        ok: false,
        statusCode: 502,
        error: 'The image model did not return an illustration. Please try refining your prompt.',
      };
    }

    return {
      ok: true,
      statusCode: 200,
      imageDataUrl: `data:${mimeType};base64,${base64Data}`,
      mimeType,
      model: 'gemini-3.1-flash-lite-image',
    };
  } catch (err: any) {
    const rawMsg = String(err?.message || '');
    const isQuotaOrBilling = /\b(429|403|quota|billing|RESOURCE_EXHAUSTED|PERMISSION_DENIED)\b/i.test(
      rawMsg
    );
    return {
      ok: false,
      statusCode: isQuotaOrBilling ? 429 : 503,
      error: isQuotaOrBilling
        ? 'Image generation quota or billing is unavailable for the configured GEMINI_API_KEY.'
        : 'Study illustration generation failed temporarily. Please try again later.',
    };
  }
}
