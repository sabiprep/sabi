const UNICODE_SUPERSCRIPT_MAP: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁺': '+',
  '⁻': '-',
  'ⁿ': 'n',
  'ᵃ': 'a',
  'ᵇ': 'b',
  'ᶜ': 'c',
  'ᵈ': 'd',
  'ᵉ': 'e',
  'ˣ': 'x',
  'ʸ': 'y',
};

const UNICODE_SUBSCRIPT_MAP: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
  '₊': '+',
  '₋': '-',
  'ₙ': 'n',
  'ₐ': 'a',
  'ₑ': 'e',
  'ₒ': 'o',
  'ₓ': 'x',
  'ₘ': 'm',
  'ₖ': 'k',
  'ₚ': 'p',
};

const SUPERSCRIPT_CHAR_CLASS = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿᵃᵇᶜᵈᵉˣʸ';
const SUBSCRIPT_CHAR_CLASS = '₀₁₂₃₄₅₆₇₈₉₊₋ₙₐₑₒₓₘₖₚ';

const KNOWN_CHEM_FORMULAS =
  /\b(H2SO4|H2CO3|H2SO3|H2O2|H2O|H2S|HClO4|HNO3|HNO2|H3PO4|CH3COOH|CH3CH2OH|C2H5OH|C2H4|C2H2|C2H6|CH4|C6H6|C6H12O6|CaCO3|CaSO4|CaCl2|CaO|Ca\(OH\)2|Na2CO3|NaHCO3|Na2SO4|Na2O|NaCl|NaOH|K2Cr2O7|KMnO4|KClO3|CuSO4|CuO|Fe2O3|Fe3O4|FeSO4|Al2O3|MgCl2|MgSO4|NH4Cl|NH4NO3|NH3|NO2|N2O|SO2|SO3|CO2|O2|O3|N2|H2|Cl2|Br2|I2|F2|ZnSO4|Pb\(NO3\)2|AgNO3|BaSO4|PCl5|PCl3|SF6)\b/g;

function convertUnicodeSup(seq: string): string {
  return seq
    .split('')
    .map((ch) => UNICODE_SUPERSCRIPT_MAP[ch] ?? ch)
    .join('');
}

function convertUnicodeSub(seq: string): string {
  return seq
    .split('')
    .map((ch) => UNICODE_SUBSCRIPT_MAP[ch] ?? ch)
    .join('');
}

export type MathDelimiterToken = {
  type: 'block' | 'inline' | 'text';
  value: string;
};

/**
 * Checks whether `$ ... $` looks like plain currency prose rather than a math span
 * (e.g. two currency amounts `$30,000 ... $50,000` on a single line).
 */
export function isCurrencyLikeDollarSpan(inner: string): boolean {
  const trimmed = inner.trim();
  if (!trimmed) return true;
  if (/^\d[\d,.]*\s+(?:and|or|to|in|for|per|from|at|million|billion|thousand|dollars?|usd)\b/i.test(trimmed)) {
    return true;
  }
  if (
    /^\d[\d,.]*\s+[A-Za-z]{3,}/.test(trimmed) &&
    !/[\\^_{}=<>*/+\-±×÷]/.test(trimmed)
  ) {
    return true;
  }
  return false;
}

/**
 * Splits a string left-to-right into display `$$...$$`, inline `$...$`, and plain `'text'` tokens.
 * Unlike naive regex `$$.*?$$` splitting, a balanced left-to-right scan never misinterprets
 * touching inline spans like `$1s^{2}$$2s^{2}$` as a centered block equation, and never lets an
 * unmatched single `$` (like `$50`) swallow the rest of a paragraph.
 */
export function tokenizeMathDelimiters(raw: string): MathDelimiterToken[] {
  if (!raw) return [];
  const tokens: MathDelimiterToken[] = [];
  let textStart = 0;
  let i = 0;

  const flushText = (endIdx: number) => {
    if (endIdx > textStart) {
      const slice = raw.slice(textStart, endIdx);
      const prev = tokens[tokens.length - 1];
      if (prev && prev.type === 'text') {
        prev.value += slice;
      } else {
        tokens.push({ type: 'text', value: slice });
      }
    }
  };

  while (i < raw.length) {
    // Preserve escaped `\$` inside plain prose/math scanning
    if (raw[i] === '\\' && raw[i + 1] === '$') {
      i += 2;
      continue;
    }

    if (raw[i] === '$') {
      if (raw[i + 1] === '$') {
        // Potential display block `$$...$$`: scan for closing `$$` without crossing an unmatched single `$`
        let closeIdx = -1;
        let scan = i + 2;
        while (scan < raw.length - 1) {
          if (raw[scan] === '\\' && raw[scan + 1] === '$') {
            scan += 2;
            continue;
          }
          if (raw[scan] === '$') {
            if (raw[scan + 1] === '$') {
              closeIdx = scan;
              break;
            }
            // Bare single `$` inside candidate block means this is NOT a clean `$$...$$` display block
            break;
          }
          scan += 1;
        }
        if (closeIdx > i + 2) {
          flushText(i);
          tokens.push({ type: 'block', value: raw.slice(i + 2, closeIdx) });
          i = closeIdx + 2;
          textStart = i;
          continue;
        }
        // Unmatched `$$` -> advance past one char safely
        i += 1;
        continue;
      }

      // Single `$` -> scan for matching closing single `$` (do not cross blank lines `\n\n` or `$$`)
      let closeIdx = -1;
      const maxEnd = Math.min(raw.length, i + 1200);
      let scan = i + 1;
      while (scan < maxEnd) {
        if (raw[scan] === '\\' && raw[scan + 1] === '$') {
          scan += 2;
          continue;
        }
        if (raw[scan] === '\n' && raw[scan + 1] === '\n') {
          break;
        }
        if (raw[scan] === '$') {
          if (scan > i + 1) {
            closeIdx = scan;
          }
          break;
        }
        scan += 1;
      }

      if (closeIdx > i + 1) {
        const inner = raw.slice(i + 1, closeIdx);
        if (!isCurrencyLikeDollarSpan(inner)) {
          flushText(i);
          tokens.push({ type: 'inline', value: inner });
          i = closeIdx + 1;
          textStart = i;
          continue;
        }
      }
    }

    i += 1;
  }

  flushText(raw.length);
  return tokens;
}

function mergeAdjacentInlineDollars(text: string): string {
  let prev = '';
  let cur = text;
  while (prev !== cur) {
    prev = cur;
    cur = cur.replace(/\$([^$\n]+)\$\$([^$\n]+)\$/g, (_, a: string, b: string) => {
      if (/\^[^{\s]+$|\}$/.test(a) && b.startsWith('^')) {
        return `$${'{'}${a}}${b}$`;
      }
      if (/\\[A-Za-z]+$/.test(a) && /^[A-Za-z]/.test(b)) {
        return `$${a} ${b}$`;
      }
      return `$${a}${b}$`;
    });
  }
  return cur;
}

/**
 * Applies a plain-text transformation strictly to segments outside `$...$` and `$$...$$`
 * so later rules never inject nested `$` inside already-wrapped `\int` or `\sqrt` spans.
 */
function applyOutsideMath(text: string, transform: (plainSegment: string) => string): string {
  const tokens = tokenizeMathDelimiters(text);
  const next = tokens
    .map((tok) => {
      if (tok.type === 'block') return `$$${tok.value}$$`;
      if (tok.type === 'inline') return `$${tok.value}$`;
      return transform(tok.value);
    })
    .join('');
  return mergeAdjacentInlineDollars(next);
}

/**
 * Converts plain-text / Unicode / ALOC caret notation inside an already-delimited
 * math body (e.g. inside `\int ... dx` or `\sqrt{...}`) into valid KaTeX without `$`.
 */
