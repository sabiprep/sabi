import { describe, expect, it, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('Stage 6 — Google Play Store Release Hardening', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('hardens Capacitor, AndroidManifest.xml, Gradle, ProGuard, and MainActivity for Play Store release', () => {
    const rootDir = process.cwd();
    const capConfig = JSON.parse(
      fs.readFileSync(path.join(rootDir, 'capacitor.config.json'), 'utf8')
    );
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    const gradle = fs.readFileSync(path.join(rootDir, 'android/app/build.gradle'), 'utf8');
    const varsGradle = fs.readFileSync(path.join(rootDir, 'android/variables.gradle'), 'utf8');
    const manifest = fs.readFileSync(
      path.join(rootDir, 'android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    const networkXml = fs.readFileSync(
      path.join(rootDir, 'android/app/src/main/res/xml/network_security_config.xml'),
      'utf8'
    );
    const extractionXml = fs.readFileSync(
      path.join(rootDir, 'android/app/src/main/res/xml/data_extraction_rules.xml'),
      'utf8'
    );
    const proguard = fs.readFileSync(path.join(rootDir, 'android/app/proguard-rules.pro'), 'utf8');
    const mainActivity = fs.readFileSync(
      path.join(rootDir, 'android/app/src/main/java/ng/sabi/jambcbt/MainActivity.java'),
      'utf8'
    );

    expect(capConfig.appId).toBe('ng.sabi.jambcbt');
    expect(capConfig.server?.cleartext).toBe(false);
    expect(capConfig.android?.allowMixedContent).toBe(false);
    expect(capConfig.android?.webContentsDebuggingEnabled).toBe(false);

    expect(pkg.scripts?.['android:aab:release']).toContain('bundleRelease');
    expect(pkg.scripts?.['android:play:check']).toContain('verify-play-release.mjs');

    expect(varsGradle).toContain('targetSdkVersion = 36');
    expect(gradle).toContain('minifyEnabled true');
    expect(gradle).toContain('shrinkResources true');
    expect(gradle).toContain('SABI_UPLOAD_STORE_FILE');
    expect(gradle).not.toMatch(/storePassword\s+["'][^"']+["']/);

    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).toContain('android:fullBackupContent="false"');
    expect(manifest).toContain('android:usesCleartextTraffic="false"');
    expect(manifest).toContain('android:networkSecurityConfig="@xml/network_security_config"');
    expect(manifest).toContain('android:dataExtractionRules="@xml/data_extraction_rules"');

    expect(networkXml).toContain('cleartextTrafficPermitted="false"');
    expect(extractionXml).toContain('<cloud-backup>');
    expect(extractionXml).toContain('<device-transfer>');
    expect(proguard).toContain('com.getcapacitor.**');

    expect(mainActivity).toContain('ApplicationInfo.FLAG_DEBUGGABLE');
    expect(mainActivity).toContain('setAllowFileAccess(false)');
    expect(mainActivity).toContain('MIXED_CONTENT_NEVER_ALLOW');
  });

  it('provides public Privacy Policy, Terms of Service, Delete Account UI routes and Play-safe Digital Asset Links', () => {
    const rootDir = process.cwd();
    const appTsx = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
    const legalTsx = fs.readFileSync(
      path.join(rootDir, 'src/pages/Screen26LegalWonderland.tsx'),
      'utf8'
    );
    const profileTsx = fs.readFileSync(
      path.join(rootDir, 'src/pages/Screen11AccountProfileWonderland.tsx'),
      'utf8'
    );
    const authTsx = fs.readFileSync(
      path.join(rootDir, 'src/pages/Screen3AuthWonderland.tsx'),
      'utf8'
    );
    const assetLinks = JSON.parse(
      fs.readFileSync(path.join(rootDir, 'public/.well-known/assetlinks.json'), 'utf8')
    );
    const vercelJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));

    expect(appTsx).toContain('path="/privacy"');
    expect(appTsx).toContain('path="/terms"');
    expect(appTsx).toContain('path="/delete-account"');
    expect(legalTsx).toContain('/api/profile/me');
    expect(profileTsx).toContain('apiDeleteJson');
    expect(profileTsx).toContain("'/api/profile/me'");
    expect(authTsx).toContain("navigate('/privacy')");
    expect(authTsx).toContain("navigate('/terms')");

    expect(assetLinks[0]?.target?.package_name).toBe('ng.sabi.jambcbt');
    expect(
      vercelJson.rewrites?.some(
        (r: { source?: string; destination?: string }) =>
          r.source === '/.well-known/assetlinks.json' && r.destination === '/api/index'
      )
    ).toBe(true);
    expect(
      vercelJson.rewrites?.some(
        (r: { source?: string; destination?: string }) =>
          r.source === '/q/(.*)' && r.destination === '/api/index'
      )
    ).toBe(true);
  });

  it('preserves section, imageUrl, mediaType, and mediaPayload in Mistake Vault and keeps full 180Q CBT history', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    });
    vi.stubGlobal('window', {
      localStorage: (globalThis as any).localStorage,
      dispatchEvent: vi.fn(),
    });

    const {
      loadCbtMockHistory,
      loadLastCbtMockResult,
      loadMistakesVault,
      recordMistakeInVault,
      saveCbtMockResult,
    } = await import('./cbtAndCustomEngine');

    recordMistakeInVault(
      {
        id: 'BIO-MEDIA-2024-7',
        subjectCanonical: 'Biology',
        subjectLabel: 'Biology',
        topicLabel: 'Cell Transport',
        section: 'Refer to the osmosis diagram below.',
        imageUrl: 'https://cdn.sabi.ng/bio/osmosis.png',
        mediaType: 'image',
        mediaPayload: { caption: 'Semi-permeable membrane' },
        question: 'Which process moves water across a semi-permeable membrane?',
        options: { A: 'Diffusion', B: 'Osmosis', C: 'Active transport', D: 'Transpiration' },
        answer: 'B',
        explanationShort: 'Osmosis moves water molecules.',
        explanationFull: 'Water moves down a water potential gradient via osmosis.',
        explanationPidgin: 'Na osmosis be movement of water.',
      },
      'A'
    );

    const vault = loadMistakesVault();
    expect(vault).toHaveLength(1);
    expect(vault[0].section).toBe('Refer to the osmosis diagram below.');
    expect(vault[0].imageUrl).toBe('https://cdn.sabi.ng/bio/osmosis.png');
    expect(vault[0].mediaType).toBe('image');
    expect(vault[0].mediaPayload).toEqual({ caption: 'Semi-permeable membrane' });

    const reviewItems180 = Array.from({ length: 180 }, (_, idx) => ({
      question: {
        id: `JAMB-180-${idx + 1}`,
        examIndex: idx,
        subjectOrderIndex: idx % 40,
        difficulty: 'medium' as const,
        subjectCanonical: idx < 60 ? 'English Language' : 'Physics',
        subjectLabel: idx < 60 ? 'English' : 'Physics',
        topicLabel: 'Syllabus Core',
        question: `Question number ${idx + 1}`,
        options: { A: 'Opt A', B: 'Opt B', C: 'Opt C', D: 'Opt D' },
        answer: 'A' as const,
        explanationShort: 'Short',
        explanationFull: 'Full',
        explanationPidgin: 'Pidgin',
      },
      selectedOption: 'A' as const,
      isCorrect: true,
      isFlagged: false,
    }));

    saveCbtMockResult(
      {
        id: 'cbt-full-180-test',
        preset: 'full_180',
        sourceMode: 'shuffle',
        selectedYear: null,
        title: 'Curriculum Shuffle · Full JAMB UTME Mock (180Q)',
        completedAt: '2026-12-16T00:00:00.000Z',
        totalQuestions: 180,
        answeredCount: 180,
        correctCount: 180,
        accuracyPercent: 100,
        scaledUtme400: 400,
        durationUsedSeconds: 4200,
        timeLimitSeconds: 7200,
        subjectScores: [],
        weakestSubjectCanonical: 'Physics',
        weakestSubjectLabel: 'Physics',
        reviewItems: reviewItems180,
      },
      { skipLocalXpEvent: true }
    );

    const last = loadLastCbtMockResult();
    const history = loadCbtMockHistory();
    expect(last?.reviewItems).toHaveLength(180);
    expect(history[0]?.reviewItems).toHaveLength(180);
    vi.unstubAllGlobals();
  });

  it('serves stage6 /api/health, Digital Asset Links, OG PNG cards, /q/:id SSR metadata, and protects DELETE /api/profile/me', async () => {
    vi.doMock('../../server/config', () => ({
      config: {
        port: 3000,
        nodeEnv: 'test',
        isProduction: false,
        isTest: true,
        maxJsonBody: '1mb',
        instantVerify: false,
        allowedOrigins: [],
        rateLimitWindowMs: 60_000,
        rateLimitMax: 120,
        authRateLimitMax: 10,
        aiRateLimitMax: 20,
      },
      isProduction: false,
      isTest: true,
      SUPABASE_URL: 'https://test.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
      isOriginAllowed: () => true,
    }));

    const deleteEqSpy = vi.fn().mockResolvedValue({ error: null });
    const deleteUserSpy = vi.fn().mockResolvedValue({ error: null });
    const getUserSpy = vi.fn().mockResolvedValue({
      data: {
        user: {
          id: 'user-stage6-delete',
          email: 'candidate@sabi.ng',
          app_metadata: { providers: ['email'] },
          user_metadata: { full_name: 'Ada Candidate' },
        },
      },
      error: null,
    });

    vi.doMock('../../server/lib/supabaseAdmin', () => ({
      hasServiceRoleKey: true,
      SUPABASE_ADMIN_ERROR: null,
      supabaseAdmin: {
        auth: {
          getUser: getUserSpy,
          admin: {
            deleteUser: deleteUserSpy,
          },
        },
        from: () => ({
          update: () => ({
            eq: vi.fn().mockResolvedValue({ error: null }),
          }),
          delete: () => ({
            eq: deleteEqSpy,
          }),
          select: () => ({
            in: () => ({
              limit: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
      },
    }));

    process.env.VERCEL = '1';
    process.env.ANDROID_SHA256_FINGERPRINT =
      'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99';

    const request = (await import('supertest')).default;
    const { app: expressApp } = await import('../../server');

    const healthRes = await request(expressApp).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.stage).toBe('stage6-play-store-hardening');
    expect(healthRes.body).toHaveProperty('turnstile_configured');
    expect(healthRes.body).toHaveProperty('play_integrity_configured');
    expect(healthRes.body.persistent_rate_limit_enabled).toBe(true);

    const ogPngRes = await request(expressApp).get('/api/public/og-question/SABI-CHM-PT-1.png');
    expect(ogPngRes.status).toBe(200);
    expect(ogPngRes.headers['content-type']).toContain('image/png');

    const ogPageRes = await request(expressApp)
      .get('/q/SABI-CHM-PT-1')
      .set('Host', 'sabi-tan.vercel.app')
      .set('X-Forwarded-Proto', 'https');
    expect(ogPageRes.status).toBe(200);
    expect(ogPageRes.text).toContain('/api/public/og-question/SABI-CHM-PT-1.png');

    const assetRes = await request(expressApp).get('/.well-known/assetlinks.json');
    expect(assetRes.status).toBe(200);
    expect(assetRes.body[0]?.target?.package_name).toBe('ng.sabi.jambcbt');
    expect(assetRes.body[0]?.target?.sha256_cert_fingerprints).toEqual([
      'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99',
    ]);

    const unauthDelete = await request(expressApp).delete('/api/profile/me');
    expect(unauthDelete.status).toBe(401);

    const authDelete = await request(expressApp)
      .delete('/api/profile/me')
      .set('Authorization', 'Bearer valid-stage6-token');
    expect(authDelete.status).toBe(200);
    expect(authDelete.body.status).toBe('deleted');
    expect(authDelete.body.deletedUserId).toBe('user-stage6-delete');
    expect(deleteEqSpy).toHaveBeenCalled();
    expect(deleteUserSpy).toHaveBeenCalledWith('user-stage6-delete');
  });
});
