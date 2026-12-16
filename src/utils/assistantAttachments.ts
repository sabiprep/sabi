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
export const MAX_IMAGE_DATA_URL_CHARS = 2_400_000;
export const MAX_DOC_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_EXTRACTED_DOC_TEXT_CHARS = 20_000;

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
 * Compresses & scales image uploads cleanly for both desktop web and Android WebView
 * so 3-5 photos of handwritten notes or assignments upload rapidly within server limits.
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
        const scale = Math.min(1, MAX_IMAGE_DIMENSION_PX / Math.max(srcW, srcH));
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const candidateJpeg = canvas.toDataURL('image/jpeg', 0.82);
          if (candidateJpeg.length < rawDataUrl.length || scale < 1 || rawDataUrl.length > 900_000) {
            finalDataUrl = candidateJpeg;
            finalMime = 'image/jpeg';
          }
          if (finalDataUrl.length > MAX_IMAGE_DATA_URL_CHARS) {
            finalDataUrl = canvas.toDataURL('image/jpeg', 0.68);
            finalMime = 'image/jpeg';
          }

          // Generate compact ~360px preview thumbnail for persistent bubble rendering
          const thumbScale = Math.min(1, MAX_THUMBNAIL_DIMENSION_PX / Math.max(srcW, srcH));
          const thumbCanvas = document.createElement('canvas');
          thumbCanvas.width = Math.max(1, Math.round(srcW * thumbScale));
          thumbCanvas.height = Math.max(1, Math.round(srcH * thumbScale));
          const tCtx = thumbCanvas.getContext('2d');
          if (tCtx) {
            tCtx.fillStyle = '#FFFFFF';
            tCtx.fillRect(0, 0, thumbCanvas.width, thumbCanvas.height);
            tCtx.drawImage(img, 0, 0, thumbCanvas.width, thumbCanvas.height);
            const tUrl = thumbCanvas.toDataURL('image/jpeg', 0.7);
            if (tUrl.length <= 95_000) {
              thumbnailDataUrl = tUrl;
            }
          }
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

/**
 * Extracts readable text from ZIP-based `.docx` files directly in browser using DecompressionStream
 * without adding heavy external dependencies.
 */
async function extractDocxText(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const targetBytes = new TextEncoder().encode('word/document.xml');

  // Scan local file headers (PK\x03\x04) cleanly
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
      const nameSlice = bytes.slice(nameStart, nameStart + nameLen);

      const matches =
        nameSlice.length === targetBytes.length &&
        nameSlice.every((b, idx) => b === targetBytes[idx]);

      if (matches && compSize > 0 && dataStart + compSize <= bytes.length) {
        const compressedData = bytes.slice(dataStart, dataStart + compSize);
        let xmlText = '';
        if (compression === 0) {
          xmlText = new TextDecoder().decode(compressedData);
        } else if (compression === 8 && typeof DecompressionStream !== 'undefined') {
          const ds = new DecompressionStream('deflate-raw');
          const writer = ds.writable.getWriter();
          void writer.write(compressedData);
          void writer.close();
          const decompressed = await new Response(ds.readable).arrayBuffer();
          xmlText = new TextDecoder().decode(decompressed);
        }
        if (xmlText) {
          return xmlText
            .replace(/<w:p\b[^>]*>/gi, '\n')
            .replace(/<w:tab\s*\/>/gi, '\t')
            .replace(/<[^>]+>/g, '')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'")
            .replace(/\n{3,}/g, '\n\n')
            .trim()
            .slice(0, MAX_EXTRACTED_DOC_TEXT_CHARS);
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
 * Lightweight readable text extraction for uncompressed / literal PDF text runs,
 * alongside passing base64 PDF payload so Gemini / Vision can inspect full PDFs directly.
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
  const mimeType = file.type || (lowerName.endsWith('.pdf') ? 'application/pdf' : 'text/plain');

  if (
    lowerName.endsWith('.txt') ||
    lowerName.endsWith('.md') ||
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.json') ||
    mimeType.startsWith('text/')
  ) {
    const text = (await readFileAsText(file)).trim().slice(0, MAX_EXTRACTED_DOC_TEXT_CHARS);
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
    const buffer = await readFileAsArrayBuffer(file);
    const extracted = await extractDocxText(buffer);
    return {
      id: makeAttachmentId('doc'),
      kind: 'document',
      name: file.name.slice(0, 120),
      mimeType:
        mimeType || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sizeBytes: file.size,
      extractedText:
        extracted ||
        `[DOCX file "${file.name}" attached (${Math.max(1, Math.round(file.size / 1024))} KB)]`,
    };
  }

  // PDF document: extract literal snippets if present + keep base64 dataUrl for native multimodal PDF reading
  const [buffer, dataUrl] = await Promise.all([readFileAsArrayBuffer(file), fileToDataUrl(file)]);
  const snippets = extractReadablePdfSnippets(buffer);

  return {
    id: makeAttachmentId('doc'),
    kind: 'document',
    name: file.name.slice(0, 120),
    mimeType: 'application/pdf',
    sizeBytes: file.size,
    dataUrl: dataUrl.length <= 3_500_000 ? dataUrl : undefined,
    ...(snippets ? { extractedText: snippets } : {}),
  };
}

/**
 * Strips heavy raw binary dataUrls before syncing chat history to cloud/localStorage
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
      ...(att.extractedText ? { extractedText: att.extractedText.slice(0, 2500) } : {}),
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
