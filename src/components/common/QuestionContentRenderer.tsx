import React, { useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, Flame, Maximize2, X } from 'lucide-react';
import MathText from '../MathText';
import type {
  QuestionChartPayload,
  QuestionMediaPayload,
  QuestionMediaType,
  QuestionTablePayload,
} from '../../types';
import {
  formatHighYieldYearsBadge,
  isQuestionMissingRequiredMedia,
} from '../../utils/questionFingerprinting';

export { isQuestionMissingRequiredMedia };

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
      .map(cell => cell.trim());

  const headers = parseRow(tableLines[0]);
  const dataLines = tableLines
    .slice(1)
    .filter(l => !/^[\s|:-]+$/.test(l));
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

/**
 * Renders a structured JAMB exam table (Accounting ledgers, Economics schedules, Statistics tables).
 */
export function QuestionTableView({
  table,
  theme = 'light',
}: {
  table: QuestionTablePayload;
  theme?: 'dark' | 'light';
}) {
  const isDark = theme === 'dark';
  return (
    <div
      className={`my-3 rounded-[16px] overflow-hidden border ${
        isDark
          ? 'bg-[#280959] border-white/15 text-white'
          : 'bg-[#FAF7FF] border-[#E2D4FA] text-[#260559]'
      }`}
    >
      {table.caption && (
        <div
          className={`px-3.5 py-2 text-[13.5px] sm:text-[14.5px] font-extrabold uppercase tracking-wider border-b ${
            isDark
              ? 'bg-[#340E70] border-white/10 text-[#FFE51E]'
              : 'bg-[#EFE6FF] border-[#E2D4FA] text-[#6C19E5]'
          }`}
        >
          <MathText text={table.caption} />
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-[15.5px] sm:text-[16.5px] leading-relaxed [&_.katex]:text-[1.06em]">
          {table.headers.length > 0 && (
            <thead>
              <tr
                className={
                  isDark
                    ? 'bg-[#310C6A] text-[#FFE51E] border-b border-white/15'
                    : 'bg-[#F2EAFF] text-[#260559] border-b border-[#DFCFFA]'
                }
              >
                {table.headers.map((header, idx) => (
                  <th
                    key={`th-${idx}`}
                    className="px-3.5 py-2.5 font-extrabold whitespace-nowrap"
                    style={{ textAlign: table.alignments?.[idx] || 'left' }}
                  >
                    <MathText text={header} />
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {table.rows.map((row, rIdx) => (
              <tr
                key={`tr-${rIdx}`}
                className={
                  isDark
                    ? rIdx % 2 === 0
                      ? 'bg-[#250753]'
                      : 'bg-[#2C0A61]'
                    : rIdx % 2 === 0
                    ? 'bg-white'
                    : 'bg-[#FAF7FF]'
                }
              >
                {row.map((cell, cIdx) => (
                  <td
                    key={`td-${rIdx}-${cIdx}`}
                    className={`px-3.5 py-2 font-bold border-t ${
                      isDark ? 'border-white/10' : 'border-[#EDE4FC]'
                    }`}
                    style={{ textAlign: table.alignments?.[cIdx] || 'left' }}
                  >
                    <MathText text={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Renders deterministic SVG Bar, Line, or Pie charts from structured JSON coordinates.
 */
export function QuestionChartView({
  chart,
  theme = 'light',
}: {
  chart: QuestionChartPayload;
  theme?: 'dark' | 'light';
}) {
  const isDark = theme === 'dark';
  const points = Array.isArray(chart.data) ? chart.data : [];
  if (points.length === 0) return null;

  const maxVal = Math.max(...points.map(p => Number(p.value) || 0), 1);
  const defaultPalette = ['#6C19E5', '#FF7A00', '#059669', '#260559', '#DC2626', '#D97706'];

  return (
    <div
      className={`my-3 rounded-[16px] p-3.5 sm:p-4 border ${
        isDark
          ? 'bg-white text-[#260559] border-white/20'
          : 'bg-[#FAF7FF] text-[#260559] border-[#E2D4FA]'
      }`}
    >
      {chart.title && (
        <div className="text-[15px] sm:text-[16px] font-extrabold text-[#260559] mb-2.5 text-center">
          <MathText text={chart.title} />
        </div>
      )}

      {(chart.xLabel || chart.yLabel) && (
        <div className="flex flex-wrap items-center justify-center gap-2 mb-2 text-[11.5px] font-extrabold text-[#5A467A]">
          {chart.yLabel && (
            <span className="px-2 py-0.5 rounded-full bg-white border border-[#DFCFFA]">
              Y: {chart.yLabel}
            </span>
          )}
          {chart.xLabel && (
            <span className="px-2 py-0.5 rounded-full bg-white border border-[#DFCFFA]">
              X: {chart.xLabel}
            </span>
          )}
        </div>
      )}

      {chart.chartType === 'bar' || chart.chartType === 'line' ? (
        <svg
          viewBox="0 0 360 198"
          className="w-full max-w-[420px] mx-auto h-auto overflow-visible"
          role="img"
          aria-label={chart.title || 'Question graph'}
        >
          {/* Axes */}
          <line x1="42" y1="16" x2="42" y2="150" stroke="#4A356E" strokeWidth="2" />
          <line x1="42" y1="150" x2="342" y2="150" stroke="#4A356E" strokeWidth="2" />

          {/* Horizontal grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
            const y = 150 - ratio * 124;
            const labelVal = Math.round(ratio * maxVal * 10) / 10;
            return (
              <g key={`grid-${idx}`}>
                <line
                  x1="42"
                  y1={y}
                  x2="342"
                  y2={y}
                  stroke="#E5DCF7"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                <text
                  x="36"
                  y={y + 4}
                  textAnchor="end"
                  fontSize="10"
                  fontWeight="700"
                  fill="#5A467A"
                >
                  {labelVal}
                </text>
              </g>
            );
          })}

          {chart.chartType === 'bar' &&
            points.map((pt, idx) => {
              const slotWidth = 285 / points.length;
              const barWidth = Math.min(36, slotWidth * 0.62);
              const x = 50 + idx * slotWidth + (slotWidth - barWidth) / 2;
              const barHeight = Math.max(2, (Number(pt.value) / maxVal) * 124);
              const y = 150 - barHeight;
              const fill = pt.color || defaultPalette[idx % defaultPalette.length];
              return (
                <g key={`bar-${idx}`}>
                  <rect x={x} y={y} width={barWidth} height={barHeight} rx="4" fill={fill} />
                  <text
                    x={x + barWidth / 2}
                    y={y - 5}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="800"
                    fill="#260559"
                  >
                    {pt.value}
                  </text>
                  <text
                    x={x + barWidth / 2}
                    y="166"
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="#3B2264"
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}

          {chart.chartType === 'line' && (
            <>
              <polyline
                fill="none"
                stroke="#6C19E5"
                strokeWidth="2.8"
                points={points
                  .map((pt, idx) => {
                    const step = points.length > 1 ? 270 / (points.length - 1) : 0;
                    const x = 55 + idx * step;
                    const y = 150 - (Number(pt.value) / maxVal) * 124;
                    return `${x},${y}`;
                  })
                  .join(' ')}
              />
              {points.map((pt, idx) => {
                const step = points.length > 1 ? 270 / (points.length - 1) : 0;
                const x = 55 + idx * step;
                const y = 150 - (Number(pt.value) / maxVal) * 124;
                return (
                  <g key={`pt-${idx}`}>
                    <circle cx={x} cy={y} r="4.5" fill="#FF7A00" stroke="#fff" strokeWidth="1.5" />
                    <text
                      x={x}
                      y={y - 7}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="800"
                      fill="#260559"
                    >
                      {pt.value}
                    </text>
                    <text
                      x={x}
                      y="166"
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill="#3B2264"
                    >
                      {pt.label}
                    </text>
                  </g>
                );
              })}
            </>
          )}
        </svg>
      ) : (
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <svg
            viewBox="0 0 180 180"
            className="w-[155px] h-[155px] shrink-0 overflow-visible"
            role="img"
            aria-label={chart.title || 'Pie chart'}
            data-testid="sabi-pie-chart-svg"
          >
            {(() => {
              const total = Math.max(
                points.reduce((sum, p) => sum + Math.max(0, Number(p.value) || 0), 0),
                1
              );
              let cumulativeAngle = -Math.PI / 2;
              const cx = 90;
              const cy = 90;
              const r = 74;

              return points.map((pt, idx) => {
                const val = Math.max(0, Number(pt.value) || 0);
                const sliceAngle = (val / total) * Math.PI * 2;
                const startAngle = cumulativeAngle;
                const endAngle = cumulativeAngle + sliceAngle;
                cumulativeAngle = endAngle;
                const fill = pt.color || defaultPalette[idx % defaultPalette.length];

                if (sliceAngle >= Math.PI * 2 - 0.001) {
                  return (
                    <circle
                      key={`pie-full-${idx}`}
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill={fill}
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                  );
                }

                const x1 = cx + r * Math.cos(startAngle);
                const y1 = cy + r * Math.sin(startAngle);
                const x2 = cx + r * Math.cos(endAngle);
                const y2 = cy + r * Math.sin(endAngle);
                const largeArcFlag = sliceAngle > Math.PI ? 1 : 0;
                const pathData = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArcFlag} 1 ${x2} ${y2} Z`;

                const midAngle = startAngle + sliceAngle / 2;
                const labelR = r * 0.62;
                const lx = cx + labelR * Math.cos(midAngle);
                const ly = cy + labelR * Math.sin(midAngle);
                const pct = Math.round((val / total) * 100);

                return (
                  <g key={`pie-slice-${idx}`}>
                    <path d={pathData} fill={fill} stroke="#FFFFFF" strokeWidth="2" />
                    {pct >= 9 && (
                      <text
                        x={lx}
                        y={ly + 4}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="800"
                        fill="#FFFFFF"
                      >
                        {pct}%
                      </text>
                    )}
                  </g>
                );
              });
            })()}
          </svg>

          <div className="flex flex-wrap sm:flex-col justify-center gap-2 text-[15px] sm:text-[16px] font-bold">
            {(() => {
              const total = Math.max(
                points.reduce((sum, p) => sum + Math.max(0, Number(p.value) || 0), 0),
                1
              );
              return points.map((pt, idx) => {
                const val = Math.max(0, Number(pt.value) || 0);
                const pct = Math.round((val / total) * 100);
                return (
                  <div
                    key={`pie-item-${idx}`}
                    className="px-3 py-1.5 rounded-full bg-white border border-[#DFCFFA] flex items-center gap-2"
                  >
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{
                        backgroundColor: pt.color || defaultPalette[idx % defaultPalette.length],
                      }}
                    />
                    <span>
                      <MathText text={pt.label} />: <strong>{pt.value}</strong> ({pct}%)
                    </span>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Renders any attached visual media for a question:
 * - Raster diagram image (`imageUrl`) with tap-to-zoom full-screen lightbox
 * - Vector diagram (`mediaPayload.svg`)
 * - Structured data table (`mediaPayload.table`)
 * - Structured chart/graph (`mediaPayload.chart`)
 */
export function QuestionMediaView({
  imageUrl,
  mediaType,
  mediaPayload,
  altText = 'JAMB question diagram',
  theme = 'light',
  compact = false,
}: {
  imageUrl?: string | null;
  mediaType?: QuestionMediaType;
  mediaPayload?: QuestionMediaPayload | null;
  altText?: string;
  theme?: 'dark' | 'light';
  compact?: boolean;
}) {
  const [zoomed, setZoomed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  const hasImage = Boolean(imageUrl && imageUrl.trim().length > 0 && !imageFailed);
  const hasSvg = Boolean(mediaPayload?.svg && mediaPayload.svg.trim().startsWith('<svg'));
  const hasTable = Boolean(mediaPayload?.table && mediaPayload.table.rows?.length);
  const hasChart = Boolean(mediaPayload?.chart && mediaPayload.chart.data?.length);

  if (!hasImage && !hasSvg && !hasTable && !hasChart && (!mediaType || mediaType === 'none')) {
    return null;
  }

  return (
    <div className={compact ? 'my-2.5' : 'my-3.5'}>
      {/* 1. Raster Diagram / Figure Image with Tap-to-Zoom Lightbox */}
      {hasImage && (
        <div className="relative inline-block max-w-full">
          <div
            onClick={() => setZoomed(true)}
            role="button"
            tabIndex={0}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') setZoomed(true);
            }}
            aria-label="Tap to zoom diagram"
            className="group relative rounded-[18px] bg-white p-2.5 sm:p-3.5 border-2 border-[#E2D4FA] shadow-xs inline-flex flex-col items-center cursor-zoom-in max-w-full"
          >
            <img
              src={imageUrl!}
              alt={mediaPayload?.alt || altText}
              loading="eager"
              onError={() => setImageFailed(true)}
              className={`w-auto object-contain rounded-[10px] ${
                compact ? 'max-h-[165px]' : 'max-h-[230px] sm:max-h-[270px]'
              }`}
            />
            <span className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F3ECFF] text-[#6C19E5] text-[12px] font-extrabold">
              <Maximize2 size={11} />
              <span>Tap diagram to zoom</span>
            </span>
          </div>

          {zoomed && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Zoomed question diagram"
              className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex flex-col items-center justify-center p-4"
              onClick={() => setZoomed(false)}
            >
              <button
                type="button"
                onClick={() => setZoomed(false)}
                aria-label="Close zoomed diagram"
                className="self-end mb-3 px-3.5 py-2 rounded-full bg-white text-[#260559] font-extrabold text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <X size={16} />
                <span>Close</span>
              </button>
              <div
                className="bg-white rounded-[22px] p-4 max-w-[94vw] max-h-[82dvh] overflow-auto flex items-center justify-center"
                onClick={e => e.stopPropagation()}
              >
                <img
                  src={imageUrl!}
                  alt={mediaPayload?.alt || altText}
                  className="max-w-full max-h-[75dvh] w-auto h-auto object-contain"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. Sanitized Inline Vector Diagram (SVG) */}
      {hasSvg && (
        <div className="my-2.5 rounded-[18px] bg-white p-3.5 border-2 border-[#E2D4FA] flex flex-col items-center justify-center overflow-x-auto text-[#260559]">
          <div
            className="w-full max-w-[380px] flex items-center justify-center [&>svg]:w-full [&>svg]:h-auto [&>svg]:max-h-[240px]"
            dangerouslySetInnerHTML={{
              __html: mediaPayload!.svg!
                .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
                .replace(/<(?:foreignObject|iframe|object|embed)[\s\S]*?>[\s\S]*?<\/(?:foreignObject|iframe|object|embed)>/gi, '')
                .replace(/<(?:foreignObject|iframe|object|embed)[^>]*\/?>/gi, '')
                .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
                .replace(/(?:javascript|data:text\/html)\s*:/gi, ''),
            }}
          />
          {mediaPayload?.caption && (
            <div className="mt-1.5 text-[14px] sm:text-[15px] font-bold text-[#5A467A] text-center">
              <MathText text={mediaPayload.caption} />
            </div>
          )}
        </div>
      )}

      {/* 3. Structured Table */}
      {hasTable && <QuestionTableView table={mediaPayload!.table!} theme={theme} />}

      {/* 4. Structured Chart / Graph */}
      {hasChart && <QuestionChartView chart={mediaPayload!.chart!} theme={theme} />}
    </div>
  );
}

/**
 * Renders the complete Question Stem including:
 * - Optional English/Literature Comprehension Passage or Section Instruction Banner
 * - KaTeX-formatted Question Stem (`<MathText />`)
 * - Inline or Attached Diagram, SVG, Table, or Chart (`<QuestionMediaView />`)
 */
export function QuestionStemView({
  question,
  section,
  imageUrl,
  mediaType,
  mediaPayload,
  appearedYears,
  theme = 'light',
  className = '',
  compact = false,
}: {
  question: string;
  section?: string | null;
  imageUrl?: string | null;
  mediaType?: QuestionMediaType;
  mediaPayload?: QuestionMediaPayload | null;
  appearedYears?: number[];
  theme?: 'dark' | 'light';
  className?: string;
  compact?: boolean;
}) {
  const [passageExpanded, setPassageExpanded] = useState(true);
  const isDark = theme === 'dark';

  const trimmedSection = (section || '').trim();
  const isLongPassage = trimmedSection.length > 200;
  const highYieldLabel = formatHighYieldYearsBadge(appearedYears);

  const { cleanedText, inlineTable } = extractInlineMarkdownTable(question);
  const effectivePayload: QuestionMediaPayload | null =
    mediaPayload || (inlineTable ? { table: inlineTable } : null);

  return (
    <div className="w-full">
      {/* High-Yield Cross-Year Repeat Badge (e.g., Appeared in JAMB 2012 & 2019) */}
      {highYieldLabel && (
        <div className="mb-2.5">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] text-[12px] font-extrabold tracking-wide ${
              isDark
                ? 'bg-[#FFE51E]/18 text-[#FFE51E] border border-[#FFE51E]/35'
                : 'bg-[#FFF5CC] text-[#9A3412] border border-[#FCD34D]'
            }`}
          >
            <Flame size={12} className="shrink-0" />
            <span>{highYieldLabel}</span>
          </span>
        </div>
      )}

      {/* Comprehension Passage or Section Instruction Card */}
      {trimmedSection && (
        <div
          className={`mb-3.5 rounded-[16px] px-3.5 sm:px-4 py-3 border ${
            isDark
              ? 'bg-[#2C0A5E]/90 border-white/15 text-[#EDE3FF]'
              : 'bg-[#F5EFFF] border-[#DFCFFA] text-[#2E1359]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-[12.5px] sm:text-[13.5px] font-extrabold uppercase tracking-[0.07em] inline-flex items-center gap-1.5 ${
                isDark ? 'text-[#FFE51E]' : 'text-[#6C19E5]'
              }`}
            >
              <BookOpen size={14} />
              <span>{isLongPassage ? 'Reading Passage / Context' : 'Instruction'}</span>
            </span>

            {isLongPassage && (
              <button
                type="button"
                onClick={() => setPassageExpanded(prev => !prev)}
                className={`text-[12.5px] sm:text-[13.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                  isDark ? 'text-[#FFE51E]' : 'text-[#6C19E5]'
                }`}
              >
                <span>{passageExpanded ? 'Hide Passage' : 'Read Passage'}</span>
                {passageExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
            )}
          </div>

          {(!isLongPassage || passageExpanded) && (
            <div
              data-testid="sabi-question-passage-body"
              className={`mt-2 text-[16px] sm:text-[17px] font-semibold leading-[1.6] [&_.katex]:text-[1.06em] ${
                isLongPassage ? 'max-h-[240px] overflow-y-auto pr-1' : ''
              }`}
            >
              <MathText text={trimmedSection} />
            </div>
          )}
        </div>
      )}

      {/* Question Stem with Full KaTeX & Emphasis Rendering */}
      <div
        data-testid="sabi-question-stem-body"
        className={`[&_.katex]:text-[1.08em] ${className}`.trim()}
      >
        <MathText text={cleanedText} />
      </div>

      {/* Attached Diagram / SVG / Table / Graph */}
      <QuestionMediaView
        imageUrl={imageUrl}
        mediaType={mediaType}
        mediaPayload={effectivePayload}
        theme={theme}
        compact={compact}
      />
    </div>
  );
}

/**
 * Renders Option A/B/C/D text with full KaTeX support.
 */
export function QuestionOptionText({
  text,
  className = '',
}: {
  text: string;
  className?: string;
}) {
  return (
    <MathText
      text={text}
      className={`[&_.katex]:text-[1.06em] ${className}`.trim()}
    />
  );
}

/**
 * Renders Standard, Short, or Nigerian Pidgin Explanation with full KaTeX support.
 */
export function QuestionExplanationText({
  text,
  className = '',
}: {
  text: string;
  className?: string;
}) {
  return (
    <MathText
      text={text}
      className={`[&_.katex]:text-[1.06em] ${className}`.trim()}
    />
  );
}