function convertInnerExprToLatex(rawInner: string): string {
  const supRegex = new RegExp(`(\\([^()]+\\)|[A-Za-z0-9\\]]+)([${SUPERSCRIPT_CHAR_CLASS}]+)`, 'g');
  const subRegex = new RegExp(`(\\([^()]+\\)|[A-Za-z\\]]+)([${SUBSCRIPT_CHAR_CLASS}]+)`, 'g');

  return String(rawInner)
    .replace(/\$+/g, '')
    .replace(/−/g, '-')
    .replace(supRegex, (_, base, supSeq) => `${base}^{${convertUnicodeSup(supSeq)}}`)
    .replace(subRegex, (_, base, subSeq) => `${base}_{${convertUnicodeSub(subSeq)}}`)
    .replace(
      /(\((?:[^()]|\([^()]*\))+\)|[A-Za-z0-9]+(?:\.[0-9]+)?)\^\(([^()]+)\)/g,
      (_, base, exp) => `${base}^{${String(exp).trim()}}`
    )
    .replace(
      /\b(\d+(?:\.\d+)?|[A-Za-z])\^([+-]?\d+(?:\.\d+)?|[A-Za-z](?:[+-]\d+)?)\b/g,
      (_, base, exp) => `${base}^{${exp}}`
    )
    .replace(/√\(((?:[^()]|\([^()]*\))+)\)/g, (_, inner) => `\\sqrt{${inner}}`)
    .replace(/√(\d+|[a-zA-Z])/g, '\\sqrt{$1}')
    .replace(/\bsqrt\(((?:[^()]|\([^()]*\))+)\)/gi, (_, inner) => `\\sqrt{${inner}}`)
    .replace(/(?<!\\)\b(sin|cos|tan)([xy]|θ)?\b/g, (_, fn, arg) =>
      arg ? `\\${fn} ${arg}` : `\\${fn} `
    )
    .replace(/π/g, '\\pi ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes non-math prose/plain-text segments without touching already delimited `$...$` / `$$...$$` spans.
 */
function normalizeUnprotectedSegment(segment: string): string {
  let out = segment;

  // Repair OCR duplicate parenthesized exponents e.g. `16^((0.04))(0.04)` -> `16^(0.04)`
  out = out.replace(
    /\^\(\(([^()]+)\)\)\s*\(\1\)/g,
    (_, exp) => `^(${String(exp).trim()})`
  );

  // Repair missing space after leading `If` jammed into variable (`IfP=` -> `If P =`)
  out = out.replace(/\bIf([A-Z])\s*=/g, 'If $1 =');

  // Collapse ALOC double carets and double-parenthesized exponents/subscripts: `^^((x))` / `^((x))` -> `^(x)`
  out = out
    .replace(/\^\^\(\(([^()]+)\)\)/g, (_, inner) => `^(${String(inner).trim()})`)
    .replace(/\^\^(\([^()]+\)|[A-Za-z0-9+-]+)/g, '^$1')
    .replace(/\^\(\(([^()]+)\)\)/g, (_, inner) => `^(${String(inner).trim()})`)
    .replace(/_\(\(([^()]+)\)\)/g, (_, inner) => `_(${String(inner).trim()})`);

  // Repair ALOC consecutive <sup>-3log5</sup><sup>2</sup> -> $-3\log_{5} 2$ inside exponent, or merge consecutive <sup> tags safely
  out = applyOutsideMath(out, (plain) =>
    plain
      .replace(
        /(\([^()]+\)|[a-zA-Z0-9\]]+)\s*<sup>\s*([^<]*?)log\s*(\d+)\s*<\/sup>\s*<sup>\s*([^<]+?)\s*<\/sup>/gi,
        (_, base, coeff, logBase, arg) =>
          `$${base}^{${convertInnerExprToLatex(String(coeff))}\\log_{${logBase}} ${convertInnerExprToLatex(String(arg))}}$`
      )
      .replace(/<\/sup>\s*<sup>/gi, ' ')
  );

  // Convert HTML <sup> / <sub> first before compound math delimiters
  out = applyOutsideMath(out, (plain) =>
    plain
      .replace(
        /(\d+(?:\.\d+)?)\s*(?:[xX×])\s*10\s*<sup>\s*([+-−]?\d+)\s*<\/sup>/g,
        (_, coeff, exp) => `$${coeff} \\times 10^{${String(exp).replace(/−/g, '-').trim()}}$`
      )
      .replace(/(\([^()]+\)|[a-zA-Z0-9\]]+)\s*<sup>(.*?)<\/sup>/gi, (_, base, exp) => {
        const cleanExp = convertInnerExprToLatex(String(exp));
        return `$${base}^{${cleanExp}}$`;
      })
      .replace(/<sup>(.*?)<\/sup>/gi, (_, exp) => `$^{${convertInnerExprToLatex(String(exp))}}$`)
      .replace(/([a-zA-Z0-9\)\]]+)\s*<sub>(.*?)<\/sub>/gi, (_, base, sub) => {
        const cleanSub = String(sub).replace(/\$+/g, '').trim();
        return `$${base}_{${cleanSub}}$`;
      })
      .replace(/<sub>(.*?)<\/sub>/gi, (_, sub) => `$_{${String(sub).replace(/\$+/g, '').trim()}}$`)
  );

  // Convert calculus differentials and limits (`dy/dx`, `d²y/dx²`, `d/dx(...)`, `lim_(x->0)`) BEFORE generic exponent rules
  out = applyOutsideMath(out, (plain) =>
    plain
      .replace(
        /(?<![\\/:A-Za-z])lim_\(\s*([A-Za-z])\s*(?:->|→|\\to)\s*([^)]+)\)\s*/g,
        (_, variable, target) =>
          `$\\lim_{${variable} \\to ${convertInnerExprToLatex(String(target).replace(/(?<![A-Za-z])oo|∞/g, '\\infty'))}}$ `
      )
      .replace(
        /(?<![\\/:A-Za-z])d\^2([a-zA-Z])\/d([a-zA-Z])\^2\b/g,
        (_, dep, indep) => `$\\frac{d^{2}${dep}}{d${indep}^{2}}$`
      )
      .replace(
        /(?<![\\/:A-Za-z])d([a-zA-Z])\/d([a-zA-Z])\b/g,
        (_, dep, indep) => `$\\frac{d${dep}}{d${indep}}$`
      )
      .replace(
        /(?<![\\/:A-Za-z])d\/d([a-zA-Z])\b/g,
        (_, indep) => `$\\frac{d}{d${indep}}$`
      )
  );

  // Convert definite/indefinite integrals BEFORE base^(exp) / Unicode rules so inner terms stay inside one `$...$`
  out = applyOutsideMath(out, (plain) =>
    plain
      .replace(
        /∫\s*_\(([^)]+)\)\s*\^\(([^)]+)\)\s*([^\n=]+?)\s*d([a-zA-Z])\b/g,
        (_, lower, upper, expr, variable) =>
          `$\\int_{${convertInnerExprToLatex(lower)}}^{${convertInnerExprToLatex(upper)}} ${convertInnerExprToLatex(expr)}\\,d${variable}$`
      )
      .replace(
        /∫\s*((?:\((?:[^()]|\([^()]*\))+\)|[a-zA-Z0-9+\-−\s^()]+?))\s*(?:δ|d)([a-zA-Z])\b/g,
        (_, expr, variable) => `$\\int ${convertInnerExprToLatex(expr)}\\,d${variable}$`
      )
  );

  // Convert square roots BEFORE exponent / Unicode sup rules so radicands like `√(v²+24k)` or `√(t^(2)-4t+4)` stay unified
  out = applyOutsideMath(out, (plain) =>
    plain
      .replace(
        /√\(((?:[^()]|\([^()]*\))+)\)/g,
        (_, inner) => `$\\sqrt{${convertInnerExprToLatex(inner)}}$`
      )
      .replace(/√(\d+[a-zA-Z]*)/g, '$\\sqrt{$1}$')
      .replace(
        /\bsqrt\(((?:[^()]|\([^()]*\))+)\)/gi,
        (_, inner) => `$\\sqrt{${convertInnerExprToLatex(inner)}}$`
      )
  );

  // Convert explicit ALOC logarithm base notation: `log_(10) x`, `log_(3)18`, `log_b(x)`
  out = applyOutsideMath(out, (plain) =>
    plain
      .replace(/\blog_\(\s*([A-Za-z0-9]+)\s*\)\s*/g, (_, base) => `$\\log_{${base}}$ `)
      .replace(
        /\blog_([A-Za-z0-9]+)\s*\(([^()]+)\)/g,
        (_, base, arg) => `$\\log_{${base}}(${convertInnerExprToLatex(arg)})$`
      )
      .replace(/\blog_([A-Za-z0-9]+)(?=\s|$|[.,;:])/g, (_, base) => `$\\log_{${base}}$`)
  );

  // Convert Unicode superscripts & subscripts outside `$...$` (e.g. `1s²2s²2p⁴`, `CO₂`, `dm³`, `CₙH₂ₙ₊₂`, `10⁻¹¹`)
  const supRegex = new RegExp(`(\\([^()]+\\)|[A-Za-z0-9\\]]+)([${SUPERSCRIPT_CHAR_CLASS}]+)`, 'g');
  const subRegex = new RegExp(`(\\([^()]+\\)|[A-Za-z\\]]+)([${SUBSCRIPT_CHAR_CLASS}]+)`, 'g');
  out = applyOutsideMath(out, (plain) =>
    plain
      .replace(supRegex, (_, base, supSeq) => `$${base}^{${convertUnicodeSup(supSeq)}}$`)
      .replace(subRegex, (_, base, subSeq) => `$${base}_{${convertUnicodeSub(subSeq)}}$`)
  );

  // Convert degree notation typos (`50o` in `angle of 50o` or `27°C`)
  out = applyOutsideMath(out, (plain) =>
    plain
      .replace(/\b(\d+(?:\.\d+)?)o\b/g, '$$$1^\\circ$$')
      .replace(/(\d+(?:\.\d+)?)\s*°\s*([CFK])(?![A-Za-z])/g, '$$$1^\\circ\\text{$2}$$')
      .replace(/(\d+(?:\.\d+)?)\s*°(?=\s*[A-Za-z])/g, '$$$1^\\circ $$')
      .replace(/(\d+(?:\.\d+)?)\s*°(?![A-Za-z])/g, '$$$1^\\circ$$')
  );

  // Convert compound & simple scientific units (`m/s2`, `ms-2`, `g/cm3`, `mol/dm3`, `kg/m3`, `250cm3`, `89.6 dm3`, `10 cm2`)
  out = applyOutsideMath(out, (plain) =>
    plain
      .replace(
        /\b(m\/s|km\/h|g\/cm|kg\/m|mol\/dm|J\/kg|N\/m)([23])\b/g,
        (_, unit, pow) => `$\\text{${unit}}^{${pow}}$`
      )
      .replace(
        /\b(m|cm|mm|dm|km|s)(?:\^?(-[123]))\b/g,
        (_, unit, pow) => `$\\text{${unit}}^{${pow}}$`
      )
      .replace(
        /\b(\d+(?:\.\d+)?\s*)(cm|mm|dm|km|m)([23])\b/g,
        (_, num, unit, pow) => `${num}$\\text{${unit}}^{${pow}}$`
      )
  );

  // Convert known chemical formulas (`H2SO4`, `CO2`, `H2O`, `CaCO3`) into crisp upright Roman KaTeX
  out = applyOutsideMath(out, (plain) =>
    plain.replace(KNOWN_CHEM_FORMULAS, (formula) => {
      const tex = formula.replace(/([A-Za-z\)])(\d+)/g, '$1_{$2}');
      return `$\\mathrm{${tex}}$`;
    })
  );

  // Convert parenthesized polynomial exponents like `(2x + 1)3` -> `$(2x + 1)^{3}$`
  out = applyOutsideMath(out, (plain) =>
    plain.replace(
      /\(([0-9a-zA-Z+\-−\s]+)\)([234])\b/g,
      (_, inner, pow) => `$(${convertInnerExprToLatex(inner)})^{${pow}}$`
    )
  );

  // Convert plain-text base^(exp) and base^exp expressions strictly outside already wrapped `$...$`
  out = applyOutsideMath(out, (plain) =>
    plain
      .replace(
        /(\((?:[^()]|\([^()]*\))+\)|[A-Za-z0-9]+(?:\.[0-9]+)?)\^\(([^()]+)\)/g,
        (_, base, exp) =>
          `$${convertInnerExprToLatex(base)}^{${convertInnerExprToLatex(String(exp))}}$`
      )
      .replace(
        /\b(\d+(?:\.\d+)?|[A-Za-z])\^([+-]?\d+(?:\.\d+)?|[A-Za-z](?:[+-]\d+)?)\b/g,
        (_, base, exp) => `$${base}^{${exp}}$`
      )
  );

  // Wrap remaining raw LaTeX expressions outside `$...$` even when `$` exists elsewhere in the string
  out = applyOutsideMath(out, (plain) => {
    const withIntegralFixed = plain.replace(
      /∫\s*_\s*(\{[^{}]+\}|[^\s^]+)\s*\^\s*(\{[^{}]+\}|[^\s$]+)\s*([^\n]+?)\s*\\?[,;:!]?\s*d([a-zA-Z])\b/g,
      (_, lower, upper, expr, variable) => {
        const cleanLower = String(lower).replace(/^\{|\}$/g, '');
        const cleanUpper = String(upper).replace(/^\{|\}$/g, '').replace(/∞/g, '\\infty');
        return `$\\int_{${cleanLower}}^{${cleanUpper}} ${convertInnerExprToLatex(String(expr))}\\,d${variable}$`;
      }
    );

    const balancedFrac =
      '(?:[0-9]{2}|\\{[^{}]*(?:\\{[^{}]*\\}[^{}]*)*\\}\\{[^{}]*(?:\\{[^{}]*\\}[^{}]*)*\\})';
    const balancedArg = '(?:\\{[^{}]*(?:\\{[^{}]*\\}[^{}]*)*\\}|[^\\\\s^_{}$]+)';
    const cmdPattern = new RegExp(
      `(\\\\begin\\{(?:pmatrix|vmatrix|bmatrix|matrix|aligned|cases)\\}[\\s\\S]*?\\\\end\\{(?:pmatrix|vmatrix|bmatrix|matrix|aligned|cases)\\}|\\\\left\\s*(?:[(\\[{|.]|\\\\\\{)[\\s\\S]*?\\\\right\\s*(?:[)\\]}|.]|\\\\\\})(?:_${balancedArg})?(?:\\^${balancedArg})?|\\\\(?:d|t)?frac${balancedFrac}(?:\\\\big\\|_\\{?[^{}\\\\s]+\\}?\\^\\{?[^{}\\\\s]+\\}?)?|\\\\(?:sqrt(?:\\[[^{}\\]]+\\])?\\{[^{}]*(?:\\{[^{}]*\\}[^{}]*)*\\}|(?:int|sum|prod)(?![A-Za-z])(?:\\\\s*_\\\\s*${balancedArg})?(?:\\\\s*\\^\\\\s*${balancedArg})?|lim_\\{[^{}]+\\}|(?:partial|theta|pi|alpha|beta|gamma|delta|Delta|lambda|omega|Omega|pm|leq|le|geq|ge|neq|ne|approx|times|div|cdot|circ|infty|rightleftharpoons|rightarrow|leftarrow|therefore|because|implies|iff|Rightarrow|to|sim)(?![A-Za-z])))`,
      'g'
    );

    return withIntegralFixed.replace(cmdPattern, (match) => {
      if (/\\begin\{(?:pmatrix|vmatrix|bmatrix|matrix|aligned|cases)\}/.test(match)) {
        return `$$${match}$$`;
      }
      return `$${match}$`;
    });
  });

  return out;
}

