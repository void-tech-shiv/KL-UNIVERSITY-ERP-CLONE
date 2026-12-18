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
import android.view.Choreographer;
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
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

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
    private boolean lastActiveInteraction = false;
    private int cachedModeDisplayId = -1;
    private int cachedHighModeId = -1;
    private int cachedBatteryModeId = -1;
    private final ConcurrentHashMap<String, String> assetCache = new ConcurrentHashMap<>();
    private final ExecutorService assetExecutor = Executors.newSingleThreadExecutor();
    private long lastFrameNs = 0L;
    private long sampledFrames = 0L;
    private long jankFrames = 0L;
    private double accumulatedFrameMs = 0.0;
    private boolean frameSamplerRunning = false;
    private volatile String pendingDeepLinkTarget = null;
    private final ActivityResultLauncher<String> notificationPermissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
                if (browser != null) {
                    runOnUiThread(() -> browser.evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('attendly:native-permission',{detail:{granted:" + granted + "}}));",
                            null));
                }
            });
    private final Runnable resetIdleRefreshRunnable = () -> applyRefreshRatePreference(false);
    private final Choreographer.FrameCallback frameCallback = new Choreographer.FrameCallback() {
        @Override
        public void doFrame(long frameTimeNanos) {
            if (!isForeground || "battery".equals(performanceMode)) {
                frameSamplerRunning = false;
                lastFrameNs = 0L;
                return;
            }
            if (lastFrameNs > 0L) {
                double deltaMs = (frameTimeNanos - lastFrameNs) / 1_000_000.0;
                if (deltaMs > 0.5 && deltaMs < 250.0) {
                    Display active = resolveActiveDisplay();
                    float hz = active != null ? active.getRefreshRate() : 60.0f;
                    double budgetMs = 1000.0 / Math.max(58.0f, hz);
                    sampledFrames += 1L;
                    accumulatedFrameMs += deltaMs;
                    if (deltaMs > budgetMs * 1.25) {
                        jankFrames += 1L;
                    }
                }
            }
            lastFrameNs = frameTimeNanos;
            Choreographer.getInstance().postFrameCallback(this);
        }
    };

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
            AttendlyNotificationHelper.cancelAllForLogout(getApplicationContext());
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
        public String getNotificationCapabilitiesJson() {
            boolean granted = AttendlyNotificationHelper.hasNotificationPermission(getApplicationContext());
            boolean batteryIgnored = AttendlyNotificationHelper.isIgnoringBatteryOptimizations(getApplicationContext());
            boolean exactAlarm = AttendlyNotificationHelper.canScheduleExactAlarms(getApplicationContext());
            String versionName = "0.7.1";
            int versionCode = 9;
            try {
                android.content.pm.PackageInfo pInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
                if (pInfo != null) {
                    if (pInfo.versionName != null) versionName = pInfo.versionName;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        versionCode = (int) pInfo.getLongVersionCode();
                    } else {
                        versionCode = pInfo.versionCode;
                    }
                }
            } catch (Exception ignored) {
                // Keep default version fallback.
            }
            return String.format(
                    java.util.Locale.US,
                    "{\"isAndroidApk\":true,\"sdkInt\":%d,\"granted\":%s,\"batteryOptimized\":%s,\"canScheduleExactAlarms\":%s,\"versionCode\":%d,\"versionName\":%s}",
                    Build.VERSION.SDK_INT,
                    granted,
                    !batteryIgnored,
                    exactAlarm,
                    versionCode,
                    JSONObject.quote(versionName));
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                runOnUiThread(() -> {
                    if (AttendlyNotificationHelper.hasNotificationPermission(getApplicationContext())) {
                        if (browser != null) {
                            browser.evaluateJavascript(
                                    "window.dispatchEvent(new CustomEvent('attendly:native-permission',{detail:{granted:true}}));",
                                    null);
                        }
                    } else {
                        notificationPermissionLauncher.launch("android.permission.POST_NOTIFICATIONS");
                    }
                });
            } else if (browser != null) {
                runOnUiThread(() -> browser.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('attendly:native-permission',{detail:{granted:true}}));",
                        null));
            }
        }

        @JavascriptInterface
        public void showNativeNotification(String payloadJson) {
            try {
                JSONObject obj = new JSONObject(payloadJson);
                AttendlyNotificationHelper.showNotification(
                        getApplicationContext(),
                        obj.optString("id", "instant"),
                        obj.optString("category", AttendlyNotificationHelper.CH_ACADEMIC),
                        obj.optString("title", "KLAttendly"),
                        obj.optString("body", ""),
                        obj.optString("publicTitle", "KLAttendly Notification"),
                        obj.optString("publicBody", "Open KLAttendly to view details."),
                        obj.optString("targetView", "overview"),
                        obj.optBoolean("lockScreenPrivacy", true),
                        obj.optBoolean("sound", true),
                        obj.optBoolean("vibration", true));
            } catch (Exception ignored) {
                // Ignore malformed payloads cleanly.
            }
        }

        @JavascriptInterface
        public void syncScheduledReminders(String payloadJson) {
            AttendlyNotificationHelper.syncScheduledReminders(getApplicationContext(), payloadJson);
        }

        @JavascriptInterface
        public void cancelAllNotifications() {
            AttendlyNotificationHelper.cancelAllForLogout(getApplicationContext());
        }

        @JavascriptInterface
        public void openAppNotificationSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent();
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                        intent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                    } else {
                        intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                        intent.setData(Uri.fromParts("package", getPackageName(), null));
                    }
                    startActivity(intent);
                } catch (Exception ignored) {
                    // Settings screen unavailable on device.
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

        @JavascriptInterface
        public String getFrameMetricsJson() {
            double avgFrameMs = sampledFrames > 0L ? (accumulatedFrameMs / sampledFrames) : 0.0;
            double avgFps = avgFrameMs > 0.0 ? Math.min(240.0, 1000.0 / avgFrameMs) : 0.0;
            double jankPct = sampledFrames > 0L ? ((100.0 * jankFrames) / sampledFrames) : 0.0;
            Display active = resolveActiveDisplay();
            float hz = active != null ? active.getRefreshRate() : 60.0f;
            return String.format(
                    java.util.Locale.US,
                    "{\"displayHz\":%.1f,\"sampledFrames\":%d,\"jankFrames\":%d,\"jankPct\":%.2f,\"avgFrameMs\":%.2f,\"avgFps\":%.1f,\"mode\":\"%s\"}",
                    hz, sampledFrames, jankFrames, jankPct, avgFrameMs, avgFps, performanceMode);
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
        lastActiveInteraction = activeInteraction;
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        if (lp == null) return;

        int targetModeId = 0;
        if (isForeground) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            boolean systemBatterySaver = pm != null && pm.isPowerSaveMode();
            Display display = resolveActiveDisplay();
            if (display != null) {
                int displayId = display.getDisplayId();
                if (cachedModeDisplayId != displayId) {
                    cachedModeDisplayId = displayId;
                    cachedHighModeId = 0;
                    cachedBatteryModeId = 0;
                    Display.Mode current = display.getMode();
                    Display.Mode[] modes = display.getSupportedModes();
                    if (current != null && modes != null && modes.length > 1) {
                        int w = current.getPhysicalWidth();
                        int h = current.getPhysicalHeight();
                        float bestBatteryHz = Float.MAX_VALUE;
                        float maxHz = current.getRefreshRate();
                        for (Display.Mode m : modes) {
                            if (m.getPhysicalWidth() == w && m.getPhysicalHeight() == h) {
                                float hz = m.getRefreshRate();
                                if (hz >= 58.0f && hz < bestBatteryHz) {
                                    bestBatteryHz = hz;
                                    cachedBatteryModeId = m.getModeId();
                                }
                                if (hz > maxHz + 0.5f) {
                                    maxHz = hz;
                                    cachedHighModeId = m.getModeId();
                                }
                            }
                        }
                    }
                }
                if ("battery".equals(performanceMode) || systemBatterySaver) {
                    targetModeId = Math.max(0, cachedBatteryModeId);
                } else if ("high".equals(performanceMode) || ("auto".equals(performanceMode) && activeInteraction)) {
                    targetModeId = Math.max(0, cachedHighModeId);
                }
            }
        }
        if (lp.preferredDisplayModeId != targetModeId) {
            lp.preferredDisplayModeId = targetModeId;
            getWindow().setAttributes(lp);
        }
    }

    private void preloadAssetsAsync() {
        assetExecutor.execute(() -> {
            for (String file : new String[]{"attendly-theme.css", "attendly-drawer.js", "attendly-remember.js"}) {
                try {
                    assetCache.putIfAbsent(file, readAsset(file));
                } catch (IOException ignored) {
                    // Fallback to direct read if asset preload failed.
                }
            }
        });
    }

    private String getAssetCached(String file) throws IOException {
        String hit = assetCache.get(file);
        if (hit != null) return hit;
        String loaded = readAsset(file);
        assetCache.putIfAbsent(file, loaded);
        return loaded;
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
            String css = getAssetCached("attendly-theme.css");
            String script = getAssetCached("attendly-drawer.js");
            view.evaluateJavascript("(function(){if(location.origin!=='https://klcampus.codedev.co.in'||window.__attendlyMobileStyle)return;" +
                "window.__attendlyMobileStyle=true;var style=document.createElement('style');" +
                "style.textContent=" + JSONObject.quote(css) + ";document.head.appendChild(style);})();", null);
            view.evaluateJavascript(script, null);
            view.evaluateJavascript(getAssetCached("attendly-remember.js"), null);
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
        AttendlyNotificationHelper.ensureChannels(this);
        captureDeepLink(getIntent());
        preloadAssetsAsync();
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
                if ("auto".equals(performanceMode) && !lastActiveInteraction) {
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
        options.setCacheMode(WebSettings.LOAD_DEFAULT);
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
                dispatchPendingDeepLink();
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
            if (Build.VERSION.SDK_INT >= 26) {
                browser.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
            }
        }
        applyRefreshRatePreference(false);
        if (!frameSamplerRunning && !"battery".equals(performanceMode)) {
            frameSamplerRunning = true;
            lastFrameNs = 0L;
            Choreographer.getInstance().postFrameCallback(frameCallback);
        }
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
        if (frameSamplerRunning) {
            frameSamplerRunning = false;
            lastFrameNs = 0L;
            Choreographer.getInstance().removeFrameCallback(frameCallback);
        }
        applyRefreshRatePreference(false);
        if (exitToast != null) {
            exitToast.cancel();
            exitToast = null;
        }
        if (browser != null) {
            if (Build.VERSION.SDK_INT >= 26) {
                browser.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_WAIVED, false);
            }
            browser.onPause();
            browser.pauseTimers();
        }
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureDeepLink(intent);
        dispatchPendingDeepLink();
    }

    private void captureDeepLink(Intent intent) {
        if (intent == null) return;
        String target = intent.getStringExtra(AttendlyNotificationHelper.EXTRA_TARGET_VIEW);
        if (target != null && !target.trim().isEmpty()) {
            pendingDeepLinkTarget = target.trim();
        }
    }

    private void dispatchPendingDeepLink() {
        String target = pendingDeepLinkTarget;
        if (target == null || browser == null) return;
        String currentUrl = browser.getUrl();
        Uri uri = currentUrl != null ? Uri.parse(currentUrl) : null;
        if (uri == null || !inAppHost(uri.getHost())) return;
        pendingDeepLinkTarget = null;
        browser.evaluateJavascript(
                "if(typeof window.__attendlyOpenNotificationTarget==='function'){window.__attendlyOpenNotificationTarget(" + JSONObject.quote(target) + ");}",
                null);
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
        Choreographer.getInstance().removeFrameCallback(frameCallback);
        assetExecutor.shutdownNow();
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
