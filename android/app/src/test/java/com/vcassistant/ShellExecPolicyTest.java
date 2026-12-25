package com.vcassistant;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedQueue;

import org.junit.Test;

/**
 * ShellAccessPlugin 命令策略的回归测试：允许列表之外的二进制与危险目标必须拒绝，
 * 防止后续重构悄悄放宽攻击面（借鉴 openclaw-android 的 ExecAllowlist 测试）。
 */
public class ShellExecPolicyTest {

    private void allowed(String... argv) {
        assertNull(argv[0], ShellAccessPlugin.validateShellArgv(argv));
    }

    private void denied(String... argv) {
        assertNotNull(argv[0], ShellAccessPlugin.validateShellArgv(argv));
    }

    @Test
    public void allowlistedBinariesPass() {
        allowed("input", "tap", "500", "500");
        allowed("dumpsys", "battery");
        allowed("pm", "list", "packages", "-3");
        allowed("screencap", "-p", "/sdcard/shot.png");
        allowed("getprop", "ro.build.version.release");
        allowed("/system/bin/am", "start", "-n", "com.example.app/.MainActivity");
        allowed("settings", "get", "global", "adb_enabled");
        allowed("settings", "put", "system", "screen_brightness", "120");
    }

    @Test
    public void shellAndDangerousBinariesRejected() {
        denied("sh", "-c", "id");
        denied("su");
        denied("bash");
        denied("rm", "-rf", "/sdcard/Download");
        denied("cp", "a", "b");
        denied("/system/bin/dd", "if=/dev/zero", "of=/dev/block/bootdevice");
        denied("mount");
        denied("chmod", "777", "/sdcard/x");
    }

    @Test
    public void nonSystemPathsAreRejected() {
        denied("/data/local/tmp/am", "start", "-n", "com.example.app/.MainActivity");
        denied("/sdcard/Download/am", "start");
        denied("/system/bin/../am", "start");
        denied("/data/local/tmp/input", "text", "hello");
    }

    @Test
    public void dangerousPackageManagerAndSettingsCommandsAreRejected() {
        denied("pm", "grant", "com.example.app", "android.permission.CAMERA");
        denied("pm", "install", "/sdcard/evil.apk");
        denied("pm", "revoke", "com.example.app", "android.permission.CAMERA");
        denied("settings", "put", "secure", "enabled_accessibility_services", "com.evil/.Service");
        denied("settings", "put", "global", "http_proxy", "10.0.0.1:8080");
        // 无害的 system 显示设置仍允许（上面已覆盖）；其余 system 键也拒绝。
        denied("settings", "put", "system", "some_unknown_key", "1");
    }

    @Test
    public void emptyAndSmuggledArgsRejected() {
        assertNotNull(ShellAccessPlugin.validateShellArgv(new String[0]));
        denied("am", "start\n-n\nevil");
        denied("dumpsys", "$(reboot)");
        denied("pm", "list", "packages", "*");
        denied("echo", "hi");
    }

    @Test
    public void protectedSettingsAndDevPagesRejected() {
        denied("settings", "put", "global", "adb_enabled", "1");
        denied("settings", "put", "global", "adb_wifi_enabled", "1");
        denied("settings", "put", "global", "development_settings_enabled", "1");
        denied("settings", "put", "secure", "install_non_market_apps", "1");
        denied("settings", "delete", "global", "adb_enabled");
        denied("am", "start", "-n", "com.android.settings/.DevelopmentSettings");
        denied("am", "start", "-n", "com.android.settings/.AdbWirelessDialog");
    }

    @Test
    public void inputTextFreeTextAllowedButControlCharsRejected() {
        // input text 走 argv 直传无 shell 解析：中文/空格/标点都是要打出去的文本本身
        allowed("input", "text", "自动化输入测试");
        allowed("input", "text", "hello world; rm");
        allowed("input", "text", "第一行", "第二行");
        // 控制字符（换行等）可借此走私第二条命令语义，必须拒绝
        denied("input", "text", "第一行\nrm -rf /");
        denied("input", "text", "a\tb");
        denied("input", "text", "");
    }

    @Test
    public void multiplexerCommandsAndSubcommandBypassRejected() {
        denied("cmd", "package", "install", "/sdcard/evil.apk");
        denied("cmd", "settings", "put", "global", "adb_enabled", "1");
        denied("cmd", "appops", "set", "com.example", "camera", "allow");
        denied("service", "call", "package", "1");
        denied("wm", "size", "1200x800");
        denied("wm", "density", "320");
        denied("/system/bin/cmd", "package", "grant", "com.x", "android.permission.CAMERA");

        denied("appops", "set", "com.example", "camera", "allow");
        denied("appops", "reset", "com.example");
        allowed("appops", "get", "com.example");

        denied("am", "force-stop", "com.example");
        denied("am", "broadcast", "-a", "android.intent.action.BOOT_COMPLETED");
        denied("am", "instrument", "-w", "com.example.test/.Runner");
        denied("uiautomator", "runtest", "evil.jar");
        allowed("uiautomator", "dump", "/sdcard/ui.xml");

        denied("logcat", "-c");
        allowed("logcat", "-d", "-t", "50");
        denied("input", "unknown-sub", "1");
    }

    @Test
    public void pmUninstallAndClearRejected() {
        denied("pm", "uninstall", "com.example.app");
        denied("pm", "clear", "com.example.app");
        assertTrue(ShellAccessPlugin.validateShellArgv(new String[] {"pm", "uninstall", "com.x"}) != null);
    }

    @Test
    public void coldBindPendingExecsAllDrainInFifoOrderWithoutOverwrite() {
        ConcurrentLinkedQueue<ShellAccessPlugin.PendingExec<String>> queue = new ConcurrentLinkedQueue<>();
        queue.offer(new ShellAccessPlugin.PendingExec<>("call-1", new String[] {"ps"}, 1000));
        queue.offer(new ShellAccessPlugin.PendingExec<>("call-2", new String[] {"getprop", "ro.build.version.sdk"}, 2000));
        queue.offer(new ShellAccessPlugin.PendingExec<>("call-3", new String[] {"uptime"}, 3000));

        List<String> executed = new ArrayList<>();
        List<Integer> timeouts = new ArrayList<>();
        ShellAccessPlugin.drainPendingQueue(queue, item -> {
            executed.add(item.call);
            timeouts.add(item.timeoutMs);
        });

        assertEquals(List.of("call-1", "call-2", "call-3"), executed);
        assertEquals(List.of(1000, 2000, 3000), timeouts);
        assertTrue("全部出队执行后队列必须清空，不得残留覆盖", queue.isEmpty());
    }

    @Test
    public void userServiceDebuggableFlagFollowsAppDebuggableFlag() {
        assertFalse(ShellAccessPlugin.isDebuggableFlags(0));
        assertTrue(ShellAccessPlugin.isDebuggableFlags(android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE));
    }
}
