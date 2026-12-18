package com.vcassistant;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;

final class ScheduledTaskStore {
    private static final String PREFS = "vc-assistant-scheduled-tasks";
    private static final String TASKS = "tasks";
    private static final String CHANNEL_ID = "agent_scheduled_tasks";
    static final String ACTION_TASK = "com.vcassistant.TASK_ALARM";
    /** 仅供应用内 PendingIntent 启动不可导出的 TaskRunActivity 时使用。 */
    static final String ACTION_RUN_SCHEDULED_TASK = "com.vcassistant.RUN_SCHEDULED_TASK";

    private ScheduledTaskStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static JSONArray load(Context context) {
        try {
            return new JSONArray(prefs(context).getString(TASKS, "[]"));
        } catch (Exception ignored) {
            return new JSONArray();
        }
    }

    static void save(Context context, JSONArray tasks) {
        prefs(context).edit().putString(TASKS, tasks.toString()).apply();
    }

    static void put(Context context, JSONObject task) {
        JSONArray tasks = load(context);
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject current = tasks.optJSONObject(i);
            if (current != null && task.optString("id").equals(current.optString("id"))) {
                tasks.remove(i);
                break;
            }
        }
        tasks.put(task);
        save(context, tasks);
    }

    static JSONObject get(Context context, String id) {
        JSONArray tasks = load(context);
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.optJSONObject(i);
            if (task != null && id.equals(task.optString("id"))) {
                return task;
            }
        }
        return null;
    }

    static void remove(Context context, String id) {
        JSONArray tasks = load(context);
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject task = tasks.optJSONObject(i);
            if (task != null && id.equals(task.optString("id"))) {
                tasks.remove(i);
                break;
            }
        }
        save(context, tasks);
    }

    static PendingIntent tapIntent(Context context, JSONObject task) {
        Intent intent = taskIntent(context, task);
        return PendingIntent.getActivity(
            context,
            task.optString("id").hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    static Intent taskIntent(Context context, JSONObject task) {
        Intent intent = new Intent(context, TaskRunActivity.class);
        intent.setAction(ACTION_RUN_SCHEDULED_TASK);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        intent.putExtra("task_id", task.optString("id"));
        intent.putExtra("task_title", task.optString("title"));
        intent.putExtra("task_prompt", task.optString("prompt"));
        intent.putExtra("task_category", task.optString("category"));
        intent.putExtra("task_date", task.optString("date"));
        intent.putExtra("task_time", task.optString("time"));
        intent.putExtra("task_repeat", task.optString("repeat", "once"));
        return intent;
    }

    private static final String AUTO_RUN = "scheduled_auto_run";

    static boolean autoRunEnabled(Context context) {
        return prefs(context).getBoolean(AUTO_RUN, false);
    }

    static void setAutoRunEnabled(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(AUTO_RUN, enabled).apply();
    }

    static void schedule(Context context, JSONObject task, long triggerAt) {
        AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) return;
        PendingIntent operation = PendingIntent.getBroadcast(
            context,
            task.optString("id").hashCode(),
            new Intent(context, TaskAlarmReceiver.class).setAction(ACTION_TASK).putExtra("task_id", task.optString("id")),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, operation);
    }

    static void cancel(Context context, String id) {
        AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) return;
        PendingIntent operation = PendingIntent.getBroadcast(
            context,
            id.hashCode(),
            new Intent(context, TaskAlarmReceiver.class).setAction(ACTION_TASK).putExtra("task_id", id),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        manager.cancel(operation);
    }

    static long nextRepeatTime(JSONObject task, long now) {
        String repeat = task.optString("repeat", "once");
        String[] parts = task.optString("time", "09:00").split(":");
        int hour = parts.length > 0 ? Integer.parseInt(parts[0]) : 9;
        int minute = parts.length > 1 ? Integer.parseInt(parts[1]) : 0;
        Calendar calendar = Calendar.getInstance();
        calendar.setTimeInMillis(now);
        calendar.set(Calendar.HOUR_OF_DAY, hour);
        calendar.set(Calendar.MINUTE, minute);
        calendar.set(Calendar.SECOND, 0);
        calendar.set(Calendar.MILLISECOND, 0);
        if (calendar.getTimeInMillis() <= now) {
            calendar.add(Calendar.DAY_OF_YEAR, 1);
        }
        if ("weekdays".equals(repeat)) {
            while (calendar.get(Calendar.DAY_OF_WEEK) == Calendar.SATURDAY
                || calendar.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY) {
                calendar.add(Calendar.DAY_OF_YEAR, 1);
            }
        }
        return calendar.getTimeInMillis();
    }

    static void notifyTask(Context context, JSONObject task) {
        notifyTask(context, task, false);
    }

    static void notifyTask(Context context, JSONObject task, boolean fullScreen) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Agent 定时任务",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("到点后点击通知即可自动执行预设任务");
            context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
        String title = task.optString("title", "定时任务");
        String prompt = task.optString("prompt", "");
        PendingIntent contentIntent = tapIntent(context, task);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(prompt)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(prompt))
            .setAutoCancel(true)
            .setContentIntent(contentIntent);
        if (fullScreen) {
            // 设备锁屏/空闲时由系统直接拉起 MainActivity；解锁使用中则显示高优先级通知。
            builder.setFullScreenIntent(contentIntent, true).setPriority(NotificationCompat.PRIORITY_MAX);
        }
        try {
            NotificationManagerCompat.from(context).notify(task.optString("id").hashCode(), builder.build());
        } catch (SecurityException ignored) {
            // Android 13+ 未授予通知权限时只保留任务，不崩溃。
        }
    }

    static void cancelNotification(Context context, String id) {
        try {
            NotificationManagerCompat.from(context).cancel(id.hashCode());
        } catch (SecurityException ignored) {
            // 没有通知权限时忽略。
        }
    }
}
