package com.vcassistant;

import static com.vcassistant.PhoneFileTree.assertInsideRoot;
import static com.vcassistant.PhoneFileTree.copyRecursive;
import static com.vcassistant.PhoneFileTree.copyStream;
import static com.vcassistant.PhoneFileTree.copyStreamLimited;
import static com.vcassistant.PhoneFileTree.deleteRecursive;
import static com.vcassistant.PhoneFileTree.isPathInsideRoot;
import static com.vcassistant.PhoneFileTree.isSensitiveName;

import android.content.Context;
import android.media.MediaScannerConnection;
import android.os.Build;
import android.os.Environment;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;

import org.json.JSONArray;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/** 共享存储（MANAGE_EXTERNAL_STORAGE）读写、搜索、回收站与压缩实现。 */
final class PhoneAllFiles {
    private static final int MAX_PHONE_WRITE_BYTES = 5 * 1024 * 1024;
    private static final int MAX_INSPECT_ENTRIES = 20000;
    private static final int MAX_SEARCH_VISITED = 20000;
    private static final int MAX_SEARCH_RESULTS = 100;
    private static final int MAX_ZIP_ENTRIES = 20000;
    private static final long MAX_UNZIP_TOTAL_BYTES = 1024L * 1024 * 1024;
    private static final long MAX_SEARCH_CONTENT_BYTES = 512 * 1024;
    private static final String ALL_FILES_NOT_GRANTED = "ALL_FILES_ACCESS_NOT_GRANTED";

    private final Context context;

    PhoneAllFiles(Context context) {
        this.context = context;
    }

    private Context getContext() {
        return context;
    }

