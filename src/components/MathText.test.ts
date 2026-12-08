import fs from 'node:fs';
import path from 'node:path';
import katex from 'katex';
import { describe, expect, it } from 'vitest';
import {
  normalizeAlocMathAndMarkup,
  stripMathToReadableText,
} from './MathText';
import {
  isCurrencyLikeDollarSpan,
  tokenizeMathDelimiters,
} from '../utils/mathNormalization';
import {
  extractInlineMarkdownTable,
  isQuestionMissingRequiredMedia,
} from './common/QuestionContentRenderer';

function collectQuestionBankFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectQuestionBankFiles(full));
    else if (entry.name.endsWith('.json')) results.push(full);
  }
  return results;
}

describe('Stage 1 — KaTeX ALOC Normalizer & Question Content Renderer', () => {
  it('preserves binary * operators while converting ALOC math and broken HTML tags', () => {
    const binaryOpStem =
      'A binary operation * on real numbers is defined by x * y = xy + x + y. Find (2*3)*5.';
    const normalized = normalizeAlocMathAndMarkup(binaryOpStem);
    expect(normalized).toContain('x * y');
    expect(normalized).toContain('(2*3)*5');
  });

  it('repairs broken ALOC HTML superscripts/subscripts and converts scientific notation to KaTeX', () => {
    const brokenSci = 'Evaluate 7.14 x 10sup>-4</sup> + 2.5 x 10<sup>-3</sup>';
    const normalized = normalizeAlocMathAndMarkup(brokenSci);
    expect(normalized).not.toContain('sup>');
    expect(normalized).toContain('10^{-4}');
    expect(normalized).toContain('10^{-3}');
  });

  it('converts chemistry formulas, Unicode superscripts/subscripts, and degree typos cleanly', () => {
    const chemAndDeg = 'At 27°C and 50o angle, 250cm3 of CO₂ reacts with H<sub>2</sub>SO<sub>4</sub>.';
    const normalized = normalizeAlocMathAndMarkup(chemAndDeg);
    expect(normalized).toContain('^\\circ');
    expect(normalized).toContain('_{2}');
    expect(normalized).toContain('^{3}');
  });

  it('converts integrals, square roots, and polynomial powers into KaTeX', () => {
    const calcText = 'Evaluate ∫(sin x + 2)dx and simplify √(x+1) + (2x + 1)3';
    const normalized = normalizeAlocMathAndMarkup(calcText);
    expect(normalized).toContain('\\int');
    expect(normalized).toContain('\\sqrt{x+1}');
    expect(normalized).toContain('(2x + 1)^{3}');
  });

  it('merges adjacent electron configuration and organic formula spans without triggering $$ display blocks (Phase B)', () => {
    const stem =
      'Elements X and Y have electronic configurations 1s²2s²2p⁴ and 1s²2s²2p⁶3s²3p¹ respectively.';
    const normStem = normalizeAlocMathAndMarkup(stem);
    expect(normStem).toContain('$1s^{2}2s^{2}2p^{4}$');
    expect(normStem).toContain('$1s^{2}2s^{2}2p^{6}3s^{2}3p^{1}$');
    expect(normStem).not.toContain('$$');

    const tokens = tokenizeMathDelimiters(normStem);
    expect(tokens.some((t) => t.type === 'block')).toBe(false);
    expect(tokens.filter((t) => t.type === 'inline').map((t) => t.value)).toEqual([
      '1s^{2}2s^{2}2p^{4}',
      '1s^{2}2s^{2}2p^{6}3s^{2}3p^{1}',
    ]);

    const ester = normalizeAlocMathAndMarkup('The IUPAC name for CH₃CH₂COOCH₂CH₃ is');
    expect(ester).toContain('$CH_{3}CH_{2}COOCH_{2}CH_{3}$');
    expect(ester).not.toContain('$$');

    // Even if pre-delimited `$a$$b$` arrives from external AI output, balanced tokenization keeps both inline
    const preAdjacent = tokenizeMathDelimiters('Compare $x^2$$y^2$');
    expect(preAdjacent.some((t) => t.type === 'block')).toBe(false);
    expect(preAdjacent.filter((t) => t.type === 'inline').map((t) => t.value)).toEqual(['x^2', 'y^2']);
  });

  it('prevents nested $ inside square roots and integrals and handles currency/unmatched $ safely (Phase B)', () => {
    expect(normalizeAlocMathAndMarkup('If S = √(t^(2)-4t+4), find t')).toBe(
      'If S = $\\sqrt{t^{2}-4t+4}$, find t'
    );
    expect(normalizeAlocMathAndMarkup('(v±√(v²+24k))/2k')).toBe('(v±$\\sqrt{v^{2}+24k}$)/2k');
    expect(normalizeAlocMathAndMarkup('Integral ∫(5x^(3) + 7x^(2) − 2x +5)\ndx')).toBe(
      'Integral $\\int (5x^{3} + 7x^{2} - 2x +5)\\,dx$'
    );
    expect(normalizeAlocMathAndMarkup('Evaluate ∫\n(sinx - 5x^(2))dx')).toBe(
      'Evaluate $\\int (\\sin x - 5x^{2})\\,dx$'
    );

    const mixedCurrencyAndMath = tokenizeMathDelimiters(
      'She paid $50 today. Solve $x^{2} + 1 = 5$ for $x$.'
    );
    expect(mixedCurrencyAndMath.filter((t) => t.type === 'inline').map((t) => t.value)).toEqual([
      'x^{2} + 1 = 5',
      'x',
    ]);
  });

  it('renders all 2,412 bundled JAMB questions and explanations cleanly through KaTeX with zero regressions (Phase B)', () => {
    const bankDir = path.resolve(process.cwd(), 'src/data/question-bank');
    const files = collectQuestionBankFiles(bankDir);
    let questionCount = 0;

    for (const file of files) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      const list = Array.isArray(parsed) ? parsed : parsed.questions || [];
      for (const q of list) {
        questionCount += 1;
        const fields = [
          q.section,
          q.question,
          q.options?.A,
          q.options?.B,
          q.options?.C,
          q.options?.D,
          q.explanation,
          q.explanation_short,
          q.explanation_pidgin,
        ];
        for (const raw of fields) {
          if (typeof raw !== 'string' || !raw.trim()) continue;
          const normalized = normalizeAlocMathAndMarkup(raw);
          expect(normalized).not.toMatch(/<math\b/i);
          expect(normalized).not.toMatch(/\$[^\n$]+\$\$[^\n$]+\$/);
          expect(normalized).not.toMatch(/\\\(|\\\)|\\\[|\\\]/);
          expect(normalized).not.toMatch(/\\\\(?:sin|cos|tan|frac|sqrt|times|div|circ)\b/);

          const tokens = tokenizeMathDelimiters(normalized);
          for (const tok of tokens) {
            if (tok.type === 'block') {
              expect(() =>
                katex.renderToString(tok.value.trim(), {
                  displayMode: true,
                  throwOnError: true,
                  strict: false,
                })
              ).not.toThrow();
            } else if (tok.type === 'inline' && !isCurrencyLikeDollarSpan(tok.value)) {
              expect(() =>
                katex.renderToString(tok.value.replace(/\s*\n\s*/g, ' ').trim(), {
                  displayMode: false,
                  throwOnError: true,
                  strict: false,
                })
              ).not.toThrow();
            } else {
              expect(tok.value).not.toMatch(/[A-Za-z0-9)\]]\^\{?[A-Za-z0-9+-]|_\{[^}]+\}/);
              expect(tok.value).not.toMatch(/\\[A-Za-z]+/);
            }
          }
        }
      }
    }

    expect(questionCount).toBeGreaterThanOrEqual(2400);
  }, 20000);

  it('strips raw HTML and LaTeX into readable plain text for canvas snapshot exports', () => {
    const raw = 'Simplify $7.14 \\times 10^{-3}$ and H<sub>2</sub>O with <u>underline</u>';
    const readable = stripMathToReadableText(raw);
    expect(readable).not.toContain('<sub>');
    expect(readable).not.toContain('<u>');
    expect(readable).not.toContain('$');
    expect(readable).toContain('7.14 × 10⁻³');
    expect(readable).toContain('H₂O');
  });

  it('detects questions missing required diagrams while allowing questions with image or media payloads', () => {
    const brokenDiagramStem = 'In the diagram above, find the value of angle PQO.';
    expect(isQuestionMissingRequiredMedia(brokenDiagramStem, undefined, undefined)).toBe(true);
    expect(
      isQuestionMissingRequiredMedia(brokenDiagramStem, 'https://cdn.example.com/fig1.png', undefined)
    ).toBe(false);
    expect(
      isQuestionMissingRequiredMedia(brokenDiagramStem, undefined, {
        svg: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>',
      })
    ).toBe(false);
    expect(
      isQuestionMissingRequiredMedia('Find the derivative of 3x^2 + 2x - 5.', undefined, undefined)
    ).toBe(false);
  });

  it('extracts inline markdown pipe tables into structured headers and rows', () => {
    const stemWithTable = [
      'Use the frequency distribution table below to find the mean score:',
      '| Score (x) | 1 | 2 | 3 | 4 |',
      '| --- | --- | --- | --- | --- |',
      '| Frequency (f) | 2 | 5 | 8 | 5 |',
      'Calculate the mean of the distribution.',
    ].join('\n');

    const extracted = extractInlineMarkdownTable(stemWithTable);
    expect(extracted.inlineTable).not.toBeNull();
    expect(extracted.inlineTable?.headers).toEqual(['Score (x)', '1', '2', '3', '4']);
    expect(extracted.inlineTable?.rows).toEqual([['Frequency (f)', '2', '5', '8', '5']]);
    expect(extracted.cleanedText).toContain('Use the frequency distribution table below');
    expect(extracted.cleanedText).toContain('Calculate the mean of the distribution.');
  });
});
