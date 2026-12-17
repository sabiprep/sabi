export type AssistantAttachmentKind = 'image' | 'document';

export interface AssistantAttachmentPayload {
  id: string;
  kind: AssistantAttachmentKind;
  name: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl?: string;
  thumbnailDataUrl?: string;
  extractedText?: string;
}

export const MAX_ASSISTANT_IMAGES = 5;
export const MAX_ASSISTANT_DOCUMENTS = 3;
export const MAX_ASSISTANT_TOTAL_ATTACHMENTS = 6;
export const MAX_IMAGE_DIMENSION_PX = 1440;
export const MAX_THUMBNAIL_DIMENSION_PX = 360;
export const TARGET_IMAGE_DATA_URL_CHARS = 960_000;
export const MAX_IMAGE_DATA_URL_CHARS = 1_150_000;
export const MAX_PDF_DATA_URL_CHARS = 2_400_000;
export const MAX_DOC_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_EXTRACTED_DOC_TEXT_CHARS = 28_000;
export const MAX_TOTAL_REQUEST_ATTACHMENTS_CHARS = 3_900_000;

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function makeAttachmentId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function isSupportedImageFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (ALLOWED_IMAGE_MIME_TYPES.has(mime)) return true;
  return /\.(png|jpe?g|webp|gif)$/i.test(file.name || '');
}

export function isSupportedDocumentFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (
    mime === 'application/pdf' ||
    mime === 'text/plain' ||
    mime === 'text/markdown' ||
    mime === 'text/csv' ||
    mime === 'application/json' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return true;
  }
  return /\.(pdf|docx|txt|md|csv|json)$/i.test(file.name || '');
}

export function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file payload.'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('File read failed.'));
    reader.readAsDataURL(file);
  });
}

async function readFileAsText(file: Blob): Promise<string> {
  if (typeof (file as Blob & { text?: () => Promise<string> }).text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('Could not read text file.'));
    reader.readAsText(file);
  });
}

async function readFileAsArrayBuffer(file: Blob): Promise<ArrayBuffer> {
  if (
    typeof (file as Blob & { arrayBuffer?: () => Promise<ArrayBuffer> }).arrayBuffer === 'function'
  ) {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read binary file buffer.'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Could not read binary file.'));
    reader.readAsArrayBuffer(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image decoding failed.'));
    img.src = src;
  });
}

/**
 * Inspects RGBA pixel buffer to detect transparent PNGs with light/white handwriting
 * or diagrams so compositing NEVER washes light strokes out onto solid `#FFFFFF`.
 */
export function analyzeImageAlphaAndLuminance(rgbaPixels: ArrayLike<number>): {
  hasTransparency: boolean;
  avgOpaqueLuminance: number;
  recommendedBackground: '#FFFFFF' | '#140B29';
} {
  let transparentCount = 0;
  let opaqueCount = 0;
  let lumSum = 0;
  const totalPixels = Math.floor((rgbaPixels?.length || 0) / 4);
  if (totalPixels === 0) {
    return {
      hasTransparency: false,
      avgOpaqueLuminance: 0,
      recommendedBackground: '#FFFFFF',
    };
  }

  // Sample up to ~16k pixels evenly for instant analysis
  const step = Math.max(1, Math.floor(totalPixels / 16384));
  for (let p = 0; p < totalPixels; p += step) {
    const i = p * 4;
    const r = rgbaPixels[i] || 0;
    const g = rgbaPixels[i + 1] || 0;
    const b = rgbaPixels[i + 2] || 0;
    const a = rgbaPixels[i + 3] ?? 255;
    if (a < 235) {
      transparentCount += 1;
    }
    if (a >= 40) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lumSum += lum;
      opaqueCount += 1;
    }
  }

  const sampledPixels = transparentCount + opaqueCount || 1;
  const hasTransparency = transparentCount / sampledPixels >= 0.03;
  const avgOpaqueLuminance = opaqueCount > 0 ? lumSum / opaqueCount : 0;
  const recommendedBackground =
    hasTransparency && avgOpaqueLuminance >= 175 ? '#140B29' : '#FFFFFF';

  return {
    hasTransparency,
    avgOpaqueLuminance: Math.round(avgOpaqueLuminance),
    recommendedBackground,
  };
}

