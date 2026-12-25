package com.vcassistant;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.pdf.PdfDocument;
import android.media.MediaScannerConnection;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Environment;
import android.os.StatFs;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader;
import com.tom_roush.pdfbox.io.MemoryUsageSetting;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.text.PDFTextStripper;
import com.tom_roush.pdfbox.pdmodel.encryption.InvalidPasswordException;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.Writer;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.net.URLConnection;
import okhttp3.Call;
import okhttp3.Dns;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import java.util.concurrent.TimeUnit;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.util.UUID;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "AgentTools")
public class AgentToolsPlugin extends Plugin {
    private static final int MAX_READ_BYTES = 512 * 1024;
    private static final int MAX_READ_REQUEST_BYTES = 10 * 1024 * 1024;
    private static final int MAX_AUTHORIZED_TEXT_BYTES = 2 * 1024 * 1024;
    private static final int MAX_PUBLIC_READ_BYTES = 2 * 1024 * 1024;
    private static final java.util.Map<String, Call> ACTIVE_PUBLIC_READS =
        new java.util.concurrent.ConcurrentHashMap<>();
    private static boolean pdfBoxInitialized = false;

    private interface ArchiveTask {
        JSObject run(String opId, java.util.concurrent.atomic.AtomicBoolean cancelled,
                     ArchiveEngine.ProgressListener progress) throws Exception;
    }

    private void runArchiveTask(PluginCall call, ArchiveTask task) {
        ArchiveTasks.start(this::notifyListeners, call,
            (opId, cancelled, progress) -> task.run(opId, cancelled, progress));
    }



    private File workspaceRoot() {
        File root = new File(getContext().getFilesDir(), "agent-workspace");
        if (!root.exists() && !root.mkdirs()) {
            throw new IllegalStateException("Cannot create agent workspace");
        }
        return root;
    }

    private File resolve(String path) throws IOException {
        File root = workspaceRoot().getCanonicalFile();
        String normalized = path == null ? "" : path.replace('\\', '/');
        if (normalized.startsWith("/")) {
            normalized = normalized.substring(1);
        }
        // UI 里显示的是原生绝对路径，模型可能原样贴回来；统一折算为工作区相对路径。
        Matcher workspaceRoot = Pattern.compile("(?:^|/)files/agent-workspace/(.+)$").matcher(normalized);
        if (workspaceRoot.find()) {
            normalized = workspaceRoot.group(1);
        } else {
            normalized = normalized.replaceFirst("^(?:agent-workspace|workspace)/", "");
        }
        if (WorkspaceFileStore.hasTraversalSegment(normalized) || WorkspaceFileStore.isReservedVirtualPath(normalized)) {
            throw new IOException("该路径保留给会话绑定的手机文件夹（只读），不能在应用知识库中读写");
        }
        File target = new File(root, normalized).getCanonicalFile();
        if (!target.toPath().startsWith(root.toPath())) {
            throw new IOException("Path escapes agent workspace");
        }
        String relative = root.toPath().relativize(target.toPath()).toString().replace('\\', '/');
        if (WorkspaceFileStore.isReservedVirtualPath(relative)) {
            throw new IOException("该路径保留给会话绑定的手机文件夹（只读），不能在应用知识库中读写");
        }
        return target;
    }

    private String relativePath(File file) throws IOException {
        return workspaceRoot()
            .getCanonicalFile()
            .toPath()
            .relativize(file.getCanonicalFile().toPath())
            .toString()
            .replace('\\', '/');
    }

