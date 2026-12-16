import dns from 'node:dns/promises';
import net from 'node:net';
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
