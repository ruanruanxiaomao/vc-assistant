package com.vcassistant;

import android.content.Context;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.List;
import java.util.UUID;

/** Tesseract 语言数据准备：把打包在 assets 里的 traineddata 拷到应用私有目录（OCR 与截图识别共用）。 */
final class TessDataSupport {

    private static final String DATA_DIRECTORY = "tesseract";
    private static final String TESSDATA_DIRECTORY = "tessdata";

    private TessDataSupport() {
    }

    /** 只拷贝打包的语言模型，不接触用户图片；返回 Tesseract 的 dataRoot。 */
    static File prepare(Context context, List<String> languages) throws IOException {
        File dataRoot = new File(context.getFilesDir(), DATA_DIRECTORY);
        File tessdata = new File(dataRoot, TESSDATA_DIRECTORY);
        if (!dataRoot.exists() && !dataRoot.mkdirs()) {
            throw new IOException("无法创建本地 OCR 数据目录");
        }
        if (!tessdata.exists() && !tessdata.mkdirs()) {
            throw new IOException("无法创建 tessdata 目录");
        }

        for (String language : languages) {
            String filename = language + ".traineddata";
            File target = new File(tessdata, filename);
            try (InputStream asset = context.getAssets().open(TESSDATA_DIRECTORY + "/" + filename)) {
                if (target.isFile() && target.length() > 0) {
                    continue;
                }
                File temporary = new File(tessdata, filename + ".tmp-" + UUID.randomUUID());
                try (OutputStream output = new FileOutputStream(temporary)) {
                    byte[] buffer = new byte[64 * 1024];
                    int count;
                    while ((count = asset.read(buffer)) != -1) {
                        output.write(buffer, 0, count);
                    }
                    output.flush();
                } finally {
                    if (temporary.exists() && !temporary.renameTo(target) && !temporary.delete()) {
                        throw new IOException("Cannot install " + filename);
                    }
                }
            } catch (IOException error) {
                throw new IOException(
                    "缺少语言数据 assets/tessdata/" + filename + "，请按 OCR 模块说明安装", error);
            }
        }
        return dataRoot;
    }
}
