package navigator.shell;

import android.graphics.Color;
import android.os.Bundle;
import android.net.Uri;
import android.content.Intent;
import android.webkit.PermissionRequest;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.ViewGroup;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        androidx.core.splashscreen.SplashScreen.installSplashScreen(this);
        registerPlugin(LanScanner.class);
        super.onCreate(state);
        enableLanCameraPermissions();
        int statusColor = Color.parseColor(getString(R.string.navigator_status_color));
        getWindow().setStatusBarColor(statusColor);
        double luminance = .2126 * Color.red(statusColor) + .7152 * Color.green(statusColor) + .0722 * Color.blue(statusColor);
        androidx.core.view.WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView())
                .setAppearanceLightStatusBars(luminance > 150);
        String endpoint = getString(R.string.navigator_cloud_url);
        if (endpoint.isEmpty()) return;
        // A cloud page runs in a separate WebView with no JavaScript bridge.
        WebView web = new WebView(this);
        web.getSettings().setUserAgentString(web.getSettings().getUserAgentString() + " NavigatorBackup/1");
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        Uri trusted = Uri.parse(endpoint);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if ("https".equals(url.getScheme()) && trusted.getHost().equalsIgnoreCase(url.getHost())
                        && trusted.getPort() == url.getPort()) return false;
                if (request.isForMainFrame() && "https".equals(url.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url)); }
                    catch (android.content.ActivityNotFoundException ignored) {}
                }
                return true;
            }
        });
        setContentView(web, new ViewGroup.LayoutParams(-1, -1));
        web.loadUrl(endpoint);
    }

    private void enableLanCameraPermissions() {
        getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override public void onPermissionRequest(PermissionRequest request) {
                Uri origin = request.getOrigin();
                String[] resources = request.getResources();
                if ("https".equals(origin.getScheme()) && "localhost".equalsIgnoreCase(origin.getHost())
                        && (origin.getPort() == -1 || origin.getPort() == 443)
                        && resources.length == 1 && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0])) {
                    // Capacitor requests the Android runtime permission before granting video to the page.
                    super.onPermissionRequest(request);
                } else {
                    request.deny();
                }
            }
        });
    }
}
