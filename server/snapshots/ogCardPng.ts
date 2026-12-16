/**
 * Pure-Node PNG generator for dynamic `/api/public/og-question/:id.png` WhatsApp / social cards.
 * Zero native bindings (Vercel & Linux/Windows/macOS safe): renders a 1200x630 SABI
 * Midnight-Purple & Wonderland-Yellow card with subject badge, topic, media/passage indicator,
 * sanitized question excerpt, and A–D preview pills without leaking the correct answer.
 */

import { deflateSync } from 'node:zlib';
import type { ResolvedServerQuestion } from './routes';

const WIDTH = 1200;
const HEIGHT = 630;

// Classic crisp 5x7 pixel font bitmaps (each row is a 5-bit integer MSB->LSB)
const FONT_5X7: Record<string, number[]> = {
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '!': [4, 4, 4, 4, 4, 0, 4],
  '"': [10, 10, 4, 0, 0, 0, 0],
  '#': [10, 31, 10, 10, 31, 10, 0],
  '$': [4, 15, 20, 14, 5, 30, 4],
  '%': [24, 25, 2, 4, 8, 19, 3],
  '&': [12, 18, 20, 8, 21, 18, 13],
  "'": [4, 4, 8, 0, 0, 0, 0],
  '(': [2, 4, 8, 8, 8, 4, 2],
  ')': [8, 4, 2, 2, 2, 4, 8],
  '*': [0, 21, 14, 31, 14, 21, 0],
  '+': [0, 4, 4, 31, 4, 4, 0],
  ',': [0, 0, 0, 0, 6, 4, 8],
  '-': [0, 0, 0, 31, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 12, 12],
  '/': [1, 2, 2, 4, 8, 8, 16],
  '0': [14, 17, 19, 21, 25, 17, 14],
  '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 6, 8, 16, 31],
  '3': [31, 2, 4, 6, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2],
  '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [6, 8, 16, 30, 17, 17, 14],
  '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14],
  '9': [14, 17, 17, 15, 1, 2, 12],
  ':': [0, 12, 12, 0, 12, 12, 0],
  ';': [0, 12, 12, 0, 12, 4, 8],
  '<': [2, 4, 8, 16, 8, 4, 2],
  '=': [0, 0, 31, 0, 31, 0, 0],
  '>': [8, 4, 2, 1, 2, 4, 8],
  '?': [14, 17, 1, 2, 4, 0, 4],
  '@': [14, 17, 23, 21, 23, 16, 14],
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 18, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  '[': [14, 8, 8, 8, 8, 8, 14],
  '\\': [16, 8, 8, 4, 2, 2, 1],
  ']': [14, 2, 2, 2, 2, 2, 14],
  '^': [4, 10, 17, 0, 0, 0, 0],
  _: [0, 0, 0, 0, 0, 0, 31],
  '`': [8, 4, 2, 0, 0, 0, 0],
  a: [0, 0, 14, 1, 15, 17, 15],
  b: [16, 16, 22, 25, 17, 17, 30],
  c: [0, 0, 14, 17, 16, 17, 14],
  d: [1, 1, 13, 19, 17, 17, 15],
  e: [0, 0, 14, 17, 31, 16, 14],
  f: [6, 9, 8, 28, 8, 8, 8],
  g: [0, 0, 15, 17, 15, 1, 14],
  h: [16, 16, 22, 25, 17, 17, 17],
  i: [4, 0, 12, 4, 4, 4, 14],
  j: [2, 0, 6, 2, 2, 18, 12],
  k: [16, 16, 18, 20, 24, 20, 18],
  l: [12, 4, 4, 4, 4, 4, 14],
  m: [0, 0, 26, 21, 21, 17, 17],
  n: [0, 0, 22, 25, 17, 17, 17],
  o: [0, 0, 14, 17, 17, 17, 14],
  p: [0, 0, 30, 17, 30, 16, 16],
  q: [0, 0, 15, 17, 15, 1, 1],
  r: [0, 0, 22, 25, 16, 16, 16],
  s: [0, 0, 15, 16, 14, 1, 30],
  t: [8, 8, 28, 8, 8, 9, 6],
  u: [0, 0, 17, 17, 17, 19, 13],
  v: [0, 0, 17, 17, 17, 10, 4],
  w: [0, 0, 17, 17, 21, 21, 10],
  x: [0, 0, 17, 10, 4, 10, 17],
  y: [0, 0, 17, 17, 15, 1, 14],
  z: [0, 0, 31, 2, 4, 8, 31],
  '{': [6, 8, 8, 16, 8, 8, 6],
  '|': [4, 4, 4, 4, 4, 4, 4],
  '}': [12, 2, 2, 1, 2, 2, 12],
  '~': [0, 0, 0, 8, 21, 2, 0],
};

