package com.vcassistant;

import android.util.Log;

import fi.iki.elonen.NanoHTTPD;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.io.PipedInputStream;
import java.io.PipedOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * 本机 AI 连接器：把本 App 已配置的大模型能力，以 OpenAI 兼容接口暴露给同机其它 App。
 *
 * 设计参考：
 * - NanoHTTPD（https://github.com/NanoHttpd/nanohttpd，BSD-3-Clause）：Android 上最通用的
 *   轻量嵌入式 HTTP 服务，这里直接复用其 Server 与分块响应能力。
 * - OpenAI Chat Completions 协议（POST /v1/chat/completions、GET /v1/models、SSE 流式分片）。
 *
 * 只监听回环地址，不对外网暴露；未配置上游时返回 503。
 */
public class LocalAiServer extends NanoHTTPD {
    public static final int PORT = 18343;
    private static final String TAG = "LocalAiServer";
    private static final String JSON = "application/json; charset=utf-8";
    private static final String SSE = "text/event-stream; charset=utf-8";
    private static final long MAX_REQUEST_BODY_BYTES = 10L * 1024 * 1024;

    private volatile String baseUrl = "";
    private volatile String apiKey = "";
    private volatile String model = "";

    /** 工作区预览需要应用 Context；由插件与服务启动时注入。 */
    private static volatile android.content.Context appContext;

    public static void attachContext(android.content.Context context) {
        if (context != null) {
            appContext = context.getApplicationContext();
        }
    }

    /** 供预览服务复用同一应用 Context。 */
    static android.content.Context attachedContext() {
        return appContext;
    }

    public LocalAiServer() {
        super("127.0.0.1", PORT);
    }

    /** 由插件在每次设置变更时推入。 */
    public void configure(String baseUrl, String apiKey, String model) {
        this.baseUrl = baseUrl == null ? "" : baseUrl.trim();
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.model = model == null ? "" : model.trim();
    }

    public boolean isConfigured() {
        return !baseUrl.isEmpty();
    }

    public String getModel() {
        return model;
    }

    /**
     * 当前请求的 Origin（NanoHTTPD 每请求一个线程）；cors() 是静态工具，靠它判断来源。
     * 规则：只放行回环来源（localhost / 127.0.0.1 / ::1），且排除本机预览端口——
     * 预览页是 AI 生成的，与工具接口必须保持跨源隔离。按端口排除而不是列举端口，
     * 这样 KY 换开发端口也不用改 VC。
     */
    private static final ThreadLocal<String> CURRENT_ORIGIN = new ThreadLocal<>();

    /** 仅接受指向本机回环地址的 Host 头，防止 DNS 重绑定把外部域名解析到连接器端口。 */
    static boolean isLoopbackHostHeader(String host) {
        if (host == null || host.isEmpty()) {
            return false;
        }
        String value = host.trim().toLowerCase(Locale.ROOT);
        if (value.startsWith("[")) {
            int end = value.indexOf(']');
            if (end < 0 || (end + 1 < value.length() && value.charAt(end + 1) != ':')) {
                return false;
            }
            return "[::1]".equals(value.substring(0, end + 1));
        }
        int colon = value.lastIndexOf(':');
        if (colon >= 0) {
            if (value.indexOf(':') != colon) {
                return false;
            }
            value = value.substring(0, colon);
        }
        return "localhost".equals(value) || "127.0.0.1".equals(value);
    }

