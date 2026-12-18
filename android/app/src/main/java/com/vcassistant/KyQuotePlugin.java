package com.vcassistant;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * KY 引用（MCP ky_quote 工具）的接收槽：LocalAiServer 投递引用 JSON 后，
 * 网页在启动/切前台时调用 consume() 取走；已在运行时由 MainActivity 派发 ky-quote 事件。
 */
@CapacitorPlugin(name = "KyQuote")
public class KyQuotePlugin extends Plugin {

    private static volatile String pending;

    /** MCP 通道（LocalAiServer 的 ky_quote 工具）投递引用时写入待处理槽，JS 侧逻辑不变。 */
    public static void setPendingPayload(String payload) {
        pending = payload;
    }

    /** 运行中收到新引用：取走并清空，交给 MainActivity 派发事件。 */
    public static String takePending() {
        String data = pending;
        pending = null;
        return data;
    }

    @PluginMethod
    public void consume(PluginCall call) {
        JSObject result = new JSObject();
        String data = pending;
        pending = null;
        result.put("payload", data == null ? "" : data);
        call.resolve(result);
    }
}
