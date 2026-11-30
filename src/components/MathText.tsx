import React from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

interface MathTextProps {
  text: string;
  className?: string;
}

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
};

function convertUnicodeSup(seq: string): string {
  return seq
    .split('')
    .map(ch => UNICODE_SUPERSCRIPT_MAP[ch] ?? ch)
    .join('');
}

function convertUnicodeSub(seq: string): string {
  return seq
    .split('')
    .map(ch => UNICODE_SUBSCRIPT_MAP[ch] ?? ch)
    .join('');
}

/**
 * Normalizes ALOC and JAMB mixed HTML/Unicode/LaTeX/plain-text math and emphasis notation
 * into standard KaTeX ($...$ / $$...$$) and safe inline emphasis tokens while preserving
 * binary math operators like `x * y` and `(2*3)*5`.
 */
export function normalizeAlocMathAndMarkup(raw: string): string {
  if (!raw) return '';

  let out = String(raw)
    // 1. Decode common HTML entities found in ALOC harvests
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
    // 2. Repair known ALOC typos in HTML tags (e.g. `10sup>-4</sup>`, `<sp>`, `<u>...</a>`)
    .replace(/([a-zA-Z0-9\)\]])sup>/gi, '$1<sup>')
    .replace(/([a-zA-Z0-9\)\]])sub>/gi, '$1<sub>')
    .replace(/<sp>/gi, '<sup>')
    .replace(/<\/sup(?![a-zA-Z>])/gi, '</sup>')
    .replace(/<\/sub(?![a-zA-Z>])/gi, '</sub>')
    .replace(/<u>([^<]*?)<\/a>/gi, '<u>$1</u>')
    // 3. Strip ALOC special mathematical brackets 〖25〗 -> 25
    .replace(/〖(.*?)〗/g, '$1')
    // 4. Convert <br> and <p> tags to clean newlines
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<\/?p[^>]*>/gi, '')
    // 5. Convert LaTeX \(...\) and \[...\] delimiters to $...$ and $$...$$
    .replace(/\\\[(.*?)\\\]/gs, '$$$$$1$$$$')
    .replace(/\\\((.*?)\\\)/gs, '$$$1$$');

  // 6. Convert scientific notation with HTML <sup>: `7.14 x 10<sup>-3</sup>` -> `$7.14 \times 10^{-3}$`
  out = out.replace(
    /(\d+(?:\.\d+)?)\s*(?:[xX×])\s*10\s*<sup>\s*([+-−]?\d+)\s*<\/sup>/g,
    (_, coeff, exp) => {
      const cleanExp = String(exp).replace(/−/g, '-').trim();
      return `$${coeff} \\times 10^{${cleanExp}}$`;
    }
  );

  // 7. Convert base<sup>exponent</sup> and standalone <sup>exponent</sup> to KaTeX
  out = out
    .replace(/(\([^()]+\)|[a-zA-Z0-9\]]+)\s*<sup>(.*?)<\/sup>/gi, (_, base, exp) => {
      const cleanExp = String(exp).replace(/−/g, '-').trim();
      return `$${base}^{${cleanExp}}$`;
    })
    .replace(/<sup>(.*?)<\/sup>/gi, (_, exp) => {
      const cleanExp = String(exp).replace(/−/g, '-').trim();
      return `$^{${cleanExp}}$`;
    })
    // 8. Convert base<sub>subscript</sub> and standalone <sub>subscript</sub> to KaTeX
    .replace(/([a-zA-Z0-9\)\]]+)\s*<sub>(.*?)<\/sub>/gi, (_, base, sub) => {
      const cleanSub = String(sub).trim();
      return `$${base}_{${cleanSub}}$`;
    })
    .replace(/<sub>(.*?)<\/sub>/gi, (_, sub) => {
      const cleanSub = String(sub).trim();
      return `$_{${cleanSub}}$`;
    });

  // 9. Merge adjacent KaTeX blocks separated by multiplication/division (e.g. `$(81/16)^{-1/4}$ × $2^{-1}$`)
  out = out.replace(/\$([^$]+)\$\s*×\s*\$([^$]+)\$/g, (_, a, b) => `$${a} \\times ${b}$`);
  out = out.replace(/\$([^$]+)\$\s*÷\s*\$([^$]+)\$/g, (_, a, b) => `$${a} \\div ${b}$`);

  // 10. Convert Unicode superscripts & subscripts outside existing $...$ (e.g. `1s²2s²2p⁴`, `CO₂`, `dm³`)
  out = out.replace(
    /([A-Za-z0-9\)\]])([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ]+)/g,
    (_, base, supSeq) => `$${base}^{${convertUnicodeSup(supSeq)}}$`
  );
  out = out.replace(
    /([A-Za-z\)\]])([₀₁₂₃₄₅₆₇₈₉]+)/g,
    (_, base, subSeq) => `$${base}_{${convertUnicodeSub(subSeq)}}$`
  );

  // 11. Convert ALOC degree notation typos (`50o` in `angle of 50o` or `27°C`)
  out = out.replace(/\b(\d+(?:\.\d+)?)o\b/g, '$$$1^\\circ$$');
  out = out.replace(/(\d+(?:\.\d+)?)\s*°\s*([CFK])\b/g, '$$$1^\\circ\\text{$2}$$');
  out = out.replace(/(\d+(?:\.\d+)?)\s*°(?!\s*[CFK])/g, '$$$1^\\circ$$');

  // 12. Convert plain-text unit exponents like `10 cm2`, `250cm3`, `89.6 dm3`, `m/s2`
  out = out.replace(
    /\b(\d+(?:\.\d+)?\s*)(cm|mm|dm|km|m)([23])\b/g,
    (_, num, unit, pow) => `${num}$\\text{${unit}}^{${pow}}$`
  );

  // 13. Convert parenthesized polynomial exponents like `(2x + 1)3` -> `$(2x + 1)^{3}$`
  out = out.replace(
    /\(([0-9a-zA-Z+\-−\s]+)\)([234])\b/g,
    (_, inner, pow) => `$(${inner})^{${pow}}$`
  );

  // 14. Convert Unicode integral expressions like `∫(sin x + 2)dx` -> `$\int (\sin x + 2)\,dx$`
  out = out.replace(
    /∫\s*(\([^)]+\)|[a-zA-Z0-9+\-−\s^]+?)\s*d([a-zA-Z])\b/g,
    (_, expr, variable) => {
      const cleanExpr = String(expr)
        .replace(/\bsin\b/g, '\\sin ')
        .replace(/\bcos\b/g, '\\cos ')
        .replace(/\btan\b/g, '\\tan ');
      return `$\\int ${cleanExpr}\\,d${variable}$`;
    }
  );

  // 15. Convert square root notation `√(x+1)`, `√3`, `sqrt(x)` outside $...$
  out = out.replace(/√\(([^)]+)\)/g, '$\\sqrt{$1}$');
  out = out.replace(/√(\d+[a-zA-Z]*)/g, '$\\sqrt{$1}$');
  out = out.replace(/\bsqrt\(([^)]+)\)/gi, '$\\sqrt{$1}$');

  // 16. Convert raw LaTeX commands that lacked `$...$` delimiters
  if (!out.includes('$') && /\\(?:frac|sqrt|int|sum|theta|pi|alpha|beta|times|div|pm|le|ge|neq)\b/.test(out)) {
    out = out.replace(
      /(\\(?:frac\{[^{}]+\}\{[^{}]+\}|sqrt\{[^{}]+\}|theta|pi|alpha|beta|pm|le|ge|neq))/g,
      '$$$1$$'
    );
  }

  // 17. Convert HTML <b>/<strong> and <i>/<em> to markdown equivalents
  out = out
    .replace(/<(?:b|strong)>(.*?)<\/(?:b|strong)>/gis, '**$1**')
    .replace(/<(?:i|em)>(.*?)<\/(?:i|em)>/gis, '*$1*');

  return out;
}

