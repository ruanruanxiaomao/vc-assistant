package com.vcassistant;

import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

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
    public void pmUninstallAndClearRejected() {
        denied("pm", "uninstall", "com.example.app");
        denied("pm", "clear", "com.example.app");
        assertTrue(ShellAccessPlugin.validateShellArgv(new String[] {"pm", "uninstall", "com.x"}) != null);
    }
}
