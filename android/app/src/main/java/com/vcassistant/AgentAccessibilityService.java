package com.vcassistant;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.graphics.Path;
import android.graphics.Rect;
import android.hardware.HardwareBuffer;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Display;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;

import java.util.function.Consumer;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 无障碍服务：读取当前界面、点击/输入/滚动/按键/启动应用。
 * 敏感界面（银行支付类应用，或界面文本含转账/密码/验证码等关键词）由上层拒绝对界面做自动操作，
 * 但读取快照仍允许，以便 AI 把用户带到操作界面后停手交还用户本人操作。
 */
public class AgentAccessibilityService extends AccessibilityService {

    static final int MAX_NODES = 250;

    private static final String[] SENSITIVE_KEYWORDS = {
        "转账", "汇款", "付款", "支付密码", "输入密码", "密码", "验证码", "银行卡", "卡号", "cvv",
        "余额", "理财", "申购", "赎回", "还款", "立即支付",
    };

    /** 点击目标本身是资金动作按钮时才硬拦点击；普通页面里提到“密码”的信息行不拦的正常导航。 */
    private static final String[] MONEY_ACTION_WORDS = {"转账", "汇款", "付款", "支付", "还款", "购买"};

    static boolean isMoneyActionText(String text) {
        if (text == null || text.isEmpty()) {
            return false;
        }
        String lower = text.toLowerCase(Locale.ROOT);
        for (String word : MONEY_ACTION_WORDS) {
            if (lower.contains(word)) {
                return true;
            }
        }
        return false;
    }

    private static volatile AgentAccessibilityService instance;
    private volatile String lastPackage = "";

    private WindowManager overlayWindowManager;
    private View overlayView;
    private TextView overlayTextView;
    private final Handler overlayHandler = new Handler(Looper.getMainLooper());
    private final Runnable hideOverlayRunnable = this::hideOverlay;
    private final AtomicBoolean stopRequested = new AtomicBoolean(false);
    private final AtomicLong stopAtMs = new AtomicLong(0);

    /** 停止请求只在 30 秒内有效，避免上一个任务的停止误停下一个任务的第一步。 */
    static boolean isFreshStop(boolean requested, long atMs, long nowMs) {
        return requested && atMs > 0 && nowMs - atMs < 30_000;
    }

    boolean consumeStopRequest() {
        boolean requested = stopRequested.getAndSet(false);
        long at = stopAtMs.getAndSet(0);
        return isFreshStop(requested, at, System.currentTimeMillis());
    }

    public static AgentAccessibilityService getInstance() {
        return instance;
    }

    public String getCurrentPackage() {
        return lastPackage;
    }

