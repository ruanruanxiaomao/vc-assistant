package com.vcassistant;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Map;

/**
 * JS 侧入口：把界面里保存的文本模型配置推给本机连接器，并启动前台服务。
 * 过滤条件与端口见 {@link LocalAiServer}。
 */
@CapacitorPlugin(name = "LocalAiServer")
public class LocalAiServerPlugin extends Plugin {

    private static final int MAX_HTTP_RESPONSE_BYTES = 2 * 1024 * 1024;

    private static String readLimitedBody(InputStream stream) throws IOException {
        if (stream == null) {
            return "";
        }
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int total = 0;
        try (InputStream input = stream) {
            while (true) {
                int read = input.read(buffer);
                if (read < 0) {
                    break;
                }
                total += read;
                if (total > MAX_HTTP_RESPONSE_BYTES) {
                    throw new IOException("MCP 响应体超过 2 MB 上限");
                }
                output.write(buffer, 0, read);
            }
        }
        return new String(output.toByteArray(), StandardCharsets.UTF_8);
    }

    @Override
    public void load() {
        super.load();
        LocalAiServer.setKyDeliveryReceiptListener(event -> {
            try {
                notifyListeners("kyDeliveryReceipt", toJSObject(event));
            } catch (Exception error) {
                android.util.Log.w("LocalAiServerPlugin", "投递回执转发失败", error);
            }
        });
        LocalAiServer.setKyVocabSyncedListener(event -> {
            try {
                notifyListeners("kyVocabSynced", toJSObject(event));
            } catch (Exception error) {
                android.util.Log.w("LocalAiServerPlugin", "词库同步事件转发失败", error);
            }
        });
    }

