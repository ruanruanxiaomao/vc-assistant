package com.vcassistant;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class TaskAlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)) {
            JSONArray tasks = ScheduledTaskStore.load(context);
            long now = System.currentTimeMillis();
            for (int i = 0; i < tasks.length(); i++) {
                JSONObject task = tasks.optJSONObject(i);
                if (task == null) continue;
                String repeat = task.optString("repeat", "once");
                if (!task.optBoolean("enabled", true)) continue;
                try {
                    if ("once".equals(repeat)) {
                        long triggerAt = task.optLong("triggerAt", 0);
                        if (triggerAt > now) {
                            ScheduledTaskStore.schedule(context, task, triggerAt);
                        } else {
                            ScheduledTaskStore.remove(context, task.optString("id"));
                        }
                    } else {
                        long next = ScheduledTaskStore.nextRepeatTime(task, now);
                        task.put("triggerAt", next);
                        ScheduledTaskStore.put(context, task);
                        ScheduledTaskStore.schedule(context, task, next);
                    }
                } catch (SecurityException | JSONException ignored) {
                    // 用户撤销精确闹钟权限时保留任务数据，等重新授权后再排程。
                }
            }
            return;
        }

        if (!ScheduledTaskStore.ACTION_TASK.equals(action)) {
            return;
        }
        String id = intent.getStringExtra("task_id");
        if (id == null) return;
        JSONObject task = ScheduledTaskStore.get(context, id);
        if (task == null || !task.optBoolean("enabled", true)) return;

        boolean autoRun = ScheduledTaskStore.autoRunEnabled(context);
        ScheduledTaskStore.notifyTask(context, task, autoRun);
        if (autoRun) {
            // full-screen intent 会在锁屏/空闲时直接拉起执行；直接 startActivity 只作为部分系统的补充尝试。
            try {
                context.startActivity(ScheduledTaskStore.taskIntent(context, task));
            } catch (Exception ignored) {
                // 系统拦截后台启动时保留通知，等待用户点击。
            }
        }
        String repeat = task.optString("repeat", "once");
        if ("once".equals(repeat)) {
            ScheduledTaskStore.remove(context, id);
        } else {
            try {
                long next = ScheduledTaskStore.nextRepeatTime(task, System.currentTimeMillis());
                task.put("triggerAt", next);
                ScheduledTaskStore.put(context, task);
                ScheduledTaskStore.schedule(context, task, next);
            } catch (SecurityException | JSONException ignored) {
                try {
                    task.put("enabled", false);
                    ScheduledTaskStore.put(context, task);
                } catch (JSONException ignoredUpdate) {
                    // 保留最后一次已保存的任务状态。
                }
            }
        }
    }
}
