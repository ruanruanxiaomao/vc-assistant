package com.vcassistant;

import fi.iki.elonen.NanoHTTPD;

import org.json.JSONObject;

import java.io.File;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * 工作区预览服务（独立端口、只读）。
 *
 * 预览页由 AI 生成，和 /mcp、/v1 保持跨源隔离；并且只允许访问 JS 侧显式注册过的
 * HTML 文件，不能按任意路径读取工作区（尤其是 system-files/、phone-files/ 与停用技能文件）。
 */
public class WorkspacePreviewServer extends NanoHTTPD {

    /** 预览端口：与工具接口分开，避免 AI 生成的页面与 /mcp 同源；18346 避开 KY 的本地端口。 */
    public static final int PORT = 18346;
    private static final long MAX_BYTES = 32L * 1024 * 1024;
    private static final int MAX_REGISTERED_FILES = 64;
    static final Map<String, File> PREVIEW_FILES = Collections.synchronizedMap(
            new LinkedHashMap<String, File>(MAX_REGISTERED_FILES, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, File> eldest) {
                    return size() > MAX_REGISTERED_FILES;
                }
            });

    public WorkspacePreviewServer() {
        super("127.0.0.1", PORT);
    }

    /** 注册一个只读预览文件并返回不可猜测的令牌；注册前由 JS 侧完成路径权限校验。 */
    static String registerFile(File file) {
        String token = UUID.randomUUID().toString();
        PREVIEW_FILES.put(token, file.getAbsoluteFile());
        return token;
    }

    @Override
    public Response serve(IHTTPSession session) {
        if (!LocalAiServer.isLoopbackHostHeader(session.getHeaders().get("host"))) {
            return error(Response.Status.FORBIDDEN, "只允许通过本机回环地址访问");
        }
        if (session.getMethod() != Method.GET) {
            return error(Response.Status.METHOD_NOT_ALLOWED, "只读预览");
        }
        String uri = session.getUri();
        if (!uri.startsWith("/preview/")) {
            return error(Response.Status.NOT_FOUND, "未知路径");
        }
        String token = uri.substring("/preview/".length());
        int query = token.indexOf('?');
        if (query >= 0) {
            token = token.substring(0, query);
        }
        if (token.isEmpty() || token.indexOf('/') >= 0) {
            return error(Response.Status.NOT_FOUND, "未知路径");
        }
        File file = PREVIEW_FILES.get(token);
        if (file == null || !file.isFile()) {
            return error(Response.Status.NOT_FOUND, "预览文件不存在");
        }
        if (file.length() > MAX_BYTES) {
            return error(Response.Status.FORBIDDEN, "文件超过 32MB，无法在浏览器预览");
        }
        try {
            Response response = newFixedLengthResponse(
                    Response.Status.OK,
                    WorkspaceFileStore.mimeType(file),
                    new java.io.FileInputStream(file),
                    file.length());
            response.addHeader("Cache-Control", "no-store");
            response.addHeader("X-Content-Type-Options", "nosniff");
            return response;
        } catch (Exception failure) {
            return error(Response.Status.INTERNAL_ERROR, "无法读取文件: " + failure.getMessage());
        }
    }

    private static Response error(Response.Status status, String message) {
        try {
            String body = new JSONObject().put("error", message).toString();
            return newFixedLengthResponse(status, "application/json; charset=utf-8", body);
        } catch (Exception ignored) {
            return newFixedLengthResponse(status, "application/json; charset=utf-8", "{\"error\":\"preview\"}");
        }
    }
}