    boolean allFilesGranted() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
            && Environment.isExternalStorageManager();
    }

    File storageRoot() throws IOException {
        return Environment.getExternalStorageDirectory().getCanonicalFile();
    }

    String relativeToRoot(File root, File file) {
        String rel = file.getPath().substring(root.getPath().length());
        if (rel.startsWith(File.separator)) {
            rel = rel.substring(1);
        }
        return rel.replace(File.separatorChar, '/');
    }

    File resolvePhonePath(String input, boolean writable) throws IOException {
        if (!allFilesGranted()) {
            throw new IOException(ALL_FILES_NOT_GRANTED);
        }
        File root = storageRoot();
        String raw = input == null ? "" : input.trim();
        File target = raw.isEmpty() ? root : raw.startsWith("/") ? new File(raw) : new File(root, raw);
        File canonical = target.getCanonicalFile();
        String rootPath = root.getPath();
        String path = canonical.getPath();
        if (!isPathInsideRoot(rootPath, path)) {
            throw new IOException("路径不在手机存储范围内");
        }
        if (writable) {
            String rel = relativeToRoot(root, canonical);
            if (rel.equals("Android/data") || rel.startsWith("Android/data/")
                || rel.equals("Android/obb") || rel.startsWith("Android/obb/")
                || rel.equals("Android/media") || rel.startsWith("Android/media/")) {
                throw new IOException("该目录受系统保护，不能写入");
            }
        }
        return canonical;
    }

    JSObject allFilesStatus() {
        JSObject result = new JSObject();
        result.put("granted", allFilesGranted());
        return result;
    }

    File trashRoot() throws IOException {
        File dir = new File(getContext().getFilesDir(), "phone-trash");
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IOException("无法创建回收站目录");
        }
        return dir.getCanonicalFile();
    }

    InspectResult inspectRecursive(File root, File target) throws IOException {
        InspectResult result = new InspectResult();
        inspectInto(root, target, "", result);
        return result;
    }

    void inspectInto(File root, File file, String rel, InspectResult out) throws IOException {
        assertInsideRoot(root, file);
        if (out.fileCount > MAX_INSPECT_ENTRIES) {
            out.truncated = true;
            return;
        }
        if (isSensitiveName(file.getName())) {
            out.sensitiveCount += 1;
            if (out.sensitiveFiles.size() < 20) {
                out.sensitiveFiles.add(rel.isEmpty() ? file.getName() : rel);
            }
        }
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    String childRel = rel.isEmpty() ? child.getName() : rel + "/" + child.getName();
                    inspectInto(root, child, childRel, out);
                }
            }
        } else if (file.isFile()) {
            out.fileCount += 1;
            out.totalBytes += file.length();
        }
    }

    File moveToTrash(File target) throws IOException {
        File trashDir = new File(trashRoot(), System.currentTimeMillis() + "-" + UUID.randomUUID());
        if (!trashDir.mkdirs()) {
            throw new IOException("无法创建回收站条目");
        }
        String name = target.getName().isEmpty() ? "item" : target.getName();
        File dest = new File(trashDir, name);
        try {
            Files.move(target.toPath(), dest.toPath());
        } catch (IOException moveError) {
            copyRecursive(storageRoot(), target, dest);
            deleteRecursive(storageRoot(), target);
        }
        return dest;
    }

    void pruneEmptyTrashEntry(File trash, File target) throws IOException {
        File parent = target.getParentFile();
        if (parent == null || parent.equals(trash) || !isPathInsideRoot(trash.getPath(), parent.getPath())) {
            return;
        }
        String[] children = parent.list();
        if (children != null && children.length == 0) {
            Files.deleteIfExists(parent.toPath());
        }
    }

    void searchInto(File root, File dir, String needleLower, boolean includeContent,
                            List<SearchHit> hits, int[] visited) {
        if (hits.size() >= MAX_SEARCH_RESULTS || visited[0] >= MAX_SEARCH_VISITED) {
            return;
        }
        File[] children = dir.listFiles();
        if (children == null) {
            return;
        }
        Arrays.sort(children, (a, b) -> a.getName().compareTo(b.getName()));
        for (File child : children) {
            if (hits.size() >= MAX_SEARCH_RESULTS || visited[0] >= MAX_SEARCH_VISITED) {
                return;
            }
            try {
                assertInsideRoot(root, child);
            } catch (IOException outsideRoot) {
                continue;
            }
            visited[0] += 1;
            boolean nameMatches = child.getName().toLowerCase(Locale.ROOT).contains(needleLower);
            String snippet = null;
            if (includeContent && child.isFile() && child.length() <= MAX_SEARCH_CONTENT_BYTES) {
                snippet = searchContent(child, needleLower);
            }
            if (nameMatches || snippet != null) {
                SearchHit hit = new SearchHit();
                hit.file = child;
                hit.snippet = snippet;
                hits.add(hit);
            }
            if (child.isDirectory()) {
                searchInto(root, child, needleLower, includeContent, hits, visited);
            }
        }
    }

    String searchContent(File file, String needleLower) {
        try {
            byte[] bytes = Files.readAllBytes(file.toPath());
            int bom = WorkspaceFileStore.textBomLength(bytes, bytes.length);
            int sampleLength = Math.min(bytes.length, bom + 8192);
            Charset charset = bom > 0
                ? WorkspaceFileStore.bomCharset(bytes)
                : WorkspaceFileStore.detectTextCharset(bytes, 0, sampleLength);
            if (charset == null) {
                return null;
            }
            String text = new String(bytes, bom, bytes.length - bom, charset);
            int index = text.toLowerCase(Locale.ROOT).indexOf(needleLower);
            if (index < 0) {
                return null;
            }
            int start = text.lastIndexOf('\n', index) + 1;
            int end = text.indexOf('\n', index);
            if (end < 0) {
                end = text.length();
            }
            String line = text.substring(start, end).trim();
            return line.length() > 200 ? line.substring(0, 200) : line;
        } catch (IOException unreadable) {
            return null;
        }
    }

    void zipRecursive(File root, File source, String entryName, ZipOutputStream out,
                              int[] entries, long[] totalBytes) throws IOException {
        entries[0] += 1;
        if (entries[0] > MAX_ZIP_ENTRIES) {
            throw new IOException("条目数超过上限 " + MAX_ZIP_ENTRIES);
        }
        if (source.isDirectory()) {
            out.putNextEntry(new ZipEntry(entryName + "/"));
            out.closeEntry();
            File[] children = source.listFiles();
            if (children != null) {
                Arrays.sort(children, (a, b) -> a.getName().compareTo(b.getName()));
                for (File child : children) {
                    assertInsideRoot(root, child);
                    zipRecursive(root, child, entryName + "/" + child.getName(), out, entries, totalBytes);
                }
            }
        } else {
            assertInsideRoot(root, source);
            out.putNextEntry(new ZipEntry(entryName));
            try (InputStream in = Files.newInputStream(source.toPath())) {
                totalBytes[0] += copyStream(in, out);
            }
            out.closeEntry();
        }
    }


    void deleteQuietlyTree(File root, File target) {
        try {
            deleteRecursive(root, target);
        } catch (IOException ignored) {
            // 半成品清理失败不掩盖原始错误
        }
    }

    private static final class InspectResult {
        int fileCount;
        long totalBytes;
        int sensitiveCount;
        final List<String> sensitiveFiles = new ArrayList<>();
        boolean truncated;
    }

    private static final class SearchHit {
        File file;
        String snippet;
    }

    JSObject inspectPhonePath(PluginCall call) throws Exception {
        File root = storageRoot();
        File target = resolvePhonePath(call.getString("path", ""), false);
        if (!target.exists()) {
            throw new IOException("路径不存在");
        }
        InspectResult info = inspectRecursive(root, target);
        JSONArray sensitive = new JSONArray();
        for (String s : info.sensitiveFiles) {
            sensitive.put(s);
        }
        JSObject result = new JSObject();
        result.put("path", relativeToRoot(root, target));
        result.put("isDirectory", target.isDirectory());
        result.put("fileCount", info.fileCount);
        result.put("totalBytes", info.totalBytes);
        result.put("sensitiveCount", info.sensitiveCount);
        result.put("sensitiveFiles", sensitive);
        result.put("truncated", info.truncated);
        return result;
    }

    JSObject restorePhonePath(PluginCall call) throws Exception {
        File trash = trashRoot();
        File source = new File(call.getString("trashPath", "")).getCanonicalFile();
        if (!isPathInsideRoot(trash.getPath(), source.getPath())) {
            throw new IOException("回收站路径无效");
        }
        if (!source.exists()) {
            throw new IOException("回收站条目不存在或已被清理");
        }
        File dest = resolvePhonePath(call.getString("toPath", ""), true);
        boolean overwrite = Boolean.TRUE.equals(call.getBoolean("overwrite"));
        if (dest.exists()) {
            if (!overwrite) {
                throw new IOException("目标路径已存在");
            }
            moveToTrash(dest);
        }
        File parent = dest.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IOException("无法创建目标父目录");
        }
        try {
            Files.move(source.toPath(), dest.toPath());
        } catch (IOException moveError) {
            copyRecursive(trash, source, dest);
            deleteRecursive(trash, source);
        }
        pruneEmptyTrashEntry(trash, source);
        JSObject result = new JSObject();
        result.put("path", relativeToRoot(storageRoot(), dest));
        return result;
    }

    JSObject purgePhoneTrash(PluginCall call) throws Exception {
        File trash = trashRoot();
        File target = new File(call.getString("trashPath", "")).getCanonicalFile();
        if (!isPathInsideRoot(trash.getPath(), target.getPath()) || target.equals(trash)) {
            throw new IOException("回收站路径无效");
        }
        if (target.exists()) {
            deleteRecursive(trash, target);
            pruneEmptyTrashEntry(trash, target);
        }
        JSObject result = new JSObject();
        result.put("purged", true);
        return result;
    }

    JSObject searchPhonePath(PluginCall call) throws Exception {
        File root = storageRoot();
        String query = call.getString("query", "").trim();
        if (query.isEmpty()) {
            throw new IOException("query 不能为空");
        }
        File target = resolvePhonePath(call.getString("path", ""), false);
        if (!target.exists()) {
            throw new IOException("路径不存在");
        }
        boolean includeContent = Boolean.TRUE.equals(call.getBoolean("content"));
        String needle = query.toLowerCase(Locale.ROOT);
        List<SearchHit> hits = new ArrayList<>();
        int[] visited = {0};
        if (target.isDirectory()) {
            searchInto(root, target, needle, includeContent, hits, visited);
        } else {
            visited[0] = 1;
            boolean nameMatches = target.getName().toLowerCase(Locale.ROOT).contains(needle);
            String snippet = includeContent && target.length() <= MAX_SEARCH_CONTENT_BYTES
                ? searchContent(target, needle) : null;
            if (nameMatches || snippet != null) {
                SearchHit hit = new SearchHit();
                hit.file = target;
                hit.snippet = snippet;
                hits.add(hit);
            }
        }
        JSONArray results = new JSONArray();
        for (SearchHit hit : hits) {
            JSObject item = new JSObject();
            item.put("path", relativeToRoot(root, hit.file));
            item.put("name", hit.file.getName());
            item.put("isDirectory", hit.file.isDirectory());
            item.put("size", hit.file.length());
            if (hit.snippet != null) {
                item.put("snippet", hit.snippet);
            }
            results.put(item);
        }
        JSObject result = new JSObject();
        result.put("path", relativeToRoot(root, target));
        result.put("query", query);
        result.put("results", results);
        result.put("visited", visited[0]);
        result.put("truncated", hits.size() >= MAX_SEARCH_RESULTS
            || visited[0] >= MAX_SEARCH_VISITED);
        return result;
    }

    JSObject listPhonePath(PluginCall call) throws Exception {
        File root = storageRoot();
        File dir = resolvePhonePath(call.getString("path", ""), false);
        if (!dir.exists()) {
            throw new IOException("目录不存在");
        }
        if (!dir.isDirectory()) {
            throw new IOException("不是目录");
        }
        File[] children = dir.listFiles();
        List<File> files = new ArrayList<>();
        if (children != null) {
            files.addAll(Arrays.asList(children));
        }
        files.sort(Comparator
            .comparing((File f) -> !f.isDirectory())
            .thenComparing(f -> f.getName().toLowerCase()));
        JSONArray entries = new JSONArray();
        boolean truncated = false;
        for (File child : files) {
            if (entries.length() >= FileAccessPlugin.MAX_LIST_ENTRIES) {
                truncated = true;
                break;
            }
            JSObject item = new JSObject();
            item.put("name", child.getName());
            item.put("path", child.getAbsolutePath());
            item.put("relativePath", relativeToRoot(root, child));
            item.put("isDirectory", child.isDirectory());
            item.put("size", child.isFile() ? child.length() : 0);
            item.put("modifiedAt", child.lastModified());
            item.put("mimeType", child.isDirectory()
                ? "inode/directory"
                : WorkspaceFileStore.mimeType(child));
            entries.put(item);
        }
        JSObject result = new JSObject();
        result.put("path", relativeToRoot(root, dir));
        result.put("entries", entries);
        result.put("truncated", truncated);
        return result;
    }

    JSObject readPhoneText(PluginCall call) throws Exception {
        File file = resolvePhonePath(call.getString("path", ""), false);
        if (!file.exists() || !file.isFile()) {
            throw new IOException("文件不存在");
        }
        int maxBytes = Math.max(1024, Math.min(FileAccessPlugin.MAX_PHONE_READ_BYTES,
            call.getInt("maxBytes", FileAccessPlugin.MAX_PHONE_READ_BYTES)));
        long offset = Math.max(0L, call.getInt("offset", 0));
        long available = Math.max(0L, file.length() - offset);
        int length = (int) Math.min(available, maxBytes);
        byte[] bytes = new byte[length];
        if (length > 0) {
            try (RandomAccessFile input = new RandomAccessFile(file, "r")) {
                input.seek(offset);
                input.readFully(bytes);
            }
        }
        boolean atStart = offset == 0;
        int bom = atStart ? WorkspaceFileStore.textBomLength(bytes, bytes.length) : 0;
        String charsetKey = relativeToRoot(storageRoot(), file) + "|" + file.length() + "|" + file.lastModified();
        Charset charset = WorkspaceFileStore.resolveTextCharsetForChunk(
            charsetKey, atStart, bom, bytes
        );
        if (charset == null) {
            throw new IOException("该文件不是 UTF-8/GB18030/UTF-16 文本，请用 import_phone_file 导入后读取");
        }
        int decodedLength = bom + WorkspaceFileStore.strictDecodedLength(bytes, bom, bytes.length - bom, charset);
        String content;
        if (decodedLength >= bom) {
            content = new String(bytes, bom, decodedLength - bom, charset);
        } else {
            // 样本可读但块中部有坏字节：宽容解码整块，避免单个坏字节堵死后续内容
            decodedLength = bytes.length;
            content = new String(bytes, bom, bytes.length - bom, charset);
        }
        long nextOffset = offset + decodedLength;
        boolean truncated = nextOffset < file.length();
        if (truncated) {
            content += "\n\n[文件还有后续内容；使用 offset=" + nextOffset + " 继续读取]";
        }
        JSObject result = new JSObject();
        result.put("path", relativeToRoot(storageRoot(), file));
        result.put("content", content);
        result.put("size", file.length());
        result.put("offset", offset);
        result.put("nextOffset", nextOffset);
        result.put("hasMore", truncated);
        result.put("truncated", truncated);
        result.put("encoding", charset.name());
        return result;
    }

    JSObject writePhoneText(PluginCall call) throws Exception {
        File file = resolvePhonePath(call.getString("path", ""), true);
        String content = call.getString("content", "");
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_PHONE_WRITE_BYTES) {
            throw new IOException("单次写入不能超过 5MB");
        }
        boolean overwrite = Boolean.TRUE.equals(call.getBoolean("overwrite"));
        if (file.exists() && !overwrite) {
            throw new IOException("目标文件已存在，设置 overwrite=true 才可覆盖");
        }
        String backupPath = null;
        if (file.exists() && file.isFile()) {
            File backupDir = new File(trashRoot(), "backups-" + System.currentTimeMillis() + "-" + UUID.randomUUID());
            if (!backupDir.mkdirs()) {
                throw new IOException("无法创建备份目录");
            }
            File backup = new File(backupDir, file.getName());
            Files.copy(file.toPath(), backup.toPath());
            backupPath = backup.getAbsolutePath();
        }
        File parent = file.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IOException("无法创建父目录");
        }
        Files.write(file.toPath(), bytes);
        JSObject result = new JSObject();
        result.put("path", relativeToRoot(storageRoot(), file));
        result.put("size", file.length());
        result.put("backedUp", backupPath != null);
        if (backupPath != null) {
            result.put("backupPath", backupPath);
        }
        return result;
    }

    JSObject movePhonePath(PluginCall call) throws Exception {
        File root = storageRoot();
        File from = resolvePhonePath(call.getString("from", ""), false);
        File to = resolvePhonePath(call.getString("to", ""), true);
        if (!from.exists()) {
            throw new IOException("源路径不存在");
        }
        if (from.isDirectory() && isPathInsideRoot(from.getPath(), to.getPath())) {
            throw new IOException("目标路径不能位于源目录内部");
        }
        if (to.exists()) {
            throw new IOException("目标路径已存在");
        }
        File parent = to.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IOException("无法创建目标父目录");
        }
        if (from.isDirectory()) {
            copyRecursive(root, from, to);
            deleteRecursive(root, from);
        } else if (!from.renameTo(to)) {
            Files.copy(from.toPath(), to.toPath());
            Files.delete(from.toPath());
        }
        JSObject result = new JSObject();
        result.put("from", relativeToRoot(root, from));
        result.put("to", relativeToRoot(root, to));
        return result;
    }

    JSObject copyPhonePath(PluginCall call) throws Exception {
        File root = storageRoot();
        File from = resolvePhonePath(call.getString("from", ""), false);
        File to = resolvePhonePath(call.getString("to", ""), true);
        if (!from.exists()) {
            throw new IOException("源路径不存在");
        }
        if (from.isDirectory() && isPathInsideRoot(from.getPath(), to.getPath())) {
            throw new IOException("目标路径不能位于源目录内部");
        }
        if (to.exists()) {
            throw new IOException("目标路径已存在");
        }
        InspectResult info = inspectRecursive(root, from);
        File parent = to.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IOException("无法创建目标父目录");
        }
        try {
            copyRecursive(root, from, to);
        } catch (IOException copyError) {
            deleteQuietlyTree(root, to);
            throw copyError;
        }
        JSObject result = new JSObject();
        result.put("from", relativeToRoot(root, from));
        result.put("to", relativeToRoot(root, to));
        result.put("isDirectory", from.isDirectory());
        result.put("fileCount", info.fileCount);
        result.put("totalBytes", info.totalBytes);
        return result;
    }

    JSObject zipPhonePath(PluginCall call) throws Exception {
        File root = storageRoot();
        File from = resolvePhonePath(call.getString("from", ""), false);
        File to = resolvePhonePath(call.getString("to", ""), true);
        if (!from.exists()) {
            throw new IOException("源路径不存在");
        }
        if (from.isDirectory() && isPathInsideRoot(from.getPath(), to.getPath())) {
            throw new IOException("压缩包不能放在源目录内部");
        }
        if (to.exists()) {
            throw new IOException("目标路径已存在");
        }
        File parent = to.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IOException("无法创建目标父目录");
        }
        int[] entries = {0};
        long[] totalBytes = {0};
        try (ZipOutputStream out = new ZipOutputStream(new FileOutputStream(to))) {
            zipRecursive(root, from, from.getName(), out, entries, totalBytes);
        } catch (IOException zipError) {
            WorkspaceFileStore.deleteQuietly(to);
            throw zipError;
        }
        JSObject result = new JSObject();
        result.put("from", relativeToRoot(root, from));
        result.put("to", relativeToRoot(root, to));
        result.put("isDirectory", from.isDirectory());
        result.put("entryCount", entries[0]);
        result.put("totalBytes", totalBytes[0]);
        result.put("archiveBytes", to.length());
        return result;
    }

    JSObject unzipPhonePath(PluginCall call) throws Exception {
        File root = storageRoot();
        File from = resolvePhonePath(call.getString("from", ""), false);
        File to = resolvePhonePath(call.getString("to", ""), true);
        if (!from.exists() || !from.isFile()) {
            throw new IOException("压缩包不存在");
        }
        if (to.exists()) {
            throw new IOException("目标路径已存在");
        }
        // ZipInputStream 对非 zip 输入会静默返回空条目，先验 PK 签名再解压
        byte[] signature = new byte[4];
        int signatureBytes = 0;
        try (InputStream in = Files.newInputStream(from.toPath())) {
            int read;
            while (signatureBytes < signature.length && (read = in.read(signature, signatureBytes, signature.length - signatureBytes)) >= 0) {
                signatureBytes += read;
            }
        }
        boolean zipSignature = signatureBytes == signature.length && signature[0] == 'P' && signature[1] == 'K'
            && (signature[2] == 3 && signature[3] == 4
                || signature[2] == 5 && signature[3] == 6
                || signature[2] == 7 && signature[3] == 8);
        if (!zipSignature) {
            throw new IOException("不是有效的 zip 压缩包");
        }
        File parent = to.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IOException("无法创建目标父目录");
        }
        if (!to.mkdirs() && !to.isDirectory()) {
            throw new IOException("无法创建目标目录");
        }
        int entries = 0;
        long totalBytes = 0;
        try (ZipInputStream in = new ZipInputStream(new FileInputStream(from), WorkspaceFileStore.GB18030)) {
            ZipEntry entry;
            while ((entry = in.getNextEntry()) != null) {
                entries += 1;
                if (entries > MAX_ZIP_ENTRIES) {
                    throw new IOException("压缩包条目数超过上限 " + MAX_ZIP_ENTRIES);
                }
                File target = new File(to, entry.getName()).getCanonicalFile();
                if (!isPathInsideRoot(to.getPath(), target.getPath())) {
                    throw new IOException("压缩包条目越界，已拒绝解压：" + entry.getName());
                }
                if (entry.isDirectory()) {
                    target.mkdirs();
                    continue;
                }
                File entryParent = target.getParentFile();
                if (entryParent != null && !entryParent.exists()) {
                    entryParent.mkdirs();
                }
                long remaining = MAX_UNZIP_TOTAL_BYTES - totalBytes;
                try (OutputStream out = Files.newOutputStream(target.toPath())) {
                    totalBytes += copyStreamLimited(in, out, remaining);
                }
            }
        } catch (ZipException notZip) {
            deleteQuietlyTree(root, to);
            throw new IOException("不是有效的 zip 压缩包");
        } catch (IOException unzipError) {
            deleteQuietlyTree(root, to);
            throw unzipError;
        }
        JSObject result = new JSObject();
        result.put("from", relativeToRoot(root, from));
        result.put("to", relativeToRoot(root, to));
        result.put("entryCount", entries);
        result.put("totalBytes", totalBytes);
        return result;
    }

    JSObject deletePhonePath(PluginCall call) throws Exception {
        File root = storageRoot();
        File target = resolvePhonePath(call.getString("path", ""), true);
        if (target.equals(root)) {
            throw new IOException("不能删除存储根目录");
        }
        if (!target.exists()) {
            throw new IOException("路径不存在");
        }
        InspectResult info = inspectRecursive(root, target);
        List<String> deletedPaths = new ArrayList<>();
        collectDeletedPaths(target, deletedPaths, new int[]{1000});
        File trashed = moveToTrash(target);
        notifyMediaScanner(deletedPaths);
        JSONArray sensitive = new JSONArray();
        for (String s : info.sensitiveFiles) {
            sensitive.put(s);
        }
        JSObject result = new JSObject();
        result.put("path", relativeToRoot(root, target));
        result.put("deleted", true);
        result.put("trashed", true);
        result.put("trashPath", trashed.getAbsolutePath());
        result.put("fileCount", info.fileCount);
        result.put("totalBytes", info.totalBytes);
        result.put("sensitiveCount", info.sensitiveCount);
        result.put("sensitiveFiles", sensitive);
        return result;
    }

    JSObject mkdirPhone(PluginCall call) throws Exception {
        File dir = resolvePhonePath(call.getString("path", ""), true);
        if (dir.exists() && !dir.isDirectory()) {
            throw new IOException("该路径已存在且不是目录");
        }
        if (!dir.mkdirs() && !dir.isDirectory()) {
            throw new IOException("无法创建目录");
        }
        JSObject result = new JSObject();
        result.put("path", relativeToRoot(storageRoot(), dir));
        return result;
    }

    private boolean isProtectedStorageSubtree(File root, File file) {
        String relative = relativeToRoot(root, file);
        return relative.equals("Android/data") || relative.startsWith("Android/data/")
            || relative.equals("Android/obb") || relative.startsWith("Android/obb/")
            || relative.equals("Android/media") || relative.startsWith("Android/media/");
    }

    private void collectDeletedPaths(File file, List<String> paths, int[] remaining) {
        if (remaining[0] <= 0) {
            return;
        }
        paths.add(file.getAbsolutePath());
        remaining[0] -= 1;
        if (remaining[0] <= 0 || !file.isDirectory() || isSymbolicLink(file)) {
            return;
        }
        File[] children = file.listFiles();
        if (children == null) {
            return;
        }
        for (File child : children) {
            collectDeletedPaths(child, paths, remaining);
            if (remaining[0] <= 0) {
                return;
            }
        }
    }

    /** 通知媒体库移除已删除的共享存储路径，避免相册/文件管理器继续显示旧记录。 */
    private void notifyMediaScanner(List<String> absolutePaths) {
        if (absolutePaths.isEmpty()) {
            return;
        }
        try {
            MediaScannerConnection.scanFile(
                getContext(),
                absolutePaths.toArray(new String[0]),
                null,
                null
            );
        } catch (RuntimeException ignored) {
            // 媒体库通知失败不影响文件已移入回收站的事实
        }
    }

    private static boolean isSymbolicLink(File file) {
        try {
            return Files.isSymbolicLink(file.toPath());
        } catch (RuntimeException error) {
            return false;
        }
    }

    /**
     * 共享存储占用概览：一次遍历统计总量、顶层目录占用和大文件，供手动清理界面使用。
     * 遍历有数量和超时上限，达到上限时返回 truncated=true，不阻塞主线程。
     */
    JSObject analyzeStorage(PluginCall call) throws Exception {
        File root = storageRoot();
        int maxEntries = Math.max(500, Math.min(60000, call.getInt("maxEntries", 30000)));
        int timeoutMs = Math.max(1000, Math.min(20000, call.getInt("timeoutMs", 12000)));
        long deadline = System.currentTimeMillis() + timeoutMs;
        Map<String, long[]> topStats = new HashMap<>();
        List<File> allFiles = new ArrayList<>();
        File[] rootChildren = root.listFiles();
        List<File> ordered = new ArrayList<>();
        if (rootChildren != null) {
            ordered.addAll(Arrays.asList(rootChildren));
        }
        ordered.sort(Comparator
            .comparing((File file) -> !file.isDirectory())
            .thenComparing(file -> file.getName().toLowerCase(Locale.ROOT)));
        Deque<File> stack = new ArrayDeque<>(ordered);
        int visited = 0;
        long totalBytes = 0;
        int sensitiveCount = 0;
        boolean truncated = false;
        while (!stack.isEmpty()) {
            if (visited >= maxEntries || System.currentTimeMillis() > deadline) {
                truncated = true;
                break;
            }
            File current = stack.removeFirst();
            if (isProtectedStorageSubtree(root, current) || isSymbolicLink(current)) {
                continue;
            }
            visited += 1;
            if (current.isDirectory()) {
                File[] children = current.listFiles();
                if (children != null) {
                    Arrays.sort(children, (a, b) ->
                        a.getName().compareToIgnoreCase(b.getName()));
                    for (int i = children.length - 1; i >= 0; i -= 1) {
                        stack.addFirst(children[i]);
                    }
                }
                continue;
            }
            if (!current.isFile()) {
                continue;
            }
            long size = Math.max(0L, current.length());
            totalBytes += size;
            String relative = relativeToRoot(root, current);
            int slash = relative.indexOf('/');
            String topKey = slash > 0 ? relative.substring(0, slash) : "(root files)";
            long[] stats = topStats.computeIfAbsent(topKey, key -> new long[2]);
            stats[0] += size;
            stats[1] += 1;
            allFiles.add(current);
            if (isSensitiveName(current.getName())) {
                sensitiveCount += 1;
            }
        }
        List<Map.Entry<String, long[]>> topList = new ArrayList<>(topStats.entrySet());
        topList.sort((a, b) -> {
            int bySize = Long.compare(b.getValue()[0], a.getValue()[0]);
            return bySize != 0 ? bySize : a.getKey().compareTo(b.getKey());
        });
        JSONArray folders = new JSONArray();
        for (int i = 0; i < Math.min(12, topList.size()); i += 1) {
            Map.Entry<String, long[]> entry = topList.get(i);
            JSObject item = new JSObject();
            item.put("name", entry.getKey());
            item.put("path", "(root files)".equals(entry.getKey()) ? "" : entry.getKey());
            item.put("totalBytes", entry.getValue()[0]);
            item.put("fileCount", entry.getValue()[1]);
            folders.put(item);
        }
        allFiles.sort((a, b) -> Long.compare(b.length(), a.length()));
        JSONArray largeFiles = new JSONArray();
        for (int i = 0; i < Math.min(30, allFiles.size()); i += 1) {
            File file = allFiles.get(i);
            if (file.length() <= 0) {
                continue;
            }
            JSObject item = new JSObject();
            item.put("path", relativeToRoot(root, file));
            item.put("name", file.getName());
            item.put("size", file.length());
            item.put("modifiedAt", file.lastModified());
            item.put("mimeType", WorkspaceFileStore.mimeType(file));
            largeFiles.put(item);
        }
        JSObject result = new JSObject();
        result.put("totalBytes", totalBytes);
        result.put("fileCount", allFiles.size());
        result.put("entries", visited);
        result.put("truncated", truncated);
        result.put("sensitiveCount", sensitiveCount);
        result.put("topFolders", folders);
        result.put("largeFiles", largeFiles);
        return result;
    }
}