function decodeMathMlText(raw: string): string {
  return raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec) =>
      String.fromCodePoint(parseInt(dec, 10))
    )
    .replace(/&times;/gi, '×')
    .replace(/&divide;/gi, '÷')
    .replace(/&minus;/gi, '−')
    .replace(/&plusmn;/gi, '±')
    .replace(/&le;/gi, '≤')
    .replace(/&ge;/gi, '≥')
    .replace(/&ne;/gi, '≠')
    .replace(/&pi;/gi, 'π')
    .replace(/&theta;/gi, 'θ')
    .replace(/&alpha;/gi, 'α')
    .replace(/&beta;/gi, 'β')
    .replace(/&gamma;/gi, 'γ')
    .replace(/&delta;/gi, 'δ')
    .replace(/&Delta;/g, 'Δ')
    .replace(/&lambda;/gi, 'λ')
    .replace(/&omega;/gi, 'ω')
    .replace(/&Omega;/g, 'Ω')
    .replace(/&infin;/gi, '∞')
    .replace(/&int;/gi, '∫')
    .replace(/&sum;/gi, '∑')
    .replace(/&radic;/gi, '√')
    .replace(/&deg;/gi, '°')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ');
}

interface MathMlNode {
  tag: string;
  attrs: string;
  children: MathMlNode[];
  text: string;
}

function parseMathMlTree(xml: string): MathMlNode {
  const cleaned = xml.replace(/<!--[\s\S]*?-->/g, '');
  const root: MathMlNode = { tag: 'root', attrs: '', children: [], text: '' };
  const stack: MathMlNode[] = [root];
  const tokenRegex = /<\/?([a-zA-Z0-9:-]+)([^>]*)>|([^<]+)/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(cleaned)) !== null) {
    const [full, rawTag, rawAttrs, textPart] = match;
    const parent = stack[stack.length - 1];

    if (textPart !== undefined) {
      const decoded = decodeMathMlText(textPart);
      if (decoded.trim()) {
        parent.children.push({ tag: '#text', attrs: '', children: [], text: decoded });
      }
      continue;
    }

    const tag = rawTag.replace(/^.*:/, '').toLowerCase();
    const isClosing = full.startsWith('</');
    const isSelfClosing = full.endsWith('/>');

    if (isClosing) {
      while (stack.length > 1 && stack[stack.length - 1].tag !== tag) {
        stack.pop();
      }
      if (stack.length > 1) stack.pop();
    } else {
      const node: MathMlNode = {
        tag,
        attrs: rawAttrs || '',
        children: [],
        text: '',
      };
      parent.children.push(node);
      if (!isSelfClosing) {
        stack.push(node);
      }
    }
  }

  return root;
}

function mathMlTextContent(node: MathMlNode): string {
  if (node.tag === '#text') return node.text.trim();
  return node.children.map(mathMlTextContent).join('').trim();
}

