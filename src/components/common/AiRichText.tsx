import React, { useState } from 'react';
import { Image as ImageIcon, Loader2, Maximize2, Sparkles, X } from 'lucide-react';
import MathText from '../MathText';
import type { QuestionChartPayload, QuestionTablePayload } from '../../types';
import {
  computeDefiniteIntegralArea,
  computeNiceTicks,
  computeTangentLine,
  evaluateSafeMathExpression,
  findCurveIntersections,
  findCurveRoots,
  findCurveTurningPoints,
  findVerticalAsymptotes,
  parseLatexTabularBlock,
  parseNumberLineSpec,
  sanitizeAndCalibrateInlineSvg,
} from '../../utils/visualGeometry';
import { requestStudyIllustration } from '../../utils/sabiAiTutorClient';
import {
  isCurrencyLikeDollarSpan,
  normalizeAlocMathAndMarkup,
  repairBrokenLatexAndDelimiters,
  tokenizeMathDelimiters,
} from '../../utils/mathNormalization';
import { QuestionChartView, QuestionTableView } from './QuestionContentRenderer';

export { evaluateSafeMathExpression, parseNumberLineSpec, sanitizeAndCalibrateInlineSvg };

export type AiDiagramShapeType =
  | 'right-triangle'
  | 'triangle'
  | 'circle'
  | 'circle-theorem'
  | 'rectangle'
  | 'trapezium'
  | 'cuboid'
  | 'pyramid'
  | 'prism'
  | 'cylinder'
  | 'cone'
  | 'bearing'
  | 'coordinate-graph'
  | 'supply-demand'
  | 'number-line'
  | 'venn'
  | 'venn-3'
  | 'vectors'
  | 'bohr-atom'
  | 'circuit'
  | 'lens-ray'
  | 'mirror-ray'
  | 'pulley'
  | 'inclined-plane'
  | 'titration'
  | 'periodic-trend'
  | 'wave'
  | 'custom-svg';

export interface AiDiagramSpec {
  shapeType: AiDiagramShapeType;
  title?: string;
  caption?: string;
  labels?: Record<string, string>;
  svg?: string;
}

export interface AiIllustrationSpec {
  title: string;
  prompt: string;
  subject?: string;
  caption?: string;
  aspectRatio?: '1:1' | '4:3' | '16:9' | '3:4';
  imageUrl?: string;
}

interface AiRichTextProps {
  text: string;
  className?: string;
  bulletClassName?: string;
  headingClassName?: string;
}

type InlineAtom =
  | { kind: 'math-block'; value: string }
  | { kind: 'math-inline'; value: string }
  | { kind: 'code'; value: string }
  | { kind: 'text'; value: string }
  | { kind: 'bold-toggle' };

type RenderableAtom = Exclude<InlineAtom, { kind: 'bold-toggle' }>;

function renderInlineAtoms(atoms: RenderableAtom[], keyPrefix: string): React.ReactNode {
  return atoms.map((atom, idx) => {
    if (atom.kind === 'math-block') {
      return <MathText key={`${keyPrefix}-mb-${idx}`} text={`$$${atom.value}$$`} skipNormalize />;
    }
    if (atom.kind === 'math-inline') {
      return <MathText key={`${keyPrefix}-mi-${idx}`} text={`$${atom.value}$`} skipNormalize />;
    }
    if (atom.kind === 'code') {
      return (
        <code
          key={`${keyPrefix}-cd-${idx}`}
          className="px-1.5 py-0.5 rounded-md bg-[#F3ECFF] text-[#4C0FA8] font-mono text-[0.9em] font-semibold"
        >
          {atom.value}
        </code>
      );
    }
    return <MathText key={`${keyPrefix}-tx-${idx}`} text={atom.value} skipNormalize />;
  });
}

/**
 * Renders an inline line by tokenizing math (`$$...$$` / `$...$`) FIRST so `**bold**` markers
 * can never slice open `$` delimiters, while still supporting bold around math spans like `**at $x \to 0^+$:**`.
 */
