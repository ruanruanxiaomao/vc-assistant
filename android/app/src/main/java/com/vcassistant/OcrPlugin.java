package com.vcassistant;

import android.content.ContentResolver;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.SystemClock;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.googlecode.tesseract.android.TessBaseAPI;

import org.json.JSONArray;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;

/** Offline OCR. Images are decoded in memory and are never copied into the workspace. */
@CapacitorPlugin(name = "Ocr")
public class OcrPlugin extends Plugin {
    private static final int MAX_IMAGE_BYTES = 20 * 1024 * 1024;
    private static final int MAX_BASE64_LENGTH = ((MAX_IMAGE_BYTES + 2) / 3) * 4 + 4096;
    private static final int MAX_IMAGE_DIMENSION = 4096;
    private static final long MAX_IMAGE_PIXELS = 12_000_000L;
    private static final int MAX_LANGUAGES = 5;

    private final ExecutorService executor = Executors.newSingleThreadExecutor(task -> {
        Thread thread = new Thread(task, "local-ocr");
        thread.setPriority(Thread.NORM_PRIORITY - 1);
        return thread;
    });

    private volatile TessBaseAPI activeTess;
    private volatile boolean destroyed;

    private static final class OcrFailure extends Exception {
        private final String code;

        private OcrFailure(String code, String message) {
            super(message);
            this.code = code;
        }
    }

    private String callId(PluginCall call) {
        String supplied = call.getString("callId", "");
        if (supplied == null || supplied.trim().isEmpty() || supplied.length() > 128) {
            return call.getCallbackId();
        }
        return supplied;
    }

    private void emitProgress(String callId, int progress, String phase) {
        JSObject data = new JSObject();
        data.put("callId", callId);
        data.put("progress", Math.max(0, Math.min(100, progress)));
        data.put("phase", phase);
        notifyListeners("ocrProgress", data);
    }

    private void emitError(String callId, String code, String message) {
        JSObject data = new JSObject();
        data.put("callId", callId);
        data.put("code", code);
        data.put("message", message);
        notifyListeners("ocrError", data);
    }

    private void rejectFailure(PluginCall call, String callId, OcrFailure failure) {
        emitError(callId, failure.code, failure.getMessage());
        call.reject(failure.getMessage(), failure.code);
    }

    private void checkActive() throws OcrFailure {
        if (destroyed || Thread.currentThread().isInterrupted()) {
            throw new OcrFailure("CANCELLED", "OCR 已取消");
        }
    }

    private List<String> parseLanguages(PluginCall call) throws OcrFailure {
        Object rawLanguages = call.getData().opt("languages");
        JSONArray values = rawLanguages instanceof JSONArray ? (JSONArray) rawLanguages : null;
        if (rawLanguages != null && values == null) {
            throw new OcrFailure("INVALID_LANGUAGES", "languages 必须是语言代码数组");
        }
        List<String> languages = new ArrayList<>();
        if (values != null) {
            for (int index = 0; index < values.length(); index += 1) {
                Object value = values.opt(index);
                if (!(value instanceof String)) {
                    throw new OcrFailure("INVALID_LANGUAGES", "languages 必须由语言代码字符串组成");
                }
                String language = ((String) value).trim().toLowerCase(Locale.ROOT);
                if (!language.matches("[a-z0-9]+(?:_[a-z0-9]+)*")) {
                    throw new OcrFailure("INVALID_LANGUAGES", "无效的 OCR 语言代码：" + value);
                }
                if (!languages.contains(language)) {
                    languages.add(language);
                }
            }
        }
        if (languages.isEmpty()) {
            languages.add("eng");
            languages.add("chi_sim");
        }
        if (languages.size() > MAX_LANGUAGES) {
            throw new OcrFailure("INVALID_LANGUAGES", "一次最多加载 5 种 OCR 语言");
        }
        return languages;
    }

    private InputStream openPath(String path) throws OcrFailure {
        try {
            if (path.startsWith("content://")) {
                ContentResolver resolver = getContext().getContentResolver();
                InputStream stream = resolver.openInputStream(Uri.parse(path));
                if (stream == null) {
                    throw new OcrFailure("IMAGE_READ_FAILED", "无法读取所选图片");
                }
                return stream;
            }
            String filename = path;
            if (path.startsWith("file://")) {
                filename = Uri.parse(path).getPath();
            }
            if (filename == null || !new File(filename).isAbsolute()) {
                throw new OcrFailure("INVALID_PATH", "path 必须是绝对文件路径、file:// 或 content:// URI");
            }
            File file = new File(filename);
            if (!file.isFile()) {
                throw new OcrFailure("IMAGE_READ_FAILED", "图片文件不存在：" + filename);
            }
            return new FileInputStream(file);
        } catch (SecurityException error) {
            throw new OcrFailure("IMAGE_READ_FAILED", "没有读取该图片的临时授权");
        } catch (IOException error) {
            throw new OcrFailure("IMAGE_READ_FAILED", "无法读取图片：" + error.getMessage());
        }
    }

