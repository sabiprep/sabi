import { describe, expect, it } from 'vitest';
import {
  normalizeAlocMathAndMarkup,
  stripMathToReadableText,
} from './MathText';
import {
  extractInlineMarkdownTable,
  isQuestionMissingRequiredMedia,
} from './common/QuestionContentRenderer';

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
