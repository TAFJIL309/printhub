package in.printhub.erp.mobile;

import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    private static final String PREFS_NAME = "ph_auth_persist";
    private static final String KEY_SESSION_COOKIE = "ph_session_cookie";
    private static final String KEY_WORKSPACE_COOKIE = "ph_workspace_cookie";
    private static final String[] PRIMARY_URLS = new String[] {
        "https://printhub-ashen.vercel.app",
        "https://printhub-tafjil.vercel.app"
    };

    private String extractCookieValue(String rawCookieHeader, String targetName) {
        if (rawCookieHeader == null || rawCookieHeader.isEmpty()) return null;
        String[] parts = rawCookieHeader.split(";");
        for (String part : parts) {
            String trimmed = part.trim();
            if (trimmed.startsWith(targetName + "=")) {
                String val = trimmed.substring(targetName.length() + 1).trim();
                if (!val.isEmpty()) return val;
            }
        }
        return null;
    }

    private void restorePersistedSessionCookies(CookieManager cookieManager) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String savedSession = prefs.getString(KEY_SESSION_COOKIE, null);
        String savedWorkspace = prefs.getString(KEY_WORKSPACE_COOKIE, "production");
        if (savedSession == null || savedSession.isEmpty()) return;

        boolean restoredAny = false;
        for (String origin : PRIMARY_URLS) {
            String existing = cookieManager.getCookie(origin);
            if (extractCookieValue(existing, "ph_session") == null) {
                cookieManager.setCookie(
                    origin,
                    "ph_session=" + savedSession + "; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax"
                );
                cookieManager.setCookie(
                    origin,
                    "ph_workspace=" + (savedWorkspace != null ? savedWorkspace : "production") + "; Path=/; Max-Age=31536000; Secure; SameSite=Lax"
                );
                restoredAny = true;
            }
        }
        if (restoredAny) {
            cookieManager.flush();
        }
    }

    private void syncPersistedSessionCookies(String url, CookieManager cookieManager) {
        if (url == null || !url.startsWith("https://")) return;
        Uri uri = Uri.parse(url);
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();
        if (!"printhub-ashen.vercel.app".equals(host) && !"printhub-tafjil.vercel.app".equals(host)) {
            return;
        }
        String rawCookies = cookieManager.getCookie(url);
        String sessionVal = extractCookieValue(rawCookies, "ph_session");
        String workspaceVal = extractCookieValue(rawCookies, "ph_workspace");
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);

        if (sessionVal != null && !sessionVal.isEmpty()) {
            prefs.edit()
                .putString(KEY_SESSION_COOKIE, sessionVal)
                .putString(KEY_WORKSPACE_COOKIE, workspaceVal != null ? workspaceVal : "production")
                .apply();
            cookieManager.flush();
        } else {
            String path = uri.getPath() == null ? "" : uri.getPath();
            if ("/login".equals(path) || "/setup".equals(path)) {
                prefs.edit().remove(KEY_SESSION_COOKIE).remove(KEY_WORKSPACE_COOKIE).apply();
            }
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        restorePersistedSessionCookies(cookieManager);

        super.onCreate(savedInstanceState);

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            cookieManager.setAcceptThirdPartyCookies(webView, true);

            WebSettings settings = webView.getSettings();
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setMediaPlaybackRequiresUserGesture(false);

            getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
                @Override
                public void onPageFinished(WebView view, String url) {
                    super.onPageFinished(view, url);
                    syncPersistedSessionCookies(url, CookieManager.getInstance());
                }

                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
                    String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();

                    if ("tel".equals(scheme) || "mailto".equals(scheme) || "whatsapp".equals(scheme) ||
                        "wa.me".equals(host) || "api.whatsapp.com".equals(host)) {
                        try {
                            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                            startActivity(intent);
                        } catch (Exception ignored) {
                            // No handler app installed
                        }
                        return true;
                    }
                    if ("https".equals(scheme) && (
                        "printhub-ashen.vercel.app".equals(host) ||
                        "printhub-tafjil.vercel.app".equals(host) ||
                        host.endsWith(".supabase.co") ||
                        "google.com".equals(host) || host.endsWith(".google.com") ||
                        "google.co.in".equals(host) || host.endsWith(".google.co.in") ||
                        "accounts.youtube.com".equals(host) ||
                        host.endsWith(".googleapis.com") ||
                        host.endsWith(".gstatic.com") ||
                        host.endsWith(".googleusercontent.com")
                    )) {
                        return false;
                    }
                    return super.shouldOverrideUrlLoading(view, request);
                }
            });
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    public void onStop() {
        super.onStop();
        CookieManager.getInstance().flush();
    }

    @Override
    public void onBackPressed() {
        if (getBridge() != null && getBridge().getWebView() != null && getBridge().getWebView().canGoBack()) {
            getBridge().getWebView().goBack();
        } else {
            super.onBackPressed();
        }
    }
}
