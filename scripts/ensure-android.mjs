import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const gradleWrapperJar = path.join(androidDir, 'gradle', 'wrapper', 'gradle-wrapper.jar');
const appBuildGradle = path.join(androidDir, 'app', 'build.gradle');
const ANDROID_VERSION_CODE = 6;
const ANDROID_VERSION_NAME = '2.4.0';

/**
 * Ensures the Capacitor Android platform folder and gradle-wrapper.jar exist
 * (even when exported from environments that strip binary .jar files),
 * keeps Android version metadata synced, and patches AndroidManifest.xml and
 * styles.xml for SABI JAMB CBT.
 */
function ensureAndroidPlatform() {
  if (!fs.existsSync(appBuildGradle) || !fs.existsSync(gradleWrapperJar)) {
    console.log('[SABI Android] Android platform or gradle-wrapper.jar missing. Generating via Capacitor...');
    if (fs.existsSync(androidDir)) {
      fs.rmSync(androidDir, { recursive: true, force: true });
    }
    execSync('npx cap add android', { stdio: 'inherit', cwd: rootDir });
  }

  // 0. Keep Android versionCode, versionName & release signing guard aligned with current SABI release
  if (fs.existsSync(appBuildGradle)) {
    let gradle = fs.readFileSync(appBuildGradle, 'utf8');
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${ANDROID_VERSION_CODE}`);
    gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${ANDROID_VERSION_NAME}"`);
    fs.writeFileSync(appBuildGradle, gradle, 'utf8');
  }

  // 1. Patch AndroidManifest.xml for strict HTTPS, no ADB backup, network state, and sabi:// deep links
  const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
  if (fs.existsSync(manifestPath)) {
    let manifest = fs.readFileSync(manifestPath, 'utf8');

    manifest = manifest
      .replace(/\s*android:debuggable="(?:true|false)"/g, '')
      .replace(/android:usesCleartextTraffic="true"/g, 'android:usesCleartextTraffic="false"')
      .replace(/android:allowBackup="true"/g, 'android:allowBackup="false"');

    if (!manifest.includes('android:usesCleartextTraffic=')) {
      manifest = manifest.replace(
        '<application',
        '<application\n        android:usesCleartextTraffic="false"'
      );
    }
    if (!manifest.includes('android:allowBackup=')) {
      manifest = manifest.replace(
        '<application',
        '<application\n        android:allowBackup="false"'
      );
    }
    if (!manifest.includes('android:fullBackupContent=')) {
      manifest = manifest.replace(
        '<application',
        '<application\n        android:fullBackupContent="false"'
      );
    }
    if (!manifest.includes('android:dataExtractionRules=')) {
      manifest = manifest.replace(
        '<application',
        '<application\n        android:dataExtractionRules="@xml/data_extraction_rules"'
      );
    }
    if (!manifest.includes('android:networkSecurityConfig=')) {
      manifest = manifest.replace(
        '<application',
        '<application\n        android:networkSecurityConfig="@xml/network_security_config"'
      );
    }

    if (!manifest.includes('android.permission.ACCESS_NETWORK_STATE')) {
      manifest = manifest.replace(
        '<uses-permission android:name="android.permission.INTERNET" />',
        '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />'
      );
    }

    if (!manifest.includes('android:host="auth"')) {
      const authDeepLinkFilter = `
            <!-- Deep Link Intent Filter for Supabase Google OAuth & Email Verification (sabi://auth/callback) -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="sabi" android:host="auth" />
            </intent-filter>
        </activity>`;
      manifest = manifest.replace('</activity>', authDeepLinkFilter);
    }

    if (!manifest.includes('android:host="q"')) {
      const questionDeepLinkFilter = `
            <!-- Deep Link Intent Filter for Shared Question Snapshots (sabi://q/<questionId>) & SABI Assistant -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="sabi" android:host="q" />
                <data android:scheme="sabi" android:host="assistant" />
            </intent-filter>
        </activity>`;
      manifest = manifest.replace('</activity>', questionDeepLinkFilter);
    }

    // HTTPS Android App Links so tapping a WhatsApp https://<domain>/q/<id> link opens SABI App if installed
    let publicHost = 'sabi-tan.vercel.app';
    try {
      const configuredUrl = process.env.VITE_PUBLIC_WEB_URL || process.env.SABI_APP_URL || '';
      if (configuredUrl) {
        const parsedHost = new URL(configuredUrl).hostname;
        if (parsedHost && !parsedHost.includes('localhost')) {
          publicHost = parsedHost;
        }
      }
    } catch {
      // Keep default publicHost
    }

    if (!manifest.includes('android:pathPrefix="/q"')) {
      const httpsAppLinkFilter = `
            <!-- HTTPS App Link Intent Filter for Shared Question Links (https://${publicHost}/q/<questionId>) -->
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="${publicHost}" android:pathPrefix="/q" />
            </intent-filter>
        </activity>`;
      manifest = manifest.replace('</activity>', httpsAppLinkFilter);
    }

    fs.writeFileSync(manifestPath, manifest, 'utf8');
  }

  // 2. Patch styles.xml so Android status bar matches SABI Wonderland Yellow with dark icons
  const stylesPath = path.join(androidDir, 'app', 'src', 'main', 'res', 'values', 'styles.xml');
  if (fs.existsSync(stylesPath)) {
    const cleanStyles = `<?xml version="1.0" encoding="utf-8"?>
<resources>

    <!-- Base application theme. -->
    <style name="AppTheme" parent="Theme.AppCompat.Light.DarkActionBar">
        <item name="colorPrimary">@color/colorPrimary</item>
        <item name="colorPrimaryDark">@color/colorPrimaryDark</item>
        <item name="colorAccent">@color/colorAccent</item>
        <item name="android:windowBackground">#FFE51E</item>
        <item name="android:statusBarColor">#FFE51E</item>
        <item name="android:windowLightStatusBar">true</item>
        <item name="android:navigationBarColor">#2A085E</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
        <item name="android:windowBackground">#FFE51E</item>
        <item name="android:statusBarColor">#FFE51E</item>
        <item name="android:windowLightStatusBar">true</item>
        <item name="android:navigationBarColor">#2A085E</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">@drawable/splash</item>
        <item name="android:windowBackground">#FFE51E</item>
        <item name="android:statusBarColor">#FFE51E</item>
        <item name="android:windowLightStatusBar">true</item>
        <item name="android:navigationBarColor">#2A085E</item>
    </style>
</resources>
`;
    fs.writeFileSync(stylesPath, cleanStyles, 'utf8');
  }

  // 2b. Patch file_paths.xml, network_security_config.xml, and data_extraction_rules.xml
  const xmlDir = path.join(androidDir, 'app', 'src', 'main', 'res', 'xml');
  fs.mkdirSync(xmlDir, { recursive: true });

  const filePathsXmlPath = path.join(xmlDir, 'file_paths.xml');
  if (fs.existsSync(filePathsXmlPath)) {
    const filePathsXml = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="my_images" path="." />
    <cache-path name="my_cache_images" path="." />
    <external-cache-path name="my_external_cache_images" path="." />
    <files-path name="my_files" path="." />
    <external-files-path name="my_external_files" path="." />
</paths>
`;
    fs.writeFileSync(filePathsXmlPath, filePathsXml, 'utf8');
  }

  fs.writeFileSync(
    path.join(xmlDir, 'network_security_config.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>
</network-security-config>
`,
    'utf8'
  );

  fs.writeFileSync(
    path.join(xmlDir, 'data_extraction_rules.xml'),
    `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="root" />
        <exclude domain="database" />
        <exclude domain="sharedpref" />
        <exclude domain="external" />
    </cloud-backup>
    <device-transfer>
        <exclude domain="root" />
        <exclude domain="database" />
        <exclude domain="sharedpref" />
        <exclude domain="external" />
    </device-transfer>
</data-extraction-rules>
`,
    'utf8'
  );

  // 3. Remove any stale synced web assets so cap sync always writes a 100% fresh bundle
  const androidPublicDir = path.join(androidDir, 'app', 'src', 'main', 'assets', 'public');
  if (fs.existsSync(androidPublicDir)) {
    fs.rmSync(androidPublicDir, { recursive: true, force: true });
  }

  // 4. Ensure server.cjs / server.cjs.map are never copied into Android WebView assets
  for (const serverArtifact of ['server.cjs', 'server.cjs.map']) {
    const artifactPath = path.join(rootDir, 'dist', serverArtifact);
    if (fs.existsSync(artifactPath)) {
      fs.rmSync(artifactPath, { force: true });
    }
  }

  // 5. Ensure gradlew is executable on Unix/CI
  const gradlewPath = path.join(androidDir, 'gradlew');
  if (fs.existsSync(gradlewPath)) {
    try {
      fs.chmodSync(gradlewPath, 0o755);
    } catch {
      // Ignore chmod on Windows
    }
  }

  console.log('[SABI Android] Android platform verified, cleaned, and configured.');
}

ensureAndroidPlatform();