    @Override
    protected void onServiceConnected() {
        instance = this;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root != null && root.getPackageName() != null) {
            lastPackage = root.getPackageName().toString();
        }
    }

    @Override
    public boolean onUnbind(Intent intent) {
        overlayHandler.removeCallbacks(hideOverlayRunnable);
        hideOverlay();
        if (instance == this) {
            instance = null;
        }
        return super.onUnbind(intent);
    }

    /**
     * 顶部悬浮步骤提示：AI 跳到目标应用后用户仍能在这个软件的服务里看到它在做什么。
     * 用 TYPE_ACCESSIBILITY_OVERLAY（无障碍服务专属窗口类型，不需要悬浮窗权限），不抢焦点；
     * 停止按钮可触摸且任务期间常驻（任务结束才收起），JS 在下一步操作前消费该请求并停手。
     */
    void showOverlayText(String text) {
        overlayHandler.post(() -> {
            if (overlayView == null) {
                overlayWindowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
                LinearLayout row = new LinearLayout(this);
                row.setOrientation(LinearLayout.HORIZONTAL);
                row.setGravity(Gravity.CENTER_VERTICAL);
                GradientDrawable background = new GradientDrawable();
                background.setColor(0xE62C2C2C);
                background.setCornerRadius(36f);
                row.setBackground(background);
                row.setPadding(28, 10, 12, 10);
                TextView label = new TextView(this);
                label.setTextColor(0xFFFFFFFF);
                label.setTextSize(13);
                label.setPadding(0, 0, 16, 0);
                row.addView(label);
                Button stop = new Button(this);
                stop.setText("停止");
                stop.setTextColor(0xFFFFFFFF);
                stop.setTextSize(12);
                GradientDrawable stopBg = new GradientDrawable();
                stopBg.setColor(0xFFD64545);
                stopBg.setCornerRadius(24f);
                stop.setBackground(stopBg);
                stop.setPadding(20, 6, 20, 6);
                stop.setOnClickListener(v -> {
                    stopRequested.set(true);
                    stopAtMs.set(System.currentTimeMillis());
                    hideOverlay();
                });
                row.addView(stop);
                WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.TRANSLUCENT);
                params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
                params.y = 48;
                try {
                    overlayWindowManager.addView(row, params);
                } catch (Exception ignored) {
                    overlayView = null;
                    overlayTextView = null;
                    return;
                }
                overlayView = row;
                overlayTextView = label;
            }
            overlayTextView.setText(text);
            overlayHandler.removeCallbacks(hideOverlayRunnable);
            // 任务期间常驻：不随步骤自动消失，任务结束由 JS 主动清除；10 分钟仅作异常残留的安全兜底。
            overlayHandler.postDelayed(hideOverlayRunnable, 10 * 60_000);
        });
    }

    void hideOverlay() {
        if (overlayView != null && overlayWindowManager != null) {
            try {
                overlayWindowManager.removeView(overlayView);
            } catch (Exception ignored) {
                // 视图可能已被系统回收，忽略清理失败
            }
            overlayView = null;
            overlayTextView = null;
        }
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED
            && event.getPackageName() != null) {
            lastPackage = event.getPackageName().toString();
        }
    }

    @Override
    public void onInterrupt() {
    }

    static boolean isSensitivePackage(String pkg) {
        if (pkg == null || pkg.isEmpty()) {
            return false;
        }
        String lower = pkg.toLowerCase(Locale.ROOT);
        // 聊天类应用（微信/QQ 等）不整包拦截：聊天页放行，钱包/支付页由界面关键词扫描与资金动作拦截兜住。
        return lower.contains("bank")
            || lower.contains("alipay")
            || lower.contains("unionpay")
            || lower.contains("icbc")
            || lower.contains(".cmb")
            || lower.contains(".ccb");
    }

    /** 敏感判定（纯函数）：返回中文原因，无敏感信号返回 null。 */
    static String sensitiveReason(String pkg, String joinedTexts) {
        if (isSensitivePackage(pkg)) {
            return "当前应用属于银行/支付类应用（" + pkg + "），资金操作必须由用户本人完成";
        }
        if (joinedTexts == null || joinedTexts.isEmpty()) {
            return null;
        }
        String lower = joinedTexts.toLowerCase(Locale.ROOT);
        for (String keyword : SENSITIVE_KEYWORDS) {
            if (lower.contains(keyword)) {
                return "当前界面包含敏感关键词「" + keyword + "」，涉及资金或凭据，已停止自动操作";
            }
        }
        return null;
    }

    /** 扁平化节点：保留文本/描述/可点击/可编辑/可滚动的节点，供快照与按索引操作共用同一顺序。 */
    static final class FlatNode {
        AccessibilityNodeInfo node;
        String text = "";
        String desc = "";
        String className = "";
        String packageName = "";
        Rect bounds = new Rect();
        boolean clickable;
        boolean editable;
        boolean scrollable;
        boolean focused;

        AccessibilityNodeInfo clickTarget() {
            AccessibilityNodeInfo current = node;
            while (current != null) {
                if (current.isClickable()) {
                    return current;
                }
                current = current.getParent();
            }
            return null;
        }
    }

    List<FlatNode> flattenCurrent() {
        AccessibilityNodeInfo root = pickRoot();
        if (root == null) {
            return null;
        }
        List<FlatNode> out = new ArrayList<>();
        flattenInto(root, 0, out);
        if (out.isEmpty()) {
            // 焦点窗口可能是冷启动中转空窗口（如微信 EmptyActivity）：回退活动窗口再读一次，避免误报空界面。
            AccessibilityNodeInfo fallback = getRootInActiveWindow();
            if (fallback != null && fallback != root) {
                List<FlatNode> alt = new ArrayList<>();
                flattenInto(fallback, 0, alt);
                if (!alt.isEmpty()) {
                    out = alt;
                    root = fallback;
                }
            }
        }
        if (root.getPackageName() != null) {
            lastPackage = root.getPackageName().toString();
        }
        return out;
    }

    /**
     * 取根窗口：优先有焦点的窗口（弹窗/对话框出现时它才是当前界面），其次活动窗口，最后回退系统默认。
     * 只用 getRootInActiveWindow 会在弹窗时读到旧页面。
     */
    private AccessibilityNodeInfo pickRoot() {
        List<android.view.accessibility.AccessibilityWindowInfo> windows = getWindows();
        android.view.accessibility.AccessibilityWindowInfo best = null;
        if (windows != null) {
            for (android.view.accessibility.AccessibilityWindowInfo window : windows) {
                if (window.isFocused()) {
                    best = window;
                    break;
                }
                if (best == null && window.isActive()) {
                    best = window;
                }
            }
        }
        if (best != null && best.getRoot() != null) {
            return best.getRoot();
        }
        return getRootInActiveWindow();
    }

    /** 按索引预读节点文本（供点击前判断是否资金动作按钮）；索引无效返回 null。 */
    String peekNodeTextAt(int index) {
        List<FlatNode> nodes = flattenCurrent();
        if (nodes == null || index < 0 || index >= nodes.size()) {
            return null;
        }
        FlatNode flat = nodes.get(index);
        return (flat.text + " " + flat.desc).trim();
    }

    private void flattenInto(AccessibilityNodeInfo node, int depth, List<FlatNode> out) {
        if (node == null || depth > 30 || out.size() >= MAX_NODES) {
            return;
        }
        String text = node.getText() == null ? "" : node.getText().toString().trim();
        String desc = node.getContentDescription() == null
            ? "" : node.getContentDescription().toString().trim();
        if (!text.isEmpty() || !desc.isEmpty() || node.isClickable() || node.isEditable() || node.isScrollable()) {
            FlatNode flat = new FlatNode();
            flat.node = node;
            flat.text = text;
            flat.desc = desc;
            CharSequence className = node.getClassName();
            flat.className = className == null ? "" : className.toString();
            CharSequence pkg = node.getPackageName();
            flat.packageName = pkg == null ? "" : pkg.toString();
            node.getBoundsInScreen(flat.bounds);
            flat.clickable = node.isClickable();
            flat.editable = node.isEditable();
            flat.scrollable = node.isScrollable();
            flat.focused = node.isFocused();
            out.add(flat);
        }
        for (int i = 0; i < node.getChildCount(); i += 1) {
            flattenInto(node.getChild(i), depth + 1, out);
            if (out.size() >= MAX_NODES) {
                return;
            }
        }
    }

    String joinedTexts(List<FlatNode> nodes) {
        StringBuilder builder = new StringBuilder();
        for (FlatNode flat : nodes) {
            builder.append(flat.text).append(' ').append(flat.desc).append('\n');
            if (builder.length() > 8000) {
                break;
            }
        }
        return builder.toString();
    }

    /** 当前界面的敏感原因；界面不可读时返回 null（由调用方按无界面处理）。 */
    String currentSensitiveReason() {
        List<FlatNode> nodes = flattenCurrent();
        if (nodes == null) {
            return null;
        }
        return sensitiveReason(lastPackage, joinedTexts(nodes));
    }

    private FlatNode resolveNode(int index, String expectedText) {
        List<FlatNode> nodes = flattenCurrent();
        if (nodes == null || index < 0 || index >= nodes.size()) {
            return null;
        }
        FlatNode flat = nodes.get(index);
        if (expectedText != null && !expectedText.isEmpty()
            && !flat.text.contains(expectedText) && !flat.desc.contains(expectedText)) {
            return null;
        }
        return flat;
    }

    boolean tapNodeAt(int index, String expectedText) {
        FlatNode flat = resolveNode(index, expectedText);
        return flat != null && clickFlat(flat);
    }

    boolean tapText(String text) {
        List<FlatNode> nodes = flattenCurrent();
        if (nodes == null) {
            return false;
        }
        String needle = text.toLowerCase(Locale.ROOT);
        for (FlatNode flat : nodes) {
            if (flat.text.toLowerCase(Locale.ROOT).contains(needle)
                || flat.desc.toLowerCase(Locale.ROOT).contains(needle)) {
                if (clickFlat(flat)) {
                    return true;
                }
            }
        }
        return false;
    }

    private boolean clickFlat(FlatNode flat) {
        Rect bounds = flat.bounds;
        float x = bounds.left + bounds.width() / 2f;
        float y = bounds.top + bounds.height() / 2f;
        // 输入框本身通常不可 CLICK：点祖先容器等于没点。真实手势点才能聚焦并弹起键盘（微信/QQ 等自研输入框同理）。
        if (flat.editable) {
            if (gestureTap(x, y)) {
                return true;
            }
            return flat.node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
        }
        if (flat.node.isClickable() && flat.node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            return true;
        }
        AccessibilityNodeInfo target = flat.clickTarget();
        if (target != null && target.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            return true;
        }
        return gestureTap(x, y);
    }

    /** 屏幕边缘是系统手势区（返回/上滑小横条），手势点击落在这里会误触系统导航，直接拒绝（借鉴 DSB 的禁区规则）。 */
    static boolean isEdgeZone(float x, float y, int width, int height) {
        return x < 24 || x > width - 24 || y < 40 || y > height - 24;
    }

    /** 归一化坐标（0..1000，与屏幕分辨率无关）→ 像素。纯函数，可单测；越界钳制。 */
    static int normalizedToPixel(int value, int size) {
        int clamped = Math.max(0, Math.min(1000, value));
        return (int) Math.round(clamped / 1000.0 * Math.max(0, size - 1));
    }

    static boolean isValidNormalized(int value) {
        return value >= 0 && value <= 1000;
    }

    /** 网格线在 size 像素上的落点（归一化 50..950 步长 50），纯函数可单测。 */
    static List<Integer> gridPixelLines(int size) {
        List<Integer> lines = new ArrayList<>();
        for (int norm = 50; norm <= 950; norm += 50) {
            lines.add(normalizedToPixel(norm, size));
        }
        return lines;
    }

    /** 在截图上绘制归一化坐标网格（mobilerun 同款做法，50 步长全标号）：模型按着网格标签读坐标，程序再精确换算回像素。 */
    static Bitmap drawCoordinateGrid(Bitmap source) {
        Bitmap copy = source.copy(Bitmap.Config.ARGB_8888, true);
        if (copy == null) {
            return source;
        }
        Canvas canvas = new Canvas(copy);
        int w = copy.getWidth();
        int h = copy.getHeight();
        Paint majorPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        majorPaint.setColor(Color.argb(215, 255, 204, 0));
        majorPaint.setStrokeWidth(Math.max(2f, w / 720f));
        Paint minorPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        minorPaint.setColor(Color.argb(120, 255, 204, 0));
        minorPaint.setStrokeWidth(Math.max(1f, w / 1440f));
        Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        textPaint.setColor(Color.argb(255, 255, 220, 60));
        textPaint.setTextSize(Math.max(16f, w / 60f));
        textPaint.setShadowLayer(4f, 2f, 2f, Color.BLACK);
        int norm = 50;
        for (int px : gridPixelLines(w)) {
            canvas.drawLine(px, 0, px, h, norm % 100 == 0 ? majorPaint : minorPaint);
            canvas.drawText(String.valueOf(norm), px + 5f, textPaint.getTextSize() + 4f, textPaint);
            norm += 50;
        }
        norm = 50;
        for (int py : gridPixelLines(h)) {
            canvas.drawLine(0, py, w, py, norm % 100 == 0 ? majorPaint : minorPaint);
            canvas.drawText(String.valueOf(norm), 5f, py - 5f, textPaint);
            norm += 50;
        }
        return copy;
    }

    boolean tapAtNormalized(int nx, int ny) {
        android.util.DisplayMetrics metrics = getResources().getDisplayMetrics();
        return gestureTap(
            normalizedToPixel(nx, metrics.widthPixels),
            normalizedToPixel(ny, metrics.heightPixels));
    }

    boolean swipeAtNormalized(int x1, int y1, int x2, int y2) {
        android.util.DisplayMetrics metrics = getResources().getDisplayMetrics();
        float fromX = normalizedToPixel(x1, metrics.widthPixels);
        float fromY = normalizedToPixel(y1, metrics.heightPixels);
        float toX = normalizedToPixel(x2, metrics.widthPixels);
        float toY = normalizedToPixel(y2, metrics.heightPixels);
        if (isEdgeZone(fromX, fromY, metrics.widthPixels, metrics.heightPixels)
            || isEdgeZone(toX, toY, metrics.widthPixels, metrics.heightPixels)) {
            return false;
        }
        Path path = new Path();
        path.moveTo(fromX, fromY);
        path.lineTo(toX, toY);
        GestureDescription gesture = new GestureDescription.Builder()
            .addStroke(new GestureDescription.StrokeDescription(path, 0, 300))
            .build();
        return dispatchGesture(gesture, null, null);
    }

    boolean gestureTap(float x, float y) {
        android.util.DisplayMetrics metrics = getResources().getDisplayMetrics();
        if (isEdgeZone(x, y, metrics.widthPixels, metrics.heightPixels)) {
            return false;
        }
        Path path = new Path();
        path.moveTo(x, y);
        path.lineTo(x, y);
        GestureDescription gesture = new GestureDescription.Builder()
            .addStroke(new GestureDescription.StrokeDescription(path, 0, 50))
            .build();
        return dispatchGesture(gesture, null, null);
    }

    /** 截取当前显示屏为位图（视觉识图用）。回调在主线程触发。 */
    void captureScreenshot(Consumer<Bitmap> onBitmap, Consumer<String> onError) {
        int displayId = Display.DEFAULT_DISPLAY;
        List<AccessibilityWindowInfo> windows = getWindows();
        if (windows != null) {
            for (AccessibilityWindowInfo window : windows) {
                if (window.isFocused()) {
                    displayId = window.getDisplayId();
                    break;
                }
            }
        }
        try {
            takeScreenshot(displayId, getMainExecutor(), new TakeScreenshotCallback() {
            @Override
            public void onSuccess(ScreenshotResult result) {
                HardwareBuffer buffer = result.getHardwareBuffer();
                try {
                    Bitmap hardware = Bitmap.wrapHardwareBuffer(buffer, result.getColorSpace());
                    if (hardware == null) {
                        onError.accept("截图失败：无法解码屏幕位图。");
                        return;
                    }
                    Bitmap copy = hardware.copy(Bitmap.Config.ARGB_8888, false);
                    if (copy == null) {
                        onError.accept("截图失败：无法复制屏幕位图。");
                        return;
                    }
                    onBitmap.accept(copy);
                } finally {
                    buffer.close();
                }
            }

            @Override
            public void onFailure(int errorCode) {
                onError.accept("截图失败（错误码 " + errorCode + "），请确认无障碍服务已启用。");
            }
            });
        } catch (Exception error) {
            onError.accept("无法启动截图，请确认系统版本支持无障碍截图且服务已启用。");
        }
    }

    boolean inputTextAt(int index, String text, String expectedText) {
        FlatNode flat = resolveNode(index, expectedText);
        if (flat == null || !flat.editable) {
            flat = findEditable(index, expectedText);
        }
        if (flat == null || !flat.editable) {
            return false;
        }
        return setTextOnNode(flat.node, text);
    }

    /**
     * 向已定位的可编辑节点写文字：先聚焦（没焦点时 SET_TEXT/粘贴都不生效），
     * SET_TEXT 失败时剪贴板粘贴兜底（只认 IME 提交与粘贴的自研输入框），用完恢复原剪贴板。
     */
    private boolean setTextOnNode(AccessibilityNodeInfo node, String text) {
        node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
        Bundle arguments = new Bundle();
        arguments.putCharSequence(
            AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        if (node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, arguments)) {
            return true;
        }
        if (!setClipboardText(text)) {
            return false;
        }
        boolean pasted = node.performAction(AccessibilityNodeInfo.ACTION_PASTE);
        restoreClipboardText();
        return pasted;
    }

    /** 写入剪贴板前保存的原剪贴板文本；后台进程通常读不到原内容（Android 10+ 限制），为 null 时恢复为清空。 */
    private volatile String savedClipboardText;

    /**
     * 把文本放进剪贴板（供无节点页面用粘贴键 KEYCODE_PASTE 打字）：不依赖节点树、不依赖按键映射表，
     * 中文原样可用。写入失败（部分 ROM 限制后台写入）返回 false，由上层如实走其他兜底。
     */
    boolean setClipboardText(String text) {
        try {
            ClipboardManager clipboard =
                (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
            if (clipboard == null) {
                return false;
            }
            ClipData current = clipboard.getPrimaryClip();
            if (current != null && current.getItemCount() > 0) {
                CharSequence previous = current.getItemAt(0).coerceToText(this);
                savedClipboardText = previous != null ? previous.toString() : null;
            } else {
                savedClipboardText = null;
            }
            clipboard.setPrimaryClip(ClipData.newPlainText("vc-agent-input", text));
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    /** 恢复写入前的剪贴板（读不到原文时清空，避免把测试文本留在用户剪贴板上）。 */
    boolean restoreClipboardText() {
        try {
            ClipboardManager clipboard =
                (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
            if (clipboard == null) {
                return false;
            }
            clipboard.setPrimaryClip(
                ClipData.newPlainText("", savedClipboardText == null ? "" : savedClipboardText));
            savedClipboardText = null;
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    /**
     * 向当前聚焦的输入框写文字（坐标点开输入框后的配套动作）：
     * 先找系统焦点的可编辑节点，找不到再在节点树里找聚焦/唯一可编辑节点。
     * 节点树完全不可见的应用返回 false，由上层走 Shizuku input 兜底或如实告知用户。
     */
    boolean inputTextFocused(String text) {
        AccessibilityNodeInfo focusedNode = null;
        try {
            focusedNode = findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        } catch (Exception ignored) {
            // 部分 ROM 上 findFocus 不可用，继续走节点树查找
        }
        if (focusedNode != null && focusedNode.isEditable()) {
            return setTextOnNode(focusedNode, text);
        }
        FlatNode flat = findEditable(-1, null);
        return flat != null && setTextOnNode(flat.node, text);
    }

    /**
     * 索引失效时的可编辑节点兜底查找（键盘弹起后窗口尺寸变化、旧索引会漂移）：
     * 先找聚焦中的可编辑节点，再找文本/描述含期望标签的，最后只有一个可编辑节点时用它。
     */
    private FlatNode findEditable(int index, String expectedText) {
        List<FlatNode> nodes = flattenCurrent();
        if (nodes == null) {
            return null;
        }
        FlatNode soleEditable = null;
        int editableCount = 0;
        for (FlatNode flat : nodes) {
            if (!flat.editable) {
                continue;
            }
            editableCount += 1;
            soleEditable = flat;
            if (flat.focused) {
                return flat;
            }
        }
        if (expectedText != null && !expectedText.isEmpty()) {
            for (FlatNode flat : nodes) {
                if (flat.editable
                    && (flat.text.contains(expectedText) || flat.desc.contains(expectedText))) {
                    return flat;
                }
            }
        }
        return editableCount == 1 ? soleEditable : null;
    }

    boolean scrollNodeAt(int index, boolean forward, String expectedText) {
        FlatNode flat = resolveNode(index, expectedText);
        if (flat == null) {
            return false;
        }
        AccessibilityNodeInfo current = flat.node;
        while (current != null && !current.isScrollable()) {
            current = current.getParent();
        }
        if (current == null) {
            return false;
        }
        int action = forward
            ? AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
            : AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD;
        return current.performAction(action);
    }

    boolean pressKey(String key) {
        int action;
        switch (key) {
            case "back":
                action = GLOBAL_ACTION_BACK;
                break;
            case "home":
                action = GLOBAL_ACTION_HOME;
                break;
            case "recents":
                action = GLOBAL_ACTION_RECENTS;
                break;
            case "notifications":
                action = GLOBAL_ACTION_NOTIFICATIONS;
                break;
            default:
                return false;
        }
        return performGlobalAction(action);
    }

    boolean launchApp(String packageName) {
        Intent intent = getPackageManager().getLaunchIntentForPackage(packageName);
        if (intent == null) {
            return false;
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(intent);
        return true;
    }
}
