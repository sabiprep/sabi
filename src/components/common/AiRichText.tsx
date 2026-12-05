import React from 'react';
import MathText from '../MathText';
import type { QuestionChartPayload, QuestionTablePayload } from '../../types';
import { QuestionChartView, QuestionTableView } from './QuestionContentRenderer';

export interface AiDiagramSpec {
  shapeType:
    | 'right-triangle'
    | 'triangle'
    | 'circle'
    | 'rectangle'
    | 'coordinate-graph'
    | 'vectors'
    | 'bohr-atom'
    | 'circuit'
    | 'periodic-trend'
    | 'wave'
    | 'custom-svg';
  title?: string;
  caption?: string;
  labels?: Record<string, string>;
  svg?: string;
}

interface AiRichTextProps {
  text: string;
  className?: string;
  bulletClassName?: string;
  headingClassName?: string;
}

/**
 * Renders an inline line supporting `**bold**` spans and KaTeX math (`$...$` / `$$...$$`)
 * strictly using React elements (zero raw HTML injection).
 */
function renderInlineWithMath(line: string, keyPrefix: string): React.ReactNode {
  const parts = line.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const inner = part.slice(2, -2);
      return (
        <strong key={`${keyPrefix}-b-${idx}`} className="font-extrabold text-[#1E0347]">
          <MathText text={inner} />
        </strong>
      );
    }
    return <MathText key={`${keyPrefix}-t-${idx}`} text={part} />;
  });
}

function parsePipeTableBlock(lines: string[]): QuestionTablePayload | null {
  const pipeLines = lines.map((l) => l.trim()).filter((l) => (l.match(/\|/g) || []).length >= 2);
  if (pipeLines.length < 2) return null;

  const parseRow = (rowStr: string) =>
    rowStr
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());

  const headers = parseRow(pipeLines[0]);
  const dataLines = pipeLines.slice(1).filter((l) => !/^[\s|:-]+$/.test(l));
  if (dataLines.length === 0) return null;

  return {
    headers,
    rows: dataLines.map(parseRow),
  };
}

export function parseAiTableFence(rawBody: string): QuestionTablePayload | null {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed?.headers) && Array.isArray(parsed?.rows)) {
        return {
          caption: typeof parsed.caption === 'string' ? parsed.caption : undefined,
          headers: parsed.headers.map(String),
          rows: parsed.rows.map((r: unknown) =>
            Array.isArray(r) ? r.map(String) : [String(r)]
          ),
        };
      }
    } catch {
      // fall through to pipe table parsing
    }
  }

  const lines = trimmed
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  let caption: string | undefined;
  const contentLines: string[] = [];

  for (const line of lines) {
    if (/^(?:title|caption)\s*:/i.test(line) && !line.includes('|')) {
      caption = line.replace(/^(?:title|caption)\s*:/i, '').trim();
    } else {
      contentLines.push(line);
    }
  }

  const parsedPipe = parsePipeTableBlock(contentLines);
  if (!parsedPipe) return null;
  return {
    ...parsedPipe,
    ...(caption ? { caption } : {}),
  };
}