// Precomputed CRC32 table for PNG chunk integrity
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbPng(width: number, height: number, rgbPixels: Uint8Array): Buffer {
  const rowStride = width * 3 + 1;
  const raw = Buffer.allocUnsafe(height * rowStride);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowStride;
    raw[rowStart] = 0; // filter type None
    const srcStart = y * width * 3;
    raw.set(rgbPixels.subarray(srcStart, srcStart + width * 3), rowStart + 1);
  }

  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const compressed = deflateSync(raw, { level: 6 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blendPixel(
  buf: Uint8Array,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  alpha = 1
) {
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return;
  const idx = (y * WIDTH + x) * 3;
  if (alpha >= 1) {
    buf[idx] = r;
    buf[idx + 1] = g;
    buf[idx + 2] = b;
  } else {
    const inv = 1 - alpha;
    buf[idx] = Math.round(buf[idx] * inv + r * alpha);
    buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * alpha);
    buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * alpha);
  }
}

function fillRoundedRect(
  buf: Uint8Array,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  color: [number, number, number],
  alpha = 1
) {
  const r = Math.min(radius, Math.floor(w / 2), Math.floor(h / 2));
  const xEnd = Math.min(WIDTH, Math.round(x + w));
  const yEnd = Math.min(HEIGHT, Math.round(y + h));
  const x0 = Math.max(0, Math.round(x));
  const y0 = Math.max(0, Math.round(y));

  for (let py = y0; py < yEnd; py += 1) {
    for (let px = x0; px < xEnd; px += 1) {
      let inside = true;
      const dxLeft = x0 + r - px;
      const dxRight = px - (xEnd - 1 - r);
      const dyTop = y0 + r - py;
      const dyBot = py - (yEnd - 1 - r);

      if (dxLeft > 0 && dyTop > 0) {
        inside = dxLeft * dxLeft + dyTop * dyTop <= r * r;
      } else if (dxRight > 0 && dyTop > 0) {
        inside = dxRight * dxRight + dyTop * dyTop <= r * r;
      } else if (dxLeft > 0 && dyBot > 0) {
        inside = dxLeft * dxLeft + dyBot * dyBot <= r * r;
      } else if (dxRight > 0 && dyBot > 0) {
        inside = dxRight * dxRight + dyBot * dyBot <= r * r;
      }

      if (inside) {
        blendPixel(buf, px, py, color[0], color[1], color[2], alpha);
      }
    }
  }
}

function fillCircle(
  buf: Uint8Array,
  cx: number,
  cy: number,
  radius: number,
  color: [number, number, number],
  alpha = 1
) {
  const r2 = radius * radius;
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(WIDTH - 1, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(HEIGHT - 1, Math.ceil(cy + radius));
  for (let py = y0; py <= y1; py += 1) {
    const dy = py - cy;
    for (let px = x0; px <= x1; px += 1) {
      const dx = px - cx;
      if (dx * dx + dy * dy <= r2) {
        blendPixel(buf, px, py, color[0], color[1], color[2], alpha);
      }
    }
  }
}

function drawText(
  buf: Uint8Array,
  text: string,
  startX: number,
  startY: number,
  scale: number,
  color: [number, number, number],
  bold = false
) {
  let cursorX = Math.round(startX);
  const y0 = Math.round(startY);
  const stepX = Math.round(6 * scale);

  for (const rawCh of text) {
    const glyph = FONT_5X7[rawCh] || FONT_5X7[' '];
    for (let row = 0; row < 7; row += 1) {
      const bits = glyph[row];
      for (let col = 0; col < 5; col += 1) {
        if ((bits & (1 << (4 - col))) !== 0) {
          const pxBase = cursorX + Math.round(col * scale);
          const pyBase = y0 + Math.round(row * scale);
          const blockW = Math.max(1, Math.ceil(scale)) + (bold ? 1 : 0);
          const blockH = Math.max(1, Math.ceil(scale));
          for (let sy = 0; sy < blockH; sy += 1) {
            for (let sx = 0; sx < blockW; sx += 1) {
              blendPixel(buf, pxBase + sx, pyBase + sy, color[0], color[1], color[2], 1);
            }
          }
        }
      }
    }
    cursorX += stepX;
  }
}

/** Converts LaTeX / Unicode question text to clean ASCII readable in WhatsApp preview cards. */
function cleanPreviewText(raw: string): string {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$?/g, '')
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1)/($2)')
    .replace(/\\sqrt\{([^}]+)\}/g, 'sqrt($1)')
    .replace(/\\times/g, ' x ')
    .replace(/\\div/g, ' / ')
    .replace(/\\pm/g, '+/-')
    .replace(/\\leq/g, '<=')
    .replace(/\\geq/g, '>=')
    .replace(/\\neq/g, '!=')
    .replace(/\\pi/g, 'pi')
    .replace(/\\theta/g, 'theta')
    .replace(/\\alpha/g, 'alpha')
    .replace(/\\beta/g, 'beta')
    .replace(/\\degree|\^\\circ|°/g, ' deg')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/×/g, 'x')
    .replace(/÷/g, '/')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function wrapLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = cleanPreviewText(text).split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (lines.length === maxLines) {
        lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, maxCharsPerLine - 3).trimEnd()}...`;
        return lines;
      }
      current = word.length > maxCharsPerLine ? `${word.slice(0, maxCharsPerLine - 3)}...` : word;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function truncateText(text: string, maxChars: number): string {
  const cleaned = cleanPreviewText(text);
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, Math.max(4, maxChars - 3)).trimEnd()}...`;
}

