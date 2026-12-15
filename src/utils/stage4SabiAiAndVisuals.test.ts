// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeProportionalChartXPositions,
  parseNumberLineSpec,
  sanitizeAndCalibrateInlineSvg,
} from './visualGeometry';
import { parseAiChartFence, tokenizeRichBlocks } from '../components/common/AiRichText';
import { buildAssistantActionLaunchers } from './sabiChatIntent';
import { parseSseEventBlock, requestSabiAiChat } from './sabiAiTutorClient';

describe('Stage 4 — Visual Geometry, Calibrated Inline SVG, Number-Line, Proportional Charts & SSE Client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('1. sanitizes unsafe inline SVGs, enforces viewBox, and calibrates all <text>/<tspan> labels to >= 13px', () => {
    const dirtySvg = `
      <svg onclick="alert(1)">
        <script>window.pwn=1</script>
        <foreignObject><div>evil</div></foreignObject>
        <a href="javascript:alert(1)"><text x="10" y="20" font-size="9">Alpha</text></a>
        <text x="50" y="40" style="font-size: 10px; fill: #222">Beta</text>
        <text x="90" y="60">Gamma</text>
      </svg>
    `;

    const safe = sanitizeAndCalibrateInlineSvg(dirtySvg);
    expect(safe).toContain('<svg ');
    expect(safe).toContain('viewBox="0 0 360 220"');
    expect(safe).toContain('role="img"');
    expect(safe).not.toMatch(/<script/i);
    expect(safe).not.toMatch(/<foreignObject/i);
    expect(safe).not.toMatch(/onclick=/i);
    expect(safe).not.toMatch(/javascript:/i);
    expect(safe).not.toContain('font-size="9"');
    expect(safe).toContain('font-size="13"');
    expect(safe).toContain('font-size:13px');
    expect(safe).toContain('font-size="13.5"');
  });

  it('2. tokenizes raw inline <svg> blocks and ```number-line fences inside prose for AiRichText', () => {
    const markdown = [
      'Here is your diagram:',
      '',
      '<svg viewBox="0 0 200 100"><text x="20" y="50" font-size="10">Force</text></svg>',
      '',
      '```number-line',
      'expression: -2 < x <= 4',
      '```',
    ].join('\n');

    const blocks = tokenizeRichBlocks(markdown);
    expect(
      blocks.some((b) => b.kind === 'diagram' && b.diagram.shapeType === 'custom-svg'),
    ).toBe(true);
    expect(blocks.some((b) => b.kind === 'chart')).toBe(true);

    const parsedLine = parseAiChartFence('expression: -2 < x <= 4', 'number-line');
    expect(parsedLine?.chartType).toBe('number-line');
    expect(parsedLine?.expression).toBe('-2 < x <= 4');
  });

  it('3. computes proportional numeric X-axis positions vs categorical equal spacing', () => {
    const numeric = computeProportionalChartXPositions(
      [{ label: '0' }, { label: '2' }, { label: '10' }],
      60,
      300,
    );
    expect(numeric.isNumericAxis).toBe(true);
    expect(numeric.positions[0]).toBe(60);
    expect(numeric.positions[1]).toBe(120); // 20% across 300px = 60 + 60 = 120 (NOT midpoint 210)
    expect(numeric.positions[2]).toBe(360);

    const categorical = computeProportionalChartXPositions(
      [{ label: 'Rice' }, { label: 'Beans' }, { label: 'Yam' }],
      60,
      300,
    );
    expect(categorical.isNumericAxis).toBe(false);
    expect(categorical.positions[0]).toBe(60);
    expect(categorical.positions[1]).toBe(210);
    expect(categorical.positions[2]).toBe(360);
  });

  it('4. dynamically parses inequalities, rays, and point sets for number lines', () => {
    const compound = parseNumberLineSpec({ expression: '-2 < x <= 4' });
    expect(compound.segments).toHaveLength(1);
    expect(compound.segments[0]).toEqual({
      from: -2,
      to: 4,
      fromInclusive: false,
      toInclusive: true,
    });
    expect(compound.points.find((p) => p.value === -2)?.filled).toBe(false);
    expect(compound.points.find((p) => p.value === 4)?.filled).toBe(true);

    const rayRight = parseNumberLineSpec({ expression: 'x > 3' });
    expect(rayRight.segments).toEqual([
      { from: 3, to: '+inf', fromInclusive: false, toInclusive: false },
    ]);

    const reversedCompound = parseNumberLineSpec({ expression: '5 >= x > -1' });
    expect(reversedCompound.segments[0]).toEqual({
      from: -1,
      to: 5,
      fromInclusive: false,
      toInclusive: true,
    });
  });

  it('5. ensures all SVG text labels in QuestionContentRenderer and AiRichText are >= 13px', () => {
    const root = process.cwd();
    const qRenderer = fs.readFileSync(
      path.join(root, 'src/components/common/QuestionContentRenderer.tsx'),
      'utf8',
    );
    const aiRichText = fs.readFileSync(
      path.join(root, 'src/components/common/AiRichText.tsx'),
      'utf8',
    );

    for (const src of [qRenderer, aiRichText]) {
      const attrMatches = [...src.matchAll(/fontSize=["']?(\d+(?:\.\d+)?)["']?/g)];
      expect(attrMatches.length).toBeGreaterThan(5);
      for (const m of attrMatches) {
        expect(Number(m[1])).toBeGreaterThanOrEqual(13);
      }
    }
  });

  it('6. builds contextual Smart, Custom, and CBT launcher cards and parses SSE streams cleanly', async () => {
    const cards = buildAssistantActionLaunchers({
      intent: 'problem_solve',
      subject: 'Physics',
      topic: 'Projectile Motion',
      promptText: 'Calculate maximum height in projectile motion',
    });
    expect(cards.map((c) => c.kind)).toEqual(['smart', 'custom', 'cbt']);
    expect(cards[0].route).toContain('/practice/session');
    expect(cards[0].route).toContain('Physics');
    expect(cards[1].route).toContain('/practice/custom');
    expect(cards[2].route).toContain('/cbt');

    const parsedMeta = parseSseEventBlock('event: meta\ndata: {"subject":"Physics"}');
    expect(parsedMeta).toEqual({ event: 'meta', data: { subject: 'Physics' } });

    const encoder = new TextEncoder();
    const ssePayload = [
      'event: meta\ndata: {"subject":"Physics","topic":"Projectile Motion"}\n\n',
      'event: delta\ndata: {"delta":"Range "}\n\n',
      'event: delta\ndata: {"delta":"is $R = u^2 \\\\sin 2\\\\theta / g$."}\n\n',
      'event: done\ndata: {"reply":"Range is $R = u^2 \\\\sin 2\\\\theta / g$.","groundingSources":[{"title":"JAMB","url":"https://jamb.gov.ng"}]}\n\n',
    ];
    let idx = 0;
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'text/event-stream; charset=utf-8' }),
      body: {
        getReader: () => ({
          read: async () => {
            if (idx >= ssePayload.length) return { done: true, value: undefined };
            return { done: false, value: encoder.encode(ssePayload[idx++]) };
          },
        }),
      },
    }));
    vi.stubGlobal('fetch', mockFetch);

    const deltas: string[] = [];
    const res = await requestSabiAiChat(
      {
        messages: [{ role: 'user', content: 'Explain projectile range' }],
        subject: 'Physics',
      },
      {
        onDelta: (delta) => deltas.push(delta),
      },
    );

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(String((mockFetch.mock.calls[0] as any[])[0])).toContain('/api/ai/chat');
    expect(deltas).toEqual(['Range ', 'is $R = u^2 \\sin 2\\theta / g$.']);
    expect(res.ok).toBe(true);
    expect(res.data?.groundingSources).toHaveLength(1);
  });

  it('7. verifies Screen23 routes exclusively through /api/ai/chat (via requestSabiAiChat) and renders launchers & grounding sources', () => {
    const screen23 = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/Screen23SabiAssistantWonderland.tsx'),
      'utf8',
    );
    expect(screen23).toContain('requestSabiAiChat');
    expect(screen23).not.toContain("'/api/chat'");
    expect(screen23).toContain('data-testid="assistant-grounding-sources"');
    expect(screen23).toContain('data-testid="assistant-action-launchers"');
    expect(screen23).toContain('data-testid="assistant-streaming-bubble"');
  });
});
