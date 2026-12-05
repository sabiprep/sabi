// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { stripMathToReadableText } from './mathNormalization';
import {
  sanitizeSvgForSnapshot,
  drawCanvasVectorPrimitivesFromSvg,
  drawCanvasTableBlock,
  drawCanvasChartBlock,
  renderQuestionSnapshotPng,
  toggleQuestionSnapshot,
} from './questionSnapshotStore';

function createMockCanvasContext() {
  const fillTextCalls: string[] = [];
  let arcCalls = 0;
  let rectCalls = 0;
  let lineToCalls = 0;

  const ctx = {
    fillTextCalls,
    get arcCalls() {
      return arcCalls;
    },
    get rectCalls() {
      return rectCalls;
    },
    get lineToCalls() {
      return lineToCalls;
    },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    scale: () => {},
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {
      lineToCalls += 1;
    },
    quadraticCurveTo: () => {},
    arc: () => {
      arcCalls += 1;
    },
    rect: () => {
      rectCalls += 1;
    },
    fill: () => {},
    stroke: () => {},
    fillRect: () => {
      rectCalls += 1;
    },
    drawImage: () => {},
    createLinearGradient: () => ({
      addColorStop: () => {},
    }),
    measureText: (text: string) => ({ width: text.length * 11 }),
    fillText: (text: string) => {
      fillTextCalls.push(String(text));
    },
  } as unknown as CanvasRenderingContext2D & {
    fillTextCalls: string[];
    arcCalls: number;
    rectCalls: number;
    lineToCalls: number;
  };

  return ctx;
}

