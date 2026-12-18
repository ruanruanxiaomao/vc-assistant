package com.vcassistant;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.provider.MediaStore;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** 调用系统相机拍照并返回压好的 JPEG Data URL；不声明 CAMERA 权限，照片写入应用 cache。 */
@CapacitorPlugin(name = "CameraCapture")
public class CameraCapturePlugin extends Plugin {
    private File pendingFile;

    @PluginMethod
    public void takePhoto(PluginCall call) {
        try {
            File dir = new File(getContext().getCacheDir(), "capture");
            if (!dir.isDirectory() && !dir.mkdirs()) {
                throw new IOException("Unable to create capture directory");
            }
            File file = new File(dir, "photo-" + System.currentTimeMillis() + ".jpg");
            pendingFile = file;
            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                file
            );
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, uri);
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(call, intent, "onPhotoTaken");
        } catch (Exception error) {
            cleanupPending();
            call.reject("无法打开相机");
        }
    }

    @ActivityCallback
    protected void onPhotoTaken(PluginCall call, ActivityResult result) {
        File file = pendingFile;
        pendingFile = null;
        JSObject response = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || file == null || !file.exists() || file.length() == 0) {
            if (file != null) {
                file.delete();
            }
            response.put("cancelled", true);
            call.resolve(response);
            return;
        }
        try (InputStream input = new FileInputStream(file)) {
            byte[] bytes = ImagePayloads.readLimited(input, ImagePayloads.MAX_INPUT_BYTES);
            response.put("cancelled", false);
            response.put("dataUrl", ImagePayloads.toJpegDataUrl(bytes));
            String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date());
            response.put("name", "photo-" + stamp + ".jpg");
            call.resolve(response);
        } catch (Exception error) {
            call.reject("照片处理失败，请重试");
        } finally {
            file.delete();
        }
    }

    private void cleanupPending() {
        File file = pendingFile;
        pendingFile = null;
        if (file != null) {
            file.delete();
        }
    }
}
