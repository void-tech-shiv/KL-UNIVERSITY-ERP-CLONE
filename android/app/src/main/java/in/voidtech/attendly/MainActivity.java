package in.voidtech.attendly;

import android.content.ActivityNotFoundException;
import android.content.ComponentCallbacks2;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.Display;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends ComponentActivity {
    // Public Attendly deployment.
    private static final String START_URL =
            "https://klcampus.codedev.co.in/";
    private static final String APP_HOST = "klcampus.codedev.co.in";
    private static final long DOUBLE_BACK_EXIT_MS = 2000L;

    private FrameLayout root;
    private WebView browser;
    private OnBackPressedCallback backCallback;
    private long lastRootBackAtMs = 0L;
    private Toast exitToast;
    private final Handler uiHandler = new Handler(Looper.getMainLooper());
    private volatile String performanceMode = "auto";
    private boolean isForeground = false;
    private final Runnable resetIdleRefreshRunnable = () -> applyRefreshRatePreference(false);

    private static boolean inAppHost(String host) {
        if (host == null) return false;
        host = host.toLowerCase(java.util.Locale.ROOT);
        return host.equals(APP_HOST);
    }

    private final class AttendlyNativeBridge {
        @JavascriptInterface
        public void resetExitTimer() {
            runOnUiThread(() -> lastRootBackAtMs = 0L);
        }

        @JavascriptInterface
        public void onSessionCleared() {
            runOnUiThread(() -> {
                lastRootBackAtMs = 0L;
                if (exitToast != null) {
                    exitToast.cancel();
                    exitToast = null;
                }
                if (browser != null) {
                    browser.clearHistory();
                }
            });
        }

        @JavascriptInterface
        public void setPerformanceMode(String mode) {
            if ("high".equals(mode) || "battery".equals(mode) || "auto".equals(mode)) {
                performanceMode = mode;
                runOnUiThread(() -> applyRefreshRatePreference(false));
            }
        }

        @JavascriptInterface
        public void performHaptic() {
            if ("battery".equals(performanceMode)) return;
            runOnUiThread(() -> {
                if (root == null) return;
                try {
                    int enabled = Settings.System.getInt(
                            getContentResolver(), Settings.System.HAPTIC_FEEDBACK_ENABLED, 1);
                    if (enabled == 1) {
                        root.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
                    }
                } catch (Exception ignored) {
                    // Never block interaction if haptic service or setting is unavailable.
                }
            });
        }
    }

    private int resolveThemeChromeColor(Configuration config) {
        int nightMode = config.uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return nightMode == Configuration.UI_MODE_NIGHT_YES
                ? Color.rgb(16, 44, 58)
                : Color.rgb(36, 79, 99);
    }

    private int resolveThemeSurfaceColor(Configuration config) {
        int nightMode = config.uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return nightMode == Configuration.UI_MODE_NIGHT_YES
                ? Color.rgb(16, 31, 41)
                : Color.rgb(220, 238, 244);
    }

    private void applyThemeChrome(Configuration config) {
        int chrome = resolveThemeChromeColor(config);
        int surface = resolveThemeSurfaceColor(config);
        getWindow().setStatusBarColor(chrome);
        getWindow().setNavigationBarColor(chrome);
        getWindow().setBackgroundDrawable(new ColorDrawable(surface));
        if (root != null) {
            root.setBackgroundColor(surface);
        }
        if (browser != null) {
            browser.setBackgroundColor(surface);
        }
    }

    private Display resolveActiveDisplay() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Display d = getDisplay();
            if (d != null) return d;
        }
        WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        return wm != null ? wm.getDefaultDisplay() : null;
    }

    private void applyRefreshRatePreference(boolean activeInteraction) {
        if (isFinishing() || isDestroyed()) return;
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        if (lp == null) return;

        int targetModeId = 0;
        if (isForeground) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            boolean systemBatterySaver = pm != null && pm.isPowerSaveMode();
            Display display = resolveActiveDisplay();
            if (display != null) {
                Display.Mode current = display.getMode();
                Display.Mode[] modes = display.getSupportedModes();
                if (current != null && modes != null && modes.length > 1) {
                    int w = current.getPhysicalWidth();
                    int h = current.getPhysicalHeight();
                    if ("battery".equals(performanceMode) || systemBatterySaver) {
                        // Prefer a ~60Hz same-resolution mode when Battery Saver is active.
                        float bestHz = Float.MAX_VALUE;
                        for (Display.Mode m : modes) {
                            if (m.getPhysicalWidth() == w && m.getPhysicalHeight() == h) {
                                float hz = m.getRefreshRate();
                                if (hz >= 58.0f && hz < bestHz) {
                                    bestHz = hz;
                                    targetModeId = m.getModeId();
                                }
                            }
                        }
                    } else if ("high".equals(performanceMode) || ("auto".equals(performanceMode) && activeInteraction)) {
                        // Request highest supported display mode only during active foreground/interaction.
                        float maxHz = current.getRefreshRate();
                        for (Display.Mode m : modes) {
                            if (m.getPhysicalWidth() == w && m.getPhysicalHeight() == h) {
                                float hz = m.getRefreshRate();
                                if (hz > maxHz + 0.5f) {
                                    maxHz = hz;
                                    targetModeId = m.getModeId();
                                }
                            }
                        }
                    }
                }
            }
        }
        if (lp.preferredDisplayModeId != targetModeId) {
            lp.preferredDisplayModeId = targetModeId;
            getWindow().setAttributes(lp);
        }
    }

    private String readAsset(String file) throws IOException {
        try (InputStream stream = getAssets().open(file);
             ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[4096];
            int n;
            while ((n = stream.read(chunk)) != -1) bytes.write(chunk, 0, n);
            return new String(bytes.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private void installMobileSkin(WebView view, String url) {
        Uri current = Uri.parse(url);
        // Only inject UI assets into the trusted Attendly origin.
        if (!"https".equalsIgnoreCase(current.getScheme()) ||
            !APP_HOST.equalsIgnoreCase(current.getHost())) return;
        try {
            String css = readAsset("attendly-theme.css");
            String script = readAsset("attendly-drawer.js");
            view.evaluateJavascript("(function(){if(location.origin!=='https://klcampus.codedev.co.in'||window.__attendlyMobileStyle)return;" +
                "window.__attendlyMobileStyle=true;var style=document.createElement('style');" +
                "style.textContent=" + JSONObject.quote(css) + ";document.head.appendChild(style);})();", null);
            view.evaluateJavascript(script, null);
            view.evaluateJavascript(readAsset("attendly-remember.js"), null);
        } catch (IOException ignored) {
            // Missing visual assets must not interfere with ERP login or sessions.
        }
    }

    private boolean dismissSoftKeyboardIfVisible() {
        if (browser == null || root == null) return false;
        boolean imeVisible = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsets insets = browser.getRootWindowInsets();
            imeVisible = insets != null && insets.isVisible(WindowInsets.Type.ime());
        } else {
            Rect visibleFrame = new Rect();
            root.getWindowVisibleDisplayFrame(visibleFrame);
            int rootHeight = root.getRootView().getHeight();
            int keypadHeight = rootHeight - visibleFrame.bottom;
            imeVisible = rootHeight > 0 && keypadHeight > (int) (rootHeight * 0.15f);
        }
        if (!imeVisible) return false;
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) {
            imm.hideSoftInputFromWindow(browser.getWindowToken(), 0);
        }
        return true;
    }

    private void handleDoubleBackToExit() {
        long now = SystemClock.elapsedRealtime();
        if (lastRootBackAtMs > 0L && (now - lastRootBackAtMs) <= DOUBLE_BACK_EXIT_MS) {
            lastRootBackAtMs = 0L;
            if (exitToast != null) {
                exitToast.cancel();
                exitToast = null;
            }
            finish();
            return;
        }
        lastRootBackAtMs = now;
        if (exitToast != null) {
            exitToast.cancel();
        }
        exitToast = Toast.makeText(this, "Press back again to exit", Toast.LENGTH_SHORT);
        exitToast.show();
    }

    private void handleUnifiedBackNavigation() {
        if (isFinishing() || isDestroyed()) return;
        if (browser == null) {
            handleDoubleBackToExit();
            return;
        }
        // Priority 1: Dismiss soft keyboard if open before handling UI layers or history.
        if (dismissSoftKeyboardIfVisible()) {
            return;
        }
        String currentUrl = browser.getUrl();
        Uri uri = currentUrl != null ? Uri.parse(currentUrl) : null;
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme()) || !inAppHost(uri.getHost())) {
            if (browser.canGoBack()) {
                browser.goBack();
            } else {
                handleDoubleBackToExit();
            }
            return;
        }

        // Priority 2-9: Synchronize with frontend priority back & chronological history stack.
        browser.evaluateJavascript(
            "(function(){" +
                "if(typeof window.__attendlyHandleBack==='function'){return String(window.__attendlyHandleBack());}" +
                "if(typeof window.__attendlyCloseDrawer==='function' && window.__attendlyCloseDrawer()){return 'HANDLED';}" +
                "return 'FALLBACK';" +
            "})()",
            result -> {
                if (isFinishing() || isDestroyed() || browser == null) return;
                String outcome = result == null ? "" : result.replace("\"", "").trim();
                if ("HANDLED".equals(outcome)) {
                    return;
                }
                if ("ROOT_EXIT".equals(outcome)) {
                    handleDoubleBackToExit();
                    return;
                }
                if (browser.canGoBack()) {
                    browser.goBack();
                } else {
                    handleDoubleBackToExit();
                }
            }
        );
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);

        root = new FrameLayout(this);
        browser = new WebView(this);
        applyThemeChrome(getResources().getConfiguration());
        browser.setLayerType(View.LAYER_TYPE_NONE, null);
        browser.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
        root.addView(browser, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        browser.setOnTouchListener((v, event) -> {
            int action = event.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_MOVE) {
                uiHandler.removeCallbacks(resetIdleRefreshRunnable);
                if ("auto".equals(performanceMode)) {
                    applyRefreshRatePreference(true);
                }
            } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                uiHandler.removeCallbacks(resetIdleRefreshRunnable);
                uiHandler.postDelayed(resetIdleRefreshRunnable, 900L);
            }
            return false;
        });

        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                        | WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
            root.requestApplyInsets();
        }

        WebView.setWebContentsDebuggingEnabled(false);
        WebSettings options = browser.getSettings();
        options.setSupportZoom(false);
        options.setBuiltInZoomControls(false);
        options.setDisplayZoomControls(false);
        options.setUseWideViewPort(false);
        options.setLoadWithOverviewMode(false);
        browser.setHorizontalScrollBarEnabled(false);
        options.setJavaScriptEnabled(true);
        options.setDomStorageEnabled(true);
        options.setAllowFileAccess(false);
        options.setAllowContentAccess(false);
        options.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        options.setJavaScriptCanOpenWindowsAutomatically(false);
        options.setSupportMultipleWindows(false);
        if (Build.VERSION.SDK_INT >= 26) options.setSafeBrowsingEnabled(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(browser, false);
        browser.addJavascriptInterface(new AttendlyNativeBridge(), "__attendlyNativeHost");

        backCallback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                handleUnifiedBackNavigation();
            }
        };
        getOnBackPressedDispatcher().addCallback(this, backCallback);

        browser.setWebChromeClient(new WebChromeClient());
        browser.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                if ("https".equalsIgnoreCase(url.getScheme()) && inAppHost(url.getHost())) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException ignored) {
                    // Never load untrusted schemes within the WebView.
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                installMobileSkin(view, url);
                CookieManager.getInstance().flush();
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
            }
        });
        if (savedInstanceState == null) {
            browser.loadUrl(START_URL);
        } else {
            if (browser.restoreState(savedInstanceState) == null) browser.loadUrl(START_URL);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        isForeground = true;
        if (backCallback != null) {
            backCallback.setEnabled(true);
        }
        if (browser != null) {
            browser.onResume();
            browser.resumeTimers();
        }
        applyRefreshRatePreference(false);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (browser != null) {
            browser.saveState(outState);
        }
        super.onSaveInstanceState(outState);
    }

    @Override
    protected void onPause() {
        isForeground = false;
        uiHandler.removeCallbacks(resetIdleRefreshRunnable);
        applyRefreshRatePreference(false);
        if (exitToast != null) {
            exitToast.cancel();
            exitToast = null;
        }
        if (browser != null) {
            browser.onPause();
            browser.pauseTimers();
        }
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyThemeChrome(newConfig);
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW && browser != null) {
            browser.evaluateJavascript("window.dispatchEvent(new Event('attendly:trim-memory'));", null);
        }
    }

    @Override
    protected void onDestroy() {
        uiHandler.removeCallbacksAndMessages(null);
        if (exitToast != null) {
            exitToast.cancel();
            exitToast = null;
        }
        if (browser != null) {
            browser.setOnTouchListener(null);
            browser.destroy();
            browser = null;
        }
        super.onDestroy();
    }
}
