package com.vcassistant;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.net.URI;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * 内嵌浏览器（右侧栏）：原生 WebView 浮层，与 React 面板占位区精确对位。
 *
 * AI 操作模型借鉴 Vercel agent-browser / Playwright MCP：先取结构化快照
 * （给每个可交互元素一个 @eN 引用），再按引用点击/填写，最后重新快照验证。
 * 不让模型直接执行任意 JS，也不把 Cookie 交给模型：登录态就存在本 WebView
 * 自己的 Cookie 存储里（用户在右栏页面内本人登录，可选不记住并当场清除），
 * 模型只能看到页面文本与元素引用。
 */
@CapacitorPlugin(name = "BrowserPane")
public class BrowserPanePlugin extends Plugin {

    private FrameLayout container;
    private WebView webView;
    private boolean shown;
    private boolean overlayPaused;
    private String currentUrl = "";
    private boolean loading;

    /** 页面控制台环形缓冲（AI 用它发现渲染/脚本报错）；每次导航清空。 */
    private static final int CONSOLE_LIMIT = 200;
    private final java.util.ArrayDeque<JSONObject> consoleLogs = new java.util.ArrayDeque<>();

    // ---------------------------------------------------------------- 工具方法

    private void onUi(Runnable task) {
        Activity activity = getActivity();
        if (activity == null) {
            return;
        }
        if (activity.getMainLooper() == android.os.Looper.myLooper()) {
            task.run();
        } else {
            activity.runOnUiThread(task);
        }
    }

    private void ensureUi() {
        Activity activity = getActivity();
        if (activity == null) {
            throw new IllegalStateException("Activity unavailable");
        }
        if (container != null && webView != null) {
            return;
        }
        android.view.ViewGroup content = activity.findViewById(android.R.id.content);
        if (content == null) {
            content = (android.view.ViewGroup) activity.getWindow().getDecorView();
        }
        container = new FrameLayout(activity);
        container.setBackgroundColor(android.graphics.Color.TRANSPARENT);
        container.setVisibility(android.view.View.GONE);
        content.addView(container, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        webView = new WebView(activity);
        CookieManager manager = CookieManager.getInstance();
        manager.setAcceptCookie(true);
        manager.setAcceptThirdPartyCookies(webView, false);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setSafeBrowsingEnabled(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setGeolocationEnabled(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                String blocked = blockedReason(url);
                if (blocked != null) {
                    notifyState(url, view.getTitle(), false, blocked);
                    return true;
                }
                return false;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                currentUrl = url == null ? "" : url;
                loading = true;
                synchronized (consoleLogs) {
                    consoleLogs.clear();
                }
                notifyState(url, view.getTitle(), true, "");
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                currentUrl = url == null ? "" : url;
                loading = false;
                notifyState(url, view.getTitle(), false, "");
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    loading = false;
                    notifyState(currentUrl, view.getTitle(), false,
                        "页面加载失败：" + (error.getDescription() == null ? "" : error.getDescription()));
                }
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                if (message == null) {
                    return false;
                }
                try {
                    JSONObject entry = new JSONObject()
                            .put("level", String.valueOf(message.messageLevel()))
                            .put("message", message.message() == null ? "" : message.message())
                            .put("source", message.sourceId() == null ? "" : message.sourceId())
                            .put("line", message.lineNumber());
                    synchronized (consoleLogs) {
                        consoleLogs.addLast(entry);
                        while (consoleLogs.size() > CONSOLE_LIMIT) {
                            consoleLogs.removeFirst();
                        }
                    }
                } catch (Exception ignored) {
                    // 控制台采集失败不影响页面本身
                }
                return false;
            }
        });
        container.addView(webView, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    }

    static String blockedReason(String url) {
        if (url == null || url.isEmpty() || "about:blank".equals(url)) {
            return null;
        }
        try {
            URI uri = new URI(url).normalize();
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
            boolean local = "localhost".equals(host) || "127.0.0.1".equals(host);
            if (!"https".equals(scheme) && !("http".equals(scheme) && local)) {
                return "已阻止非 HTTPS 地址（仅允许本机 HTTP）：" + url;
            }
            if (uri.getRawUserInfo() != null) {
                return "已阻止带凭据的地址";
            }
            if (local && uri.getPort() == LocalAiServer.PORT) {
                return "已阻止访问本机 AI 连接器端口";
            }
            if (local && uri.getPort() == WorkspacePreviewServer.PORT
                    && (uri.getPath() == null || !uri.getPath().startsWith("/preview/"))) {
                return "已阻止访问本机预览服务非预览路径";
            }
            return null;
        } catch (Exception ignored) {
            return "无法解析的地址：" + url;
        }
    }