function mapMathMlSymbolToLatex(sym: string, tag: string): string {
  const t = sym.trim();
  if (!t) return '';
  const map: Record<string, string> = {
    '×': '\\times ',
    '÷': '\\div ',
    '·': '\\cdot ',
    '−': '-',
    '±': '\\pm ',
    '∓': '\\mp ',
    '≤': '\\le ',
    '≥': '\\ge ',
    '≠': '\\ne ',
    '≈': '\\approx ',
    '≡': '\\equiv ',
    '∞': '\\infty ',
    '∫': '\\int ',
    '∑': '\\sum ',
    '∏': '\\prod ',
    'π': '\\pi ',
    'θ': '\\theta ',
    'α': '\\alpha ',
    'β': '\\beta ',
    'γ': '\\gamma ',
    'δ': '\\delta ',
    'Δ': '\\Delta ',
    'λ': '\\lambda ',
    'μ': '\\mu ',
    'σ': '\\sigma ',
    'φ': '\\phi ',
    'ω': '\\omega ',
    'Ω': '\\Omega ',
    '°': '^{\\circ}',
    '→': '\\rightarrow ',
    '←': '\\leftarrow ',
    '⇒': '\\Rightarrow ',
    '∠': '\\angle ',
    '△': '\\triangle ',
    '⊥': '\\perp ',
    '∥': '\\parallel ',
    '∴': '\\therefore ',
    '∵': '\\because ',
    '{': '\\{',
    '}': '\\}',
    '%': '\\%',
    '_': '\\_',
    '#': '\\#',
    '&': '\\&',
  };
  if (map[t]) return map[t];
  if (tag === 'mi' && /^(sin|cos|tan|cot|sec|csc|log|ln|lim|det)$/i.test(t)) {
    return `\\${t.toLowerCase()} `;
  }
  return t;
}

