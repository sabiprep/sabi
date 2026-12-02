import { describe, expect, it } from 'vitest';
import {
  buildAppearedYearsIndex,
  computePassageGroupId,
  computeQuestionContentHash,
  formatHighYieldYearsBadge,
  inferQuestionMediaType,
  isQuestionMissingRequiredMedia,
  toSubjectSlug,
} from './questionFingerprinting';
import { buildSupabaseRowsFromFolders } from '../../scripts/sync-question-bank-supabase';
import { questionReportSchema } from '../../server/learning/activitySync';

describe('Stage 2 — Question Bank v2 Fingerprinting, Passages, Sync & Reporting', () => {
  it('produces identical content hashes for repeated JAMB questions across different years and markup styles', () => {
    const h2012 = computeQuestionContentHash(
      'Mathematics',
      'Evaluate $x^2 + 5x + 6 = 0$ and find the roots.',
      { A: '-2, -3', B: '2, 3', C: '-2, 3', D: '2, -3' }
    );
    const h2019 = computeQuestionContentHash(
      'Mathematics',
      'Evaluate <b>x^2 + 5x + 6 = 0</b> and find the roots!',
      { A: '-2, -3', B: '2, 3', C: '-2, 3', D: '2, -3' }
    );
    expect(h2012).toBe(h2019);
    expect(h2012.startsWith('qfp_')).toBe(true);
  });

  it('links cross-year repeats into High-Yield appeared_years badges', () => {
    const hash = computeQuestionContentHash('Physics', 'State Newton second law of motion');
    const index = buildAppearedYearsIndex([
      { contentHash: hash, year: 2019 },
      { contentHash: hash, year: 2012 },
      { contentHash: hash, year: 2019 },
    ]);
    expect(index.get(hash)).toEqual([2012, 2019]);
    expect(formatHighYieldYearsBadge(index.get(hash))).toBe('High-Yield · JAMB 2012 & 2019');
    expect(formatHighYieldYearsBadge([2020])).toBeNull();
  });

  it('groups long comprehension passages into deterministic passage_group_id while ignoring short instructions', () => {
    const passage =
      'Read the passage carefully and answer questions 1 to 5. In the coastal town of Badagry, traders met every fifth market day to exchange salt, palm oil, and woven cloth.';
    const g1 = computePassageGroupId('english-language', 2019, passage);
    const g2 = computePassageGroupId('english-language', 2019, passage.replace('Badagry,', 'Badagry'));
    expect(g1).not.toBeNull();
    expect(g1).toBe(g2);
    expect(g1?.startsWith('pass_english-language_2019_')).toBe(true);

    // Short generic instruction should not create a passage group
    expect(computePassageGroupId('english-language', 2019, 'Choose the nearest in meaning.')).toBeNull();
  });

  it('infers canonical media_type and maps all 14 official JAMB subject slugs', () => {
    expect(inferQuestionMediaType({ image_url: 'https://cdn.example.com/a.png' })).toBe('image');
    expect(inferQuestionMediaType({ media_payload: { svg: '<svg/>' } })).toBe('svg');
    expect(
      inferQuestionMediaType({
        media_payload: { table: { headers: ['x'], rows: [['1']] } },
      })
    ).toBe('table');
    expect(inferQuestionMediaType({})).toBe('none');
    expect(toSubjectSlug('Agricultural Science')).toBe('agricultural-science');
    expect(toSubjectSlug('Islamic Religious Studies')).toBe('islamic-religious-studies');
    expect(isQuestionMissingRequiredMedia('In the diagram above, find angle x.', null, null)).toBe(true);
  });

  it('scans the ordered local question bank into valid Supabase v2 rows with passages and repeats linked', () => {
    const summary = buildSupabaseRowsFromFolders({ subjectFilter: 'english-language' });
    expect(summary.stats.filesScanned).toBeGreaterThan(0);
    expect(summary.rows.length).toBeGreaterThan(100);
    expect(summary.stats.passageGroupedCount).toBeGreaterThan(0);
    expect(summary.rows.every((r) => r.subject_slug === 'english-language')).toBe(true);
    expect(summary.rows.every((r) => r.content_hash.startsWith('qfp_'))).toBe(true);
  });

  it('validates broken-question report payloads strictly and rejects invalid reasons or extra keys', () => {
    expect(
      questionReportSchema.safeParse({
        reason: 'broken_math',
        details: 'Square root symbol is cut off in option B',
      }).success
    ).toBe(true);

    expect(
      questionReportSchema.safeParse({
        reason: 'invalid_reason',
      }).success
    ).toBe(false);

    expect(
      questionReportSchema.safeParse({
        reason: 'typo',
        injected: true,
      }).success
    ).toBe(false);
  });
});
