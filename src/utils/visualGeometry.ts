import type { QuestionChartSeriesPoint, QuestionTablePayload } from '../types';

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

// ============================================================================
// Stage A6 — Zero-eval Safe Math Expression Engine, Graph Analysis & LaTeX Tables
// ============================================================================

type ExprToken =
  | { type: 'num'; value: number }
  | { type: 'id'; value: string }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'pipe' }
  | { type: 'comma' };

const ALLOWED_FUNCTIONS = new Set([
  'sin',
  'cos',
  'tan',
  'csc',
  'cosec',
  'sec',
  'cot',
  'asin',
  'arcsin',
  'acos',
  'arccos',
  'atan',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
  'exp',
  'ln',
  'log',
  'log10',
  'log2',
  'sqrt',
  'cbrt',
  'abs',
  'floor',
  'ceil',
  'round',
  'sign',
]);

const ALLOWED_CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
};

function sanitizeLatexExpressionForParser(raw: string): string {
  let s = String(raw || '')
    .trim()
    .replace(/^\s*(?:y|y\d|f\(x\)|g\(x\)|h\(x\))\s*=\s*/i, '')
    .replace(/^\$+|\$+$/g, '')
    .replace(/\\left\s*([()[\]{}|])/g, '$1')
    .replace(/\\right\s*([()[\]{}|])/g, '$1')
    .replace(/\\cdot|\\times|×|·/g, '*')
    .replace(/\\div|÷/g, '/')
    .replace(/−|–/g, '-')
    .replace(/π/g, 'pi')
    .replace(/\\pi\b/g, 'pi')
    .replace(/\\(sin|cos|tan|csc|sec|cot|arcsin|arccos|arctan|sinh|cosh|tanh|exp|ln|log|sqrt|abs)\b/g, '$1')
    .replace(/\*\*/g, '^')
    .replace(/\\(?:d|t)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '(($1)/($2))')
    .replace(/\\sqrt\s*\{([^{}]+)\}/g, 'sqrt($1)')
    .replace(/\^\{([^{}]+)\}/g, '^($1)')
    .replace(/\{([^{}]+)\}/g, '($1)')
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .replace(/\s+/g, '');

  // Support simple nested \frac after first pass
  for (let pass = 0; pass < 2; pass += 1) {
    s = s.replace(/\\(?:d|t)?frac\s*\(([^()]+)\)\s*\(([^()]+)\)/g, '(($1)/($2))');
  }
  return s.toLowerCase();
}

function tokenizeMathExpression(expr: string): ExprToken[] | null {
  const tokens: ExprToken[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (ch === ' ' || ch === '\t') {
      i += 1;
      continue;
    }

    if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < expr.length && expr[i + 1] >= '0' && expr[i + 1] <= '9')) {
      let numStr = '';
      let seenDot = false;
      while (i < expr.length && ((expr[i] >= '0' && expr[i] <= '9') || (expr[i] === '.' && !seenDot))) {
        if (expr[i] === '.') seenDot = true;
        numStr += expr[i];
        i += 1;
      }
      const value = Number(numStr);
      if (!Number.isFinite(value)) return null;
      tokens.push({ type: 'num', value });
      continue;
    }

    if (ch >= 'a' && ch <= 'z') {
      let id = '';
      while (i < expr.length && ((expr[i] >= 'a' && expr[i] <= 'z') || (expr[i] >= '0' && expr[i] <= '9'))) {
        id += expr[i];
        i += 1;
      }
      // Handle compact implicit expressions like `2sin(x)` or `log10(x)` or `sinx` or `cos2x`
      if (id === 'x' || ALLOWED_CONSTANTS[id] !== undefined || ALLOWED_FUNCTIONS.has(id)) {
        tokens.push({ type: 'id', value: id });
      } else {
        // Attempt clean split like `sinx` -> `sin`, `x`, or `ex` -> `e`, `x`
        const fnPrefix = ['arcsin', 'arccos', 'arctan', 'cosec', 'log10', 'log2', 'sinh', 'cosh', 'tanh', 'sqrt', 'cbrt', 'ceil', 'floor', 'round', 'sign', 'sin', 'cos', 'tan', 'csc', 'sec', 'cot', 'exp', 'abs', 'log', 'ln'].find(
          (fn) => id.startsWith(fn) && id.length > fn.length
        );
        if (fnPrefix) {
          tokens.push({ type: 'id', value: fnPrefix });
          const rest = id.slice(fnPrefix.length);
          if (rest === 'x' || rest === 'pi' || rest === 'e') {
            tokens.push({ type: 'id', value: rest });
          } else {
            return null;
          }
        } else if (id === 'xy' || id === 'px') {
          return null;
        } else {
          // Strict security rejection for unknown identifiers (process, alert, window, eval, etc.)
          return null;
        }
      }
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    if (ch === '|') {
      tokens.push({ type: 'pipe' });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i += 1;
      continue;
    }
    return null;
  }

  return tokens.length > 0 ? tokens : null;
}

