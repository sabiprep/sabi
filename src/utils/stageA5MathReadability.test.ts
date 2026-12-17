// @vitest-environment jsdom
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  normalizeAlocMathAndMarkup,
  stabilizeStreamingMathPreview,
  stripMathToReadableText,
  tokenizeMathDelimiters,
} from './mathNormalization';
import { AiRichText, tokenizeRichBlocks } from '../components/common/AiRichText';
import MathText from '../components/MathText';

function stripHiddenKatexMathml(html: string): string {
  return html.replace(/<span class="katex-mathml">[\s\S]*?<\/span>/g, '');
}

describe('Stage A5 — 100% Math/KaTeX Readability & Enlarged Equation Typography', () => {
  it('1. repairs corrupted ≤ft / ≥q / ≤q / ≠q / ∞ty / \\inft LaTeX command hybrids and leaked Unicode math', () => {
    const broken = [
      'Evaluate:',
      '$$A = \\int_0^\\inft y\\,dt = \\lim_{R \\to ∞ty} ≤ft[\\frac{t^2}{2}\\right]_0^R$$',
      'Check bounds: $x ≥q 0$, $t ≤q R$, and $u ≠q 0$.',
    ].join('\n\n');

    const normalized = normalizeAlocMathAndMarkup(broken);
    expect(normalized).not.toContain('≤ft');
    expect(normalized).not.toContain('≥q');
    expect(normalized).not.toContain('≤q');
    expect(normalized).not.toContain('≠q');
    expect(normalized).not.toContain('∞ty');
    expect(normalized).toContain('\\left[\\frac{t^2}{2}\\right]_0^R');
    expect(normalized).toContain('\\geq');
    expect(normalized).toContain('\\leq');
    expect(normalized).toContain('\\neq');

    const html = renderToStaticMarkup(React.createElement(AiRichText, { text: broken }));
    const visibleHtml = stripHiddenKatexMathml(html);
    expect(html).toContain('katex-display');
    expect(visibleHtml).not.toContain('≤ft');
    expect(visibleHtml).not.toContain('\\frac');
    expect(visibleHtml).not.toContain('\\left');
    expect(visibleHtml).not.toContain('\\infty');
  });

  it('2. heals screenshot #3 & #4 failure cases (So$$, Let$$, $$---, ## Heading$$, prose-inside-$, and unwrapped raw equations)', () => {
    const brokenScreenshotReply = [
      '**Check at $x \\to 0^+$:** As $x \\to 0$, $\\ln(1+x^2) \\sim x^2$, so$$',
      '\\frac{x^3 \\ln(1+x^2)}{(1+x^2)^2} \\sim \\frac{x^3 \\cdot x^2}{1} = x^5 \\to 0.',
      '',
      '$ So **continuous and bounded** near 0 $ — no singularity there. The only genuine issue is the **infinite upper limit**.',
      '',
      'Since',
      '\\int _1^ \\infty $ \\frac{\\ln x}{x}\\,dx **diverges** (it equals \\tfrac12(\\ln x)^2\\big|_1^\\infty = \\infty $), the naive asymptotic suggests trouble.',
      '',
      '---',
      '',
      '## Step 2 — Substitution',
      '',
      'Let$$',
      'u=1+x^2, \\qquad du=2x\\,dx, \\qquad x^2=u-1.',
      '',
      'So$$',
      'I= ∫ _1^{\\infty}\\frac{(u-1)\\ln u}{u^2}\\cdot \\frac{du}{2} = \\frac12 \\int _1^{\\infty}\\frac{(u-1)\\ln u}{u^2}\\,du.',
      '',
      '*Split the integrand:*',
      '',
      'I=\\frac12 ∫ _1^{\\infty}\\frac{\\ln u}{u}\\,du \\;-\\; \\frac12 \\int _1^{\\infty}\\frac{\\ln u}{u^2}\\,du.',
      '',
      '$Call these A and B:$',
      '',
      'I=\\frac12 A-\\frac12 B,\\qquad A=∫ _1^\\infty \\frac{\\ln u}{u}\\,du,\\quad B=∫ _1^\\infty \\frac{\\ln u}{u^2}\\,du.',
      '',
      '$$---',
      '',
      '## Step 3 — Evaluate $A$ (this one diverges!)$$',
      '',
      'A=∫ _1^{\\infty}\\frac{\\ln u}{u}\\,du.',
      '',
      '$Let t=\\ln u, dt=\\frac{du}{u}. Then u=1\\Rightarrow t=0, u\\to\\infty\\Rightarrow t\\to\\infty:$',
      '',
      'A= ∫ _0^{\\infty} t\\,dt = \\lim_{R\\to\\infty} ≤ft[\\frac{t^2}{2}\\right]_0^R = \\lim_{R\\to\\infty}\\frac{R^2}{2}=+\\infty.',
      '',
      '$ So **A$ diverges**.',
    ].join('\n');

    const html = renderToStaticMarkup(
      React.createElement(AiRichText, { text: brokenScreenshotReply })
    );
    const visibleHtml = stripHiddenKatexMathml(html);

    // KaTeX rendered cleanly across all formulas
    expect(html).toContain('katex');
    expect(html).toContain('katex-display');
    expect(html).toContain('<hr');
    expect(html).toContain('Step 2 — Substitution');
    expect(html).toContain('Step 3 — Evaluate');
    expect(html).toContain('continuous and bounded');
    expect(html).toContain('Call these A and B:');
    expect(html).toContain('Split the integrand:');

    // Zero raw LaTeX/delimiter/concatenated-italic leaks in visible UI HTML
    expect(visibleHtml).not.toContain('$$');
    expect(visibleHtml).not.toContain('so$$');
    expect(visibleHtml).not.toContain('So$$');
    expect(visibleHtml).not.toContain('Let$$');
    expect(visibleHtml).not.toContain('$$---');
    expect(visibleHtml).not.toContain('≤ft');
    expect(visibleHtml).not.toContain('\\frac');
    expect(visibleHtml).not.toContain('\\int');
    expect(visibleHtml).not.toContain('\\lim');
    expect(visibleHtml).not.toContain('\\left');
    expect(visibleHtml).not.toContain('\\right');
    expect(visibleHtml).not.toContain('\\qquad');
    expect(visibleHtml).not.toContain('Sotheintegrand');
    expect(visibleHtml).not.toContain('CalltheseAandB');
    expect(visibleHtml).not.toContain('Splittheintegrand');
    expect(visibleHtml).not.toContain('itequals');
    expect(visibleHtml).not.toContain('continuousandbounded');
  });

  it('3. wraps bare \\begin{aligned} and \\begin{cases} blocks cleanly without requiring outer $$', () => {
    const bareAligned = [
      'Solve the system:',
      '',
      '\\begin{aligned}',
      '2x + y &= 7 \\\\',
      'x - y &= 2',
      '\\end{aligned}',
    ].join('\n');

    const blocks = tokenizeRichBlocks(normalizeAlocMathAndMarkup(bareAligned));
    expect(blocks.some((b) => b.kind === 'math' && b.content.includes('\\begin{aligned}'))).toBe(
      true
    );

    const html = renderToStaticMarkup(React.createElement(AiRichText, { text: bareAligned }));
    const visibleHtml = stripHiddenKatexMathml(html);
    expect(html).toContain('katex-display');
    expect(visibleHtml).not.toContain('\\begin{aligned}');
    expect(visibleHtml).not.toContain('\\end{aligned}');
  });

  it('4. enforces math-first token precedence so **bold** never slices $...$ delimiters while keeping **at $x \\to 0^+$:** bold', () => {
    const boldWithMath = '**Check at $x \\to 0^+$:** Use **identity** when $x * y = 1$ or $x^2 + 1 = 5$.';
    const html = renderToStaticMarkup(React.createElement(AiRichText, { text: boldWithMath }));
    const visibleHtml = stripHiddenKatexMathml(html);

    expect(html).toContain('<strong');
    expect(html).toContain('Check at');
    expect(html).toContain('katex');
    expect(html).toContain('identity');
    expect(visibleHtml).not.toContain('**');
    expect(visibleHtml).not.toContain('$');

    // Currency amounts and binary operators remain intact
    const currencyText = 'She paid $50 for books and computed x * y = (2*3)*5.';
    const currencyTokens = tokenizeMathDelimiters(normalizeAlocMathAndMarkup(currencyText));
    expect(currencyTokens.some((t) => t.type === 'inline' || t.type === 'block')).toBe(false);
    expect(stripMathToReadableText('Solve $x = \\frac{1}{2}$ and $\\left[x^2\\right]_0^1$.')).toBe(
      'Solve x = 1/2 and [x²]₀¹.'
    );
  });

  it('5. stabilizes unclosed $$, $, braces, and visual code fences during live SSE streaming', () => {
    const partialDisplay = 'Step 1:\n$$\nI = \\int_0^1 \\frac{x^2}{2';
    const stabilizedDisplay = stabilizeStreamingMathPreview(partialDisplay);
    expect(stabilizedDisplay).toContain('$$');
    const htmlDisplay = renderToStaticMarkup(
      React.createElement(AiRichText, { text: stabilizedDisplay })
    );
    expect(htmlDisplay).toContain('katex-display');
    expect(stripHiddenKatexMathml(htmlDisplay)).not.toContain('$$');

    const partialInline = 'Notice that $\\frac{dy}{dx';
    const stabilizedInline = stabilizeStreamingMathPreview(partialInline);
    expect(stabilizedInline).toBe('Notice that $\\frac{dy}{dx}$');
    const htmlInline = renderToStaticMarkup(
      React.createElement(MathText, { text: stabilizedInline })
    );
    expect(htmlInline).toContain('katex');

    // Partial unfinished chart JSON tail is held cleanly so broken JSON doesn't flash mid-stream
    const partialChart = 'Here is the breakdown:\n```chart\n{"type":"bar","data":[{"label":"A"';
    expect(stabilizeStreamingMathPreview(partialChart)).toBe('Here is the breakdown:');

    // Verify Screen23 wires streaming preview through stabilizeStreamingMathPreview
    const screen23 = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen23SabiAssistantWonderland.tsx'),
      'utf8'
    );
    expect(screen23).toContain('stabilizeStreamingMathPreview(streamingPreviewText)');
  });

  it('6. renders enlarged readable body text (17px-18px, font-medium) and bigger equations/solutions (.sabi-ai-prose KaTeX scaling)', () => {
    const reply = 'Normal prose insight with **bold takeaway** and display solution:\n\n$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$';
    const html = renderToStaticMarkup(React.createElement(AiRichText, { text: reply }));

    expect(html).toContain('sabi-ai-prose');
    expect(html).toContain('text-[17px]');
    expect(html).toContain('sm:text-[18px]');
    expect(html).toContain('font-medium');
    expect(html).toContain('leading-[1.74]');
    expect(html).toContain('math-display-band');
    expect(html).toContain('katex-display');

    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('.sabi-ai-prose .katex');
    expect(css).toContain('font-size: 1.18em');
    expect(css).toContain('.sabi-ai-prose .katex-display > .katex');
    expect(css).toContain('clamp(1.24em, 1.38em, 1.42em)');
    expect(css).toContain('.sabi-ai-prose .math-display-band');
  });
});