function renderMathMlNodeToLatex(node: MathMlNode): string {
  if (node.tag === '#text') {
    return mapMathMlSymbolToLatex(node.text, 'text');
  }

  const ch = node.children;
  switch (node.tag) {
    case 'root':
    case 'math':
    case 'mrow':
    case 'mstyle':
    case 'mpadded':
    case 'semantics':
      return ch.map(renderMathMlNodeToLatex).join(' ').replace(/\s+/g, ' ').trim();
    case 'mphantom':
    case 'annotation':
    case 'annotation-xml':
      return '';
    case 'mn':
    case 'mi':
    case 'mo':
      return mapMathMlSymbolToLatex(mathMlTextContent(node), node.tag);
    case 'mtext': {
      const safeTxt = mathMlTextContent(node)
        .replace(/\\/g, '')
        .replace(/([_{}%#&])/g, '\\$1');
      return safeTxt ? `\\text{${safeTxt}}` : '';
    }
    case 'mspace':
      return '\\,';
    case 'mfrac': {
      const num = ch[0] ? renderMathMlNodeToLatex(ch[0]) : '';
      const den = ch[1] ? renderMathMlNodeToLatex(ch[1]) : '';
      return `\\frac{${num || '1'}}{${den || '1'}}`;
    }
    case 'msup': {
      const base = ch[0] ? renderMathMlNodeToLatex(ch[0]) : '';
      const sup = ch[1] ? renderMathMlNodeToLatex(ch[1]) : '';
      const wrapBase =
        base.length > 1 && !base.startsWith('{') && !base.startsWith('\\')
          ? `{${base}}`
          : base.includes('^')
          ? `{${base}}`
          : base;
      return `${wrapBase}^{${sup}}`;
    }
    case 'msub': {
      const base = ch[0] ? renderMathMlNodeToLatex(ch[0]) : '';
      const sub = ch[1] ? renderMathMlNodeToLatex(ch[1]) : '';
      const wrapBase =
        base.includes('_') || (base.length > 1 && !base.startsWith('{') && !base.startsWith('\\'))
          ? `{${base}}`
          : base;
      return `${wrapBase}_{${sub}}`;
    }
    case 'msubsup': {
      const base = ch[0] ? renderMathMlNodeToLatex(ch[0]) : '';
      const sub = ch[1] ? renderMathMlNodeToLatex(ch[1]) : '';
      const sup = ch[2] ? renderMathMlNodeToLatex(ch[2]) : '';
      return `${base}_{${sub}}^{${sup}}`;
    }
    case 'munder': {
      const base = ch[0] ? renderMathMlNodeToLatex(ch[0]) : '';
      const sub = ch[1] ? renderMathMlNodeToLatex(ch[1]) : '';
      if (sub === '\\_' || sub === '_' || sub === '¯') {
        return `\\underline{${base}}`;
      }
      const wrapBase =
        base.includes('_') || (base.length > 1 && !base.startsWith('{') && !base.startsWith('\\'))
          ? `{${base}}`
          : base;
      return `${wrapBase}_{${sub}}`;
    }
    case 'mover': {
      const base = ch[0] ? renderMathMlNodeToLatex(ch[0]) : '';
      const over = ch[1] ? renderMathMlNodeToLatex(ch[1]) : '';
      if (over === '¯' || over === '-' || over === '−') return `\\overline{${base}}`;
      if (over === '^') return `\\hat{${base}}`;
      const wrapBase =
        base.includes('^') || (base.length > 1 && !base.startsWith('{') && !base.startsWith('\\'))
          ? `{${base}}`
          : base;
      return `${wrapBase}^{${over}}`;
    }
    case 'msqrt': {
      const inner = ch.map(renderMathMlNodeToLatex).join(' ').trim();
      return `\\sqrt{${inner}}`;
    }
    case 'mroot': {
      const radicand = ch[0] ? renderMathMlNodeToLatex(ch[0]) : '';
      const degree = ch[1] ? renderMathMlNodeToLatex(ch[1]) : '';
      return degree ? `\\sqrt[${degree}]{${radicand}}` : `\\sqrt{${radicand}}`;
    }
    case 'mfenced': {
      const openM = node.attrs.match(/open\s*=\s*["']([^"']*)["']/i);
      const closeM = node.attrs.match(/close\s*=\s*["']([^"']*)["']/i);
      const sepM = node.attrs.match(/separators\s*=\s*["']([^"']*)["']/i);
      const open = openM ? openM[1] : '(';
      const close = closeM ? closeM[1] : ')';
      const sep = sepM ? sepM[1].charAt(0) || ',' : ',';
      const body = ch.map(renderMathMlNodeToLatex).join(`${sep} `);
      return `${open === '{' ? '\\{' : open}${body}${close === '}' ? '\\}' : close}`;
    }
    case 'mtable': {
      const rows = ch
        .filter((r) => r.tag === 'mtr' || r.tag === 'mlabeledtr')
        .map((r) =>
          r.children
            .filter((c) => c.tag === 'mtd')
            .map(renderMathMlNodeToLatex)
            .join(' & ')
        )
        .join(' \\\\ ');
      return `\\begin{matrix} ${rows} \\end{matrix}`;
    }
    case 'menclose': {
      const inner = ch.map(renderMathMlNodeToLatex).join(' ').trim();
      return inner;
    }
    default:
      return ch.map(renderMathMlNodeToLatex).join(' ').trim();
  }
}

function convertMathMlBlocksToLatex(raw: string): string {
  if (!/<math[\s>]/i.test(raw)) return raw;
  return raw.replace(/<math\b[^>]*>[\s\S]*?<\/math>/gi, (block) => {
    try {
      const tree = parseMathMlTree(block);
      const mathNode = tree.children.find((c) => c.tag === 'math') || tree;
      const tex = renderMathMlNodeToLatex(mathNode).replace(/\s+/g, ' ').trim();
      if (!tex) return '';
      return `$${tex}$`;
    } catch {
      return block;
    }
  });
}

const PROSE_WORDS_INSIDE_MATH_RE =
  /\b(?:the|and|but|so|let|then|thus|hence|since|because|call|these|those|this|that|split|near|equals|equal|diverges|diverge|converges|converge|continuous|bounded|integrand|substitute|substituting|evaluate|check|find|where|with|from|when|both|only|for|there|here|issue|limit|naive|suggests|trouble|exact|reveal|behavior|behaviour|must|also|using|step|answer)\b/gi;

function fixCorruptedLatexCommandHybrids(text: string): string {
  return text
    .replace(/\\*≤ft(?![A-Za-z])/g, '\\left')
    .replace(/\\*≥q(?![A-Za-z])/g, '\\geq')
    .replace(/\\*≤q(?![A-Za-z])/g, '\\leq')
    .replace(/\\*≠q(?![A-Za-z])/g, '\\neq')
    .replace(/\\*∞ty\b/g, '\\infty')
    .replace(/\\inft(?![A-Za-z])/g, '\\infty');
}

function sanitizeInsideDelimitedMath(body: string): string {
  return fixCorruptedLatexCommandHybrids(body)
    .replace(/∫/g, '\\int ')
    .replace(/∑/g, '\\sum ')
    .replace(/∏/g, '\\prod ')
    .replace(/∞/g, '\\infty ')
    .replace(/→/g, '\\to ')
    .replace(/⇒/g, '\\Rightarrow ')
    .replace(/≤/g, '\\le ')
    .replace(/≥/g, '\\ge ')
    .replace(/≠/g, '\\ne ')
    .replace(/≈/g, '\\approx ')
    .replace(/·/g, '\\cdot ')
    .replace(/×/g, '\\times ')
    .replace(/−/g, '-')
    .replace(/π/g, '\\pi ')
    .replace(/θ/g, '\\theta ')
    .replace(/α/g, '\\alpha ')
    .replace(/β/g, '\\beta ')
    .replace(/γ/g, '\\gamma ')
    .replace(/δ/g, '\\delta ')
    .replace(/Δ/g, '\\Delta ')
    .replace(/λ/g, '\\lambda ')
    .replace(/μ/g, '\\mu ')
    .replace(/σ/g, '\\sigma ')
    .replace(/ω/g, '\\omega ')
    .replace(/Ω/g, '\\Omega ')
    .replace(/[ \t]{2,}/g, ' ');
}

function countUnescapedDoubleDollars(line: string): number {
  let count = 0;
  let i = 0;
  while (i < line.length - 1) {
    if (line[i] === '\\' && line[i + 1] === '$') {
      i += 2;
      continue;
    }
    if (line[i] === '$' && line[i + 1] === '$') {
      count += 1;
      i += 2;
      continue;
    }
    i += 1;
  }
  return count;
}

function looksLikeMathBlockContent(lines: string[]): boolean {
  const joined = lines.join('\n').trim();
  if (!joined) return false;
  return (
    /\\(?:frac|dfrac|tfrac|int|sum|prod|lim|left|right|begin|sqrt|cdot|times|qquad|quad|to|infty|approx|sim|le|leq|ge|geq|neq|ne|partial|text|mathrm)/.test(
      joined
    ) || /[=<>^_±]|∫|∑/.test(joined)
  );
}

function isStandaloneRawLatexEquationLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.includes('$')) return false;
  if (/^(?:#{1,6}\s|[-*_]{3,}$|[-*•]\s|\d+[.)]\s|>\s|\|)/.test(trimmed)) return false;

  const hasStrongLatexCmd =
    /\\(?:(?:d|t)?frac|int|sum|prod|lim|left|begin|qquad|quad|Rightarrow|approx|sim)\b/.test(
      trimmed
    ) || /∫\s*[_^]/.test(trimmed);
  if (!hasStrongLatexCmd) return false;

  // Exclude prose lines that happen to embed one formula (`Since \int_1^\infty ... diverges ...`)
  const strippedLatex = trimmed
    .replace(/\\(?:text|mathrm|mathbf|operatorname)\{[^{}]*\}/g, ' ')
    .replace(/\\[A-Za-z]+/g, ' ');
  const proseMatches = strippedLatex.match(PROSE_WORDS_INSIDE_MATH_RE) || [];
  if (proseMatches.length >= 2) return false;
  // Also reject if there are 3+ long ordinary English lowercase words outside TeX commands
  const longEnglishWords = (strippedLatex.match(/\b[a-z]{4,}\b/g) || []).filter(
    (w) => !['sqrt', 'frac', 'quad', 'cdot', 'left', 'right'].includes(w)
  );
  if (longEnglishWords.length >= 3) return false;

  return /[=<>~^_]|\\(?:int|sum|prod|lim|frac|dfrac|tfrac|begin|sim|approx|to|Rightarrow)/.test(
    trimmed
  );
}

/**
 * Repairs LLM-glued `$$` line boundaries (`So$$`, `Let$$`, `## Heading$$`, `$$---`),
 * auto-balances unclosed multi-line `$$` display blocks, unwraps `$...$` spans that swallowed
 * English prose / `**bold**`, and wraps bare standalone equation lines in `$$...$$`.
 * Fenced code/visual blocks (```` ```...``` ````) are left untouched.
 */
export function repairBrokenLatexAndDelimiters(raw: string): string {
  if (!raw) return '';
  // Split preserving ``` fenced blocks so JSON/SVG/chart/table/code fences are untouched
  const parts = String(raw).split(/(```[\s\S]*?```)/g);
  return parts
    .map((part) => {
      if (part.startsWith('```') && part.endsWith('```') && part.length >= 6) {
        return part;
      }
      return repairPlainSectionLatexAndDelimiters(part);
    })
    .join('');
}

function rewrapMathClausesInUnwrappedProse(text: string): string {
  // Split around markdown **bold** spans (preserving complete or orphan ** tokens untouched),
  // parenthetical English prefixes like `(it equals `, sentence stops `. `, commas `, `, and prose words
  const splitRegex =
    /(\*\*[^*]+\*\*|\*\*|(?:[.,;:]\s+|\(\s*(?:it\s+equals|where|since|for|with|and|or)\s+|(?<![\\A-Za-z])(?:the|and|but|so|let|then|thus|hence|since|because|call|these|those|this|that|split|near|equals|equal|diverges|diverge|converges|converge|continuous|bounded|integrand|substitute|substituting|evaluate|check|find|where|with|from|when|both|only|for|there|here|must|also|using|step|answer)(?![A-Za-z]))\s*)/gi;

  const pieces = text.split(splitRegex);
  return pieces
    .map((piece) => {
      if (!piece) return piece;
      if (piece.startsWith('**') || splitRegex.test(piece)) {
        splitRegex.lastIndex = 0;
        return piece;
      }
      splitRegex.lastIndex = 0;

      const trimmed = piece.trim();
      if (!trimmed) return piece;

      // Strip trailing punctuation `:`, `,`, `.`, `;`, `)` (only unmatched trailing `)`) outside math
      const punctMatch = trimmed.match(/^([\s\S]*?)([.,;:]+)$/);
      let core = punctMatch ? punctMatch[1].trim() : trimmed;
      let trailing = punctMatch ? punctMatch[2] : '';

      // Don't leave trailing unmatched `)` inside math if opening `(` was in prose (like `(it equals ... )`)
      const openParens = (core.match(/\(/g) || []).length;
      const closeParens = (core.match(/\)/g) || []).length;
      if (closeParens > openParens && core.endsWith(')')) {
        core = core.slice(0, -1).trimEnd();
        trailing = `)${trailing}`;
      }

      if (!core) return piece;

      const looksMathClause =
        /\\(?:(?:d|t)?frac|ln|log|int|sum|lim|sqrt|left|right|Rightarrow|to|infty|times|cdot|sim|approx|leq|le|geq|ge|neq|ne|big)\b/.test(
          core
        ) ||
        (/[=^_]/.test(core) && /[A-Za-z0-9]/.test(core));

      if (!looksMathClause) return piece;
      const leadingWs = piece.slice(0, piece.indexOf(trimmed));
      const trailingWs = piece.slice(piece.indexOf(trimmed) + trimmed.length);
      return `${leadingWs}$${core}$${trailing}${trailingWs}`;
    })
    .join('');
}

function unwrapBrokenInlineMathToken(inner: string): string {
  return rewrapMathClausesInUnwrappedProse(inner.trim());
}

function isProseContaminatedInlineMath(inner: string): boolean {
  if (!inner) return false;
  // Markdown bold `**` NEVER exists inside valid KaTeX
  if (/\*\*/.test(inner)) return true;

  // Never unwrap structured LaTeX environments (matrix, array, aligned, cases, etc.)
  if (/\\begin\{(?:matrix|pmatrix|bmatrix|vmatrix|array|aligned|cases)\}/.test(inner)) {
    return false;
  }

  // Strip explicit LaTeX \text{...}/\mathrm{...}, \begin/\end{...}, and \command names before counting prose words
  const stripped = inner
    .replace(/\\(?:begin|end)\{[A-Za-z*]+\}/g, ' ')
    .replace(/\\(?:text|mathrm|mathbf|operatorname|mathcal)\{[^{}]*\}/g, ' ')
    .replace(/\\[A-Za-z]+/g, ' ');

  const hitWords = stripped.match(PROSE_WORDS_INSIDE_MATH_RE) || [];
  if (hitWords.length >= 2) return true;

  // If sentence punctuation `.` / `:` + >= 3 multi-letter alphabetic words appear in raw math body
  const multiWords = (stripped.match(/\b[A-Za-z]{3,}\b/g) || []).filter(
    (w) => !['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'log', 'lim', 'max', 'min', 'exp', 'inf', 'sup', 'mod', 'det'].includes(w.toLowerCase())
  );
  if (multiWords.length >= 3 && /\s/.test(stripped)) return true;

  return false;
}

function repairLineProseInsideDollarSpans(line: string): string {
  if (!line.includes('$') || /^\s*\$\$/.test(line)) return line;

  // Split around inline `$ ... $` (avoiding `$$...$$`) and unwrap any span carrying `**` or multi-word prose
  const tokens = tokenizeMathDelimiters(line);
  let changed = false;
  const rebuilt = tokens
    .map((tok) => {
      if (tok.type === 'inline' && isProseContaminatedInlineMath(tok.value)) {
        changed = true;
        return unwrapBrokenInlineMathToken(tok.value);
      }
      if (tok.type === 'block') return `$$${tok.value}$$`;
      if (tok.type === 'inline') return `$${tok.value}$`;
      return tok.value;
    })
    .join('');

  if (!changed) {
    // Also guard against a stray single `$` followed by `**` / prose to the end of the line
    const firstSingle = rebuilt.search(/(?<!\\)(?<!\$)\$(?!\$)/);
    if (firstSingle !== -1) {
      const rest = rebuilt.slice(firstSingle + 1);
      // Only strip if there's NO matching `$` left in this line and `rest` contains `**` or prose words
      if (!/(?<!\\)(?<!\$)\$(?!\$)/.test(rest) && isProseContaminatedInlineMath(rest)) {
        return rebuilt.slice(0, firstSingle) + rest;
      }
    }
    return rebuilt;
  }

  return rebuilt;
}

function repairPlainSectionLatexAndDelimiters(section: string): string {
  let out = fixCorruptedLatexCommandHybrids(section);

  // 1. Pre-split glued `$$---` / `---$$`, headings ending with `$$`, and `Word$$` / `so$$` line tails
  const preLines: string[] = [];
  for (const rawLine of out.split('\n')) {
    let line = rawLine;

    // Split `$$---` or `---$$` glued HRs
    if (/^\s*\$\$\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      const hr = line.replace(/^\s*\$\$\s*/, '').trim();
      preLines.push('$$', '', hr);
      continue;
    }
    if (/^\s*(---+|\*\*\*+|___+)\s*\$\$\s*$/.test(line)) {
      const hr = line.replace(/\$\$\s*$/, '').trim();
      preLines.push(hr, '', '$$');
      continue;
    }

    // Strip orphan trailing `$$` from Markdown headings (`## Step 3 — Evaluate $A$ ...$$`)
    if (/^\s*#{1,6}\s+.*\$\$\s*$/.test(line)) {
      const ddCount = countUnescapedDoubleDollars(line);
      if (ddCount % 2 === 1) {
        line = line.replace(/\s*\$\$\s*$/, '');
      }
    }

    // Split trailing `$$` glued to end of prose (`So$$`, `Let$$`, `... so$$`)
    if (
      /\S\$\$\s*$/.test(line) &&
      !/^\s*\$\$/.test(line) &&
      !/\$\$\s*$/.test(line.trim()) === false
    ) {
      const trimmedRight = line.replace(/\s+$/, '');
      if (trimmedRight.endsWith('$$') && !trimmedRight.endsWith('\\$$')) {
        const prefix = trimmedRight.slice(0, -2);
        if (prefix.trim().length > 0 && countUnescapedDoubleDollars(prefix) % 2 === 0) {
          preLines.push(prefix.trimEnd(), '$$');
          continue;
        }
      }
    }

    // Split leading `$$` glued to equation when not closed on the same line (`$$I = \int...`)
    if (/^\s*\$\$\S/.test(line)) {
      const rest = line.replace(/^\s*\$\$/, '');
      if (countUnescapedDoubleDollars(rest) === 0) {
        preLines.push('$$', rest);
        continue;
      }
    }

    preLines.push(line);
  }

  // 2. Balance multi-line `$$` blocks across paragraph/heading/HR boundaries & unwrap prose-inside-$
  const balancedLines: string[] = [];
  let inDisplayBlock = false;
  let blockOpenOutIdx = -1;
  let blockEnvDepth = 0;
  let autoWrappedBareEnv = false;

  const closeOrDropOpenBlock = (insertBlankAfter: boolean) => {
    if (!inDisplayBlock || blockOpenOutIdx < 0) return;
    const bodyLines = balancedLines.slice(blockOpenOutIdx + 1);
    if (looksLikeMathBlockContent(bodyLines)) {
      balancedLines.push('$$');
      if (insertBlankAfter) balancedLines.push('');
    } else {
      // Remove orphan opening `$$`
      balancedLines.splice(blockOpenOutIdx, 1);
    }
    inDisplayBlock = false;
    blockOpenOutIdx = -1;
    blockEnvDepth = 0;
    autoWrappedBareEnv = false;
  };

  for (let idx = 0; idx < preLines.length; idx += 1) {
    const rawLine = preLines[idx];
    const trimmed = rawLine.trim();

    if (trimmed === '$$') {
      if (!inDisplayBlock) {
        inDisplayBlock = true;
        blockEnvDepth = 0;
        autoWrappedBareEnv = false;
        blockOpenOutIdx = balancedLines.length;
        balancedLines.push('$$');
      } else {
        const bodyLines = balancedLines.slice(blockOpenOutIdx + 1);
        if (bodyLines.every((l) => !l.trim())) {
          // Empty `$$ ... $$` -> remove orphan open marker
          balancedLines.splice(blockOpenOutIdx, bodyLines.length + 1);
        } else {
          balancedLines.push('$$');
        }
        inDisplayBlock = false;
        blockOpenOutIdx = -1;
        blockEnvDepth = 0;
        autoWrappedBareEnv = false;
      }
      continue;
    }

    if (inDisplayBlock) {
      if (/\\begin\{(?:aligned|cases|matrix|pmatrix|bmatrix|vmatrix|array)\}/.test(rawLine)) {
        blockEnvDepth += 1;
      }
      if (/\\end\{(?:aligned|cases|matrix|pmatrix|bmatrix|vmatrix|array)\}/.test(rawLine)) {
        blockEnvDepth = Math.max(0, blockEnvDepth - 1);
      }

      const isStructuralBreak =
        trimmed === '' ||
        /^[-*_]{3,}$/.test(trimmed) ||
        /^#{1,6}\s+/.test(trimmed) ||
        /^[-*•]\s+/.test(trimmed) ||
        /^\d+[.)]\s+/.test(trimmed);

      if (isStructuralBreak && (trimmed !== '' || blockEnvDepth === 0)) {
        closeOrDropOpenBlock(false);
        // Re-process current line outside display block
        idx -= 1;
        continue;
      }

      balancedLines.push(rawLine);
      if (autoWrappedBareEnv && blockEnvDepth === 0 && /\\end\{(?:aligned|cases|matrix|pmatrix|bmatrix|vmatrix|array)\}/.test(rawLine)) {
        balancedLines.push('$$');
        inDisplayBlock = false;
        blockOpenOutIdx = -1;
        autoWrappedBareEnv = false;
      }
      continue;
    }

    // Bare multi-line \begin{aligned|cases|matrix|...} without outer $$
    if (
      /^\\begin\{(?:aligned|cases|matrix|pmatrix|bmatrix|vmatrix|array)\}/.test(trimmed) &&
      !trimmed.includes('$$')
    ) {
      if (/\\end\{(?:aligned|cases|matrix|pmatrix|bmatrix|vmatrix|array)\}/.test(trimmed)) {
        balancedLines.push(`$$${trimmed}$$`);
        continue;
      }
      inDisplayBlock = true;
      autoWrappedBareEnv = true;
      blockEnvDepth = 1;
      blockOpenOutIdx = balancedLines.length;
      balancedLines.push('$$', rawLine);
      continue;
    }

    // Preserve LaTeX \begin{tabular}...\end{tabular} blocks untouched for QuestionTableView parsing
    if (!inDisplayBlock && /\\begin\{tabular\}/.test(trimmed)) {
      let endIdx = idx;
      while (endIdx < preLines.length && !/\\end\{tabular\}/.test(preLines[endIdx])) {
        balancedLines.push(preLines[endIdx]);
        endIdx += 1;
      }
      if (endIdx < preLines.length) {
        balancedLines.push(preLines[endIdx]);
      }
      idx = endIdx;
      continue;
    }

    // Outside multi-line `$$`: fix prose-inside-$ spans and standalone unwrapped raw equation lines
    let fixedLine = repairLineProseInsideDollarSpans(rawLine);
    if (isStandaloneRawLatexEquationLine(fixedLine)) {
      fixedLine = `$$${sanitizeInsideDelimitedMath(fixedLine.trim())}$$`;
    }
    balancedLines.push(fixedLine);
  }

  if (inDisplayBlock) {
    closeOrDropOpenBlock(false);
  }

  out = balancedLines.join('\n');

  // Re-normalize single-space gaps cleanly after structural splits
  return out;
}

/**
 * Normalizes ALOC and JAMB mixed HTML/Unicode/LaTeX/plain-text math and emphasis notation
 * into standard KaTeX (`$...$` / `$$...$$`) and safe inline emphasis tokens while preserving
 * binary math operators like `x * y` and `(2*3)*5`, and protecting existing `$...$` blocks.
 */
export function normalizeAlocMathAndMarkup(raw: string): string {
  if (!raw) return '';

  const preEntities = convertMathMlBlocksToLatex(String(raw))
    // Strip invisible Word/OCR equation artifacts
    .replace(/[\u2061\u200B\u200E\u200F\uFEFF]/g, '')
    // Decode common HTML entities found in ALOC harvests
    .replace(/&nbsp;/gi, ' ')
    .replace(/&times;/gi, '×')
    .replace(/&divide;/gi, '÷')
    .replace(/&deg;/gi, '°')
    .replace(/&plusmn;/gi, '±')
    .replace(/&le;/gi, '≤')
    .replace(/&ge;/gi, '≥')
    .replace(/&ne;/gi, '≠')
    .replace(/&radic;/gi, '√')
    .replace(/&pi;/gi, 'π')
    .replace(/&theta;/gi, 'θ')
    .replace(/&alpha;/gi, 'α')
    .replace(/&beta;/gi, 'β')
    // Repair known ALOC typos in HTML tags (e.g. `10sup>-4</sup>`, `<sp>`, `<u>...</a>`)
    .replace(/([a-zA-Z0-9\)\]])sup>/gi, '$1<sup>')
    .replace(/([a-zA-Z0-9\)\]])sub>/gi, '$1<sub>')
    .replace(/<sp>/gi, '<sup>')
    .replace(/<\/sup(?![a-zA-Z>])/gi, '</sup>')
    .replace(/<\/sub(?![a-zA-Z>])/gi, '</sub>')
    .replace(/<u>([^<]*?)<\/a>/gi, '<u>$1</u>')
    .replace(/<b>([^<]*?)<\/n>/gi, '<b>$1</b>')
    .replace(/<br(?=[A-Z])/gi, '\n')
    // Strip ALOC special mathematical brackets 〖25〗 or dangling 〖 / 〗
    .replace(/〖([^〗]*)〗/g, '$1')
    .replace(/[〖〗]/g, '')
    // Convert <br> and <p> tags to clean newlines
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<\/?p[^>]*>/gi, '')
    // Convert double-escaped or single-escaped LaTeX delimiters & commands `\\(...\\)` / `\\frac`
    .replace(
      /\\\\(dfrac|tfrac|frac|sqrt|times|div|cdot|circ|pm|le|leq|ge|geq|neq|ne|approx|infty|pi|theta|alpha|beta|gamma|delta|Delta|lambda|mu|rho|sigma|omega|Omega|phi|sin|cos|tan|sec|csc|cot|exp|log|ln|lim|sum|prod|int|partial|to|rightarrow|leftarrow|rightleftharpoons|implies|iff|therefore|because|angle|triangle|perp|parallel|left|right|text|mathrm|mathbf|overline|underline|vec|hat|bar|begin|end)\b/g,
      '\\$1'
    )
    .replace(/\\\\\[([\s\S]*?)\\\\\]/g, '$$$$$1$$$$')
    .replace(/\\\[([\s\S]*?)\\\]/g, '$$$$$1$$$$')
    .replace(/\\\\\(([\s\S]*?)\\\\\)/g, '$$$1$$')
    .replace(/\\\(([\s\S]*?)\\\)/g, '$$$1$$')
    // Repair OCR double underscores on calculus operators (e.g. `∫__(1)^(3)` -> `∫_(1)^(3)`)
    .replace(/([∫∑∏]|\\(?:int|sum|prod))\s*__+/g, '$1_');

  // Stage A5: repair corrupted LaTeX commands, glued `$$`, prose-inside-$, and unwrapped equation lines
  const pre = repairBrokenLatexAndDelimiters(preEntities);

  // Tokenize balanced $$...$$ and $...$ spans left-to-right so pre-delimited KaTeX stays intact
  // (after sanitizing Unicode math leaks) while unprotected segments anywhere in a mixed string are normalized cleanly.
  const tokens = tokenizeMathDelimiters(pre);
  const normalizedTokens: MathDelimiterToken[] = tokens.map((tok) => {
    if (tok.type === 'block' || tok.type === 'inline') {
      return { type: tok.type, value: sanitizeInsideDelimitedMath(tok.value) };
    }
    return { type: 'text', value: normalizeUnprotectedSegment(tok.value) };
  });

  // Collapse consecutive inline tokens with no separating text into a single `$...$` span so `$$` never forms accidentally
  const mergedTokens: MathDelimiterToken[] = [];
  for (const tok of normalizedTokens) {
    const prev = mergedTokens[mergedTokens.length - 1];
    if (prev && prev.type === 'inline' && tok.type === 'inline') {
      if (/\^[^{\s]+$|\}$/.test(prev.value) && tok.value.startsWith('^')) {
        prev.value = `{${prev.value}}${tok.value}`;
      } else if (/\\[A-Za-z]+$/.test(prev.value) && /^[A-Za-z]/.test(tok.value)) {
        prev.value = `${prev.value} ${tok.value}`;
      } else {
        prev.value = `${prev.value}${tok.value}`;
      }
    } else {
      mergedTokens.push({ ...tok });
    }
  }

  let out = mergedTokens
    .map((tok) => {
      if (tok.type === 'block') return `$$${tok.value}$$`;
      if (tok.type === 'inline') return `$${tok.value}$`;
      return tok.value;
    })
    .join('');

  // Merge chained adjacent KaTeX blocks separated by multiplication/division
  let prevOut = '';
  while (prevOut !== out) {
    prevOut = out;
    out = out.replace(/\$([^$\n]+)\$\s*×\s*\$([^$\n]+)\$/g, (_, a, b) => `$${a} \\times ${b}$`);
    out = out.replace(/\$([^$\n]+)\$\s*÷\s*\$([^$\n]+)\$/g, (_, a, b) => `$${a} \\div ${b}$`);
  }

  // Convert HTML <b>/<strong> and <i>/<em> to markdown equivalents
  out = out
    .replace(/<(?:b|strong)>([\s\S]*?)<\/(?:b|strong)>/gi, '**$1**')
    .replace(/<(?:i|em)>([\s\S]*?)<\/(?:i|em)>/gi, '*$1*');

  return out;
}