    private static boolean isAllowedOrigin(String origin) {
        if (origin == null || origin.isEmpty()) {
            return false;
        }
        try {
            java.net.URI uri = new java.net.URI(origin);
            String scheme = uri.getScheme();
            if (scheme == null
                    || (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme))) {
                return false;
            }
            String host = uri.getHost();
            boolean loopback = "localhost".equalsIgnoreCase(host)
                    || "127.0.0.1".equals(host)
                    || "::1".equals(host);
            if (!loopback) {
                return false;
            }
            return uri.getPort() != WorkspacePreviewServer.PORT;
        } catch (Exception ignored) {
            return false;
        }
    }

    /**
     * CORS 只放行本机 WebView 来源（Capacitor 的 https://localhost 等）。
     * 不用 `*`：内嵌浏览器打开的任意网站若能跨源访问回环接口，就能调用 /mcp、
     * 读取 /agent-files、驱动 /v1 代理（消耗用户 API Key）。原生客户端不发 Origin，不受影响。
     */
    private static Response cors(Response response) {
        String origin = CURRENT_ORIGIN.get();
        if (isAllowedOrigin(origin)) {
            response.addHeader("Access-Control-Allow-Origin", origin);
            response.addHeader("Vary", "Origin");
        }
        response.addHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
        response.addHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Accept, X-Requested-With");
        response.addHeader("Access-Control-Max-Age", "86400");
        return response;
    }

    private static Response json(Response.Status status, String body) {
        return cors(newFixedLengthResponse(status, JSON, body));
    }

    private static String error(String message) {
        try {
            return new JSONObject().put("error", new JSONObject()
                    .put("message", message)
                    .put("type", "ky_connector_error")).toString();
        } catch (Exception ignored) {
            return "{\"error\":{\"message\":\"connector error\"}}";
        }
    }

    /**
     * 读取 JSON 请求体：Content-Type 未声明 charset 时按 UTF-8 解码。
     * NanoHTTPD 的 parseBody 对缺省 charset 的 JSON 会按 ASCII 解码，中文会变成 U+FFFD 替换符。
     */
    private static String readJsonBody(IHTTPSession session) throws Exception {
        Map<String, String> headers = session.getHeaders();
        String contentLength = headers.get("content-length");
        if (contentLength != null) {
            try {
                if (Long.parseLong(contentLength.trim()) > MAX_REQUEST_BODY_BYTES) {
                    throw new IllegalArgumentException("请求体超过 10MB 上限");
                }
            } catch (NumberFormatException ignored) {
                throw new IllegalArgumentException("Content-Length 无效");
            }
        }
        String contentType = headers.get("content-type");
        if (contentType == null) {
            headers.put("content-type", "application/json; charset=utf-8");
        } else {
            String mediaType = contentType.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
            if (!"application/json".equals(mediaType)) {
                throw new IllegalArgumentException("Content-Type 必须为 application/json");
            }
            if (!contentType.toLowerCase(Locale.ROOT).contains("charset=")) {
                headers.put("content-type", contentType + "; charset=utf-8");
            }
        }
        Map<String, String> files = new HashMap<>();
        session.parseBody(files);
        return files.get("postData");
    }

    @Override
    public Response serve(IHTTPSession session) {
        CURRENT_ORIGIN.set(session.getHeaders().get("origin"));
        if (!isLoopbackHostHeader(session.getHeaders().get("host"))) {
            return json(Response.Status.FORBIDDEN, error("只允许通过本机回环地址访问"));
        }
        String origin = session.getHeaders().get("origin");
        if (origin != null && !origin.isEmpty() && !isAllowedOrigin(origin)) {
            return json(Response.Status.FORBIDDEN, error("不允许的请求来源"));
        }
        Method method = session.getMethod();
        String uri = session.getUri();
        if (method == Method.OPTIONS) {
            return cors(newFixedLengthResponse(Response.Status.NO_CONTENT, JSON, ""));
        }
        if ("/ky/ping".equals(uri) && method == Method.GET) {
            lastKyHeartbeatAt = System.currentTimeMillis();
            return json(Response.Status.OK, "{\"ok\":true}");
        }
        if ("/health".equals(uri)) {
            try {
                JSONObject body = new JSONObject()
                        .put("ok", true)
                        .put("configured", isConfigured())
                        .put("model", model)
                        .put("port", PORT);
                return json(Response.Status.OK, body.toString());
            } catch (Exception error) {
                return json(Response.Status.INTERNAL_ERROR, error("health failed: " + error.getMessage()));
            }
        }
        if ("/v1/models".equals(uri)) {
            try {
                JSONObject item = new JSONObject()
                        .put("id", model.isEmpty() ? "ky-connector" : model)
                        .put("object", "model")
                        .put("owned_by", "vc-assistant");
                JSONObject body = new JSONObject()
                        .put("object", "list")
                        .put("data", new JSONArray().put(item));
                return json(Response.Status.OK, body.toString());
            } catch (Exception error) {
                return json(Response.Status.INTERNAL_ERROR, error("models failed: " + error.getMessage()));
            }
        }
        if ("/v1/chat/completions".equals(uri) && method == Method.POST) {
            return proxyChat(session);
        }
        if ("/ky/inbox".equals(uri)) {
            try {
                if (method == Method.GET) {
                    return json(Response.Status.OK, inboxJson());
                }
                if (method == Method.POST) {
                    return inboxAdd(session);
                }
                if (method == Method.DELETE) {
                    clearInboxAndSharedFiles();
                    return json(Response.Status.OK, "{\"ok\":true,\"count\":0}");
                }
            } catch (Exception failure) {
                return json(Response.Status.INTERNAL_ERROR, error("收件箱操作失败: " + failure.getMessage()));
            }
        }
        if ("/ky/inbox/ack".equals(uri) && method == Method.POST) {
            try {
                JSONObject body = new JSONObject(readJsonBody(session));
                int count = ackInboxItems(body.optJSONArray("ids"));
                return json(Response.Status.OK, new JSONObject().put("ok", true).put("count", count).toString());
            } catch (Exception failure) {
                return json(Response.Status.BAD_REQUEST, error("确认参数无效: " + failure.getMessage()));
            }
        }
        if (uri.startsWith("/ky/files/") && method == Method.GET) {
            return serveSharedFile(uri.substring("/ky/files/".length()));
        }
        if ("/mcp".equals(uri)) {
            if (method == Method.POST) {
                return mcpHandle(session);
            }
            if (method == Method.GET) {
                return mcpSseStream(session);
            }
            return json(Response.Status.METHOD_NOT_ALLOWED, error("仅支持 POST /mcp 与 GET /mcp (SSE)"));
        }
        return json(Response.Status.NOT_FOUND, error("unknown endpoint: " + uri));
    }

    /* ── KY 桥接存储：收件箱、待消费导入包与文件令牌统一落盘到应用私有目录，
       进程被杀或切后台回收后不丢；KY 按条 ACK 后才移除对应条目与其独占文件令牌。 ── */
    private static final Object STORE_LOCK = new Object();
    private static final String STORE_FILE_NAME = "ky_bridge_store.json";
    private static final java.util.List<JSONObject> INBOX = new java.util.ArrayList<>();
    private static final int INBOX_LIMIT = 50;
    private static final java.util.List<String> PENDING_IMPORTS = new java.util.ArrayList<>();
    private static final int PENDING_IMPORTS_LIMIT = 10;
    private static final java.util.Map<String, SharedFile> SHARED_FILES = new HashMap<>();
    private static final long SHARED_FILE_TTL_MS = 24 * 60 * 60 * 1000L;
    private static boolean storeLoaded = false;

    private static final class SharedFile {
        final java.io.File file;
        final long expiresAt;

        SharedFile(java.io.File file, long expiresAt) {
            this.file = file;
            this.expiresAt = expiresAt;
        }
    }

    private static java.io.File storeFile() throws IOException {
        if (appContext == null) {
            throw new IOException("应用上下文未就绪");
        }
        return new java.io.File(appContext.getFilesDir(), STORE_FILE_NAME);
    }

    private static void ensureStoreLoadedLocked() throws Exception {
        if (storeLoaded) {
            return;
        }
        java.io.File target = storeFile();
        if (target.isFile()) {
            StringBuilder text = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                    new java.io.FileInputStream(target), StandardCharsets.UTF_8))) {
                char[] buffer = new char[4096];
                int read;
                while ((read = reader.read(buffer)) != -1) {
                    text.append(buffer, 0, read);
                }
            }
            try {
                JSONObject root = new JSONObject(text.toString());
                JSONArray inbox = root.optJSONArray("inbox");
                if (inbox != null) {
                    for (int i = 0; i < inbox.length(); i++) {
                        JSONObject item = inbox.optJSONObject(i);
                        if (item != null) {
                            INBOX.add(item);
                        }
                    }
                }
                JSONArray imports = root.optJSONArray("imports");
                if (imports != null) {
                    for (int i = 0; i < imports.length(); i++) {
                        PENDING_IMPORTS.add(imports.getString(i));
                    }
                }
                JSONArray files = root.optJSONArray("sharedFiles");
                long now = System.currentTimeMillis();
                if (files != null) {
                    for (int i = 0; i < files.length(); i++) {
                        JSONObject entry = files.optJSONObject(i);
                        if (entry == null) {
                            continue;
                        }
                        String token = entry.optString("token", "");
                        String path = entry.optString("path", "");
                        long expiresAt = entry.optLong("expiresAt", 0);
                        if (!token.isEmpty() && !path.isEmpty() && expiresAt >= now) {
                            SHARED_FILES.put(token, new SharedFile(new java.io.File(path), expiresAt));
                        }
                    }
                }
            } catch (org.json.JSONException error) {
                // 文件损坏（如异常截断）时备份后从空存储自愈，避免收件箱与文件接口永久 500。
                java.io.File backup = new java.io.File(target.getParentFile(), STORE_FILE_NAME + ".corrupt");
                if (!target.renameTo(backup)) {
                    Log.w(TAG, "无法备份损坏的桥接存储文件，仅重置内存态");
                }
                INBOX.clear();
                PENDING_IMPORTS.clear();
                SHARED_FILES.clear();
                Log.w(TAG, "桥接存储 JSON 损坏，已自愈重建: " + error.getMessage());
            }
        }
        storeLoaded = true;
    }

    private static void saveStoreLocked() throws Exception {
        java.io.File target = storeFile();
        java.io.File temp = new java.io.File(target.getParentFile(), STORE_FILE_NAME + ".tmp");
        JSONArray inbox = new JSONArray();
        for (JSONObject item : INBOX) {
            inbox.put(item);
        }
        JSONArray imports = new JSONArray();
        for (String payload : PENDING_IMPORTS) {
            imports.put(payload);
        }
        JSONArray files = new JSONArray();
        long now = System.currentTimeMillis();
        for (Map.Entry<String, SharedFile> entry : SHARED_FILES.entrySet()) {
            if (entry.getValue().expiresAt >= now) {
                files.put(new JSONObject()
                        .put("token", entry.getKey())
                        .put("path", entry.getValue().file.getAbsolutePath())
                        .put("expiresAt", entry.getValue().expiresAt));
            }
        }
        JSONObject root = new JSONObject().put("inbox", inbox).put("imports", imports).put("sharedFiles", files);
        try (java.io.FileOutputStream output = new java.io.FileOutputStream(temp)) {
            output.write(root.toString().getBytes(StandardCharsets.UTF_8));
            output.getFD().sync();
        }
        if (!temp.renameTo(target)) {
            temp.delete();
            throw new IOException("无法原子替换桥接存储文件");
        }
    }

    private static String inboxJson() throws Exception {
        synchronized (STORE_LOCK) {
            ensureStoreLoadedLocked();
            JSONArray items = new JSONArray();
            for (JSONObject item : INBOX) {
                items.put(item);
            }
            return new JSONObject().put("items", items).toString();
        }
    }

    /** 供插件在本机直接投递（不经过 HTTP，避免 WebView 对回环明文请求的限制）。 */
    public static int addInboxItem(JSONObject item) throws Exception {
        if (item == null) {
            throw new Exception("空内容");
        }
        int count;
        synchronized (STORE_LOCK) {
            ensureStoreLoadedLocked();
            if (item.optString("id", "").isEmpty()) {
                item.put("id", java.util.UUID.randomUUID().toString());
            }
            if (!item.has("ts")) {
                item.put("ts", System.currentTimeMillis());
            }
            INBOX.add(0, item);
            while (INBOX.size() > INBOX_LIMIT) {
                INBOX.remove(INBOX.size() - 1);
            }
            saveStoreLocked();
            count = INBOX.size();
        }
        // 在释放存储锁之后再写 SSE 管道，避免慢客户端阻塞收件箱读写。
        broadcastInboxUpdated(item);
        return count;
    }

    /** 按条目 id 确认移除；仅当文件令牌不再被其它条目引用时一并撤销。返回剩余条数。 */
    public static int ackInboxItems(JSONArray ids) throws Exception {
        return ackInboxItemsInternal(ids, null);
    }

    private static int ackInboxItemsInternal(JSONArray ids, java.util.Map<String, JSONObject> removedOut)
            throws Exception {
        synchronized (STORE_LOCK) {
            ensureStoreLoadedLocked();
            java.util.Set<String> wanted = new java.util.HashSet<>();
            if (ids != null) {
                for (int i = 0; i < ids.length(); i++) {
                    String id = ids.optString(i, "");
                    if (!id.isEmpty()) {
                        wanted.add(id);
                    }
                }
            }
            java.util.Set<String> releasedTokens = new java.util.HashSet<>();
            java.util.Iterator<JSONObject> iterator = INBOX.iterator();
            while (iterator.hasNext()) {
                JSONObject item = iterator.next();
                if (wanted.contains(item.optString("id", ""))) {
                    iterator.remove();
                    if (removedOut != null) {
                        removedOut.put(item.optString("id", ""), new JSONObject(item.toString()));
                    }
                    String token = item.optString("fileToken", "");
                    if (!token.isEmpty()) {
                        releasedTokens.add(token);
                    }
                }
            }
            for (JSONObject item : INBOX) {
                releasedTokens.remove(item.optString("fileToken", ""));
            }
            for (String token : releasedTokens) {
                SHARED_FILES.remove(token);
            }
            saveStoreLocked();
            return INBOX.size();
        }
    }

    /** 注册一个可下载文件并返回令牌（24 小时有效，ACK 时提前清理，下载不销毁令牌）。 */
    public static String registerSharedFile(java.io.File file) throws Exception {
        synchronized (STORE_LOCK) {
            ensureStoreLoadedLocked();
            long now = System.currentTimeMillis();
            SHARED_FILES.entrySet().removeIf(entry -> entry.getValue().expiresAt < now);
            String token = java.util.UUID.randomUUID().toString();
            SHARED_FILES.put(token, new SharedFile(file, now + SHARED_FILE_TTL_MS));
            saveStoreLocked();
            return token;
        }
    }

    /** 清空收件箱时同步撤销文件下载令牌。 */
    private static void clearInboxAndSharedFiles() throws Exception {
        synchronized (STORE_LOCK) {
            ensureStoreLoadedLocked();
            INBOX.clear();
            SHARED_FILES.clear();
            saveStoreLocked();
        }
    }

    private Response serveSharedFile(String token) {
        SharedFile shared;
        try {
            synchronized (STORE_LOCK) {
                ensureStoreLoadedLocked();
                shared = SHARED_FILES.get(token);
            }
        } catch (Exception failure) {
            return json(Response.Status.INTERNAL_ERROR, error("无法读取存储: " + failure.getMessage()));
        }
        if (shared == null || shared.expiresAt < System.currentTimeMillis() || !shared.file.isFile()) {
            return json(Response.Status.NOT_FOUND, error("文件链接不存在或已过期，请重新发送"));
        }
        Response response;
        try {
            response = cors(newFixedLengthResponse(
                    Response.Status.OK,
                    WorkspaceFileStore.mimeType(shared.file),
                    new java.io.FileInputStream(shared.file),
                    shared.file.length()));
        } catch (Exception failure) {
            return json(Response.Status.INTERNAL_ERROR, error("无法读取文件: " + failure.getMessage()));
        }
        try {
            String encodedName = java.net.URLEncoder.encode(shared.file.getName(), "UTF-8")
                    .replace("+", "%20");
            response.addHeader("Content-Disposition", "attachment; filename=\"" + encodedName + "\"");
        } catch (Exception ignored) {
            // 文件名编码失败不影响下载本身
        }
        return response;
    }

    private Response inboxAdd(IHTTPSession session) {
        String raw;
        try {
            raw = readJsonBody(session);
        } catch (Exception error) {
            return json(Response.Status.BAD_REQUEST, error("无法读取请求体: " + error.getMessage()));
        }
        try {
            JSONObject item = new JSONObject(raw == null ? "{}" : raw);
            int count = addInboxItem(item);
            return json(Response.Status.OK, new JSONObject()
                    .put("ok", true)
                    .put("count", count)
                    .toString());
        } catch (Exception error) {
            return json(Response.Status.INTERNAL_ERROR, error("写入收件箱失败: " + error.getMessage()));
        }
    }

    /* ── MCP 服务端（Streamable HTTP 最小实现）：KY 等本机应用以标准 MCP 客户端接入，
       替代原文件导出包 + Intent 引用的定制通道；导入包先落盘入队，JS 侧在启动/切前台时排空消费。 ── */

    private static void enqueuePendingImport(String json) throws Exception {
        synchronized (STORE_LOCK) {
            ensureStoreLoadedLocked();
            PENDING_IMPORTS.add(json);
            while (PENDING_IMPORTS.size() > PENDING_IMPORTS_LIMIT) {
                PENDING_IMPORTS.remove(0);
            }
            saveStoreLocked();
        }
    }

    /** 取走并清空 MCP 导入队列（供插件 consumeMcpImports 调用）。 */
    public static JSONArray drainPendingImports() throws Exception {
        synchronized (STORE_LOCK) {
            ensureStoreLoadedLocked();
            JSONArray payloads = new JSONArray();
            for (String payload : PENDING_IMPORTS) {
                payloads.put(payload);
            }
            if (!PENDING_IMPORTS.isEmpty()) {
                PENDING_IMPORTS.clear();
                saveStoreLocked();
            }
            return payloads;
        }
    }

    private static String rpcResult(Object id, JSONObject result) throws Exception {
        JSONObject response = new JSONObject().put("jsonrpc", "2.0").put("result", result);
        if (id != null) {
            response.put("id", id);
        }
        return response.toString();
    }

    private static String rpcError(Object id, int code, String message) throws Exception {
        JSONObject response = new JSONObject()
                .put("jsonrpc", "2.0")
                .put("error", new JSONObject().put("code", code).put("message", message));
        if (id != null) {
            response.put("id", id);
        }
        return response.toString();
    }

    private static JSONObject toolText(String text) throws Exception {
        return new JSONObject().put("content",
                new JSONArray().put(new JSONObject().put("type", "text").put("text", text)));
    }

    private static JSONObject toolError(String text) throws Exception {
        return toolText(text).put("isError", true);
    }

    private static JSONObject mcpTool(String name, String description, boolean readOnly,
                                      String... required) throws Exception {
        JSONObject properties = new JSONObject();
        if (name.equals("ky_import_bundle")) {
            properties.put("json", new JSONObject().put("type", "string")
                    .put("description", "KY 连接器 bundle 或单模块导出 JSON 原文"));
        } else if (name.equals("ky_quote")) {
            properties.put("markdown", new JSONObject().put("type", "string")
                    .put("description", "引用内容（Markdown）"));
            properties.put("title", new JSONObject().put("type", "string"));
            properties.put("fullText", new JSONObject().put("type", "string"));
            properties.put("conversationId", new JSONObject().put("type", "string"));
        } else if (name.equals("inbox_push")) {
            properties.put("type", new JSONObject().put("type", "string")
                    .put("description", "条目类型，默认 note"));
            properties.put("title", new JSONObject().put("type", "string"));
            properties.put("content", new JSONObject().put("type", "string"));
            properties.put("conversationId", new JSONObject().put("type", "string"));
            properties.put("sessionTitle", new JSONObject().put("type", "string"));
            properties.put("targetModule", new JSONObject().put("type", "string")
                    .put("enum", new JSONArray(java.util.Arrays.asList(
                            "auto", "reader", "math", "wrongbook", "essay", "vocab", "schedule", "md", "doc")))
                    .put("description", "目标模块提示，auto 表示由 KY 自动识别"));
            properties.put("openImmediately", new JSONObject().put("type", "boolean")
                    .put("description", "导入后是否立即跳转打开（默认 true；false 则静默导入并提示）"));
        } else if (name.equals("inbox_ack")) {
            properties.put("ids", new JSONObject().put("type", "array")
                    .put("items", new JSONObject().put("type", "string"))
                    .put("description", "已处理的收件箱条目 id 列表（与 receipts 二选一或同时提供）"));
            properties.put("receipts", new JSONObject().put("type", "array")
                    .put("description", "结构化签收回执；imported/rejected 都会移出队列，rejected 原因实时回传 VC")
                    .put("items", new JSONObject()
                            .put("type", "object")
                            .put("properties", new JSONObject()
                                    .put("id", new JSONObject().put("type", "string"))
                                    .put("status", new JSONObject().put("type", "string")
                                            .put("enum", new JSONArray(java.util.Arrays.asList("imported", "rejected"))))
                                    .put("targetModule", new JSONObject().put("type", "string"))
                                    .put("itemId", new JSONObject().put("type", "string"))
                                    .put("summary", new JSONObject().put("type", "string"))
                                    .put("error", new JSONObject().put("type", "string")))
                            .put("required", new JSONArray(java.util.Arrays.asList("id", "status")))));
        }
        JSONObject schema = new JSONObject()
                .put("type", "object")
                .put("properties", properties);
        if (required.length > 0) {
            schema.put("required", new JSONArray(required));
        }
        return new JSONObject()
                .put("name", name)
                .put("description", description)
                .put("inputSchema", schema)
                .put("annotations", new JSONObject().put("readOnlyHint", readOnly));
    }

    private static JSONArray mcpTools() throws Exception {
        return new JSONArray()
                .put(mcpTool("ky_import_bundle",
                        "把 KY 连接器导出的 bundle JSON 或单模块导出 JSON 交给 VC 导入闪卡与学习资料；VC 下次打开时会完成导入",
                        false, "json"))
                .put(mcpTool("ky_quote",
                        "把 KY 中选中的内容引用送到 VC 的对应会话输入框（会话不存在时退化为新对话并附全文）",
                        false, "markdown"))
                .put(mcpTool("inbox_push",
                        "把一条内容投递到 KY 收件箱（KY 侧拉取后决定导入板块）",
                        false, "content"))
                .put(mcpTool("inbox_list", "列出 KY 收件箱当前全部条目（JSON）", true))
                .put(mcpTool("inbox_ack", "按条目 id 或结构化 receipts 确认移除已处理/已拒收的收件箱条目，释放文件令牌并把结果回传 VC", false))
                .put(mcpTool("inbox_clear", "清空 KY 收件箱", false));
    }

    private static JSONObject mcpCall(JSONObject params) throws Exception {
        String name = params == null ? "" : params.optString("name", "");
        JSONObject args = params == null ? null : params.optJSONObject("arguments");
        if (args == null) {
            args = new JSONObject();
        }
        switch (name) {
            case "ky_import_bundle": {
                String json = args.optString("json", "");
                if (json.isEmpty()) {
                    return toolError("缺少 json 参数");
                }
                enqueuePendingImport(json);
                return toolText("已接收并落盘 KY 导入包；VC 将在下次打开或切回前台时完成导入。");
            }
            case "ky_quote": {
                String markdown = args.optString("markdown", "");
                if (markdown.isEmpty()) {
                    return toolError("缺少 markdown 参数");
                }
                JSONObject payload = new JSONObject()
                        .put("markdown", markdown)
                        .put("title", args.optString("title", ""))
                        .put("fullText", args.optString("fullText", ""))
                        .put("conversationId", args.optString("conversationId", ""))
                        .put("source", "mcp");
                KyQuotePlugin.setPendingPayload(payload.toString());
                // 主动把 VC 拉到前台触发 onNewIntent → dispatchKyQuote，避免单屏下用户还需手动切 App。
                try {
                    if (appContext != null) {
                        android.content.Intent front = new android.content.Intent(appContext, MainActivity.class)
                                .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK
                                        | android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP);
                        front.putExtra("ky_quote_now", true);
                        appContext.startActivity(front);
                    }
                } catch (Exception launchError) {
                    android.util.Log.w("LocalAiServer", "拉起 VC 接收引用失败，已保留待消费引用", launchError);
                }
                return toolText("引用已送达 VC 并拉起原会话输入框。");
            }
            case "inbox_push": {
                String content = args.optString("content", "");
                if (content.isEmpty()) {
                    return toolError("缺少 content 参数");
                }
                JSONObject item = new JSONObject()
                        .put("type", args.optString("type", "note"))
                        .put("title", args.optString("title", ""))
                        .put("content", content)
                        .put("src", "mcp");
                String conversationId = args.optString("conversationId", "");
                String sessionTitle = args.optString("sessionTitle", "");
                String targetModule = args.optString("targetModule", "");
                if (!conversationId.isEmpty()) {
                    item.put("conversationId", conversationId);
                }
                if (!sessionTitle.isEmpty()) {
                    item.put("sessionTitle", sessionTitle);
                }
                if (!targetModule.isEmpty()) {
                    item.put("targetModule", targetModule);
                }
                item.put("openImmediately", !args.has("openImmediately") || args.optBoolean("openImmediately", true));
                int count = addInboxItem(item);
                return toolText("已写入 KY 收件箱，当前共 " + count + " 条。");
            }
            case "inbox_list":
                return toolText(inboxJson());
            case "inbox_ack": {
                JSONArray ids = args.optJSONArray("ids");
                JSONArray receipts = args.optJSONArray("receipts");
                java.util.Set<String> allIds = new java.util.LinkedHashSet<>();
                if (ids != null) {
                    for (int i = 0; i < ids.length(); i++) {
                        String value = ids.optString(i, "");
                        if (!value.isEmpty()) {
                            allIds.add(value);
                        }
                    }
                }
                if (receipts != null) {
                    for (int i = 0; i < receipts.length(); i++) {
                        JSONObject receipt = receipts.optJSONObject(i);
                        if (receipt != null && !receipt.optString("id", "").isEmpty()) {
                            allIds.add(receipt.optString("id", ""));
                        }
                    }
                }
                if (allIds.isEmpty()) {
                    return toolError("缺少 ids 或 receipts 参数");
                }
                java.util.Map<String, JSONObject> removed = new java.util.HashMap<>();
                int remaining = ackInboxItemsInternal(new JSONArray(allIds), removed);
                if (receipts != null) {
                    for (int i = 0; i < receipts.length(); i++) {
                        JSONObject receipt = receipts.optJSONObject(i);
                        if (receipt == null) {
                            continue;
                        }
                        String receiptId = receipt.optString("id", "");
                        if (receiptId.isEmpty()) {
                            continue;
                        }
                        JSONObject oldItem = removed.get(receiptId);
                        String targetModule = receipt.optString("targetModule",
                                oldItem != null ? oldItem.optString("targetModule", "") : "");
                        JSONObject event = new JSONObject()
                                .put("id", receiptId)
                                .put("status", "rejected".equals(receipt.optString("status")) ? "rejected" : "imported")
                                .put("targetModule", targetModule)
                                .put("itemId", receipt.optString("itemId", ""))
                                .put("summary", receipt.optString("summary", ""))
                                .put("error", receipt.optString("error", ""))
                                .put("title", oldItem != null ? oldItem.optString("title", "") : "")
                                .put("type", oldItem != null ? oldItem.optString("type", "") : "")
                                .put("ts", System.currentTimeMillis());
                        emitDeliveryReceipt(event);
                    }
                }
                return toolText(new JSONObject().put("ok", true).put("count", remaining)
                        .put("receipts", receipts != null ? receipts.length() : 0).toString());
            }
            case "inbox_clear":
                clearInboxAndSharedFiles();
                return toolText("KY 收件箱已清空。");
            default:
                return toolError("未知工具: " + name);
        }
    }

    private Response mcpHandle(IHTTPSession session) {
        String raw;
        try {
            raw = readJsonBody(session);
        } catch (Exception error) {
            return json(Response.Status.BAD_REQUEST, error("无法读取请求体: " + error.getMessage()));
        }
        JSONObject request;
        try {
            request = new JSONObject(raw == null || raw.isEmpty() ? "{}" : raw);
        } catch (Exception error) {
            try {
                return json(Response.Status.OK, rpcError(null, -32700, "Parse error"));
            } catch (Exception ignored) {
                return json(Response.Status.BAD_REQUEST, error("parse error"));
            }
        }
        String method = request.optString("method", "");
        boolean hasId = request.has("id") && !request.isNull("id");
        Object id = hasId ? request.opt("id") : null;
        try {
            switch (method) {
                case "initialize": {
                    JSONObject params = request.optJSONObject("params");
                    String version = params == null ? "" : params.optString("protocolVersion", "");
                    JSONObject result = new JSONObject()
                            .put("protocolVersion", version.isEmpty() ? "2025-03-26" : version)
                            .put("capabilities", new JSONObject().put("tools", new JSONObject()))
                            .put("serverInfo", new JSONObject()
                                    .put("name", "vc-assistant")
                                    .put("version", "1.0.0"));
                    return json(Response.Status.OK, rpcResult(id, result));
                }
                case "ping":
                    return json(Response.Status.OK, rpcResult(id, new JSONObject()));
                case "tools/list":
                    return json(Response.Status.OK,
                            rpcResult(id, new JSONObject().put("tools", mcpTools())));
                case "tools/call":
                    return json(Response.Status.OK,
                            rpcResult(id, mcpCall(request.optJSONObject("params"))));
                default:
                    if (method.startsWith("notifications/")) {
                        return cors(newFixedLengthResponse(Response.Status.ACCEPTED, JSON, ""));
                    }
                    return json(Response.Status.OK,
                            rpcError(id, -32601, "Method not found: " + method));
            }
        } catch (Exception error) {
            try {
                return json(Response.Status.OK, rpcError(id, -32603, "Internal error: " + error.getMessage()));
            } catch (Exception ignored) {
                return json(Response.Status.INTERNAL_ERROR, error("mcp failed: " + error.getMessage()));
            }
        }
    }

    /* ── MCP GET /mcp SSE 服务端推送（2025-03-26）：KY 长连监听收件箱更新，
       替代单纯依赖切前台拉取。只发轻量通知，数据仍由 KY 走 MCP 工具拉取。 ── */

    private static final java.util.Set<SseClient> SSE_CLIENTS = java.util.concurrent.ConcurrentHashMap.newKeySet();
    private static final int MAX_SSE_CLIENTS = 8;
    private static final long SSE_PING_INTERVAL_MS = 25_000L;

    public interface KyDeliveryReceiptListener {
        void onDeliveryReceipt(JSONObject event);
    }

    private static volatile KyDeliveryReceiptListener receiptListener;

    public static void setKyDeliveryReceiptListener(KyDeliveryReceiptListener listener) {
        receiptListener = listener;
    }

    private static final class SseClient {
        final PipedOutputStream out;
        final PipedInputStream in;
        volatile boolean closed = false;
        private Thread keepAliveThread;

        SseClient() throws IOException {
            out = new PipedOutputStream();
            in = new PipedInputStream(out, 64 * 1024);
        }

        synchronized boolean writeFrame(String frame) {
            if (closed) {
                return false;
            }
            try {
                out.write(frame.getBytes(StandardCharsets.UTF_8));
                out.flush();
                return true;
            } catch (IOException error) {
                close();
                return false;
            }
        }

        void startKeepAlive() {
            Thread thread = new Thread(() -> {
                while (!closed) {
                    try {
                        Thread.sleep(SSE_PING_INTERVAL_MS);
                    } catch (InterruptedException interrupted) {
                        return;
                    }
                    if (!writeFrame(": ping\n\n")) {
                        return;
                    }
                }
            }, "ky-mcp-sse-ping");
            thread.setDaemon(true);
            keepAliveThread = thread;
            thread.start();
        }

        void close() {
            synchronized (this) {
                if (closed) {
                    return;
                }
                closed = true;
                closeQuietly(in);
                closeQuietly(out);
            }
            if (keepAliveThread != null && keepAliveThread != Thread.currentThread()) {
                keepAliveThread.interrupt();
            }
        }
    }

    static boolean isSseAccept(String accept) {
        return accept != null && accept.toLowerCase(Locale.ROOT).contains("text/event-stream");
    }

    static String inboxUpdatedEventJson(String id, String targetModule) throws Exception {
        return new JSONObject()
                .put("jsonrpc", "2.0")
                .put("method", "notifications/inbox_updated")
                .put("params", new JSONObject()
                        .put("count", 1)
                        .put("latestId", id == null ? "" : id)
                        .put("targetModule", targetModule == null || targetModule.isEmpty() ? "auto" : targetModule))
                .toString();
    }

    /**
     * NanoHTTPD 2.3.1 原生 ChunkedOutputStream 写完分块后不 flush，小 SSE 帧会积压在 socket 缓冲里。
     * 这里自定义 send：每写完一个 chunk 立即 flush，并在连接关闭时回收 SseClient。
     */
    private static final class SseStreamResponse extends Response {
        private final SseClient client;

        SseStreamResponse(SseClient client) {
            super(Response.Status.OK, SSE, client.in, -1);
            this.client = client;
            setKeepAlive(true);
        }

        @Override
        protected void send(OutputStream outputStream) {
            try {
                StringBuilder head = new StringBuilder("HTTP/1.1 200 OK\r\n");
                head.append("Content-Type: ").append(SSE).append("\r\n");
                head.append("Transfer-Encoding: chunked\r\n");
                String[] headerNames = {
                        "Access-Control-Allow-Origin", "Vary", "Access-Control-Allow-Methods",
                        "Access-Control-Allow-Headers", "Cache-Control", "X-Accel-Buffering"
                };
                for (String name : headerNames) {
                    String value = getHeader(name);
                    if (value != null) {
                        head.append(name).append(": ").append(value).append("\r\n");
                    }
                }
                head.append("Connection: keep-alive\r\n\r\n");
                outputStream.write(head.toString().getBytes(StandardCharsets.UTF_8));
                outputStream.flush();
                byte[] buffer = new byte[8192];
                int count;
                while ((count = client.in.read(buffer)) > 0) {
                    outputStream.write((Integer.toHexString(count) + "\r\n").getBytes(StandardCharsets.US_ASCII));
                    outputStream.write(buffer, 0, count);
                    outputStream.write(new byte[]{'\r', '\n'});
                    outputStream.flush();
                }
                outputStream.write("0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                outputStream.flush();
            } catch (IOException closedByPeer) {
                // 客户端断开或读取中断：由 close() 回收连接池条目。
            } finally {
                closeQuietly(client.in);
            }
        }

        @Override
        public void close() {
            SSE_CLIENTS.remove(client);
            client.close();
            try {
                super.close();
            } catch (IOException error) {
                closeQuietly(client.in);
            }
        }
    }

    private Response mcpSseStream(IHTTPSession session) {
        if (!isSseAccept(session.getHeaders().get("accept"))) {
            return json(Response.Status.BAD_REQUEST, error("GET /mcp 需要 Accept: text/event-stream"));
        }
        for (SseClient existing : SSE_CLIENTS) {
            if (existing.closed) {
                SSE_CLIENTS.remove(existing);
            }
        }
        if (SSE_CLIENTS.size() >= MAX_SSE_CLIENTS) {
            return json(Response.Status.SERVICE_UNAVAILABLE, error("SSE 连接数已达上限，请稍后重试"));
        }
        try {
            SseClient client = new SseClient();
            if (!client.writeFrame(": connected\n\n")) {
                client.close();
                return json(Response.Status.INTERNAL_ERROR, error("无法建立 SSE 流"));
            }
            SSE_CLIENTS.add(client);
            client.startKeepAlive();
            Response response = new SseStreamResponse(client);
            response.addHeader("Cache-Control", "no-cache");
            response.addHeader("X-Accel-Buffering", "no");
            return cors(response);
        } catch (IOException failure) {
            return json(Response.Status.INTERNAL_ERROR, error("SSE 初始化失败: " + failure.getMessage()));
        }
    }

    private static volatile long lastKyHeartbeatAt = 0L;

    private static final long KY_HEARTBEAT_TTL_MS = 8_000L;

    public static boolean kyClientOnline() {
        for (SseClient client : SSE_CLIENTS) {
            if (client.closed) {
                SSE_CLIENTS.remove(client);
            }
        }
        if (SSE_CLIENTS.isEmpty()) {
            return false;
        }
        // 内存管道写入无法触达对端 socket，需结合应用层心跳判断 KY WebView 是否仍在活动。
        return System.currentTimeMillis() - lastKyHeartbeatAt < KY_HEARTBEAT_TTL_MS;
    }

    private static void broadcastInboxUpdated(JSONObject item) {
        if (SSE_CLIENTS.isEmpty()) {
            return;
        }
        String frame;
        try {
            frame = "data: " + inboxUpdatedEventJson(
                    item.optString("id", ""), item.optString("targetModule", "auto")) + "\n\n";
        } catch (Exception error) {
            Log.w(TAG, "构造收件箱 SSE 通知失败", error);
            return;
        }
        for (SseClient client : SSE_CLIENTS) {
            if (!client.writeFrame(frame)) {
                SSE_CLIENTS.remove(client);
            }
        }
    }

    private static void emitDeliveryReceipt(JSONObject receipt) {
        KyDeliveryReceiptListener listener = receiptListener;
        if (listener != null) {
            listener.onDeliveryReceipt(receipt);
        }
    }

    @Override
    public void stop() {
        for (SseClient client : SSE_CLIENTS) {
            client.close();
        }
        SSE_CLIENTS.clear();
        super.stop();
    }

    private Response proxyChat(IHTTPSession session) {
        if (!isConfigured()) {
            return json(Response.Status.SERVICE_UNAVAILABLE,
                    error("连接器尚未配置：请先在 vc-assistant 中填写文本 API 地址与模型。"));
        }
        String raw;
        try {
            raw = readJsonBody(session);
        } catch (Exception error) {
            return json(Response.Status.BAD_REQUEST, error("无法读取请求体: " + error.getMessage()));
        }
        if (raw == null || raw.trim().isEmpty()) {
            return json(Response.Status.BAD_REQUEST, error("请求体为空"));
        }
        JSONObject request;
        try {
            request = new JSONObject(raw);
        } catch (Exception error) {
            return json(Response.Status.BAD_REQUEST, error("请求体不是合法 JSON"));
        }
        // 连接器是唯一的模型出口：统一使用本 App 里配置的模型，
        // 避免调用方自带一个用不了的模型名。
        if (!model.isEmpty()) {
            try {
                request.put("model", model);
            } catch (Exception ignored) {
                // 保留调用方原值。
            }
        }
        boolean stream;
        try {
            stream = request.optBoolean("stream", false);
        } catch (Exception ignored) {
            stream = false;
        }
        String target = baseUrl.replaceAll("/+$", "") + "/chat/completions";

        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(target).openConnection();
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setConnectTimeout(30_000);
            connection.setReadTimeout(300_000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("Accept", stream ? "text/event-stream" : "application/json");
            if (!apiKey.isEmpty()) {
                connection.setRequestProperty("Authorization", "Bearer " + apiKey);
            }
            /* OpenCode Go 网关要求带上会话头，否则返回 MissingSessionID；
               与 App 内聊天请求保持同一口径（见 src/services/api/openai.ts）。 */
            if (baseUrl.contains("opencode.ai")) {
                connection.setRequestProperty("x-opencode-session", "vc-assistant");
            }
            try (BufferedWriter writer = new BufferedWriter(
                    new OutputStreamWriter(connection.getOutputStream(), StandardCharsets.UTF_8))) {
                writer.write(request.toString());
                writer.flush();
            }

            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                String detail = readAll(connection.getErrorStream());
                connection.disconnect();
                Response.Status mapped = status == 401 || status == 403
                        ? Response.Status.UNAUTHORIZED
                        : Response.Status.INTERNAL_ERROR;
                return json(mapped, detail.isEmpty()
                        ? error("上游返回 HTTP " + status)
                        : detail);
            }

            if (!stream) {
                String body = readAll(connection.getInputStream());
                connection.disconnect();
                return json(Response.Status.OK, body);
            }

            PipedOutputStream out = new PipedOutputStream();
            PipedInputStream in = new PipedInputStream(out, 64 * 1024);
            HttpURLConnection active = connection;
            Thread pump = new Thread(() -> pumpStream(active, out), "ky-connector-sse");
            pump.setDaemon(true);
            pump.start();

            Response response = newChunkedResponse(Response.Status.OK, SSE, in);
            response.addHeader("Cache-Control", "no-cache");
            response.addHeader("Connection", "keep-alive");
            response.addHeader("X-Accel-Buffering", "no");
            return cors(response);
        } catch (Exception error) {
            if (connection != null) {
                connection.disconnect();
            }
            Log.w(TAG, "proxy chat failed", error);
            return json(Response.Status.INTERNAL_ERROR, error("连接器请求失败: " + error.getMessage()));
        }
    }

    private static void pumpStream(HttpURLConnection connection, OutputStream out) {
        try (InputStream upstream = connection.getInputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = upstream.read(buffer)) != -1) {
                out.write(buffer, 0, count);
                out.flush();
            }
        } catch (Exception error) {
            try {
                out.write(("data: " + error("上游流中断: " + error.getMessage()) + "\n\n").getBytes(StandardCharsets.UTF_8));
                out.write("data: [DONE]\n\n".getBytes(StandardCharsets.UTF_8));
            } catch (Exception ignored) {
                // 客户端已断开。
            }
        } finally {
            closeQuietly(out);
            connection.disconnect();
        }
    }

    static String readAll(InputStream stream) {
        if (stream == null) {
            return "";
        }
        StringBuilder result = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            char[] buffer = new char[4096];
            int count;
            while ((count = reader.read(buffer)) != -1) {
                result.append(buffer, 0, count);
            }
        } catch (Exception ignored) {
            // 保留已读内容。
        }
        return result.toString();
    }

    private static void closeQuietly(java.io.Closeable stream) {
        try {
            stream.close();
        } catch (IOException ignored) {
            // 忽略关闭异常。
        }
    }
}