export function parseAiChartFence(
  rawBody: string,
  fenceHint: 'chart' | 'pie' | 'bar' | 'line' | 'graph' = 'chart'
): QuestionChartPayload | null {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;

  const defaultType: 'bar' | 'line' | 'pie' =
    fenceHint === 'pie' ? 'pie' : fenceHint === 'line' ? 'line' : 'bar';

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed?.data) && parsed.data.length > 0) {
        const rawType = String(parsed.chartType || parsed.type || defaultType).toLowerCase();
        const chartType: 'bar' | 'line' | 'pie' =
          rawType === 'pie' ? 'pie' : rawType === 'line' ? 'line' : 'bar';
        return {
          chartType,
          title: typeof parsed.title === 'string' ? parsed.title : undefined,
          xLabel: typeof parsed.xLabel === 'string' ? parsed.xLabel : undefined,
          yLabel: typeof parsed.yLabel === 'string' ? parsed.yLabel : undefined,
          data: parsed.data
            .map((d: any) => ({
              label: String(d?.label ?? d?.name ?? ''),
              value: Number(d?.value ?? d?.y ?? 0) || 0,
              ...(typeof d?.color === 'string' ? { color: d.color } : {}),
            }))
            .filter((d: { label: string }) => d.label.length > 0),
        };
      }
    } catch {
      // fall through to line format parsing
    }
  }

  const lines = trimmed
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  let chartType: 'bar' | 'line' | 'pie' = defaultType;
  let title: string | undefined;
  const data: { label: string; value: number }[] = [];

  for (const line of lines) {
    if (/^(?:type|chartType)\s*:/i.test(line)) {
      const t = line.replace(/^(?:type|chartType)\s*:/i, '').trim().toLowerCase();
      if (t === 'pie' || t === 'line' || t === 'bar') chartType = t;
      continue;
    }
    if (/^(?:title|caption)\s*:/i.test(line)) {
      title = line.replace(/^(?:title|caption)\s*:/i, '').trim();
      continue;
    }
    const colonMatch = line.match(/^([^:|]+)[:|]\s*(-?\d+(?:\.\d+)?)\s*%?$/);
    if (colonMatch) {
      data.push({
        label: colonMatch[1].replace(/^[-*•]\s*/, '').trim(),
        value: Number(colonMatch[2]),
      });
    }
  }

  if (data.length === 0) return null;
  return {
    chartType,
    ...(title ? { title } : {}),
    data,
  };
}

export function parseAiDiagramFence(rawBody: string): AiDiagramSpec | null {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('<svg') && trimmed.includes('</svg>')) {
    return {
      shapeType: 'custom-svg',
      svg: trimmed,
    };
  }

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const rawType = String(parsed.shapeType || parsed.type || 'right-triangle')
        .toLowerCase()
        .trim();
      return {
        shapeType: normalizeDiagramShapeType(rawType),
        title: typeof parsed.title === 'string' ? parsed.title : undefined,
        caption: typeof parsed.caption === 'string' ? parsed.caption : undefined,
        labels:
          parsed.labels && typeof parsed.labels === 'object' ? parsed.labels : undefined,
        svg: typeof parsed.svg === 'string' ? parsed.svg : undefined,
      };
    } catch {
      // fall through
    }
  }

  const lines = trimmed
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  let shapeType: AiDiagramSpec['shapeType'] = 'right-triangle';
  let title: string | undefined;
  let caption: string | undefined;
  const labels: Record<string, string> = {};

  for (const line of lines) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.+)$/);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const val = kv[2].trim();
    if (key === 'type' || key === 'shape' || key === 'shapetype' || key === 'diagram') {
      shapeType = normalizeDiagramShapeType(val.toLowerCase());
    } else if (key === 'title') {
      title = val;
    } else if (key === 'caption') {
      caption = val;
    } else {
      labels[key] = val;
    }
  }

  return {
    shapeType,
    ...(title ? { title } : {}),
    ...(caption ? { caption } : {}),
    labels,
  };
}

function normalizeDiagramShapeType(raw: string): AiDiagramSpec['shapeType'] {
  if (raw.includes('right') && raw.includes('triangle')) return 'right-triangle';
  if (raw.includes('triangle')) return 'triangle';
  if (raw.includes('circle') || raw.includes('sector')) return 'circle';
  if (raw.includes('rect') || raw.includes('square')) return 'rectangle';
  if (raw.includes('coord') || raw.includes('parabola') || raw.includes('quad') || raw.includes('axis')) {
    return 'coordinate-graph';
  }
  if (raw.includes('vector') || raw.includes('force')) return 'vectors';
  if (raw.includes('atom') || raw.includes('bohr') || raw.includes('shell')) return 'bohr-atom';
  if (raw.includes('circuit') || raw.includes('ohm') || raw.includes('resistor')) return 'circuit';
  if (raw.includes('periodic')) return 'periodic-trend';
  if (raw.includes('wave') || raw.includes('sine')) return 'wave';
  return 'right-triangle';
}