/**
 * Produces clean plain text with readable Unicode math symbols for share links and canvas labels.
 */
export function stripMathToReadableText(raw: string): string {
  if (!raw) return '';
  return normalizeAlocMathAndMarkup(raw)
    .replace(/\$\$/g, '')
    .replace(/\$/g, '')
    .replace(/\\times\b/g, '×')
    .replace(/\\div\b/g, '÷')
    .replace(/\\circ\b/g, '°')
    .replace(/\\text\{([^{}]*)\}/g, '$1')
    .replace(/\\sqrt\{([^{}]*)\}/g, '√($1)')
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\int\b/g, '∫')
    .replace(/\\,/g, ' ')
    .replace(/\^\{([^{}]+)\}/g, '^$1')
    .replace(/_\{([^{}]+)\}/g, '_$1')
    .replace(/<\/?u>/gi, '')
    .replace(/\*\*(.*?)\*\*/g, '$1');
}

function parseUnderline(text: string): React.ReactNode {
  const parts = text.split(/(<u>.*?<\/u>)/gis);
  return (
    <>
      {parts.map((part, idx) => {
        if (/^<u>.*<\/u>$/is.test(part)) {
          const inner = part.replace(/^<u>|<\/u>$/gi, '');
          return (
            <u
              key={`u-${idx}`}
              className="underline decoration-2 underline-offset-4 font-extrabold text-amber-500 dark:text-amber-300"
            >
              {inner}
            </u>
          );
        }
        return part;
      })}
    </>
  );
}

