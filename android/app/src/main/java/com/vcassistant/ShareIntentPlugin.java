package com.vcassistant;

import android.content.Intent;
import android.net.Uri;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 系统分享 / 划词「发送到 VC」的接收槽：MainActivity 在启动或复用 Intent 时暂存文本与图片，
 * 网页在启动、切前台或收到 share-intent 事件时调用 consume() 取走并填入新对话草稿。
 */
@CapacitorPlugin(name = "ShareIntent")
public class ShareIntentPlugin extends Plugin {
    private static final int MAX_TEXT_CHARS = 100_000;
    private static volatile Pending pending;

    private static final class Pending {
        final String text;
        final String imageUri;

        Pending(String text, String imageUri) {
            this.text = text;
            this.imageUri = imageUri;
        }
    }

    public static void captureIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        String action = intent.getAction();
        String text = null;
        String imageUri = null;
        if (Intent.ACTION_PROCESS_TEXT.equals(action)) {
            CharSequence value = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
            text = value == null ? null : value.toString();
        } else if (Intent.ACTION_SEND.equals(action)) {
            CharSequence value = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            text = value == null ? null : value.toString();
            Uri stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (stream == null && intent.getClipData() != null && intent.getClipData().getItemCount() > 0) {
                stream = intent.getClipData().getItemAt(0).getUri();
            }
            if (stream != null) {
                String type = intent.getType();
                if (type == null || type.startsWith("image/")) {
                    imageUri = stream.toString();
                }
            }
        } else {
            return;
        }
        if (text != null) {
            text = text.trim();
            if (text.length() > MAX_TEXT_CHARS) {
                text = text.substring(0, MAX_TEXT_CHARS);
            }
        }
        if ((text == null || text.isEmpty()) && imageUri == null) {
            return;
        }
        pending = new Pending(text == null ? "" : text, imageUri);
    }

    @PluginMethod
    public void consume(PluginCall call) {
        Pending current = pending;
        pending = null;
        JSObject result = new JSObject();
        if (current == null) {
            result.put("pending", false);
            call.resolve(result);
            return;
        }
        result.put("pending", true);
        result.put("text", current.text);
        if (current.imageUri != null) {
            try {
                byte[] bytes;
                try (InputStream input = getContext().getContentResolver().openInputStream(Uri.parse(current.imageUri))) {
                    if (input == null) {
                        throw new IOException("Unable to open shared image");
                    }
                    bytes = ImagePayloads.readLimited(input, ImagePayloads.MAX_INPUT_BYTES);
                }
                result.put("imageDataUrl", ImagePayloads.toJpegDataUrl(bytes));
                String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date());
                result.put("imageName", "shared-" + stamp + ".jpg");
            } catch (Exception error) {
                result.put("imageError", true);
            }
        }
        call.resolve(result);
    }
}