    /**
     * 清除本站登录态（用户在登录横幅选择「不记住」时调用）：过期该 URL 的全部 Cookie，
     * 并尽量清掉该页 localStorage（部分站点把 token 存在那里）。尽力而为，不抛错。
     */
    private void clearSiteCookiesInternal(String url) {
        if (url == null || url.isEmpty()) {
            return;
        }
        try {
            CookieManager manager = CookieManager.getInstance();
            manager.flush();
            String header = manager.getCookie(url);
            if (header != null) {
                // 登录 Cookie 常存在父域（如 .wikipedia.org）而非主机名下，过期指令的
                // Domain 对不上就删不掉；逐级父域都发一遍过期，确保命中。
                java.util.List<String> domainVariants = new java.util.ArrayList<>();
                domainVariants.add("");
                try {
                    String host = new URI(url).getHost();
                    if (host != null) {
                        String[] labels = host.split("\\.");
                        for (int i = 0; i + 1 < labels.length; i += 1) {
                            domainVariants.add("." + String.join(".", java.util.Arrays.copyOfRange(labels, i, labels.length)));
                        }
                    }
                } catch (Exception ignored) {
                    // 取不到 host 时只按主机名清除，尽力而为。
                }
                for (String pair : header.split(";")) {
                    String trimmed = pair.trim();
                    int eq = trimmed.indexOf('=');
                    if (eq > 0) {
                        String name = trimmed.substring(0, eq).trim();
                        for (String domain : domainVariants) {
                            manager.setCookie(url,
                                name + "=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/"
                                    + (domain.isEmpty() ? "" : "; Domain=" + domain));
                        }
                    }
                }
            }
            manager.flush();
        } catch (Exception ignored) {
            // 清除失败不阻断继续。
        }
        if (webView != null) {
            try {
                webView.evaluateJavascript(
                    "try{localStorage.clear()}catch(e){}", null);
            } catch (Exception ignored) {
                // 页面可能尚未就绪，忽略。
            }
        }
    }

    private void notifyState(String url, String title, boolean isLoading, String message) {
        JSObject data = new JSObject();
        data.put("url", url == null ? "" : url);
        data.put("title", title == null ? "" : title);
        data.put("loading", isLoading);
        data.put("canGoBack", webView != null && webView.canGoBack());
        data.put("canGoForward", webView != null && webView.canGoForward());
        data.put("message", message == null ? "" : message);
        notifyListeners("stateChanged", data);
    }

    private JSObject stateObject() {
        JSObject data = new JSObject();
        String pageUrl = webView != null ? safe(webView.getUrl()) : currentUrl;
        if ("about:blank".equals(pageUrl)) {
            pageUrl = "";
        }
        data.put("url", pageUrl);
        data.put("title", webView != null ? safe(webView.getTitle()) : "");
        data.put("loading", loading);
        data.put("canGoBack", webView != null && webView.canGoBack());
        data.put("canGoForward", webView != null && webView.canGoForward());
        data.put("shown", shown);
        return data;
    }

    private static String safe(String value) {
        return value == null ? "" : value;
    }

    private void applyBounds(double left, double top, double width, double height) {
        if (container == null || webView == null || width <= 0 || height <= 0) {
            return;
        }
        float density = getContext().getResources().getDisplayMetrics().density;
        int[] containerLoc = new int[2];
        int[] bridgeLoc = new int[2];
        container.getLocationOnScreen(containerLoc);
        int originX = 0;
        int originY = 0;
        try {
            WebView bridge = getBridge() == null ? null : getBridge().getWebView();
            if (bridge != null) {
                bridge.getLocationOnScreen(bridgeLoc);
                originX = bridgeLoc[0] - containerLoc[0];
                originY = bridgeLoc[1] - containerLoc[1];
            }
        } catch (Exception ignored) {
            // 取不到时按 0 偏移 best effort。
        }
        FrameLayout.LayoutParams params = (FrameLayout.LayoutParams) webView.getLayoutParams();
        if (params == null) {
            params = new FrameLayout.LayoutParams(0, 0);
        }
        params.width = Math.max(1, (int) Math.round(width * density));
        params.height = Math.max(1, (int) Math.round(height * density));
        params.leftMargin = originX + (int) Math.round(left * density);
        params.topMargin = originY + (int) Math.round(top * density);
        params.gravity = android.view.Gravity.LEFT | android.view.Gravity.TOP;
        webView.setLayoutParams(params);
    }