    private void decodePathBounds(String path, BitmapFactory.Options options) throws OcrFailure {
        try {
            if (path.startsWith("content://") || path.startsWith("file://")) {
                try (InputStream input = openPath(path)) {
                    BitmapFactory.decodeStream(input, null, options);
                }
            } else {
                BitmapFactory.decodeFile(path, options);
            }
        } catch (IOException error) {
            throw new OcrFailure("IMAGE_READ_FAILED", "无法读取图片：" + error.getMessage());
        }
    }

    private Bitmap decodePathBitmap(String path, BitmapFactory.Options options) throws OcrFailure {
        try {
            if (path.startsWith("content://") || path.startsWith("file://")) {
                try (InputStream input = openPath(path)) {
                    return BitmapFactory.decodeStream(input, null, options);
                }
            }
            return BitmapFactory.decodeFile(path, options);
        } catch (IOException error) {
            throw new OcrFailure("IMAGE_READ_FAILED", "无法读取图片：" + error.getMessage());
        }
    }

    private int sampleSize(BitmapFactory.Options bounds) {
        int sample = 1;
        while (
            bounds.outWidth / sample > MAX_IMAGE_DIMENSION
                || bounds.outHeight / sample > MAX_IMAGE_DIMENSION
                || ((long) bounds.outWidth / sample) * (bounds.outHeight / sample) > MAX_IMAGE_PIXELS
        ) {
            sample *= 2;
        }
        return sample;
    }

