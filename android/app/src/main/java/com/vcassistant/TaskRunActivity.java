package com.vcassistant;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/**
 * 仅由应用内 PendingIntent 启动的不可导出中转页。
 * 定时任务参数只在这里进入 pendingTask，导出的 MainActivity 不再信任外部 Intent 中的任务 Extra。
 */
public class TaskRunActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        deliverAndLaunch(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        deliverAndLaunch(intent);
    }

    private void deliverAndLaunch(Intent intent) {
        if (intent != null && ScheduledTaskStore.ACTION_RUN_SCHEDULED_TASK.equals(intent.getAction())) {
            TaskSchedulerPlugin.captureIntent(intent);
            String taskId = intent.getStringExtra("task_id");
            if (taskId != null) {
                ScheduledTaskStore.cancelNotification(this, taskId);
            }
        }
        Intent main = new Intent(this, MainActivity.class);
        main.setAction(Intent.ACTION_MAIN);
        main.addCategory(Intent.CATEGORY_LAUNCHER);
        main.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(main);
        finish();
    }
}