    private boolean deleteRecursively(File file) {
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    if (!deleteRecursively(child)) {
                        return false;
                    }
                }
            }
        }
        return file.delete() || !file.exists();
    }

    private String mimeType(File file) {
        String name = file.getName().toLowerCase(Locale.ROOT);
        int dot = name.lastIndexOf('.');
        String extension = dot >= 0 ? name.substring(dot + 1) : "";
        String type = extension.isEmpty()
            ? null
            : MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
        if (type != null) {
            return type;
        }
        String guessed = URLConnection.guessContentTypeFromName(file.getName());
        return guessed == null ? "application/octet-stream" : guessed;
    }

    @PluginMethod
    public void stat(PluginCall call) {
        try {
            File file = resolve(call.getString("path", ""));
            if (!file.exists()) {
                call.reject("File does not exist: " + call.getString("path", ""));
                return;
            }
            JSObject item = new JSObject();
            item.put("path", relativePath(file));
            item.put("name", file.getName());
            item.put("type", file.isDirectory() ? "directory" : "file");
            item.put("size", file.isDirectory() ? 0 : file.length());
            item.put("modifiedAt", file.lastModified());
            call.resolve(item);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot read file status" : error.getMessage());
        }
    }

    @PluginMethod
    public void getWorkspace(PluginCall call) {
        JSObject result = new JSObject();
        result.put("path", workspaceRoot().getAbsolutePath());
        call.resolve(result);
    }

    @PluginMethod
    public void listFiles(PluginCall call) {
        try {
            File directory = resolve(call.getString("path", ""));
            if (!directory.exists() || !directory.isDirectory()) {
                call.reject("Directory does not exist: " + call.getString("path", ""));
                return;
            }
            File[] files = directory.listFiles();
            JSONArray entries = new JSONArray();
            if (files != null) {
                for (File file : files) {
                    JSONObject item = new JSONObject();
                    String relative = relativePath(file);
                    item.put("name", file.getName());
                    item.put("path", relative);
                    item.put("type", file.isDirectory() ? "directory" : "file");
                    item.put("size", file.isDirectory() ? 0 : file.length());
                    item.put("modifiedAt", file.lastModified());
                    entries.put(item);
                }
            }
            JSObject result = new JSObject();
            result.put("entries", entries);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot list files" : error.getMessage());
        }
    }

    @PluginMethod
    public void readFile(PluginCall call) {
        try {
            File file = resolve(call.getString("path", ""));
            if (!file.exists() || !file.isFile()) {
                call.reject("File does not exist: " + call.getString("path", ""));
                return;
            }
            String relative = relativePath(file);
            boolean authorizedText = relative.startsWith("system-files/") && relative.endsWith(".extracted.txt");
            long defaultMaxBytes = authorizedText ? MAX_AUTHORIZED_TEXT_BYTES : MAX_READ_BYTES;
            long requestedMaxBytes = call.getInt("maxBytes", (int) defaultMaxBytes);
            long maxBytes = Math.max(1024L, Math.min(MAX_READ_REQUEST_BYTES, requestedMaxBytes));
            long offset = Math.max(0, call.getInt("offset", 0));
            long available = Math.max(0L, file.length() - offset);
            int length = (int) Math.min(available, maxBytes);
            byte[] bytes = new byte[length];
            if (length > 0) {
                try (java.io.RandomAccessFile input = new java.io.RandomAccessFile(file, "r")) {
                    input.seek(offset);
                    input.readFully(bytes);
                }
            }
            // 与共享存储读取共用同一套编码检测（UTF-8/GB18030/UTF-16），不在多字节字符中间截断。
            boolean atStart = offset == 0;
            int bom = atStart ? WorkspaceFileStore.textBomLength(bytes, bytes.length) : 0;
            String charsetKey = relative + "|" + file.length() + "|" + file.lastModified();
            Charset charset = WorkspaceFileStore.resolveTextCharsetForChunk(
                charsetKey, atStart, bom, bytes
            );
            if (charset == null) {
                throw new IOException("该文件不是 UTF-8/GB18030/UTF-16 文本");
            }
            int decodedLength = bom + WorkspaceFileStore.strictDecodedLength(bytes, bom, bytes.length - bom, charset);
            String content;
            if (decodedLength >= bom) {
                content = new String(bytes, bom, decodedLength - bom, charset);
            } else {
                decodedLength = bytes.length;
                content = new String(bytes, bom, bytes.length - bom, charset);
            }
            long nextOffset = offset + decodedLength;
            boolean truncated = nextOffset < file.length();
            if (truncated) {
                content += "\n\n[文件还有后续内容；使用 offset=" + nextOffset + " 继续读取]";
            }
            JSObject result = new JSObject();
            result.put("path", relative);
            result.put("content", content);
            result.put("size", file.length());
            result.put("offset", offset);
            result.put("nextOffset", nextOffset);
            result.put("hasMore", truncated);
            result.put("truncated", truncated);
            result.put("encoding", charset.name());
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot read file" : error.getMessage());
        }
    }

    @PluginMethod
    public void readFileBase64(PluginCall call) {
        try {
            File file = resolve(call.getString("path", ""));
            if (!file.exists() || !file.isFile()) {
                call.reject("File does not exist: " + call.getString("path", ""));
                return;
            }
            long maxBytes = Math.max(1024, Math.min(25 * 1024 * 1024, call.getInt("maxBytes", 5 * 1024 * 1024)));
            java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
            try (InputStream input = Files.newInputStream(file.toPath())) {
                byte[] buffer = new byte[16 * 1024];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    if (output.size() + read > maxBytes) {
                        call.reject("Preview file exceeds the allowed size");
                        return;
                    }
                    output.write(buffer, 0, read);
                }
            }
            JSObject result = new JSObject();
            result.put("path", relativePath(file));
            result.put("size", file.length());
            result.put("mimeType", mimeType(file));
            result.put("base64", android.util.Base64.encodeToString(output.toByteArray(), android.util.Base64.NO_WRAP));
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot read file preview" : error.getMessage());
        }
    }

    @PluginMethod
    public void readImageThumbnail(PluginCall call) {
        try {
            File file = resolve(call.getString("path", ""));
            if (!file.exists() || !file.isFile()) {
                call.reject("File does not exist: " + call.getString("path", ""));
                return;
            }
            int maxWidth = Math.max(128, Math.min(1600, call.getInt("maxWidth", 960)));
            android.graphics.BitmapFactory.Options bounds = new android.graphics.BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            android.graphics.BitmapFactory.decodeFile(file.getAbsolutePath(), bounds);
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0 || (long) bounds.outWidth * bounds.outHeight > 100_000_000L) {
                call.reject("Unsupported or oversized image");
                return;
            }
            android.graphics.BitmapFactory.Options options = new android.graphics.BitmapFactory.Options();
            options.inSampleSize = 1;
            while (bounds.outWidth / options.inSampleSize > maxWidth * 2 || bounds.outHeight / options.inSampleSize > maxWidth * 2) {
                options.inSampleSize *= 2;
            }
            android.graphics.Bitmap bitmap = android.graphics.BitmapFactory.decodeFile(file.getAbsolutePath(), options);
            if (bitmap == null) {
                call.reject("Cannot decode image");
                return;
            }
            if (bitmap.getWidth() > maxWidth) {
                int height = Math.max(1, Math.round(bitmap.getHeight() * ((float) maxWidth / bitmap.getWidth())));
                android.graphics.Bitmap scaled = android.graphics.Bitmap.createScaledBitmap(bitmap, maxWidth, height, true);
                if (scaled != bitmap) bitmap.recycle();
                bitmap = scaled;
            }
            java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
            boolean hasAlpha = bitmap.hasAlpha();
            String mime = hasAlpha ? "image/png" : "image/jpeg";
            bitmap.compress(hasAlpha ? android.graphics.Bitmap.CompressFormat.PNG : android.graphics.Bitmap.CompressFormat.JPEG, 86, output);
            bitmap.recycle();
            JSObject result = new JSObject();
            result.put("path", relativePath(file));
            result.put("size", file.length());
            result.put("mimeType", mime);
            result.put("base64", android.util.Base64.encodeToString(output.toByteArray(), android.util.Base64.NO_WRAP));
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot create image preview" : error.getMessage());
        }
    }

    @PluginMethod
    public void writeFile(PluginCall call) {
        try {
            File file = resolve(call.getString("path", ""));
            String content = call.getString("content", "");
            File parent = file.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) {
                throw new IOException("Cannot create parent directory");
            }
            Files.write(file.toPath(), content.getBytes(StandardCharsets.UTF_8));
            JSObject result = new JSObject();
            result.put("path", relativePath(file));
            result.put("size", file.length());
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot write file" : error.getMessage());
        }
    }

    private static final class PdfTextLimitExceeded extends IOException {
    }

    /** PDFBox calls this Writer incrementally, so extracted text is capped before it is persisted. */
    private static final class BoundedPdfWriter extends Writer {
        private final StringBuilder text = new StringBuilder();
        private long bytes;
        private char pendingHighSurrogate;

        @Override
        public void write(char[] buffer, int offset, int length) throws IOException {
            int index = offset;
            int end = offset + length;
            if (pendingHighSurrogate != 0 && index < end) {
                char current = buffer[index];
                if (Character.isLowSurrogate(current)) {
                    appendCodePoint(Character.toCodePoint(pendingHighSurrogate, current));
                    index += 1;
                } else {
                    appendCodePoint(pendingHighSurrogate);
                }
                pendingHighSurrogate = 0;
            }
            while (index < end) {
                char current = buffer[index];
                if (Character.isHighSurrogate(current) && index + 1 < end
                    && Character.isLowSurrogate(buffer[index + 1])) {
                    appendCodePoint(Character.toCodePoint(current, buffer[index + 1]));
                    index += 2;
                } else if (Character.isHighSurrogate(current)) {
                    pendingHighSurrogate = current;
                    index += 1;
                } else {
                    appendCodePoint(current);
                    index += 1;
                }
            }
        }

        private void appendCodePoint(int codePoint) throws IOException {
            int codePointBytes = codePoint <= 0x7f ? 1
                : codePoint <= 0x7ff ? 2
                : codePoint <= 0xffff ? 3
                : 4;
            if (bytes + codePointBytes > WorkspaceFileStore.MAX_PDF_TEXT_BYTES) {
                throw new PdfTextLimitExceeded();
            }
            text.appendCodePoint(codePoint);
            bytes += codePointBytes;
        }

        String finish() throws IOException {
            if (pendingHighSurrogate != 0) {
                appendCodePoint('?');
                pendingHighSurrogate = 0;
            }
            return text.toString();
        }

        @Override
        public void flush() {
        }

        @Override
        public void close() {
        }
    }

    private synchronized void ensurePdfBoxInitialized() {
        if (!pdfBoxInitialized) {
            PDFBoxResourceLoader.init(getContext().getApplicationContext());
            pdfBoxInitialized = true;
        }
    }

    @PluginMethod
    public void writeFileBase64(PluginCall call) {
        new Thread(() -> {
            try {
                String encoded = call.getString("base64", "");
                long maxBytes = Math.max(1024, Math.min(
                    WorkspaceFileStore.MAX_PDF_BYTES,
                    call.getInt("maxBytes", (int) WorkspaceFileStore.MAX_PDF_BYTES)
                ));
                long maxEncoded = ((maxBytes + 2) / 3) * 4;
                if (encoded.isEmpty() || encoded.length() > maxEncoded || !encoded.matches("[A-Za-z0-9+/]*={0,2}")) {
                    call.reject("File data is empty, invalid, or exceeds the 25 MB limit", "FILE_TOO_LARGE");
                    return;
                }
                File target = WorkspaceFileStore.resolve(getContext(), call.getString("path", ""));
                if (target.equals(WorkspaceFileStore.root(getContext()).getCanonicalFile())) {
                    throw new IOException("A file path is required");
                }
                byte[] bytes = Base64.decode(encoded, Base64.NO_WRAP);
                if (bytes.length > maxBytes) {
                    call.reject("File data exceeds the allowed size", "FILE_TOO_LARGE");
                    return;
                }
                WorkspaceFileStore.writeBytesAtomically(target, bytes);
                JSObject result = new JSObject();
                result.put("path", WorkspaceFileStore.relativePath(getContext(), target));
                result.put("size", bytes.length);
                result.put("mimeType", WorkspaceFileStore.mimeType(target));
                call.resolve(result);
            } catch (IllegalArgumentException error) {
                call.reject("File data is not valid base64", "INVALID_BASE64");
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Cannot write binary file" : error.getMessage());
            }
        }, "workspace-base64-write").start();
    }

    /**
     * 把聊天数据导出 ZIP 保存到系统 Download 目录（WebView 里 blob 下载没人接，
     * 必须走原生落盘）。Android 10+ 用 MediaStore.Downloads，低版本退到应用专属外部目录。
     */
    @PluginMethod
    public void saveExportFile(PluginCall call) {
        new Thread(() -> {
            try {
                String requested = call.getString("filename", "");
                String filename = requested.replaceAll("[\\\\/:*?\"<>|]", "_")
                    .replaceAll("^\\.+", "").trim();
                if (filename.isEmpty()) {
                    filename = "export.zip";
                }
                String encoded = call.getString("base64", "");
                long maxBytes = 200L * 1024 * 1024;
                long maxEncoded = ((maxBytes + 2) / 3) * 4;
                if (encoded.isEmpty() || encoded.length() > maxEncoded) {
                    call.reject("Export data is empty or too large", "EXPORT_TOO_LARGE");
                    return;
                }
                byte[] bytes = Base64.decode(encoded, Base64.NO_WRAP);
                JSObject result = new JSObject();
                result.put("size", bytes.length);
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver resolver = getContext().getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
                    String mimeType = call.getString("mimeType", "application/zip");
                    values.put(MediaStore.Downloads.MIME_TYPE,
                        mimeType.isEmpty() ? "application/zip" : mimeType);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    values.put(MediaStore.Downloads.IS_PENDING, 1);
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        throw new IOException("Cannot create file in Downloads");
                    }
                    try (OutputStream output = resolver.openOutputStream(uri)) {
                        if (output == null) {
                            throw new IOException("Cannot open Downloads file");
                        }
                        output.write(bytes);
                    }
                    values.clear();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(uri, values, null, null);
                    String actualName = filename;
                    try (android.database.Cursor cursor = resolver.query(uri,
                        new String[]{MediaStore.Downloads.DISPLAY_NAME}, null, null, null)) {
                        if (cursor != null && cursor.moveToFirst()) {
                            actualName = cursor.getString(0);
                        }
                    }
                    result.put("path", Environment.DIRECTORY_DOWNLOADS + "/" + actualName);
                    result.put("uri", uri.toString());
                } else {
                    File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) {
                        dir = new File(getContext().getFilesDir(), "exports");
                    }
                    if (!dir.exists() && !dir.mkdirs()) {
                        throw new IOException("Cannot create export directory");
                    }
                    File target = new File(dir, filename);
                    try (OutputStream output = new FileOutputStream(target)) {
                        output.write(bytes);
                    }
                    result.put("path", target.getAbsolutePath());
                }
                call.resolve(result);
            } catch (IllegalArgumentException error) {
                call.reject("Export data is not valid base64", "INVALID_BASE64");
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Cannot save export file" : error.getMessage());
            }
        }, "export-save").start();
    }

    @PluginMethod
    public void extractPdfText(PluginCall call) {
        new Thread(() -> {
            try {
                ensurePdfBoxInitialized();
                File source = WorkspaceFileStore.resolve(getContext(), call.getString("path", ""));
                if (!source.isFile() || source.length() > WorkspaceFileStore.MAX_PDF_BYTES) {
                    call.reject("PDF 不存在或超过 25MB 上限", "PDF_TOO_LARGE");
                    return;
                }
                byte[] header = new byte[1024];
                int headerLength;
                try (InputStream input = Files.newInputStream(source.toPath())) {
                    headerLength = input.read(header);
                }
                headerLength = Math.max(0, headerLength);
                String prefix = new String(header, 0, headerLength, StandardCharsets.ISO_8859_1);
                if (!prefix.contains("%PDF-")) {
                    call.reject("文件不是有效的 PDF", "PDF_INVALID");
                    return;
                }

                String text;
                int pages;
                try (PDDocument document = PDDocument.load(
                    source,
                    MemoryUsageSetting.setupMixed(64L * 1024 * 1024)
                )) {
                    if (document.isEncrypted()) {
                        call.reject("PDF 已加密，请先移除密码保护后再导入", "PDF_ENCRYPTED");
                        return;
                    }
                    pages = document.getNumberOfPages();
                    if (pages <= 0 || pages > WorkspaceFileStore.MAX_PDF_PAGES) {
                        call.reject("PDF 页数无效或超过 200 页上限", "PDF_TOO_MANY_PAGES");
                        return;
                    }
                    PDFTextStripper stripper = new PDFTextStripper();
                    stripper.setSortByPosition(true);
                    stripper.setLineSeparator("\n");
                    stripper.setPageEnd("\n\n");
                    BoundedPdfWriter writer = new BoundedPdfWriter();
                    stripper.writeText(document, writer);
                    text = writer.finish();
                    if (text.getBytes(StandardCharsets.UTF_8).length > WorkspaceFileStore.MAX_PDF_TEXT_BYTES) {
                        throw new PdfTextLimitExceeded();
                    }
                }
                if (text.trim().isEmpty()) {
                    call.reject("PDF 未提取到可选文字（可能是扫描图片），请先将页面转换为图片后使用 OCR", "PDF_NO_TEXT");
                    return;
                }
                File extracted = new File(source.getParentFile(), source.getName() + ".extracted.txt");
                // 允许同一份 PDF 再次提取，先删除旧文本再原子发布新结果。
                Files.deleteIfExists(extracted.toPath());
                WorkspaceFileStore.writeUtf8Atomically(extracted, text);
                JSObject result = new JSObject();
                result.put("path", WorkspaceFileStore.relativePath(getContext(), source));
                result.put("textPath", WorkspaceFileStore.relativePath(getContext(), extracted));
                result.put("size", source.length());
                result.put("textSize", extracted.length());
                result.put("pages", pages);
                result.put("characters", text.length());
                result.put("mimeType", "application/pdf");
                call.resolve(result);
            } catch (InvalidPasswordException error) {
                call.reject("PDF 已加密，无法在本地读取密码保护的内容", "PDF_ENCRYPTED");
            } catch (PdfTextLimitExceeded error) {
                call.reject("PDF 提取文本超过 2MB 上限", "PDF_TEXT_TOO_LARGE");
            } catch (Exception error) {
                String message = error.getMessage() == null ? "" : error.getMessage();
                call.reject("PDF 无法打开或文件已损坏" + (message.isEmpty() ? "" : "：" + message), "PDF_INVALID");
            }
        }, "local-pdf-text").start();
    }

    /** AOSP PdfDocument page lifecycle plus StaticLayout line metrics for wrapping and pagination. */
    private static final class PdfPageWriter {
        private static final int PAGE_WIDTH = 595;
        private static final int PAGE_HEIGHT = 842;
        private static final int MARGIN = 48;
        private static final int CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
        private static final float BODY_BOTTOM = PAGE_HEIGHT - MARGIN;

        private final PdfDocument document;
        private final TextPaint titlePaint;
        private final TextPaint bodyPaint;
        private final StaticLayout titleLayout;
        private PdfDocument.Page page;
        private Canvas canvas;
        private int pages;
        private float y;

        PdfPageWriter(PdfDocument document, String title) {
            this.document = document;
            titlePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
            titlePaint.setColor(0xff1f2937);
            titlePaint.setTextSize(24);
            titlePaint.setTypeface(Typeface.DEFAULT_BOLD);
            bodyPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
            bodyPaint.setColor(0xff111827);
            bodyPaint.setTextSize(15);
            bodyPaint.setTypeface(Typeface.DEFAULT);
            titleLayout = layout(title, titlePaint);
        }

        private StaticLayout layout(String text, TextPaint paint) {
            return StaticLayout.Builder
                .obtain(text, 0, text.length(), paint, CONTENT_WIDTH)
                .setAlignment(Layout.Alignment.ALIGN_NORMAL)
                .setLineSpacing(0, 1.3f)
                .setIncludePad(false)
                .build();
        }

        private void startPage(boolean first) throws IOException {
            if (pages >= WorkspaceFileStore.MAX_GENERATED_PDF_PAGES) {
                throw new IOException("PDF 内容超过 100 页上限，请缩短 content");
            }
            page = document.startPage(new PdfDocument.PageInfo.Builder(
                PAGE_WIDTH,
                PAGE_HEIGHT,
                pages + 1
            ).create());
            pages += 1;
            canvas = page.getCanvas();
            if (first) {
                canvas.save();
                canvas.translate(MARGIN, MARGIN);
                titleLayout.draw(canvas);
                canvas.restore();
                y = MARGIN + titleLayout.getHeight() + 24;
            } else {
                y = MARGIN;
            }
            Paint footer = new Paint(Paint.ANTI_ALIAS_FLAG);
            footer.setColor(0xff6b7280);
            footer.setTextSize(10);
            footer.setTextAlign(Paint.Align.CENTER);
            canvas.drawText("第 " + pages + " 页", PAGE_WIDTH / 2f, PAGE_HEIGHT - 22, footer);
        }

        private void finishPage() {
            if (page != null) {
                document.finishPage(page);
                page = null;
                canvas = null;
            }
        }

        private void drawParagraph(String paragraph) throws IOException {
            if (paragraph.isEmpty()) {
                if (y + 12 <= BODY_BOTTOM) {
                    y += 12;
                }
                return;
            }
            StaticLayout layout = layout(paragraph, bodyPaint);
            int line = 0;
            while (line < layout.getLineCount()) {
                float available = BODY_BOTTOM - y;
                int end = line;
                while (end < layout.getLineCount()
                    && layout.getLineBottom(end) - layout.getLineTop(line) <= available) {
                    end += 1;
                }
                if (end == line) {
                    finishPage();
                    startPage(false);
                    continue;
                }
                // end 是下一条未绘制行；最后一条已绘制行是 end - 1。
                float height = layout.getLineBottom(end - 1) - layout.getLineTop(line);
                canvas.save();
                canvas.clipRect(MARGIN, y, PAGE_WIDTH - MARGIN, y + height);
                canvas.translate(MARGIN, y - layout.getLineTop(line));
                layout.draw(canvas);
                canvas.restore();
                y += height;
                line = end;
                if (line < layout.getLineCount()) {
                    finishPage();
                    startPage(false);
                }
            }
            if (y + 8 <= BODY_BOTTOM) {
                y += 8;
            }
        }

        int finish() throws IOException {
            finishPage();
            return pages;
        }
    }

    @PluginMethod
    public void generatePdf(PluginCall call) {
        new Thread(() -> {
            PdfDocument document = new PdfDocument();
            PdfPageWriter writer = null;
            File part = null;
            try {
                File target = WorkspaceFileStore.resolve(getContext(), call.getString("path", ""));
                if (!target.getName().toLowerCase(Locale.ROOT).endsWith(".pdf")) {
                    throw new IOException("PDF 输出路径必须以 .pdf 结尾");
                }
                String title = call.getString("title", "").trim();
                String content = call.getString("content", "");
                if (title.isEmpty() || title.length() > 200 || title.getBytes(StandardCharsets.UTF_8).length > 4096) {
                    throw new IOException("PDF 标题不能为空，且不能超过 200 字");
                }
                if (content.isEmpty() || content.length() > 1024 * 1024
                    || content.getBytes(StandardCharsets.UTF_8).length > WorkspaceFileStore.MAX_GENERATED_PDF_BYTES) {
                    throw new IOException("PDF 内容不能为空，且不能超过 1MB");
                }
                WorkspaceFileStore.prepareNewFile(target);
                part = WorkspaceFileStore.newPartFile(target);
                writer = new PdfPageWriter(document, title);
                writer.startPage(true);
                String normalizedContent = content.replace("\r\n", "\n").replace('\r', '\n');
                for (String paragraph : normalizedContent.split("\n", -1)) {
                    writer.drawParagraph(paragraph);
                }
                int pages = writer.finish();
                try (FileOutputStream output = new FileOutputStream(part)) {
                    document.writeTo(output);
                    output.flush();
                    output.getFD().sync();
                }
                WorkspaceFileStore.publishNewFile(part, target);
                part = null;
                JSObject result = new JSObject();
                result.put("path", WorkspaceFileStore.relativePath(getContext(), target));
                result.put("size", target.length());
                result.put("pages", pages);
                result.put("mimeType", "application/pdf");
                call.resolve(result);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Cannot generate PDF" : error.getMessage());
            } finally {
                if (writer != null) {
                    writer.finishPage();
                }
                try {
                    document.close();
                } catch (Exception ignored) {
                    // The original generation error is more useful than a second close error.
                }
                WorkspaceFileStore.deleteQuietly(part);
            }
        }, "local-pdf-generate").start();
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        try {
            File file = resolve(call.getString("path", ""));
            if (!file.exists() || !file.isFile()) {
                call.reject("File does not exist: " + call.getString("path", ""));
                return;
            }
            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                file
            );
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, mimeType(file));
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(Intent.createChooser(intent, "打开文件"));
            JSObject result = new JSObject();
            result.put("path", relativePath(file));
            result.put("opened", true);
            call.resolve(result);
        } catch (ActivityNotFoundException error) {
            call.reject("NO_APP_TO_OPEN_FILE");
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot open file" : error.getMessage());
        }
    }

    @PluginMethod
    public void deleteFile(PluginCall call) {
        try {
            File root = workspaceRoot().getCanonicalFile();
            File file = resolve(call.getString("path", ""));
            if (file.equals(root)) {
                call.reject("Use deleteWorkspace to remove the workspace");
                return;
            }
            if (!file.exists()) {
                call.reject("File does not exist: " + call.getString("path", ""));
                return;
            }
            String relative = relativePath(file);
            if (!deleteRecursively(file)) {
                throw new IOException("Cannot delete: " + relative);
            }
            JSObject result = new JSObject();
            result.put("path", relative);
            result.put("deleted", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot delete file" : error.getMessage());
        }
    }

    @PluginMethod
    public void moveFile(PluginCall call) {
        try {
            File root = workspaceRoot().getCanonicalFile();
            File from = resolve(call.getString("from", ""));
            File to = resolve(call.getString("to", ""));
            if (from.equals(root)) {
                call.reject("Cannot move workspace root");
                return;
            }
            if (!from.exists()) {
                call.reject("File does not exist: " + call.getString("from", ""));
                return;
            }
            if (to.exists()) {
                call.reject("Target already exists: " + call.getString("to", ""));
                return;
            }
            String toPath = to.toPath().toString();
            if (from.isDirectory() && toPath.startsWith(from.toPath() + File.separator)) {
                call.reject("Cannot move a directory into itself");
                return;
            }
            File parent = to.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) {
                throw new IOException("Cannot create target parent directory");
            }
            Files.move(from.toPath(), to.toPath());
            JSObject result = new JSObject();
            result.put("from", relativePath(from));
            result.put("to", relativePath(to));
            result.put("moved", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot move file" : error.getMessage());
        }
    }

    @PluginMethod
    public void mkdir(PluginCall call) {
        try {
            File dir = resolve(call.getString("path", ""));
            if (dir.exists() && !dir.isDirectory()) {
                call.reject("Path already exists and is not a directory");
                return;
            }
            if (!dir.exists() && !dir.mkdirs()) {
                throw new IOException("Cannot create directory");
            }
            JSObject result = new JSObject();
            result.put("path", relativePath(dir));
            result.put("created", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot create directory" : error.getMessage());
        }
    }

    @PluginMethod
    public void listArchive(PluginCall call) {
        new Thread(() -> {
            try {
                File file = resolve(call.getString("path", ""));
                Integer maxEntries = call.getInt("maxEntries");
                ArchiveEngine.ListResult listed = ArchiveEngine.list(
                    file, call.getString("password"), call.getString("charset", "auto"), maxEntries);
                JSObject result = new JSObject();
                result.put("path", relativePath(file));
                result.put("encrypted", listed.encrypted);
                result.put("totalEntries", listed.totalEntries);
                result.put("returnedEntries", listed.entries.size());
                result.put("truncated", listed.truncated);
                result.put("archiveBytes", listed.archiveBytes);
                result.put("uncompressedBytes", listed.uncompressedBytes);
                result.put("entries", ArchiveEngine.entriesToJson(listed.entries));
                call.resolve(result);
            } catch (Exception error) {
                String code = ArchiveEngine.errorCode(error);
                String message = error.getMessage() == null ? "Cannot read archive" : error.getMessage();
                if (code != null) {
                    call.reject(message, code, error);
                } else {
                    call.reject(message, error);
                }
            }
        }, "archive-list").start();
    }

    @PluginMethod
    public void zipFiles(PluginCall call) {
        runArchiveTask(call, (opId, cancelled, progress) -> {
            List<String> names = ArchiveEngine.stringList(call.getArray("sources"));
            List<File> sources = new ArrayList<>();
            for (String name : names) {
                sources.add(resolve(name));
            }
            String destValue = call.getString("destZip", "");
            if (destValue.trim().isEmpty()) {
                throw new IOException("destZip is required");
            }
            File dest = resolve(destValue);
            ArchiveEngine.ZipResult zipped = ArchiveEngine.zip(
                sources, dest, call.getString("password"), call.getInt("level"), progress, cancelled);
            JSObject result = new JSObject();
            result.put("path", relativePath(dest));
            result.put("entryCount", zipped.entryCount);
            result.put("totalBytes", zipped.totalBytes);
            result.put("archiveBytes", zipped.archiveBytes);
            return result;
        });
    }

    @PluginMethod
    public void unzipFile(PluginCall call) {
        runArchiveTask(call, (opId, cancelled, progress) -> {
            String srcScope = call.getString("srcScope", "workspace");
            File archive = resolveScope(srcScope, call.getString("srcArchive", ""), false);
            String destValue = call.getString("destDir", "");
            File dest;
            if (destValue == null || destValue.trim().isEmpty()) {
                String base = ArchiveEngine.stripArchiveExtension(archive.getName());
                File baseDir = srcScope.equals("phone") ? workspaceRoot() : archive.getParentFile();
                dest = new File(baseDir, base.isEmpty() ? "unpacked" : base);
            } else {
                dest = resolve(destValue);
            }
            ArchiveEngine.UnzipOptions options = new ArchiveEngine.UnzipOptions();
            options.entries = ArchiveEngine.stringList(call.getArray("entries"));
            options.password = call.getString("password");
            options.charset = call.getString("charset", "auto");
            Boolean smartFolder = call.getBoolean("smartFolder", true);
            options.smartFolder = smartFolder == null || smartFolder;
            ArchiveEngine.UnzipResult unzipped = ArchiveEngine.unzip(archive, dest, options, progress, cancelled);
            JSObject result = new JSObject();
            result.put("path", relativePath(unzipped.outputDir));
            result.put("entryCount", unzipped.entryCount);
            result.put("totalBytes", unzipped.totalBytes);
            return result;
        });
    }

    @PluginMethod
    public void cancelArchiveOp(PluginCall call) {
        ArchiveTasks.cancel(call);
    }

    private File resolveScope(String scope, String path, boolean writable) throws IOException {
        if ("phone".equals(scope)) {
            return new PhoneAllFiles(getContext()).resolvePhonePath(path, writable);
        }
        return resolve(path);
    }

    private String scopeRelative(String scope, File file) throws IOException {
        if ("phone".equals(scope)) {
            PhoneAllFiles phoneFiles = new PhoneAllFiles(getContext());
            return phoneFiles.relativeToRoot(phoneFiles.storageRoot(), file);
        }
        return relativePath(file);
    }

    @PluginMethod
    public void transferFile(PluginCall call) {
        runArchiveTask(call, (opId, cancelled, progress) -> {
            String fromScope = call.getString("fromScope", "workspace");
            String toScope = call.getString("toScope", "workspace");
            String mode = call.getString("mode", "copy");
            File from = resolveScope(fromScope, call.getString("fromPath", ""), false).getCanonicalFile();
            File to = resolveScope(toScope, call.getString("toPath", ""), true).getCanonicalFile();
            if (!from.exists()) {
                throw new IOException("源路径不存在：" + call.getString("fromPath", ""));
            }
            if (from.equals(to)) {
                throw new IOException("源路径与目标路径相同");
            }
            if (from.isDirectory() && to.toPath().startsWith(from.toPath() + File.separator)) {
                throw new IOException("目标路径不能位于源目录内部");
            }
            if (to.exists()) {
                throw new IOException("目标路径已存在，不会覆盖：" + to.getName());
            }
            File parent = to.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) {
                throw new IOException("无法创建目标父目录");
            }
            if ("move".equals(mode) && from.renameTo(to)) {
                JSObject moved = transferResult(fromScope, from, toScope, to);
                moved.put("moved", true);
                return moved;
            }
            File staging = new File(parent, ".vc_copy_" + UUID.randomUUID().toString().substring(0, 8) + ".tmp");
            long totalBytes = sumTreeBytes(from, 0);
            long[] done = {0};
            try {
                copyTreeWithProgress(from, staging, done, totalBytes, cancelled, progress);
                if (!staging.renameTo(to)) {
                    Files.move(staging.toPath(), to.toPath());
                }
                if ("move".equals(mode) && !deleteRecursively(from)) {
                    throw new IOException("已复制到目标，但清理源路径失败");
                }
            } finally {
                if (staging.exists()) {
                    deleteRecursively(staging);
                }
            }
            JSObject result = transferResult(fromScope, from, toScope, to);
            result.put("moved", "move".equals(mode));
            return result;
        });
    }

    private JSObject transferResult(String fromScope, File from, String toScope, File to) throws IOException {
        JSObject result = new JSObject();
        result.put("fromScope", fromScope);
        result.put("from", scopeRelative(fromScope, from));
        result.put("toScope", toScope);
        result.put("to", scopeRelative(toScope, to));
        result.put("isDirectory", to.isDirectory());
        result.put("size", to.isFile() ? to.length() : sumTreeBytes(to, 0));
        return result;
    }

    private long sumTreeBytes(File file, int depth) throws IOException {
        if (depth > 64 || Files.isSymbolicLink(file.toPath())) {
            return 0;
        }
        if (file.isFile()) {
            return file.length();
        }
        long total = 0;
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) {
                total += sumTreeBytes(child, depth + 1);
            }
        }
        return total;
    }

    private void copyTreeWithProgress(File from, File to, long[] done, long totalBytes,
                                      java.util.concurrent.atomic.AtomicBoolean cancelled,
                                      ArchiveEngine.ProgressListener progress) throws IOException {
        if (cancelled.get()) {
            throw new ArchiveEngine.ArchiveException("CANCELLED", "操作已取消");
        }
        if (from.isDirectory()) {
            if (!to.exists() && !to.mkdirs()) {
                throw new IOException("无法创建目录：" + from.getName());
            }
            File[] children = from.listFiles();
            if (children != null) {
                for (File child : children) {
                    copyTreeWithProgress(child, new File(to, child.getName()), done, totalBytes, cancelled, progress);
                }
            }
            return;
        }
        try (InputStream in = new FileInputStream(from); OutputStream out = new FileOutputStream(to)) {
            byte[] buffer = new byte[32 * 1024];
            long lastReport = 0;
            int read;
            while ((read = in.read(buffer)) != -1) {
                if (cancelled.get()) {
                    throw new ArchiveEngine.ArchiveException("CANCELLED", "操作已取消");
                }
                out.write(buffer, 0, read);
                done[0] += read;
                long now = System.currentTimeMillis();
                if (progress != null && now - lastReport > 200) {
                    lastReport = now;
                    progress.onProgress("transfer", totalBytes > 0 ? (int) Math.min(100, done[0] * 100 / totalBytes) : 0,
                        from.getName(), done[0], totalBytes);
                }
            }
        }
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        try {
            String scope = call.getString("scope", "workspace");
            File file = resolveScope(scope, call.getString("path", ""), false);
            if (!file.exists() || !file.isFile()) {
                call.reject("只能分享存在的文件；文件夹请先打包为 ZIP");
                return;
            }
            Uri uri = FileProvider.getUriForFile(
                getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mimeType(file));
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getContext().startActivity(Intent.createChooser(send, "分享文件").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            JSObject result = new JSObject();
            result.put("shared", true);
            result.put("name", file.getName());
            call.resolve(result);
        } catch (ActivityNotFoundException error) {
            call.reject("NO_APP_TO_OPEN_FILE");
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "无法分享文件" : error.getMessage());
        }
    }

    @PluginMethod
    public void importSafFiles(PluginCall call) {
        String destDir = call.getString("destDir", "");
        try {
            File dest = resolve(destDir);
            if (dest.exists() && !dest.isDirectory()) {
                call.reject("导入目标不是目录");
                return;
            }
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "导入目录无效" : error.getMessage());
            return;
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivityForResult(call, intent, "onSafFilesSelected");
        } catch (Exception error) {
            call.reject("无法打开系统文件选择器：" + error.getMessage());
        }
    }

    @ActivityCallback
    protected void onSafFilesSelected(PluginCall call, ActivityResult result) {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }
        List<Uri> uris = new ArrayList<>();
        Intent data = result.getData();
        if (data.getClipData() != null) {
            for (int i = 0; i < data.getClipData().getItemCount(); i++) {
                uris.add(data.getClipData().getItemAt(i).getUri());
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        if (uris.isEmpty()) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }
        String destDir = call.getString("destDir", "");
        new Thread(() -> {
            try {
                File destRoot = resolve(destDir);
                if (!destRoot.exists() && !destRoot.mkdirs()) {
                    throw new IOException("无法创建导入目录");
                }
                JSONArray imported = new JSONArray();
                for (Uri uri : uris) {
                    imported.put(copySafUriToDir(uri, destRoot));
                }
                JSObject payload = new JSObject();
                payload.put("cancelled", false);
                payload.put("files", imported);
                call.resolve(payload);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "导入所选文件失败" : error.getMessage());
            }
        }, "saf-import").start();
    }

    private JSONObject copySafUriToDir(Uri uri, File destRoot) throws Exception {
        String name = "imported-file";
        try (android.database.Cursor cursor = getContext().getContentResolver()
            .query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String display = cursor.getString(0);
                if (display != null && !display.trim().isEmpty()) {
                    name = display.trim();
                }
            }
        }
        String clean = new File(name.replace('\\', '/')).getName();
        if (clean.isEmpty() || clean.equals(".") || clean.equals("..")) {
            clean = "imported-file";
        }
        File target = uniqueChild(destRoot, clean);
        try (InputStream in = getContext().getContentResolver().openInputStream(uri);
             OutputStream out = new FileOutputStream(target)) {
            if (in == null) {
                throw new IOException("无法读取所选文件：" + clean);
            }
            byte[] buffer = new byte[32 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) {
                out.write(buffer, 0, read);
            }
        } catch (Exception error) {
            target.delete();
            throw error;
        }
        notifyMediaScanner(target);
        JSONObject item = new JSONObject();
        item.put("path", relativePath(target));
        item.put("name", target.getName());
        item.put("size", target.length());
        return item;
    }

    private void notifyMediaScanner(File file) {
        MediaScannerConnection.scanFile(getContext(), new String[]{file.getAbsolutePath()}, null, null);
    }

    private File uniqueChild(File dir, String name) {
        File candidate = new File(dir, name);
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        int index = 1;
        while (candidate.exists()) {
            candidate = new File(dir, base + " (" + index + ")" + ext);
            index += 1;
        }
        return candidate;
    }

    private String networkType() {
        ConnectivityManager manager = (ConnectivityManager) getContext().getSystemService(android.content.Context.CONNECTIVITY_SERVICE);
        if (manager == null) {
            return "unknown";
        }
        NetworkCapabilities capabilities = manager.getNetworkCapabilities(manager.getActiveNetwork());
        if (capabilities == null) {
            return "offline";
        }
        if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
            return "wifi";
        }
        if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) {
            return "cellular";
        }
        if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) {
            return "ethernet";
        }
        if (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) {
            return "vpn";
        }
        return "other";
    }

    @PluginMethod
    public void getDeviceStatus(PluginCall call) {
        try {
            ActivityManager activityManager = (ActivityManager) getContext().getSystemService(android.content.Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo memory = new ActivityManager.MemoryInfo();
            if (activityManager != null) {
                activityManager.getMemoryInfo(memory);
            }
            File filesDir = getContext().getFilesDir();
            StatFs storage = new StatFs(filesDir.getAbsolutePath());
            BatteryManager battery = (BatteryManager) getContext().getSystemService(android.content.Context.BATTERY_SERVICE);
            int batteryLevel = battery == null ? -1 : battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
            int batteryStatus = battery == null ? -1 : battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_STATUS);
            boolean charging = batteryStatus == BatteryManager.BATTERY_STATUS_CHARGING || batteryStatus == BatteryManager.BATTERY_STATUS_FULL;

            JSObject result = new JSObject();
            result.put("manufacturer", Build.MANUFACTURER);
            result.put("model", Build.MODEL);
            result.put("androidVersion", Build.VERSION.RELEASE);
            result.put("sdkInt", Build.VERSION.SDK_INT);
            result.put("totalMemoryBytes", memory.totalMem);
            result.put("availableMemoryBytes", memory.availMem);
            result.put("totalStorageBytes", storage.getTotalBytes());
            result.put("availableStorageBytes", storage.getAvailableBytes());
            if (batteryLevel >= 0) {
                result.put("batteryLevel", batteryLevel);
            } else {
                result.put("batteryLevel", JSONObject.NULL);
            }
            if (battery == null || batteryStatus < 0) {
                result.put("batteryCharging", JSONObject.NULL);
            } else {
                result.put("batteryCharging", charging);
            }
            result.put("networkType", networkType());
            result.put("updatedAt", System.currentTimeMillis());
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot read device status" : error.getMessage());
        }
    }

    @PluginMethod
    public void listInstalledApps(PluginCall call) {
        try {
            PackageManager manager = getContext().getPackageManager();
            Intent launcher = new Intent(Intent.ACTION_MAIN);
            launcher.addCategory(Intent.CATEGORY_LAUNCHER);
            Set<String> launchable = new HashSet<>();
            for (android.content.pm.ResolveInfo info : manager.queryIntentActivities(launcher, 0)) {
                if (info.activityInfo != null) {
                    launchable.add(info.activityInfo.packageName);
                }
            }

            List<JSONObject> apps = new ArrayList<>();
            for (PackageInfo info : manager.getInstalledPackages(0)) {
                ApplicationInfo application = info.applicationInfo;
                if (application == null) {
                    continue;
                }
                JSONObject app = new JSONObject();
                app.put("packageName", info.packageName);
                app.put("label", application.loadLabel(manager).toString());
                app.put("versionName", info.versionName == null ? JSONObject.NULL : info.versionName);
                app.put("isSystemApp", (application.flags & (ApplicationInfo.FLAG_SYSTEM | ApplicationInfo.FLAG_UPDATED_SYSTEM_APP)) != 0);
                app.put("installedAt", info.firstInstallTime);
                app.put("launchable", launchable.contains(info.packageName));
                apps.add(app);
            }
            apps.sort(Comparator.comparing(item -> item.optString("label").toLowerCase(Locale.ROOT)));
            JSONArray result = new JSONArray();
            for (JSONObject app : apps) {
                result.put(app);
            }
            JSObject payload = new JSObject();
            payload.put("apps", result);
            call.resolve(payload);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot list installed apps" : error.getMessage());
        }
    }

    private boolean isPrivateAddress(InetAddress address) {
        if (address.isLoopbackAddress() || address.isAnyLocalAddress() || address.isLinkLocalAddress() || address.isMulticastAddress()) {
            return true;
        }
        byte[] bytes = address.getAddress();
        if (bytes.length == 4) {
            int value = ((bytes[0] & 0xff) << 24) | ((bytes[1] & 0xff) << 16) | ((bytes[2] & 0xff) << 8) | (bytes[3] & 0xff);
            return (value >>> 24) == 0 || (value >>> 24) == 10 || (value >>> 24) == 127 || (value >>> 16) == 0xa9fe || (value >>> 16) == 0xc0a8 || (value & 0xfff00000) == 0xac100000 || (value & 0xffc00000) == 0x64400000;
        }
        if (bytes.length == 16) {
            if ((bytes[0] & 0xfe) == 0xfc || (bytes[0] == 0xfe && ((bytes[1] & 0xc0) == 0x80 || (bytes[1] & 0xc0) == 0xc0))) {
                return true;
            }
            // IPv4-mapped IPv6：::ffff:a.b.c.d
            for (int index = 0; index < 10; index += 1) {
                if (bytes[index] != 0) {
                    return false;
                }
            }
            if (bytes[10] == (byte) 0xff && bytes[11] == (byte) 0xff) {
                int value = ((bytes[12] & 0xff) << 24) | ((bytes[13] & 0xff) << 16) | ((bytes[14] & 0xff) << 8) | (bytes[15] & 0xff);
                return (value >>> 24) == 0 || (value >>> 24) == 10 || (value >>> 24) == 127 || (value >>> 16) == 0xa9fe || (value >>> 16) == 0xc0a8 || (value & 0xfff00000) == 0xac100000 || (value & 0xffc00000) == 0x64400000;
            }
        }
        return false;
    }

    private URL validatePublicUrl(URL url) throws IOException {
        if (!"https".equalsIgnoreCase(url.getProtocol()) && !"http".equalsIgnoreCase(url.getProtocol())) {
            throw new IOException("Only HTTP and HTTPS downloads are allowed");
        }
        if (url.getUserInfo() != null) {
            throw new IOException("Download URLs cannot contain credentials");
        }
        int port = url.getPort() == -1 ? ("https".equalsIgnoreCase(url.getProtocol()) ? 443 : 80) : url.getPort();
        if (("https".equalsIgnoreCase(url.getProtocol()) && port != 443) || ("http".equalsIgnoreCase(url.getProtocol()) && port != 80)) {
            throw new IOException("Only standard HTTP/HTTPS ports are allowed");
        }
        String host = url.getHost();
        if (host == null || host.isEmpty() || host.equalsIgnoreCase("localhost") || host.endsWith(".localhost") || host.endsWith(".local")) {
            throw new IOException("Private network addresses are not allowed");
        }
        for (InetAddress address : InetAddress.getAllByName(host)) {
            if (isPrivateAddress(address)) {
                throw new IOException("Private network addresses are not allowed");
            }
        }
        return url;
    }

    /** 连接前再次解析并校验实际连上的对端地址，缓解 DNS 重绑定 TOCTOU。 */
    private OkHttpClient newPublicHttpClient(int readTimeoutMs) {
        return new OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(readTimeoutMs, TimeUnit.MILLISECONDS)
            .followRedirects(false)
            .followSslRedirects(false)
            .dns(hostname -> {
                List<InetAddress> resolved = Dns.SYSTEM.lookup(hostname);
                if (resolved.isEmpty()) {
                    throw new java.net.UnknownHostException(hostname);
                }
                for (InetAddress address : resolved) {
                    if (isPrivateAddress(address)) {
                        throw new java.net.UnknownHostException("Private network addresses are not allowed");
                    }
                }
                return resolved;
            })
            .build();
    }

    private static String readLimitedText(InputStream input, int maxBytes, String contentType) throws IOException {
        java.io.ByteArrayOutputStream output = new java.io.ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int total = 0;
        while (total < maxBytes) {
            int read = input.read(buffer, 0, Math.min(buffer.length, maxBytes - total));
            if (read < 0) {
                break;
            }
            if (read > 0) {
                output.write(buffer, 0, read);
                total += read;
            }
        }
        String charsetName = "UTF-8";
        if (contentType != null) {
            Matcher matcher = Pattern.compile("charset\\s*=\\s*\"?([^;\"\\s]+)", Pattern.CASE_INSENSITIVE).matcher(contentType);
            if (matcher.find()) {
                charsetName = matcher.group(1);
            }
        }
        Charset charset;
        try {
            charset = Charset.forName(charsetName);
        } catch (Exception ignored) {
            charset = StandardCharsets.UTF_8;
        }
        String text = new String(output.toByteArray(), charset);
        return total >= maxBytes ? text + "\n…（页面内容过长，已截断）" : text;
    }

    private static boolean isRedirectStatus(int status) {
        return status == HttpURLConnection.HTTP_MOVED_PERM
            || status == HttpURLConnection.HTTP_MOVED_TEMP
            || status == HttpURLConnection.HTTP_SEE_OTHER
            || status == 307
            || status == 308;
    }

    @PluginMethod
    public void readPublicUrl(PluginCall call) {
        new Thread(() -> {
            Response response = null;
            String callId = call.getString("callId", "");
            try {
                URL url = validatePublicUrl(new URL(call.getString("url", "")));
                int maxBytes = Math.max(1024, Math.min(MAX_PUBLIC_READ_BYTES,
                    call.getInt("maxBytes", MAX_PUBLIC_READ_BYTES)));
                OkHttpClient client = newPublicHttpClient(40_000);
                for (int redirect = 0; redirect < 4; redirect += 1) {
                    Request request = new Request.Builder()
                        .url(url)
                        .header("User-Agent", "VC-assistant/1.0")
                        .get()
                        .build();
                    Call active = client.newCall(request);
                    if (!callId.isEmpty()) {
                        ACTIVE_PUBLIC_READS.put(callId, active);
                    }
                    try {
                        response = active.execute();
                        int status = response.code();
                        if (isRedirectStatus(status)) {
                            String location = response.header("Location");
                            if (location == null || location.isEmpty()) {
                                throw new IOException("Redirect is missing a target");
                            }
                            URL next = validatePublicUrl(new URL(url, location));
                            if ("https".equalsIgnoreCase(url.getProtocol()) && "http".equalsIgnoreCase(next.getProtocol())) {
                                throw new IOException("HTTPS pages cannot redirect to HTTP");
                            }
                            url = next;
                            continue;
                        }
                        if (status < 200 || status >= 300) {
                            throw new IOException("HTTP " + status + " while reading " + url);
                        }
                        ResponseBody body = response.body();
                        String text = body == null ? "" : readLimitedText(body.byteStream(), maxBytes, response.header("Content-Type"));
                        JSObject result = new JSObject();
                        result.put("text", text);
                        result.put("url", url.toString());
                        result.put("status", status);
                        call.resolve(result);
                        return;
                    } finally {
                        if (response != null) {
                            response.close();
                            response = null;
                        }
                        active.cancel();
                        if (!callId.isEmpty()) {
                            ACTIVE_PUBLIC_READS.remove(callId, active);
                        }
                    }
                }
                throw new IOException("Too many redirects");
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Cannot read public page" : error.getMessage());
            } finally {
                if (response != null) {
                    response.close();
                }
                if (!callId.isEmpty()) {
                    ACTIVE_PUBLIC_READS.remove(callId);
                }
            }
        }, "read-url").start();
    }

    @PluginMethod
    public void cancelReadUrl(PluginCall call) {
        String callId = call.getString("callId", "");
        Call active = callId.isEmpty() ? null : ACTIVE_PUBLIC_READS.remove(callId);
        if (active != null) {
            active.cancel();
        }
        call.resolve();
    }

    private String sniffMime(File file) throws IOException {
        byte[] bytes = new byte[16];
        int length;
        try (InputStream input = Files.newInputStream(file.toPath())) {
            length = input.read(bytes);
        }
        length = Math.max(0, length);
        if (length >= 3 && (bytes[0] & 0xff) == 0xff && (bytes[1] & 0xff) == 0xd8 && (bytes[2] & 0xff) == 0xff) return "image/jpeg";
        if (length >= 8 && (bytes[0] & 0xff) == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4e && bytes[3] == 0x47) return "image/png";
        if (length >= 6 && (bytes[0] & 0xff) == 0x47 && bytes[1] == 0x49 && bytes[2] == 0x46) return "image/gif";
        if (length >= 4 && bytes[0] == 0x52 && bytes[1] == 0x49 && bytes[2] == 0x46 && bytes[3] == 0x46) return "image/webp";
        if (length >= 5 && bytes[0] == 0x25 && bytes[1] == 0x50 && bytes[2] == 0x44 && bytes[3] == 0x46) return "application/pdf";
        if (length >= 4 && bytes[0] == 0x50 && bytes[1] == 0x4b) return "application/zip";
        String prefix = new String(bytes, 0, length, StandardCharsets.UTF_8).trim().toLowerCase(Locale.ROOT);
        if (prefix.startsWith("<!doctype html") || prefix.startsWith("<html")) return "text/html";
        if (prefix.startsWith("{\"") || prefix.startsWith("[")) return "application/json";
        return "application/octet-stream";
    }

    private String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[16 * 1024];
        try (InputStream input = Files.newInputStream(file.toPath())) {
            int read;
            while ((read = input.read(buffer)) != -1) {
                digest.update(buffer, 0, read);
            }
        }
        StringBuilder result = new StringBuilder();
        for (byte value : digest.digest()) {
            result.append(String.format("%02x", value & 0xff));
        }
        return result.toString();
    }

    @PluginMethod
    public void downloadFile(PluginCall call) {
        new Thread(() -> {
            File target = null;
            File temporary = null;
            try {
                URL url = validatePublicUrl(new URL(call.getString("url", "")));
                long requestedMax = call.getInt("maxBytes", 25 * 1024 * 1024);
                long maxBytes = Math.max(1024 * 1024, Math.min(50L * 1024 * 1024, requestedMax));
                target = resolve(call.getString("path", ""));
                if (target.equals(workspaceRoot().getCanonicalFile())) {
                    throw new IOException("Download path must be a file inside the workspace");
                }
                if (target.exists()) {
                    throw new IOException("Download target already exists; choose a new filename");
                }
                File parent = target.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) {
                    throw new IOException("Cannot create download directory");
                }
                temporary = new File(parent, "." + target.getName() + "." + UUID.randomUUID() + ".part");

                String mimeType = "application/octet-stream";
                boolean resolved = false;
                long written = 0;
                OkHttpClient client = newPublicHttpClient(60_000);
                for (int redirect = 0; redirect < 4; redirect += 1) {
                    Request request = new Request.Builder()
                        .url(url)
                        .header("User-Agent", "VC-assistant/1.0")
                        .get()
                        .build();
                    try (Response response = client.newCall(request).execute()) {
                        int status = response.code();
                        if (isRedirectStatus(status)) {
                            String location = response.header("Location");
                            if (location == null || location.isEmpty()) {
                                throw new IOException("Download redirect is missing a target");
                            }
                            URL next = validatePublicUrl(new URL(url, location));
                            if ("https".equalsIgnoreCase(url.getProtocol()) && "http".equalsIgnoreCase(next.getProtocol())) {
                                throw new IOException("HTTPS downloads cannot redirect to HTTP");
                            }
                            url = next;
                            continue;
                        }
                        if (status < 200 || status >= 300) {
                            throw new IOException("Download failed: HTTP " + status);
                        }
                        ResponseBody body = response.body();
                        if (body == null) {
                            throw new IOException("Download response is empty");
                        }
                        long contentLength = body.contentLength();
                        if (contentLength > maxBytes) {
                            throw new IOException("Download exceeds the allowed size");
                        }
                        String responseType = response.header("Content-Type");
                        if (responseType != null && !responseType.isEmpty()) {
                            mimeType = responseType.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
                        }
                        long startedAt = System.currentTimeMillis();
                        try (InputStream input = body.byteStream(); OutputStream output = Files.newOutputStream(temporary.toPath())) {
                            byte[] buffer = new byte[16 * 1024];
                            int read;
                            while ((read = input.read(buffer)) != -1) {
                                written += read;
                                if (written > maxBytes) {
                                    throw new IOException("Download exceeds the allowed size");
                                }
                                if (System.currentTimeMillis() - startedAt > 120_000) {
                                    throw new IOException("Download timed out");
                                }
                                output.write(buffer, 0, read);
                            }
                        }
                        resolved = true;
                        break;
                    }
                }
                if (!resolved) {
                    throw new IOException("Too many download redirects");
                }
                String detectedMime = sniffMime(temporary);
                String lowerName = target.getName().toLowerCase(Locale.ROOT);
                boolean imageName = lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg") || lowerName.endsWith(".png") || lowerName.endsWith(".gif") || lowerName.endsWith(".webp");
                if (mimeType.equals("image/svg+xml") || (imageName && detectedMime.equals("text/html"))) {
                    throw new IOException("Unsafe or mismatched download content");
                }
                if (mimeType.startsWith("image/") && !detectedMime.startsWith("image/") && !detectedMime.equals("application/octet-stream")) {
                    throw new IOException("Downloaded content does not match the image type");
                }
                if (mimeType.equals("application/octet-stream") && !detectedMime.equals("application/octet-stream")) {
                    mimeType = detectedMime;
                }
                Files.move(temporary.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE);
                temporary = null;
                JSObject result = new JSObject();
                result.put("path", relativePath(target));
                result.put("size", written);
                result.put("mimeType", mimeType);
                result.put("sourceUrl", url.toString());
                result.put("sha256", sha256(target));
                call.resolve(result);
            } catch (Exception error) {
                if (temporary != null) {
                    try {
                        Files.deleteIfExists(temporary.toPath());
                    } catch (Exception ignored) {
                        // ????????????
                    }
                }
                String message = error.getMessage() == null ? "Cannot download file" : error.getMessage();
                String lower = message.toLowerCase(Locale.ROOT);
                if (lower.contains("timeout") || lower.contains("timed out") || lower.contains("failed to connect") || lower.contains("unable to resolve") || lower.contains("unknownhost")) {
                    message += "; ??????????? VPN ????";
                }
                call.reject(message);
            }
        }).start();
    }

    @PluginMethod
    public void deleteWorkspace(PluginCall call) {
        try {
            File root = workspaceRoot().getCanonicalFile();
            if (!deleteRecursively(root) || (!root.exists() && !root.mkdirs())) {
                throw new IOException("Cannot delete workspace");
            }
            JSObject result = new JSObject();
            result.put("path", root.getAbsolutePath());
            result.put("deleted", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot delete workspace" : error.getMessage());
        }
    }
}
