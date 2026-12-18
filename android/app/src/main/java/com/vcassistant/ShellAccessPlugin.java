package com.vcassistant;

import android.content.ComponentName;
import android.content.ServiceConnection;
import android.content.pm.PackageManager;
import android.os.IBinder;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

import rikka.shizuku.Shizuku;

/**
 * Shizuku 系统命令通道：状态查询、授权申请与命令执行。
 * 执行前必须过 {@link #validateShellArgv} 策略校验（借鉴 openclaw-android 的 ExecAllowlist：
 * argv 白名单 + 危险目标硬拒 + 参数字符集检查），具体执行在 shell UID 的 UserService 进程里。
 */
@CapacitorPlugin(name = "ShellAccess")
public class ShellAccessPlugin extends Plugin {

    private static final int PERMISSION_REQUEST_CODE = 1001;
    private static final int SERVICE_VERSION = 1;
    private static final int DEFAULT_TIMEOUT_MS = 15_000;
    private static final int MIN_TIMEOUT_MS = 1_000;
    private static final int MAX_TIMEOUT_MS = 60_000;

    private static final Pattern SAFE_ARG = Pattern.compile("[A-Za-z0-9_@%+=:,./-]+");
    private static final Set<String> ALLOWED_BINARIES = new HashSet<>(Arrays.asList(
        "am", "pm", "dumpsys", "cmd", "appops", "settings", "getprop", "ps",
        "input", "screencap", "wm", "uiautomator", "logcat", "service"));
    private static final Set<String> PROTECTED_SETTINGS_KEYS = new HashSet<>(Arrays.asList(
        "adb_enabled", "adb_wifi_enabled", "development_settings_enabled", "install_non_market_apps",
        "enabled_accessibility_services", "accessibility_enabled", "enabled_notification_listeners",
        "default_input_method", "http_proxy", "global_http_proxy_host", "global_http_proxy_port",
        "private_dns_mode", "private_dns_specifier", "verifier_verify_adb_installs"));
    /** settings put/delete 仅允许少量无害的 system 显示设置，禁止写入 secure/global。 */
    private static final Set<String> ALLOWED_SETTINGS_WRITE_KEYS = new HashSet<>(Arrays.asList(
        "screen_brightness", "screen_brightness_mode", "screen_off_timeout", "accelerometer_rotation"));
    /** pm 只允许只读查询子命令；安装、授权、卸载、启用/停用等一律拒绝。 */
    private static final Set<String> ALLOWED_PM_SUBCOMMANDS = new HashSet<>(Arrays.asList(
        "list", "path", "dump", "get-install-location", "get-max-users", "resolve-activity",
        "query-activities", "query-services", "query-receivers", "query-providers",
        "has-feature", "get-module-info", "version"));

    private IShellService shellService;
    private PluginCall pendingPermissionCall;
    private PluginCall pendingExecCall;
    private String[] pendingArgv;
    private int pendingTimeoutMs;
    private boolean permissionListenerRegistered;

    private final Shizuku.UserServiceArgs serviceArgs = new Shizuku.UserServiceArgs(
        new ComponentName("com.vcassistant", ShellUserService.class.getName()))
        .daemon(false)
        .processNameSuffix("shell")
        .debuggable(true)
        .version(SERVICE_VERSION);

