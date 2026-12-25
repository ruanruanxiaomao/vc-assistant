package com.vcassistant;

import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LocalTtsPlugin.class);
        registerPlugin(StreamingChatPlugin.class);
        registerPlugin(AgentToolsPlugin.class);
        registerPlugin(FileAccessPlugin.class);
        registerPlugin(ShellAccessPlugin.class);
        registerPlugin(AgentAccessibilityPlugin.class);
        registerPlugin(OcrPlugin.class);
        registerPlugin(TaskSchedulerPlugin.class);
        registerPlugin(BackgroundRunPlugin.class);
        registerPlugin(LocalAiServerPlugin.class);
        registerPlugin(KyQuotePlugin.class);
        registerPlugin(BrowserPanePlugin.class);
        registerPlugin(ShareIntentPlugin.class);
        registerPlugin(CameraCapturePlugin.class);
        registerPlugin(SecretVaultPlugin.class);
        super.onCreate(savedInstanceState);
        ShareIntentPlugin.captureIntent(getIntent());
        cancelTaskNotification(getIntent());
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        ShareIntentPlugin.captureIntent(intent);
        cancelTaskNotification(intent);
        getBridge().getWebView().post(() -> {
            getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new Event('scheduled-task'))", null);
            getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new Event('share-intent'))", null);
        });
        dispatchKyQuote();
    }

    /** KY 引用：App 已在前台时直接把引用派发给网页，由网页打开对应会话。 */
    private void dispatchKyQuote() {
        String payload = KyQuotePlugin.takePending();
        if (payload == null) {
            return;
        }
        getBridge().getWebView().post(() ->
            getBridge().getWebView().evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('ky-quote',{detail:"
                    + JSONObject.quote(payload)
                    + "}))",
                null)
        );
    }

    private void cancelTaskNotification(Intent intent) {
        String taskId = intent == null ? null : intent.getStringExtra("task_id");
        if (taskId != null) {
            ScheduledTaskStore.cancelNotification(this, taskId);
        }
    }
}
