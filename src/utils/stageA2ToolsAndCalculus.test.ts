// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  extractHttpUrls,
  fetchUrlReadableContent,
  fetchUrlsFromConversation,
  htmlToReadableText,
  isPrivateOrReservedIp,
  validatePublicUrlSafety,
} from '../../server/ai/assistantTools';
import { classifySabiChatIntent } from './sabiChatIntent';
import { buildClientSyllabusChatReply, detectPracticeDirectoryIntent } from './sabiAiTutorClient';
import { inferSubjectAndTopicFromConversation } from './topicAliasMapper';
import { normalizeAlocMathAndMarkup } from './mathNormalization';
import { AiRichText, tokenizeRichBlocks } from '../components/common/AiRichText';
import MathText from '../components/MathText';

describe('Stage A2 — Agentic URL Tools, SSRF Safety, Calculus KaTeX & Request Understanding', () => {
  it('1. blocks SSRF targets (loopback, RFC1918, metadata, IPv6 ULA/link-local, bad schemes, DNS rebinding)', async () => {
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('10.20.30.40')).toBe(true);
    expect(isPrivateOrReservedIp('172.16.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.1')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('0.0.0.0')).toBe(true);
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('fe80::1')).toBe(true);
    expect(isPrivateOrReservedIp('fc00::1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);

    const blockedUrls = [
      'http://127.0.0.1:3000/api/health',
      'http://localhost:5432',
      'http://169.254.169.254/latest/meta-data/',
      'https://user:pass@example.com/secret',
      'file:///etc/passwd',
      'http://internal.service.local/admin',
      'http://metadata.google.internal/computeMetadata/v1/',
    ];

    for (const u of blockedUrls) {
      const check = await validatePublicUrlSafety(u, { skipDnsLookup: true });
      expect(check.safe).toBe(false);
    }

    // DNS resolving to private IP must be blocked
    const rebindCheck = await validatePublicUrlSafety('https://rebind.example.com/test', {
      dnsLookupFn: (async () => [{ address: '127.0.0.1', family: 4 }]) as any,
    });
    expect(rebindCheck.safe).toBe(false);

    // Public IP resolution succeeds cleanly
    const safeCheck = await validatePublicUrlSafety('https://jamb.gov.ng/syllabus', {
      dnsLookupFn: (async () => [{ address: '104.21.48.10', family: 4 }]) as any,
    });
    expect(safeCheck.safe).toBe(true);
    expect(safeCheck.domain).toBe('jamb.gov.ng');
  });

  it('2. extracts URLs safely, strips HTML scripts/tags, validates redirects, and produces grounding sources', async () => {
    const prompt =
      'Please read https://jamb.gov.ng/brochure, and also check https://myschool.ng/classroom/mathematics.';
    expect(extractHttpUrls(prompt)).toEqual([
      'https://jamb.gov.ng/brochure',
      'https://myschool.ng/classroom/mathematics',
    ]);

    const parsed = htmlToReadableText(
      `<!doctype html><html><head><title>JAMB Maths &amp; Calculus</title><script>evil()</script><style>body{}</style></head><body><h1>Differentiation</h1><p>Power rule: dy/dx of x^3 is 3x^2.</p></body></html>`
    );
    expect(parsed.title).toBe('JAMB Maths & Calculus');
    expect(parsed.excerpt).toContain('Differentiation');
    expect(parsed.excerpt).toContain('Power rule: dy/dx of x^3 is 3x^2.');
    expect(parsed.excerpt).not.toContain('evil()');

    // Redirect to SSRF loopback must be blocked before fetching second hop
    const ssrfRedirectFetch = vi.fn(async () => ({
      ok: false,
      status: 302,
      headers: new Headers({ location: 'http://169.254.169.254/latest/meta-data/' }),
    })) as any;

    const blockedRedirectRes = await fetchUrlReadableContent('https://public-site.org/go', {
      fetchImpl: ssrfRedirectFetch,
      dnsLookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as any,
    });
    expect(blockedRedirectRes.ok).toBe(false);
    expect(ssrfRedirectFetch).toHaveBeenCalledTimes(1);

    // Valid public webpage read returns title, excerpt, and grounding source
    const okFetch = vi.fn(async () =>
      new Response(
        '<html><head><title>UTME Syllabus Guide</title></head><body><p>Integration reverses differentiation.</p></body></html>',
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
      )
    ) as any;

    const convResult = await fetchUrlsFromConversation(
      [{ role: 'user', content: 'Summarize https://study.ng/utme-calculus for me.' }],
      {
        fetchImpl: okFetch,
        dnsLookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as any,
      }
    );
    expect(convResult.groundingSources).toEqual([
      { title: 'UTME Syllabus Guide', url: 'https://study.ng/utme-calculus', domain: 'study.ng' },
    ]);
    expect(convResult.urlToolContext).toContain('Integration reverses differentiation.');
  });

  it('3. classifies "form a calculus question and solve it" as problem_solve (never suppressing full solution) while keeping bulk quizzes as practice_directory', () => {
    const formAndSolve = classifySabiChatIntent(
      'Form a calculus question and solve it step by step with calculus symbols'
    );
    expect(formAndSolve.intent).toBe('problem_solve');

    const formDir = detectPracticeDirectoryIntent(
      'Form a calculus question and solve it step by step'
    );
    expect(formDir.wantsPracticeDirectory).toBe(false);

    const inferredTopic = inferSubjectAndTopicFromConversation({
      selectedSubject: 'All Subjects',
      prompt: 'Form a calculus question on turning points and solve it',
      chosenSubjects: ['English Language', 'Mathematics', 'Physics', 'Chemistry'],
    });
    expect(inferredTopic.subjectCanonical).toBe('Mathematics');
    expect(inferredTopic.topicLabel).toBe('Differentiation & Integration');

    const bulkQuiz = classifySabiChatIntent('Create 15 calculus practice questions to quiz me');
    expect(bulkQuiz.intent).toBe('practice_directory');
    expect(detectPracticeDirectoryIntent('Create 15 calculus practice questions to quiz me').wantsPracticeDirectory).toBe(true);

    const urlPrompt = classifySabiChatIntent('https://jamb.gov.ng/syllabus check this link');
    expect(urlPrompt.intent).toBe('concept_or_comparison');
  });

  it('4. normalizes calculus notation and renders multi-line display KaTeX blocks intact in AiRichText & MathText', () => {
    const plainCalc = 'Find dy/dx and lim_(x->0) sin(x)/x plus ∫_(0)^(2) x^2 dx';
    const normalized = normalizeAlocMathAndMarkup(plainCalc);
    expect(normalized).toContain('\\frac{dy}{dx}');
    expect(normalized).toContain('\\lim_{x \\to 0}');
    expect(normalized).toContain('\\int_{0}^{2}');

    const html = renderToStaticMarkup(React.createElement(MathText, { text: plainCalc }));
    expect(html).toContain('katex');

    const multiLineAligned = [
      '**Question:** Evaluate the integral.',
      '',
      '$$',
      '\\begin{aligned}',
      '\\int_{1}^{3} (3x^2 - 4x)\\,dx &= \\left[x^3 - 2x^2\\right]_{1}^{3} \\\\',
      '&= (27 - 18) - (1 - 2) = 10',
      '\\end{aligned}',
      '$$',
    ].join('\n');

    const blocks = tokenizeRichBlocks(multiLineAligned);
    expect(blocks.some((b) => b.kind === 'math' && b.content.includes('\\begin{aligned}'))).toBe(
      true
    );

    const richHtml = renderToStaticMarkup(React.createElement(AiRichText, { text: multiLineAligned }));
    expect(richHtml).toContain('katex');
    expect(richHtml).not.toContain('$$');

    const fallbackCalc = buildClientSyllabusChatReply({
      question: 'Form a calculus integration question and solve it step by step',
      subject: 'Mathematics',
      topic: 'Differentiation & Integration',
    });
    expect(fallbackCalc.reply).toContain('\\int_{1}^{3}');
    expect(fallbackCalc.reply).toContain('Final Answer');
  });
});