    private final ServiceConnection serviceConnection = new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName name, IBinder binder) {
            shellService = IShellService.Stub.asInterface(binder);
            PluginCall call = pendingExecCall;
            String[] argv = pendingArgv;
            int timeoutMs = pendingTimeoutMs;
            pendingExecCall = null;
            pendingArgv = null;
            if (call != null && argv != null) {
                runExec(call, argv, timeoutMs);
            }
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            shellService = null;
        }
    };

    private final Shizuku.OnRequestPermissionResultListener permissionListener = (requestCode, grantResult) -> {
        if (requestCode != PERMISSION_REQUEST_CODE || pendingPermissionCall == null) {
            return;
        }
        PluginCall call = pendingPermissionCall;
        pendingPermissionCall = null;
        JSObject result = new JSObject();
        result.put("granted", grantResult == PackageManager.PERMISSION_GRANTED);
        call.resolve(result);
    };

    private boolean binderAlive() {
        try {
            return !Shizuku.isPreV11() && Shizuku.pingBinder();
        } catch (Throwable error) {
            return false;
        }
    }

    @PluginMethod
    public void getShellStatus(PluginCall call) {
        boolean alive = binderAlive();
        JSObject result = new JSObject();
        result.put("available", alive);
        result.put("granted", alive && Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void requestShellPermission(PluginCall call) {
        if (!binderAlive()) {
            call.reject("Shizuku 未运行，请先在 Shizuku 应用里启动服务（平板重启后需要重新启动）。");
            return;
        }
        if (Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        pendingPermissionCall = call;
        if (!permissionListenerRegistered) {
            Shizuku.addRequestPermissionResultListener(permissionListener);
            permissionListenerRegistered = true;
        }
        Shizuku.requestPermission(PERMISSION_REQUEST_CODE);
    }

    @PluginMethod
    public void execShell(PluginCall call) {
        String[] argv;
        try {
            JSONArray array = call.getArray("argv");
            if (array == null) {
                call.reject("缺少命令参数");
                return;
            }
            argv = new String[array.length()];
            for (int i = 0; i < array.length(); i += 1) {
                argv[i] = array.getString(i);
            }
        } catch (JSONException error) {
            call.reject("命令参数无效");
            return;
        }
        String denied = validateShellArgv(argv);
        if (denied != null) {
            call.reject(denied);
            return;
        }
        if (!binderAlive()) {
            call.reject("Shizuku 未运行，请先在 Shizuku 应用里启动服务（平板重启后需要重新启动）。");
            return;
        }
        if (Shizuku.checkSelfPermission() != PackageManager.PERMISSION_GRANTED) {
            call.reject("尚未获得 Shizuku 授权，请到设置 → 设备与权限中授权系统命令。");
            return;
        }
        int timeoutMs = Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS,
            call.getInt("timeoutMs", DEFAULT_TIMEOUT_MS)));
        if (shellService != null) {
            runExec(call, argv, timeoutMs);
            return;
        }
        pendingExecCall = call;
        pendingArgv = argv;
        pendingTimeoutMs = timeoutMs;
        try {
            Shizuku.bindUserService(serviceArgs, serviceConnection);
        } catch (Throwable error) {
            pendingExecCall = null;
            pendingArgv = null;
            call.reject("无法连接 Shizuku 服务，请确认 Shizuku 正在运行后再试。");
        }
    }

    private void runExec(PluginCall call, String[] argv, int timeoutMs) {
        new Thread(() -> {
            try {
                String json = shellService.exec(argv, timeoutMs);
                JSONObject parsed = new JSONObject(json);
                JSObject result = new JSObject();
                result.put("exitCode", parsed.optInt("exitCode", -1));
                result.put("timedOut", parsed.optBoolean("timedOut", false));
                result.put("truncated", parsed.optBoolean("truncated", false));
                result.put("output", parsed.optString("output", ""));
                call.resolve(result);
            } catch (Exception error) {
                call.reject("命令执行失败：" + String.valueOf(error.getMessage()));
            }
        }, "shell-exec").start();
    }

    @Override
    protected void handleOnDestroy() {
        if (shellService != null) {
            try {
                Shizuku.unbindUserService(serviceArgs, serviceConnection, true);
            } catch (Throwable ignored) {
                // 服务进程随应用退出回收，解绑失败不阻断销毁
            }
            shellService = null;
        }
        super.handleOnDestroy();
    }

    /**
     * 命令策略校验（纯函数，可单测）：通过返回 null，拒绝返回中文原因。
     * 注意：这里挡的是“模型输出的命令字符串”层面的越权面；真正的执行确认在 UI 层。
     */
    static String validateShellArgv(String[] argv) {
        if (argv == null || argv.length == 0) {
            return "命令不能为空";
        }
        // 先校验可执行文件路径，再做 input text 的自由文本特例，避免伪装路径绕过白名单。
        String binary = argv[0];
        if (binary == null || binary.isEmpty() || binary.indexOf('\0') >= 0) {
            return "命令不能为空";
        }
        int slash = binary.lastIndexOf('/');
        if (slash >= 0) {
            String prefix = "/system/bin/";
            if (!binary.startsWith(prefix)) {
                return "命令只允许使用裸命令名或 /system/bin/ 下的白名单命令：" + binary;
            }
            String name = binary.substring(prefix.length());
            if (name.isEmpty() || name.indexOf('/') >= 0) {
                return "命令路径无效：" + binary;
            }
            binary = name;
        }
        if (!ALLOWED_BINARIES.contains(binary)) {
            return "命令不在允许列表内：" + binary + "（sh/su/rm/cp/mv 等请改用文件工具）";
        }
        // input text 的自由文本参数特例：执行走 argv 数组直传、没有 shell 解析，
        // 文本本身不会被解释成语法；只需排除空参数与控制字符（换行可借此走私第二条命令语义）。
        if (binary.equals("input") && argv.length >= 3 && argv[1] != null && argv[1].equals("text")) {
            for (int i = 2; i < argv.length; i += 1) {
                String arg = argv[i];
                if (arg == null || arg.isEmpty()) {
                    return "命令参数不能为空";
                }
                for (int j = 0; j < arg.length(); j += 1) {
                    char c = arg.charAt(j);
                    if (c < 0x20 || c == 0x7F) {
                        return "input text 参数包含控制字符";
                    }
                }
            }
            return null;
        }
        for (String arg : argv) {
            if (arg == null || arg.isEmpty()) {
                return "命令参数不能为空";
            }
            if (!SAFE_ARG.matcher(arg).matches()) {
                return "参数包含不允许的字符（不支持引号、管道、重定向、通配符等 shell 语法）：" + arg;
            }
        }
        if (binary.equals("settings") && argv.length > 1
            && (argv[1].equals("put") || argv[1].equals("delete"))) {
            for (int i = 2; i < argv.length; i += 1) {
                if (PROTECTED_SETTINGS_KEYS.contains(argv[i])) {
                    return "禁止修改受保护的系统设置：" + argv[i];
                }
            }
            if (argv.length < 4 || !argv[2].equals("system")
                || !ALLOWED_SETTINGS_WRITE_KEYS.contains(argv[3])) {
                return "settings put/delete 仅允许修改少量无害的 system 显示设置";
            }
        }
        if (binary.equals("pm")
            && (argv.length < 2 || !ALLOWED_PM_SUBCOMMANDS.contains(argv[1]))) {
            return "pm 只允许只读查询子命令（list/path/dump 等）";
        }
        for (String arg : argv) {
            if (arg.contains("DevelopmentSettings") || arg.contains("AdbWirelessDialog")) {
                return "禁止打开开发者选项或无线调试设置页";
            }
        }
        return null;
    }
}
