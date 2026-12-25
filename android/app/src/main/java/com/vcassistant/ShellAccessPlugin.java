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
    /** 不放行 cmd/service/wm 等多路复用入口，避免绕过下方各原生子命令限制。 */
    private static final Set<String> ALLOWED_BINARIES = new HashSet<>(Arrays.asList(
        "am", "pm", "dumpsys", "appops", "settings", "getprop", "ps",
        "input", "screencap", "uiautomator", "logcat"));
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
    private final java.util.concurrent.ConcurrentLinkedQueue<PendingExec<PluginCall>> pendingExecs =
        new java.util.concurrent.ConcurrentLinkedQueue<>();
    private final java.util.concurrent.atomic.AtomicBoolean bindingUserService =
        new java.util.concurrent.atomic.AtomicBoolean(false);
    private boolean permissionListenerRegistered;
    private Shizuku.UserServiceArgs cachedServiceArgs;

    /** 仅 debug 构建的 App 允许调试其 Shizuku 用户服务进程，release 包不暴露调试口。 */
    static boolean isDebuggableFlags(int flags) {
        return (flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    private Shizuku.UserServiceArgs serviceArgs() {
        if (cachedServiceArgs == null) {
            int flags = getContext().getApplicationInfo().flags;
            cachedServiceArgs = new Shizuku.UserServiceArgs(
                new ComponentName("com.vcassistant", ShellUserService.class.getName()))
                .daemon(false)
                .processNameSuffix("shell")
                .debuggable(isDebuggableFlags(flags))
                .version(SERVICE_VERSION);
        }
        return cachedServiceArgs;
    }

    static final class PendingExec<T> {
        final T call;
        final String[] argv;
        final int timeoutMs;

        PendingExec(T call, String[] argv, int timeoutMs) {
            this.call = call;
            this.argv = argv;
            this.timeoutMs = timeoutMs;
        }
    }

    /** 按入队顺序取空队列并逐条交给 runner，保证冷绑定期间排队的调用一个不落。 */
    static <T> void drainPendingQueue(java.util.Queue<PendingExec<T>> queue,
                                      java.util.function.Consumer<PendingExec<T>> runner) {
        PendingExec<T> item;
        while ((item = queue.poll()) != null) {
            runner.accept(item);
        }
    }

    private final ServiceConnection serviceConnection = new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName name, IBinder binder) {
            shellService = IShellService.Stub.asInterface(binder);
            bindingUserService.set(false);
            new Thread(() -> drainPendingQueue(pendingExecs,
                item -> executeCall(item.call, item.argv, item.timeoutMs)), "shell-exec-drain").start();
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
        pendingExecs.offer(new PendingExec<>(call, argv, timeoutMs));
        if (!bindingUserService.compareAndSet(false, true)) {
            return;
        }
        try {
            Shizuku.bindUserService(serviceArgs(), serviceConnection);
        } catch (Throwable error) {
            bindingUserService.set(false);
            drainPendingQueue(pendingExecs,
                item -> item.call.reject("无法连接 Shizuku 服务，请确认 Shizuku 正在运行后再试。"));
        }
    }

    private void runExec(PluginCall call, String[] argv, int timeoutMs) {
        new Thread(() -> executeCall(call, argv, timeoutMs), "shell-exec").start();
    }

    private void executeCall(PluginCall call, String[] argv, int timeoutMs) {
        IShellService service = shellService;
        if (service == null) {
            call.reject("命令执行失败：Shizuku 服务尚未连接或已断开。");
            return;
        }
        try {
            String json = service.exec(argv, timeoutMs);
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
    }

    @Override
    protected void handleOnDestroy() {
        bindingUserService.set(false);
        drainPendingQueue(pendingExecs, item -> item.call.reject("Shell 插件已销毁。"));
        if (cachedServiceArgs != null) {
            try {
                Shizuku.unbindUserService(cachedServiceArgs, serviceConnection, true);
            } catch (Throwable ignored) {
                // 服务进程随应用退出回收，解绑失败不阻断销毁
            }
        }
        shellService = null;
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
        String subDenied = validateSubcommands(binary, argv);
        if (subDenied != null) {
            return subDenied;
        }
        for (String arg : argv) {
            if (arg.contains("DevelopmentSettings") || arg.contains("AdbWirelessDialog")) {
                return "禁止打开开发者选项或无线调试设置页";
            }
        }
        return null;
    }

    /** 「命令 + 子命令」白名单：写操作默认拒绝，仅放行明确需要的只读查询或单个子命令。 */
    private static String validateSubcommands(String binary, String[] argv) {
        if (binary.equals("settings")) {
            if (argv.length < 2) {
                return "settings 缺少子命令";
            }
            if (!argv[1].equals("put") && !argv[1].equals("delete")) {
                return "get".equals(argv[1]) || "list".equals(argv[1]) ? null : "settings 仅允许 get/list 或受限 put/delete";
            }
            for (int i = 2; i < argv.length; i += 1) {
                if (PROTECTED_SETTINGS_KEYS.contains(argv[i])) {
                    return "禁止修改受保护的系统设置：" + argv[i];
                }
            }
            return argv.length >= 4 && argv[2].equals("system") && ALLOWED_SETTINGS_WRITE_KEYS.contains(argv[3])
                ? null : "settings put/delete 仅允许修改少量无害的 system 显示设置";
        }
        if (binary.equals("logcat")) {
            for (String arg : argv) {
                if ("-c".equals(arg) || "--clear".equals(arg)) {
                    return "logcat 不允许清空日志";
                }
            }
            return null;
        }
        String allowed;
        if (binary.equals("pm")) allowed = "pm";
        else if (binary.equals("am")) allowed = "am";
        else if (binary.equals("appops")) allowed = "appops";
        else if (binary.equals("input")) allowed = "input";
        else if (binary.equals("uiautomator")) allowed = "uiautomator";
        else return null;
        return isSubcommandAllowed(allowed, argv.length < 2 ? "" : argv[1])
            ? null : allowed + " 子命令不在允许列表内：" + (argv.length < 2 ? "(空)" : argv[1]);
    }

    private static boolean isSubcommandAllowed(String binary, String sub) {
        switch (binary) {
            case "pm": return ALLOWED_PM_SUBCOMMANDS.contains(sub);
            case "am": return "start".equals(sub);
            case "appops": return "get".equals(sub) || "query-op".equals(sub);
            case "input": return "text".equals(sub) || "tap".equals(sub) || "swipe".equals(sub)
                || "keyevent".equals(sub) || "scroll".equals(sub);
            case "uiautomator": return "dump".equals(sub);
            default: return false;
        }
    }
}