function renderInlineWithMath(line: string, keyPrefix: string): React.ReactNode {
  const mathTokens = tokenizeMathDelimiters(line);
  const atoms: InlineAtom[] = [];

  for (const tok of mathTokens) {
    if (tok.type === 'block') {
      atoms.push({ kind: 'math-block', value: tok.value });
      continue;
    }
    if (tok.type === 'inline' && !isCurrencyLikeDollarSpan(tok.value)) {
      atoms.push({ kind: 'math-inline', value: tok.value });
      continue;
    }
    // Split plain text (or currency amount) around inline `code` first, then `**` bold toggles
    const rawText = tok.type === 'inline' ? `$${tok.value}$` : tok.value;
    const codeParts = rawText.split(/(`[^`\n]+`)/g);
    for (const part of codeParts) {
      if (!part) continue;
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        atoms.push({ kind: 'code', value: part.slice(1, -1) });
        continue;
      }
      const boldSegments = part.split('**');
      for (let i = 0; i < boldSegments.length; i += 1) {
        if (boldSegments[i]) {
          atoms.push({ kind: 'text', value: boldSegments[i] });
        }
        if (i < boldSegments.length - 1) {
          atoms.push({ kind: 'bold-toggle' });
        }
      }
    }
  }

  const out: React.ReactNode[] = [];
  let i = 0;
  while (i < atoms.length) {
    const cur = atoms[i];
    if (cur.kind === 'bold-toggle') {
      // Find matching closing bold-toggle before any display math block
      let closeIdx = -1;
      for (let j = i + 1; j < atoms.length; j += 1) {
        if (atoms[j].kind === 'math-block') break;
        if (atoms[j].kind === 'bold-toggle') {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx > i + 1) {
        const innerAtoms = atoms
          .slice(i + 1, closeIdx)
          .filter((a): a is RenderableAtom => a.kind !== 'bold-toggle');
        out.push(
          <strong key={`${keyPrefix}-b-${i}`} className="font-extrabold text-[#1E0347]">
            {renderInlineAtoms(innerAtoms, `${keyPrefix}-bi-${i}`)}
          </strong>
        );
        i = closeIdx + 1;
        continue;
      }
      // Orphan `**` with no closing partner on this line -> omit stray asterisks cleanly
      i += 1;
      continue;
    }

    const plainRun: RenderableAtom[] = [];
    while (i < atoms.length && atoms[i].kind !== 'bold-toggle') {
      plainRun.push(atoms[i] as RenderableAtom);
      i += 1;
    }
    out.push(
      <React.Fragment key={`${keyPrefix}-r-${i}`}>
        {renderInlineAtoms(plainRun, `${keyPrefix}-ri-${i}`)}
      </React.Fragment>
    );
  }

  return out;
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

  if (/\\begin\{(?:tabular|array)\}/.test(trimmed)) {
    const latexTable = parseLatexTabularBlock(trimmed);
    if (latexTable) return latexTable;
  }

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
          ...(Array.isArray(parsed.alignments) ? { alignments: parsed.alignments } : {}),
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

type AiChartFenceHint =
  | 'chart'
  | 'pie'
  | 'bar'
  | 'line'
  | 'graph'
  | 'number-line'
  | 'histogram'
  | 'ogive'
  | 'scatter';

function normalizeChartTypeToken(rawType: string, fallback: QuestionChartPayload['chartType']): QuestionChartPayload['chartType'] {
  const t = rawType.toLowerCase();
  if (t.includes('hist')) return 'histogram';
  if (t.includes('ogive') || t.includes('cumulative')) return 'ogive';
  if (t.includes('scatter')) return 'scatter';
  if (t === 'pie') return 'pie';
  if (t === 'line') return 'line';
  if (t.includes('number')) return 'number-line';
  if (t === 'bar') return 'bar';
  return fallback;
}

export function parseAiChartFence(
  rawBody: string,
  fenceHint: AiChartFenceHint = 'chart'
): QuestionChartPayload | null {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;

  const defaultType: QuestionChartPayload['chartType'] = normalizeChartTypeToken(fenceHint, 'bar');

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const chartType = normalizeChartTypeToken(
        String((!Array.isArray(parsed) && (parsed?.chartType || parsed?.type)) || defaultType),
        defaultType
      );

      const rawArray = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.data)
        ? parsed.data
        : Array.isArray(parsed?.xValues) && Array.isArray(parsed?.yValues)
        ? parsed.xValues.map((xv: unknown, i: number) => ({
            label: String(xv),
            x: Number(xv),
            y: Number(parsed.yValues[i] ?? 0) || 0,
            value: Number(parsed.yValues[i] ?? 0) || 0,
          }))
        : Array.isArray(parsed?.labels) && Array.isArray(parsed?.values)
        ? parsed.labels.map((lbl: unknown, i: number) => ({
            label: String(lbl),
            value: Number(parsed.values[i] ?? 0) || 0,
          }))
        : null;

      if (chartType === 'number-line' && !Array.isArray(parsed) && typeof parsed?.expression === 'string') {
        return {
          chartType: 'number-line',
          title: typeof parsed?.title === 'string' ? parsed.title : undefined,
          expression: parsed.expression,
          xMin: typeof parsed?.xMin === 'number' ? parsed.xMin : undefined,
          xMax: typeof parsed?.xMax === 'number' ? parsed.xMax : undefined,
          data: Array.isArray(rawArray)
            ? rawArray
                .map((d: Record<string, unknown>) => ({
                  label: String(d?.label ?? d?.name ?? d?.x ?? ''),
                  value: Number(d?.value ?? d?.y ?? 0) || 0,
                }))
                .filter((d: { label: string }) => d.label.length > 0)
            : [],
        };
      }

      if (rawArray && rawArray.length > 0) {
        return {
          chartType,
          title:
            !Array.isArray(parsed) && typeof parsed?.title === 'string'
              ? parsed.title
              : undefined,
          xLabel:
            !Array.isArray(parsed) && typeof parsed?.xLabel === 'string'
              ? parsed.xLabel
              : undefined,
          yLabel:
            !Array.isArray(parsed) && typeof parsed?.yLabel === 'string'
              ? parsed.yLabel
              : undefined,
          xMin: !Array.isArray(parsed) && typeof parsed?.xMin === 'number' ? parsed.xMin : undefined,
          xMax: !Array.isArray(parsed) && typeof parsed?.xMax === 'number' ? parsed.xMax : undefined,
          ...(!Array.isArray(parsed) && typeof parsed?.showDegrees === 'boolean'
            ? { showDegrees: parsed.showDegrees }
            : {}),
          ...(!Array.isArray(parsed) && typeof parsed?.showBestFit === 'boolean'
            ? { showBestFit: parsed.showBestFit }
            : {}),
          ...(!Array.isArray(parsed) && typeof parsed?.showQuartiles === 'boolean'
            ? { showQuartiles: parsed.showQuartiles }
            : {}),
          data: rawArray
            .map((d: Record<string, unknown>) => ({
              label: String(d?.label ?? d?.name ?? d?.range ?? d?.x ?? ''),
              value: Number(d?.value ?? d?.frequency ?? d?.y ?? 0) || 0,
              ...(typeof d?.x === 'number' && Number.isFinite(d.x) ? { x: d.x } : {}),
              ...(typeof d?.y === 'number' && Number.isFinite(d.y) ? { y: d.y } : {}),
              ...(typeof d?.lower === 'number' && Number.isFinite(d.lower) ? { lower: d.lower } : {}),
              ...(typeof d?.upper === 'number' && Number.isFinite(d.upper) ? { upper: d.upper } : {}),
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
  let chartType: QuestionChartPayload['chartType'] = defaultType;
  let title: string | undefined;
  let xLabel: string | undefined;
  let yLabel: string | undefined;
  let expression: string | undefined;
  let xMin: number | undefined;
  let xMax: number | undefined;
  let showDegrees: boolean | undefined;
  let showBestFit: boolean | undefined;
  let showQuartiles: boolean | undefined;
  const data: QuestionChartPayload['data'] = [];

  for (const line of lines) {
    if (/^(?:type|chartType)\s*:/i.test(line)) {
      const t = line.replace(/^(?:type|chartType)\s*:/i, '').trim().toLowerCase();
      chartType = normalizeChartTypeToken(t, chartType);
      continue;
    }
    if (/^(?:title|caption)\s*:/i.test(line)) {
      title = line.replace(/^(?:title|caption)\s*:/i, '').trim();
      continue;
    }
    if (/^xlabel\s*:/i.test(line)) {
      xLabel = line.replace(/^xlabel\s*:/i, '').trim();
      continue;
    }
    if (/^ylabel\s*:/i.test(line)) {
      yLabel = line.replace(/^ylabel\s*:/i, '').trim();
      continue;
    }
    if (/^expression\s*:/i.test(line)) {
      expression = line.replace(/^expression\s*:/i, '').trim();
      continue;
    }
    if (/^showdegrees\s*:/i.test(line)) {
      showDegrees = !/^(false|0|no)$/i.test(line.replace(/^showdegrees\s*:/i, '').trim());
      continue;
    }
    if (/^showbestfit\s*:/i.test(line)) {
      showBestFit = !/^(false|0|no)$/i.test(line.replace(/^showbestfit\s*:/i, '').trim());
      continue;
    }
    if (/^showquartiles\s*:/i.test(line)) {
      showQuartiles = !/^(false|0|no)$/i.test(line.replace(/^showquartiles\s*:/i, '').trim());
      continue;
    }
    if (/^xmin\s*:/i.test(line)) {
      const n = Number(line.replace(/^xmin\s*:/i, '').trim());
      if (Number.isFinite(n)) xMin = n;
      continue;
    }
    if (/^xmax\s*:/i.test(line)) {
      const n = Number(line.replace(/^xmax\s*:/i, '').trim());
      if (Number.isFinite(n)) xMax = n;
      continue;
    }

    // Scatter coordinate pair `(x, y)` or `x, y`
    const pairMatch = line.match(/^\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?$/);
    if (pairMatch && chartType === 'scatter') {
      const x = Number(pairMatch[1]);
      const y = Number(pairMatch[2]);
      data.push({ label: `(${x}, ${y})`, value: y, x, y });
      continue;
    }

    // Pipe-delimited chart row inside ```chart
    if ((line.match(/\|/g) || []).length >= 2 && !/^[\s|:-]+$/.test(line)) {
      const cells = line
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());
      const numMatch = cells[1]?.replace(/[,₦$%]/g, '').match(/-?\d+(?:\.\d+)?/);
      if (cells[0] && numMatch) {
        data.push({ label: cells[0], value: Number(numMatch[0]) });
      }
      continue;
    }

    const colonMatch = line.match(
      /^([^:|]+)[:|]\s*[₦$]?\s*(-?\d+(?:\.\d+)?)(?:\s*(?:%|kg|g|cm|m|s|units?|yrs?|N|mol))?$/i
    );
    if (colonMatch) {
      data.push({
        label: colonMatch[1].replace(/^[-*•]\s*/, '').trim(),
        value: Number(colonMatch[2]),
      });
    }
  }

  if (chartType === 'number-line' && (expression || data.length > 0)) {
    return {
      chartType,
      ...(title ? { title } : {}),
      ...(expression ? { expression } : {}),
      ...(xMin !== undefined ? { xMin } : {}),
      ...(xMax !== undefined ? { xMax } : {}),
      data,
    };
  }

  if (data.length === 0) return null;
  return {
    chartType,
    ...(title ? { title } : {}),
    ...(xLabel ? { xLabel } : {}),
    ...(yLabel ? { yLabel } : {}),
    ...(xMin !== undefined ? { xMin } : {}),
    ...(xMax !== undefined ? { xMax } : {}),
    ...(showDegrees !== undefined ? { showDegrees } : {}),
    ...(showBestFit !== undefined ? { showBestFit } : {}),
    ...(showQuartiles !== undefined ? { showQuartiles } : {}),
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
  let shapeType: AiDiagramShapeType = 'right-triangle';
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

function normalizeDiagramShapeType(raw: string): AiDiagramShapeType {
  if (raw.includes('right') && raw.includes('triangle')) return 'right-triangle';
  if (raw.includes('trapez') || raw.includes('parallelogram')) return 'trapezium';
  if (raw.includes('cuboid') || raw.includes('cube') || raw.includes('box')) return 'cuboid';
  if (raw.includes('pyramid')) return 'pyramid';
  if (raw.includes('prism')) return 'prism';
  if (raw.includes('cylinder')) return 'cylinder';
  if (raw.includes('cone')) return 'cone';
  if (raw.includes('bearing') || raw.includes('compass')) return 'bearing';
  if (raw.includes('supply') || raw.includes('demand') || raw.includes('equilibrium')) {
    return 'supply-demand';
  }
  if (raw.includes('number') && raw.includes('line')) return 'number-line';
  if (raw.includes('venn-3') || raw.includes('venn3') || raw.includes('3-set')) return 'venn-3';
  if (raw.includes('venn')) return 'venn';
  if (raw.includes('triangle')) return 'triangle';
  if (raw.includes('circle-theorem') || raw.includes('theorem') || (raw.includes('circle') && raw.includes('tangent'))) {
    return 'circle-theorem';
  }
  if (raw.includes('circle') || raw.includes('sector')) return 'circle';
  if (raw.includes('rect') || raw.includes('square')) return 'rectangle';
  if (
    raw.includes('coord') ||
    raw.includes('parabola') ||
    raw.includes('quad') ||
    raw.includes('linear') ||
    raw.includes('trig') ||
    raw.includes('axis') ||
    raw.includes('function') ||
    raw.includes('cubic') ||
    raw.includes('integral') ||
    raw.includes('tangent')
  ) {
    return 'coordinate-graph';
  }
  if (raw.includes('inclined') || raw.includes('slope') || raw.includes('ramp')) return 'inclined-plane';
  if (raw.includes('pulley') || raw.includes('tension')) return 'pulley';
  if (raw.includes('lens')) return 'lens-ray';
  if (raw.includes('mirror') || raw.includes('concave') || raw.includes('convex')) return 'mirror-ray';
  if (raw.includes('titrat') || raw.includes('burette') || raw.includes('flask')) return 'titration';
  if (raw.includes('vector') || raw.includes('force')) return 'vectors';
  if (raw.includes('atom') || raw.includes('bohr') || raw.includes('shell')) return 'bohr-atom';
  if (raw.includes('circuit') || raw.includes('ohm') || raw.includes('resistor')) return 'circuit';
  if (raw.includes('periodic')) return 'periodic-trend';
  if (raw.includes('wave') || raw.includes('sine')) return 'wave';
  return 'right-triangle';
}

function parseExplicitCoordinatePoints(raw?: string): Array<{ x: number; y: number }> {
  if (!raw) return [];
  const matches = [...raw.matchAll(/\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/g)];
  return matches
    .map((m) => ({ x: Number(m[1]), y: Number(m[2]) }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
}

function sampleCurveSegments(
  expr: string,
  xmin: number,
  xmax: number,
  steps = 110
): Array<Array<{ x: number; y: number }>> {
  const segments: Array<Array<{ x: number; y: number }>> = [];
  let current: Array<{ x: number; y: number }> = [];
  let prevY: number | null = null;
  const maxAbsJump = 45;

  for (let i = 0; i <= steps; i += 1) {
    const x = xmin + ((xmax - xmin) * i) / steps;
    const y = evaluateSafeMathExpression(expr, x);
    const isValid = y !== null && Number.isFinite(y) && Math.abs(y) < 500;
    const isJump =
      isValid &&
      prevY !== null &&
      Math.abs(y - prevY) > maxAbsJump &&
      y * prevY < 0;

    if (!isValid || isJump) {
      if (current.length >= 2) segments.push(current);
      current = isValid ? [{ x, y }] : [];
    } else {
      current.push({ x, y });
    }
    prevY = isValid ? y : null;
  }
  if (current.length >= 2) segments.push(current);
  return segments;
}

function renderParametricCoordinateGraph(labels: Record<string, string>) {
  const primaryEq = labels.equation || labels.y1 || labels.fn || labels.y || labels.formula || '';
  const secondaryEq = labels.y2 || labels.equation2 || '';
  const tertiaryEq = labels.y3 || labels.equation3 || '';
  const curveSpecs = [
    { eq: primaryEq, color: '#6C19E5', name: labels.y1_label || 'y₁' },
    { eq: secondaryEq, color: '#FF7A00', name: labels.y2_label || 'y₂' },
    { eq: tertiaryEq, color: '#059669', name: labels.y3_label || 'y₃' },
  ].filter((c) => Boolean(c.eq));

  const xminNum = Number(labels.xmin);
  const xmaxNum = Number(labels.xmax);
  const xmin = Number.isFinite(xminNum) ? xminNum : -5;
  const xmax = Number.isFinite(xmaxNum) && xmaxNum > xmin ? xmaxNum : 5;
  const explicitPoints = parseExplicitCoordinatePoints(labels.points);

  const sampledCurves = curveSpecs.map((spec) => ({
    ...spec,
    segments: sampleCurveSegments(spec.eq, xmin, xmax, 110),
  }));

  const hasSampledCurve = sampledCurves.some((c) => c.segments.length > 0);
  const fallbackSegments = !hasSampledCurve
    ? explicitPoints.length >= 2
      ? [explicitPoints]
      : [
          Array.from({ length: 41 }, (_, i) => {
            const x = -4 + (8 * i) / 40;
            return { x, y: x * x - 4 };
          }),
        ]
    : [];

  const activeCurves = hasSampledCurve
    ? sampledCurves
    : [{ eq: 'y = x^2 - 4', color: '#6C19E5', name: 'y₁', segments: fallbackSegments }];

  const allFlatPoints = activeCurves.flatMap((c) => c.segments.flat());
  const allY = [
    ...allFlatPoints.map((p) => p.y).filter((y) => Math.abs(y) < 120),
    ...explicitPoints.map((p) => p.y),
    0,
  ];
  let ymin = Number.isFinite(Number(labels.ymin)) ? Number(labels.ymin) : Math.min(...allY);
  let ymax = Number.isFinite(Number(labels.ymax)) ? Number(labels.ymax) : Math.max(...allY);
  if (!Number.isFinite(ymin) || !Number.isFinite(ymax) || Math.abs(ymax - ymin) < 1) {
    ymin = -5;
    ymax = 5;
  }
  // Clamp extreme rational/tan spikes so the main curve stays readable
  if (!Number.isFinite(Number(labels.ymin)) && !Number.isFinite(Number(labels.ymax))) {
    const yPad = (ymax - ymin) * 0.14;
    ymin = Math.max(-60, ymin - yPad);
    ymax = Math.min(60, ymax + yPad);
  }

  const left = 46;
  const right = 294;
  const top = 18;
  const bottom = 152;
  const toSvgX = (x: number) => left + ((x - xmin) / (xmax - xmin)) * (right - left);
  const toSvgY = (y: number) => bottom - ((y - ymin) / (ymax - ymin)) * (bottom - top);
  const clampSvgY = (y: number) => Math.min(bottom + 2, Math.max(top - 2, toSvgY(y)));

  const xAxisY = Math.min(bottom, Math.max(top, toSvgY(0)));
  const yAxisX = Math.min(right, Math.max(left, toSvgX(0)));
  const xTicks = computeNiceTicks(xmin, xmax, 5);
  const yTicks = computeNiceTicks(ymin, ymax, 4);

  // Asymptotes (explicit or auto-detected vertical asymptotes)
  const explicitAsymRaw = labels.asymptote || labels.asymptotes || '';
  const explicitAsymNums = explicitAsymRaw
    .split(/[,;]/)
    .map((s) => Number(s.replace(/[^0-9.\-]/g, '')))
    .filter((n) => Number.isFinite(n) && n >= xmin && n <= xmax);
  const autoAsymptotes =
    primaryEq && explicitAsymNums.length === 0
      ? findVerticalAsymptotes(primaryEq, xmin, xmax)
      : [];
  const asymptotes = explicitAsymNums.length > 0 ? explicitAsymNums : autoAsymptotes;

  // Shaded definite integral area (`shade: "0,2"` or `integral_from` / `integral_to`)
  let shadeRange: [number, number] | null = null;
  if (labels.shade) {
    const parts = labels.shade.split(/[,\s]+to\s+|\s*,\s*/i).map(Number);
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1]) && parts[0] !== parts[1]) {
      shadeRange = [Math.min(parts[0], parts[1]), Math.max(parts[0], parts[1])];
    }
  } else if (labels.integral_from !== undefined && labels.integral_to !== undefined) {
    const a = Number(labels.integral_from);
    const b = Number(labels.integral_to);
    if (Number.isFinite(a) && Number.isFinite(b) && a !== b) {
      shadeRange = [Math.min(a, b), Math.max(a, b)];
    }
  }
  const shadedAreaPath = (() => {
    if (!shadeRange || !primaryEq) return null;
    const [a, b] = shadeRange;
    const lo = Math.max(xmin, a);
    const hi = Math.min(xmax, b);
    if (hi <= lo) return null;
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= 36; i += 1) {
      const x = lo + ((hi - lo) * i) / 36;
      const y = evaluateSafeMathExpression(primaryEq, x);
      if (y !== null && Number.isFinite(y)) pts.push({ x, y });
    }
    if (pts.length < 2) return null;
    const areaVal = computeDefiniteIntegralArea(primaryEq, a, b);
    const d = [
      `M ${toSvgX(lo).toFixed(1)} ${xAxisY.toFixed(1)}`,
      ...pts.map((p) => `L ${toSvgX(p.x).toFixed(1)} ${clampSvgY(p.y).toFixed(1)}`),
      `L ${toSvgX(hi).toFixed(1)} ${xAxisY.toFixed(1)}`,
      'Z',
    ].join(' ');
    return { d, areaVal, a, b };
  })();

  // Tangent line (`tangent: "1"` or `tangent_x: "1"`)
  const tangentXRaw = labels.tangent ?? labels.tangent_x;
  const tangentInfo =
    primaryEq && tangentXRaw !== undefined && Number.isFinite(Number(tangentXRaw))
      ? computeTangentLine(primaryEq, Number(tangentXRaw))
      : null;

  // Auto-detect roots, turning points, and intersections
  const roots = primaryEq ? findCurveRoots(primaryEq, xmin, xmax) : [];
  const turningPts = primaryEq ? findCurveTurningPoints(primaryEq, xmin, xmax) : [];
  const intersections =
    primaryEq && secondaryEq ? findCurveIntersections(primaryEq, secondaryEq, xmin, xmax) : [];

  const highlightPoints: Array<{ x: number; y: number; color: string }> =
    explicitPoints.length > 0
      ? explicitPoints.slice(0, 5).map((p) => ({ ...p, color: '#FF7A00' }))
      : [
          ...intersections.slice(0, 2).map((p) => ({ x: p.x, y: p.y, color: '#DC2626' })),
          ...turningPts.slice(0, 2).map((p) => ({ x: p.x, y: p.y, color: '#059669' })),
          ...roots.slice(0, 2).map((rx) => ({ x: rx, y: 0, color: '#FF7A00' })),
        ].slice(0, 4);

  const legendText =
    activeCurves.length > 1
      ? activeCurves.map((c) => `${c.name}: ${c.eq}`).join(' · ')
      : primaryEq || labels.vertex || '';

  return (
    <g data-testid="ai-coordinate-graph">
      {/* Subtle proportional gridlines & numbered ticks */}
      {xTicks.map((tx) => {
        const gx = toSvgX(tx);
        return (
          <g key={`cgx-${tx}`}>
            <line x1={gx} y1={top} x2={gx} y2={bottom} stroke="#E8DDFB" strokeDasharray="3 3" strokeWidth="1" />
            {Math.abs(tx) > 1e-6 && (
              <text x={gx} y={Math.min(bottom + 14, xAxisY + 15)} textAnchor="middle" fontSize="13" fontWeight="700" fill="#5A467A">
                {Number.isInteger(tx) ? tx : tx.toFixed(1)}
              </text>
            )}
          </g>
        );
      })}
      {yTicks.map((ty) => {
        const gy = toSvgY(ty);
        if (gy < top - 2 || gy > bottom + 2) return null;
        return (
          <g key={`cgy-${ty}`}>
            <line x1={left} y1={gy} x2={right} y2={gy} stroke="#E8DDFB" strokeDasharray="3 3" strokeWidth="1" />
            {Math.abs(ty) > 1e-6 && (
              <text x={left - 6} y={gy + 4} textAnchor="end" fontSize="13" fontWeight="700" fill="#5A467A">
                {Number.isInteger(ty) ? ty : ty.toFixed(1)}
              </text>
            )}
          </g>
        );
      })}

      {/* Shaded definite integral area */}
      {shadedAreaPath && (
        <path
          d={shadedAreaPath.d}
          fill="rgba(108, 25, 229, 0.18)"
          stroke="rgba(108, 25, 229, 0.45)"
          strokeWidth="1.2"
        />
      )}

      {/* Vertical asymptotes */}
      {asymptotes.map((ax, idx) => {
        const sx = toSvgX(ax);
        return (
          <line
            key={`asym-${idx}`}
            x1={sx}
            y1={top}
            x2={sx}
            y2={bottom}
            stroke="#DC2626"
            strokeWidth="1.8"
            strokeDasharray="5 4"
          />
        );
      })}

      {/* X & Y Axes */}
      <line x1={left} y1={xAxisY} x2={right} y2={xAxisY} stroke="#260559" strokeWidth="2.2" />
      <line x1={yAxisX} y1={top} x2={yAxisX} y2={bottom} stroke="#260559" strokeWidth="2.2" />

      {/* Plotted Curves (split across discontinuities) */}
      {activeCurves.map((curve, cIdx) =>
        curve.segments.map((seg, sIdx) => (
          <polyline
            key={`crv-${cIdx}-${sIdx}`}
            fill="none"
            stroke={curve.color}
            strokeWidth={cIdx === 0 ? '3.1' : '2.6'}
            strokeDasharray={cIdx === 2 ? '6 3' : undefined}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={seg
              .map((pt) => `${toSvgX(pt.x).toFixed(1)},${clampSvgY(pt.y).toFixed(1)}`)
              .join(' ')}
          />
        ))
      )}

      {/* Tangent line */}
      {tangentInfo && (() => {
        const tDx = Math.max(1, (xmax - xmin) * 0.25);
        const x1 = Math.max(xmin, tangentInfo.x0 - tDx);
        const x2 = Math.min(xmax, tangentInfo.x0 + tDx);
        const y1 = tangentInfo.y0 + tangentInfo.slope * (x1 - tangentInfo.x0);
        const y2 = tangentInfo.y0 + tangentInfo.slope * (x2 - tangentInfo.x0);
        return (
          <g>
            <line
              x1={toSvgX(x1)}
              y1={clampSvgY(y1)}
              x2={toSvgX(x2)}
              y2={clampSvgY(y2)}
              stroke="#DC2626"
              strokeWidth="2.2"
              strokeDasharray="6 3"
            />
            <circle cx={toSvgX(tangentInfo.x0)} cy={clampSvgY(tangentInfo.y0)} r="4.5" fill="#DC2626" stroke="#fff" strokeWidth="1.4" />
          </g>
        );
      })()}

      {/* Highlighted Roots / Turning Points / Intersections */}
      {highlightPoints.map((pt, idx) => {
        const cx = toSvgX(pt.x);
        const cy = clampSvgY(pt.y);
        const fx = Number.isInteger(pt.x) ? pt.x : pt.x.toFixed(1);
        const fy = Number.isInteger(pt.y) ? pt.y : pt.y.toFixed(1);
        return (
          <g key={`hp-${idx}`}>
            <circle cx={cx} cy={cy} r="4.5" fill={pt.color} stroke="#fff" strokeWidth="1.4" />
            <text
              x={Math.min(right - 22, Math.max(left + 12, cx + 6))}
              y={Math.max(top + 14, cy - 7)}
              fontSize="13"
              fontWeight="800"
              fill="#260559"
            >
              ({fx}, {fy})
            </text>
          </g>
        );
      })}

      {/* Axis labels & Footer summary */}
      <text x={right + 6} y={xAxisY + 4} fontSize="13" fontWeight="800" fill="#260559">
        {labels.xlabel || 'x'}
      </text>
      <text x={yAxisX + 6} y={top + 4} fontSize="13" fontWeight="800" fill="#260559">
        {labels.ylabel || 'y'}
      </text>
      <text x={left} y="182" fontSize="13" fontWeight="700" fill="#5A467A">
        {shadedAreaPath && shadedAreaPath.areaVal !== null
          ? `∫ ≈ ${shadedAreaPath.areaVal.toFixed(2)}`
          : tangentInfo
          ? `m = ${tangentInfo.slope.toFixed(2)}`
          : `x ∈ [${xmin}, ${xmax}]`}
      </text>
      {legendText && (
        <text x={right} y="182" textAnchor="end" fontSize="13" fontWeight="800" fill="#6C19E5">
          {legendText.slice(0, 34)}
        </text>
      )}
    </g>
  );
}

