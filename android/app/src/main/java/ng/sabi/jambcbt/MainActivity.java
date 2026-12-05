package ng.sabi.jambcbt;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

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
}
