package com.vcassistant;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.TimeUnit;

/**
 * Shizuku UserService 实现：运行在 shell UID 的独立进程中，只负责执行与收集输出。
 * 命令准入（允许列表）在 {@link ShellAccessPlugin#validateShellArgv} 里先验，这里不再重复判断。
 */
public class ShellUserService extends IShellService.Stub {

    private static final int MAX_OUTPUT_BYTES = 64 * 1024;

    public ShellUserService() {
    }

    @Override
    public String exec(String[] argv, int timeoutMs) {
        int exitCode = -1;
        boolean timedOut = false;
        boolean truncated = false;
        String output = "";
        try {
            ProcessBuilder builder = new ProcessBuilder(Arrays.asList(argv));
            builder.redirectErrorStream(true);
            Process process = builder.start();
            ByteArrayOutputStream captured = new ByteArrayOutputStream();
            boolean[] overflow = {false};
            Thread reader = new Thread(() -> drain(process.getInputStream(), captured, overflow));
            reader.start();
            boolean finished = process.waitFor(timeoutMs, TimeUnit.MILLISECONDS);
            if (!finished) {
                timedOut = true;
                process.destroyForcibly();
                process.waitFor();
            } else {
                exitCode = process.exitValue();
            }
            reader.join(2000);
            synchronized (captured) {
                output = new String(captured.toByteArray(), StandardCharsets.UTF_8);
            }
            truncated = overflow[0];
        } catch (IOException | InterruptedException error) {
            if (error instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            output = String.valueOf(error.getMessage());
        }
        try {
            JSONObject result = new JSONObject();
            result.put("exitCode", exitCode);
            result.put("timedOut", timedOut);
            result.put("truncated", truncated);
            result.put("output", output);
            result.put("error", timedOut ? "命令超时，已终止" : JSONObject.NULL);
            return result.toString();
        } catch (JSONException error) {
            return "{\"exitCode\":-1,\"output\":\"\"}";
        }
    }

    private void drain(InputStream in, ByteArrayOutputStream captured, boolean[] overflow) {
        byte[] buffer = new byte[4096];
        try {
            int read;
            while ((read = in.read(buffer)) >= 0) {
                synchronized (captured) {
                    int room = MAX_OUTPUT_BYTES - captured.size();
                    if (room > 0) {
                        captured.write(buffer, 0, Math.min(room, read));
                    }
                    if (read > room) {
                        overflow[0] = true;
                    }
                }
            }
        } catch (IOException ignored) {
            // 进程被超时终止后读流异常是预期内的，输出以已收集部分为准
        }
    }
}