/**
 * Deterministic, pure-React SVG Shape & Scientific Diagram Renderer for SABI AI explanations.
 */
export function AiDiagramView({ spec }: { spec: AiDiagramSpec }) {
  const labels = spec.labels || {};

  if (spec.shapeType === 'custom-svg' && spec.svg) {
    const safeSvg = sanitizeAndCalibrateInlineSvg(spec.svg);
    if (!safeSvg) return null;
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
          data-testid="ai-custom-inline-svg"
          className="w-full max-w-[380px] flex items-center justify-center [&>svg]:w-full [&>svg]:h-auto [&>svg]:max-h-[240px]"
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
        viewBox="0 0 330 192"
        className="w-full max-w-[380px] h-auto overflow-visible"
        role="img"
        aria-label={spec.title || `JAMB ${spec.shapeType} diagram`}
      >
        {spec.shapeType === 'right-triangle' && (() => {
          const oppNum = parseFloat(String(labels.opposite || labels.height || labels.a || ''));
          const adjNum = parseFloat(String(labels.adjacent || labels.base || labels.b || ''));
          const angleNum = parseFloat(String(labels.angle || ''));
          let ratioH = 112;
          let ratioW = 180;
          if (Number.isFinite(oppNum) && oppNum > 0 && Number.isFinite(adjNum) && adjNum > 0) {
            const scale = Math.min(185 / adjNum, 114 / oppNum);
            ratioW = Math.max(76, Math.min(185, adjNum * scale));
            ratioH = Math.max(62, Math.min(114, oppNum * scale));
          } else if (Number.isFinite(angleNum) && angleNum > 8 && angleNum < 82) {
            const rad = (angleNum * Math.PI) / 180;
            const tanV = Math.tan(rad);
            if (tanV >= 1) {
              ratioH = 112;
              ratioW = Math.max(64, Math.min(185, 112 / tanV));
            } else {
              ratioW = 180;
              ratioH = Math.max(54, Math.min(112, 180 * tanV));
            }
          }
          const x0 = 62;
          const y0 = 148;
          const xRight = x0 + ratioW;
          const yTop = y0 - ratioH;
          const arcR = Math.min(34, ratioW * 0.28, ratioH * 0.45);
          const theta = Math.atan2(ratioH, ratioW);
          const arcEndX = xRight - arcR * Math.cos(theta);
          const arcEndY = y0 - arcR * Math.sin(theta);

          return (
            <g>
              <polygon
                points={`${x0},${y0} ${xRight},${y0} ${x0},${yTop}`}
                fill="#EFE6FF"
                stroke="#6C19E5"
                strokeWidth="3"
                strokeLinejoin="round"
              />
              <polyline
                points={`${x0},${y0 - 16} ${x0 + 16},${y0 - 16} ${x0 + 16},${y0}`}
                fill="none"
                stroke="#260559"
                strokeWidth="2.2"
              />
              <path
                d={`M ${xRight - arcR} ${y0} A ${arcR} ${arcR} 0 0 1 ${arcEndX.toFixed(1)} ${arcEndY.toFixed(1)}`}
                fill="none"
                stroke="#FF7A00"
                strokeWidth="2.5"
              />
              <text x={xRight - arcR - 14} y={y0 - 8} fontSize="13" fontWeight="800" fill="#C2410C">
                {labels.angle || 'θ'}
              </text>
              <text x={(x0 + xRight) / 2} y="171" textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#260559">
                {labels.base || labels.adjacent || labels.b || 'Adjacent (b)'}
              </text>
              <text x={x0 - 10} y={(y0 + yTop) / 2 + 4} textAnchor="end" fontSize="13.5" fontWeight="800" fill="#260559">
                {labels.height || labels.opposite || labels.a || 'Opposite (a)'}
              </text>
              <text x={(x0 + xRight) / 2 + 12} y={(y0 + yTop) / 2 - 8} textAnchor="start" fontSize="13.5" fontWeight="800" fill="#6C19E5">
                {labels.hypotenuse || labels.c || 'Hypotenuse (c)'}
              </text>
            </g>
          );
        })()}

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
            <text x="160" y="18" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">
              {labels.top || 'A'}
            </text>
            <text x="40" y="158" textAnchor="end" fontSize="13" fontWeight="800" fill="#260559">
              {labels.left || 'B'}
            </text>
            <text x="280" y="158" textAnchor="start" fontSize="13" fontWeight="800" fill="#260559">
              {labels.right || 'C'}
            </text>
            <text x="166" y="100" fontSize="13" fontWeight="800" fill="#C2410C">
              {labels.height || 'h'}
            </text>
            <text x="160" y="173" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">
              {labels.base || 'Base (b)'}
            </text>
          </g>
        )}

        {spec.shapeType === 'circle' && (
          <g>
            <circle cx="160" cy="92" r="64" fill="#EFE6FF" stroke="#6C19E5" strokeWidth="3" />
            {(labels.angle || labels.sector) && (
              <path
                d="M 160 92 L 224 92 A 64 64 0 0 0 192 36.6 Z"
                fill="rgba(255, 122, 0, 0.24)"
                stroke="#FF7A00"
                strokeWidth="2"
              />
            )}
            <circle cx="160" cy="92" r="4" fill="#260559" />
            <line x1="160" y1="92" x2="224" y2="92" stroke="#FF7A00" strokeWidth="2.8" />
            {labels.chord && (
              <>
                <line x1="112" y1="134" x2="208" y2="134" stroke="#059669" strokeWidth="2.6" />
                <text x="160" y="150" textAnchor="middle" fontSize="13" fontWeight="800" fill="#059669">
                  {labels.chord}
                </text>
              </>
            )}
            {labels.angle && (
              <text x="178" y="79" fontSize="13" fontWeight="800" fill="#C2410C">
                {labels.angle}
              </text>
            )}
            <text x="194" y="108" textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#C2410C">
              {labels.radius || labels.r || 'r'}
            </text>
            <text x="150" y="96" textAnchor="end" fontSize="13" fontWeight="800" fill="#260559">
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
            <text x="160" y="167" textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#260559">
              {labels.length || labels.l || 'Length (L)'}
            </text>
            <text x="268" y="95" textAnchor="start" fontSize="13.5" fontWeight="800" fill="#260559">
              {labels.width || labels.w || 'Width (W)'}
            </text>
          </g>
        )}

        {spec.shapeType === 'trapezium' && (
          <g>
            <polygon
              points="96,42 224,42 264,142 56,142"
              fill="#EFE6FF"
              stroke="#6C19E5"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            <line x1="96" y1="42" x2="96" y2="142" stroke="#FF7A00" strokeWidth="2.2" strokeDasharray="4 4" />
            <text x="160" y="33" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">
              {labels.a || labels.top || 'a'}
            </text>
            <text x="160" y="165" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">
              {labels.b || labels.base || 'b'}
            </text>
            <text x="103" y="96" fontSize="13" fontWeight="800" fill="#C2410C">
              {labels.h || labels.height || 'h'}
            </text>
          </g>
        )}

        {spec.shapeType === 'cylinder' && (
          <g>
            <path d="M 105 46 L 105 138 A 55 18 0 0 0 215 138 L 215 46 Z" fill="#EFE6FF" stroke="#6C19E5" strokeWidth="2.8" />
            <ellipse cx="160" cy="46" rx="55" ry="18" fill="#DFCFFA" stroke="#6C19E5" strokeWidth="2.8" />
            <line x1="160" y1="46" x2="215" y2="46" stroke="#FF7A00" strokeWidth="2.4" />
            <text x="188" y="38" textAnchor="middle" fontSize="13" fontWeight="800" fill="#C2410C">
              {labels.radius || labels.r || 'r'}
            </text>
            <text x="226" y="96" fontSize="13.5" fontWeight="800" fill="#260559">
              {labels.height || labels.h || 'h'}
            </text>
          </g>
        )}

        {spec.shapeType === 'cone' && (
          <g>
            <polygon points="160,26 98,142 222,142" fill="#EFE6FF" stroke="#6C19E5" strokeWidth="2.8" strokeLinejoin="round" />
            <ellipse cx="160" cy="142" rx="62" ry="16" fill="#DFCFFA" stroke="#6C19E5" strokeWidth="2.6" />
            <line x1="160" y1="26" x2="160" y2="142" stroke="#FF7A00" strokeWidth="2.2" strokeDasharray="4 4" />
            <line x1="160" y1="142" x2="222" y2="142" stroke="#059669" strokeWidth="2.2" />
            <text x="166" y="94" fontSize="13" fontWeight="800" fill="#C2410C">
              {labels.height || labels.h || 'h'}
            </text>
            <text x="192" y="137" textAnchor="middle" fontSize="13" fontWeight="800" fill="#059669">
              {labels.radius || labels.r || 'r'}
            </text>
            <text x="200" y="82" fontSize="13" fontWeight="800" fill="#6C19E5">
              {labels.slant || labels.l || 'l'}
            </text>
          </g>
        )}

        {spec.shapeType === 'coordinate-graph' && renderParametricCoordinateGraph(labels)}

        {spec.shapeType === 'supply-demand' && (
          <g>
            {/* Price / Quantity Axes */}
            <line x1="48" y1="20" x2="48" y2="152" stroke="#260559" strokeWidth="2.4" />
            <line x1="48" y1="152" x2="286" y2="152" stroke="#260559" strokeWidth="2.4" />
            {/* Demand Curve D */}
            <line x1="72" y1="36" x2="252" y2="136" stroke="#6C19E5" strokeWidth="3.2" />
            <text x="256" y="138" fontSize="13" fontWeight="800" fill="#6C19E5">
              D
            </text>
            {/* Supply Curve S */}
            <line x1="72" y1="136" x2="252" y2="36" stroke="#059669" strokeWidth="3.2" />
            <text x="256" y="38" fontSize="13" fontWeight="800" fill="#059669">
              S
            </text>
            {/* Equilibrium E */}
            <line x1="48" y1="86" x2="162" y2="86" stroke="#FF7A00" strokeWidth="2" strokeDasharray="4 4" />
            <line x1="162" y1="86" x2="162" y2="152" stroke="#FF7A00" strokeWidth="2" strokeDasharray="4 4" />
            <circle cx="162" cy="86" r="5" fill="#FF7A00" stroke="#fff" strokeWidth="1.5" />
            {labels.shift && (
              <>
                <line x1="102" y1="30" x2="278" y2="128" stroke="#6C19E5" strokeWidth="2.2" strokeDasharray="5 4" />
                <text x="282" y="128" fontSize="13" fontWeight="800" fill="#6C19E5">
                  D₁
                </text>
              </>
            )}
            <text x="41" y="90" textAnchor="end" fontSize="13" fontWeight="800" fill="#C2410C">
              {labels.p || 'P*'}
            </text>
            <text x="162" y="170" textAnchor="middle" fontSize="13" fontWeight="800" fill="#C2410C">
              {labels.q || 'Q*'}
            </text>
            <text x="40" y="24" textAnchor="end" fontSize="13" fontWeight="800" fill="#260559">
              Price
            </text>
            <text x="286" y="170" textAnchor="end" fontSize="13" fontWeight="800" fill="#260559">
              Qty
            </text>
          </g>
        )}

        {spec.shapeType === 'number-line' && (() => {
          const parsedLine = parseNumberLineSpec({
            expression: labels.expression || labels.inequality,
            labels,
          });
          const axisLeft = 30;
          const axisRight = 300;
          const axisWidth = axisRight - axisLeft;
          const span = Math.max(1e-6, parsedLine.maxTick - parsedLine.minTick);
          const toX = (val: number) => axisLeft + ((val - parsedLine.minTick) / span) * axisWidth;

          return (
            <g data-testid="ai-dynamic-number-line">
              <text x="165" y="34" textAnchor="middle" fontSize="13.5" fontWeight="800" fill="#6C19E5">
                {parsedLine.expressionLabel}
              </text>
              <line x1={axisLeft} y1="104" x2={axisRight} y2="104" stroke="#260559" strokeWidth="2.6" />
              <polygon points={`${axisRight},104 ${axisRight - 10},98 ${axisRight - 10},110`} fill="#260559" />
              <polygon points={`${axisLeft},104 ${axisLeft + 10},98 ${axisLeft + 10},110`} fill="#260559" />
              {parsedLine.ticks.map((tick) => {
                const x = toX(tick);
                return (
                  <g key={`nl-${tick}`}>
                    <line x1={x} y1="96" x2={x} y2="112" stroke="#5A467A" strokeWidth="2" />
                    <text x={x} y="132" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">
                      {tick}
                    </text>
                  </g>
                );
              })}
              {parsedLine.segments.map((seg, idx) => {
                const x1 = seg.from === '-inf' ? axisLeft + 10 : toX(seg.from);
                const x2 = seg.to === '+inf' ? axisRight - 10 : toX(seg.to);
                return (
                  <g key={`nl-seg-${idx}`}>
                    <line x1={x1} y1="74" x2={x2} y2="74" stroke="#6C19E5" strokeWidth="4.2" strokeLinecap="round" />
                    {seg.from === '-inf' && (
                      <polygon points={`${x1},74 ${x1 + 10},68 ${x1 + 10},80`} fill="#6C19E5" />
                    )}
                    {seg.to === '+inf' && (
                      <polygon points={`${x2},74 ${x2 - 10},68 ${x2 - 10},80`} fill="#6C19E5" />
                    )}
                    {seg.from !== '-inf' && (
                      <line x1={x1} y1="74" x2={x1} y2="104" stroke="#6C19E5" strokeWidth="2" strokeDasharray="3 3" />
                    )}
                    {seg.to !== '+inf' && (
                      <line x1={x2} y1="74" x2={x2} y2="104" stroke="#6C19E5" strokeWidth="2" strokeDasharray="3 3" />
                    )}
                  </g>
                );
              })}
              {parsedLine.points.map((pt, idx) => (
                <circle
                  key={`nl-pt-${idx}`}
                  cx={toX(pt.value)}
                  cy="74"
                  r="6"
                  fill={pt.filled ? '#6C19E5' : '#FFFFFF'}
                  stroke="#6C19E5"
                  strokeWidth="3"
                />
              ))}
            </g>
          );
        })()}

        {spec.shapeType === 'circle-theorem' && (
          <g data-testid="ai-diagram-circle-theorem">
            <circle cx="160" cy="96" r="64" fill="#EFE6FF" stroke="#6C19E5" strokeWidth="3" />
            <circle cx="160" cy="96" r="4" fill="#260559" />
            {/* Angle at center vs circumference */}
            <line x1="160" y1="32" x2="108" y2="132" stroke="#6C19E5" strokeWidth="2.2" />
            <line x1="160" y1="32" x2="212" y2="132" stroke="#6C19E5" strokeWidth="2.2" />
            <line x1="160" y1="96" x2="108" y2="132" stroke="#FF7A00" strokeWidth="2.4" />
            <line x1="160" y1="96" x2="212" y2="132" stroke="#FF7A00" strokeWidth="2.4" />
            {labels.tangent && (
              <>
                <line x1="92" y1="160" x2="228" y2="160" stroke="#059669" strokeWidth="2.6" />
                <line x1="160" y1="96" x2="160" y2="160" stroke="#059669" strokeWidth="1.8" strokeDasharray="4 3" />
                <text x="234" y="164" fontSize="13" fontWeight="800" fill="#059669">{labels.tangent}</text>
              </>
            )}
            <text x="160" y="23" textAnchor="middle" fontSize="13" fontWeight="800" fill="#6C19E5">
              {labels.top || 'θ'}
            </text>
            <text x="160" y="122" textAnchor="middle" fontSize="13" fontWeight="800" fill="#C2410C">
              {labels.center || '2θ'}
            </text>
            <text x="148" y="96" textAnchor="end" fontSize="13" fontWeight="800" fill="#260559">O</text>
            <text x="98" y="142" textAnchor="end" fontSize="13" fontWeight="800" fill="#260559">{labels.a || 'A'}</text>
            <text x="222" y="142" textAnchor="start" fontSize="13" fontWeight="800" fill="#260559">{labels.b || 'B'}</text>
          </g>
        )}

        {spec.shapeType === 'bearing' && (() => {
          const degRaw = parseFloat(String(labels.angle || labels.bearing || '60'));
          const deg = Number.isFinite(degRaw) ? ((degRaw % 360) + 360) % 360 : 60;
          const rad = ((deg - 90) * Math.PI) / 180;
          const cx = 165;
          const cy = 98;
          const rayLen = 62;
          const tx = cx + rayLen * Math.cos(rad);
          const ty = cy + rayLen * Math.sin(rad);
          const arcR = 28;
          const ax = cx + arcR * Math.cos(rad);
          const ay = cy + arcR * Math.sin(rad);
          const largeArc = deg > 180 ? 1 : 0;
          return (
            <g data-testid="ai-diagram-bearing">
              <circle cx={cx} cy={cy} r="58" fill="#FAF7FF" stroke="#E2D4FA" strokeWidth="2" />
              <line x1={cx} y1={cy - 68} x2={cx} y2={cy + 68} stroke="#5A467A" strokeWidth="1.8" strokeDasharray="4 3" />
              <line x1={cx - 68} y1={cy} x2={cx + 68} y2={cy} stroke="#5A467A" strokeWidth="1.8" strokeDasharray="4 3" />
              <path
                d={`M ${cx} ${cy - arcR} A ${arcR} ${arcR} 0 ${largeArc} 1 ${ax.toFixed(1)} ${ay.toFixed(1)}`}
                fill="none"
                stroke="#FF7A00"
                strokeWidth="2.8"
              />
              <line x1={cx} y1={cy} x2={tx} y2={ty} stroke="#6C19E5" strokeWidth="3.2" />
              <circle cx={cx} cy={cy} r="4.5" fill="#260559" />
              <circle cx={tx} cy={ty} r="4.5" fill="#6C19E5" />
              <text x={cx} y={cy - 74} textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">N</text>
              <text x={cx} y={cy + 83} textAnchor="middle" fontSize="13" fontWeight="800" fill="#5A467A">S</text>
              <text x={cx + 76} y={cy + 5} textAnchor="start" fontSize="13" fontWeight="800" fill="#5A467A">E</text>
              <text x={cx - 76} y={cy + 5} textAnchor="end" fontSize="13" fontWeight="800" fill="#5A467A">W</text>
              <text x={cx + 34} y={cy - 34} fontSize="13" fontWeight="800" fill="#C2410C">
                {String(Math.round(deg)).padStart(3, '0')}°
              </text>
              {labels.distance && (
                <text x={(cx + tx) / 2 + 8} y={(cy + ty) / 2 + 16} fontSize="13" fontWeight="800" fill="#6C19E5">
                  {labels.distance}
                </text>
              )}
            </g>
          );
        })()}

        {spec.shapeType === 'cuboid' && (
          <g data-testid="ai-diagram-cuboid">
            <polygon points="82,66 202,66 202,146 82,146" fill="#EFE6FF" stroke="#6C19E5" strokeWidth="2.8" />
            <polygon points="82,66 126,34 246,34 202,66" fill="#DFCFFA" stroke="#6C19E5" strokeWidth="2.6" />
            <polygon points="202,66 246,34 246,114 202,146" fill="#D5BFFB" stroke="#6C19E5" strokeWidth="2.6" />
            <line x1="126" y1="34" x2="126" y2="114" stroke="#6C19E5" strokeWidth="1.8" strokeDasharray="4 4" />
            <line x1="82" y1="146" x2="126" y2="114" stroke="#6C19E5" strokeWidth="1.8" strokeDasharray="4 4" />
            <line x1="126" y1="114" x2="246" y2="114" stroke="#6C19E5" strokeWidth="1.8" strokeDasharray="4 4" />
            <text x="142" y="168" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">{labels.length || labels.l || 'l'}</text>
            <text x="234" y="138" fontSize="13" fontWeight="800" fill="#C2410C">{labels.width || labels.w || 'w'}</text>
            <text x="254" y="80" fontSize="13" fontWeight="800" fill="#260559">{labels.height || labels.h || 'h'}</text>
          </g>
        )}

        {spec.shapeType === 'pyramid' && (
          <g data-testid="ai-diagram-pyramid">
            <polygon points="165,24 88,138 192,152" fill="#EFE6FF" stroke="#6C19E5" strokeWidth="2.8" strokeLinejoin="round" />
            <polygon points="165,24 192,152 246,120" fill="#DFCFFA" stroke="#6C19E5" strokeWidth="2.8" strokeLinejoin="round" />
            <line x1="88" y1="138" x2="142" y2="108" stroke="#6C19E5" strokeWidth="1.8" strokeDasharray="4 4" />
            <line x1="142" y1="108" x2="246" y2="120" stroke="#6C19E5" strokeWidth="1.8" strokeDasharray="4 4" />
            <line x1="165" y1="24" x2="167" y2="129" stroke="#FF7A00" strokeWidth="2.2" strokeDasharray="4 3" />
            <text x="172" y="96" fontSize="13" fontWeight="800" fill="#C2410C">{labels.height || labels.h || 'h'}</text>
            <text x="140" y="168" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">{labels.base || labels.b || 'Base'}</text>
          </g>
        )}

        {spec.shapeType === 'prism' && (
          <g data-testid="ai-diagram-prism">
            <polygon points="72,140 120,56 168,140" fill="#EFE6FF" stroke="#6C19E5" strokeWidth="2.8" strokeLinejoin="round" />
            <polygon points="120,56 218,38 266,122 168,140" fill="#DFCFFA" stroke="#6C19E5" strokeWidth="2.6" strokeLinejoin="round" />
            <line x1="72" y1="140" x2="170" y2="122" stroke="#6C19E5" strokeWidth="1.8" strokeDasharray="4 4" />
            <line x1="170" y1="122" x2="266" y2="122" stroke="#6C19E5" strokeWidth="1.8" strokeDasharray="4 4" />
            <line x1="170" y1="122" x2="218" y2="38" stroke="#6C19E5" strokeWidth="1.8" strokeDasharray="4 4" />
            <text x="120" y="162" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">{labels.base || labels.b || 'b'}</text>
            <text x="234" y="152" textAnchor="middle" fontSize="13" fontWeight="800" fill="#C2410C">{labels.length || labels.l || 'L'}</text>
          </g>
        )}

        {(spec.shapeType === 'venn-3' || (spec.shapeType === 'venn' && Boolean(labels.setC || labels.onlyC || labels.abc))) && (
          <g data-testid="ai-diagram-venn-3">
            <rect x="30" y="18" width="270" height="158" rx="14" fill="#FFFFFF" stroke="#260559" strokeWidth="2.2" />
            <circle cx="142" cy="78" r="44" fill="rgba(108, 25, 229, 0.14)" stroke="#6C19E5" strokeWidth="2.5" />
            <circle cx="188" cy="78" r="44" fill="rgba(255, 122, 0, 0.14)" stroke="#FF7A00" strokeWidth="2.5" />
            <circle cx="165" cy="118" r="44" fill="rgba(5, 150, 105, 0.14)" stroke="#059669" strokeWidth="2.5" />
            <text x="90" y="42" textAnchor="middle" fontSize="13" fontWeight="800" fill="#6C19E5">{labels.setA || 'A'}</text>
            <text x="240" y="42" textAnchor="middle" fontSize="13" fontWeight="800" fill="#C2410C">{labels.setB || 'B'}</text>
            <text x="220" y="154" textAnchor="start" fontSize="13" fontWeight="800" fill="#059669">{labels.setC || 'C'}</text>
            <text x="122" y="72" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">{labels.onlyA || 'a'}</text>
            <text x="208" y="72" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">{labels.onlyB || 'b'}</text>
            <text x="165" y="140" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">{labels.onlyC || 'c'}</text>
            <text x="165" y="96" textAnchor="middle" fontSize="13" fontWeight="800" fill="#6C19E5">{labels.abc || '∩'}</text>
            <text x="288" y="38" textAnchor="end" fontSize="13" fontWeight="800" fill="#5A467A">{labels.universal || 'ξ'}</text>
          </g>
        )}

        {spec.shapeType === 'venn' && !(labels.setC || labels.onlyC || labels.abc) && (
          <g>
            <rect x="34" y="24" width="262" height="140" rx="14" fill="#FFFFFF" stroke="#260559" strokeWidth="2.2" />
            <circle cx="132" cy="96" r="48" fill="rgba(108, 25, 229, 0.16)" stroke="#6C19E5" strokeWidth="2.8" />
            <circle cx="198" cy="96" r="48" fill="rgba(255, 122, 0, 0.16)" stroke="#FF7A00" strokeWidth="2.8" />
            <text x="94" y="44" textAnchor="middle" fontSize="13" fontWeight="800" fill="#6C19E5">
              {labels.setA || 'A'}
            </text>
            <text x="234" y="44" textAnchor="middle" fontSize="13" fontWeight="800" fill="#C2410C">
              {labels.setB || 'B'}
            </text>
            <text x="106" y="100" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">
              {labels.onlyA || 'A only'}
            </text>
            <text x="165" y="100" textAnchor="middle" fontSize="13" fontWeight="800" fill="#6C19E5">
              {labels.both || 'A ∩ B'}
            </text>
            <text x="224" y="100" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">
              {labels.onlyB || 'B only'}
            </text>
            <text x="280" y="44" textAnchor="end" fontSize="13" fontWeight="800" fill="#5A467A">
              {labels.universal || 'ξ'}
            </text>
            {labels.outside && (
              <text x="280" y="152" textAnchor="end" fontSize="13" fontWeight="800" fill="#5A467A">
                Out: {labels.outside}
              </text>
            )}
          </g>
        )}

        {spec.shapeType === 'vectors' && (
          <g>
            <line x1="56" y1="144" x2="244" y2="144" stroke="#260559" strokeWidth="2.8" />
            <line x1="56" y1="144" x2="56" y2="38" stroke="#260559" strokeWidth="2.8" />
            <line x1="56" y1="144" x2="236" y2="44" stroke="#6C19E5" strokeWidth="3.4" />
            <circle cx="236" cy="44" r="4.5" fill="#6C19E5" />
            <path d="M 102 144 A 46 46 0 0 0 96 122" fill="none" stroke="#FF7A00" strokeWidth="2.5" />
            <text x="112" y="135" fontSize="13" fontWeight="800" fill="#C2410C">
              {labels.angle || 'θ'}
            </text>
            <text x="150" y="167" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">
              {labels.fx || 'Fx = F cos θ'}
            </text>
            <text x="48" y="92" textAnchor="end" fontSize="13" fontWeight="800" fill="#260559">
              {labels.fy || 'Fy = F sin θ'}
            </text>
            <text x="155" y="78" fontSize="13" fontWeight="800" fill="#6C19E5">
              {labels.resultant || 'Resultant R'}
            </text>
          </g>
        )}

        {spec.shapeType === 'bohr-atom' && (
          <g>
            <circle cx="165" cy="90" r="20" fill="#6C19E5" />
            <text x="165" y="95" textAnchor="middle" fontSize="13" fontWeight="800" fill="#FFE824">
              {labels.nucleus || 'p⁺ + n⁰'}
            </text>
            <circle cx="165" cy="90" r="44" fill="none" stroke="#8B5CF6" strokeWidth="1.8" strokeDasharray="4 3" />
            <circle cx="165" cy="90" r="70" fill="none" stroke="#6C19E5" strokeWidth="2" />
            <circle cx="165" cy="46" r="4.5" fill="#FF7A00" />
            <circle cx="165" cy="134" r="4.5" fill="#FF7A00" />
            <circle cx="95" cy="90" r="4.5" fill="#059669" />
            <circle cx="235" cy="90" r="4.5" fill="#059669" />
            <circle cx="165" cy="20" r="4.5" fill="#059669" />
            <circle cx="165" cy="160" r="4.5" fill="#059669" />
            {labels.config && (
              <text x="165" y="180" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">
                {labels.config}
              </text>
            )}
          </g>
        )}

        {spec.shapeType === 'circuit' && (
          <g data-testid="ai-diagram-circuit">
            <rect x="52" y="40" width="226" height="106" fill="none" stroke="#260559" strokeWidth="2.6" />
            {/* Resistor */}
            <rect x="118" y="26" width="94" height="28" rx="6" fill="#EFE6FF" stroke="#6C19E5" strokeWidth="2.4" />
            <text x="165" y="45" textAnchor="middle" fontSize="13" fontWeight="800" fill="#6C19E5">
              {labels.resistor || 'R (Ω)'}
            </text>
            {/* Ammeter */}
            <circle cx="278" cy="93" r="17" fill="#FFFFFF" stroke="#059669" strokeWidth="2.4" />
            <text x="278" y="98" textAnchor="middle" fontSize="13" fontWeight="800" fill="#059669">
              {labels.ammeter || 'A'}
            </text>
            {/* Voltmeter branch */}
            <polyline points="96,40 96,14 234,14 234,40" fill="none" stroke="#FF7A00" strokeWidth="1.8" strokeDasharray="4 3" />
            <circle cx="165" cy="14" r="11" fill="#FFF7D6" stroke="#FF7A00" strokeWidth="2" />
            <text x="165" y="19" textAnchor="middle" fontSize="13" fontWeight="800" fill="#C2410C">V</text>
            {/* Battery symbol */}
            <rect x="148" y="132" width="34" height="28" fill="#FAF7FF" />
            <line x1="154" y1="128" x2="154" y2="164" stroke="#260559" strokeWidth="3.2" />
            <line x1="168" y1="136" x2="168" y2="156" stroke="#260559" strokeWidth="3.2" />
            <text x="165" y="182" textAnchor="middle" fontSize="13" fontWeight="800" fill="#B45309">
              {labels.voltage || 'E / V = IR'}
            </text>
          </g>
        )}

        {(spec.shapeType === 'lens-ray' || spec.shapeType === 'mirror-ray') && (
          <g data-testid={`ai-diagram-${spec.shapeType}`}>
            {/* Principal axis */}
            <line x1="20" y1="96" x2="310" y2="96" stroke="#5A467A" strokeWidth="1.8" strokeDasharray="4 3" />
            {/* Convex Lens or Concave Mirror */}
            {spec.shapeType === 'lens-ray' ? (
              <path d="M 165 26 Q 182 96 165 166 Q 148 96 165 26 Z" fill="#EFE6FF" stroke="#6C19E5" strokeWidth="2.6" />
            ) : (
              <path d="M 225 28 Q 252 96 225 164" fill="none" stroke="#6C19E5" strokeWidth="4" />
            )}
            {/* Object arrow */}
            <line x1="68" y1="96" x2="68" y2="48" stroke="#059669" strokeWidth="3.2" />
            <polygon points="68,42 62,54 74,54" fill="#059669" />
            {/* Principal rays */}
            <line x1="68" y1="48" x2={spec.shapeType === 'lens-ray' ? '165' : '236'} y2="48" stroke="#FF7A00" strokeWidth="2" />
            <line
              x1={spec.shapeType === 'lens-ray' ? '165' : '236'}
              y1="48"
              x2={spec.shapeType === 'lens-ray' ? '268' : '116'}
              y2={spec.shapeType === 'lens-ray' ? '138' : '138'}
              stroke="#FF7A00"
              strokeWidth="2"
            />
            {spec.shapeType === 'lens-ray' && (
              <line x1="68" y1="48" x2="268" y2="138" stroke="#6C19E5" strokeWidth="1.8" />
            )}
            {/* Real inverted image arrow */}
            <line
              x1={spec.shapeType === 'lens-ray' ? '268' : '116'}
              y1="96"
              x2={spec.shapeType === 'lens-ray' ? '268' : '116'}
              y2="132"
              stroke="#DC2626"
              strokeWidth="3.2"
            />
            <polygon
              points={
                spec.shapeType === 'lens-ray'
                  ? '268,140 262,128 274,128'
                  : '116,140 110,128 122,128'
              }
              fill="#DC2626"
            />
            <text x="68" y="114" textAnchor="middle" fontSize="13" fontWeight="800" fill="#059669">{labels.object || 'Obj'}</text>
            <text x="118" y="114" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">{labels.f || 'F'}</text>
            <text x={spec.shapeType === 'lens-ray' ? '215' : '175'} y="114" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">{labels.f2 || 'F'}</text>
            <text x={spec.shapeType === 'lens-ray' ? '268' : '116'} y="158" textAnchor="middle" fontSize="13" fontWeight="800" fill="#DC2626">{labels.image || 'Img'}</text>
          </g>
        )}

        {spec.shapeType === 'inclined-plane' && (() => {
          const degRaw = parseFloat(String(labels.angle || '30'));
          const deg = Number.isFinite(degRaw) ? Math.max(12, Math.min(55, degRaw)) : 30;
          const rad = (deg * Math.PI) / 180;
          const xBase = 56;
          const yBase = 152;
          const run = 210;
          const rise = Math.min(116, run * Math.tan(rad));
          const slopeX = xBase + run;
          const slopeY = yBase - rise;
          return (
            <g data-testid="ai-diagram-inclined-plane">
              <polygon points={`${xBase},${yBase} ${slopeX},${yBase} ${slopeX},${slopeY}`} fill="#EFE6FF" stroke="#6C19E5" strokeWidth="2.8" strokeLinejoin="round" />
              {/* Block centered on slope */}
              <g transform={`translate(${xBase + run * 0.52}, ${yBase - rise * 0.52}) rotate(${-deg})`}>
                <rect x="-24" y="-32" width="48" height="32" rx="4" fill="#FFF7D6" stroke="#FF7A00" strokeWidth="2.6" />
                <text x="0" y="-11" textAnchor="middle" fontSize="13" fontWeight="800" fill="#C2410C">{labels.mass || 'm'}</text>
                <line x1="0" y1="-32" x2="0" y2="-66" stroke="#059669" strokeWidth="2.4" />
                <text x="8" y="-58" fontSize="13" fontWeight="800" fill="#059669">R</text>
                <line x1="-24" y1="-16" x2="-60" y2="-16" stroke="#6C19E5" strokeWidth="2.4" />
                <text x="-66" y="-12" textAnchor="end" fontSize="13" fontWeight="800" fill="#6C19E5">{labels.f || 'mg sinθ'}</text>
              </g>
              <text x={xBase + 38} y={yBase - 10} fontSize="13" fontWeight="800" fill="#C2410C">{deg}°</text>
            </g>
          );
        })()}

        {spec.shapeType === 'pulley' && (
          <g data-testid="ai-diagram-pulley">
            <rect x="115" y="14" width="100" height="10" rx="3" fill="#260559" />
            <line x1="165" y1="24" x2="165" y2="54" stroke="#260559" strokeWidth="3" />
            <circle cx="165" cy="54" r="22" fill="#EFE6FF" stroke="#6C19E5" strokeWidth="3" />
            <line x1="143" y1="54" x2="143" y2="128" stroke="#260559" strokeWidth="2.4" />
            <line x1="187" y1="54" x2="187" y2="112" stroke="#260559" strokeWidth="2.4" />
            <rect x="122" y="128" width="42" height="36" rx="5" fill="#FFF7D6" stroke="#FF7A00" strokeWidth="2.4" />
            <rect x="166" y="112" width="42" height="36" rx="5" fill="#ECFDF5" stroke="#059669" strokeWidth="2.4" />
            <text x="143" y="151" textAnchor="middle" fontSize="13" fontWeight="800" fill="#C2410C">{labels.m1 || 'm₁'}</text>
            <text x="187" y="135" textAnchor="middle" fontSize="13" fontWeight="800" fill="#059669">{labels.m2 || 'm₂'}</text>
            <text x="132" y="96" textAnchor="end" fontSize="13" fontWeight="800" fill="#6C19E5">T</text>
            <text x="198" y="90" fontSize="13" fontWeight="800" fill="#6C19E5">T</text>
          </g>
        )}

        {spec.shapeType === 'titration' && (
          <g data-testid="ai-diagram-titration">
            {/* Retort stand & base */}
            <line x1="90" y1="20" x2="90" y2="168" stroke="#260559" strokeWidth="4" />
            <rect x="64" y="164" width="160" height="8" rx="3" fill="#260559" />
            <line x1="90" y1="54" x2="152" y2="54" stroke="#5A467A" strokeWidth="3.2" />
            {/* Burette */}
            <rect x="150" y="18" width="18" height="86" rx="2" fill="#EFE6FF" stroke="#6C19E5" strokeWidth="2.2" />
            <rect x="152" y="42" width="14" height="60" fill="rgba(108,25,229,0.28)" />
            <line x1="159" y1="104" x2="159" y2="122" stroke="#6C19E5" strokeWidth="2.2" />
            <circle cx="159" cy="108" r="4" fill="#FF7A00" />
            {/* Conical flask */}
            <polygon points="150,126 168,126 196,162 122,162" fill="#ECFDF5" stroke="#059669" strokeWidth="2.4" strokeLinejoin="round" />
            <text x="178" y="54" fontSize="13" fontWeight="800" fill="#6C19E5">{labels.burette || 'Burette (Acid)'}</text>
            <text x="204" y="150" fontSize="13" fontWeight="800" fill="#059669">{labels.flask || 'Conical Flask'}</text>
            <text x="90" y="14" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">Stand</text>
          </g>
        )}

        {spec.shapeType === 'periodic-trend' && (
          <g>
            <rect x="34" y="30" width="262" height="126" rx="14" fill="#EFE6FF" stroke="#6C19E5" strokeWidth="2.4" />
            <line x1="60" y1="68" x2="266" y2="68" stroke="#6C19E5" strokeWidth="3" />
            <polygon points="266,68 254,62 254,74" fill="#6C19E5" />
            <text x="165" y="55" textAnchor="middle" fontSize="13" fontWeight="800" fill="#260559">
              {labels.across || 'Across Period → Radius Decreases'}
            </text>
            <line x1="74" y1="84" x2="74" y2="142" stroke="#FF7A00" strokeWidth="3" />
            <polygon points="74,142 68,131 80,131" fill="#FF7A00" />
            <text x="90" y="118" fontSize="13" fontWeight="800" fill="#C2410C">
              {labels.down || 'Down Group ↓ Radius Increases'}
            </text>
          </g>
        )}

        {spec.shapeType === 'wave' && (
          <g>
            <line x1="30" y1="92" x2="296" y2="92" stroke="#4A356E" strokeWidth="2" />
            <path
              d="M 40 92 Q 70 22 100 92 T 160 92 T 220 92 T 280 92"
              fill="none"
              stroke="#6C19E5"
              strokeWidth="3.2"
            />
            <line x1="70" y1="57" x2="190" y2="57" stroke="#FF7A00" strokeWidth="2" strokeDasharray="4 3" />
            <text x="130" y="46" textAnchor="middle" fontSize="13" fontWeight="800" fill="#C2410C">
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

export function parseAiIllustrationFence(rawBody: string): AiIllustrationSpec | null {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const prompt = String(parsed.prompt || parsed.description || '').trim();
      const title = String(parsed.title || 'Study Illustration').trim();
      if (!prompt && !parsed.imageUrl) return null;
      return {
        title,
        prompt: prompt || title,
        ...(typeof parsed.subject === 'string' ? { subject: parsed.subject } : {}),
        ...(typeof parsed.caption === 'string' ? { caption: parsed.caption } : {}),
        ...(typeof parsed.imageUrl === 'string' ? { imageUrl: parsed.imageUrl } : {}),
        aspectRatio:
          parsed.aspectRatio === '1:1' ||
          parsed.aspectRatio === '4:3' ||
          parsed.aspectRatio === '16:9' ||
          parsed.aspectRatio === '3:4'
            ? parsed.aspectRatio
            : '4:3',
      };
    } catch {
      // fall through
    }
  }

  let title = 'Study Illustration';
  let prompt = '';
  let subject: string | undefined;
  let caption: string | undefined;
  let aspectRatio: AiIllustrationSpec['aspectRatio'] = '4:3';
  const freeLines: string[] = [];

  for (const rawLine of trimmed.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const kv = line.match(/^(title|prompt|subject|caption|aspectRatio|aspect)\s*:\s*(.+)$/i);
    if (!kv) {
      freeLines.push(line);
      continue;
    }
    const key = kv[1].toLowerCase();
    const val = kv[2].trim();
    if (key === 'title') title = val;
    else if (key === 'prompt') prompt = val;
    else if (key === 'subject') subject = val;
    else if (key === 'caption') caption = val;
    else if (val === '1:1' || val === '4:3' || val === '16:9' || val === '3:4') {
      aspectRatio = val;
    }
  }

  if (!prompt) prompt = freeLines.join(' ').trim() || title;
  return { title, prompt, ...(subject ? { subject } : {}), ...(caption ? { caption } : {}), aspectRatio };
}

