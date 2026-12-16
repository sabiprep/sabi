import fs from 'fs';
import path from 'path';

const rootDir = process.cwd();
const checks = [];

function check(name, passed, detail = '') {
  checks.push({ name, passed: Boolean(passed), detail });
}

function readText(relPath) {
  const fullPath = path.join(rootDir, relPath);
  return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : '';
}

function main() {
  const pkgRaw = readText('package.json');
  const pkg = pkgRaw ? JSON.parse(pkgRaw) : {};
  const capRaw = readText('capacitor.config.json');
  const cap = capRaw ? JSON.parse(capRaw) : {};
  const gradle = readText('android/app/build.gradle');
  const varsGradle = readText('android/variables.gradle');
  const manifest = readText('android/app/src/main/AndroidManifest.xml');
  const networkXml = readText('android/app/src/main/res/xml/network_security_config.xml');
  const extractionXml = readText('android/app/src/main/res/xml/data_extraction_rules.xml');
  const proguard = readText('android/app/proguard-rules.pro');
  const mainActivity = readText('android/app/src/main/java/ng/sabi/jambcbt/MainActivity.java');
  const assetLinksRaw = readText('public/.well-known/assetlinks.json');
  const serverTs = readText('server.ts');
  const appTsx = readText('src/App.tsx');
  const profileTsx = readText('src/pages/Screen11AccountProfileWonderland.tsx');
  const bridgeTs = readText('src/utils/capacitorBridge.ts');
  const indexHtml = readText('index.html');
  const indexCss = readText('src/index.css');
  const snapshotTs = readText('src/utils/questionSnapshotStore.ts');

  // 1. Package & Version alignment
  check(
    'Package version & Android versionName/versionCode aligned',
    pkg.version === '2.4.0' &&
      gradle.includes('versionName "2.4.0"') &&
      /versionCode\s+6\b/.test(gradle),
    `package.json=${pkg.version}`
  );

  // 2. Play targetSdkVersion >= 35 (currently 36)
  const targetSdkMatch = varsGradle.match(/targetSdkVersion\s*=\s*(\d+)/);
  const targetSdk = targetSdkMatch ? Number(targetSdkMatch[1]) : 0;
  check('Android targetSdkVersion meets Play policy (>= 35)', targetSdk >= 35, `targetSdkVersion=${targetSdk}`);

  // 3. R8 / ProGuard release minification, debuggable false & resource shrinking
  check(
    'Android release build disables debuggable and enables minifyEnabled & shrinkResources',
    gradle.includes('debuggable false') &&
      gradle.includes('minifyEnabled true') &&
      gradle.includes('shrinkResources true') &&
      proguard.includes('com.getcapacitor.**'),
    'android/app/build.gradle + proguard-rules.pro'
  );

  // 4. Env-driven upload keystore signing + android:aab:release script
  check(
    'Android AAB release script & env-driven upload keystore signing configured',
    Boolean(pkg.scripts?.['android:aab:release']?.includes('bundleRelease')) &&
      gradle.includes('SABI_UPLOAD_STORE_FILE') &&
      gradle.includes('SABI_UPLOAD_STORE_PASSWORD') &&
      gradle.includes('SABI_UPLOAD_KEY_ALIAS') &&
      gradle.includes('SABI_UPLOAD_KEY_PASSWORD') &&
      gradle.includes('SABI_REQUIRE_SIGNED_RELEASE'),
    'package.json + signingConfigs.release'
  );

  // 5. Capacitor production security flags
  check(
    'Capacitor disables cleartext HTTP, mixed content, and WebView debugging',
    cap.appId === 'ng.sabi.jambcbt' &&
      cap.server?.cleartext === false &&
      cap.android?.allowMixedContent === false &&
      cap.android?.webContentsDebuggingEnabled === false,
    'capacitor.config.json'
  );

  // 6. Manifest & XML hardening
  check(
    'AndroidManifest.xml disables backup, debuggable, and cleartext traffic + sets security/extraction XML',
    !manifest.includes('android:debuggable="true"') &&
      manifest.includes('android:allowBackup="false"') &&
      manifest.includes('android:fullBackupContent="false"') &&
      manifest.includes('android:usesCleartextTraffic="false"') &&
      manifest.includes('android:networkSecurityConfig="@xml/network_security_config"') &&
      manifest.includes('android:dataExtractionRules="@xml/data_extraction_rules"') &&
      networkXml.includes('cleartextTrafficPermitted="false"') &&
      extractionXml.includes('<cloud-backup>') &&
      extractionXml.includes('<device-transfer>'),
    'AndroidManifest.xml + res/xml'
  );

  // 7. MainActivity WebView hardening
  check(
    'MainActivity gates WebView debugging on FLAG_DEBUGGABLE and locks file/mixed-content access',
    mainActivity.includes('ApplicationInfo.FLAG_DEBUGGABLE') &&
      mainActivity.includes('setAllowFileAccess(false)') &&
      mainActivity.includes('MIXED_CONTENT_NEVER_ALLOW'),
    'MainActivity.java'
  );

  // 8. Digital Asset Links
  check(
    'Digital Asset Links configured for ng.sabi.jambcbt',
    assetLinksRaw.includes('ng.sabi.jambcbt') &&
      serverTs.includes("app.get('/.well-known/assetlinks.json'"),
    '.well-known/assetlinks.json'
  );

  // 9. Privacy Policy, Terms & Self-Service Account Deletion
  check(
    'Privacy Policy, Terms, and Account Deletion routes + DELETE /api/profile/me present',
    appTsx.includes('path="/privacy"') &&
      appTsx.includes('path="/terms"') &&
      appTsx.includes('path="/delete-account"') &&
      profileTsx.includes('/api/profile/me') &&
      serverTs.includes("app.delete('/api/profile/me'"),
    'Screen26LegalWonderland + Screen11AccountProfileWonderland + server.ts'
  );

  // 10. Server secrets never packaged in Android assets
  check(
    'No server bundle (server.cjs) present inside Android WebView assets',
    !fs.existsSync(path.join(rootDir, 'android/app/src/main/assets/public/server.cjs')),
    'android/app/src/main/assets/public'
  );

  // 11. Hardware Back Protection & Offline Sync Recovery
  check(
    'Android hardware back-button guard and offline resume sync recovery wired',
    bridgeTs.includes('registerHardwareBackGuard') &&
      bridgeTs.includes('isActiveAssessmentRoute') &&
      bridgeTs.includes("CapApp.addListener('appStateChange'"),
    'src/utils/capacitorBridge.ts'
  );

  // 12. iOS Web App & Chrome High-DPI Snapshot Export
  check(
    'iOS Web App safe-area/touch polish and Chrome 2x high-DPI PNG snapshot export configured',
    indexHtml.includes('apple-mobile-web-app-capable') &&
      indexHtml.includes('viewport-fit=cover') &&
      indexCss.includes('-webkit-overflow-scrolling: touch') &&
      indexCss.includes('safe-area-inset-left') &&
      snapshotTs.includes('const highDpiScale ='),
    'index.html + src/index.css + questionSnapshotStore.ts'
  );

  // 13. Stage 6 Turnstile, Play Integrity & Persistent Rate Limiting
  const botProtectionTs = readText('server/middleware/botProtection.ts');
  const rateLimitTs = readText('server/middleware/rateLimit.ts');
  const ogCardTs = readText('server/snapshots/ogCardPng.ts');
  check(
    'Turnstile (Web), Play Integrity (Android), persistent rate limiting & dynamic OG PNG card wired',
    botProtectionTs.includes('verifyTurnstileToken') &&
      botProtectionTs.includes('verifyPlayIntegrityToken') &&
      rateLimitTs.includes('consume_api_rate_limit') &&
      mainActivity.includes('SabiNativeSecurity') &&
      ogCardTs.includes('renderQuestionOgCardPng') &&
      serverTs.includes("app.use('/api/public/og-question'"),
    'botProtection.ts + rateLimit.ts + MainActivity.java + ogCardPng.ts'
  );

  let failed = 0;
  console.log('\n=== SABI Google Play Release Readiness Check ===');
  for (const item of checks) {
    const icon = item.passed ? 'PASS' : 'FAIL';
    console.log(`[${icon}] ${item.name}${item.detail ? ` (${item.detail})` : ''}`);
    if (!item.passed) failed += 1;
  }
  console.log(`\nSummary: ${checks.length - failed}/${checks.length} checks passed.\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

main();