/**
 * Only treats `*word*` as italic emphasis when the content inside asterisks starts and ends
 * with alphabetic letters — preserving math expressions like `(2*3)*5` and `x * y = x + y^2`.
 */
function parseItalics(text: string): React.ReactNode {
  const italicParts = text.split(/(\*[A-Za-z][^*]*[A-Za-z]\*)/g);
  return (
    <>
      {italicParts.map((iPart, iIdx) => {
        if (
          iPart.startsWith('*') &&
          iPart.endsWith('*') &&
          iPart.length > 2 &&
          /^\*[A-Za-z][^*]*[A-Za-z]\*$/.test(iPart)
        ) {
          const innerText = iPart.substring(1, iPart.length - 1);
          return (
            <em
              key={`italic-${iIdx}`}
              className="italic underline decoration-dotted underline-offset-4 font-semibold"
            >
              {parseUnderline(innerText)}
            </em>
          );
        }
        return <React.Fragment key={`plain-${iIdx}`}>{parseUnderline(iPart)}</React.Fragment>;
      })}
    </>
  );
}

function parseMarkdownFormatting(text: string): React.ReactNode {
  const boldParts = text.split(/(\*\*.*?\*\*)/gs);
  return (
    <>
      {boldParts.map((bPart, bIdx) => {
        if (bPart.startsWith('**') && bPart.endsWith('**') && bPart.length > 4) {
          const innerText = bPart.substring(2, bPart.length - 2);
          return (
            <strong key={`bold-${bIdx}`} className="font-extrabold">
              {parseItalics(innerText)}
            </strong>
          );
        }
        return <React.Fragment key={`not-bold-${bIdx}`}>{parseItalics(bPart)}</React.Fragment>;
      })}
    </>
  );
}

export default function MathText({ text, className }: MathTextProps) {
  if (!text) return null;

  const normalized = normalizeAlocMathAndMarkup(text);

  try {
    // Split by $$ first for block display equations
    const blockParts = normalized.split(/(\$\$.*?\$\$)/gs);

    return (
      <span className={`math-text-rendered ${className || ''}`.trim()}>
        {blockParts.map((bPart, bIdx) => {
          if (bPart.startsWith('$$') && bPart.endsWith('$$') && bPart.length > 4) {
            const formula = bPart.substring(2, bPart.length - 2).trim();
            try {
              const html = katex.renderToString(formula, {
                displayMode: true,
                throwOnError: false,
                strict: false,
              });
              return (
                <span
                  key={`block-${bIdx}`}
                  dangerouslySetInnerHTML={{ __html: html }}
                  className="my-2.5 py-1 overflow-x-auto max-w-full block text-center"
                />
              );
            } catch {
              return (
                <span key={`block-err-${bIdx}`} className="font-mono text-xs opacity-75 my-2 block">
                  {formula}
                </span>
              );
            }
          }

          // Parse for inline math $...$
          const inlineParts = bPart.split(/(\$[^$\n]+\$)/g);
          return (
            <span key={`inline-container-${bIdx}`}>
              {inlineParts.map((iPart, iIdx) => {
                if (iPart.startsWith('$') && iPart.endsWith('$') && iPart.length > 2) {
                  const formula = iPart.substring(1, iPart.length - 1).trim();
                  try {
                    const html = katex.renderToString(formula, {
                      displayMode: false,
                      throwOnError: false,
                      strict: false,
                    });
                    return (
                      <span
                        key={`inline-math-${iIdx}`}
                        dangerouslySetInnerHTML={{ __html: html }}
                        className="inline-block px-0.5 align-middle"
                      />
                    );
                  } catch {
                    return (
                      <span key={`inline-err-${iIdx}`} className="font-mono text-xs opacity-75">
                        {formula}
                      </span>
                    );
                  }
                }
                return (
                  <span key={`inline-text-${iIdx}`} className="whitespace-pre-wrap">
                    {parseMarkdownFormatting(iPart)}
                  </span>
                );
              })}
            </span>
          );
        })}
      </span>
    );
  } catch {
    const cleanedText = normalized.replace(/\$\$/g, '').replace(/\$/g, '');
    return <span className="whitespace-pre-line">{parseMarkdownFormatting(cleanedText)}</span>;
  }
}