export function AiIllustrationView({ spec }: { spec: AiIllustrationSpec }) {
  const [imgUrl, setImgUrl] = useState<string | null>(spec.imageUrl || null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState(false);

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    const res = await requestStudyIllustration({
      title: spec.title,
      prompt: spec.prompt,
      subject: spec.subject,
      aspectRatio: spec.aspectRatio || '4:3',
    });
    setLoading(false);
    if (res.ok && res.imageDataUrl) {
      setImgUrl(res.imageDataUrl);
    } else {
      setError(res.error || 'Could not generate illustration right now.');
    }
  };

  return (
    <div
      data-testid="ai-study-illustration"
      className="my-3 rounded-[18px] bg-[#FAF7FF] border-2 border-[#E2D4FA] p-4 flex flex-col items-center gap-2.5"
    >
      <div className="flex items-center gap-2 text-[14.5px] font-extrabold text-[#260559] text-center">
        <ImageIcon size={16} className="text-[#6C19E5] shrink-0" />
        <span>{spec.title}</span>
      </div>

      {imgUrl ? (
        <>
          <button
            type="button"
            onClick={() => setZoomed(true)}
            className="group relative rounded-[14px] bg-white p-2 border border-[#DFCFFA] cursor-zoom-in max-w-full"
            aria-label={`Zoom illustration: ${spec.title}`}
          >
            <img
              src={imgUrl}
              alt={spec.title}
              className="max-h-[290px] w-auto object-contain rounded-[10px]"
            />
            <span className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F3ECFF] text-[#6C19E5] text-[12px] font-extrabold">
              <Maximize2 size={11} />
              <span>Tap to zoom</span>
            </span>
          </button>
          {zoomed && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex flex-col items-center justify-center p-4"
              onClick={() => setZoomed(false)}
            >
              <button
                type="button"
                onClick={() => setZoomed(false)}
                className="self-end mb-3 px-3.5 py-2 rounded-full bg-white text-[#260559] font-extrabold text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <X size={16} />
                <span>Close</span>
              </button>
              <img
                src={imgUrl}
                alt={spec.title}
                onClick={(e) => e.stopPropagation()}
                className="max-w-[94vw] max-h-[80dvh] object-contain rounded-[16px] bg-white p-2"
              />
            </div>
          )}
        </>
      ) : (
        <div className="w-full max-w-[440px] flex flex-col items-center gap-2 text-center">
          <p className="text-[14px] font-medium text-[#5A467A] leading-snug">{spec.prompt}</p>
          <button
            type="button"
            disabled={loading}
            onClick={handleGenerate}
            className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-[12px] bg-[#6C19E5] text-[#FFE824] font-extrabold text-[13.5px] cursor-pointer disabled:opacity-60"
          >
            {loading ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
            <span>{loading ? 'Generating Illustration…' : 'Generate Illustration'}</span>
          </button>
          {error && (
            <p className="text-[13px] font-bold text-[#B91C1C] mt-1">{error}</p>
          )}
        </div>
      )}

      {spec.caption && (
        <div className="text-[13px] font-bold text-[#5A467A] text-center">
          <MathText text={spec.caption} />
        </div>
      )}
    </div>
  );
}

type SegmentBlock =
  | { kind: 'prose'; content: string }
  | { kind: 'math'; content: string }
  | { kind: 'table'; table: QuestionTablePayload }
  | { kind: 'chart'; chart: QuestionChartPayload }
  | { kind: 'diagram'; diagram: AiDiagramSpec }
  | { kind: 'illustration'; illustration: AiIllustrationSpec };

/**
 * Splits raw SABI AI markdown into structured visual blocks (`table`, LaTeX `\begin{tabular}`/`\begin{array}`,
 * `chart`/`pie`/`bar`/`line`/`histogram`/`ogive`/`scatter`/`graph`/`number-line`, `diagram`/`shape`/`svg`,
 * `illustration`, raw inline `<svg>...</svg>`, or multi-line `$$...$$`/`\\[...\\]`/```math blocks)
 * and rich prose blocks so every explanation and calculus derivation renders in full visual detail.
 */
export function tokenizeRichBlocks(inputText: string): SegmentBlock[] {
  const segments: SegmentBlock[] = [];
  if (!inputText) return segments;
  const rawText = repairBrokenLatexAndDelimiters(String(inputText).replace(/\r\n/g, '\n'));

  const pushProseSlice = (start: number, end: number) => {
    if (end <= start) return;
    const text = rawText.slice(start, end).trim();
    if (!text) return;
    const prev = segments[segments.length - 1];
    if (prev && prev.kind === 'prose') {
      prev.content = `${prev.content}\n\n${text}`;
    } else {
      segments.push({ kind: 'prose', content: text });
    }
  };

  const hasBlankParagraphBreak = (str: string, pos: number): number | null => {
    if (str[pos] !== '\n') return null;
    let k = pos + 1;
    while (k < str.length && (str[k] === ' ' || str[k] === '\t' || str[k] === '\r')) {
      k += 1;
    }
    if (str[k] === '\n') return k;
    return null;
  };

  const richFenceRegex =
    /^```(table|chart|pie|bar|line|graph|histogram|ogive|scatter|number-line|diagram|shape|svg|illustration|math|latex)[ \t]*\r?\n([\s\S]*?)```/i;
  const genericFenceRegex = /^```[^\n]*\r?\n[\s\S]*?```/;
  const svgRegex = /^<svg\b[\s\S]*?<\/svg>/i;
  const latexTabularRegex = /^\\begin\{(tabular|array)\}(?:\[[^\]]*\])?\{[^}]*\}[\s\S]*?\\end\{\1\}/;

  let proseStart = 0;
  let i = 0;

  while (i < rawText.length) {
    // 1. Fenced visual/math blocks and regular code fences
    if (rawText[i] === '`' && rawText.startsWith('```', i)) {
      const slice = rawText.slice(i);
      const richMatch = slice.match(richFenceRegex);
      if (richMatch) {
        pushProseSlice(proseStart, i);
        const fenceKind = richMatch[1].toLowerCase();
        const fenceBody = richMatch[2];

        if (fenceKind === 'math' || fenceKind === 'latex') {
          const cleanedMath = fenceBody.trim().replace(/^\$\$|\$\$$/g, '').trim();
          if (cleanedMath) {
            segments.push({ kind: 'math', content: cleanedMath });
          }
        } else if (fenceKind === 'table') {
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
          fenceKind === 'graph' ||
          fenceKind === 'histogram' ||
          fenceKind === 'ogive' ||
          fenceKind === 'scatter' ||
          fenceKind === 'number-line'
        ) {
          const chart = parseAiChartFence(fenceBody, fenceKind as AiChartFenceHint);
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
        } else if (fenceKind === 'illustration') {
          const illustration = parseAiIllustrationFence(fenceBody);
          if (illustration) {
            segments.push({ kind: 'illustration', illustration });
          } else {
            segments.push({ kind: 'prose', content: fenceBody });
          }
        }

        i += richMatch[0].length;
        proseStart = i;
        continue;
      }

      const codeMatch = slice.match(genericFenceRegex);
      if (codeMatch) {
        i += codeMatch[0].length;
        continue;
      }
    }

    // 1b. Standalone LaTeX \begin{tabular}...\end{tabular} or \begin{array}...\end{array}
    if (rawText[i] === '\\' && (rawText.startsWith('\\begin{tabular}', i) || rawText.startsWith('\\begin{array}', i))) {
      const tabMatch = rawText.slice(i).match(latexTabularRegex);
      if (tabMatch) {
        const table = parseLatexTabularBlock(tabMatch[0]);
        if (table) {
          pushProseSlice(proseStart, i);
          segments.push({ kind: 'table', table });
          i += tabMatch[0].length;
          proseStart = i;
          continue;
        }
      }
    }

    // 2. Inline <svg>...</svg>
    if (rawText[i] === '<' && (rawText[i + 1] === 's' || rawText[i + 1] === 'S')) {
      const svgMatch = rawText.slice(i).match(svgRegex);
      if (svgMatch) {
        pushProseSlice(proseStart, i);
        segments.push({
          kind: 'diagram',
          diagram: {
            shapeType: 'custom-svg',
            svg: svgMatch[0].trim(),
          },
        });
        i += svgMatch[0].length;
        proseStart = i;
        continue;
      }
    }

    // 3. Escaped dollar `\$`
    if (rawText[i] === '\\' && rawText[i + 1] === '$') {
      i += 2;
      continue;
    }

    // 4. Balanced display math `$$...$$`: consume both delimiters so a closing `$$` is never re-parsed as an opening `$$`
    if (rawText[i] === '$' && rawText[i + 1] === '$') {
      let closeIdx = -1;
      let scan = i + 2;
      while (scan < rawText.length - 1) {
        if (rawText[scan] === '\\' && rawText[scan + 1] === '$') {
          scan += 2;
          continue;
        }
        if (hasBlankParagraphBreak(rawText, scan) !== null) {
          break;
        }
        if (rawText[scan] === '$') {
          if (rawText[scan + 1] === '$') {
            closeIdx = scan;
          }
          // Stop on either matching `$$` or a bare single `$` inside candidate block
          break;
        }
        scan += 1;
      }

      if (closeIdx > i + 2) {
        const body = rawText.slice(i + 2, closeIdx);
        if (body.includes('\n') && body.trim().length > 0) {
          pushProseSlice(proseStart, i);
          segments.push({ kind: 'math', content: body.trim() });
          i = closeIdx + 2;
          proseStart = i;
          continue;
        }
        // Single-line `$$...$$`: keep in prose and jump past closing `$$`
        i = closeIdx + 2;
        continue;
      }

      i += 2;
      continue;
    }

    // 5. Balanced inline math `$...$`: consume both delimiters so its closing `$` cannot invert downstream parity
    if (rawText[i] === '$') {
      let closeIdx = -1;
      const maxEnd = Math.min(rawText.length, i + 1200);
      let scan = i + 1;
      while (scan < maxEnd) {
        if (rawText[scan] === '\\' && rawText[scan + 1] === '$') {
          scan += 2;
          continue;
        }
        if (rawText[scan] === '\n' || hasBlankParagraphBreak(rawText, scan) !== null) {
          break;
        }
        if (rawText[scan] === '$') {
          if (scan > i + 1) {
            closeIdx = scan;
          }
          break;
        }
        scan += 1;
      }

      if (closeIdx > i + 1) {
        const inner = rawText.slice(i + 1, closeIdx);
        if (!isCurrencyLikeDollarSpan(inner)) {
          i = closeIdx + 1;
          continue;
        }
      }

      i += 1;
      continue;
    }

    // 6. Balanced `\[...\]` display math (multi-line extracted, single-line kept in prose)
    if (rawText[i] === '\\' && rawText[i + 1] === '[') {
      let closeIdx = -1;
      let scan = i + 2;
      while (scan < rawText.length - 1) {
        if (hasBlankParagraphBreak(rawText, scan) !== null) {
          break;
        }
        if (rawText[scan] === '\\' && rawText[scan + 1] === '[') {
          break;
        }
        if (rawText[scan] === '\\' && rawText[scan + 1] === ']') {
          closeIdx = scan;
          break;
        }
        scan += 1;
      }

      if (closeIdx > i + 2) {
        const body = rawText.slice(i + 2, closeIdx);
        if (body.includes('\n') && body.trim().length > 0) {
          pushProseSlice(proseStart, i);
          segments.push({ kind: 'math', content: body.trim() });
          i = closeIdx + 2;
          proseStart = i;
          continue;
        }
        i = closeIdx + 2;
        continue;
      }

      i += 2;
      continue;
    }

    i += 1;
  }

  pushProseSlice(proseStart, rawText.length);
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
  className = 'sabi-ai-prose space-y-3.5 text-[17px] sm:text-[18px] font-medium leading-[1.74] text-[#260559] break-words',
  bulletClassName = 'bg-[#6C19E5]',
  headingClassName = 'text-[19px] sm:text-[21px] font-extrabold text-[#260559] pt-1.5 leading-snug tracking-[-0.01em]',
}: AiRichTextProps) {
  const normalized = normalizeAlocMathAndMarkup(
    String(text || '').replace(/\r\n/g, '\n')
  ).trim();
  if (!normalized) return null;

  const segments = tokenizeRichBlocks(normalized);

  return (
    <div className={className} data-testid="sabi-ai-rich-text">
      {segments.map((segment, segIdx) => {
        if (segment.kind === 'math') {
          const safeMath = segment.content.replace(/(?<!\\)\$/g, '\\$');
          return (
            <div key={`math-${segIdx}`} className="my-2 max-w-full">
              <MathText text={`$$${safeMath}$$`} skipNormalize />
            </div>
          );
        }
        if (segment.kind === 'table') {
          return <QuestionTableView key={`tbl-${segIdx}`} table={segment.table} theme="light" />;
        }
        if (segment.kind === 'chart') {
          return <QuestionChartView key={`cht-${segIdx}`} chart={segment.chart} theme="light" />;
        }
        if (segment.kind === 'diagram') {
          return <AiDiagramView key={`dgm-${segIdx}`} spec={segment.diagram} />;
        }
        if (segment.kind === 'illustration') {
          return <AiIllustrationView key={`ill-${segIdx}`} spec={segment.illustration} />;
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
                const firstTableIdx = lines.findIndex((l) => (l.match(/\|/g) || []).length >= 2);
                const lastTableIdx = lines.reduce(
                  (acc, l, idx) => ((l.match(/\|/g) || []).length >= 2 ? idx : acc),
                  -1
                );
                const beforeLines = lines.slice(0, firstTableIdx);
                const afterLines = lines.slice(lastTableIdx + 1);
                return (
                  <div key={`itbl-${segIdx}-${bIdx}`} className="space-y-2">
                    {beforeLines.map((nl, nlIdx) =>
                      /^#{1,3}\s+/.test(nl) ? (
                        <h4
                          key={`btl-${nlIdx}`}
                          className={headingClassName}
                          style={{ fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif" }}
                        >
                          {renderInlineWithMath(nl.replace(/^#{1,3}\s+/, ''), `btl-${segIdx}-${bIdx}-${nlIdx}`)}
                        </h4>
                      ) : (
                        <p key={`btl-${nlIdx}`}>
                          {renderInlineWithMath(nl, `btl-${segIdx}-${bIdx}-${nlIdx}`)}
                        </p>
                      )
                    )}
                    <QuestionTableView table={inlineTable} theme="light" />
                    {afterLines.map((nl, nlIdx) => (
                      <p key={`atl-${nlIdx}`}>
                        {renderInlineWithMath(nl, `atl-${segIdx}-${bIdx}-${nlIdx}`)}
                      </p>
                    ))}
                  </div>
                );
              }

              // 2. Horizontal Rule (`---` / `***` / `___`)
              if (lines.length === 1 && /^[-*_]{3,}$/.test(lines[0])) {
                return <hr key={`hr-${segIdx}-${bIdx}`} className="border-t border-[#E6DCF8] my-2" />;
              }

              // 3. Single Markdown Heading (`### Step 1`)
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
                    className="rounded-[16px] bg-[#F6F0FF] border-l-[4px] border-[#6C19E5] px-4 py-3.5 text-[16.5px] sm:text-[17.5px] font-semibold text-[#260559] leading-[1.68]"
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
                    if (/^[-*_]{3,}$/.test(line)) {
                      return <hr key={lIdx} className="border-t border-[#E6DCF8] my-2" />;
                    }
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
                          className="rounded-[16px] bg-[#F6F0FF] border-l-[4px] border-[#6C19E5] px-4 py-3.5 text-[16.5px] sm:text-[17.5px] font-semibold text-[#260559] leading-[1.68]"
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
                    if (/^\$\$[\s\S]+\$\$$/.test(line) && !line.slice(2, -2).includes('$$')) {
                      return (
                        <div key={lIdx} className="my-1 max-w-full">
                          {renderInlineWithMath(line, `dm-${segIdx}-${bIdx}-${lIdx}`)}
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
