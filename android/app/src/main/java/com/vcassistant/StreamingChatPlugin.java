package com.vcassistant;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "StreamingChat")
public class StreamingChatPlugin extends Plugin {
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final Map<String, HttpURLConnection> connections = new ConcurrentHashMap<>();

    private void emit(String event, String callId, JSObject data) {
        data.put("callId", callId);
        notifyListeners(event, data);
    }

    private String readAll(InputStream stream) {
        if (stream == null) {
            return "";
        }
        StringBuilder result = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(
            new InputStreamReader(stream, StandardCharsets.UTF_8)
        )) {
            char[] buffer = new char[4096];
            int count;
            while ((count = reader.read(buffer)) != -1) {
                result.append(buffer, 0, count);
            }
        } catch (Exception ignored) {
            // 错误响应读取失败时保留已读内容。
        }
        return result.toString();
    }

    private void stream(String callId, String url, String headersJson, String bodyJson) {
        HttpURLConnection connection = null;
        try {
            URL parsed = new URL(url);
            connection = (HttpURLConnection) parsed.openConnection();
            connections.put(callId, connection);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setConnectTimeout(30_000);
            connection.setReadTimeout(180_000);
            connection.setInstanceFollowRedirects(false);

            JSONObject headers = new JSONObject(headersJson);
            for (java.util.Iterator<String> keys = headers.keys(); keys.hasNext(); ) {
                String key = keys.next();
                connection.setRequestProperty(key, headers.getString(key));
            }

            try (BufferedWriter writer = new BufferedWriter(
                new OutputStreamWriter(connection.getOutputStream(), StandardCharsets.UTF_8)
            )) {
                writer.write(bodyJson);
                writer.flush();
            }

            int status = connection.getResponseCode();
            String contentType = connection.getContentType() == null
                ? "application/octet-stream"
                : connection.getContentType();
            JSObject meta = new JSObject();
            meta.put("status", status);
            meta.put("contentType", contentType);
            emit("meta", callId, meta);

            if (status < 200 || status >= 300) {
                String message = readAll(connection.getErrorStream());
                JSObject chunk = new JSObject();
                chunk.put("chunk", message.isEmpty() ? "HTTP " + status : message);
                emit("chunk", callId, chunk);
                emit("done", callId, new JSObject());
                return;
            }

            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8)
            )) {
                char[] buffer = new char[4096];
                StringBuilder pending = new StringBuilder(2048);
                long lastEmitNs = System.nanoTime();
                final long FLUSH_INTERVAL_NS = 24_000_000L; // 24ms (~40fps 上限)
                final int FLUSH_CHARS = 2048;
                int count;
                while ((count = reader.read(buffer)) != -1) {
                    pending.append(buffer, 0, count);
                    long now = System.nanoTime();
                    if (pending.length() >= FLUSH_CHARS || (now - lastEmitNs) >= FLUSH_INTERVAL_NS) {
                        JSObject chunk = new JSObject();
                        chunk.put("chunk", pending.toString());
                        emit("chunk", callId, chunk);
                        pending.setLength(0);
                        lastEmitNs = now;
                    }
                }
                if (pending.length() > 0) {
                    JSObject chunk = new JSObject();
                    chunk.put("chunk", pending.toString());
                    emit("chunk", callId, chunk);
                }
            }
            emit("done", callId, new JSObject());
        } catch (Exception error) {
            if (!connections.containsKey(callId)) {
                return;
            }
            JSObject payload = new JSObject();
            payload.put("message", error.getMessage() == null ? "Streaming request failed" : error.getMessage());
            emit("error", callId, payload);
        } finally {
            connections.remove(callId);
            if (connection != null) {
                connection.disconnect();
            }
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        String url = call.getString("url", "");
        if (url.trim().isEmpty()) {
            call.reject("url is empty");
            return;
        }
        String callId = call.getString("callId", UUID.randomUUID().toString());
        String headers = call.getString("headers", "{}");
        String body = call.getString("body", "{}");
        call.resolve(new JSObject().put("callId", callId));
        executor.execute(() -> stream(callId, url, headers, body));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        String callId = call.getString("callId", "");
        HttpURLConnection connection = connections.remove(callId);
        if (connection != null) {
            connection.disconnect();
        }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        for (HttpURLConnection connection : connections.values()) {
            connection.disconnect();
        }
        connections.clear();
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
