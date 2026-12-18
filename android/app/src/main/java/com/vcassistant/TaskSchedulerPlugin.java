package com.vcassistant;

import android.app.AlarmManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "TaskScheduler",
    permissions = @Permission(strings = { android.Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
)
public class TaskSchedulerPlugin extends Plugin {
    private static volatile JSONObject pendingTask;
    private static String lastCapturedId;
    private static long lastCapturedAt;

    public static void captureIntent(Intent intent) {
        if (intent == null || !ScheduledTaskStore.ACTION_RUN_SCHEDULED_TASK.equals(intent.getAction())) {
            return;
        }
        String id = intent.getStringExtra("task_id");
        String prompt = intent.getStringExtra("task_prompt");
        if (id == null || prompt == null) return;
        // 自动执行时可能同时触发 startActivity 和 full-screen intent，5 秒内同一任务只执行一次。
        long now = System.currentTimeMillis();
        if (id.equals(lastCapturedId) && now - lastCapturedAt < 5000) return;
        lastCapturedId = id;
        lastCapturedAt = now;
        try {
            JSONObject task = new JSONObject();
            task.put("id", id);
            task.put("title", intent.getStringExtra("task_title"));
            task.put("prompt", prompt);
            task.put("category", intent.getStringExtra("task_category"));
            task.put("date", intent.getStringExtra("task_date"));
            task.put("time", intent.getStringExtra("task_time"));
            task.put("repeat", intent.getStringExtra("task_repeat"));
            pendingTask = task;
        } catch (JSONException ignored) {
            pendingTask = null;
        }
    }

    private boolean canScheduleExactAlarms() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        AlarmManager manager = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
        return manager != null && manager.canScheduleExactAlarms();
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("notifications", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        result.put("exactAlarms", canScheduleExactAlarms());
        result.put("canRequestNotifications", Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU);
        call.resolve(result);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
        intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            call.resolve();
            return;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (ActivityNotFoundException ignored) {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void schedule(PluginCall call) {
        try {
            String id = call.getString("id", "");
            if (id.trim().isEmpty()) {
                call.reject("id is empty");
                return;
            }
            boolean enabled = call.getBoolean("enabled", true);
            if (!enabled) {
                ScheduledTaskStore.cancel(getContext(), id);
                ScheduledTaskStore.remove(getContext(), id);
                call.resolve();
                return;
            }
            if (!canScheduleExactAlarms()) {
                call.reject("EXACT_ALARM_PERMISSION_REQUIRED");
                return;
            }
            Long triggerAt = call.getLong("triggerAt", Long.valueOf(0));
            long trigger = triggerAt == null ? 0 : triggerAt;
            if (trigger <= System.currentTimeMillis()) {
                call.reject("TRIGGER_TIME_PAST");
                return;
            }
            JSONObject task = new JSONObject();
            task.put("id", id);
            task.put("title", call.getString("title", "定时任务"));
            task.put("prompt", call.getString("prompt", ""));
            task.put("category", call.getString("category", "未分类"));
            task.put("date", call.getString("date", ""));
            task.put("time", call.getString("time", "09:00"));
            task.put("repeat", call.getString("repeat", "once"));
            task.put("enabled", true);
            task.put("triggerAt", trigger);
            ScheduledTaskStore.put(getContext(), task);
            ScheduledTaskStore.schedule(getContext(), task, trigger);
            call.resolve();
        } catch (Exception error) {
            if (!canScheduleExactAlarms()) {
                call.reject("EXACT_ALARM_PERMISSION_REQUIRED");
            } else {
                call.reject(error.getMessage() == null ? "Cannot schedule task" : error.getMessage());
            }
        }
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        String id = call.getString("id", "");
        ScheduledTaskStore.cancel(getContext(), id);
        ScheduledTaskStore.remove(getContext(), id);
        call.resolve();
    }

    @PluginMethod
    public void getPendingTask(PluginCall call) {
        JSONObject task = pendingTask;
        pendingTask = null;
        try {
            call.resolve(task == null ? new JSObject() : new JSObject(task.toString()));
        } catch (JSONException error) {
            call.reject("Cannot read pending task");
        }
    }

    @PluginMethod
    public void notificationsEnabled(PluginCall call) {
        JSObject result = new JSObject();
        result.put("enabled", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        call.resolve(result);
    }
}