function detectCanvasBackground(img: HTMLImageElement, srcW: number, srcH: number): '#FFFFFF' | '#140B29' {
  try {
    const probeW = Math.max(1, Math.min(256, srcW));
    const probeH = Math.max(1, Math.min(256, srcH));
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = probeW;
    probeCanvas.height = probeH;
    const pCtx = probeCanvas.getContext('2d');
    if (!pCtx || typeof pCtx.getImageData !== 'function') {
      return '#FFFFFF';
    }
    pCtx.clearRect(0, 0, probeW, probeH);
    pCtx.drawImage(img, 0, 0, probeW, probeH);
    const data = pCtx.getImageData(0, 0, probeW, probeH).data;
    return analyzeImageAlphaAndLuminance(data).recommendedBackground;
  } catch {
    return '#FFFFFF';
  }
}

/**
 * Compresses & scales image uploads with alpha-luminance awareness so dark-mode transparent PNGs
 * retain crisp readability and 3-5 photos always upload safely within Vercel's 4.5 MB ceiling.
 */
export async function processImageAttachment(file: File): Promise<AssistantAttachmentPayload> {
  if (!isSupportedImageFile(file)) {
    throw new Error(`Unsupported image format for "${file.name}". Use PNG, JPG, or WebP.`);
  }

  const rawDataUrl = await fileToDataUrl(file);
  let finalDataUrl = rawDataUrl;
  let thumbnailDataUrl: string | undefined;
  let finalMime = file.type && file.type.startsWith('image/') ? file.type : 'image/jpeg';

  if (typeof document !== 'undefined' && typeof Image !== 'undefined') {
    try {
      const img = await loadHtmlImage(rawDataUrl);
      const srcW = img.naturalWidth || img.width || 0;
      const srcH = img.naturalHeight || img.height || 0;
      if (srcW > 0 && srcH > 0) {
        const bgColor = detectCanvasBackground(img, srcW, srcH);
        const initialScale = Math.min(1, MAX_IMAGE_DIMENSION_PX / Math.max(srcW, srcH));
        let curW = Math.max(1, Math.round(srcW * initialScale));
        let curH = Math.max(1, Math.round(srcH * initialScale));

        const renderCandidate = (w: number, h: number, quality: number, asPng = false): string | null => {
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;
          ctx.fillStyle = bgColor;
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          return asPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality);
        };

        const isPngFile = finalMime === 'image/png' || /\.png$/i.test(file.name || '');
        if (isPngFile && initialScale === 1 && rawDataUrl.length <= TARGET_IMAGE_DATA_URL_CHARS) {
          const crispPng = renderCandidate(curW, curH, 1, true);
          if (crispPng && crispPng.length <= TARGET_IMAGE_DATA_URL_CHARS) {
            finalDataUrl = crispPng;
            finalMime = 'image/png';
          }
        }

        if (finalDataUrl === rawDataUrl || finalDataUrl.length > TARGET_IMAGE_DATA_URL_CHARS) {
          const jpegQualities = [0.84, 0.72, 0.6];
          for (const q of jpegQualities) {
            const candidate = renderCandidate(curW, curH, q, false);
            if (!candidate) break;
            if (
              candidate.length < finalDataUrl.length ||
              initialScale < 1 ||
              bgColor !== '#FFFFFF' ||
              finalDataUrl.length > TARGET_IMAGE_DATA_URL_CHARS
            ) {
              finalDataUrl = candidate;
              finalMime = 'image/jpeg';
            }
            if (finalDataUrl.length <= TARGET_IMAGE_DATA_URL_CHARS) {
              break;
            }
          }

          // Downscale one step if still larger than target ceiling
          if (finalDataUrl.length > TARGET_IMAGE_DATA_URL_CHARS) {
            curW = Math.max(1, Math.round(curW * 0.76));
            curH = Math.max(1, Math.round(curH * 0.76));
            const compactCandidate = renderCandidate(curW, curH, 0.68, false);
            if (compactCandidate && compactCandidate.length < finalDataUrl.length) {
              finalDataUrl = compactCandidate;
              finalMime = 'image/jpeg';
            }
          }
        }

        // Generate compact ~360px preview thumbnail for persistent bubble rendering
        const thumbScale = Math.min(1, MAX_THUMBNAIL_DIMENSION_PX / Math.max(srcW, srcH));
        const thumbW = Math.max(1, Math.round(srcW * thumbScale));
        const thumbH = Math.max(1, Math.round(srcH * thumbScale));
        const tUrl = renderCandidate(thumbW, thumbH, 0.7, false);
        if (tUrl && tUrl.length <= 95_000) {
          thumbnailDataUrl = tUrl;
        }
      }
    } catch {
      // Preserve raw dataUrl if canvas optimization fails in headless tests
    }
  }

  if (finalDataUrl.length > MAX_IMAGE_DATA_URL_CHARS) {
    throw new Error(`Image "${file.name}" is too large even after compression. Try a smaller photo.`);
  }

  return {
    id: makeAttachmentId('img'),
    kind: 'image',
    name: (file.name || 'photo.jpg').slice(0, 120),
    mimeType: finalMime,
    sizeBytes: Math.round((finalDataUrl.length * 3) / 4),
    dataUrl: finalDataUrl,
    ...(thumbnailDataUrl ? { thumbnailDataUrl } : {}),
  };
}

