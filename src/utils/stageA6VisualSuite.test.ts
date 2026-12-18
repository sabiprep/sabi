import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  computeDefiniteIntegralArea,
  computeLinearRegression,
  computeNiceTicks,
  computeTangentLine,
  evaluateSafeMathExpression,
  findCurveIntersections,
  findCurveRoots,
  findCurveTurningPoints,
  findVerticalAsymptotes,
  parseHistogramRangeLabel,
  parseLatexTabularBlock,
} from './visualGeometry';
import {
  AiDiagramView,
  AiRichText,
  evaluateSafeMathExpression as reExportedEval,
  parseAiChartFence,
  parseAiDiagramFence,
  parseAiIllustrationFence,
  parseAiTableFence,
  tokenizeRichBlocks,
} from '../components/common/AiRichText';
import { QuestionChartView } from '../components/common/QuestionContentRenderer';
import { generateStudyIllustrationTool } from '../../server/ai/assistantTools';

describe('Stage A6 — Complete Visual Suite & AI Tools', () => {
  it('evaluates polynomials, trig, log/exp, abs, piecewise, LaTeX, and rejects code injection safely', () => {
    expect(reExportedEval('y = 2x + 1', 3)).toBeCloseTo(7);
    expect(evaluateSafeMathExpression('y = x^2 - 4', -2)).toBeCloseTo(0);
    expect(evaluateSafeMathExpression('y = x^2 - 4', 0)).toBeCloseTo(-4);
    expect(evaluateSafeMathExpression('sin(x)', Math.PI / 2)).toBeCloseTo(1);
    expect(evaluateSafeMathExpression('2cos(x) + 1', 0)).toBeCloseTo(3);
    expect(evaluateSafeMathExpression('tan(x)', Math.PI / 4)).toBeCloseTo(1);
    expect(evaluateSafeMathExpression('exp(x)', 0)).toBeCloseTo(1);
    expect(evaluateSafeMathExpression('ln(e)', 0)).toBeCloseTo(1);
    expect(evaluateSafeMathExpression('log10(100)', 0)).toBeCloseTo(2);
    expect(evaluateSafeMathExpression('sqrt(x + 5)', 4)).toBeCloseTo(3);
    expect(evaluateSafeMathExpression('|x - 3|', 1)).toBeCloseTo(2);
    expect(evaluateSafeMathExpression('abs(-x)', 5)).toBeCloseTo(5);
    expect(evaluateSafeMathExpression('\\frac{2}{x}', 4)).toBeCloseTo(0.5);
    expect(evaluateSafeMathExpression('x^2 if x < 0; 2x + 1 if x >= 0', -3)).toBeCloseTo(9);
    expect(evaluateSafeMathExpression('x^2 if x < 0; 2x + 1 if x >= 0', 3)).toBeCloseTo(7);

    // Strictly block unsafe identifiers
    expect(evaluateSafeMathExpression('process.exit(1)', 1)).toBeNull();
    expect(evaluateSafeMathExpression('alert(1)', 1)).toBeNull();
    expect(evaluateSafeMathExpression('window.location', 1)).toBeNull();
    expect(evaluateSafeMathExpression('eval("2+2")', 1)).toBeNull();
  });

  it('computes nice ticks, roots, turning points, intersections, asymptotes, tangents, integrals & OLS regression', () => {
    const ticks = computeNiceTicks(-5, 5, 5);
    expect(ticks).toContain(0);
    expect(ticks.length).toBeGreaterThanOrEqual(4);

    const roots = findCurveRoots('x^2 - 4', -4, 4);
    expect(roots).toEqual(expect.arrayContaining([-2, 2]));

    const turns = findCurveTurningPoints('x^2 - 4', -4, 4);
    expect(turns.some((t) => t.kind === 'min' && Math.abs(t.x) < 0.15 && Math.abs(t.y + 4) < 0.15)).toBe(true);

    const hits = findCurveIntersections('x^2', '2x + 3', -3, 5);
    expect(hits.some((h) => Math.abs(h.x + 1) < 0.15)).toBe(true);
    expect(hits.some((h) => Math.abs(h.x - 3) < 0.15)).toBe(true);

    const asym = findVerticalAsymptotes('1/(x - 1)', -3, 4);
    expect(asym.some((a) => Math.abs(a - 1) < 0.15)).toBe(true);

    const tan = computeTangentLine('x^2', 2);
    expect(tan).not.toBeNull();
    expect(tan!.y0).toBeCloseTo(4, 2);
    expect(tan!.slope).toBeCloseTo(4, 2);

    const area = computeDefiniteIntegralArea('x^2', 0, 3);
    expect(area).toBeCloseTo(9, 2);

    const reg = computeLinearRegression([
      { x: 1, y: 3 },
      { x: 2, y: 5 },
      { x: 3, y: 7 },
    ]);
    expect(reg).not.toBeNull();
    expect(reg!.slope).toBeCloseTo(2, 4);
    expect(reg!.intercept).toBeCloseTo(1, 4);
    expect(reg!.r).toBeCloseTo(1, 4);

    expect(parseHistogramRangeLabel('10 - 20')).toEqual([10, 20]);
  });

  it('parses LaTeX tabular and array blocks with alignments and KaTeX inside cells', () => {
    const tex = `\\begin{tabular}{l|c|r}
\\hline
Item & Formula & Value \\\\
\\hline
\\textbf{Area} & $\\pi r^2$ & 154 \\\\
Circumference & $2\\pi r$ & 44 \\\\
\\hline
\\end{tabular}`;
    const parsed = parseLatexTabularBlock(tex);
    expect(parsed).not.toBeNull();
    expect(parsed!.headers).toEqual(['Item', 'Formula', 'Value']);
    expect(parsed!.alignments).toEqual(['left', 'center', 'right']);
    expect(parsed!.rows[0]).toEqual(['**Area**', '$\\pi r^2$', '154']);

    const fromFence = parseAiTableFence(tex);
    expect(fromFence?.rows.length).toBe(2);

    const segments = tokenizeRichBlocks(`Compare the values:\n\n${tex}\n\nDone.`);
    expect(segments.some((s) => s.kind === 'table')).toBe(true);
  });

  it('renders enhanced pie chart (degrees + %), histogram, ogive (quartiles), and scatter plot (+ best-fit)', () => {
    const pieHtml = renderToStaticMarkup(
      React.createElement(QuestionChartView, {
        chart: {
          chartType: 'pie',
          title: 'Monthly Budget',
          showDegrees: true,
          data: [
            { label: 'Food', value: 50 },
            { label: 'Rent', value: 30 },
            { label: 'Books', value: 20 },
          ],
        },
      })
    );
    expect(pieHtml).toContain('data-testid="sabi-pie-chart-svg"');
    expect(pieHtml).toContain('180°');
    expect(pieHtml).toContain('50%');

    const histHtml = renderToStaticMarkup(
      React.createElement(QuestionChartView, {
        chart: {
          chartType: 'histogram',
          title: 'Scores Distribution',
          data: [
            { label: '0-10', value: 4 },
            { label: '10-20', value: 9 },
            { label: '20-30', value: 6 },
          ],
        },
      })
    );
    expect(histHtml).toContain('data-testid="sabi-histogram-svg"');

    const ogiveParsed = parseAiChartFence(
      'type: ogive\ntitle: Cumulative Scores\n0-10: 4\n10-20: 12\n20-30: 20',
      'ogive'
    );
    expect(ogiveParsed?.chartType).toBe('ogive');
    const ogiveHtml = renderToStaticMarkup(
      React.createElement(QuestionChartView, { chart: ogiveParsed! })
    );
    expect(ogiveHtml).toContain('data-testid="sabi-ogive-svg"');
    expect(ogiveHtml).toContain('Q₂');

    const scatterParsed = parseAiChartFence('(1, 2)\n(2, 4)\n(3, 6)', 'scatter');
    expect(scatterParsed?.chartType).toBe('scatter');
    const scatterHtml = renderToStaticMarkup(
      React.createElement(QuestionChartView, { chart: scatterParsed! })
    );
    expect(scatterHtml).toContain('data-testid="sabi-scatter-svg"');
    expect(scatterHtml).toContain('Best-fit line');
  });

  it('renders multi-curve coordinate-graph with asymptotes, tangent & shaded integral plus new STEM/geometry diagrams', () => {
    const graphSpec = parseAiDiagramFence(
      'type: coordinate-graph\ntitle: Area & Intersections\ny1: x^2\ny2: 2x + 3\nxmin: -3\nxmax: 4\nshade: 0,2\ntangent: 1'
    );
    const graphHtml = renderToStaticMarkup(
      React.createElement(AiDiagramView, { spec: graphSpec! })
    );
    expect(graphHtml).toContain('data-testid="ai-coordinate-graph"');
    expect(graphHtml).toContain('∫ ≈ 2.67');

    const diagCases = [
      { raw: 'type: right-triangle\na: 3\nb: 4\nc: 5\nangle: 37°', expectId: 'ai-rich-shape-diagram' },
      { raw: 'type: circle-theorem\ntop: 40°\ncenter: 80°\ntangent: PT', expectId: 'ai-diagram-circle-theorem' },
      { raw: 'type: bearing\nangle: 135\ndistance: 10km', expectId: 'ai-diagram-bearing' },
      { raw: 'type: cuboid\nl: 6\nw: 4\nh: 3', expectId: 'ai-diagram-cuboid' },
      { raw: 'type: pyramid\nh: 8\nb: 6', expectId: 'ai-diagram-pyramid' },
      { raw: 'type: prism\nb: 5\nl: 12', expectId: 'ai-diagram-prism' },
      { raw: 'type: venn\nsetA: Math\nsetB: Phys\nsetC: Chem\nabc: 5', expectId: 'ai-diagram-venn-3' },
      { raw: 'type: circuit\nresistor: 6Ω\nvoltage: 12V', expectId: 'ai-diagram-circuit' },
      { raw: 'type: lens-ray\nf: F', expectId: 'ai-diagram-lens-ray' },
      { raw: 'type: mirror-ray\nf: F', expectId: 'ai-diagram-mirror-ray' },
      { raw: 'type: inclined-plane\nangle: 30\nmass: 5kg', expectId: 'ai-diagram-inclined-plane' },
      { raw: 'type: pulley\nm1: 3kg\nm2: 5kg', expectId: 'ai-diagram-pulley' },
      { raw: 'type: titration\nburette: HCl\nflask: NaOH', expectId: 'ai-diagram-titration' },
    ];
    for (const c of diagCases) {
      const spec = parseAiDiagramFence(c.raw);
      expect(spec).not.toBeNull();
      const html = renderToStaticMarkup(React.createElement(AiDiagramView, { spec: spec! }));
      expect(html).toContain(c.expectId);
    }
  });

  it('parses illustration fences, renders on-demand card, and returns honest errors when GEMINI_API_KEY is absent', async () => {
    const illSpec = parseAiIllustrationFence(
      'title: Structure of the Human Heart\nsubject: Biology\naspectRatio: 4:3\nprompt: Labeled cross-section showing all four chambers and valves.'
    );
    expect(illSpec?.title).toBe('Structure of the Human Heart');
    expect(illSpec?.aspectRatio).toBe('4:3');

    const richHtml = renderToStaticMarkup(
      React.createElement(AiRichText, {
        text: '```illustration\ntitle: Plant Cell\nsubject: Biology\nprompt: Labeled chloroplast, nucleus, and cell wall.\n```',
      })
    );
    expect(richHtml).toContain('data-testid="ai-study-illustration"');
    expect(richHtml).toContain('Generate Illustration');

    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const noKeyRes = await generateStudyIllustrationTool({
        title: 'Plant Cell',
        prompt: 'Labeled diagram of a plant cell',
      });
      expect(noKeyRes.ok).toBe(false);
      expect(noKeyRes.statusCode).toBe(503);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('enforces fontSize >= 13 across all SVG labels in QuestionContentRenderer and AiRichText and documents Stage A6 tools in server prompt', () => {
    for (const rel of [
      'src/components/common/QuestionContentRenderer.tsx',
      'src/components/common/AiRichText.tsx',
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      const matches = [...src.matchAll(/fontSize=["']?(\d+(?:\.\d+)?)["']?/g)];
      expect(matches.length).toBeGreaterThan(0);
      for (const m of matches) {
        expect(Number(m[1])).toBeGreaterThanOrEqual(13);
      }
    }

    const routesSrc = fs.readFileSync(path.resolve(process.cwd(), 'server/ai/routes.ts'), 'utf8');
    expect(routesSrc).toContain("'/illustration'");
    expect(routesSrc).toContain('histogram');
    expect(routesSrc).toContain('ogive');
    expect(routesSrc).toContain('scatter');
    expect(routesSrc).toContain('circle-theorem');
    expect(routesSrc).toContain('titration');
    expect(routesSrc).toContain('```illustration');
  });
});
