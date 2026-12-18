package com.vcassistant;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/**
 * 无障碍敏感界面判定的回归测试：银行/支付类应用与资金凭据关键词必须命中，
 * 普通界面不得误拦（借鉴 openclaw-android 把安全门钉成测试的做法）。
 */
public class AccessibilitySensitivityTest {

    @Test
    public void financePackagesAreSensitive() {
        assertTrue(AgentAccessibilityService.isSensitivePackage("com.eg.android.AlipayGphone"));
        assertTrue(AgentAccessibilityService.isSensitivePackage("com.android.icbc"));
        assertTrue(AgentAccessibilityService.isSensitivePackage("com.bankcomm.mobile"));
        assertTrue(AgentAccessibilityService.isSensitivePackage("com.unionpay.mobile"));
        // 聊天应用不整包拦截（聊天页要能自动操作，资金页由关键词扫描兜住）
        assertFalse(AgentAccessibilityService.isSensitivePackage("com.tencent.mm"));
        assertFalse(AgentAccessibilityService.isSensitivePackage("com.tencent.mobileqq"));
        assertFalse(AgentAccessibilityService.isSensitivePackage("com.android.settings"));
        assertFalse(AgentAccessibilityService.isSensitivePackage("com.vcassistant"));
        assertFalse(AgentAccessibilityService.isSensitivePackage(""));
        assertFalse(AgentAccessibilityService.isSensitivePackage(null));
    }

    @Test
    public void moneyKeywordsAreSensitive() {
        assertNotNull(AgentAccessibilityService.sensitiveReason("com.example.shop", "确认转账给张三"));
        assertNotNull(AgentAccessibilityService.sensitiveReason("com.example.shop", "请输入支付密码"));
        assertNotNull(AgentAccessibilityService.sensitiveReason("com.example.shop", "获取验证码"));
        assertNotNull(AgentAccessibilityService.sensitiveReason("com.example.shop", "银行卡号"));
        assertNotNull(AgentAccessibilityService.sensitiveReason("com.example.shop", "账户余额 100.00"));
        assertNotNull(AgentAccessibilityService.sensitiveReason("com.example.shop", "确认还款"));
    }

    @Test
    public void moneyActionTextsAreBlockedTargets() {
        assertTrue(AgentAccessibilityService.isMoneyActionText("立即支付"));
        assertTrue(AgentAccessibilityService.isMoneyActionText("确认转账"));
        assertTrue(AgentAccessibilityService.isMoneyActionText("付款"));
        assertTrue(AgentAccessibilityService.isMoneyActionText("购买"));
        assertFalse(AgentAccessibilityService.isMoneyActionText("密码保险箱"));
        assertFalse(AgentAccessibilityService.isMoneyActionText("设置"));
        assertFalse(AgentAccessibilityService.isMoneyActionText(""));
        assertFalse(AgentAccessibilityService.isMoneyActionText(null));
    }

    @Test
    public void edgeZoneRejectsSystemGestureAreas() {
        assertTrue(AgentAccessibilityService.isEdgeZone(10, 500, 1920, 1200));
        assertTrue(AgentAccessibilityService.isEdgeZone(1910, 500, 1920, 1200));
        assertTrue(AgentAccessibilityService.isEdgeZone(960, 10, 1920, 1200));
        assertTrue(AgentAccessibilityService.isEdgeZone(960, 1190, 1920, 1200));
        assertFalse(AgentAccessibilityService.isEdgeZone(960, 600, 1920, 1200));
    }

    @Test
    public void normalizedCoordinatesMapToPixels() {
        assertEquals(0, AgentAccessibilityService.normalizedToPixel(0, 1920));
        assertEquals(1919, AgentAccessibilityService.normalizedToPixel(1000, 1920));
        assertEquals(960, AgentAccessibilityService.normalizedToPixel(500, 1920));
        // 越界钳制，不外溢到屏幕之外
        assertEquals(0, AgentAccessibilityService.normalizedToPixel(-50, 1920));
        assertEquals(1919, AgentAccessibilityService.normalizedToPixel(5000, 1920));
        assertEquals(0, AgentAccessibilityService.normalizedToPixel(500, 0));
        assertTrue(AgentAccessibilityService.isValidNormalized(0));
        assertTrue(AgentAccessibilityService.isValidNormalized(1000));
        assertFalse(AgentAccessibilityService.isValidNormalized(-1));
        assertFalse(AgentAccessibilityService.isValidNormalized(1001));
        // 网格线：50..950 步长 50 共 19 条，单调递增且落在屏内
        java.util.List<Integer> lines = AgentAccessibilityService.gridPixelLines(1920);
        assertEquals(19, lines.size());
        for (int i = 1; i < lines.size(); i += 1) {
            assertTrue(lines.get(i) > lines.get(i - 1));
        }
        assertEquals(96, lines.get(0).intValue());
        assertEquals(1823, lines.get(18).intValue());
    }

    @Test
    public void freshStopOnlyWithinWindow() {
        assertTrue(AgentAccessibilityService.isFreshStop(true, 1000, 2000));
        assertTrue(AgentAccessibilityService.isFreshStop(true, 1000, 30_999));
        assertFalse(AgentAccessibilityService.isFreshStop(true, 1000, 31_001));
        assertFalse(AgentAccessibilityService.isFreshStop(false, 1000, 2000));
        assertFalse(AgentAccessibilityService.isFreshStop(true, 0, 2000));
    }

    @Test
    public void ordinaryScreensPass() {
        assertNull(AgentAccessibilityService.sensitiveReason("com.android.settings", "显示与亮度 电池 存储"));
        assertNull(AgentAccessibilityService.sensitiveReason("com.android.settings", ""));
        assertNull(AgentAccessibilityService.sensitiveReason(null, "主屏幕 窗口小工具"));
        assertNull(AgentAccessibilityService.sensitiveReason("com.example.notes", "今天的待办事项"));
    }
}