function decodeXmlEntities(raw: string): string {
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

function wordXmlToReadableText(xmlText: string): string {
  // Format WordprocessingML tables (<w:tbl>) as clean Markdown pipe rows before stripping tags
  const withTables = xmlText.replace(/<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>/gi, (_tbl, tableBody) => {
    const rows: string[] = [];
    const trMatches = String(tableBody).match(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/gi) || [];
    for (const tr of trMatches) {
      const cells: string[] = [];
      const tcMatches = tr.match(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/gi) || [];
      for (const tc of tcMatches) {
        const cellText = decodeXmlEntities(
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
      const sep = `| ${Array(Math.max(1, colCount)).fill('---').join(' | ')} |`;
      rows.splice(1, 0, sep);
    }
    return `\n${rows.join('\n')}\n`;
  });

  return decodeXmlEntities(
    withTables
      .replace(/<w:p\b[^>]*>/gi, '\n')
      .replace(/<w:tab\s*\/>/gi, '\t')
      .replace(/<w:br\s*[^>]*\/>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface ZipEntryRef {
  name: string;
  compression: number;
  compSize: number;
  localHeaderOffset: number;
}

/**
 * Extracts central-directory ZIP entries (handles real MS Word / Google Docs `.docx` files
 * even when bit-3 data descriptors set local header compressedSize = 0).
 */
function parseZipDirectoryEntries(bytes: Uint8Array, view: DataView): ZipEntryRef[] {
  const entries: ZipEntryRef[] = [];
  const decoder = new TextDecoder();

  // Search for End of Central Directory (PK\x05\x06) near end of buffer
  let eocdOffset = -1;
  const searchStart = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= searchStart; i -= 1) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset !== -1) {
    const cdSize = view.getUint32(eocdOffset + 12, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    let ptr = cdOffset;
    const end = Math.min(bytes.length, cdOffset + cdSize);
    while (ptr + 46 <= end) {
      if (
        bytes[ptr] === 0x50 &&
        bytes[ptr + 1] === 0x4b &&
        bytes[ptr + 2] === 0x01 &&
        bytes[ptr + 3] === 0x02
      ) {
        const compression = view.getUint16(ptr + 10, true);
        const compSize = view.getUint32(ptr + 20, true);
        const nameLen = view.getUint16(ptr + 28, true);
        const extraLen = view.getUint16(ptr + 30, true);
        const commentLen = view.getUint16(ptr + 32, true);
        const localHeaderOffset = view.getUint32(ptr + 42, true);
        const name = decoder.decode(bytes.slice(ptr + 46, ptr + 46 + nameLen));
        entries.push({ name, compression, compSize, localHeaderOffset });
        ptr += 46 + nameLen + extraLen + commentLen;
      } else {
        break;
      }
    }
  }

  return entries;
}

/**
 * Extracts readable text & tables from ZIP-based `.docx` files directly in browser using DecompressionStream
 * without adding heavy external dependencies.
 */
export async function extractDocxText(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder();

  const readZipSlice = async (
    dataStart: number,
    compSize: number,
    compression: number
  ): Promise<string> => {
    if (compSize <= 0 || dataStart + compSize > bytes.length) return '';
    const compressedData = bytes.slice(dataStart, dataStart + compSize);
    if (compression === 0) {
      return decoder.decode(compressedData);
    }
    if (compression === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      void writer.write(compressedData);
      void writer.close();
      const decompressed = await new Response(ds.readable).arrayBuffer();
      return decoder.decode(decompressed);
    }
    return '';
  };

  const cdEntries = parseZipDirectoryEntries(bytes, view);
  const xmlSegments: string[] = [];

  if (cdEntries.length > 0) {
    const relevant = cdEntries
      .filter((e) => /^word\/(document|header\d*|footer\d*)\.xml$/i.test(e.name))
      .sort((a, b) => {
        if (a.name === 'word/document.xml') return -1;
        if (b.name === 'word/document.xml') return 1;
        return a.name.localeCompare(b.name);
      });

    for (const entry of relevant) {
      const loc = entry.localHeaderOffset;
      if (loc + 30 > bytes.length) continue;
      if (bytes[loc] !== 0x50 || bytes[loc + 1] !== 0x4b || bytes[loc + 2] !== 0x03 || bytes[loc + 3] !== 0x04) {
        continue;
      }
      const nameLen = view.getUint16(loc + 26, true);
      const extraLen = view.getUint16(loc + 28, true);
      const dataStart = loc + 30 + nameLen + extraLen;
      const xml = await readZipSlice(dataStart, entry.compSize, entry.compression);
      if (xml) {
        const readable = wordXmlToReadableText(xml);
        if (readable) xmlSegments.push(readable);
      }
    }
    if (xmlSegments.length > 0) {
      return xmlSegments.join('\n\n').slice(0, MAX_EXTRACTED_DOC_TEXT_CHARS);
    }
  }

  // Fallback local header scan when central directory isn't present
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    if (
      bytes[offset] === 0x50 &&
      bytes[offset + 1] === 0x4b &&
      bytes[offset + 2] === 0x03 &&
      bytes[offset + 3] === 0x04
    ) {
      const compression = view.getUint16(offset + 8, true);
      const compSize = view.getUint32(offset + 18, true);
      const nameLen = view.getUint16(offset + 26, true);
      const extraLen = view.getUint16(offset + 28, true);
      const nameStart = offset + 30;
      const dataStart = nameStart + nameLen + extraLen;
      const name = decoder.decode(bytes.slice(nameStart, nameStart + nameLen));

      if (/^word\/document\.xml$/i.test(name)) {
        const xml = await readZipSlice(dataStart, compSize, compression);
        if (xml) {
          return wordXmlToReadableText(xml).slice(0, MAX_EXTRACTED_DOC_TEXT_CHARS);
        }
      }
      offset = Math.max(offset + 30, dataStart + Math.max(0, compSize));
    } else {
      offset += 1;
    }
  }
  return '';
}

/**
 * Formats CSV / JSON / plain text files into clear AI-readable Markdown when appropriate.
 */
export function formatStructuredTextDocument(fileName: string, rawText: string): string {
  const lower = fileName.toLowerCase();
  const trimmed = rawText.trim();
  if (!trimmed) return '';

  if (lower.endsWith('.json')) {
    try {
      const parsed = JSON.parse(trimmed);
      return JSON.stringify(parsed, null, 2).slice(0, MAX_EXTRACTED_DOC_TEXT_CHARS);
    } catch {
      return trimmed.slice(0, MAX_EXTRACTED_DOC_TEXT_CHARS);
    }
  }

  if (lower.endsWith('.csv')) {
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length >= 2 && lines.length <= 120) {
      const rows = lines.map((line) =>
        line.split(',').map((cell) => cell.trim().replace(/^"|"$/g, '').replace(/\|/g, '/'))
      );
      const colCount = rows[0].length;
      if (colCount >= 2 && colCount <= 12) {
        const mdRows = [
          `| ${rows[0].join(' | ')} |`,
          `| ${Array(colCount).fill('---').join(' | ')} |`,
          ...rows.slice(1).map((r) => {
            const padded = [...r];
            while (padded.length < colCount) padded.push('');
            return `| ${padded.slice(0, colCount).join(' | ')} |`;
          }),
        ];
        return mdRows.join('\n').slice(0, MAX_EXTRACTED_DOC_TEXT_CHARS);
      }
    }
  }

  return trimmed.slice(0, MAX_EXTRACTED_DOC_TEXT_CHARS);
}

/**
 * Lightweight readable text extraction for uncompressed / literal PDF text runs,
 * alongside passing base64 PDF payload so server zlib FlateDecode reader & Gemini Vision inspect full PDFs.
 */
function extractReadablePdfSnippets(buffer: ArrayBuffer): string {
  const raw = new TextDecoder('latin1').decode(buffer);
  const runs: string[] = [];
  const tjMatches = raw.match(/\(([^()\\]{2,200})\)\s*Tj/g) || [];
  for (const m of tjMatches.slice(0, 600)) {
    const inner = m.replace(/\)\s*Tj$/, '').slice(1).trim();
    if (/[A-Za-z0-9]/.test(inner)) {
      runs.push(inner);
    }
  }
  return runs.join(' ').replace(/\s+/g, ' ').trim().slice(0, MAX_EXTRACTED_DOC_TEXT_CHARS);
}

export async function processDocumentAttachment(file: File): Promise<AssistantAttachmentPayload> {
  if (!isSupportedDocumentFile(file)) {
    throw new Error(
      `Unsupported document "${file.name}". Supported files: PDF, DOCX, TXT, MD, CSV, JSON.`
    );
  }
  if (file.size > MAX_DOC_FILE_BYTES) {
    throw new Error(`Document "${file.name}" exceeds the 5 MB limit.`);
  }

  const lowerName = (file.name || '').toLowerCase();
  const mimeType =
    file.type ||
    (lowerName.endsWith('.pdf')
      ? 'application/pdf'
      : lowerName.endsWith('.docx')
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : lowerName.endsWith('.csv')
      ? 'text/csv'
      : lowerName.endsWith('.json')
      ? 'application/json'
      : lowerName.endsWith('.md')
      ? 'text/markdown'
      : 'text/plain');

  if (
    lowerName.endsWith('.txt') ||
    lowerName.endsWith('.md') ||
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.json') ||
    mimeType.startsWith('text/')
  ) {
    const rawText = await readFileAsText(file);
    const text = formatStructuredTextDocument(file.name, rawText);
    if (!text) {
      throw new Error(`Document "${file.name}" is empty.`);
    }
    return {
      id: makeAttachmentId('doc'),
      kind: 'document',
      name: file.name.slice(0, 120),
      mimeType,
      sizeBytes: file.size,
      extractedText: text,
    };
  }

  if (lowerName.endsWith('.docx')) {
    const [buffer, dataUrl] = await Promise.all([readFileAsArrayBuffer(file), fileToDataUrl(file)]);
    const extracted = await extractDocxText(buffer);
    return {
      id: makeAttachmentId('doc'),
      kind: 'document',
      name: file.name.slice(0, 120),
      mimeType:
        mimeType || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sizeBytes: file.size,
      ...(dataUrl.length <= MAX_PDF_DATA_URL_CHARS && !extracted ? { dataUrl } : {}),
      extractedText:
        extracted ||
        `[DOCX file "${file.name}" attached (${Math.max(1, Math.round(file.size / 1024))} KB)]`,
    };
  }

  // PDF document: extract literal snippets if present + keep base64 dataUrl for server zlib FlateDecode + native Gemini PDF Vision
  const [buffer, dataUrl] = await Promise.all([readFileAsArrayBuffer(file), fileToDataUrl(file)]);
  const snippets = extractReadablePdfSnippets(buffer);

  return {
    id: makeAttachmentId('doc'),
    kind: 'document',
    name: file.name.slice(0, 120),
    mimeType: 'application/pdf',
    sizeBytes: file.size,
    dataUrl: dataUrl.length <= MAX_PDF_DATA_URL_CHARS ? dataUrl : undefined,
    ...(snippets ? { extractedText: snippets } : {}),
  };
}

/**
 * Ensures multi-attachment API payloads (e.g., 5 photos + 1 PDF) never exceed Vercel's 4.5 MB ceiling
 * by falling back to crisp thumbnails only for trailing images if total payload approaches limit.
 */
export function budgetAttachmentsForApiRequest(
  attachments: AssistantAttachmentPayload[],
  maxTotalChars = MAX_TOTAL_REQUEST_ATTACHMENTS_CHARS
): AssistantAttachmentPayload[] {
  if (!Array.isArray(attachments) || attachments.length === 0) return [];
  const totalChars = (list: AssistantAttachmentPayload[]) =>
    list.reduce(
      (sum, item) =>
        sum +
        (item.dataUrl?.length || 0) +
        (item.thumbnailDataUrl?.length || 0) +
        (item.extractedText?.length || 0) +
        256,
      0
    );

  const cloned = attachments.map((att) => ({ ...att }));
  if (totalChars(cloned) <= maxTotalChars) return cloned;

  // Strip redundant thumbnailDataUrl from request when high-res dataUrl is present
  for (const item of cloned) {
    if (item.dataUrl && item.thumbnailDataUrl) {
      delete item.thumbnailDataUrl;
    }
  }
  if (totalChars(cloned) <= maxTotalChars) return cloned;

  // Drop raw binary from PDF/DOCX first if extractedText is already rich
  for (const item of cloned) {
    if (item.kind === 'document' && item.dataUrl && item.extractedText && item.extractedText.length > 100) {
      delete item.dataUrl;
      if (totalChars(cloned) <= maxTotalChars) return cloned;
    }
  }

  return cloned;
}

/**
 * Strips heavy raw binary dataUrls before syncing chat history to localStorage/cloud
 * while preserving readable extracted text & lightweight image thumbnails (capped cleanly).
 */
export function compactAttachmentForStorage(
  att: AssistantAttachmentPayload
): AssistantAttachmentPayload {
  if (att.kind === 'document') {
    return {
      id: att.id,
      kind: 'document',
      name: att.name,
      mimeType: att.mimeType,
      sizeBytes: att.sizeBytes,
      ...(att.extractedText ? { extractedText: att.extractedText.slice(0, 3500) } : {}),
    };
  }
  const thumb =
    att.thumbnailDataUrl && att.thumbnailDataUrl.length <= 95_000
      ? att.thumbnailDataUrl
      : att.dataUrl && att.dataUrl.length <= 95_000
      ? att.dataUrl
      : undefined;
  return {
    id: att.id,
    kind: 'image',
    name: att.name,
    mimeType: att.mimeType,
    sizeBytes: att.sizeBytes,
    ...(thumb ? { thumbnailDataUrl: thumb } : {}),
  };
}
