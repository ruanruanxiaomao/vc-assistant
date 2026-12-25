package com.vcassistant;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

/** 统一管理压缩/解压/跨区复制的后台线程、archiveProgress 事件与取消标志。 */
final class ArchiveTasks {
    interface Task {
        JSObject run(String opId, AtomicBoolean cancelled,
                     ArchiveEngine.ProgressListener progress) throws Exception;
    }

    interface EventEmitter {
        void emit(String event, JSObject data);
    }

    private static final Map<String, AtomicBoolean> ACTIVE = new ConcurrentHashMap<>();

    private ArchiveTasks() {
    }

    static void start(EventEmitter emitter, PluginCall call, Task task) {
        String requestedId = call.getString("opId", "");
        String opId = requestedId == null || requestedId.trim().isEmpty()
            ? UUID.randomUUID().toString() : requestedId.trim();
        AtomicBoolean cancelled = new AtomicBoolean(false);
        ACTIVE.put(opId, cancelled);
        ArchiveEngine.ProgressListener progress = (phase, percent, currentEntry, processedBytes, totalBytes) -> {
            JSObject data = new JSObject();
            data.put("opId", opId);
            data.put("phase", phase);
            data.put("percent", percent);
            data.put("currentEntry", currentEntry);
            data.put("processedBytes", processedBytes);
            data.put("totalBytes", totalBytes);
            emitter.emit("archiveProgress", data);
        };
        new Thread(() -> {
            try {
                JSObject result = task.run(opId, cancelled, progress);
                result.put("opId", opId);
                call.resolve(result);
            } catch (Exception error) {
                String code = ArchiveEngine.errorCode(error);
                String message = error.getMessage() == null ? "任务执行失败" : error.getMessage();
                if (code != null) {
                    call.reject(message, code, error);
                } else {
                    call.reject(message, error);
                }
            } finally {
                ACTIVE.remove(opId);
            }
        }, "archive-task").start();
    }

    static void cancel(PluginCall call) {
        String opId = call.getString("opId", "");
        AtomicBoolean flag = ACTIVE.get(opId);
        boolean found = flag != null;
        if (flag != null) {
            flag.set(true);
        }
        JSObject result = new JSObject();
        result.put("opId", opId);
        result.put("cancelled", found);
        call.resolve(result);
    }
}