describe('Phase 11 — Complete Snapshot PNG Capture for Diagrams, Shapes, Graphs, Tables & KaTeX', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('1. converts complex nested KaTeX equations, chemical formulas, Greek symbols, and geometry notation into crisp Unicode for Canvas PNGs', () => {
    // Chemical formulas with \mathrm and subscripts
    expect(stripMathToReadableText('Calculate the molar mass of $\\mathrm{H_{2}SO_{4}}$ and $\\text{CO}_{2}$.')).toBe(
      'Calculate the molar mass of H₂SO₄ and CO₂.',
    );

    // Nested fractions and exponents
    expect(stripMathToReadableText('Simplify $\\frac{x^{2} - 4}{x - 2}$ when $x \\neq 2$.')).toBe(
      'Simplify (x² - 4)/(x - 2) when x ≠ 2.',
    );

    // Nested square roots and trigonometry / Greek symbols
    expect(stripMathToReadableText('Given $r = \\sqrt{x^{2} + y^{2}}$ and $\\theta = 30^\\circ$.')).toBe(
      'Given r = √(x² + y²) and θ = 30°.',
    );

    // Reversible reaction arrows & geometry operators
    expect(
      stripMathToReadableText(
        'In $\\triangle ABC$, $AB \\perp BC$, $\\angle A = 45^\\circ$, and $\\text{N}_2 + 3\\text{H}_2 \\rightleftharpoons 2\\text{NH}_3$.',
      ),
    ).toBe('In △ ABC, AB ⊥ BC, ∠ A = 45°, and N₂ + 3H₂ ⇌ 2NH₃.');
  });

  it('2. sanitizes inline SVG diagrams and draws vector shape primitives directly onto the 2D Canvas', () => {
    const rawSvg = `<svg viewBox="0 0 320 180"><polygon points="40,145 220,145 40,35" stroke="#6C19E5" /><circle cx="160" cy="90" r="45" /><line x1="20" y1="90" x2="300" y2="90" /><text x="120" y="165">$c = \\sqrt{a^{2} + b^{2}}$</text></svg>`;
    const sanitized = sanitizeSvgForSnapshot(rawSvg);
    expect(sanitized.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(sanitized.svg).toContain('width="320"');
    expect(sanitized.svg).toContain('height="180"');

    const ctx = createMockCanvasContext();
    const drawn = drawCanvasVectorPrimitivesFromSvg(ctx, rawSvg, 68, 300, 944, 240);
    expect(drawn).toBeGreaterThanOrEqual(4);
    expect(ctx.arcCalls).toBeGreaterThanOrEqual(1);
    expect(ctx.lineToCalls).toBeGreaterThanOrEqual(3);
    expect(ctx.fillTextCalls.some((t) => t.includes('c = √(a² + b²)'))).toBe(true);
  });

  it('3. draws structured tables and Bar, Line, and Pie charts directly onto the 2D Canvas', () => {
    const ctx = createMockCanvasContext();

    const tableH = drawCanvasTableBlock(
      ctx,
      {
        caption: 'Elemental Composition',
        headers: ['Element', 'Formula', 'Mass'],
        rows: [
          ['Sulphuric Acid', '$\\mathrm{H_2SO_4}$', '$98\\text{ g/mol}$'],
          ['Water', '$\\mathrm{H_2O}$', '$18\\text{ g/mol}$'],
        ],
      },
      68,
      300,
      944,
    );
    expect(tableH).toBeGreaterThan(100);
    expect(ctx.fillTextCalls).toContain('Elemental Composition');
    expect(ctx.fillTextCalls).toContain('H₂SO₄');

    const pieH = drawCanvasChartBlock(
      ctx,
      {
        chartType: 'pie',
        title: 'Atmospheric Gases',
        data: [
          { label: 'Nitrogen ($\\text{N}_2$)', value: 78 },
          { label: 'Oxygen ($\\text{O}_2$)', value: 21 },
          { label: 'Argon', value: 1 },
        ],
      },
      68,
      500,
      944,
    );
    expect(pieH).toBe(270);
    expect(ctx.fillTextCalls).toContain('Atmospheric Gases');
    expect(ctx.fillTextCalls.some((t) => t.includes('Nitrogen (N₂): 78 (78%)'))).toBe(true);

    const lineH = drawCanvasChartBlock(
      ctx,
      {
        chartType: 'line',
        title: 'Velocity-Time Graph',
        data: [
          { label: '0s', value: 0 },
          { label: '5s', value: 25 },
          { label: '10s', value: 50 },
        ],
      },
      68,
      800,
      944,
    );
    expect(lineH).toBe(270);
    expect(ctx.fillTextCalls).toContain('Velocity-Time Graph');
  });

  it('4. captures diagrams, charts, tables, reading passages, and KaTeX in renderQuestionSnapshotPng and preserves media in toggleQuestionSnapshot', async () => {
    const mockCtx = createMockCanvasContext();
    const origCreateElement = document.createElement.bind(document);
    let createdCanvasHeight = 0;

    const spy = (tagName: string) => {
      if (tagName.toLowerCase() === 'canvas') {
        const fakeCanvas = {
          width: 0,
          set height(v: number) {
            createdCanvasHeight = v;
          },
          get height() {
            return createdCanvasHeight;
          },
          getContext: () => mockCtx,
          toDataURL: () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['png'], { type: 'image/png' })),
        };
        return fakeCanvas as unknown as HTMLElement;
      }
      return origCreateElement(tagName);
    };

    document.createElement = spy as typeof document.createElement;
    try {
      const sampleQuestion = {
        id: 'SABI-PHY-DIAG-1',
        subjectCanonical: 'Physics',
        subjectLabel: 'Physics',
        topicLabel: 'Motion & Graphs',
        year: 2024,
        section: 'Use the velocity-time graph and right-angled triangle below to answer the question.',
        mediaType: 'chart' as const,
        mediaPayload: {
          svg: '<svg viewBox="0 0 320 180"><polygon points="40,145 220,145 40,35" /><text x="120" y="162">4 m/s</text></svg>',
          caption: 'Figure 1: Displacement Triangle',
          chart: {
            chartType: 'bar' as const,
            title: 'Kinetic Energy Distribution',
            data: [
              { label: 'Body A', value: 40 },
              { label: 'Body B', value: 80 },
            ],
          },
        },
        question:
          'Calculate the kinetic energy $E_k = \\frac{1}{2}mv^{2}$ of $\\mathrm{H_2O}$ flow.\n| Body | Mass (kg) |\n| --- | --- |\n| A | $2\\text{ kg}$ |\n| B | $4\\text{ kg}$ |',
        options: {
          A: '$16\\text{ J}$',
          B: '$32\\text{ J}$',
          C: '$64\\text{ J}$',
          D: '$128\\text{ J}$',
        },
        answer: 'B' as const,
        explanationShort: 'Using $E_k = \\frac{1}{2}mv^{2}$, $E_k = 32\\text{ J}$.',
        explanationFull: 'Using $E_k = \\frac{1}{2}mv^{2} = \\frac{1}{2}(4)(4^{2}) = 32\\text{ J}$.',
        explanationPidgin: 'Use $E_k = \\frac{1}{2}mv^{2}$ you go get $32\\text{ J}$.',
      };

      const saved = toggleQuestionSnapshot({
        question: sampleQuestion,
        mode: 'smart',
        wasAnswered: true,
        selectedOption: 'B',
        isCorrect: true,
      });
      expect(saved.action).toBe('saved');
      expect(saved.snapshot?.mediaPayload?.svg).toContain('<polygon');
      expect(saved.snapshot?.mediaPayload?.chart?.title).toBe('Kinetic Energy Distribution');

      const rendered = await renderQuestionSnapshotPng({
        question: sampleQuestion,
        mode: 'smart',
        includeAnswer: true,
        selectedOption: 'B',
        shareUrl: 'https://sabi-tan.vercel.app/q/SABI-PHY-DIAG-1',
      });

      expect(rendered).not.toBeNull();
      expect(rendered?.filename).toBe('sabi-sabi-phy-diag-1.png');
      // Dynamic height expanded beyond 1350 * 2 (2700) to fit passage + SVG shape + table + chart
      expect(createdCanvasHeight).toBeGreaterThan(2700);
      // Verify KaTeX stem, SVG text, table cell, chart title, and option text were all drawn onto the canvas
      expect(mockCtx.fillTextCalls.some((t) => t.includes('Eₖ = 1/2mv²'))).toBe(true);
      expect(mockCtx.fillTextCalls.some((t) => t.includes('4 m/s'))).toBe(true);
      expect(mockCtx.fillTextCalls.some((t) => t.includes('Figure 1: Displacement Triangle'))).toBe(true);
      expect(mockCtx.fillTextCalls.some((t) => t.includes('Kinetic Energy Distribution'))).toBe(true);
      expect(mockCtx.fillTextCalls.some((t) => t.includes('2 kg'))).toBe(true);
      expect(mockCtx.fillTextCalls.some((t) => t.includes('32 J'))).toBe(true);
    } finally {
      document.createElement = origCreateElement;
    }
  });
});
