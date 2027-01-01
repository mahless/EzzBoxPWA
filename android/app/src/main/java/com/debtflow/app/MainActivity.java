package com.debtflow.app;

import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private void lockWebViewFontScale() {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView != null && webView.getSettings() != null) {
            webView.getSettings().setTextZoom(100);
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        lockWebViewFontScale();
    }

    @Override
    public void onResume() {
        super.onResume();
        lockWebViewFontScale();
    }
}
