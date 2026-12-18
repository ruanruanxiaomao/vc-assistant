package com.vcassistant;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;

/**
 * AI 任务执行期间的前台服务。
 * 作用：把进程标记为前台，避免用户按 Home/切换应用后 WebView 被系统冻结或回收；
 * 同时持有一个有限时长的 PARTIAL_WAKE_LOCK，保证流式响应能继续处理。
 */
public class AgentRunService extends Service {
    static final String ACTION_START = "com.vcassistant.AGENT_RUN_START";
    static final String ACTION_STOP = "com.vcassistant.AGENT_RUN_STOP";
    static final String EXTRA_TITLE = "title";
    private static final String CHANNEL_ID = "agent_background_run";
    private static final int NOTIFICATION_ID = 4301;
    private static final long WAKE_LOCK_TIMEOUT_MS = 30 * 60 * 1000L;

    private PowerManager.WakeLock wakeLock;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            releaseWakeLock();
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        startForeground(NOTIFICATION_ID, buildNotification(
            intent == null ? null : intent.getStringExtra(EXTRA_TITLE)
        ));
        acquireWakeLock();
        return START_NOT_STICKY;
    }

    private Notification buildNotification(String title) {
        createChannel();
        Intent open = new Intent(this, MainActivity.class);
        open.setAction(Intent.ACTION_MAIN);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pending = PendingIntent.getActivity(
            this,
            0,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle(title == null || title.isEmpty() ? "AI 正在执行任务" : title)
            .setContentText("离开应用也会继续执行；完成后结果会保存到对话。")
            .setStyle(new NotificationCompat.BigTextStyle()
                .bigText("离开应用也会继续执行；完成后结果会保存到对话。点按返回应用可以查看进度或停止。"))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setContentIntent(pending)
            .build();
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) {
            return;
        }
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "AI 后台任务",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("AI 执行期间保持任务继续运行");
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    private void acquireWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) {
            return;
        }
        PowerManager manager = (PowerManager) getSystemService(POWER_SERVICE);
        if (manager == null) {
            return;
        }
        wakeLock = manager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "vc-assistant:agent-run");
        wakeLock.setReferenceCounted(false);
        wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS);
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) {
            wakeLock.release();
        }
        wakeLock = null;
    }

    @Override
    public void onDestroy() {
        releaseWakeLock();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