/**
 * Deterministic, pure-React SVG Shape & Scientific Diagram Renderer for SABI AI explanations.
 */
export function AiDiagramView({ spec }: { spec: AiDiagramSpec }) {
  const labels = spec.labels || {};

  if (spec.shapeType === 'custom-svg' && spec.svg) {
    const safeSvg = spec.svg
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript:/gi, '');
    return (
      <div
        data-testid="ai-rich-shape-diagram"
        className="my-3 rounded-[18px] bg-[#FAF7FF] border-2 border-[#E2D4FA] p-4 flex flex-col items-center"
      >
        {spec.title && (
          <div className="text-[14px] font-extrabold text-[#260559] mb-2 text-center">
            <MathText text={spec.title} />
          </div>
        )}
        <div
          className="w-full max-w-[340px] flex items-center justify-center [&>svg]:w-full [&>svg]:h-auto [&>svg]:max-h-[210px]"
          dangerouslySetInnerHTML={{ __html: safeSvg }}
        />
        {spec.caption && (
          <div className="mt-2 text-[13px] font-bold text-[#5A467A] text-center">
            <MathText text={spec.caption} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid="ai-rich-shape-diagram"
      className="my-3 rounded-[18px] bg-[#FAF7FF] border-2 border-[#E2D4FA] p-4 flex flex-col items-center"
    >
      {spec.title && (
        <div className="text-[14.5px] font-extrabold text-[#260559] mb-2 text-center">
          <MathText text={spec.title} />
        </div>
      )}

      <svg
        viewBox="0 0 320 185"
        className="w-full max-w-[340px] h-auto overflow-visible"
        role="img"
        aria-label={spec.title || `JAMB ${spec.shapeType} diagram`}
      >
        {spec.shapeType === 'right-triangle' && (
          <g>
            <polygon
              points="55,148 235,148 55,36"
              fill="#EFE6FF"
              stroke="#6C19E5"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            {/* Right-angle square marker */}
            <polyline
              points="55,130 73,130 73,148"
              fill="none"
              stroke="#260559"
              strokeWidth="2.2"
            />
            {/* Angle arc at bottom-right vertex */}
            <path
              d="M 198 148 A 37 37 0 0 1 204 129"
              fill="none"
              stroke="#FF7A00"
              strokeWidth="2.5"
            />
            <text x="184" y="140" fontSize="12" fontWeight="800" fill="#C2410C">
              {labels.angle || 'θ'}
            </text>
            <text x="145" y="168" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#260559">
              {labels.base || labels.adjacent || 'Adjacent (b)'}
            </text>
            <text x="44" y="96" textAnchor="end" fontSize="12.5" fontWeight="800" fill="#260559">
              {labels.height || labels.opposite || 'Opposite (a)'}
            </text>
            <text x="158" y="82" textAnchor="start" fontSize="12.5" fontWeight="800" fill="#6C19E5">
              {labels.hypotenuse || 'Hypotenuse (c)'}
            </text>
          </g>
        )}

        {spec.shapeType === 'triangle' && (
          <g>
            <polygon
              points="160,26 52,152 268,152"
              fill="#EFE6FF"
              stroke="#6C19E5"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            <line
              x1="160"
              y1="26"
              x2="160"
              y2="152"
              stroke="#FF7A00"
              strokeWidth="2"
              strokeDasharray="4 4"
            />
            <text x="160" y="18" textAnchor="middle" fontSize="12" fontWeight="800" fill="#260559">
              {labels.top || 'A'}
            </text>
            <text x="40" y="158" textAnchor="end" fontSize="12" fontWeight="800" fill="#260559">
              {labels.left || 'B'}
            </text>
            <text x="280" y="158" textAnchor="start" fontSize="12" fontWeight="800" fill="#260559">
              {labels.right || 'C'}
            </text>
            <text x="166" y="100" fontSize="11.5" fontWeight="800" fill="#C2410C">
              {labels.height || 'h'}
            </text>
            <text x="160" y="171" textAnchor="middle" fontSize="12" fontWeight="800" fill="#260559">
              {labels.base || 'Base (b)'}
            </text>
          </g>
        )}

        {spec.shapeType === 'circle' && (
          <g>
            <circle
              cx="160"
              cy="92"
              r="64"
              fill="#EFE6FF"
              stroke="#6C19E5"
              strokeWidth="3"
            />
            <circle cx="160" cy="92" r="4" fill="#260559" />
            <line x1="160" y1="92" x2="224" y2="92" stroke="#FF7A00" strokeWidth="2.8" />
            <text x="192" y="84" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#C2410C">
              {labels.radius || 'r'}
            </text>
            <text x="150" y="96" textAnchor="end" fontSize="11.5" fontWeight="800" fill="#260559">
              O
            </text>
          </g>
        )}

        {spec.shapeType === 'rectangle' && (
          <g>
            <rect
              x="60"
              y="38"
              width="200"
              height="106"
              rx="6"
              fill="#EFE6FF"
              stroke="#6C19E5"
              strokeWidth="3"
            />
            <line
              x1="60"
              y1="144"
              x2="260"
              y2="38"
              stroke="#FF7A00"
              strokeWidth="2"
              strokeDasharray="5 4"
            />
            <text x="160" y="165" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="#260559">
              {labels.length || 'Length (L)'}
            </text>
            <text x="268" y="95" textAnchor="start" fontSize="12.5" fontWeight="800" fill="#260559">
              {labels.width || 'Width (W)'}
            </text>
          </g>
        )}

        {spec.shapeType === 'coordinate-graph' && (
          <g>
            {/* X and Y axes */}
            <line x1="35" y1="132" x2="285" y2="132" stroke="#260559" strokeWidth="2.2" />
            <line x1="160" y1="16" x2="160" y2="168" stroke="#260559" strokeWidth="2.2" />
            {/* Parabola curve */}
            <path
              d="M 75 28 Q 160 198 245 28"
              fill="none"
              stroke="#6C19E5"
              strokeWidth="3.2"
            />
            {/* Roots & Vertex */}
            <circle cx="111" cy="132" r="4.5" fill="#FF7A00" />
            <circle cx="209" cy="132" r="4.5" fill="#FF7A00" />
            <circle cx="160" cy="113" r="4.5" fill="#059669" />
            <text x="278" y="124" fontSize="11.5" fontWeight="800" fill="#260559">
              x
            </text>
            <text x="168" y="26" fontSize="11.5" fontWeight="800" fill="#260559">
              y
            </text>
            <text x="160" y="154" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#059669">
              {labels.vertex || 'Turning Point'}
            </text>
          </g>
        )}

        {spec.shapeType === 'vectors' && (
          <g>
            <line x1="56" y1="144" x2="244" y2="144" stroke="#260559" strokeWidth="2.8" />
            <line x1="56" y1="144" x2="56" y2="38" stroke="#260559" strokeWidth="2.8" />
            <line x1="56" y1="144" x2="236" y2="44" stroke="#6C19E5" strokeWidth="3.4" />
            <circle cx="236" cy="44" r="4.5" fill="#6C19E5" />
            <path
              d="M 102 144 A 46 46 0 0 0 96 122"
              fill="none"
              stroke="#FF7A00"
              strokeWidth="2.5"
            />
            <text x="112" y="135" fontSize="12" fontWeight="800" fill="#C2410C">
              {labels.angle || 'θ'}
            </text>
            <text x="150" y="165" textAnchor="middle" fontSize="12" fontWeight="800" fill="#260559">
              {labels.fx || 'Fx = F cos θ'}
            </text>
            <text x="48" y="92" textAnchor="end" fontSize="12" fontWeight="800" fill="#260559">
              {labels.fy || 'Fy = F sin θ'}
            </text>
            <text x="155" y="78" fontSize="12.5" fontWeight="800" fill="#6C19E5">
              {labels.resultant || 'Resultant R'}
            </text>
          </g>
        )}

        {spec.shapeType === 'bohr-atom' && (
          <g>
            <circle cx="160" cy="92" r="18" fill="#6C19E5" />
            <text x="160" y="96" textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#FFE824">
              {labels.nucleus || 'p⁺ + n⁰'}
            </text>
            <circle
              cx="160"
              cy="92"
              r="42"
              fill="none"
              stroke="#8B5CF6"
              strokeWidth="1.8"
              strokeDasharray="4 3"
            />
            <circle
              cx="160"
              cy="92"
              r="68"
              fill="none"
              stroke="#6C19E5"
              strokeWidth="2"
            />
            {/* Electrons */}
            <circle cx="160" cy="50" r="4.5" fill="#FF7A00" />
            <circle cx="160" cy="134" r="4.5" fill="#FF7A00" />
            <circle cx="92" cy="92" r="4.5" fill="#059669" />
            <circle cx="228" cy="92" r="4.5" fill="#059669" />
            <circle cx="160" cy="24" r="4.5" fill="#059669" />
            <circle cx="160" cy="160" r="4.5" fill="#059669" />
          </g>
        )}

        {spec.shapeType === 'circuit' && (
          <g>
            <rect
              x="54"
              y="38"
              width="212"
              height="108"
              fill="none"
              stroke="#260559"
              strokeWidth="2.6"
            />
            {/* Top Resistor badge */}
            <rect
              x="120"
              y="26"
              width="80"
              height="24"
              rx="6"
              fill="#EFE6FF"
              stroke="#6C19E5"
              strokeWidth="2.4"
            />
            <text x="160" y="42" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#6C19E5">
              {labels.resistor || 'R (Ω)'}
            </text>
            {/* Bottom EMF source badge */}
            <rect
              x="122"
              y="134"
              width="76"
              height="24"
              rx="6"
              fill="#FFF7D6"
              stroke="#D97706"
              strokeWidth="2.4"
            />
            <text x="160" y="150" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#B45309">
              {labels.voltage || 'V = IR'}
            </text>
          </g>
        )}

        {spec.shapeType === 'periodic-trend' && (
          <g>
            <rect
              x="44"
              y="32"
              width="232"
              height="120"
              rx="14"
              fill="#EFE6FF"
              stroke="#6C19E5"
              strokeWidth="2.4"
            />
            <line x1="70" y1="68" x2="246" y2="68" stroke="#6C19E5" strokeWidth="3" />
            <polygon points="246,68 234,62 234,74" fill="#6C19E5" />
            <text x="158" y="57" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#260559">
              {labels.across || 'Across Period → Atomic Radius Decreases'}
            </text>
            <line x1="82" y1="84" x2="82" y2="140" stroke="#FF7A00" strokeWidth="3" />
            <polygon points="82,140 76,129 88,129" fill="#FF7A00" />
            <text x="96" y="116" fontSize="11.5" fontWeight="800" fill="#C2410C">
              {labels.down || 'Down Group ↓ Radius Increases'}
            </text>
          </g>
        )}

        {spec.shapeType === 'wave' && (
          <g>
            <line x1="30" y1="92" x2="290" y2="92" stroke="#4A356E" strokeWidth="2" />
            <path
              d="M 40 92 Q 70 22 100 92 T 160 92 T 220 92 T 280 92"
              fill="none"
              stroke="#6C19E5"
              strokeWidth="3.2"
            />
            <line
              x1="70"
              y1="57"
              x2="190"
              y2="57"
              stroke="#FF7A00"
              strokeWidth="2"
              strokeDasharray="4 3"
            />
            <text x="130" y="48" textAnchor="middle" fontSize="12" fontWeight="800" fill="#C2410C">
              {labels.wavelength || 'Wavelength (λ)'}
            </text>
          </g>
        )}
      </svg>

      {spec.caption && (
        <div className="mt-2 text-[13px] font-bold text-[#5A467A] text-center">
          <MathText text={spec.caption} />
        </div>
      )}
    </div>
  );
}

type SegmentBlock =
  | { kind: 'prose'; content: string }
  | { kind: 'table'; table: QuestionTablePayload }
  | { kind: 'chart'; chart: QuestionChartPayload }
  | { kind: 'diagram'; diagram: AiDiagramSpec };

/**
 * Splits raw SABI AI markdown into structured visual blocks (`table`, `chart`/`pie`/`bar`/`line`,
 * `diagram`/`shape`/`svg`) and rich prose blocks so every explanation renders in full visual detail.
 */
function tokenizeRichBlocks(rawText: string): SegmentBlock[] {
  const segments: SegmentBlock[] = [];
  const fenceRegex = /```(table|chart|pie|bar|line|graph|diagram|shape|svg)\s*\n([\s\S]*?)```/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(rawText)) !== null) {
    const before = rawText.slice(lastIndex, match.index).trim();
    if (before) {
      segments.push({ kind: 'prose', content: before });
    }

    const fenceKind = match[1].toLowerCase();
    const fenceBody = match[2];

    if (fenceKind === 'table') {
      const table = parseAiTableFence(fenceBody);
      if (table) {
        segments.push({ kind: 'table', table });
      } else {
        segments.push({ kind: 'prose', content: fenceBody });
      }
    } else if (
      fenceKind === 'chart' ||
      fenceKind === 'pie' ||
      fenceKind === 'bar' ||
      fenceKind === 'line' ||
      fenceKind === 'graph'
    ) {
      const chart = parseAiChartFence(
        fenceBody,
        fenceKind as 'chart' | 'pie' | 'bar' | 'line' | 'graph'
      );
      if (chart) {
        segments.push({ kind: 'chart', chart });
      } else {
        segments.push({ kind: 'prose', content: fenceBody });
      }
    } else if (fenceKind === 'diagram' || fenceKind === 'shape' || fenceKind === 'svg') {
      const diagram = parseAiDiagramFence(fenceBody);
      if (diagram) {
        segments.push({ kind: 'diagram', diagram });
      } else {
        segments.push({ kind: 'prose', content: fenceBody });
      }
    }

    lastIndex = match.index + match[0].length;
  }

  const remaining = rawText.slice(lastIndex).trim();
  if (remaining) {
    segments.push({ kind: 'prose', content: remaining });
  }

  return segments;
}

