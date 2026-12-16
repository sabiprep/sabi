package ng.sabi.jambcbt;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

public class MainActivity extends BridgeActivity {

    @Override
    protected void attachBaseContext(Context newBase) {
        if (newBase != null) {
            Configuration overrideConfig = new Configuration(
                newBase.getResources().getConfiguration()
            );
            if (overrideConfig.fontScale != 1.0f) {
                overrideConfig.fontScale = 1.0f;
                Context scaledContext = newBase.createConfigurationContext(overrideConfig);
                super.attachBaseContext(scaledContext);
                return;
            }
        }
        super.attachBaseContext(newBase);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        boolean isDebuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(isDebuggable);
        getWindow().getDecorView().setBackgroundColor(Color.parseColor("#FFE51E"));
        lockWebViewScaling();
        registerNativeSecurityBridge();
    }

    @Override
    public void onStart() {
        super.onStart();
        lockWebViewScaling();
    }

    private void lockWebViewScaling() {
        if (this.bridge == null) {
            return;
        }
        WebView webView = this.bridge.getWebView();
        if (webView == null) {
            return;
        }
        WebSettings settings = webView.getSettings();
        if (settings == null) {
            return;
        }
        settings.setTextZoom(100);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    }

    private void registerNativeSecurityBridge() {
        if (this.bridge == null) {
            return;
        }
        WebView webView = this.bridge.getWebView();
        if (webView == null) {
            return;
        }
        webView.addJavascriptInterface(new SabiNativeSecurityBridge(getApplicationContext()), "SabiNativeSecurity");
    }

    private static class SabiNativeSecurityBridge {
        private final Context appContext;

        SabiNativeSecurityBridge(Context context) {
            this.appContext = context;
        }

        @JavascriptInterface
        public String getPackageName() {
            return appContext.getPackageName();
        }

        /**
         * Requests a Google Play Integrity token when Play Integrity SDK & cloud project number
         * metadata (`sabi_play_cloud_project_number`) are configured on the release build.
         * Safely returns empty string when unlinked so offline/dev APKs never crash.
         */
        @JavascriptInterface
        public String requestIntegrityToken(String nonceJson) {
            try {
                ApplicationInfo ai = appContext.getPackageManager().getApplicationInfo(
                    appContext.getPackageName(),
                    PackageManager.GET_META_DATA
                );
                long cloudProjectNumber = 0L;
                if (ai.metaData != null) {
                    Object rawProj = ai.metaData.get("sabi_play_cloud_project_number");
                    if (rawProj != null) {
                        cloudProjectNumber = Long.parseLong(String.valueOf(rawProj).trim());
                    }
                }
                if (cloudProjectNumber <= 0L) {
                    return "";
                }

                Class<?> factoryClass = Class.forName("com.google.android.play.core.integrity.IntegrityManagerFactory");
                Method createMethod = factoryClass.getMethod("create", Context.class);
                Object integrityManager = createMethod.invoke(null, appContext);

                Class<?> reqClass = Class.forName("com.google.android.play.core.integrity.IntegrityTokenRequest");
                Method builderMethod = reqClass.getMethod("builder");
                Object builder = builderMethod.invoke(null);

                String rawNonce = (nonceJson != null && !nonceJson.isEmpty())
                    ? nonceJson
                    : String.valueOf(System.currentTimeMillis());
                String encodedNonce = Base64.encodeToString(
                    rawNonce.getBytes(StandardCharsets.UTF_8),
                    Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING
                );

                builder.getClass().getMethod("setNonce", String.class).invoke(builder, encodedNonce);
                builder.getClass().getMethod("setCloudProjectNumber", long.class).invoke(builder, cloudProjectNumber);
                Object tokenRequest = builder.getClass().getMethod("build").invoke(builder);

                Object task = integrityManager
                    .getClass()
                    .getMethod("requestIntegrityToken", reqClass)
                    .invoke(integrityManager, tokenRequest);

                final AtomicReference<String> tokenRef = new AtomicReference<>("");
                final CountDownLatch latch = new CountDownLatch(1);

                Class<?> tasksClass = Class.forName("com.google.android.gms.tasks.Tasks");
                Method awaitMethod = tasksClass.getMethod("await", Class.forName("com.google.android.gms.tasks.Task"), long.class, TimeUnit.class);
                Object response = awaitMethod.invoke(null, task, 5L, TimeUnit.SECONDS);
                if (response != null) {
                    Object tokenVal = response.getClass().getMethod("token").invoke(response);
                    if (tokenVal != null) {
                        tokenRef.set(String.valueOf(tokenVal));
                    }
                }
                latch.countDown();
                return tokenRef.get();
            } catch (Throwable ignored) {
                return "";
            }
        }
    }
}
