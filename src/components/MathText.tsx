import React from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import {
  isCurrencyLikeDollarSpan,
  normalizeAlocMathAndMarkup,
  stripMathToReadableText,
} from '../utils/mathNormalization';

export { normalizeAlocMathAndMarkup, stripMathToReadableText };

interface MathTextProps {
  text: string;
  className?: string;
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

          // Parse for inline math $...$ (supports multiline math while preserving prose currency)
          const inlineParts = bPart.split(/(\$[^$]{1,400}?\$)/g);
          return (
            <span key={`inline-container-${bIdx}`}>
              {inlineParts.map((iPart, iIdx) => {
                if (
                  iPart.startsWith('$') &&
                  iPart.endsWith('$') &&
                  iPart.length > 2 &&
                  !isCurrencyLikeDollarSpan(iPart.slice(1, -1))
                ) {
                  const formula = iPart.substring(1, iPart.length - 1).replace(/\s*\n\s*/g, ' ').trim();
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