function isMeasureHighlightLine(line: string): boolean {
  const cleaned = line.replace(/^\*\*|\*\*$/g, '').trim();
  if (line.startsWith('> ')) return true;
  return /^(?:key\s+measure|measure\s+point|important\s+measure|jamb\s+rule|exam\s+trap|jamb\s+shortcut|shortcut|key\s+formula|formula\s+check|key\s+point|takeaway)\s*:/i.test(
    cleaned
  );
}

/**
 * Safe, pure-React rich text + KaTeX + Table + Chart (Pie/Bar/Line) + Shape/Diagram renderer
 * for SABI AI Tutor replies, Socratic hints, wrong-option diagnoses, and Exam Coach breakdowns.
 * Upgraded in Phase 9 to SABI's signature large, easy-to-read typography (`text-[16.5px] sm:text-[18px]`).
 */
export function AiRichText({
  text,
  className = 'space-y-3 text-[16.5px] sm:text-[18px] font-semibold leading-[1.65] text-[#260559] break-words [&_.katex]:text-[1.06em]',
  bulletClassName = 'bg-[#6C19E5]',
  headingClassName = 'text-[18.5px] sm:text-[20px] font-bold text-[#260559] pt-1 leading-snug',
}: AiRichTextProps) {
  const normalized = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return null;

  const segments = tokenizeRichBlocks(normalized);

  return (
    <div className={className} data-testid="sabi-ai-rich-text">
      {segments.map((segment, segIdx) => {
        if (segment.kind === 'table') {
          return <QuestionTableView key={`tbl-${segIdx}`} table={segment.table} theme="light" />;
        }
        if (segment.kind === 'chart') {
          return <QuestionChartView key={`cht-${segIdx}`} chart={segment.chart} theme="light" />;
        }
        if (segment.kind === 'diagram') {
          return <AiDiagramView key={`dgm-${segIdx}`} spec={segment.diagram} />;
        }

        const blocks = segment.content
          .split(/\n{2,}/)
          .map((b) => b.trim())
          .filter(Boolean);

        return (
          <React.Fragment key={`seg-${segIdx}`}>
            {blocks.map((block, bIdx) => {
              const lines = block
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean);

              // 1. Inline Markdown Pipe Table Block (`| Col 1 | Col 2 |`)
              const inlineTable = parsePipeTableBlock(lines);
              if (inlineTable && lines.filter((l) => l.includes('|')).length >= 2) {
                const nonTableLines = lines.filter((l) => (l.match(/\|/g) || []).length < 2);
                return (
                  <div key={`itbl-${segIdx}-${bIdx}`} className="space-y-2">
                    {nonTableLines.map((nl, nlIdx) => (
                      <p key={`ntl-${nlIdx}`}>
                        {renderInlineWithMath(nl, `ntl-${segIdx}-${bIdx}-${nlIdx}`)}
                      </p>
                    ))}
                    <QuestionTableView table={inlineTable} theme="light" />
                  </div>
                );
              }

              // 2. Single Markdown Heading (`### Step 1`)
              if (lines.length === 1 && /^#{1,3}\s+/.test(lines[0])) {
                const title = lines[0].replace(/^#{1,3}\s+/, '');
                return (
                  <h4
                    key={`h-${segIdx}-${bIdx}`}
                    className={headingClassName}
                    style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                  >
                    {renderInlineWithMath(title, `h-${segIdx}-${bIdx}`)}
                  </h4>
                );
              }

              // 3. Highlighted Measure Point / Key Rule / Exam Trap Callout Card
              if (lines.length === 1 && isMeasureHighlightLine(lines[0])) {
                const cleanedLine = lines[0].replace(/^>\s*/, '');
                return (
                  <div
                    key={`measure-${segIdx}-${bIdx}`}
                    data-testid="ai-rich-measure-callout"
                    className="rounded-[16px] bg-[#F6F0FF] border-l-[4px] border-[#6C19E5] px-4 py-3 text-[16px] sm:text-[17.5px] font-bold text-[#260559] leading-relaxed"
                  >
                    {renderInlineWithMath(cleanedLine, `mc-${segIdx}-${bIdx}`)}
                  </div>
                );
              }

              // 4. Unordered Bullet List
              const isUnorderedList =
                lines.length >= 2 && lines.every((l) => /^[-*•]\s+/.test(l));
              if (isUnorderedList) {
                return (
                  <ul key={`ul-${segIdx}-${bIdx}`} className="space-y-2 pl-0.5">
                    {lines.map((line, lIdx) => (
                      <li key={lIdx} className="flex items-start gap-2.5">
                        <span
                          className={`mt-2.5 w-2 h-2 rounded-full shrink-0 ${bulletClassName}`}
                        />
                        <span className="min-w-0 flex-1">
                          {renderInlineWithMath(
                            line.replace(/^[-*•]\s+/, ''),
                            `ul-${segIdx}-${bIdx}-${lIdx}`
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                );
              }

              // 5. Numbered Step-by-Step List (`1. First...` `2. Second...`)
              const isNumberedList =
                lines.length >= 2 && lines.every((l) => /^\d+[.)]\s+/.test(l));
              if (isNumberedList) {
                return (
                  <ol key={`ol-${segIdx}-${bIdx}`} className="space-y-2.5 pl-0.5">
                    {lines.map((line, lIdx) => {
                      const match = line.match(/^(\d+)[.)]\s+(.*)$/);
                      const num = match ? match[1] : String(lIdx + 1);
                      const content = match ? match[2] : line;
                      return (
                        <li
                          key={lIdx}
                          className="flex items-start gap-2.5 rounded-[15px] bg-[#FAF7FF] border border-[#EDE3FC] px-3.5 py-2.5"
                        >
                          <span className="mt-0.5 w-6 h-6 rounded-full bg-[#6C19E5] text-[#FFE824] font-extrabold text-[12.5px] flex items-center justify-center shrink-0">
                            {num}
                          </span>
                          <span className="min-w-0 flex-1">
                            {renderInlineWithMath(content, `ol-${segIdx}-${bIdx}-${lIdx}`)}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                );
              }

              // 6. Mixed Paragraph / Multi-Line Block
              return (
                <div key={`pblk-${segIdx}-${bIdx}`} className="space-y-2">
                  {lines.map((line, lIdx) => {
                    if (/^#{1,3}\s+/.test(line)) {
                      return (
                        <h4
                          key={lIdx}
                          className={headingClassName}
                          style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                        >
                          {renderInlineWithMath(
                            line.replace(/^#{1,3}\s+/, ''),
                            `mh-${segIdx}-${bIdx}-${lIdx}`
                          )}
                        </h4>
                      );
                    }
                    if (isMeasureHighlightLine(line)) {
                      return (
                        <div
                          key={lIdx}
                          data-testid="ai-rich-measure-callout"
                          className="rounded-[16px] bg-[#F6F0FF] border-l-[4px] border-[#6C19E5] px-4 py-3 text-[16px] sm:text-[17.5px] font-bold text-[#260559] leading-relaxed"
                        >
                          {renderInlineWithMath(
                            line.replace(/^>\s*/, ''),
                            `mmc-${segIdx}-${bIdx}-${lIdx}`
                          )}
                        </div>
                      );
                    }
                    if (/^[-*•]\s+/.test(line)) {
                      return (
                        <div key={lIdx} className="flex items-start gap-2.5">
                          <span
                            className={`mt-2.5 w-2 h-2 rounded-full shrink-0 ${bulletClassName}`}
                          />
                          <span className="min-w-0 flex-1">
                            {renderInlineWithMath(
                              line.replace(/^[-*•]\s+/, ''),
                              `mb-${segIdx}-${bIdx}-${lIdx}`
                            )}
                          </span>
                        </div>
                      );
                    }
                    if (/^\d+[.)]\s+/.test(line)) {
                      const match = line.match(/^(\d+)[.)]\s+(.*)$/);
                      const num = match ? match[1] : String(lIdx + 1);
                      const content = match ? match[2] : line;
                      return (
                        <div
                          key={lIdx}
                          className="flex items-start gap-2.5 rounded-[15px] bg-[#FAF7FF] border border-[#EDE3FC] px-3.5 py-2.5"
                        >
                          <span className="mt-0.5 w-6 h-6 rounded-full bg-[#6C19E5] text-[#FFE824] font-extrabold text-[12.5px] flex items-center justify-center shrink-0">
                            {num}
                          </span>
                          <span className="min-w-0 flex-1">
                            {renderInlineWithMath(content, `mol-${segIdx}-${bIdx}-${lIdx}`)}
                          </span>
                        </div>
                      );
                    }
                    return (
                      <p key={lIdx}>
                        {renderInlineWithMath(line, `p-${segIdx}-${bIdx}-${lIdx}`)}
                      </p>
                    );
                  })}
                </div>
              );
            })}
          </React.Fragment>
        );
      })}
    </div>
  );
}
