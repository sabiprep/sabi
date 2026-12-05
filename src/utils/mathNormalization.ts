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
  return false;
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

  // Convert scientific notation with HTML <sup>: `7.14 x 10<sup>-3</sup>` -> `$7.14 \times 10^{-3}$`
  out = out.replace(
    /(\d+(?:\.\d+)?)\s*(?:[xX×])\s*10\s*<sup>\s*([+-−]?\d+)\s*<\/sup>/g,
    (_, coeff, exp) => {
      const cleanExp = String(exp).replace(/−/g, '-').trim();
      return `$${coeff} \\times 10^{${cleanExp}}$`;
    }
  );

  // Convert base<sup>exponent</sup> and standalone <sup>exponent</sup> to KaTeX
  out = out
    .replace(/(\([^()]+\)|[a-zA-Z0-9\]]+)\s*<sup>(.*?)<\/sup>/gi, (_, base, exp) => {
      const cleanExp = String(exp).replace(/−/g, '-').trim();
      return `$${base}^{${cleanExp}}$`;
    })
    .replace(/<sup>(.*?)<\/sup>/gi, (_, exp) => {
      const cleanExp = String(exp).replace(/−/g, '-').trim();
      return `$^{${cleanExp}}$`;
    })
    // Convert base<sub>subscript</sub> and standalone <sub>subscript</sub> to KaTeX
    .replace(/([a-zA-Z0-9\)\]]+)\s*<sub>(.*?)<\/sub>/gi, (_, base, sub) => {
      const cleanSub = String(sub).trim();
      return `$${base}_{${cleanSub}}$`;
    })
    .replace(/<sub>(.*?)<\/sub>/gi, (_, sub) => {
      const cleanSub = String(sub).trim();
      return `$_{${cleanSub}}$`;
    });

  // Convert explicit ALOC logarithm base notation: `log_(10) x`, `log_(3)18`, `log_b(x)`
  out = out.replace(
    /\blog_\(\s*([A-Za-z0-9]+)\s*\)\s*/g,
    (_, base) => `$\\log_{${base}}$ `
  );
  out = out.replace(
    /\blog_([A-Za-z0-9]+)\s*\(([^()]+)\)/g,
    (_, base, arg) => `$\\log_{${base}}(${arg})$`
  );
  out = out.replace(
    /\blog_([A-Za-z0-9]+)(?=\s|$|[.,;:])/g,
    (_, base) => `$\\log_{${base}}$`
  );

  // Convert definite/indefinite integrals: `∫_(0)^(π/2) sin x dx` or `∫(sin x + 2)dx`
  out = out.replace(
    /∫\s*_\(([^)]+)\)\s*\^\(([^)]+)\)\s*([^\n=]+?)\s*d([a-zA-Z])\b/g,
    (_, lower, upper, expr, variable) => {
      const cleanExpr = String(expr)
        .replace(/−/g, '-')
        .replace(/\bsin\b/g, '\\sin ')
        .replace(/\bcos\b/g, '\\cos ')
        .replace(/\btan\b/g, '\\tan ');
      return `$\\int_{${lower.trim()}}^{${upper.trim()}} ${cleanExpr.trim()}\\,d${variable}$`;
    }
  );
  out = out.replace(
    /∫\s*(\([^)]+\)|[a-zA-Z0-9+\-−\s^()]+?)\s*(?:δ|d)([a-zA-Z])\b/g,
    (_, expr, variable) => {
      const cleanExpr = String(expr)
        .replace(/−/g, '-')
        .replace(/\bsin\s*/g, '\\sin ')
        .replace(/\bcos\s*/g, '\\cos ')
        .replace(/\btan\s*/g, '\\tan ');
      return `$\\int ${cleanExpr.trim()}\\,d${variable}$`;
    }
  );

  // Convert Unicode superscripts & subscripts outside `$...$` (e.g. `1s²2s²2p⁴`, `CO₂`, `dm³`, `CₙH₂ₙ₊₂`, `10⁻¹¹`)
  const supRegex = new RegExp(`(\\([^()]+\\)|[A-Za-z0-9\\]]+)([${SUPERSCRIPT_CHAR_CLASS}]+)`, 'g');
  const subRegex = new RegExp(`(\\([^()]+\\)|[A-Za-z\\]]+)([${SUBSCRIPT_CHAR_CLASS}]+)`, 'g');
  out = out.replace(
    supRegex,
    (_, base, supSeq) => `$${base}^{${convertUnicodeSup(supSeq)}}$`
  );
  out = out.replace(
    subRegex,
    (_, base, subSeq) => `$${base}_{${convertUnicodeSub(subSeq)}}$`
  );

  // Convert degree notation typos (`50o` in `angle of 50o` or `27°C`)
  out = out.replace(/\b(\d+(?:\.\d+)?)o\b/g, '$$$1^\\circ$$');
  out = out.replace(/(\d+(?:\.\d+)?)\s*°\s*([CFK])\b/g, '$$$1^\\circ\\text{$2}$$');
  out = out.replace(/(\d+(?:\.\d+)?)\s*°(?!\s*[CFK])/g, '$$$1^\\circ$$');

  // Convert compound & simple scientific units (`m/s2`, `ms-2`, `g/cm3`, `mol/dm3`, `kg/m3`, `250cm3`, `89.6 dm3`, `10 cm2`)
  out = out.replace(
    /\b(m\/s|km\/h|g\/cm|kg\/m|mol\/dm|J\/kg|N\/m)([23])\b/g,
    (_, unit, pow) => `$\\text{${unit}}^{${pow}}$`
  );
  out = out.replace(
    /\b(m|cm|mm|dm|km|s)(?:\^?(-[123]))\b/g,
    (_, unit, pow) => `$\\text{${unit}}^{${pow}}$`
  );
  out = out.replace(
    /\b(\d+(?:\.\d+)?\s*)(cm|mm|dm|km|m)([23])\b/g,
    (_, num, unit, pow) => `${num}$\\text{${unit}}^{${pow}}$`
  );

  // Convert known chemical formulas (`H2SO4`, `CO2`, `H2O`, `CaCO3`) into crisp upright Roman KaTeX
  out = out.replace(KNOWN_CHEM_FORMULAS, (formula) => {
    const tex = formula.replace(/([A-Za-z\)])(\d+)/g, '$1_{$2}');
    return `$\\mathrm{${tex}}$`;
  });

  // Convert parenthesized polynomial exponents like `(2x + 1)3` -> `$(2x + 1)^{3}$`
  out = out.replace(
    /\(([0-9a-zA-Z+\-−\s]+)\)([234])\b/g,
    (_, inner, pow) => `$(${inner})^{${pow}}$`
  );

  // Convert plain-text base^(exp) and base^exp expressions: `1.5^x`, `a^m`, `10^-4`, `16^(0.16)`, `((Q(R-T))/15)^(1/3)`
  out = out.replace(
    /(\((?:[^()]|\([^()]*\))+\)|[A-Za-z0-9]+(?:\.[0-9]+)?)\^\(([^()]+)\)/g,
    (_, base, exp) => `$${base}^{${String(exp).replace(/−/g, '-').trim()}}$`
  );
  out = out.replace(
    /\b(\d+(?:\.\d+)?|[A-Za-z])\^([+-]?\d+(?:\.\d+)?|[A-Za-z](?:[+-]\d+)?)\b/g,
    (_, base, exp) => `$${base}^{${exp}}$`
  );

  // Convert square root notation `√(x+1)`, `√3`, `sqrt(x)`
  out = out.replace(/√\(([^)]+)\)/g, '$\\sqrt{$1}$');
  out = out.replace(/√(\d+[a-zA-Z]*)/g, '$\\sqrt{$1}$');
  out = out.replace(/\bsqrt\(([^)]+)\)/gi, '$\\sqrt{$1}$');

  // Wrap remaining raw LaTeX commands outside `$...$` even when `$` exists elsewhere in the string
  const subParts = out.split(/(\$\$[\s\S]*?\$\$|\$[^$]*\$)/g);
  out = subParts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;
      return part
        .replace(
          /(\\begin\{(?:pmatrix|vmatrix|bmatrix|matrix)\}[\s\S]*?\\end\{(?:pmatrix|vmatrix|bmatrix|matrix)\})/g,
          '$$$1$$'
        )
        .replace(
          /(\\(?:frac\{[^{}]+\}\{[^{}]+\}|sqrt\{[^{}]+\}|theta|pi|alpha|beta|pm|le|ge|neq|times|div|rightarrow|rightleftharpoons))/g,
          '$$$1$$'
        );
    })
    .join('');

  return out;
}