const ASCII_TO_UNICODE_SUP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '−': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  'n': 'ⁿ',
  'i': 'ⁱ',
  'a': 'ᵃ',
  'b': 'ᵇ',
  'c': 'ᶜ',
  'd': 'ᵈ',
  'e': 'ᵉ',
  'x': 'ˣ',
  'y': 'ʸ',
};

const ASCII_TO_UNICODE_SUB: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '−': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
  'a': 'ₐ',
  'e': 'ₑ',
  'o': 'ₒ',
  'x': 'ₓ',
  'h': 'ₕ',
  'k': 'ₖ',
  'l': 'ₗ',
  'm': 'ₘ',
  'n': 'ₙ',
  'p': 'ₚ',
  's': 'ₛ',
  't': 'ₜ',
};

function toUnicodeSuperscript(rawExp: string): string {
  const trimmed = rawExp.trim();
  if (!trimmed) return '';
  if (trimmed === '\\circ' || trimmed === 'circ' || trimmed === '°') return '°';
  const chars = Array.from(trimmed);
  if (chars.every((ch) => ch in ASCII_TO_UNICODE_SUP)) {
    return chars.map((ch) => ASCII_TO_UNICODE_SUP[ch]).join('');
  }
  return `^(${trimmed})`;
}

function toUnicodeSubscript(rawSub: string): string {
  const trimmed = rawSub.trim();
  if (!trimmed) return '';
  const chars = Array.from(trimmed);
  if (chars.every((ch) => ch in ASCII_TO_UNICODE_SUB)) {
    return chars.map((ch) => ASCII_TO_UNICODE_SUB[ch]).join('');
  }
  return `_(${trimmed})`;
}

