import type { QuestionChartSeriesPoint } from '../types';

/**
 * Sanitizes inline SVG markup against XSS/script injection and calibrates all
 * `<text>` and `<tspan>` labels to at least 13px so JAMB diagrams remain legible
 * on mobile and tablet screens.
 */
export function sanitizeAndCalibrateInlineSvg(rawSvg: string): string {
  const input = String(rawSvg || '').trim();
  if (!input) return '';

  // 1. Strip dangerous elements & vectors
  let safe = input
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/?>/gi, '')
    .replace(
      /<(?:foreignObject|iframe|object|embed|link|meta)[\s\S]*?>[\s\S]*?<\/(?:foreignObject|iframe|object|embed|link|meta)>/gi,
      ''
    )
    .replace(/<(?:foreignObject|iframe|object|embed|link|meta)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:javascript|vbscript|data:text\/html)\s*:/gi, '');

  // Strip @import or CSS expression() inside <style> blocks or style attributes
  safe = safe.replace(
    /<style[\s\S]*?>([\s\S]*?)<\/style>/gi,
    (_full, cssBody: string) =>
      `<style>${String(cssBody || '')
        .replace(/@import\b[^;]*;?/gi, '')
        .replace(/expression\s*\([^)]*\)/gi, '')
        .replace(/font-size\s*:\s*(\d+(?:\.\d+)?)(px)?/gi, (_m, nStr: string, unit: string) => {
          const n = Number(nStr);
          return `font-size:${Number.isFinite(n) && n < 13 ? 13 : nStr}${unit || 'px'}`;
        })}</style>`
  );

  // 2. Ensure root <svg> has responsive overflow-visible + valid viewBox
  safe = safe.replace(/<svg\b([^>]*)>/i, (_full, rawAttrs: string) => {
    let attrs = rawAttrs || '';
    if (!/\bviewBox\s*=/i.test(attrs)) {
      const widthMatch = attrs.match(/\bwidth\s*=\s*["']\s*(\d+(?:\.\d+)?)/i);
      const heightMatch = attrs.match(/\bheight\s*=\s*["']\s*(\d+(?:\.\d+)?)/i);
      const vbW = widthMatch ? Math.max(120, Math.round(Number(widthMatch[1]))) : 360;
      const vbH = heightMatch ? Math.max(80, Math.round(Number(heightMatch[1]))) : 220;
      attrs += ` viewBox="0 0 ${vbW} ${vbH}"`;
    }
    if (!/\brole\s*=/i.test(attrs)) {
      attrs += ' role="img"';
    }
    if (!/\bpreserveAspectRatio\s*=/i.test(attrs)) {
      attrs += ' preserveAspectRatio="xMidYMid meet"';
    }
    return `<svg${attrs}>`;
  });

  // 3. Enforce >= 13px font size on every <text> and <tspan> element
  safe = safe.replace(/<(text|tspan)\b([^>]*)>/gi, (_full, tag: string, rawAttrs: string) => {
    let attrs = rawAttrs || '';
    let hasFontSize = false;

    attrs = attrs.replace(
      /\bfont-size\s*=\s*(["'])([^"']*)\1/gi,
      (_m, quote: string, val: string) => {
        hasFontSize = true;
        const num = parseFloat(val);
        if (Number.isFinite(num) && num < 13) {
          return `font-size=${quote}13${quote}`;
        }
        return `font-size=${quote}${val}${quote}`;
      }
    );

    attrs = attrs.replace(
      /\bstyle\s*=\s*(["'])([^"']*)\1/gi,
      (_m, quote: string, styleBody: string) => {
        const cleanedStyle = styleBody
          .replace(/expression\s*\([^)]*\)/gi, '')
          .replace(/font-size\s*:\s*(\d+(?:\.\d+)?)(px)?/gi, (_fm, nStr: string, unit: string) => {
            hasFontSize = true;
            const n = Number(nStr);
            const bumped = Number.isFinite(n) && n < 13 ? 13 : nStr;
            return `font-size:${bumped}${unit || 'px'}`;
          });
        return `style=${quote}${cleanedStyle}${quote}`;
      }
    );

    if (!hasFontSize && tag.toLowerCase() === 'text') {
      attrs += ' font-size="13.5"';
    }

    return `<${tag}${attrs}>`;
  });

  return safe;
}

const NUMERIC_AXIS_LABEL_RE =
  /^[₦$]?\s*([+-]?\d+(?:\.\d+)?)\s*(?:s|sec|secs|ms|m|cm|km|mm|kg|g|mol|dm3|%|°|°c|k|n|a|v|w|j|hz|yrs?|days?)?$/i;

export function parseNumericChartAxisValue(label: string): number | null {
  const cleaned = String(label || '').replace(/−/g, '-').trim();
  if (!cleaned) return null;
  const match = cleaned.match(NUMERIC_AXIS_LABEL_RE);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : null;
}

export interface ProportionalChartXResult {
  isNumericAxis: boolean;
  xValues: Array<number | null>;
  positions: number[];
  minX: number;
  maxX: number;
}

/**
 * Computes proportional X coordinates when chart point labels represent numeric quantities
 * (e.g., `0, 2, 5, 10` or `0s, 2s, 4s`), falling back to equal categorical spacing when
 * labels are text categories (e.g., `Rice`, `Beans`, `Tax`).
 */
export function computeProportionalChartXPositions(
  points: Pick<QuestionChartSeriesPoint, 'label'>[],
  plotLeft: number,
  plotWidth: number
): ProportionalChartXResult {
  if (points.length === 0) {
    return { isNumericAxis: false, xValues: [], positions: [], minX: 0, maxX: 0 };
  }
  if (points.length === 1) {
    const parsedSingle = parseNumericChartAxisValue(points[0].label);
    return {
      isNumericAxis: parsedSingle !== null,
      xValues: [parsedSingle],
      positions: [plotLeft + plotWidth / 2],
      minX: parsedSingle ?? 0,
      maxX: parsedSingle ?? 0,
    };
  }

  const parsed = points.map((pt) => parseNumericChartAxisValue(pt.label));
  const allNumeric = parsed.every((v): v is number => v !== null && Number.isFinite(v));

  if (allNumeric) {
    const nums = parsed as number[];
    const minX = Math.min(...nums);
    const maxX = Math.max(...nums);
    const span = maxX - minX;
    if (span > 0) {
      return {
        isNumericAxis: true,
        xValues: nums,
        positions: nums.map((v) => plotLeft + ((v - minX) / span) * plotWidth),
        minX,
        maxX,
      };
    }
  }

  const step = plotWidth / (points.length - 1);
  return {
    isNumericAxis: false,
    xValues: parsed,
    positions: points.map((_, idx) => plotLeft + idx * step),
    minX: 0,
    maxX: points.length - 1,
  };
}

export interface NumberLineEndpoint {
  value: number;
  filled: boolean;
  label?: string;
}

export interface NumberLineSegment {
  from: number | '-inf';
  to: number | '+inf';
  fromInclusive: boolean;
  toInclusive: boolean;
}

export interface ParsedNumberLineSpec {
  minTick: number;
  maxTick: number;
  ticks: number[];
  segments: NumberLineSegment[];
  points: NumberLineEndpoint[];
  expressionLabel: string;
}

function niceTickStep(span: number): number {
  if (span <= 10) return 1;
  if (span <= 20) return 2;
  if (span <= 50) return 5;
  if (span <= 100) return 10;
  if (span <= 250) return 25;
  const pow = Math.pow(10, Math.floor(Math.log10(span / 6)));
  return Math.max(1, Math.round(span / 6 / pow) * pow);
}

/**
 * Dynamically parses JAMB inequality strings (`-2 < x <= 4`, `x > 3`, `x <= -1`, `x = -2, 3`)
 * or explicit chart numeric bounds into proportional ticks, rays, intervals, and open/closed circles.
 */
export function parseNumberLineSpec(input: {
  expression?: string;
  labels?: Record<string, string>;
  points?: Array<{ label: string; value: number }>;
  xMin?: number;
  xMax?: number;
}): ParsedNumberLineSpec {
  const labels = input.labels || {};
  const rawExpr = String(
    input.expression || labels.expression || labels.inequality || labels.range || ''
  )
    .replace(/−/g, '-')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .trim();

  const segments: NumberLineSegment[] = [];
  const points: NumberLineEndpoint[] = [];
  const criticalNumbers: number[] = [];

  // 1. Compound inequality: e.g. -2 < x <= 4 or 5 >= x > -1
  const compoundMatch = rawExpr.match(
    /^\s*(-?\d+(?:\.\d+)?)\s*(<=|<|>=|>)\s*[a-z]\s*(<=|<|>=|>)\s*(-?\d+(?:\.\d+)?)\s*$/i
  );
  if (compoundMatch) {
    const leftVal = Number(compoundMatch[1]);
    const op1 = compoundMatch[2];
    const op2 = compoundMatch[3];
    const rightVal = Number(compoundMatch[4]);

    if (Number.isFinite(leftVal) && Number.isFinite(rightVal)) {
      if (op1.startsWith('>') && op2.startsWith('>')) {
        // e.g., 5 >= x > -1 => -1 < x <= 5
        segments.push({
          from: rightVal,
          to: leftVal,
          fromInclusive: op2 === '>=',
          toInclusive: op1 === '>=',
        });
        points.push({ value: rightVal, filled: op2 === '>=' });
        points.push({ value: leftVal, filled: op1 === '>=' });
      } else {
        const low = Math.min(leftVal, rightVal);
        const high = Math.max(leftVal, rightVal);
        const lowInc = leftVal <= rightVal ? op1 === '<=' : op2 === '>=';
        const highInc = leftVal <= rightVal ? op2 === '<=' : op1 === '>=';
        segments.push({ from: low, to: high, fromInclusive: lowInc, toInclusive: highInc });
        points.push({ value: low, filled: lowInc });
        points.push({ value: high, filled: highInc });
      }
      criticalNumbers.push(leftVal, rightVal);
    }
  } else {
    // 2. Single-sided inequality: x > 3, x <= -2, 3 < x
    const varLeftMatch = rawExpr.match(/^\s*[a-z]\s*(<=|<|>=|>)\s*(-?\d+(?:\.\d+)?)\s*$/i);
    const varRightMatch = rawExpr.match(/^\s*(-?\d+(?:\.\d+)?)\s*(<=|<|>=|>)\s*[a-z]\s*$/i);
    if (varLeftMatch) {
      const op = varLeftMatch[1];
      const val = Number(varLeftMatch[2]);
      if (Number.isFinite(val)) {
        const inclusive = op === '>=' || op === '<=';
        if (op.startsWith('>')) {
          segments.push({ from: val, to: '+inf', fromInclusive: inclusive, toInclusive: false });
        } else {
          segments.push({ from: '-inf', to: val, fromInclusive: false, toInclusive: inclusive });
        }
        points.push({ value: val, filled: inclusive });
        criticalNumbers.push(val);
      }
    } else if (varRightMatch) {
      const val = Number(varRightMatch[1]);
      const op = varRightMatch[2];
      if (Number.isFinite(val)) {
        const inclusive = op === '<=' || op === '>=';
        if (op.startsWith('<')) {
          segments.push({ from: val, to: '+inf', fromInclusive: inclusive, toInclusive: false });
        } else {
          segments.push({ from: '-inf', to: val, fromInclusive: false, toInclusive: inclusive });
        }
        points.push({ value: val, filled: inclusive });
        criticalNumbers.push(val);
      }
    }
  }

  // 3. Explicit numeric points (e.g. from chart data or labels.points or `x = -2, 3`)
  if (Array.isArray(input.points) && input.points.length > 0 && segments.length === 0) {
    for (const pt of input.points) {
      const numFromValue = Number(pt.value);
      const numFromLabel = parseNumericChartAxisValue(pt.label);
      const val = Number.isFinite(numFromLabel ?? NaN) ? (numFromLabel as number) : numFromValue;
      if (Number.isFinite(val)) {
        points.push({ value: val, filled: true, label: pt.label });
        criticalNumbers.push(val);
      }
    }
  }

  if (segments.length === 0 && points.length === 0) {
    const rawPts = labels.points || rawExpr.replace(/^[a-z]\s*=\s*/i, '');
    const nums = rawPts.match(/-?\d+(?:\.\d+)?/g);
    if (nums && nums.length > 0) {
      for (const nStr of nums.slice(0, 6)) {
        const val = Number(nStr);
        if (Number.isFinite(val)) {
          points.push({ value: val, filled: true });
          criticalNumbers.push(val);
        }
      }
    }
  }

  // Fallback default if nothing could be parsed
  if (segments.length === 0 && points.length === 0) {
    segments.push({ from: -2, to: 4, fromInclusive: false, toInclusive: true });
    points.push({ value: -2, filled: false });
    points.push({ value: 4, filled: true });
    criticalNumbers.push(-2, 4);
  }

  const explicitMin = Number(input.xMin ?? labels.xmin ?? labels.min);
  const explicitMax = Number(input.xMax ?? labels.xmax ?? labels.max);

  let rawMin = Number.isFinite(explicitMin)
    ? explicitMin
    : Math.min(...criticalNumbers, 0);
  let rawMax = Number.isFinite(explicitMax)
    ? explicitMax
    : Math.max(...criticalNumbers, 0);

  if (rawMax - rawMin < 4) {
    rawMin -= 2;
    rawMax += 2;
  }

  const step = niceTickStep(rawMax - rawMin);
  const minTick = Number.isFinite(explicitMin)
    ? explicitMin
    : Math.floor((rawMin - step) / step) * step;
  const maxTick = Number.isFinite(explicitMax)
    ? explicitMax
    : Math.ceil((rawMax + step) / step) * step;

  const ticks: number[] = [];
  for (let v = minTick; v <= maxTick + step * 0.001; v += step) {
    const rounded = Math.round(v * 100) / 100;
    ticks.push(rounded);
    if (ticks.length >= 15) break;
  }

  return {
    minTick,
    maxTick: Math.max(maxTick, minTick + step),
    ticks,
    segments,
    points,
    expressionLabel: rawExpr || labels.title || 'Number Line',
  };
}