/**
 * Normalizes ALOC and JAMB mixed HTML/Unicode/LaTeX/plain-text math and emphasis notation
 * into standard KaTeX (`$...$` / `$$...$$`) and safe inline emphasis tokens while preserving
 * binary math operators like `x * y` and `(2*3)*5`, and protecting existing `$...$` blocks.
 */
export function normalizeAlocMathAndMarkup(raw: string): string {
  if (!raw) return '';

  let pre = String(raw)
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
    // Strip ALOC special mathematical brackets 〖25〗 or dangling 〖 / 〗
    .replace(/〖([^〗]*)〗/g, '$1')
    .replace(/[〖〗]/g, '')
    // Convert <br> and <p> tags to clean newlines
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<\/?p[^>]*>/gi, '')
    // Convert double-escaped or single-escaped LaTeX delimiters & commands `\\(...\\)` / `\\frac`
    .replace(
      /\\\\(frac|sqrt|times|div|pm|le|ge|neq|pi|theta|alpha|beta|sin|cos|tan|log|ln|sum|int|rightarrow|leftarrow|rightleftharpoons|text|mathrm|begin|end)\b/g,
      '\\$1'
    )
    .replace(/\\\\\[([\s\S]*?)\\\\\]/g, '$$$$$1$$$$')
    .replace(/\\\[([\s\S]*?)\\\]/g, '$$$$$1$$$$')
    .replace(/\\\\\(([\s\S]*?)\\\\\)/g, '$$$1$$')
    .replace(/\\\(([\s\S]*?)\\\)/g, '$$$1$$');

  // Split by existing $$...$$ and $...$ spans so pre-delimited KaTeX stays intact
  // while unprotected segments anywhere in a mixed string are still normalized!
  const tokenPattern = /(\$\$[\s\S]*?\$\$|\$[^$]{1,400}?\$)/g;
  const segments = pre.split(tokenPattern);
  const processedSegments = segments.map((seg, idx) => {
    // Odd indices are captured `$...$` or `$$...$$` tokens
    if (idx % 2 === 1) {
      if (seg.startsWith('$$') && seg.endsWith('$$')) {
        return seg;
      }
      if (seg.startsWith('$') && seg.endsWith('$')) {
        const inner = seg.slice(1, -1);
        if (isCurrencyLikeDollarSpan(inner)) {
          return normalizeUnprotectedSegment(seg);
        }
        return seg;
      }
    }
    return normalizeUnprotectedSegment(seg);
  });

  let out = processedSegments.join('');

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
