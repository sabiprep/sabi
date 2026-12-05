import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getWonderlandDashboardState } from './wonderlandStudentState';
import { LEAGUE_TIER_META } from './progressInsightsEngine';

function collectTsxFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsxFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.tsx')) {
      files.push(full);
    }
  }
  return files;
}

describe('Stage 9 — Unified SABI Brand Color System & Copy Cleanup', () => {
  it('keeps dashboard subject ring colors strictly within SABI Purple, Deep Purple, Emerald, and Orange', () => {
    const allowedRings = ['#711AE3', '#260559', '#059669', '#EA580C'];
    const dashboard = getWonderlandDashboardState();
    expect(dashboard.subjects).toHaveLength(4);
    dashboard.subjects.forEach((subj) => {
      expect(allowedRings).toContain(subj.ringColor);
      expect(subj.ringColor).not.toBe('#2563EB');
    });
  });

  it('aligns LEAGUE_TIER_META surfaces to SABI brand purple/gold/orange washes', () => {
    expect(LEAGUE_TIER_META.novice.bannerBg).toBe('#3B0D91');
    expect(LEAGUE_TIER_META.novice.badgeBg).toBe('#EFE6FF');
    expect(LEAGUE_TIER_META.novice.badgeText).toBe('#6C19E5');
    expect(LEAGUE_TIER_META.contender.bannerBg).toBe('#260559');
    expect(LEAGUE_TIER_META.contender.badgeBg).toBe('#F4EFFC');
    expect(LEAGUE_TIER_META.contender.badgeText).toBe('#3B0D91');
  });

  it('uses SABI Deep Purple & Gold in Assemble Splash and IronMan emblem without telemetry text', () => {
    const splash = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/Screen1AssembleSplash.tsx'),
      'utf8'
    );
    const emblem = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/common/SabiIronManAssemble.tsx'),
      'utf8'
    );

    expect(splash).toContain('#1B0340');
    expect(splash).not.toContain('#060B18');
    expect(splash).not.toContain('bg-blue-600');
    expect(splash).not.toContain('SYNCING YOUR SABI ACCOUNT');

    expect(emblem).toContain('#6C19E5');
    expect(emblem).toContain('#FFE824');
    expect(emblem).not.toContain('#00E5FF');
    expect(emblem).not.toContain('#0055FF');
    expect(emblem).not.toContain('SABI ONLINE');
  });

  it('has zero off-brand blue, cyan, rose, pink, slate, or sky color tokens in active pages & components', () => {
    const pagesDir = path.resolve(process.cwd(), 'src/pages');
    const componentsDir = path.resolve(process.cwd(), 'src/components');
    const tsxFiles = [...collectTsxFiles(pagesDir), ...collectTsxFiles(componentsDir)];

    const forbiddenPattern =
      /(bg-|text-|border-|ring-|from-|to-|via-)(blue|cyan|sky|rose|slate|pink|indigo|teal)-|#FFF1F2|#FFE4E6|#FFE2E5|#BE123C|#9F1239|#E0F2FE|#EFF6FF|#2563EB|#E11D48|#060B18|#00E5FF|#0055FF|#0099FF|#00C8FF|#00C4FF|#475569/;

    const offenders: string[] = [];
    for (const file of tsxFiles) {
      const content = fs.readFileSync(file, 'utf8');
      if (forbiddenPattern.test(content)) {
        offenders.push(path.relative(process.cwd(), file));
      }
    }

    expect(offenders).toEqual([]);
  });
});