/**
 * Produces clean plain text with crisp Unicode math, chemistry, and geometry symbols
 * for Canvas PNG snapshots and share previews (handles nested `\frac`, `\sqrt`, `\mathrm`,
 * chemical subscripts like `H₂SO₄`, exponents like `x²`, Greek symbols, and geometry notation).
 */
export function stripMathToReadableText(raw: string): string {
  if (!raw) return '';
  let out = normalizeAlocMathAndMarkup(raw)
    .replace(/\$\$/g, '')
    .replace(/\$/g, '')
    .replace(/\\left\s*([()[\]{}|.])/g, '$1')
    .replace(/\\right\s*([()[\]{}|.])/g, '$1')
    .replace(/\\(?:text|mathrm|mathbf|mathit|mathsf|mathtt|operatorname)\{([^{}]*)\}/g, '$1');

  // Iteratively unwrap nested \text / \mathrm / \frac / \sqrt / supers / subs (up to 4 nesting levels)
  for (let pass = 0; pass < 4; pass += 1) {
    out = out
      .replace(/\\(?:text|mathrm|mathbf|mathit|mathsf|mathtt|operatorname)\{([^{}]*)\}/g, '$1')
      .replace(/\^\{([^{}]+)\}/g, (_, exp) => toUnicodeSuperscript(String(exp)))
      .replace(/_\{([^{}]+)\}/g, (_, sub) => toUnicodeSubscript(String(sub)))
      .replace(/\\sqrt\[([^{}\]]+)\]\{([^{}]*)\}/g, (_, root, inner) => {
        const sup = toUnicodeSuperscript(String(root));
        return `${sup}√(${inner})`;
      })
      .replace(/\\sqrt\{([^{}]*)\}/g, (_, inner) => {
        const cleanInner = String(inner).trim();
        return /^[A-Za-z0-9]+$/.test(cleanInner) ? `√${cleanInner}` : `√(${cleanInner})`;
      })
      .replace(/\\(?:d|t)?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, num, den) => {
        const n = String(num).trim();
        const d = String(den).trim();
        const nWrap = /^[A-Za-z0-9⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉.]+$/.test(n) ? n : `(${n})`;
        const dWrap = /^[A-Za-z0-9⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉.]+$/.test(d) ? d : `(${d})`;
        return `${nWrap}/${dWrap}`;
      });
  }

  out = out
    .replace(/\\times\b/g, '×')
    .replace(/\\div\b/g, '÷')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\circ\b/g, '°')
    .replace(/\\degree\b/g, '°')
    .replace(/\\pm\b/g, '±')
    .replace(/\\mp\b/g, '∓')
    .replace(/\\(?:neq|ne)\b/g, '≠')
    .replace(/\\(?:leq|le)\b/g, '≤')
    .replace(/\\(?:geq|ge)\b/g, '≥')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\equiv\b/g, '≡')
    .replace(/\\propto\b/g, '∝')
    .replace(/\\infty\b/g, '∞')
    .replace(/\\partial\b/g, '∂')
    .replace(/\\(?:rightarrow|to|longrightarrow)\b/g, '→')
    .replace(/\\(?:leftarrow|gets)\b/g, '←')
    .replace(/\\(?:rightleftharpoons|leftrightarrow|Leftrightarrow)\b/g, '⇌')
    .replace(/\\Rightarrow\b/g, '⇒')
    .replace(/\\angle\b/g, '∠')
    .replace(/\\triangle\b/g, '△')
    .replace(/\\perp\b/g, '⊥')
    .replace(/\\parallel\b/g, '∥')
    .replace(/\\therefore\b/g, '∴')
    .replace(/\\because\b/g, '∵')
    .replace(/\\pi\b/g, 'π')
    .replace(/\\theta\b/g, 'θ')
    .replace(/\\alpha\b/g, 'α')
    .replace(/\\beta\b/g, 'β')
    .replace(/\\gamma\b/g, 'γ')
    .replace(/\\delta\b/g, 'δ')
    .replace(/\\Delta\b/g, 'Δ')
    .replace(/\\epsilon\b/g, 'ε')
    .replace(/\\lambda\b/g, 'λ')
    .replace(/\\mu\b/g, 'μ')
    .replace(/\\rho\b/g, 'ρ')
    .replace(/\\sigma\b/g, 'σ')
    .replace(/\\tau\b/g, 'τ')
    .replace(/\\phi\b/g, 'φ')
    .replace(/\\omega\b/g, 'ω')
    .replace(/\\Omega\b/g, 'Ω')
    .replace(/\\sum\b/g, '∑')
    .replace(/\\prod\b/g, '∏')
    .replace(/\\int_([^{\s]+)\^([^{\s]+)/g, '∫_$1^$2')
    .replace(/\\int\b/g, '∫')
    .replace(/\\log\b/g, 'log')
    .replace(/\\ln\b/g, 'ln')
    .replace(/\\sin\b/g, 'sin')
    .replace(/\\cos\b/g, 'cos')
    .replace(/\\tan\b/g, 'tan')
    .replace(/\^(\\circ|°)/g, '°')
    .replace(/\^([0-9+-]+)/g, (_, exp) => toUnicodeSuperscript(String(exp)))
    .replace(/\^([ni])\b/g, (_, exp) => toUnicodeSuperscript(String(exp)))
    .replace(/_([0-9+-]+)/g, (_, sub) => toUnicodeSubscript(String(sub)))
    .replace(/_([aehklmnpstox])\b/g, (_, sub) => toUnicodeSubscript(String(sub)))
    .replace(/\\[,;:!]\s*/g, ' ')
    .replace(/\\quad\b/g, ' ')
    .replace(/\\qquad\b/g, '  ')
    .replace(/<\/?u>/gi, '')
    .replace(/\*\*(.*?)\*\*/g, '$1');

  return out;
}

/**
 * Stabilizes partial markdown/KaTeX text during live SSE streaming so unclosed `$$`, `$`, or code fences
 * never flash raw broken delimiters across the rest of the preview bubble.
 */
export function stabilizeStreamingMathPreview(rawPartial: string): string {
  if (!rawPartial) return '';
  let out = fixCorruptedLatexCommandHybrids(String(rawPartial).replace(/\r\n/g, '\n'));

  // 1. Handle unclosed triple-backtick fences at the streaming tail
  const fenceMatches = [...out.matchAll(/```([^\n]*)/g)];
  if (fenceMatches.length % 2 === 1) {
    const lastFence = fenceMatches[fenceMatches.length - 1];
    const fenceIdx = lastFence.index ?? 0;
    const fenceLang = (lastFence[1] || '').trim().toLowerCase();
    if (fenceLang === 'math' || fenceLang === 'latex') {
      out = `${out.replace(/\\$/, '')}\n\`\`\``;
    } else if (/^(chart|pie|bar|line|graph|number-line|diagram|shape|svg|table)$/.test(fenceLang)) {
      // Hold back partial visual JSON/SVG payload until its closing ``` arrives so partial tags don't flash
      out = out.slice(0, fenceIdx).trimEnd();
    } else {
      out = `${out}\n\`\`\``;
    }
  }

  // 2. Check trailing unclosed `$$` display block after completed `$$...$$` / fences
  const withoutCompleted = out
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\$\$[\s\S]*?\$\$/g, '');
  const unclosedDoubleIdx = withoutCompleted.lastIndexOf('$$');
  if (unclosedDoubleIdx !== -1) {
    // Only operate on the raw tail if the very last `$$` in `out` is truly unclosed
    const realDoubleMatches = [...out.matchAll(/(?<!\\)\$\$/g)];
    if (realDoubleMatches.length % 2 === 1) {
      const lastStart = realDoubleMatches[realDoubleMatches.length - 1].index ?? 0;
      const tailBody = out.slice(lastStart + 2);
      if (!tailBody.trim()) {
        out = out.slice(0, lastStart).trimEnd();
      } else {
        const cleanedTail = tailBody.replace(/\\$/, '');
        const openBraces =
          (cleanedTail.match(/(?<!\\)\{/g) || []).length -
          (cleanedTail.match(/(?<!\\)\}/g) || []).length;
        const braceClose = openBraces > 0 && openBraces <= 4 ? '}'.repeat(openBraces) : '';
        out = `${out.slice(0, lastStart + 2)}${cleanedTail}${braceClose}\n$$`;
      }
    }
  }

  // 3. Check trailing unclosed single `$` on the final non-block line
  const lastNewline = out.lastIndexOf('\n');
  const head = lastNewline >= 0 ? out.slice(0, lastNewline + 1) : '';
  let tailLine = lastNewline >= 0 ? out.slice(lastNewline + 1) : out;

  const lineTokens = tokenizeMathDelimiters(tailLine);
  const lastTok = lineTokens[lineTokens.length - 1];
  if (lastTok && lastTok.type === 'text') {
    const straySingleIdx = lastTok.value.search(/(?<!\\)(?<!\$)\$(?!\$)/);
    if (straySingleIdx !== -1) {
      const partialMath = lastTok.value.slice(straySingleIdx + 1);
      // Avoid touching currency amounts like `$50`
      if (partialMath && !/^\d[\d,.]*(?:\s|$)/.test(partialMath)) {
        const cleaned = partialMath.replace(/\\$/, '');
        const openBraces =
          (cleaned.match(/(?<!\\)\{/g) || []).length -
          (cleaned.match(/(?<!\\)\}/g) || []).length;
        const braceClose = openBraces > 0 && openBraces <= 3 ? '}'.repeat(openBraces) : '';
        const replacedLast = `${lastTok.value.slice(0, straySingleIdx)}$${cleaned}${braceClose}$`;
        tailLine =
          lineTokens
            .slice(0, -1)
            .map((t) => (t.type === 'block' ? `$$${t.value}$$` : t.type === 'inline' ? `$${t.value}$` : t.value))
            .join('') + replacedLast;
        out = `${head}${tailLine}`;
      }
    }
  }

  return out;
}

