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

  // Wrap remaining raw LaTeX commands outside `$...$` even when `$` exists elsewhere in the string
  out = applyOutsideMath(out, (plain) =>
    plain
      .replace(
        /(\\begin\{(?:pmatrix|vmatrix|bmatrix|matrix|aligned|cases)\}[\s\S]*?\\end\{(?:pmatrix|vmatrix|bmatrix|matrix|aligned|cases)\})/g,
        '$$$1$$'
      )
      .replace(
        /(\\(?:(?:d|t)?frac\{[^{}]+\}\{[^{}]+\}|sqrt(?:\[[^{}\]]+\])?\{[^{}]+\}|(?:int|sum|prod)(?![A-Za-z])(?:_\{[^{}]+\})?(?:\^\{[^{}]+\})?|lim_\{[^{}]+\}|(?:partial|theta|pi|alpha|beta|gamma|delta|Delta|lambda|omega|Omega|pm|leq|le|geq|ge|neq|ne|approx|times|div|cdot|circ|infty|rightleftharpoons|rightarrow|leftarrow|therefore|because|implies|iff|to)(?![A-Za-z])))/g,
        '$$$1$$'
      )
  );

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

/**
 * Normalizes ALOC and JAMB mixed HTML/Unicode/LaTeX/plain-text math and emphasis notation
 * into standard KaTeX (`$...$` / `$$...$$`) and safe inline emphasis tokens while preserving
 * binary math operators like `x * y` and `(2*3)*5`, and protecting existing `$...$` blocks.
 */
export function normalizeAlocMathAndMarkup(raw: string): string {
  if (!raw) return '';

  const pre = convertMathMlBlocksToLatex(String(raw))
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
    .replace(/\\\(([\s\S]*?)\\\)/g, '$$$1$$');

  // Tokenize balanced $$...$$ and $...$ spans left-to-right so pre-delimited KaTeX stays intact
  // while unprotected segments anywhere in a mixed string are normalized without adjacent-$$ collisions.
  const tokens = tokenizeMathDelimiters(pre);
  const normalizedTokens: MathDelimiterToken[] = tokens.map((tok) => {
    if (tok.type === 'block' || tok.type === 'inline') {
      return tok;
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
