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
  extractInlineMarkdownTable,
  formatHighYieldYearsBadge,
  isQuestionMissingRequiredMedia,
} from '../../utils/questionFingerprinting';
import {
  computeLinearRegression,
  computeNiceTicks,
  computeProportionalChartXPositions,
  parseHistogramRangeLabel,
  parseNumberLineSpec,
  sanitizeAndCalibrateInlineSvg,
} from '../../utils/visualGeometry';

export {
  computeProportionalChartXPositions,
  extractInlineMarkdownTable,
  isQuestionMissingRequiredMedia,
  parseNumberLineSpec,
  sanitizeAndCalibrateInlineSvg,
};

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
 * Renders deterministic SVG Bar, Line, Pie (with % and °), Histogram, Ogive (Cumulative Frequency),
 * Scatter (+ best-fit line), or Number-Line charts from structured JSON coordinates.
 * Uses proportional numeric X-axis scaling for numeric domains and >=13px calibrated SVG labels.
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
  if (points.length === 0 && chart.chartType !== 'number-line') return null;

  const defaultPalette = ['#6C19E5', '#FF7A00', '#059669', '#260559', '#DC2626', '#D97706'];

  if (chart.chartType === 'number-line') {
    const parsedLine = parseNumberLineSpec({
      expression: chart.expression,
      points,
      xMin: chart.xMin,
      xMax: chart.xMax,
    });
    const axisLeft = 36;
    const axisRight = 344;
    const axisWidth = axisRight - axisLeft;
    const span = Math.max(1e-6, parsedLine.maxTick - parsedLine.minTick);
    const toX = (val: number) => axisLeft + ((val - parsedLine.minTick) / span) * axisWidth;

    return (
      <div
        className={`my-3 rounded-[16px] p-3.5 sm:p-4 border ${
          isDark
            ? 'bg-white text-[#260559] border-white/20'
            : 'bg-[#FAF7FF] text-[#260559] border-[#E2D4FA]'
        }`}
      >
        {chart.title && (
          <div className="text-[15px] sm:text-[16px] font-extrabold text-[#260559] mb-2 text-center">
            <MathText text={chart.title} />
          </div>
        )}
        <svg
          viewBox="0 0 380 155"
          className="w-full max-w-[440px] mx-auto h-auto overflow-visible"
          role="img"
          aria-label={chart.title || `Number line: ${parsedLine.expressionLabel}`}
          data-testid="sabi-number-line-svg"
        >
          <text
            x="190"
            y="24"
            textAnchor="middle"
            fontSize="13.5"
            fontWeight="800"
            fill="#6C19E5"
          >
            {parsedLine.expressionLabel}
          </text>
          <line x1={axisLeft} y1="92" x2={axisRight} y2="92" stroke="#260559" strokeWidth="2.6" />
          <polygon points={`${axisRight},92 ${axisRight - 10},86 ${axisRight - 10},98`} fill="#260559" />
          <polygon points={`${axisLeft},92 ${axisLeft + 10},86 ${axisLeft + 10},98`} fill="#260559" />

          {parsedLine.ticks.map((tick) => {
            const tx = toX(tick);
            return (
              <g key={`nl-tick-${tick}`}>
                <line x1={tx} y1="84" x2={tx} y2="100" stroke="#5A467A" strokeWidth="2" />
                <text x={tx} y="122" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">
                  {tick}
                </text>
              </g>
            );
          })}

          {parsedLine.segments.map((seg, idx) => {
            const x1 = seg.from === '-inf' ? axisLeft + 12 : toX(seg.from);
            const x2 = seg.to === '+inf' ? axisRight - 12 : toX(seg.to);
            return (
              <g key={`nl-seg-${idx}`}>
                <line x1={x1} y1="62" x2={x2} y2="62" stroke="#6C19E5" strokeWidth="4.2" strokeLinecap="round" />
                {seg.from === '-inf' && (
                  <polygon points={`${x1},62 ${x1 + 10},56 ${x1 + 10},68`} fill="#6C19E5" />
                )}
                {seg.to === '+inf' && (
                  <polygon points={`${x2},62 ${x2 - 10},56 ${x2 - 10},68`} fill="#6C19E5" />
                )}
                {seg.from !== '-inf' && (
                  <line x1={x1} y1="62" x2={x1} y2="92" stroke="#6C19E5" strokeWidth="2" strokeDasharray="3 3" />
                )}
                {seg.to !== '+inf' && (
                  <line x1={x2} y1="62" x2={x2} y2="92" stroke="#6C19E5" strokeWidth="2" strokeDasharray="3 3" />
                )}
              </g>
            );
          })}

          {parsedLine.points.map((pt, idx) => {
            const px = toX(pt.value);
            return (
              <g key={`nl-pt-${idx}`}>
                <circle
                  cx={px}
                  cy="62"
                  r="6"
                  fill={pt.filled ? '#6C19E5' : '#FFFFFF'}
                  stroke="#6C19E5"
                  strokeWidth="3"
                />
                {pt.label && (
                  <text x={px} y="47" textAnchor="middle" fontSize="13" fontWeight="800" fill="#C2410C">
                    {pt.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  const numericVals = points.map((p) => Number(p.value) || 0);
  const minVal = Math.min(0, ...numericVals);
  const maxVal = Math.max(0, ...numericVals, minVal === 0 ? 1 : 0);
  const valSpan = Math.max(1e-6, maxVal - minVal);
  const plotLeft = 56;
  const plotRight = 354;
  const plotTop = 26;
  const plotBottom = 166;
  const plotHeight = plotBottom - plotTop;
  const toY = (v: number) => plotBottom - ((v - minVal) / valSpan) * plotHeight;
  const zeroY = toY(0);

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
        <div className="flex flex-wrap items-center justify-center gap-2 mb-2 text-[13px] font-extrabold text-[#5A467A]">
          {chart.yLabel && (
            <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#DFCFFA]">
              Y: {chart.yLabel}
            </span>
          )}
          {chart.xLabel && (
            <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#DFCFFA]">
              X: {chart.xLabel}
            </span>
          )}
        </div>
      )}

      {chart.chartType === 'histogram' ? (
        (() => {
          const bins = points.map((pt, idx) => {
            const parsedRange = parseHistogramRangeLabel(pt.label);
            const lower =
              typeof pt.lower === 'number' && Number.isFinite(pt.lower)
                ? pt.lower
                : parsedRange
                ? parsedRange[0]
                : idx;
            const upper =
              typeof pt.upper === 'number' && Number.isFinite(pt.upper)
                ? pt.upper
                : parsedRange
                ? parsedRange[1]
                : lower + 1;
            const value = Math.max(0, Number(pt.value) || 0);
            return { lower, upper: upper > lower ? upper : lower + 1, value, pt };
          });
          const minX = Math.min(...bins.map((b) => b.lower));
          const maxX = Math.max(...bins.map((b) => b.upper));
          const maxH = Math.max(1, ...bins.map((b) => b.value));
          const yTicks = computeNiceTicks(0, maxH * 1.12, 5);
          const yTopVal = Math.max(maxH * 1.08, yTicks[yTicks.length - 1] || maxH);
          const xSpan = Math.max(1e-6, maxX - minX);
          const toX = (v: number) => plotLeft + ((v - minX) / xSpan) * (plotRight - plotLeft);
          const toHistY = (v: number) => plotBottom - (v / yTopVal) * plotHeight;
          const boundaries = Array.from(
            new Set(bins.flatMap((b) => [b.lower, b.upper]))
          ).sort((a, b) => a - b);

          return (
            <svg
              viewBox="0 0 380 220"
              className="w-full max-w-[460px] mx-auto h-auto overflow-visible"
              role="img"
              aria-label={chart.title || 'Histogram chart'}
              data-testid="sabi-histogram-svg"
            >
              <line x1={plotLeft} y1={plotTop - 8} x2={plotLeft} y2={plotBottom} stroke="#4A356E" strokeWidth="2.2" />
              <line x1={plotLeft} y1={plotBottom} x2={plotRight} y2={plotBottom} stroke="#4A356E" strokeWidth="2.2" />
              {yTicks.map((tv) => {
                const y = toHistY(tv);
                if (y < plotTop - 10 || y > plotBottom + 2) return null;
                return (
                  <g key={`hy-${tv}`}>
                    <line x1={plotLeft} y1={y} x2={plotRight} y2={y} stroke="#E5DCF7" strokeDasharray="3 3" strokeWidth="1" />
                    <text x={plotLeft - 8} y={y + 4.5} textAnchor="end" fontSize="13" fontWeight="700" fill="#5A467A">
                      {tv}
                    </text>
                  </g>
                );
              })}
              {bins.map((bin, idx) => {
                const x1 = toX(bin.lower);
                const x2 = toX(bin.upper);
                const w = Math.max(4, x2 - x1);
                const barY = toHistY(bin.value);
                const barH = Math.max(1, plotBottom - barY);
                const fill = bin.pt.color || defaultPalette[idx % defaultPalette.length];
                return (
                  <g key={`hist-bin-${idx}`}>
                    <rect
                      x={x1}
                      y={barY}
                      width={w}
                      height={barH}
                      fill={fill}
                      stroke="#FFFFFF"
                      strokeWidth="1.8"
                    />
                    <text
                      x={x1 + w / 2}
                      y={Math.max(plotTop + 10, barY - 6)}
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="800"
                      fill="#260559"
                    >
                      {bin.value}
                    </text>
                  </g>
                );
              })}
              {boundaries.map((bnd, idx) => {
                if (boundaries.length > 8 && idx % 2 === 1 && idx !== boundaries.length - 1) return null;
                const bx = toX(bnd);
                return (
                  <g key={`hb-${bnd}`}>
                    <line x1={bx} y1={plotBottom} x2={bx} y2={plotBottom + 5} stroke="#4A356E" strokeWidth="1.8" />
                    <text x={bx} y={plotBottom + 21} textAnchor="middle" fontSize="13" fontWeight="700" fill="#3B2264">
                      {Number.isInteger(bnd) ? bnd : bnd.toFixed(1)}
                    </text>
                  </g>
                );
              })}
            </svg>
          );
        })()
      ) : chart.chartType === 'ogive' ? (
        (() => {
          const parsedPts = points.map((pt, idx) => {
            const range = parseHistogramRangeLabel(pt.label);
            const upper =
              typeof pt.upper === 'number' && Number.isFinite(pt.upper)
                ? pt.upper
                : typeof pt.x === 'number' && Number.isFinite(pt.x)
                ? pt.x
                : range
                ? range[1]
                : Number(pt.label.replace(/[^\d.-]/g, '')) || idx + 1;
            const lower =
              typeof pt.lower === 'number' && Number.isFinite(pt.lower)
                ? pt.lower
                : range
                ? range[0]
                : idx === 0
                ? Math.max(0, upper - 10)
                : upper;
            return { lower, upper, y: Math.max(0, Number(pt.y ?? pt.value) || 0), label: pt.label };
          });
          // Determine if values are already cumulative or frequencies
          const isNonDecreasing = parsedPts.every(
            (p, idx) => idx === 0 || p.y >= parsedPts[idx - 1].y
          );
          const cumPts: Array<{ x: number; y: number }> = [];
          if (parsedPts.length > 0) {
            cumPts.push({ x: parsedPts[0].lower, y: 0 });
            let running = 0;
            for (const p of parsedPts) {
              running = isNonDecreasing ? p.y : running + p.y;
              cumPts.push({ x: p.upper, y: running });
            }
          }
          const minX = Math.min(...cumPts.map((p) => p.x));
          const maxX = Math.max(...cumPts.map((p) => p.x));
          const totalFreq = Math.max(1, ...cumPts.map((p) => p.y));
          const xSpan = Math.max(1e-6, maxX - minX);
          const toX = (v: number) => plotLeft + ((v - minX) / xSpan) * (plotRight - plotLeft);
          const toOgiveY = (v: number) => plotBottom - (v / (totalFreq * 1.08)) * plotHeight;
          const xTicks = computeNiceTicks(minX, maxX, 5);
          const yTicks = computeNiceTicks(0, totalFreq, 4);
          const showQuartiles = chart.showQuartiles !== false && cumPts.length >= 2;
          const findXAtCum = (target: number) => {
            for (let i = 1; i < cumPts.length; i += 1) {
              const a = cumPts[i - 1];
              const b = cumPts[i];
              if (target >= a.y && target <= b.y && b.y > a.y) {
                return a.x + ((target - a.y) / (b.y - a.y)) * (b.x - a.x);
              }
            }
            return null;
          };
          const quartiles = showQuartiles
            ? [
                { key: 'Q₁', val: totalFreq * 0.25, color: '#059669' },
                { key: 'Q₂', val: totalFreq * 0.5, color: '#FF7A00' },
                { key: 'Q₃', val: totalFreq * 0.75, color: '#DC2626' },
              ].map((q) => ({ ...q, xVal: findXAtCum(q.val) }))
            : [];

          return (
            <svg
              viewBox="0 0 380 226"
              className="w-full max-w-[460px] mx-auto h-auto overflow-visible"
              role="img"
              aria-label={chart.title || 'Cumulative frequency curve (ogive)'}
              data-testid="sabi-ogive-svg"
            >
              <line x1={plotLeft} y1={plotTop - 8} x2={plotLeft} y2={plotBottom} stroke="#4A356E" strokeWidth="2.2" />
              <line x1={plotLeft} y1={plotBottom} x2={plotRight} y2={plotBottom} stroke="#4A356E" strokeWidth="2.2" />
              {yTicks.map((tv) => {
                const y = toOgiveY(tv);
                return (
                  <g key={`oy-${tv}`}>
                    <line x1={plotLeft} y1={y} x2={plotRight} y2={y} stroke="#E5DCF7" strokeDasharray="3 3" strokeWidth="1" />
                    <text x={plotLeft - 8} y={y + 4.5} textAnchor="end" fontSize="13" fontWeight="700" fill="#5A467A">
                      {tv}
                    </text>
                  </g>
                );
              })}
              {xTicks.map((tx) => {
                const x = toX(tx);
                return (
                  <g key={`ox-${tx}`}>
                    <line x1={x} y1={plotBottom} x2={x} y2={plotBottom + 5} stroke="#4A356E" strokeWidth="1.8" />
                    <text x={x} y={plotBottom + 21} textAnchor="middle" fontSize="13" fontWeight="700" fill="#3B2264">
                      {tx}
                    </text>
                  </g>
                );
              })}
              {quartiles.map((q) => {
                if (q.xVal === null) return null;
                const qx = toX(q.xVal);
                const qy = toOgiveY(q.val);
                return (
                  <g key={q.key}>
                    <line x1={plotLeft} y1={qy} x2={qx} y2={qy} stroke={q.color} strokeWidth="1.6" strokeDasharray="4 3" />
                    <line x1={qx} y1={qy} x2={qx} y2={plotBottom} stroke={q.color} strokeWidth="1.6" strokeDasharray="4 3" />
                    <circle cx={qx} cy={qy} r="4" fill={q.color} stroke="#fff" strokeWidth="1.2" />
                    <text x={qx + 4} y={Math.max(plotTop + 12, qy - 6)} fontSize="13" fontWeight="800" fill={q.color}>
                      {q.key}≈{q.xVal.toFixed(1)}
                    </text>
                  </g>
                );
              })}
              <polyline
                fill="none"
                stroke="#6C19E5"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={cumPts.map((p) => `${toX(p.x).toFixed(1)},${toOgiveY(p.y).toFixed(1)}`).join(' ')}
              />
              {cumPts.map((p, idx) => (
                <circle key={`op-${idx}`} cx={toX(p.x)} cy={toOgiveY(p.y)} r="4" fill="#6C19E5" stroke="#fff" strokeWidth="1.4" />
              ))}
            </svg>
          );
        })()
      ) : chart.chartType === 'scatter' ? (
        (() => {
          const coords = points
            .map((pt, idx) => {
              const x =
                typeof pt.x === 'number' && Number.isFinite(pt.x)
                  ? pt.x
                  : Number(String(pt.label).replace(/[^\d.-]/g, ''));
              const y = typeof pt.y === 'number' && Number.isFinite(pt.y) ? pt.y : Number(pt.value);
              return { x: Number.isFinite(x) ? x : idx + 1, y: Number.isFinite(y) ? y : 0, color: pt.color };
            })
            .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
          if (coords.length === 0) return null;
          let minX = Math.min(...coords.map((p) => p.x));
          let maxX = Math.max(...coords.map((p) => p.x));
          let minY = Math.min(...coords.map((p) => p.y));
          let maxY = Math.max(...coords.map((p) => p.y));
          if (maxX === minX) {
            minX -= 1;
            maxX += 1;
          }
          if (maxY === minY) {
            minY -= 1;
            maxY += 1;
          }
          const xPad = (maxX - minX) * 0.1;
          const yPad = (maxY - minY) * 0.12;
          minX -= xPad;
          maxX += xPad;
          minY -= yPad;
          maxY += yPad;
          const toX = (v: number) => plotLeft + ((v - minX) / (maxX - minX)) * (plotRight - plotLeft);
          const toScY = (v: number) => plotBottom - ((v - minY) / (maxY - minY)) * plotHeight;
          const xTicks = computeNiceTicks(minX, maxX, 5);
          const yTicks = computeNiceTicks(minY, maxY, 5);
          const reg = chart.showBestFit !== false ? computeLinearRegression(coords) : null;

          return (
            <div>
              <svg
                viewBox="0 0 380 222"
                className="w-full max-w-[460px] mx-auto h-auto overflow-visible"
                role="img"
                aria-label={chart.title || 'Scatter plot'}
                data-testid="sabi-scatter-svg"
              >
                <line x1={plotLeft} y1={plotTop - 8} x2={plotLeft} y2={plotBottom} stroke="#4A356E" strokeWidth="2.2" />
                <line x1={plotLeft} y1={plotBottom} x2={plotRight} y2={plotBottom} stroke="#4A356E" strokeWidth="2.2" />
                {yTicks.map((tv) => {
                  const y = toScY(tv);
                  return (
                    <g key={`sy-${tv}`}>
                      <line x1={plotLeft} y1={y} x2={plotRight} y2={y} stroke="#E5DCF7" strokeDasharray="3 3" strokeWidth="1" />
                      <text x={plotLeft - 8} y={y + 4.5} textAnchor="end" fontSize="13" fontWeight="700" fill="#5A467A">
                        {tv}
                      </text>
                    </g>
                  );
                })}
                {xTicks.map((tx) => {
                  const x = toX(tx);
                  return (
                    <g key={`sx-${tx}`}>
                      <line x1={x} y1={plotTop} x2={x} y2={plotBottom} stroke="#F0E9FC" strokeDasharray="3 3" strokeWidth="1" />
                      <text x={x} y={plotBottom + 20} textAnchor="middle" fontSize="13" fontWeight="700" fill="#3B2264">
                        {tx}
                      </text>
                    </g>
                  );
                })}
                {reg && (
                  <line
                    x1={toX(minX)}
                    y1={Math.min(plotBottom, Math.max(plotTop, toScY(reg.slope * minX + reg.intercept)))}
                    x2={toX(maxX)}
                    y2={Math.min(plotBottom, Math.max(plotTop, toScY(reg.slope * maxX + reg.intercept)))}
                    stroke="#FF7A00"
                    strokeWidth="2.6"
                    strokeDasharray="6 4"
                  />
                )}
                {coords.map((pt, idx) => (
                  <circle
                    key={`sc-${idx}`}
                    cx={toX(pt.x)}
                    cy={toScY(pt.y)}
                    r="5.2"
                    fill={pt.color || '#6C19E5'}
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                ))}
              </svg>
              {reg && (
                <div className="mt-1.5 text-center text-[13.5px] font-extrabold text-[#C2410C]">
                  Best-fit line: y = {reg.slope.toFixed(2)}x {reg.intercept >= 0 ? '+' : '−'}{' '}
                  {Math.abs(reg.intercept).toFixed(2)} (r = {reg.r.toFixed(2)})
                </div>
              )}
            </div>
          );
        })()
      ) : chart.chartType === 'bar' || chart.chartType === 'line' ? (
        <svg
          viewBox="0 0 380 218"
          className="w-full max-w-[440px] mx-auto h-auto overflow-visible"
          role="img"
          aria-label={chart.title || 'Question graph'}
          data-testid={chart.chartType === 'line' ? 'sabi-line-chart-svg' : 'sabi-bar-chart-svg'}
        >
          {/* Y-Axis */}
          <line x1={plotLeft} y1={plotTop - 8} x2={plotLeft} y2={plotBottom} stroke="#4A356E" strokeWidth="2.2" />
          {/* X-Axis (at y=0 baseline) */}
          <line x1={plotLeft} y1={zeroY} x2={plotRight} y2={zeroY} stroke="#4A356E" strokeWidth="2.2" />

          {/* Horizontal grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
            const val = minVal + ratio * valSpan;
            const y = toY(val);
            const labelVal = Math.round(val * 10) / 10;
            return (
              <g key={`grid-${idx}`}>
                <line
                  x1={plotLeft}
                  y1={y}
                  x2={plotRight}
                  y2={y}
                  stroke="#E5DCF7"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                <text
                  x={plotLeft - 8}
                  y={y + 4.5}
                  textAnchor="end"
                  fontSize="13"
                  fontWeight="700"
                  fill="#5A467A"
                >
                  {labelVal}
                </text>
              </g>
            );
          })}

          {chart.chartType === 'bar' && (() => {
            const xAxisLayout = computeProportionalChartXPositions(
              points,
              plotLeft + 24,
              plotRight - plotLeft - 48
            );
            const barWidth = xAxisLayout.isNumericAxis
              ? Math.max(16, Math.min(34, 210 / Math.max(points.length, 1)))
              : Math.min(38, ((plotRight - plotLeft - 24) / points.length) * 0.62);

            return points.map((pt, idx) => {
              const cx = xAxisLayout.positions[idx] ?? plotLeft + 32;
              const x = cx - barWidth / 2;
              const val = Number(pt.value) || 0;
              const barY = toY(val);
              const barTop = Math.min(barY, zeroY);
              const barHeight = Math.max(3, Math.abs(zeroY - barY));
              const fill = pt.color || defaultPalette[idx % defaultPalette.length];
              return (
                <g key={`bar-${idx}`} data-x={cx.toFixed(1)}>
                  <rect x={x} y={barTop} width={barWidth} height={barHeight} rx="4" fill={fill} />
                  <text
                    x={cx}
                    y={val >= 0 ? barTop - 6 : barTop + barHeight + 14}
                    textAnchor="middle"
                    fontSize="13"
                    fontWeight="800"
                    fill="#260559"
                  >
                    {pt.value}
                  </text>
                  <text
                    x={cx}
                    y={plotBottom + 20}
                    textAnchor="middle"
                    fontSize="13"
                    fontWeight="700"
                    fill="#3B2264"
                  >
                    {pt.label}
                  </text>
                </g>
              );
            });
          })()}

          {chart.chartType === 'line' && (() => {
            const xAxisLayout = computeProportionalChartXPositions(
              points,
              plotLeft + 18,
              plotRight - plotLeft - 36
            );
            const coords = points.map((pt, idx) => ({
              x: xAxisLayout.positions[idx] ?? plotLeft + 18,
              y: toY(Number(pt.value) || 0),
              pt,
            }));
            return (
              <>
                <polyline
                  fill="none"
                  stroke="#6C19E5"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ')}
                />
                {coords.map(({ x, y, pt }, idx) => (
                  <g key={`pt-${idx}`} data-x={x.toFixed(1)}>
                    <circle cx={x} cy={y} r="5" fill="#FF7A00" stroke="#fff" strokeWidth="1.6" />
                    <text
                      x={x}
                      y={y - 9}
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="800"
                      fill="#260559"
                    >
                      {pt.value}
                    </text>
                    <text
                      x={x}
                      y={plotBottom + 20}
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="700"
                      fill="#3B2264"
                    >
                      {pt.label}
                    </text>
                  </g>
                ))}
              </>
            );
          })()}
        </svg>
      ) : (
        <div className="flex flex-col sm:flex-row items-center justify-center gap-5">
          <svg
            viewBox="0 0 212 212"
            className="w-[186px] h-[186px] shrink-0 overflow-visible"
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
              const cx = 106;
              const cy = 106;
              const r = 88;
              const showDegrees = chart.showDegrees !== false;

              return points.map((pt, idx) => {
                const val = Math.max(0, Number(pt.value) || 0);
                const sliceAngle = (val / total) * Math.PI * 2;
                const startAngle = cumulativeAngle;
                const endAngle = cumulativeAngle + sliceAngle;
                cumulativeAngle = endAngle;
                const fill = pt.color || defaultPalette[idx % defaultPalette.length];

                if (sliceAngle >= Math.PI * 2 - 0.001) {
                  return (
                    <g key={`pie-full-${idx}`}>
                      <circle cx={cx} cy={cy} r={r} fill={fill} stroke="#FFFFFF" strokeWidth="2.5" />
                      <text x={cx} y={cy + 5} textAnchor="middle" fontSize="14" fontWeight="800" fill="#FFFFFF">
                        {showDegrees ? '360°' : '100%'}
                      </text>
                    </g>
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
                const deg = Math.round((val / total) * 360 * 10) / 10;

                return (
                  <g key={`pie-slice-${idx}`}>
                    <path d={pathData} fill={fill} stroke="#FFFFFF" strokeWidth="2.2" />
                    {sliceAngle >= 0.42 && (
                      <text
                        x={lx}
                        y={ly + (showDegrees && sliceAngle >= 0.7 ? -2 : 4.5)}
                        textAnchor="middle"
                        fontSize="13"
                        fontWeight="800"
                        fill="#FFFFFF"
                      >
                        {showDegrees ? `${Number.isInteger(deg) ? deg : deg.toFixed(0)}°` : `${pct}%`}
                      </text>
                    )}
                    {showDegrees && sliceAngle >= 0.7 && (
                      <text
                        x={lx}
                        y={ly + 13}
                        textAnchor="middle"
                        fontSize="13"
                        fontWeight="700"
                        fill="rgba(255,255,255,0.92)"
                      >
                        {pct}%
                      </text>
                    )}
                  </g>
                );
              });
            })()}
          </svg>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[14px] sm:text-[15px] font-bold w-full max-w-[340px]">
            {(() => {
              const total = Math.max(
                points.reduce((sum, p) => sum + Math.max(0, Number(p.value) || 0), 0),
                1
              );
              const showDegrees = chart.showDegrees !== false;
              return points.map((pt, idx) => {
                const val = Math.max(0, Number(pt.value) || 0);
                const pct = Math.round((val / total) * 1000) / 10;
                const deg = Math.round((val / total) * 360 * 10) / 10;
                return (
                  <div
                    key={`pie-item-${idx}`}
                    className="px-3 py-2 rounded-[12px] bg-white border border-[#DFCFFA] flex items-start gap-2"
                  >
                    <span
                      className="mt-1.5 w-3 h-3 rounded-full shrink-0"
                      style={{
                        backgroundColor: pt.color || defaultPalette[idx % defaultPalette.length],
                      }}
                    />
                    <div className="min-w-0 leading-snug">
                      <div className="text-[#260559] font-extrabold truncate">
                        <MathText text={pt.label} />
                      </div>
                      <div className="text-[13px] font-bold text-[#5A467A]">
                        {pt.value} · {Number.isInteger(pct) ? pct : pct.toFixed(1)}%
                        {showDegrees ? ` · ${Number.isInteger(deg) ? deg : deg.toFixed(1)}°` : ''}
                      </div>
                    </div>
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
              __html: sanitizeAndCalibrateInlineSvg(mediaPayload!.svg!),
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