export function renderQuestionOgCardPng(question: ResolvedServerQuestion): Buffer {
  const pixels = new Uint8Array(WIDTH * HEIGHT * 3);

  // 1. Vertical Midnight Purple Wonderland gradient (#24064E -> #150230)
  for (let y = 0; y < HEIGHT; y += 1) {
    const t = y / (HEIGHT - 1);
    const r = Math.round(36 * (1 - t) + 21 * t);
    const g = Math.round(6 * (1 - t) + 2 * t);
    const b = Math.round(78 * (1 - t) + 48 * t);
    for (let x = 0; x < WIDTH; x += 1) {
      const idx = (y * WIDTH + x) * 3;
      pixels[idx] = r;
      pixels[idx + 1] = g;
      pixels[idx + 2] = b;
    }
  }

  // Subtle purple ambient circles matching Screen24SharedQuestionWonderland
  fillCircle(pixels, 1080, 110, 210, [108, 25, 229], 0.22);
  fillCircle(pixels, 95, 540, 145, [108, 25, 229], 0.18);

  // Top Wonderland Yellow brand strip
  fillRoundedRect(pixels, 48, 36, 232, 54, 16, [255, 232, 36]);
  drawText(pixels, 'SABI JAMB UTME', 68, 52, 2.5, [38, 5, 89], true);

  // Subject badge pill
  const subjUpper = truncateText(question.subjectLabel || question.subjectCanonical || 'JAMB', 18).toUpperCase();
  const subjWidth = Math.max(150, subjUpper.length * 16 + 44);
  fillRoundedRect(pixels, 298, 36, subjWidth, 54, 16, [108, 25, 229]);
  drawText(pixels, subjUpper, 320, 52, 2.5, [255, 255, 255], true);

  // Year / UTME pill on right
  const yearLabel = question.year ? `JAMB ${question.year}` : 'UTME CHALLENGE';
  const yearWidth = yearLabel.length * 15 + 38;
  fillRoundedRect(pixels, WIDTH - 48 - yearWidth, 36, yearWidth, 54, 16, [52, 14, 108]);
  drawText(pixels, yearLabel, WIDTH - 48 - yearWidth + 20, 52, 2.3, [255, 232, 36], true);

  // Topic & Media line
  const hasPassage = Boolean(question.section && question.section.trim());
  const hasVisual = Boolean(question.imageUrl || (question.mediaType && question.mediaType !== 'none'));
  const mediaHint = hasPassage && hasVisual
    ? '  |  [PASSAGE + DIAGRAM]'
    : hasPassage
    ? '  |  [COMPREHENSION PASSAGE]'
    : hasVisual
    ? '  |  [INCLUDES DIAGRAM/TABLE]'
    : '';
  const topicText = truncateText(`${question.topicLabel || 'Core Syllabus'}${mediaHint}`, 58);
  drawText(pixels, topicText, 52, 112, 2.3, [215, 195, 250], true);

  // Main Crisp White Question Card with yellow bottom shadow lip
  fillRoundedRect(pixels, 48, 154, WIDTH - 96, 266, 26, [226, 199, 0]);
  fillRoundedRect(pixels, 48, 148, WIDTH - 96, 264, 26, [255, 255, 255]);

  const stemLines = wrapLines(question.question, 46, 4);
  let stemY = 182;
  for (const line of stemLines) {
    drawText(pixels, line, 82, stemY, 3.6, [38, 5, 89], true);
    stemY += 54;
  }

  // Option A-D Teaser Grid (NEVER reveals the correct answer)
  const opts: Array<['A' | 'B' | 'C' | 'D', number, number]> = [
    ['A', 48, 438],
    ['B', 612, 438],
    ['C', 48, 502],
    ['D', 612, 502],
  ];
  for (const [letter, ox, oy] of opts) {
    fillRoundedRect(pixels, ox, oy, 540, 52, 14, [247, 243, 255]);
    fillRoundedRect(pixels, ox + 10, oy + 9, 34, 34, 10, [108, 25, 229]);
    drawText(pixels, letter, ox + 20, oy + 16, 2.6, [255, 255, 255], true);
    const optText = truncateText(question.options?.[letter] || '', 26);
    drawText(pixels, optText, ox + 58, oy + 18, 2.4, [38, 5, 89], false);
  }

  // Footer CTA bar
  drawText(
    pixels,
    'TAP LINK TO PICK A, B, C, OR D & CHECK INSTANT SOLUTION',
    52,
    582,
    2.2,
    [255, 232, 36],
    true
  );
  drawText(pixels, 'sabi.ng', WIDTH - 148, 582, 2.3, [215, 195, 250], true);

  return encodeRgbPng(WIDTH, HEIGHT, pixels);
}
