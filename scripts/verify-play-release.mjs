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

  // 3. R8 / ProGuard release minification & resource shrinking
  check(
    'Android release build enables minifyEnabled & shrinkResources',
    gradle.includes('minifyEnabled true') &&
      gradle.includes('shrinkResources true') &&
      proguard.includes('com.getcapacitor.**'),
    'android/app/build.gradle + proguard-rules.pro'
  );

  // 4. Env-driven upload keystore signing with zero hardcoded secrets
  check(
    'Android release signing reads SABI_UPLOAD_STORE_* from environment/properties',
    gradle.includes('SABI_UPLOAD_STORE_FILE') &&
      gradle.includes('SABI_UPLOAD_STORE_PASSWORD') &&
      gradle.includes('SABI_UPLOAD_KEY_ALIAS') &&
      gradle.includes('SABI_UPLOAD_KEY_PASSWORD'),
    'signingConfigs.release'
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
    'AndroidManifest.xml disables backup and cleartext traffic + sets security/extraction XML',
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