    private static JSObject toJSObject(JSONObject event) throws Exception {
        JSObject payload = new JSObject();
        java.util.Iterator<String> keys = event.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            payload.put(key, event.opt(key));
        }
        return payload;
    }

    @Override
    protected void handleOnDestroy() {
        LocalAiServer.setKyDeliveryReceiptListener(null);
        LocalAiServer.setKyVocabSyncedListener(null);
        super.handleOnDestroy();
    }

    private JSObject status() {
        LocalAiServer.attachContext(getContext());
        JSObject result = new JSObject();
        LocalAiServer server = LocalAiServerService.ensureServer();
        result.put("running", LocalAiServerService.isRunning());
        result.put("configured", server != null && server.isConfigured());
        result.put("model", server == null ? "" : server.getModel());
        result.put("port", LocalAiServer.PORT);
        return result;
    }

    @PluginMethod
    public void configure(PluginCall call) {
        String baseUrl = call.getString("baseUrl", "");
        String apiKey = call.getString("apiKey", "");
        String model = call.getString("model", "");
        LocalAiServer server = LocalAiServerService.ensureServer();
        if (server == null) {
            call.reject("本地连接器启动失败");
            return;
        }
        server.configure(baseUrl, apiKey, model);
        call.resolve(status());
    }

    @PluginMethod
    public void start(PluginCall call) {
        LocalAiServerService.start(getContext());
        call.resolve(status());
    }

    @PluginMethod
    public void stop(PluginCall call) {
        LocalAiServerService.stop(getContext());
        call.resolve();
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(status());
    }

    /**
     * 原生 HTTP POST（供 MCP 客户端用）：WebView 的 https 页面直连 http 回环端点会被混合内容拦截，
     * 故由原生侧发请求；回环与 https 均可达。响应体超过 2MB 直接停止读取并报错。
     */
    @PluginMethod
    public void httpPost(PluginCall call) {
        String url = call.getString("url", "");
        String body = call.getString("body", "");
        JSONObject headers = call.getObject("headers");
        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setRequestMethod("POST");
                connection.setDoOutput(true);
                connection.setConnectTimeout(15_000);
                // 对话类 MCP 工具（如电脑端 WorkBuddy 的 chat）可能整段生成几十秒到数分钟，
                // 读超时放宽到 5 分钟；普通工具调用仍受 JS 层各自超时约束。
                connection.setReadTimeout(300_000);
                connection.setInstanceFollowRedirects(false);
                if (headers != null) {
                    Iterator<String> keys = headers.keys();
                    while (keys.hasNext()) {
                        String key = keys.next();
                        connection.setRequestProperty(key, headers.optString(key, ""));
                    }
                }
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(body.getBytes(StandardCharsets.UTF_8));
                }
                int status = connection.getResponseCode();
                String responseBody = readLimitedBody(
                        status >= 200 && status < 300
                                ? connection.getInputStream()
                                : connection.getErrorStream());
                JSObject result = new JSObject();
                result.put("status", status);
                result.put("body", responseBody);
                JSObject responseHeaders = new JSObject();
                for (Map.Entry<String, java.util.List<String>> entry
                        : connection.getHeaderFields().entrySet()) {
                    if (entry.getKey() != null && entry.getValue() != null && !entry.getValue().isEmpty()) {
                        responseHeaders.put(entry.getKey(), entry.getValue().get(0));
                    }
                }
                result.put("headers", responseHeaders);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("HTTP 请求失败: " + error.getMessage());
            } finally {
                if (connection != null) {
                    connection.disconnect();
                }
            }
        }, "mcp-http").start();
    }

    /**
     * 把工作区文件（如 PDF/EPUB/HTML）以下载链接投递到 KY 收件箱：
     * KY 拉取收件箱条目后按 content 里的 URL 下载并打开，24 小时内可重复下载，条目 ACK 后链接失效。
     */
    @PluginMethod
    public void pushFileToKyInbox(PluginCall call) {
        try {
            String path = call.getString("path", "");
            java.io.File file = WorkspaceFileStore.resolve(getContext(), path);
            if (!file.isFile()) {
                call.reject("目标不是文件: " + path);
                return;
            }
            String token = LocalAiServer.registerSharedFile(file);
            String url = "http://127.0.0.1:" + LocalAiServer.PORT + "/ky/files/" + token;
            String name = file.getName();
            String ext = "";
            int dot = name.lastIndexOf('.');
            if (dot >= 0 && dot < name.length() - 1) {
                ext = name.substring(dot + 1).toLowerCase(java.util.Locale.ROOT);
            }
            org.json.JSONObject item = new org.json.JSONObject()
                    .put("type", "file")
                    .put("title", name)
                    .put("content", url)
                    .put("ext", ext)
                    .put("size", file.length())
                    .put("fileToken", token)
                    .put("src", "vc-assistant");
            putEnvelopeExtras(call, item);
            int count = LocalAiServer.addInboxItem(item);
            JSObject result = new JSObject();
            result.put("ok", true);
            result.put("count", count);
            result.put("name", name);
            result.put("url", url);
            result.put("id", item.optString("id", ""));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("投递文件失败: " + error.getMessage());
        }
    }

    /**
     * 注册一个只读工作区 HTML 预览文件；JS 侧负责路径权限校验，原生只返回随机会话 URL。
     * 预览服务只提供该文件的当前内容，不能按路径读取其他工作区文件。
     */
    @PluginMethod
    public void registerPreview(PluginCall call) {
        try {
            String path = call.getString("path", "");
            java.io.File file = WorkspaceFileStore.resolve(getContext(), path);
            if (!file.isFile()) {
                call.reject("目标不是文件");
                return;
            }
            LocalAiServerService.ensureServer();
            String token = WorkspacePreviewServer.registerFile(file);
            JSObject result = new JSObject();
            result.put("url", "http://127.0.0.1:" + WorkspacePreviewServer.PORT + "/preview/" + token);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("无法注册预览: " + error.getMessage());
        }
    }

    /** 取走 MCP 通道（/mcp 的 ky_import_bundle 工具）排队的导入包并清空队列。 */
    @PluginMethod
    public void consumeMcpImports(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("payloads", LocalAiServer.drainPendingImports());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("读取导入队列失败: " + error.getMessage());
        }
    }

    /**
     * 把一条生成结果投递到 KY 收件箱（KY 侧再决定导入文章 / 作文 / 题库 / 笔记）。
     * 走进程内调用，避免 WebView 从 https 页面请求回环明文地址被拦截。
     */
    @PluginMethod
    public void inbox(PluginCall call) {
        try {
            org.json.JSONObject item = new org.json.JSONObject();
            item.put("type", call.getString("type", "note"));
            item.put("title", call.getString("title", ""));
            item.put("content", call.getString("content", ""));
            item.put("src", "vc-assistant");
            putEnvelopeExtras(call, item);
            int count = LocalAiServer.addInboxItem(item);
            JSObject result = new JSObject();
            result.put("ok", true);
            result.put("count", count);
            result.put("id", item.optString("id", ""));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("投递失败: " + error.getMessage());
        }
    }

    private static void putEnvelopeExtras(PluginCall call, org.json.JSONObject item) throws Exception {
        String conversationId = call.getString("conversationId", "");
        String sessionTitle = call.getString("sessionTitle", "");
        String targetModule = call.getString("targetModule", "");
        if (conversationId != null && !conversationId.isEmpty()) {
            item.put("conversationId", conversationId);
        }
        if (sessionTitle != null && !sessionTitle.isEmpty()) {
            item.put("sessionTitle", sessionTitle);
        }
        if (targetModule != null && !targetModule.isEmpty()) {
            item.put("targetModule", targetModule);
        }
        item.put("openImmediately", Boolean.TRUE.equals(call.getBoolean("openImmediately", true)));
    }

    @PluginMethod
    public void kyClientOnline(PluginCall call) {
        JSObject result = new JSObject();
        result.put("online", LocalAiServer.kyClientOnline());
        call.resolve(result);
    }

    /** 拉起或切前台 KY 学习台（com.kaoyan.vocab），并附带立即同步与目标路由 Extra。 */
    @PluginMethod
    public void openKyApp(PluginCall call) {
        String route = call.getString("route", "#/library");
        android.content.Intent launch = getContext().getPackageManager()
                .getLaunchIntentForPackage("com.kaoyan.vocab");
        if (launch == null) {
            call.reject("平板未安装 KY 学习台（com.kaoyan.vocab）");
            return;
        }
        try {
            launch.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK
                    | android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP);
            launch.putExtra("ky_sync_now", true);
            launch.putExtra("ky_target_route", route == null || route.isEmpty() ? "#/library" : route);
            getActivity().runOnUiThread(() -> {
                try {
                    getContext().startActivity(launch);
                    JSObject result = new JSObject();
                    result.put("ok", true);
                    call.resolve(result);
                } catch (Exception error) {
                    call.reject("拉起 KY 失败: " + error.getMessage());
                }
            });
        } catch (Exception error) {
            call.reject("拉起 KY 失败: " + error.getMessage());
        }
    }
}