    private int exifOrientation(byte[] bytes, String path) {
        InputStream input = null;
        try {
            input = bytes != null ? new ByteArrayInputStream(bytes) : openPath(path);
            return new ExifInterface(input).getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            );
        } catch (Exception ignored) {
            return ExifInterface.ORIENTATION_NORMAL;
        } finally {
            if (input != null) {
                try {
                    input.close();
                } catch (IOException ignored) {
                    // Orientation is optional; the decoded bitmap remains usable.
                }
            }
        }
    }

    private Bitmap applyOrientation(Bitmap bitmap, int orientation) {
        Matrix matrix = new Matrix();
        switch (orientation) {
            case ExifInterface.ORIENTATION_FLIP_HORIZONTAL:
                matrix.setScale(-1f, 1f);
                break;
            case ExifInterface.ORIENTATION_ROTATE_180:
                matrix.setRotate(180f);
                break;
            case ExifInterface.ORIENTATION_FLIP_VERTICAL:
                matrix.setScale(1f, -1f);
                break;
            case ExifInterface.ORIENTATION_TRANSPOSE:
                matrix.setRotate(90f);
                matrix.postScale(-1f, 1f);
                break;
            case ExifInterface.ORIENTATION_ROTATE_90:
                matrix.setRotate(90f);
                break;
            case ExifInterface.ORIENTATION_TRANSVERSE:
                matrix.setRotate(270f);
                matrix.postScale(-1f, 1f);
                break;
            case ExifInterface.ORIENTATION_ROTATE_270:
                matrix.setRotate(270f);
                break;
            default:
                return bitmap;
        }
        Bitmap transformed = Bitmap.createBitmap(bitmap, 0, 0, bitmap.getWidth(), bitmap.getHeight(), matrix, true);
        if (transformed != bitmap) {
            bitmap.recycle();
        }
        return transformed;
    }

    private Bitmap decodeImage(String base64, String path) throws OcrFailure {
        byte[] bytes = null;
        if (base64 != null) {
            String encoded = base64.trim();
            if (encoded.startsWith("data:")) {
                int comma = encoded.indexOf(',');
                if (comma < 0 || !encoded.substring(0, comma).contains(";base64")) {
                    throw new OcrFailure("INVALID_BASE64", "base64 必须是有效的图片 Data URL 或纯 Base64");
                }
                encoded = encoded.substring(comma + 1);
            }
            if (encoded.length() > MAX_BASE64_LENGTH) {
                throw new OcrFailure("IMAGE_TOO_LARGE", "图片不能超过 20 MB");
            }
            try {
                bytes = Base64.decode(encoded, Base64.DEFAULT);
            } catch (IllegalArgumentException error) {
                throw new OcrFailure("INVALID_BASE64", "base64 图片数据无效");
            }
            if (bytes.length > MAX_IMAGE_BYTES) {
                throw new OcrFailure("IMAGE_TOO_LARGE", "图片不能超过 20 MB");
            }
        }

        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        if (bytes != null) {
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        } else {
            decodePathBounds(path, bounds);
        }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
            throw new OcrFailure("IMAGE_DECODE_FAILED", "无法解码图片，请选择 PNG、JPEG、WebP 等常见格式");
        }

        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = sampleSize(bounds);
        options.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap bitmap = bytes != null
            ? BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options)
            : decodePathBitmap(path, options);
        if (bitmap == null) {
            throw new OcrFailure("IMAGE_DECODE_FAILED", "图片解码失败");
        }
        return applyOrientation(bitmap, exifOrientation(bytes, path));
    }

    private void recognize(PluginCall call, String callId, String base64, String path, List<String> languages) {
        long startedAt = SystemClock.elapsedRealtime();
        Bitmap bitmap = null;
        TessBaseAPI tess = null;
        try {
            checkActive();
            emitProgress(callId, 3, "decoding");
            bitmap = decodeImage(base64, path);
            int width = bitmap.getWidth();
            int height = bitmap.getHeight();

            checkActive();
            emitProgress(callId, 18, "preparing");
            File dataRoot;
            try {
                dataRoot = TessDataSupport.prepare(getContext(), languages);
            } catch (IOException error) {
                throw new OcrFailure("MISSING_LANGUAGE_DATA", String.valueOf(error.getMessage()));
            }

            checkActive();
            emitProgress(callId, 28, "loading");
            tess = new TessBaseAPI(progress -> {
                if (!destroyed) {
                    int percent = Math.max(0, Math.min(100, progress.getPercent()));
                    emitProgress(callId, 30 + (int) Math.round(percent * 0.65), "recognizing");
                }
            });
            activeTess = tess;
            checkActive();

            if (!tess.init(dataRoot.getAbsolutePath(), String.join("+", languages), TessBaseAPI.OEM_LSTM_ONLY)) {
                throw new OcrFailure("LANGUAGE_INIT_FAILED", "Tesseract 初始化失败，请检查语言数据文件");
            }
            tess.setPageSegMode(TessBaseAPI.PageSegMode.PSM_AUTO);
            tess.setImage(bitmap);
            bitmap.recycle();
            bitmap = null;

            emitProgress(callId, 30, "recognizing");
            String hocr = tess.getHOCRText(0);
            checkActive();
            if (hocr == null) {
                throw new OcrFailure("OCR_FAILED", "Tesseract 未返回识别结果");
            }

            String text = tess.getUTF8Text();
            int confidence = tess.meanConfidence();
            String version = tess.getVersion();
            checkActive();
            emitProgress(callId, 98, "finalizing");

            JSArray languageValues = new JSArray(languages);
            JSObject result = new JSObject();
            result.put("callId", callId);
            result.put("text", text == null ? "" : text);
            result.put("confidence", confidence);
            result.put("width", width);
            result.put("height", height);
            result.put("languages", languageValues);
            result.put("engine", "tesseract-" + version);
            result.put("durationMs", SystemClock.elapsedRealtime() - startedAt);

            emitProgress(callId, 100, "done");
            call.resolve(result);
        } catch (OcrFailure failure) {
            if (!destroyed) {
                rejectFailure(call, callId, failure);
            }
        } catch (Throwable error) {
            if (!destroyed) {
                String message = error.getMessage() == null ? "本地 OCR 执行失败" : error.getMessage();
                rejectFailure(call, callId, new OcrFailure("OCR_FAILED", message));
            }
        } finally {
            if (bitmap != null) {
                bitmap.recycle();
            }
            if (tess != null) {
                if (activeTess == tess) {
                    activeTess = null;
                }
                try {
                    tess.clear();
                } catch (RuntimeException ignored) {
                    // The native instance is recycled below even if cleanup fails.
                }
                tess.recycle();
            }
        }
    }

    @PluginMethod
    public void recognizeImage(PluginCall call) {
        String callId = callId(call);
        String base64 = call.getString("base64", null);
        String path = call.getString("path", null);
        if (base64 != null) {
            base64 = base64.trim();
        }
        if (path != null) {
            path = path.trim();
        }
        boolean hasBase64 = base64 != null && !base64.isEmpty();
        boolean hasPath = path != null && !path.isEmpty();
        List<String> languages;
        try {
            if (hasBase64 == hasPath) {
                throw new OcrFailure("INVALID_SOURCE", "base64 和 path 必须且只能提供一个");
            }
            languages = parseLanguages(call);
            if (destroyed) {
                throw new OcrFailure("UNAVAILABLE", "OCR 插件已关闭");
            }
        } catch (OcrFailure failure) {
            rejectFailure(call, callId, failure);
            return;
        }

        final String sourceBase64 = hasBase64 ? base64 : null;
        final String sourcePath = hasPath ? path : null;
        try {
            executor.execute(() -> recognize(call, callId, sourceBase64, sourcePath, languages));
        } catch (RejectedExecutionException error) {
            rejectFailure(call, callId, new OcrFailure("UNAVAILABLE", "OCR 插件已关闭"));
        }
    }

    @Override
    protected void handleOnDestroy() {
        destroyed = true;
        TessBaseAPI tess = activeTess;
        if (tess != null) {
            tess.stop();
        }
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
