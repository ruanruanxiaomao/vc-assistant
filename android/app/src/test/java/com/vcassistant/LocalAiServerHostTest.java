package com.vcassistant;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LocalAiServerHostTest {
    @Test
    public void loopbackHostHeadersAreAccepted() {
        assertTrue(LocalAiServer.isLoopbackHostHeader("127.0.0.1:18343"));
        assertTrue(LocalAiServer.isLoopbackHostHeader("localhost:18343"));
        assertTrue(LocalAiServer.isLoopbackHostHeader("LOCALHOST"));
        assertTrue(LocalAiServer.isLoopbackHostHeader("[::1]:18343"));
    }

    @Test
    public void nonLoopbackHostHeadersAreRejected() {
        assertFalse(LocalAiServer.isLoopbackHostHeader(null));
        assertFalse(LocalAiServer.isLoopbackHostHeader(""));
        assertFalse(LocalAiServer.isLoopbackHostHeader("evil.example:18343"));
        assertFalse(LocalAiServer.isLoopbackHostHeader("127.0.0.1.evil.example"));
        assertFalse(LocalAiServer.isLoopbackHostHeader("127.0.0.1:18343:evil"));
        assertFalse(LocalAiServer.isLoopbackHostHeader("[::2]:18343"));
    }

    @Test
    public void sseAcceptHeaderMustIncludeEventStream() {
        assertTrue(LocalAiServer.isSseAccept("text/event-stream"));
        assertTrue(LocalAiServer.isSseAccept("application/json, text/event-stream; charset=utf-8"));
        assertFalse(LocalAiServer.isSseAccept(null));
        assertFalse(LocalAiServer.isSseAccept("application/json"));
    }

    private static String allowOriginHeader() {
        return LocalAiServer.cors(
                fi.iki.elonen.NanoHTTPD.newFixedLengthResponse(fi.iki.elonen.NanoHTTPD.Response.Status.OK, "text/plain", "ok")
        ).getHeader("Access-Control-Allow-Origin");
    }

    @Test
    public void currentOriginIsClearedAfterRequestAndOnException() {
        String inside = LocalAiServer.withCurrentOrigin("http://127.0.0.1:18344", () -> allowOriginHeader());
        org.junit.Assert.assertEquals("http://127.0.0.1:18344", inside);
        org.junit.Assert.assertNull("线程复用时上一请求 Origin 必须被清理", allowOriginHeader());

        try {
            LocalAiServer.withCurrentOrigin("http://127.0.0.1:18344", () -> {
                throw new IllegalStateException("模拟请求异常");
            });
            org.junit.Assert.fail("应抛出模拟异常");
        } catch (IllegalStateException expected) {
            // 预期异常路径也要清理 ThreadLocal
        }
        org.junit.Assert.assertNull("异常路径后上一请求 Origin 也必须被清理", allowOriginHeader());
    }

    @Test
    public void corsRejectsKyHtmlSandboxOriginButAllowsKyMainOrigin() {
        assertEquals("http://127.0.0.1:18344",
                LocalAiServer.withCurrentOrigin("http://127.0.0.1:18344", () -> allowOriginHeader()));
        assertNull(LocalAiServer.withCurrentOrigin("http://127.0.0.1:18345", () -> allowOriginHeader()));
        assertNull(LocalAiServer.withCurrentOrigin("http://localhost:18345", () -> allowOriginHeader()));
        assertNull(LocalAiServer.withCurrentOrigin("http://127.0.0.1:18346", () -> allowOriginHeader()));
    }

    @Test
    public void originWhitelistOnlyAllowsKnownMainOrigins() {
        assertTrue(LocalAiServer.isAllowedOrigin("https://localhost"));
        assertTrue(LocalAiServer.isAllowedOrigin("http://localhost"));
        assertTrue(LocalAiServer.isAllowedOrigin("http://127.0.0.1:18344"));
        assertTrue(LocalAiServer.isAllowedOrigin("http://localhost:18344"));
        assertFalse(LocalAiServer.isAllowedOrigin("http://127.0.0.1:18345"));
        assertFalse(LocalAiServer.isAllowedOrigin("http://127.0.0.1:18346"));
        assertFalse(LocalAiServer.isAllowedOrigin("http://127.0.0.1:9999"));
        assertFalse(LocalAiServer.isAllowedOrigin("http://localhost:8080"));
        assertFalse(LocalAiServer.isAllowedOrigin("http://127.0.0.1:18344.evil.example"));
        assertFalse(LocalAiServer.isAllowedOrigin("file://"));
        assertFalse(LocalAiServer.isAllowedOrigin(null));
        assertFalse(LocalAiServer.isAllowedOrigin(""));
    }

    @Test
    public void bearerTokenAuthRequiresExactProcessToken() {
        String token = LocalAiServer.getAuthToken();
        assertTrue(token != null);
        assertTrue(token.length() >= 32);
        assertEquals(token, LocalAiServer.getAuthToken());
        assertTrue(LocalAiServer.isAuthorizedToken("Bearer " + token));
        assertTrue(LocalAiServer.isAuthorizedToken("bearer " + token));
        assertFalse(LocalAiServer.isAuthorizedToken(null));
        assertFalse(LocalAiServer.isAuthorizedToken(""));
        assertFalse(LocalAiServer.isAuthorizedToken("Bearer wrong-token"));
        assertFalse(LocalAiServer.isAuthorizedToken("Bearer "));
        assertFalse(LocalAiServer.isAuthorizedToken(token));
    }

    @Test
    public void boundedBodyReadRejectsOversizedOrTruncatedBodies() throws Exception {
        byte[] body = new byte[1024];
        assertEquals(1024, LocalAiServer.readBodyBytes(new java.io.ByteArrayInputStream(body), 1024, 1024).length);
        try {
            LocalAiServer.readBodyBytes(new java.io.ByteArrayInputStream(new byte[1025]), 1025, 1024);
            org.junit.Assert.fail("超过 maxBytes 的声明长度必须拒绝");
        } catch (java.io.IOException expected) {
            // 预期拒绝
        }
        try {
            LocalAiServer.readBodyBytes(new java.io.ByteArrayInputStream(new byte[100]), 200, 1024);
            org.junit.Assert.fail("提前 EOF 的不完整请求体必须报错");
        } catch (java.io.IOException expected) {
            // 预期拒绝
        }
    }

    @Test
    public void upstreamReadAllEnforcesMaxBytesAndMapsStatuses() throws Exception {
        assertEquals("中文响应", LocalAiServer.readAll(
                new java.io.ByteArrayInputStream("中文响应".getBytes(java.nio.charset.StandardCharsets.UTF_8)), 1024));
        java.io.InputStream endless = new java.io.InputStream() {
            @Override
            public int read() {
                return 'x';
            }

            @Override
            public int read(byte[] b, int off, int len) {
                java.util.Arrays.fill(b, off, off + len, (byte) 'x');
                return len;
            }
        };
        try {
            LocalAiServer.readAll(endless, 64 * 1024);
            org.junit.Assert.fail("超过上限的上游响应必须抛 IOException");
        } catch (java.io.IOException expected) {
            // 预期拒绝，不无限累积内存
        }
        assertEquals(fi.iki.elonen.NanoHTTPD.Response.Status.TOO_MANY_REQUESTS,
                LocalAiServer.statusOf(429));
        assertEquals(418, LocalAiServer.statusOf(418).getRequestStatus());
        assertTrue(LocalAiServer.statusOf(502).getDescription().startsWith("502 "));
    }

    @Test
    public void sseSlowConsumerDoesNotBlockProducerAndGetsEvicted() throws Exception {
        LocalAiServer.SseClient client = new LocalAiServer.SseClient();
        client.startPump();
        byte[] bigFrame = new byte[4096];
        String frame = new String(bigFrame, java.nio.charset.StandardCharsets.US_ASCII) + "\n\n";

        long start = System.nanoTime();
        boolean evicted = false;
        for (int i = 0; i < 600; i += 1) {
            if (!client.writeFrame(frame)) {
                evicted = true;
            }
        }
        long elapsedMs = (System.nanoTime() - start) / 1_000_000L;

        assertTrue("慢消费者满队列后 writeFrame 必须返回 false 触发剔除", evicted);
        assertTrue("写满慢消费者队列仍必须是非阻塞的，实际耗时 " + elapsedMs + "ms", elapsedMs < 1_000L);
        assertTrue("慢消费者连接应被关闭", client.closed);
        assertTrue("关闭后泵线程必须及时退出", client.joinPump(2_000L));
    }

    @Test
    public void sseHealthyConsumerReceivesFramesWithoutBlocking() throws Exception {
        LocalAiServer.SseClient client = new LocalAiServer.SseClient();
        client.startPump();
        try {
            assertTrue(client.writeFrame("data: hello\n\n"));
            long deadline = System.currentTimeMillis() + 2_000L;
            while (client.in.available() == 0 && System.currentTimeMillis() < deadline) {
                Thread.sleep(10L);
            }
            byte[] received = new byte[client.in.available()];
            int read = client.in.read(received);
            assertEquals("data: hello\n\n", new String(received, 0, read, java.nio.charset.StandardCharsets.UTF_8));
            assertFalse(client.closed);
        } finally {
            client.close();
        }
        assertTrue(client.joinPump(2_000L));
    }

    @Test
    public void chunkedStreamResponseFlushesSmallFramesBeforeUpstreamEof() throws Exception {
        java.io.PipedOutputStream out = new java.io.PipedOutputStream();
        java.io.PipedInputStream in = new java.io.PipedInputStream(out, 16 * 1024);
        LocalAiServer.FlushingChunkedResponse response =
                new LocalAiServer.FlushingChunkedResponse("text/event-stream", in, () -> { });
        java.io.ByteArrayOutputStream socketOut = new java.io.ByteArrayOutputStream();

        Thread sender = new Thread(() -> response.writeTo(socketOut), "test-chunked-sender");
        sender.start();
        try {
            out.write("data: first\n\n".getBytes(java.nio.charset.StandardCharsets.UTF_8));
            out.flush();
            String afterFirst = awaitSocketText(socketOut, "data: first");
            assertTrue("上游尚未 EOF 时第一帧就必须已 flush 到 socket", afterFirst.contains("data: first"));

            out.write("data: second\n\n".getBytes(java.nio.charset.StandardCharsets.UTF_8));
            out.flush();
            String afterSecond = awaitSocketText(socketOut, "data: second");
            assertTrue("上游尚未 EOF 时第二帧也必须已 flush 到 socket", afterSecond.contains("data: second"));
        } finally {
            out.close();
        }
        sender.join(2_000L);
        assertFalse("上游 EOF 后发送线程必须结束", sender.isAlive());
        assertTrue(socketOut.toString("UTF-8").contains("0\r\n\r\n"));
    }

    @Test(timeout = 15_000L)
    public void mcpSseStreamOverRealSocketReturnsChunkedConnectedFrameImmediately() throws Exception {
        LocalAiServer server = new LocalAiServer();
        server.start(5_000, false);
        java.net.Socket socket = new java.net.Socket();
        try {
            socket.connect(new java.net.InetSocketAddress("127.0.0.1", LocalAiServer.PORT), 3_000);
            socket.setSoTimeout(3_000);
            String request = "GET /mcp HTTP/1.1\r\n"
                    + "Host: 127.0.0.1:" + LocalAiServer.PORT + "\r\n"
                    + "Origin: http://127.0.0.1:18344\r\n"
                    + "Accept: text/event-stream\r\n"
                    + "Authorization: Bearer " + LocalAiServer.getAuthToken() + "\r\n"
                    + "Connection: close\r\n\r\n";
            socket.getOutputStream().write(request.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            socket.getOutputStream().flush();

            java.io.ByteArrayOutputStream raw = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[512];
            long deadline = System.currentTimeMillis() + 3_000L;
            String text = "";
            while (System.currentTimeMillis() < deadline) {
                if (socket.getInputStream().available() > 0) {
                    int n = socket.getInputStream().read(buf);
                    if (n < 0) break;
                    raw.write(buf, 0, n);
                }
                text = raw.toString("UTF-8");
                if (text.contains(": connected\n\n")) break;
                Thread.sleep(10L);
            }
            assertTrue("线级响应必须包含 HTTP 200 与 chunked 头: " + text, text.contains("HTTP/1.1 200 OK")
                    && text.toLowerCase(java.util.Locale.ROOT).contains("transfer-encoding: chunked"));
            assertTrue("上游长连不关闭时客户端必须立即收到首个 chunked 帧（: connected）: " + text,
                    text.contains(": connected\n\n"));
            assertTrue("白名单 Origin 应回显 ACAO", text.contains("Access-Control-Allow-Origin: http://127.0.0.1:18344"));
        } finally {
            try {
                socket.close();
            } finally {
                server.stop();
            }
        }
    }

    private static org.json.JSONObject kyStateJson(String syncedAt, int tracked) throws Exception {
        org.json.JSONObject srs = new org.json.JSONObject();
        for (int i = 0; i < tracked; i += 1) {
            srs.put("word" + i, new org.json.JSONObject().put("s", 1)
                    .put("due", "2026-01-01").put("lapses", 0));
        }
        return new org.json.JSONObject()
                .put("syncedAt", syncedAt)
                .put("srs", srs)
                .put("fav", new org.json.JSONArray());
    }

    private static org.json.JSONObject kyDictJson() throws Exception {
        return new org.json.JSONObject()
                .put("words", new org.json.JSONArray().put(new org.json.JSONArray()
                        .put("adapt").put("适应；改编").put(100)))
                .put("inflections", new org.json.JSONObject())
                .put("stopwords", new org.json.JSONArray())
                .put("simGroups", new org.json.JSONArray())
                .put("synGroups", new org.json.JSONArray());
    }

    @Test
    public void kySyncVocabNegotiatesDictThenPushesStateIncrementally() throws Exception {
        java.io.File root = java.nio.file.Files.createTempDirectory("ky-vocab-sync").toFile();
        try {
            java.util.List<org.json.JSONObject> events = new java.util.ArrayList<>();
            LocalAiServer.setKyVocabSyncedListener(events::add);
            org.json.JSONObject probe = LocalAiServer.syncKyVocab(root, new org.json.JSONObject()
                    .put("dictVersion", "ky-vocab-1")
                    .put("stateJson", kyStateJson("2026-01-01T00:00:00Z", 1).toString()));
            assertTrue("首次没有词典时必须要求上传说 dict", probe.getBoolean("needDict"));

            org.json.JSONObject full = LocalAiServer.syncKyVocab(root, new org.json.JSONObject()
                    .put("dictVersion", "ky-vocab-1")
                    .put("dictJson", kyDictJson().toString())
                    .put("stateJson", kyStateJson("2026-01-01T00:00:00Z", 1).toString()));
            assertFalse(full.getBoolean("needDict"));
            assertEquals(1, full.getInt("trackedCount"));
            java.io.File dir = new java.io.File(root, "imports/ky-next");
            assertTrue(new java.io.File(dir, "vocab_dict.json").isFile());
            assertTrue(new java.io.File(dir, "vocab_state.json").isFile());
            org.json.JSONObject meta = new org.json.JSONObject(new String(
                    java.nio.file.Files.readAllBytes(new java.io.File(dir, "vocab_meta.json").toPath()),
                    java.nio.charset.StandardCharsets.UTF_8));
            assertEquals("ky-vocab-1", meta.getString("dictVersion"));
            assertEquals(1, meta.getInt("wordCount"));
            assertEquals(1, meta.getInt("trackedCount"));

            long dictModified = new java.io.File(dir, "vocab_dict.json").lastModified();
            org.json.JSONObject stateOnly = LocalAiServer.syncKyVocab(root, new org.json.JSONObject()
                    .put("dictVersion", "ky-vocab-1")
                    .put("stateJson", kyStateJson("2026-01-02T00:00:00Z", 2).toString()));
            assertFalse("版本一致且未带 dictJson 时不能要求重传词典", stateOnly.getBoolean("needDict"));
            assertEquals(2, stateOnly.getInt("trackedCount"));
            assertEquals("state-only 同步不应重写静态词典", dictModified,
                    new java.io.File(dir, "vocab_dict.json").lastModified());

            org.json.JSONObject check = LocalAiServer.syncKyVocab(root, new org.json.JSONObject()
                    .put("dictVersion", "ky-vocab-1")
                    .put("stateJson", kyStateJson("2026-01-03T00:00:00Z", 2).toString())
                    .put("checkOnly", true));
            assertFalse(check.getBoolean("needDict"));
            org.json.JSONObject changed = LocalAiServer.syncKyVocab(root, new org.json.JSONObject()
                    .put("dictVersion", "ky-vocab-2")
                    .put("stateJson", kyStateJson("2026-01-03T00:00:00Z", 2).toString())
                    .put("checkOnly", true));
            assertTrue("版本变化时 checkOnly 必须提示需要新词典", changed.getBoolean("needDict"));

            assertEquals(3, events.size());
            assertTrue(events.get(1).getBoolean("updatedDict"));
            assertFalse(events.get(2).getBoolean("updatedDict"));
            assertEquals(2, events.get(2).getInt("trackedCount"));
            for (java.io.File file : dir.listFiles()) {
                assertFalse("同步后不应残留 .tmp 文件", file.getName().endsWith(".tmp"));
            }
        } finally {
            LocalAiServer.setKyVocabSyncedListener(null);
            deleteTree(root);
        }
    }

    @Test
    public void kySyncVocabRejectsInvalidPayloads() throws Exception {
        java.io.File root = java.nio.file.Files.createTempDirectory("ky-vocab-invalid").toFile();
        try {
            expectIllegalArgument(() -> LocalAiServer.syncKyVocab(root, new org.json.JSONObject()
                    .put("stateJson", kyStateJson("2026-01-01T00:00:00Z", 0).toString())), "dictVersion");
            expectIllegalArgument(() -> LocalAiServer.syncKyVocab(root, new org.json.JSONObject()
                    .put("dictVersion", "v1")), "stateJson");
            expectIllegalArgument(() -> LocalAiServer.syncKyVocab(root, new org.json.JSONObject()
                    .put("dictVersion", "v1").put("stateJson", "not-json")), "stateJson");
            expectIllegalArgument(() -> LocalAiServer.syncKyVocab(root, new org.json.JSONObject()
                    .put("dictVersion", "v1").put("stateJson", "{\"syncedAt\":\"x\"}")), "srs");
            expectIllegalArgument(() -> LocalAiServer.syncKyVocab(root, new org.json.JSONObject()
                    .put("dictVersion", "v1")
                    .put("stateJson", kyStateJson("x", 0).toString())
                    .put("dictJson", "{\"words\":[]}")), "dictJson");
            StringBuilder huge = new StringBuilder("{\"syncedAt\":\"x\",\"srs\":{},\"fav\":[],\"padding\":\"");
            while (huge.length() < 3_200_000) {
                huge.append("xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx");
            }
            huge.append("\"}");
            expectIllegalArgument(() -> LocalAiServer.syncKyVocab(root, new org.json.JSONObject()
                    .put("dictVersion", "v1").put("stateJson", huge.toString())), "3MB");
        } finally {
            deleteTree(root);
        }
    }

    private static void expectIllegalArgument(ThrowingRunnable action, String keyword) {
        try {
            action.run();
            org.junit.Assert.fail("应拒绝非法词库同步包");
        } catch (IllegalArgumentException expected) {
            assertTrue("错误信息应包含 " + keyword + "，实际: " + expected.getMessage(),
                    expected.getMessage() != null && expected.getMessage().contains(keyword));
        } catch (Exception other) {
            org.junit.Assert.fail("应抛出 IllegalArgumentException，实际: " + other);
        }
    }

    private interface ThrowingRunnable {
        void run() throws Exception;
    }

    private static void deleteTree(java.io.File file) {
        if (file == null || !file.exists()) {
            return;
        }
        java.io.File[] children = file.listFiles();
        if (children != null) {
            for (java.io.File child : children) {
                deleteTree(child);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }

    private static String awaitSocketText(java.io.ByteArrayOutputStream socketOut, String needle) throws Exception {
        long deadline = System.currentTimeMillis() + 2_000L;
        String text = "";
        while (System.currentTimeMillis() < deadline) {
            text = socketOut.toString("UTF-8");
            if (text.contains(needle)) {
                return text;
            }
            Thread.sleep(10L);
        }
        return text;
    }

}
