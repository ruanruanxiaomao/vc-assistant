package com.vcassistant;

import android.content.Intent;
import android.graphics.Bitmap;
import android.provider.Settings;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

import java.io.ByteArrayOutputStream;
import java.util.List;
import java.util.Locale;

/**
 * 无障碍自动化通道。读取（快照）只要求服务已启用；改变界面的操作（点击/输入/滚动/按键/启动）
 * 在本插件层再查一遍敏感界面：命中资金/凭据信号直接以 SENSITIVE 前缀拒绝，
 * 由 JS 层转成给用户的提醒与给模型的停手指令，绝不静默失败、绝不自动完成付款类操作。
 */
@CapacitorPlugin(name = "AgentAccessibility")
public class AgentAccessibilityPlugin extends Plugin {

    static final String SENSITIVE_PREFIX = "SENSITIVE｜";
    private static final String NOT_ENABLED =
        "无障碍服务尚未启用，请到设置 → 设备与权限中打开无障碍自动化，并在系统设置里允许 VC-assistant 无障碍服务。";

    private AgentAccessibilityService service() {
        return AgentAccessibilityService.getInstance();
    }

    @PluginMethod
    public void getAutomationStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("enabled", service() != null);
        result.put("packageName", service() == null ? "" : service().getCurrentPackage());
        call.resolve(result);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        JSObject result = new JSObject();
        result.put("opened", true);
        call.resolve(result);
    }

    /** 在目标应用上方显示一行步骤提示（空文本隐藏）；失败仅意味着没有悬浮窗，不代表操作失败。 */
    @PluginMethod
    public void setOverlayText(PluginCall call) {
        AgentAccessibilityService service = service();
        if (service == null) {
            call.reject(NOT_ENABLED);
            return;
        }
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            service.hideOverlay();
        } else {
            String trimmed = text.trim();
            service.showOverlayText(trimmed.length() > 40 ? trimmed.substring(0, 40) + "…" : trimmed);
        }
        JSObject result = new JSObject();
        result.put("shown", text != null && !text.trim().isEmpty());
        call.resolve(result);
    }

    /** 读取并清除悬浮窗停止请求（30 秒内有效）。 */
    @PluginMethod
    public void consumeStopRequest(PluginCall call) {
        AgentAccessibilityService service = service();
        if (service == null) {
            call.reject(NOT_ENABLED);
            return;
        }
        JSObject result = new JSObject();
        result.put("requested", service.consumeStopRequest());
        call.resolve(result);
    }

    @PluginMethod
    public void snapshotScreen(PluginCall call) {
        AgentAccessibilityService service = service();
        if (service == null) {
            call.reject(NOT_ENABLED);
            return;
        }
        List<AgentAccessibilityService.FlatNode> nodes = service.flattenCurrent();
        if (nodes == null) {
            call.reject("当前没有可读取的界面，请先打开要操作的应用。");
            return;
        }
        JSONArray array = new JSONArray();
        for (int i = 0; i < nodes.size(); i += 1) {
            AgentAccessibilityService.FlatNode flat = nodes.get(i);
            JSObject item = new JSObject();
            item.put("index", i);
            if (!flat.text.isEmpty()) {
                item.put("text", flat.text);
            }
            if (!flat.desc.isEmpty()) {
                item.put("desc", flat.desc);
            }
            if (!flat.className.isEmpty()) {
                item.put("className", flat.className);
            }
            item.put("bounds", flat.bounds.toShortString());
            if (flat.clickable) {
                item.put("clickable", true);
            }
            if (flat.editable) {
                item.put("editable", true);
            }
            if (flat.scrollable) {
                item.put("scrollable", true);
            }
            if (flat.focused) {
                item.put("focused", true);
            }
            array.put(item);
        }
        String reason = AgentAccessibilityService.sensitiveReason(
            service.getCurrentPackage(), service.joinedTexts(nodes));
        JSObject result = new JSObject();
        result.put("packageName", service.getCurrentPackage());
        result.put("nodeCount", nodes.size());
        result.put("sensitiveScreen", reason != null);
        if (reason != null) {
            result.put("sensitiveReason", reason);
        }
        result.put("nodes", array);
        call.resolve(result);
    }

    private AgentAccessibilityService requireService(PluginCall call) {
        AgentAccessibilityService service = service();
        if (service == null) {
            call.reject(NOT_ENABLED);
        }
        return service;
    }

    /** 输入最严：敏感界面（资金/凭据关键词或银行类应用）一律不许自动输入。 */
    private boolean blockedForInput(PluginCall call) {
        AgentAccessibilityService service = requireService(call);
        if (service == null) {
            return true;
        }
        String reason = service.currentSensitiveReason();
        if (reason != null) {
            call.reject(SENSITIVE_PREFIX + reason);
            return true;
        }
        return false;
    }

    /**
     * 点击分级：身处银行/支付类应用、或点击目标本身是资金动作按钮时硬拦；
     * 普通页面里仅出现“密码”等信息行时不拦该页的正常导航点击。
     */
    private boolean blockedForTap(PluginCall call, String targetText) {
        AgentAccessibilityService service = requireService(call);
        if (service == null) {
            return true;
        }
        if (AgentAccessibilityService.isSensitivePackage(service.getCurrentPackage())) {
            call.reject(SENSITIVE_PREFIX
                + AgentAccessibilityService.sensitiveReason(service.getCurrentPackage(), null));
            return true;
        }
        if (AgentAccessibilityService.isMoneyActionText(targetText)) {
            call.reject(SENSITIVE_PREFIX
                + "「" + targetText.trim() + "」涉及资金操作，必须由用户本人点击，AI 不代为完成");
            return true;
        }
        return false;
    }

    private void resolveDone(PluginCall call, boolean ok, String failMessage) {
        if (ok) {
            JSObject result = new JSObject();
            result.put("done", true);
            call.resolve(result);
        } else {
            call.reject(failMessage);
        }
    }

    @PluginMethod
    public void tapNode(PluginCall call) {
        int index = call.getInt("index", -1);
        String expected = call.getString("expectedText", "");
        AgentAccessibilityService service = service();
        String targetText = expected != null && !expected.isEmpty() && service != null
            ? expected
            : service != null ? service.peekNodeTextAt(index) : null;
        if (blockedForTap(call, targetText)) {
            return;
        }
        boolean ok = service().tapNodeAt(index, expected);
        resolveDone(call, ok, "点击失败：界面可能已变化或节点不可点（索引 " + index + "），请重新获取快照。");
    }

    @PluginMethod
    public void tapText(PluginCall call) {
        String text = call.getString("text", "");
        if (blockedForTap(call, text)) {
            return;
        }
        if (text.isEmpty()) {
            call.reject("缺少要点击的文字");
            return;
        }
        boolean ok = service().tapText(text);
        resolveDone(call, ok, "未找到包含「" + text + "」的可点击元素，请先获取界面快照确认准确文字。");
    }

    @PluginMethod
    public void inputText(PluginCall call) {
        if (blockedForInput(call)) {
            return;
        }
        int index = call.getInt("index", -1);
        String text = call.getString("text", "");
        String expected = call.getString("expectedText", "");
        boolean ok = service().inputTextAt(index, text, expected);
        resolveDone(call, ok, "输入失败：目标不是可编辑输入框或界面已变化，请重新获取快照确认。");
    }

    @PluginMethod
    public void scrollNode(PluginCall call) {
        if (requireService(call) == null) {
            return;
        }
        int index = call.getInt("index", -1);
        boolean forward = Boolean.TRUE.equals(call.getBoolean("forward"));
        String expected = call.getString("expectedText", "");
        boolean ok = service().scrollNodeAt(index, forward, expected);
        resolveDone(call, ok, "滚动失败：该元素不可滚动或界面已变化，请重新获取快照。");
    }

    @PluginMethod
    public void pressKey(PluginCall call) {
        if (requireService(call) == null) {
            return;
        }
        String key = call.getString("key", "");
        boolean ok = service().pressKey(key);
        resolveDone(call, ok, "按键失败：" + key);
    }

    /** 截图给视觉模型：默认在图上绘制 0..1000 归一化坐标网格，模型按网格标签报坐标。 */
    @PluginMethod
    public void captureScreenshotImage(PluginCall call) {
        AgentAccessibilityService service = service();
        if (service == null) {
            call.reject(NOT_ENABLED);
            return;
        }
        boolean grid = !Boolean.FALSE.equals(call.getBoolean("grid", true));
        service.captureScreenshot(bitmap -> {
            Bitmap image = grid ? AgentAccessibilityService.drawCoordinateGrid(bitmap) : bitmap;
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            image.compress(Bitmap.CompressFormat.JPEG, 82, output);
            JSObject result = new JSObject();
            result.put("imageDataUrl",
                "data:image/jpeg;base64," + Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP));
            result.put("width", image.getWidth());
            result.put("height", image.getHeight());
            result.put("packageName", service.getCurrentPackage());
            String reason = service.currentSensitiveReason();
            result.put("sensitiveScreen", reason != null);
            if (reason != null) {
                result.put("sensitiveReason", reason);
            }
            call.resolve(result);
        }, error -> call.reject(error));
    }

    /**
     * 坐标点击（无节点页面的兜底通道）：坐标是 0..1000 归一化值，只能来自最近一次 see_screen 的网格截图。
     * 门控比节点点击更严：银行类应用整包拦截，界面关键词扫描命中敏感信号也拦截——坐标点无法像节点那样核对目标文字。
     */
    @PluginMethod
    public void tapCoordinates(PluginCall call) {
        AgentAccessibilityService service = service();
        if (service == null) {
            call.reject(NOT_ENABLED);
            return;
        }
        int x = call.getInt("x", -1);
        int y = call.getInt("y", -1);
        if (!AgentAccessibilityService.isValidNormalized(x)
            || !AgentAccessibilityService.isValidNormalized(y)) {
            call.reject("坐标越界：x/y 必须是 0..1000 的归一化坐标（来自 see_screen 网格截图的标签），收到 x=" + x + " y=" + y + "，请重新看图读坐标。");
            return;
        }
        if (blockedForTap(call, null)) {
            return;
        }
        String reason = service.currentSensitiveReason();
        if (reason != null) {
            call.reject(SENSITIVE_PREFIX + reason);
            return;
        }
        boolean ok = service.tapAtNormalized(x, y);
        resolveDone(call, ok, "坐标点击失败：坐标可能落在屏幕边缘禁区或图已过期，请重新用 see_screen 截图确认坐标。");
    }

    /** 坐标滑动：滚动离开当前界面始终允许，不做关键词拦截。 */
    @PluginMethod
    public void swipeCoordinates(PluginCall call) {
        AgentAccessibilityService service = service();
        if (service == null) {
            call.reject(NOT_ENABLED);
            return;
        }
        int x1 = call.getInt("x1", -1);
        int y1 = call.getInt("y1", -1);
        int x2 = call.getInt("x2", -1);
        int y2 = call.getInt("y2", -1);
        if (!AgentAccessibilityService.isValidNormalized(x1)
            || !AgentAccessibilityService.isValidNormalized(y1)
            || !AgentAccessibilityService.isValidNormalized(x2)
            || !AgentAccessibilityService.isValidNormalized(y2)) {
            call.reject("坐标越界：x1/y1/x2/y2 必须是 0..1000 的归一化坐标，请重新看图读坐标。");
            return;
        }
        boolean ok = service.swipeAtNormalized(x1, y1, x2, y2);
        resolveDone(call, ok, "坐标滑动失败：起点或终点可能落在屏幕边缘禁区，请重新用 see_screen 截图确认坐标。");
    }

    /** 向当前已聚焦的输入框写文字（坐标点开输入框后的配套输入通道）；敏感界面与节点输入同样拦截。 */
    @PluginMethod
    public void inputFocusedText(PluginCall call) {
        if (blockedForInput(call)) {
            return;
        }
        String text = call.getString("text", "");
        boolean ok = service().inputTextFocused(text);
        resolveDone(call, ok, "聚焦输入失败：当前没有可定位的已聚焦输入框（先点开输入框等键盘弹起后再试）。");
    }

    /** 把文本放入系统剪贴板（无节点页面的中文输入通道：写入后由上层发 KEYCODE_PASTE 粘贴键）。 */
    @PluginMethod
    public void setClipboardText(PluginCall call) {
        AgentAccessibilityService service = service();
        if (service == null) {
            call.reject(NOT_ENABLED);
            return;
        }
        String text = call.getString("text", "");
        boolean ok = service.setClipboardText(text);
        resolveDone(call, ok, "写入剪贴板失败：系统拒绝了后台写入（可改用节点输入）。");
    }

    /** 恢复调用 setClipboardText 之前保存的剪贴板内容（读不到原文时清空）。 */
    @PluginMethod
    public void restoreClipboardText(PluginCall call) {
        AgentAccessibilityService service = service();
        if (service == null) {
            call.reject(NOT_ENABLED);
            return;
        }
        boolean ok = service.restoreClipboardText();
        resolveDone(call, ok, "恢复剪贴板失败。");
    }

    @PluginMethod
    public void launchApp(PluginCall call) {
        AgentAccessibilityService service = service();
        if (service == null) {
            call.reject(NOT_ENABLED);
            return;
        }
        String packageName = call.getString("packageName", "");
        if (packageName.isEmpty()) {
            call.reject("缺少应用包名");
            return;
        }
        boolean ok = service.launchApp(packageName);
        if (!ok) {
            call.reject("找不到可启动的应用界面：" + packageName);
            return;
        }
        JSObject result = new JSObject();
        result.put("done", true);
        result.put("packageName", packageName);
        Intent launchIntent = getContext().getPackageManager().getLaunchIntentForPackage(packageName);
        if (launchIntent != null && launchIntent.getComponent() != null) {
            result.put("component", launchIntent.getComponent().flattenToShortString());
        }
        // 银行/支付类应用允许“带到界面”，但必须提醒用户接手，AI 不得继续自动操作
        result.put("sensitiveTarget", AgentAccessibilityService.isSensitivePackage(packageName));
        call.resolve(result);
    }
}