function insertImplicitMultiplication(rawTokens: ExprToken[]): ExprToken[] {
  const out: ExprToken[] = [];
  const isValueEnd = (t: ExprToken) =>
    t.type === 'num' ||
    t.type === 'rparen' ||
    (t.type === 'id' && !ALLOWED_FUNCTIONS.has(t.value));
  const isValueStart = (t: ExprToken) =>
    t.type === 'num' || t.type === 'lparen' || t.type === 'id';

  for (let i = 0; i < rawTokens.length; i += 1) {
    const cur = rawTokens[i];
    if (out.length > 0) {
      const prev = out[out.length - 1];
      if (isValueEnd(prev) && isValueStart(cur)) {
        out.push({ type: 'op', value: '*' });
      }
    }
    out.push(cur);
  }
  return out;
}

function evaluateSingleTokenizedExpr(rawExpr: string, x: number): number | null {
  const cleaned = sanitizeLatexExpressionForParser(rawExpr);
  if (!cleaned) return null;
  // Immediate reject for JS property access / unsafe tokens
  if (/[;\\`$@#%&!?~"]|\b(?:process|window|global|document|eval|function|alert|constructor|prototype|__proto__|import|require|fetch)\b/.test(cleaned)) {
    return null;
  }

  const rawTokens = tokenizeMathExpression(cleaned);
  if (!rawTokens) return null;
  const tokens = insertImplicitMultiplication(rawTokens);

  let pos = 0;
  let pipeDepth = 0;
  let failed = false;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const applyFunc = (fn: string, arg: number): number | null => {
    switch (fn) {
      case 'sin': return Math.sin(arg);
      case 'cos': return Math.cos(arg);
      case 'tan': {
        if (Math.abs(Math.cos(arg)) < 1e-6) return null;
        return Math.tan(arg);
      }
      case 'csc':
      case 'cosec': {
        const s = Math.sin(arg);
        return Math.abs(s) < 1e-6 ? null : 1 / s;
      }
      case 'sec': {
        const c = Math.cos(arg);
        return Math.abs(c) < 1e-6 ? null : 1 / c;
      }
      case 'cot': {
        const s = Math.sin(arg);
        return Math.abs(s) < 1e-6 ? null : Math.cos(arg) / s;
      }
      case 'asin':
      case 'arcsin': return arg < -1 || arg > 1 ? null : Math.asin(arg);
      case 'acos':
      case 'arccos': return arg < -1 || arg > 1 ? null : Math.acos(arg);
      case 'atan':
      case 'arctan': return Math.atan(arg);
      case 'sinh': return Math.sinh(arg);
      case 'cosh': return Math.cosh(arg);
      case 'tanh': return Math.tanh(arg);
      case 'exp': return Math.exp(arg);
      case 'ln': return arg <= 0 ? null : Math.log(arg);
      case 'log':
      case 'log10': return arg <= 0 ? null : Math.log10(arg);
      case 'log2': return arg <= 0 ? null : Math.log2(arg);
      case 'sqrt': return arg < 0 ? null : Math.sqrt(arg);
      case 'cbrt': return Math.cbrt(arg);
      case 'abs': return Math.abs(arg);
      case 'floor': return Math.floor(arg);
      case 'ceil': return Math.ceil(arg);
      case 'round': return Math.round(arg);
      case 'sign': return Math.sign(arg);
      default: return null;
    }
  };

  const parseExpression = (): number => {
    let val = parseTerm();
    while (!failed) {
      const tok = peek();
      if (tok && tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        consume();
        const rhs = parseTerm();
        val = tok.value === '+' ? val + rhs : val - rhs;
      } else {
        break;
      }
    }
    return val;
  };

  const parseTerm = (): number => {
    let val = parsePower();
    while (!failed) {
      const tok = peek();
      if (tok && tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        consume();
        const rhs = parsePower();
        if (tok.value === '/') {
          if (Math.abs(rhs) < 1e-9) {
            failed = true;
            return NaN;
          }
          val /= rhs;
        } else {
          val *= rhs;
        }
      } else {
        break;
      }
    }
    return val;
  };

  const parsePower = (): number => {
    const tok = peek();
    if (tok && tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      consume();
      const operand = parsePower();
      return tok.value === '-' ? -operand : operand;
    }
    let base = parsePrimary();
    const next = peek();
    if (!failed && next && next.type === 'op' && next.value === '^') {
      consume();
      const exp = parsePower();
      const res = Math.pow(base, exp);
      if (!Number.isFinite(res)) {
        failed = true;
        return NaN;
      }
      base = res;
    }
    return base;
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) {
      failed = true;
      return NaN;
    }

    if (tok.type === 'num') {
      consume();
      return tok.value;
    }

    if (tok.type === 'lparen') {
      consume();
      const val = parseExpression();
      const close = consume();
      if (!close || close.type !== 'rparen') {
        failed = true;
        return NaN;
      }
      return val;
    }

    if (tok.type === 'pipe') {
      consume();
      pipeDepth += 1;
      const val = parseExpression();
      pipeDepth -= 1;
      const close = consume();
      if (!close || close.type !== 'pipe') {
        failed = true;
        return NaN;
      }
      return Math.abs(val);
    }

    if (tok.type === 'id') {
      consume();
      if (tok.value === 'x') return x;
      if (ALLOWED_CONSTANTS[tok.value] !== undefined) return ALLOWED_CONSTANTS[tok.value];
      if (ALLOWED_FUNCTIONS.has(tok.value)) {
        let argVal: number;
        if (peek()?.type === 'lparen') {
          consume();
          argVal = parseExpression();
          const close = consume();
          if (!close || close.type !== 'rparen') {
            failed = true;
            return NaN;
          }
        } else {
          // Support shorthand like `sin x` or `sin 2x`
          argVal = parsePower();
        }
        const res = applyFunc(tok.value, argVal);
        if (res === null || !Number.isFinite(res)) {
          failed = true;
          return NaN;
        }
        return res;
      }
    }

    failed = true;
    return NaN;
  };

  const result = parseExpression();
  if (failed || pos !== tokens.length || pipeDepth !== 0 || !Number.isFinite(result)) {
    return null;
  }
  return result;
}

function evaluateCondition(rawCond: string, x: number): boolean | null {
  const c = rawCond.replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/−/g, '-').trim();
  if (!c || /^(?:otherwise|else|default)$/i.test(c)) return true;

  // Compound condition: `-2 < x <= 3`
  const comp = c.match(/^(.+?)\s*(<=|<|>=|>)\s*x\s*(<=|<|>=|>)\s*(.+)$/i);
  if (comp) {
    const left = evaluateSingleTokenizedExpr(comp[1], x);
    const right = evaluateSingleTokenizedExpr(comp[4], x);
    if (left === null || right === null) return null;
    const ok1 =
      comp[2] === '<=' ? left <= x : comp[2] === '<' ? left < x : comp[2] === '>=' ? left >= x : left > x;
    const ok2 =
      comp[3] === '<=' ? x <= right : comp[3] === '<' ? x < right : comp[3] === '>=' ? x >= right : x > right;
    return ok1 && ok2;
  }

  const single = c.match(/^x\s*(<=|<|>=|>|=|==)\s*(.+)$/i);
  if (single) {
    const rhs = evaluateSingleTokenizedExpr(single[2], x);
    if (rhs === null) return null;
    switch (single[1]) {
      case '<=': return x <= rhs;
      case '<': return x < rhs;
      case '>=': return x >= rhs;
      case '>': return x > rhs;
      case '=':
      case '==': return Math.abs(x - rhs) < 1e-6;
      default: return false;
    }
  }

  return null;
}

/**
 * Evaluates a mathematical expression safely with zero `eval()` or `Function()`.
 * Supports polynomials, rationals, trig/inverse trig, `exp`/`ln`/`log10`/`log2`, `sqrt`/`cbrt`,
 * `abs` / `|x|`, constants `pi`/`e`, and piecewise definitions (`x^2 if x < 0; 2x+1 if x >= 0`).
 */
export function evaluateSafeMathExpression(rawExpr: string, x: number): number | null {
  const trimmed = String(rawExpr || '').trim();
  if (!trimmed || !Number.isFinite(x)) return null;

  // Piecewise support: `{ expr1 : cond1 ; expr2 : cond2 }` or `expr1 if cond1; expr2 if cond2`
  if (trimmed.includes(';')) {
    const body = trimmed.replace(/^\s*(?:y|f\(x\))\s*=\s*/i, '').replace(/^\{\s*|\s*\}$/g, '');
    const branches = body.split(';').map((b) => b.trim()).filter(Boolean);
    for (const branch of branches) {
      const ifMatch = branch.match(/^(.+?)\s+(?:if|for|when)\s+(.+)$/i);
      const colonMatch = !ifMatch ? branch.match(/^(.+?)\s*:\s*(.+)$/) : null;
      const commaMatch =
        !ifMatch && !colonMatch
          ? branch.match(/^(.+?),\s*((?:otherwise|else|default)|(?:[-\d.]+\s*(?:<=|<|>=|>)\s*)?x\s*(?:<=|<|>=|>|=).+)$/i)
          : null;
      const m = ifMatch || colonMatch || commaMatch;
      if (m) {
        const condOk = evaluateCondition(m[2], x);
        if (condOk) {
          return evaluateSingleTokenizedExpr(m[1], x);
        }
      }
    }
    return null;
  }

  return evaluateSingleTokenizedExpr(trimmed, x);
}

/** Computes clean rounded numeric tick marks across `[min, max]`. */
export function computeNiceTicks(min: number, max: number, targetCount = 5): number[] {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) return [min];
  const rawStep = span / Math.max(2, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const niceNorm = norm <= 1.2 ? 1 : norm <= 2.5 ? 2 : norm <= 6 ? 5 : 10;
  const step = niceNorm * mag;

  const first = Math.ceil(min / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = first; v <= max + step * 1e-6; v += step) {
    const rounded = Math.abs(v) < step * 1e-6 ? 0 : Math.round(v * 1000) / 1000;
    ticks.push(rounded);
    if (ticks.length >= 12) break;
  }
  return ticks.length > 0 ? ticks : [Math.round(min * 100) / 100, Math.round(max * 100) / 100];
}

function refineBisection(fn: (x: number) => number | null, a: number, b: number): number | null {
  let lo = a;
  let hi = b;
  let fLo = fn(lo);
  let fHi = fn(hi);
  if (fLo === null || fHi === null) return null;
  if (Math.abs(fLo) < 1e-8) return lo;
  if (Math.abs(fHi) < 1e-8) return hi;
  if (fLo * fHi > 0) return null;

  for (let i = 0; i < 28; i += 1) {
    const mid = (lo + hi) / 2;
    const fMid = fn(mid);
    if (fMid === null) return null;
    if (Math.abs(fMid) < 1e-7) return mid;
    if (fLo * fMid <= 0) {
      hi = mid;
      fHi = fMid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  const finalX = (lo + hi) / 2;
  const finalVal = fn(finalX);
  return finalVal !== null && Math.abs(finalVal) < 0.25 ? finalX : null;
}

export function findCurveRoots(expr: string, xmin: number, xmax: number, steps = 120): number[] {
  const roots: number[] = [];
  const fn = (x: number) => evaluateSafeMathExpression(expr, x);
  const dx = (xmax - xmin) / steps;
  let prevX = xmin;
  let prevY = fn(prevX);

  for (let i = 1; i <= steps; i += 1) {
    const x = xmin + i * dx;
    const y = fn(x);
    if (prevY !== null && y !== null && Math.abs(prevY) < 1e3 && Math.abs(y) < 1e3) {
      if (Math.abs(prevY) < 1e-6) {
        if (!roots.some((r) => Math.abs(r - prevX) < dx * 0.6)) roots.push(prevX);
      } else if (prevY * y < 0 && Math.abs(y - prevY) < 50 * Math.max(1, Math.abs(xmax - xmin))) {
        const root = refineBisection(fn, prevX, x);
        if (root !== null && !roots.some((r) => Math.abs(r - root) < dx * 0.6)) {
          roots.push(root);
        }
      }
    }
    prevX = x;
    prevY = y;
  }
  return roots.slice(0, 6).map((r) => Math.round(r * 100) / 100);
}

export function findCurveTurningPoints(
  expr: string,
  xmin: number,
  xmax: number,
  steps = 120
): Array<{ x: number; y: number; kind: 'max' | 'min' }> {
  const pts: Array<{ x: number; y: number; kind: 'max' | 'min' }> = [];
  const dx = (xmax - xmin) / steps;
  const values: Array<{ x: number; y: number | null }> = [];
  for (let i = 0; i <= steps; i += 1) {
    const x = xmin + i * dx;
    values.push({ x, y: evaluateSafeMathExpression(expr, x) });
  }
  for (let i = 1; i < steps; i += 1) {
    const a = values[i - 1].y;
    const b = values[i].y;
    const c = values[i + 1].y;
    if (a === null || b === null || c === null) continue;
    if (Math.abs(a) > 1e3 || Math.abs(b) > 1e3 || Math.abs(c) > 1e3) continue;
    if (b < a && b < c) {
      pts.push({
        x: Math.round(values[i].x * 100) / 100,
        y: Math.round(b * 100) / 100,
        kind: 'min',
      });
    } else if (b > a && b > c) {
      pts.push({
        x: Math.round(values[i].x * 100) / 100,
        y: Math.round(b * 100) / 100,
        kind: 'max',
      });
    }
  }
  return pts.slice(0, 4);
}

export function findCurveIntersections(
  expr1: string,
  expr2: string,
  xmin: number,
  xmax: number,
  steps = 140
): Array<{ x: number; y: number }> {
  const diff = (x: number) => {
    const y1 = evaluateSafeMathExpression(expr1, x);
    const y2 = evaluateSafeMathExpression(expr2, x);
    return y1 !== null && y2 !== null ? y1 - y2 : null;
  };
  const out: Array<{ x: number; y: number }> = [];
  const dx = (xmax - xmin) / steps;
  let prevX = xmin;
  let prevD = diff(prevX);

  for (let i = 1; i <= steps; i += 1) {
    const x = xmin + i * dx;
    const d = diff(x);
    if (prevD !== null && Math.abs(prevD) < 1e-6) {
      const iy = evaluateSafeMathExpression(expr1, prevX);
      if (iy !== null && !out.some((p) => Math.abs(p.x - prevX) < dx * 0.8)) {
        out.push({ x: Math.round(prevX * 100) / 100, y: Math.round(iy * 100) / 100 });
      }
    } else if (prevD !== null && d !== null && prevD * d < 0 && Math.abs(d - prevD) < 100) {
      const ix = refineBisection(diff, prevX, x);
      if (ix !== null) {
        const iy = evaluateSafeMathExpression(expr1, ix);
        if (iy !== null && !out.some((p) => Math.abs(p.x - ix) < dx * 0.8)) {
          out.push({ x: Math.round(ix * 100) / 100, y: Math.round(iy * 100) / 100 });
        }
      }
    }
    prevX = x;
    prevD = d;
  }
  if (prevD !== null && Math.abs(prevD) < 1e-6) {
    const iy = evaluateSafeMathExpression(expr1, prevX);
    if (iy !== null && !out.some((p) => Math.abs(p.x - prevX) < dx * 0.8)) {
      out.push({ x: Math.round(prevX * 100) / 100, y: Math.round(iy * 100) / 100 });
    }
  }
  return out.slice(0, 4);
}

export function findVerticalAsymptotes(
  expr: string,
  xmin: number,
  xmax: number,
  steps = 160
): number[] {
  const out: number[] = [];
  const dx = (xmax - xmin) / steps;
  let prevX = xmin;
  let prevY = evaluateSafeMathExpression(expr, prevX);

  for (let i = 1; i <= steps; i += 1) {
    const x = xmin + i * dx;
    const y = evaluateSafeMathExpression(expr, x);
    if (prevY !== null && y !== null) {
      if (prevY * y < 0 && Math.abs(y - prevY) > 16) {
        const asym = Math.round(((prevX + x) / 2) * 100) / 100;
        if (!out.some((v) => Math.abs(v - asym) < dx * 1.6)) {
          out.push(asym);
        }
      }
    } else if ((prevY !== null && y === null) || (prevY === null && y !== null)) {
      const validVal = prevY ?? y;
      if (validVal !== null && Math.abs(validVal) > 4) {
        const asym = Math.round(((prevX + x) / 2) * 100) / 100;
        if (!out.some((v) => Math.abs(v - asym) < dx * 1.6)) {
          out.push(asym);
        }
      }
    }
    prevX = x;
    prevY = y;
  }
  return out.slice(0, 4);
}

export function computeTangentLine(
  expr: string,
  x0: number
): { x0: number; y0: number; slope: number } | null {
  const y0 = evaluateSafeMathExpression(expr, x0);
  if (y0 === null) return null;
  const h = 1e-4;
  const yPlus = evaluateSafeMathExpression(expr, x0 + h);
  const yMinus = evaluateSafeMathExpression(expr, x0 - h);
  if (yPlus === null || yMinus === null) return null;
  const slope = (yPlus - yMinus) / (2 * h);
  if (!Number.isFinite(slope)) return null;
  return { x0, y0, slope };
}

export function computeDefiniteIntegralArea(
  expr: string,
  a: number,
  b: number,
  intervals = 60
): number | null {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return null;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const sign = a < b ? 1 : -1;
  const n = intervals % 2 === 0 ? intervals : intervals + 1;
  const h = (hi - lo) / n;
  let sum = 0;

  for (let i = 0; i <= n; i += 1) {
    const x = lo + i * h;
    const y = evaluateSafeMathExpression(expr, x);
    if (y === null || !Number.isFinite(y)) return null;
    const weight = i === 0 || i === n ? 1 : i % 2 === 1 ? 4 : 2;
    sum += weight * y;
  }
  return Math.round(sign * (h / 3) * sum * 1000) / 1000;
}

export function computeLinearRegression(
  points: Array<{ x: number; y: number }>
): { slope: number; intercept: number; r: number } | null {
  if (points.length < 2) return null;
  const n = points.length;
  const sumX = points.reduce((a, p) => a + p.x, 0);
  const sumY = points.reduce((a, p) => a + p.y, 0);
  const sumXX = points.reduce((a, p) => a + p.x * p.x, 0);
  const sumYY = points.reduce((a, p) => a + p.y * p.y, 0);
  const sumXY = points.reduce((a, p) => a + p.x * p.y, 0);
  const denom = n * sumXX - sumX * sumX;
  if (Math.abs(denom) < 1e-9) return null;
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  const rDenom = Math.sqrt(Math.max(0, (n * sumXX - sumX * sumX) * (n * sumYY - sumY * sumY)));
  const r = rDenom > 1e-9 ? (n * sumXY - sumX * sumY) / rDenom : 0;
  return { slope, intercept, r };
}

export function parseHistogramRangeLabel(label: string): [number, number] | null {
  const cleaned = String(label || '').replace(/−/g, '-').trim();
  const rangeMatch = cleaned.match(/^\s*(-?\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(-?\d+(?:\.\d+)?)\s*$/i);
  if (rangeMatch) {
    const low = Number(rangeMatch[1]);
    const high = Number(rangeMatch[2]);
    if (Number.isFinite(low) && Number.isFinite(high) && high > low) {
      return [low, high];
    }
  }
  return null;
}

/**
 * Parses LaTeX `\begin{tabular}{l|c|r} ... \end{tabular}` and `\begin{array}{...} ... \end{array}`
 * into a structured `QuestionTablePayload` preserving KaTeX inside cells and column alignments.
 */
export function parseLatexTabularBlock(rawBlock: string): QuestionTablePayload | null {
  const input = String(rawBlock || '').trim();
  const match = input.match(
    /\\begin\{(tabular|array)\}(?:\[[^\]]*\])?\{([^}]*)\}([\s\S]*?)\\end\{\1\}/
  );
  if (!match) return null;

  const colSpec = match[2] || '';
  const body = match[3] || '';

  const alignments: ('left' | 'center' | 'right')[] = [];
  for (const ch of colSpec) {
    if (ch === 'l') alignments.push('left');
    else if (ch === 'c') alignments.push('center');
    else if (ch === 'r') alignments.push('right');
  }

  const captionMatch = input.match(/\\caption\{([^}]*)\}/);
  const caption = captionMatch ? captionMatch[1].trim() : undefined;

  const cleanedBody = body
    .replace(/\\(?:hline|toprule|midrule|bottomrule|cline\{[^}]*\}|toprule|cmidrule(?:\([^)]*\))?\{[^}]*\})/g, '')
    .trim();

  const rawRows = cleanedBody
    .split(/\\\\(?:\s*\[[^\]]*\])?/)
    .map((r) => r.trim())
    .filter(Boolean);

  const parsedRows: string[][] = [];
  for (const rawRow of rawRows) {
    // Split on unescaped `&`
    const cells: string[] = [];
    let current = '';
    for (let i = 0; i < rawRow.length; i += 1) {
      if (rawRow[i] === '&' && rawRow[i - 1] !== '\\') {
        cells.push(cleanTabularCell(current));
        current = '';
      } else {
        current += rawRow[i];
      }
    }
    cells.push(cleanTabularCell(current));
    if (cells.some((c) => c.length > 0)) {
      parsedRows.push(cells);
    }
  }

  if (parsedRows.length < 2) return null;
  const colCount = Math.max(...parsedRows.map((r) => r.length));
  const normalizeRow = (r: string[]) =>
    Array.from({ length: colCount }, (_, i) => r[i] ?? '');

  return {
    ...(caption ? { caption } : {}),
    headers: normalizeRow(parsedRows[0]),
    rows: parsedRows.slice(1).map(normalizeRow),
    ...(alignments.length > 0
      ? {
          alignments: Array.from({ length: colCount }, (_, i) => alignments[i] || 'left'),
        }
      : {}),
  };
}

function cleanTabularCell(raw: string): string {
  return raw
    .trim()
    .replace(/\\textbf\{([^{}]*)\}/g, '**$1**')
    .replace(/\\textit\{([^{}]*)\}/g, '*$1*')
    .replace(/\\text\{([^{}]*)\}/g, '$1')
    .replace(/\\&/g, '&')
    .replace(/\\%/g, '%')
    .replace(/\\_/g, '_')
    .trim();
}