    private void showInternal() {
        ensureUi();
        shown = true;
        if (overlayPaused) {
            container.setVisibility(android.view.View.GONE);
            return;
        }
        container.setVisibility(android.view.View.VISIBLE);
        container.bringToFront();
        // 不抢输入焦点：AI 在后台打开/跳转页面时，用户仍可继续在聊天框打字。
    }

    private void hideInternal() {
        shown = false;
        if (container != null) {
            container.setVisibility(android.view.View.GONE);
        }
    }

    // ---------------------------------------------------------------- 插件方法

    @PluginMethod
    public void open(PluginCall call) {
        String url = call.getString("url", "");
        onUi(() -> {
            try {
                ensureUi();
                String blocked = blockedReason(url);
                if (blocked != null) {
                    call.reject(blocked);
                    return;
                }
                Double left = call.getDouble("left");
                if (left != null) {
                    applyBounds(left, call.getDouble("top", 0.0),
                        call.getDouble("width", 0.0), call.getDouble("height", 0.0));
                }
                currentUrl = url;
                loading = true;
                webView.clearHistory();
                webView.loadUrl(url);
                showInternal();
                notifyState(url, "", true, "");
                call.resolve(stateObject());
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "无法打开内置浏览器" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void navigate(PluginCall call) {
        String url = call.getString("url", "");
        onUi(() -> {
            try {
                ensureUi();
                String blocked = blockedReason(url);
                if (blocked != null) {
                    call.reject(blocked);
                    return;
                }
                Double left = call.getDouble("left");
                if (left != null) {
                    applyBounds(left, call.getDouble("top", 0.0),
                        call.getDouble("width", 0.0), call.getDouble("height", 0.0));
                }
                currentUrl = url;
                loading = true;
                webView.loadUrl(url);
                showInternal();
                notifyState(url, "", true, "");
                call.resolve(stateObject());
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "无法跳转" : error.getMessage());
            }
        });
    }

    /** 用户选择不记住登录态时，清除该站点在右栏浏览器里的登录残留。 */
    @PluginMethod
    public void clearSiteCookies(PluginCall call) {
        String url = call.getString("url", currentUrl);
        onUi(() -> {
            clearSiteCookiesInternal(url);
            call.resolve();
        });
    }

    @PluginMethod
    public void setBounds(PluginCall call) {
        double left = call.getDouble("left", 0.0);
        double top = call.getDouble("top", 0.0);
        double width = call.getDouble("width", 0.0);
        double height = call.getDouble("height", 0.0);
        onUi(() -> {
            try {
                ensureUi();
                applyBounds(left, top, width, height);
                call.resolve();
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "无法设置浏览器位置" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void setOverlayPaused(PluginCall call) {
        boolean paused = call.getBoolean("paused", false);
        onUi(() -> {
            overlayPaused = paused;
            if (container != null) {
                if (paused) {
                    container.setVisibility(android.view.View.GONE);
                } else if (shown && webView != null && !currentUrl.isEmpty()
                        && !"about:blank".equals(currentUrl)) {
                    container.setVisibility(android.view.View.VISIBLE);
                    container.bringToFront();
                }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url", "");
        String blocked = blockedReason(url);
        if (blocked != null) {
            call.reject(blocked);
            return;
        }
        onUi(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                call.resolve();
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "无法用系统浏览器打开" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void show(PluginCall call) {
        onUi(() -> {
            try {
                ensureUi();
                showInternal();
                call.resolve(stateObject());
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "无法显示浏览器" : error.getMessage());
            }
        });
    }

    @PluginMethod
    public void hide(PluginCall call) {
        onUi(() -> {
            hideInternal();
            call.resolve(stateObject());
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        onUi(() -> {
            if (webView != null) {
                webView.stopLoading();
                webView.loadUrl("about:blank");
                webView.clearHistory();
            }
            currentUrl = "";
            loading = false;
            hideInternal();
            call.resolve(stateObject());
        });
    }

    @PluginMethod
    public void reload(PluginCall call) {
        onUi(() -> {
            if (webView == null) {
                call.reject("浏览器尚未打开");
                return;
            }
            loading = true;
            webView.reload();
            notifyState(safe(webView.getUrl()), safe(webView.getTitle()), true, "");
            call.resolve(stateObject());
        });
    }

    @PluginMethod
    public void back(PluginCall call) {
        onUi(() -> {
            if (webView == null || !webView.canGoBack()) {
                call.resolve(stateObject());
                return;
            }
            webView.goBack();
            call.resolve(stateObject());
        });
    }

    @PluginMethod
    public void forward(PluginCall call) {
        onUi(() -> {
            if (webView == null || !webView.canGoForward()) {
                call.resolve(stateObject());
                return;
            }
            webView.goForward();
            call.resolve(stateObject());
        });
    }

    @PluginMethod
    public void getState(PluginCall call) {
        onUi(() -> {
            try {
                call.resolve(stateObject());
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "无法读取浏览器状态" : error.getMessage());
            }
        });
    }

    private interface JsonResult {
        void onResult(JSONObject value) throws Exception;
    }

    private void evaluateJson(String script, PluginCall call, JsonResult handler) {
        onUi(() -> {
            if (webView == null) {
                call.reject("浏览器尚未打开");
                return;
            }
            webView.evaluateJavascript(script, value -> {
                try {
                    JSONObject parsed = parseOuter(value);
                    try {
                        handler.onResult(parsed);
                    } catch (Exception error) {
                        call.reject(error.getMessage() == null ? "页面操作失败" : error.getMessage());
                    }
                } catch (Exception error) {
                    call.reject(error.getMessage() == null ? "页面返回无法解析" : error.getMessage());
                }
            });
        });
    }

    private static JSONObject parseOuter(String value) throws Exception {
        if (value == null || "null".equals(value)) {
            return new JSONObject();
        }
        Object parsed = new JSONTokener(value).nextValue();
        if (parsed instanceof JSONObject) {
            return (JSONObject) parsed;
        }
        if (parsed instanceof String) {
            return new JSONObject((String) parsed);
        }
        return new JSONObject();
    }

    private static JSObject toJs(JSONObject src) throws Exception {
        JSObject out = new JSObject();
        Iterator<String> keys = src.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            Object value = src.get(key);
            if (value instanceof JSONObject) {
                out.put(key, toJs((JSONObject) value));
            } else if (value instanceof JSONArray) {
                JSArray array = new JSArray();
                JSONArray source = (JSONArray) value;
                for (int i = 0; i < source.length(); i += 1) {
                    Object item = source.get(i);
                    if (item instanceof JSONObject) {
                        array.put(toJs((JSONObject) item));
                    } else if (item instanceof JSONArray) {
                        array.put(toJsArray((JSONArray) item));
                    } else if (item == JSONObject.NULL) {
                        array.put((String) null);
                    } else {
                        array.put(item);
                    }
                }
                out.put(key, array);
            } else if (value == JSONObject.NULL) {
                out.put(key, (String) null);
            } else {
                out.put(key, value);
            }
        }
        return out;
    }

    private static JSArray toJsArray(JSONArray source) throws Exception {
        JSArray array = new JSArray();
        for (int i = 0; i < source.length(); i += 1) {
            Object item = source.get(i);
            if (item instanceof JSONObject) {
                array.put(toJs((JSONObject) item));
            } else if (item instanceof JSONArray) {
                array.put(toJsArray((JSONArray) item));
            } else if (item == JSONObject.NULL) {
                array.put((String) null);
            } else {
                array.put(item);
            }
        }
        return array;
    }

    @PluginMethod
    public void snapshot(PluginCall call) {
        String mode = call.getString("mode", "interactive");
        int maxChars = call.getInt("maxChars", 12000);
        if (maxChars < 1000) maxChars = 1000;
        if (maxChars > 20000) maxChars = 20000;
        String script = SNAPSHOT_JS
            .replace("__MODE__", JSONObject.quote(mode))
            .replace("__MAX__", String.valueOf(maxChars));
        evaluateJson(script, call, parsed -> {
            JSObject out = toJs(parsed);
            out.put("loading", loading);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void act(PluginCall call) {
        String action = call.getString("action", "");
        String ref = call.getString("ref", "");
        String text = call.getString("text", "");
        String key = call.getString("key", "");
        int amount = call.getInt("amount", 0);
        if (!List.of("click", "fill", "type", "select", "press", "scroll").contains(action)) {
            call.reject("未知浏览器动作：" + action);
            return;
        }
        if (!"press".equals(action) && !"scroll".equals(action) && !ref.matches("e\\d+")) {
            call.reject("请先调用 snapshot，并使用最新快照里的 @eN 引用");
            return;
        }
        String script = ACT_JS
            .replace("__ACTION__", JSONObject.quote(action))
            .replace("__REF__", JSONObject.quote(ref))
            .replace("__TEXT__", JSONObject.quote(text))
            .replace("__KEY__", JSONObject.quote(key))
            .replace("__AMOUNT__", String.valueOf(amount));
        evaluateJson(script, call, parsed -> {
            JSObject out = toJs(parsed);
            if (!out.optBoolean("ok", false)) {
                String message = out.optString("error", "");
                out.put("message", message.isEmpty() ? "页面动作失败，请重新快照后再试" : message);
            }
            call.resolve(out);
        });
    }

    /**
     * 把 WebView 当前画面复制成位图。
     * 必须用 PixelCopy：webView.draw() 在硬件加速下截不到 WebGL/canvas/video（Chromium 41228874），
     * 会把 three.js 场景截成黑屏，导致 AI 误判渲染失败。PixelCopy 从 SurfaceFlinger 取合成结果。
     */
    private void captureBitmap(java.util.function.Consumer<Bitmap> onBitmap, java.util.function.Consumer<String> onError) {
        WebView view = webView;
        if (view == null) {
            onError.accept("浏览器尚未打开");
            return;
        }
        int width = view.getWidth();
        int height = view.getHeight();
        if (width <= 0 || height <= 0) {
            onError.accept("浏览器尚未布局，无法截图");
            return;
        }
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.O) {
            onError.accept("系统版本过低，无法截取 WebGL 画面");
            return;
        }
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        int[] location = new int[2];
        view.getLocationInWindow(location);
        android.graphics.Rect srcRect = new android.graphics.Rect(
            location[0], location[1], location[0] + width, location[1] + height);
        try {
            android.view.PixelCopy.request(
                getActivity().getWindow(),
                srcRect,
                bitmap,
                result -> {
                    if (result == android.view.PixelCopy.SUCCESS) {
                        onBitmap.accept(bitmap);
                    } else {
                        bitmap.recycle();
                        onError.accept("截图失败（PixelCopy 错误码 " + result + "）");
                    }
                },
                new android.os.Handler(android.os.Looper.getMainLooper()));
        } catch (Exception error) {
            bitmap.recycle();
            onError.accept(error.getMessage() == null ? "截图失败" : error.getMessage());
        }
    }

    @PluginMethod
    public void screenshot(PluginCall call) {
        onUi(() -> captureBitmap(bitmap -> {
            try {
                File dir = new File(getContext().getFilesDir(), "agent-workspace/screenshots");
                if (!dir.exists()) dir.mkdirs();
                File file = new File(dir, "browser-" + System.currentTimeMillis() + ".png");
                try (FileOutputStream output = new FileOutputStream(file)) {
                    bitmap.compress(Bitmap.CompressFormat.PNG, 100, output);
                }
                bitmap.recycle();
                JSObject result = new JSObject();
                result.put("path", "screenshots/" + file.getName());
                result.put("size", file.length());
                call.resolve(result);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "截图失败" : error.getMessage());
            }
        }, error -> call.reject(error)));
    }

    /** 截图并以 data URL 返回，供视觉模型直接看画布（three.js/图表等渲染验证用）。 */
    @PluginMethod
    public void screenshotImage(PluginCall call) {
        onUi(() -> captureBitmap(bitmap -> {
            try {
                ByteArrayOutputStream output = new ByteArrayOutputStream();
                bitmap.compress(Bitmap.CompressFormat.JPEG, 82, output);
                int width = bitmap.getWidth();
                int height = bitmap.getHeight();
                bitmap.recycle();
                JSObject result = new JSObject();
                result.put("imageDataUrl",
                    "data:image/jpeg;base64,"
                        + android.util.Base64.encodeToString(output.toByteArray(), android.util.Base64.NO_WRAP));
                result.put("width", width);
                result.put("height", height);
                result.put("url", currentUrl);
                call.resolve(result);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "截图失败" : error.getMessage());
            }
        }, error -> call.reject(error)));
    }

    /** 读取页面控制台输出（含报错），AI 据此判断脚本/渲染是否正常。 */
    @PluginMethod
    public void consoleLogs(PluginCall call) {
        JSArray logs = new JSArray();
        synchronized (consoleLogs) {
            for (JSONObject entry : consoleLogs) {
                try {
                    logs.put(toJs(entry));
                } catch (Exception ignored) {
                    // 单条解析失败跳过
                }
            }
        }
        JSObject result = new JSObject();
        result.put("logs", logs);
        result.put("url", currentUrl);
        call.resolve(result);
    }

    /** 在页面里执行一段短 JS 并把结果序列化返回（调试渲染状态、读取 canvas 尺寸等）。 */
    @PluginMethod
    public void evalScript(PluginCall call) {
        String script = call.getString("script", "");
        if (script == null || script.trim().isEmpty()) {
            call.reject("缺少要执行的脚本");
            return;
        }
        if (script.length() > 20_000) {
            call.reject("脚本过长（上限 20000 字符）");
            return;
        }
        // 用间接 eval 取表达式的完成值：既能跑 `1+1`、`document.querySelector('canvas').width` 这类表达式，
        // 也能跑多语句（返回最后一条语句的值）。用 JSON 转义嵌入，避免脚本内容破坏外层包装。
        String wrapped = """
            (() => {
              try {
                const value = (0, eval)(__SCRIPT__);
                return JSON.stringify({ ok: true, value: value === undefined ? null : value });
              } catch (error) {
                return JSON.stringify({ ok: false, error: String(error && error.message || error) });
              }
            })()
            """.replace("__SCRIPT__", JSONObject.quote(script));
        onUi(() -> {
            if (webView == null) {
                call.reject("浏览器尚未打开");
                return;
            }
            webView.evaluateJavascript(wrapped, value -> {
                try {
                    JSONObject parsed = parseOuter(value);
                    if (!parsed.optBoolean("ok", false)) {
                        call.reject("脚本报错：" + parsed.optString("error", "未知错误"));
                        return;
                    }
                    JSObject result = new JSObject();
                    Object raw = parsed.opt("value");
                    result.put("value", raw == null ? JSONObject.NULL : String.valueOf(raw));
                    result.put("url", currentUrl);
                    call.resolve(result);
                } catch (Exception error) {
                    call.reject(error.getMessage() == null ? "脚本结果无法解析" : error.getMessage());
                }
            });
        });
    }

    @Override
    protected void handleOnDestroy() {
        onUi(() -> {
            if (webView != null) {
                webView.destroy();
                webView = null;
            }
            if (container != null) {
                if (container.getParent() != null) {
                    ((android.view.ViewGroup) container.getParent()).removeView(container);
                }
                container = null;
            }
            shown = false;
        });
        super.handleOnDestroy();
    }

    // ---- 页面内脚本：快照（分配 @eN）与动作（按引用操作）----

    private static final String SNAPSHOT_JS = """
        (() => {
          const MODE = __MODE__;
          const MAX = __MAX__;
          const clean = (s, n) => (s || '').replace(/\\s+/g, ' ').trim().slice(0, n || 90);
          const roots = [];
          const seen = new Set();
          const addRoot = (doc) => { if (doc && !seen.has(doc)) { seen.add(doc); roots.push(doc); } };
          const collect = (doc, depth) => {
            if (!doc || depth > 3) return;
            addRoot(doc);
            doc.querySelectorAll('*').forEach((el) => {
              try {
                if (el.shadowRoot) collect(el.shadowRoot, depth + 1);
                if (el.tagName === 'IFRAME' && el.contentDocument) collect(el.contentDocument, depth + 1);
              } catch (e) {}
            });
          };
          collect(document, 0);
          roots.forEach((root) => root.querySelectorAll('[data-vc-ref]').forEach((el) => el.removeAttribute('data-vc-ref')));
          const selector = 'a[href],button,input,textarea,select,[role="button"],[role="link"],[role="textbox"],[role="checkbox"],[role="radio"],[role="combobox"],[role="tab"],[tabindex],[contenteditable="true"],summary';
          const visible = (el) => {
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) return false;
            const cs = getComputedStyle(el);
            return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
          };
          const roleOf = (el) => {
            const explicit = (el.getAttribute && el.getAttribute('role')) || '';
            if (explicit) return explicit;
            const tag = el.tagName.toLowerCase();
            if (tag === 'a') return 'link';
            if (tag === 'button') return 'button';
            if (tag === 'textarea') return 'textbox';
            if (tag === 'select') return 'combobox';
            if (tag === 'summary') return 'button';
            if (tag === 'input') {
              const t = (el.getAttribute('type') || 'text').toLowerCase();
              if (t === 'checkbox') return 'checkbox';
              if (t === 'radio') return 'radio';
              if (t === 'button' || t === 'submit' || t === 'reset' || t === 'image') return 'button';
              return 'textbox';
            }
            if (el.isContentEditable) return 'textbox';
            return tag;
          };
          const nameOf = (el) => {
            const doc = el.ownerDocument || document;
            const labelledBy = el.getAttribute && el.getAttribute('aria-labelledby');
            if (labelledBy) {
              const text = labelledBy.split(/\\s+/).map((id) => { const n = doc.getElementById(id); return n ? n.innerText : ''; }).join(' ');
              if (text.trim()) return clean(text);
            }
            const aria = el.getAttribute && el.getAttribute('aria-label');
            if (aria && aria.trim()) return clean(aria);
            if (el.labels && el.labels.length) { const t = clean(el.labels[0].innerText, 60); if (t) return t; }
            const placeholder = el.getAttribute && el.getAttribute('placeholder');
            if (placeholder) return clean(placeholder, 60);
            if (el.tagName === 'INPUT' && ['button','submit','reset'].includes((el.getAttribute('type')||'').toLowerCase())) {
              return clean(el.value || el.getAttribute('alt') || '');
            }
            const self = clean(el.innerText || el.value || el.alt || el.title || '', 90);
            if (self) return self;
            return clean(el.getAttribute && (el.getAttribute('title') || ''));
          };
          const stateOf = (el) => {
            const parts = [];
            if (el.disabled) parts.push('disabled');
            if ('checked' in el && el.checked) parts.push('checked');
            if (el.tagName === 'OPTION' && el.selected) parts.push('selected');
            if (el.readOnly) parts.push('readonly');
            const exp = el.getAttribute && el.getAttribute('aria-expanded');
            if (exp === 'true') parts.push('expanded');
            if (exp === 'false') parts.push('collapsed');
            return parts.join(',');
          };
          const refs = [];
          let n = 0;
          for (const root of roots) {
            if (n >= 220) break;
            root.querySelectorAll(selector).forEach((el) => {
              if (n >= 220 || !visible(el)) return;
              const ref = 'e' + (++n);
              try { el.setAttribute('data-vc-ref', ref); } catch (e) { return; }
              const item = { ref, role: roleOf(el), tag: el.tagName.toLowerCase(), name: nameOf(el), state: stateOf(el) };
              const type = el.getAttribute && el.getAttribute('type');
              if (type) item.type = type;
              if (el.tagName === 'A') { const href = el.getAttribute('href') || ''; if (/^(https?:|mailto:)/i.test(href)) item.href = href.slice(0, 300); }
              // 密码框的值绝不进入快照：登录由用户自己完成，模型只复用登录态、不接触凭据。
              if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && type !== 'password') item.value = clean(el.value || '', 60);
              refs.push(item);
            });
          }
          const headings = [];
          document.querySelectorAll('h1,h2,h3,h4').forEach((h) => { if (headings.length < 40 && visible(h)) headings.push({ level: h.tagName, text: clean(h.innerText, 100) }); });
          const result = { url: location.href, title: document.title || '', refs, headings };
          if (MODE === 'text' || MODE === 'full') {
            result.text = (document.body ? document.body.innerText : '').slice(0, MAX);
          }
          return JSON.stringify(result);
        })()
        """;

    private static final String ACT_JS = """
        (() => {
          const ACTION = __ACTION__;
          const REF = __REF__;
          const TEXT = __TEXT__;
          const KEY = __KEY__;
          const AMOUNT = __AMOUNT__;
          const roots = [];
          const seen = new Set();
          const collect = (doc, depth) => {
            if (!doc || depth > 3 || seen.has(doc)) return;
            seen.add(doc); roots.push(doc);
            doc.querySelectorAll('*').forEach((el) => {
              try {
                if (el.shadowRoot) collect(el.shadowRoot, depth + 1);
                if (el.tagName === 'IFRAME' && el.contentDocument) collect(el.contentDocument, depth + 1);
              } catch (e) {}
            });
          };
          collect(document, 0);
          const find = () => {
            for (const root of roots) {
              const el = root.querySelector('[data-vc-ref="' + REF + '"]');
              if (el) return el;
            }
            return null;
          };
          const fail = (error) => JSON.stringify({ ok: false, error, url: location.href, title: document.title || '' });
          const ok = () => JSON.stringify({ ok: true, url: location.href, title: document.title || '' });
          const fire = (el, type) => {
            const win = el.ownerDocument && el.ownerDocument.defaultView;
            const Ctor = win ? win.InputEvent : window.InputEvent;
            try { el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, inputType: 'insertText', data: TEXT })); }
            catch (e) { el.dispatchEvent(new Event(type, { bubbles: true, cancelable: true })); }
          };
          const setValue = (el, value) => {
            const win = el.ownerDocument.defaultView;
            const proto = el.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
            setter.call(el, value);
            fire(el, 'input');
            el.dispatchEvent(new Event('change', { bubbles: true }));
          };
          if (ACTION === 'scroll') {
            window.scrollBy(0, AMOUNT || 600);
            return ok();
          }
          if (ACTION === 'press') {
            const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : document.body;
            const codes = { Enter: 13, Escape: 27, Tab: 9, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Backspace: 8, Delete: 46, ' ': 32 };
            const init = { key: KEY, code: KEY, keyCode: codes[KEY] || 0, which: codes[KEY] || 0, bubbles: true, cancelable: true };
            const prevented = ['keydown','keypress'].some((t) => !target.dispatchEvent(new KeyboardEvent(t, init)));
            target.dispatchEvent(new KeyboardEvent('keyup', init));
            if (KEY === 'Enter' && !prevented) {
              const form = target.form || (target.closest && target.closest('form'));
              if (form && typeof form.requestSubmit === 'function') { try { form.requestSubmit(); } catch (e) {} }
            }
            return ok();
          }
          const el = find();
          if (!el) return fail('引用已失效：请重新调用 snapshot');
          try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) {}
          // 操作前给目标元素加一圈脉冲泛光，让盯着看的用户知道 AI 正在点/填哪里；
          // 约 1.4 秒后自动清除。严格 CSP 站点可能拦样式注入，此时只剩面板边缘泛光兜底。
          try {
            const hdoc = el.ownerDocument || document;
            const hwin = hdoc.defaultView || window;
            let hstyle = hdoc.getElementById('vc-ai-hl-style');
            if (!hstyle) {
              hstyle = hdoc.createElement('style');
              hstyle.id = 'vc-ai-hl-style';
              hstyle.textContent = '@keyframes vcAIPulse{from{box-shadow:0 0 0 4px rgba(255,159,26,.45),0 0 14px rgba(255,159,26,.5)!important}to{box-shadow:0 0 0 8px rgba(255,159,26,.25),0 0 26px rgba(255,159,26,.75)!important}}[data-vc-ai-hl]{outline:3px solid #ff9f1a!important;outline-offset:2px;animation:vcAIPulse .7s ease-in-out infinite alternate!important}';
              (hdoc.head || hdoc.documentElement).appendChild(hstyle);
            }
            hdoc.querySelectorAll('[data-vc-ai-hl]').forEach((n) => n.removeAttribute('data-vc-ai-hl'));
            el.setAttribute('data-vc-ai-hl', '1');
            hwin.setTimeout(() => {
              try {
                el.removeAttribute('data-vc-ai-hl');
                if (hstyle.parentNode) hstyle.remove();
              } catch (e) {}
            }, 1400);
          } catch (e) {}
          if (ACTION === 'click') {
            if (el.disabled) return fail('元素已禁用');
            const r = el.getBoundingClientRect();
            const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
            const doc = el.ownerDocument || document;
            const top = doc.elementFromPoint(cx, cy);
            if (top && top !== el && !el.contains(top) && !top.contains(el)) {
              return fail('目标被其他元素遮挡：请先关闭遮挡层，或重新快照');
            }
            if (typeof el.focus === 'function') { try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); } }
            el.click();
            return ok();
          }
          if (ACTION === 'fill' || ACTION === 'type' || ACTION === 'select') {
            if ((el.getAttribute('type') || '').toLowerCase() === 'password') {
              return fail('密码框不能由 AI 填写：请停在这里，让用户在右侧栏手动输入密码并登录');
            }
            if (typeof el.focus === 'function') { try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); } }
            if (el.tagName === 'SELECT') {
              const match = Array.from(el.options).find((o) => o.value === TEXT || o.text.trim() === TEXT.trim());
              if (!match) return fail('没有匹配的选项');
              el.value = match.value;
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
              return ok();
            }
            if (el.isContentEditable) {
              const doc = el.ownerDocument || document;
              if (ACTION === 'fill') {
                const sel = doc.getSelection();
                sel.selectAllChildren(el);
                sel.collapseToStart();
              }
              let done = false;
              try { done = doc.execCommand('insertText', false, TEXT); } catch (e) {}
              if (!done) {
                if (ACTION === 'fill') el.textContent = TEXT; else el.textContent = (el.textContent || '') + TEXT;
              }
              fire(el, 'input');
              el.dispatchEvent(new Event('change', { bubbles: true }));
              return ok();
            }
            if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
              setValue(el, ACTION === 'fill' ? TEXT : (el.value || '') + TEXT);
              return ok();
            }
            return fail('目标不可填写');
          }
          return fail('未知动作');
        })()
        """;
}
