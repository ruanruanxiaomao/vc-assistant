package com.vcassistant;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "BackgroundRun")
public class BackgroundRunPlugin extends Plugin {
    private static int activeRuns = 0;

    @PluginMethod
    public void start(PluginCall call) {
        synchronized (BackgroundRunPlugin.class) {
            activeRuns += 1;
        }
        Intent intent = new Intent(getContext(), AgentRunService.class)
            .setAction(AgentRunService.ACTION_START)
            .putExtra(AgentRunService.EXTRA_TITLE, call.getString("title", ""));
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
        } catch (Exception error) {
            synchronized (BackgroundRunPlugin.class) {
                activeRuns = Math.max(0, activeRuns - 1);
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        synchronized (BackgroundRunPlugin.class) {
            activeRuns = Math.max(0, activeRuns - 1);
            if (activeRuns > 0) {
                call.resolve();
                return;
            }
        }
        try {
            getContext().stopService(new Intent(getContext(), AgentRunService.class));
        } catch (Exception ignored) {
            // 服务已经停止时无需处理。
        }
        call.resolve();
    }

    @PluginMethod
    public void getScheduledAutoRun(PluginCall call) {
        Context context = getContext();
        JSObject result = new JSObject();
        result.put("enabled", ScheduledTaskStore.autoRunEnabled(context));
        result.put("overlay", canDrawOverlays(context));
        result.put("batteryIgnored", isIgnoringBatteryOptimizations(context));
        call.resolve(result);
    }

    @PluginMethod
    public void setScheduledAutoRun(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false);
        ScheduledTaskStore.setAutoRunEnabled(getContext(), enabled);
        call.resolve();
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        try {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception ignored) {
            openAppDetails();
        }
        call.resolve();
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        try {
            Intent intent = new Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception ignored) {
            try {
                getContext().startActivity(
                    new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                );
            } catch (Exception ignoredAgain) {
                openAppDetails();
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void openAutoStartSettings(PluginCall call) {
        // 华为/荣耀的自启动管理没有公开标准 Action，按常见页面依次尝试，失败则打开应用详情。
        String[][] candidates = {
            {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
            {"com.huawei.systemmanager", "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity"},
            {"com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"}
        };
        for (String[] candidate : candidates) {
            try {
                Intent intent = new Intent();
                intent.setClassName(candidate[0], candidate[1]);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                call.resolve();
                return;
            } catch (Exception ignored) {
                // 尝试下一个入口。
            }
        }
        openAppDetails();
        call.resolve();
    }

    private boolean canDrawOverlays(Context context) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context);
    }

    private boolean isIgnoringBatteryOptimizations(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        PowerManager manager = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        return manager != null && manager.isIgnoringBatteryOptimizations(context.getPackageName());
    }

    private void openAppDetails() {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception ignored) {
            // 系统设置不可用时保持静默。
        }
    }
}
