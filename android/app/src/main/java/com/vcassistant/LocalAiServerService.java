package com.vcassistant;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import java.io.IOException;

/**
 * 让本机 AI 连接器在后台存活：前台服务 + 常驻通知。
 * 与 NanoHTTPD 的配合见 {@link LocalAiServer}。
 */
public class LocalAiServerService extends Service {
    private static final String TAG = "LocalAiServerService";
    private static final String CHANNEL_ID = "ky_connector";
    private static final int NOTIFICATION_ID = 18343;
    private static LocalAiServer server;
    private static WorkspacePreviewServer previewServer;

    /** 进程内单例，插件与服务共享同一个监听实例。 */
    public static synchronized LocalAiServer ensureServer() {
        if (server == null) {
            LocalAiServer instance = new LocalAiServer();
            try {
                instance.start(fi.iki.elonen.NanoHTTPD.SOCKET_READ_TIMEOUT, false);
                server = instance;
                Log.i(TAG, "local ai server listening on 127.0.0.1:" + LocalAiServer.PORT);
            } catch (IOException error) {
                Log.e(TAG, "failed to start local ai server", error);
            }
        }
        ensurePreviewServer();
        return server;
    }

    /** 预览服务独立端口：与工具接口不同源，避免 AI 生成的页面直接调用 /mcp。 */
    private static synchronized void ensurePreviewServer() {
        if (previewServer != null) {
            return;
        }
        WorkspacePreviewServer instance = new WorkspacePreviewServer();
        try {
            instance.start(fi.iki.elonen.NanoHTTPD.SOCKET_READ_TIMEOUT, false);
            previewServer = instance;
            Log.i(TAG, "workspace preview listening on 127.0.0.1:" + WorkspacePreviewServer.PORT);
        } catch (IOException error) {
            Log.e(TAG, "failed to start workspace preview server", error);
        }
    }

    public static synchronized boolean isRunning() {
        return server != null && server.isAlive();
    }

    public static void start(Context context) {
        Context app = context.getApplicationContext();
        Intent intent = new Intent(app, LocalAiServerService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            app.startForegroundService(intent);
        } else {
            app.startService(intent);
        }
    }

    public static void stop(Context context) {
        context.getApplicationContext().stopService(new Intent(context, LocalAiServerService.class));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        LocalAiServer.attachContext(this);
        ensureServer();
        createChannel();
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("AI 连接器运行中")
                .setContentText("其它学习应用可以通过本机接口调用当前模型")
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
        startForeground(NOTIFICATION_ID, notification);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        ensureServer();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        synchronized (LocalAiServerService.class) {
            if (server != null) {
                server.stop();
                server = null;
            }
            if (previewServer != null) {
                previewServer.stop();
                previewServer = null;
            }
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) {
            return;
        }
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "AI 连接器",
                NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("保持本机 AI 连接器在后台可用");
        manager.createNotificationChannel(channel);
    }
}
