package com.vcassistant;

import static com.vcassistant.PhoneFileTree.mountPathSegments;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.provider.DocumentsContract;

import androidx.activity.result.ActivityResult;
import androidx.documentfile.provider.DocumentFile;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

/** 会话绑定的只读 SAF 手机文件夹（授权记录、目录浏览、限长文本读取）。 */
final class PhoneMounts {
    private final FileAccessPlugin plugin;
    private final Context context;
    private static final String MOUNT_PREFS = "vc-assistant-workspace-mounts";
    private static final String KEY_MOUNTS = "mounts";
    private static final int MAX_MOUNTS = 20;
    private static final long MAX_MOUNT_FILE_BYTES = 25L * 1024 * 1024;

    PhoneMounts(FileAccessPlugin plugin, Context context) {
        this.plugin = plugin;
        this.context = context;
    }

    private Context getContext() {
        return context;
    }

    SharedPreferences mountPreferences() {
        return getContext().getSharedPreferences(MOUNT_PREFS, android.content.Context.MODE_PRIVATE);
    }

    synchronized List<JSONObject> loadMountRecords() throws IOException {
        String raw = mountPreferences().getString(KEY_MOUNTS, "");
        List<JSONObject> records = new ArrayList<>();
        if (raw == null || raw.isEmpty()) {
            return records;
        }
        try {
            JSONArray array = new JSONArray(raw);
            for (int i = 0; i < array.length(); i += 1) {
                JSONObject item = array.optJSONObject(i);
                if (item == null) {
                    throw new IOException("已保存的手机文件夹记录格式无效");
                }
                if (item.optString("id", "").isEmpty() || item.optString("uri", "").isEmpty()) {
                    throw new IOException("已保存的手机文件夹记录缺少必要字段");
                }
                records.add(item);
            }
            return records;
        } catch (org.json.JSONException error) {
            throw new IOException("无法解析已保存的手机文件夹记录", error);
        }
    }

    synchronized void saveMountRecords(List<JSONObject> records) throws IOException {
        JSONArray array = new JSONArray();
        for (JSONObject record : records) {
            array.put(record);
        }
        if (!mountPreferences().edit().putString(KEY_MOUNTS, array.toString()).commit()) {
            throw new IOException("无法保存手机文件夹授权记录");
        }
    }

    static JSONObject findMountRecord(List<JSONObject> records, String id) {
        if (id == null || id.isEmpty()) {
            return null;
        }
        for (JSONObject record : records) {
            if (id.equals(record.optString("id", ""))) {
                return record;
            }
        }
        return null;
    }

    static JSONObject findMountRecordByUri(List<JSONObject> records, String uri) {
        for (JSONObject record : records) {
            if (uri.equals(record.optString("uri", ""))) {
                return record;
            }
        }
        return null;
    }

    static String mountTreeUriValue(JSONObject record) throws IOException {
        String value = record.optString("uri", "");
        if (!DocumentsContract.isTreeUri(Uri.parse(value))) {
            throw new IOException("手机文件夹地址无效，请移除该授权后重新选择");
        }
        return value;
    }

    JSObject mountData(JSONObject record) {
        JSObject item = new JSObject();
        item.put("id", record.optString("id", ""));
        String name = record.optString("name", "手机文件夹");
        Uri treeUri = Uri.parse(record.optString("uri", ""));
        if (!DocumentsContract.isTreeUri(treeUri) || !plugin.hasPersistedReadPermission(treeUri)) {
            item.put("name", name);
            item.put("status", "revoked");
            return item;
        }
        try {
            DocumentFile root = DocumentFile.fromTreeUri(getContext(), treeUri);
            if (root == null || !root.isDirectory() || !root.canRead()) {
                item.put("name", name);
                item.put("status", "unavailable");
                return item;
            }
            String currentName = root.getName();
            item.put("name", currentName == null || currentName.trim().isEmpty() ? name : currentName);
            item.put("status", "ok");
        } catch (RuntimeException error) {
            item.put("name", name);
            item.put("status", "unavailable");
        }
        return item;
    }

    JSONObject requireMountRecord(String id) throws IOException {
        JSONObject record = findMountRecord(loadMountRecords(), id);
        if (record == null) {
            throw new IOException("未找到该手机文件夹授权，可能已在其他会话中移除，请重新选择");
        }
        return record;
    }

    DocumentFile requireMountRoot(JSONObject record) throws IOException {
        String uriValue = mountTreeUriValue(record);
        Uri treeUri = Uri.parse(uriValue);
        if (!plugin.hasPersistedReadPermission(treeUri)) {
            throw new IOException("手机文件夹授权已失效，请在会话工作区中重新选择该文件夹");
        }
        DocumentFile root;
        try {
            root = DocumentFile.fromTreeUri(getContext(), treeUri);
        } catch (RuntimeException error) {
            throw new IOException("无法访问手机文件夹，请在会话工作区中重新选择该文件夹", error);
        }
        if (root == null || !root.isDirectory() || !root.canRead()) {
            throw new IOException("无法读取手机文件夹（可能已移动、删除或存储不可用），请在会话工作区中重新选择");
        }
        return root;
    }

    void releasePersistableReadOrIgnore(String uriValue) {
        try {
            getContext().getContentResolver().releasePersistableUriPermission(
                Uri.parse(uriValue),
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            );
        } catch (SecurityException | IllegalArgumentException ignored) {
            // 系统可能已收回该授权，释放失败不影响移除本地记录。
        }
    }

    static boolean isSafeMountName(String name) {
        return name != null
            && !name.trim().isEmpty()
            && !".".equals(name)
            && !"..".equals(name)
            && name.indexOf('/') < 0
            && name.indexOf('\\') < 0
            && name.indexOf('\0') < 0;
    }

    DocumentFile resolveMountFile(DocumentFile root, String relativePath) throws IOException {
        DocumentFile current = root;
        for (String segment : mountPathSegments(relativePath)) {
            if (!current.isDirectory()) {
                throw new IOException("手机文件夹路径不是目录：" + relativePath);
            }
            DocumentFile child;
            try {
                child = current.findFile(segment);
            } catch (RuntimeException error) {
                throw new IOException("读取手机文件夹失败，请重试或重新选择文件夹", error);
            }
            if (child == null) {
                throw new IOException("手机文件夹中不存在该路径：" + relativePath);
            }
            current = child;
        }
        return current;
    }

    JSObject listMounts(PluginCall call) throws Exception {
        JSONArray mounts = new JSONArray();
        for (JSONObject record : loadMountRecords()) {
            mounts.put(mountData(record));
        }
        JSObject result = new JSObject();
        result.put("mounts", mounts);
        return result;
    }

    JSObject removeMount(PluginCall call) throws Exception {
        List<JSONObject> records = loadMountRecords();
        JSONObject target = findMountRecord(records, call.getString("id", ""));
        if (target == null) {
            throw new IOException("未找到该手机文件夹授权，可能已经移除");
        }
        String targetUri = target.optString("uri", "");
        records.remove(target);
        saveMountRecords(records);
        Uri legacy = plugin.storedFolderUri();
        boolean legacySame = legacy != null && targetUri.equals(legacy.toString());
        if (!legacySame && findMountRecordByUri(records, targetUri) == null) {
            releasePersistableReadOrIgnore(targetUri);
        }
        JSObject result = new JSObject();
        result.put("removed", true);
        return result;
    }

    JSObject listMountFiles(PluginCall call) throws Exception {
        String id = call.getString("id", "");
        String path = call.getString("path", "");
        DocumentFile root = requireMountRoot(requireMountRecord(id));
        DocumentFile directory = resolveMountFile(root, path);
        if (!directory.isDirectory() || !directory.canRead()) {
            throw new IOException("手机文件夹路径不是可读取的目录：" + path);
        }
        DocumentFile[] children;
        try {
            children = directory.listFiles();
        } catch (RuntimeException error) {
            throw new IOException("读取手机文件夹目录失败", error);
        }
        List<DocumentFile> sorted = new ArrayList<>(Arrays.asList(children));
        sorted.sort(Comparator
            .comparing((DocumentFile file) -> !file.isDirectory())
            .thenComparing(file -> {
                String name = file.getName();
                return name == null ? "" : name.toLowerCase(Locale.ROOT);
            }));
        JSONArray entries = new JSONArray();
        boolean truncated = false;
        for (DocumentFile child : sorted) {
            String name = child.getName();
            if (!isSafeMountName(name)) {
                continue;
            }
            if (entries.length() >= FileAccessPlugin.MAX_LIST_ENTRIES) {
                truncated = true;
                break;
            }
            boolean isDirectory = child.isDirectory();
            JSObject item = new JSObject();
            item.put("name", name);
            item.put("path", path.isEmpty() ? name : path + "/" + name);
            item.put("type", isDirectory ? "directory" : "file");
            item.put("size", isDirectory ? 0 : Math.max(0, child.length()));
            item.put("modifiedAt", child.lastModified());
            entries.put(item);
        }
        JSObject result = new JSObject();
        result.put("path", path);
        result.put("entries", entries);
        result.put("truncated", truncated);
        return result;
    }

    JSObject readMountText(PluginCall call) throws Exception {
        String id = call.getString("id", "");
        String path = call.getString("path", "");
        if (path == null || path.isEmpty()) {
            throw new IOException("请提供手机文件夹内的文件路径");
        }
        DocumentFile root = requireMountRoot(requireMountRecord(id));
        DocumentFile file = resolveMountFile(root, path);
        if (!file.isFile() || file.isVirtual() || !file.canRead()) {
            throw new IOException("目标不是可读取的普通文件：" + path);
        }
        long declaredSize = file.length();
        if (declaredSize > MAX_MOUNT_FILE_BYTES) {
            throw new IOException("文件超过 25MB，暂不支持直接读取；请在手机文件功能中导入后再处理");
        }
        int maxBytes = Math.max(1024, Math.min(FileAccessPlugin.MAX_PHONE_READ_BYTES, call.getInt("maxBytes", FileAccessPlugin.MAX_PHONE_READ_BYTES)));
        long offset = Math.max(0L, call.getInt("offset", 0));
        byte[] buffer = new byte[maxBytes];
        int bytesRead = 0;
        boolean extraByte = false;
        try (InputStream input = getContext().getContentResolver().openInputStream(file.getUri())) {
            if (input == null) {
                throw new IOException("无法打开手机文件");
            }
            long remainingSkip = offset;
            while (remainingSkip > 0) {
                long skipped = input.skip(remainingSkip);
                if (skipped <= 0) {
                    if (input.read() < 0) {
                        break;
                    }
                    remainingSkip -= 1;
                } else {
                    remainingSkip -= skipped;
                }
            }
            while (bytesRead < maxBytes) {
                int read = input.read(buffer, bytesRead, maxBytes - bytesRead);
                if (read < 0) {
                    break;
                }
                bytesRead += read;
            }
            if (bytesRead == maxBytes && input.read() >= 0) {
                extraByte = true;
            }
        } catch (IOException error) {
            throw error;
        } catch (RuntimeException error) {
            throw new IOException("读取手机文件失败", error);
        }
        byte[] bytes = new byte[bytesRead];
        System.arraycopy(buffer, 0, bytes, 0, bytesRead);
        boolean atStart = offset == 0;
        int bom = atStart ? WorkspaceFileStore.textBomLength(bytes, bytes.length) : 0;
        String charsetKey = "mount:" + id + "|" + path + "|" + declaredSize;
        Charset charset = WorkspaceFileStore.resolveTextCharsetForChunk(
            charsetKey, atStart, bom, bytes
        );
        if (charset == null) {
            throw new IOException("该文件不是 UTF-8/GB18030/UTF-16 文本，暂不支持直接读取；请在手机文件功能中导入后处理");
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
        boolean truncated = extraByte || decodedLength < bytes.length;
        if (truncated) {
            content += "\n\n[文件还有后续内容；使用 offset=" + nextOffset + " 继续读取]";
        }
        long reportedSize = Math.max(declaredSize, offset + bytesRead + (extraByte ? 1 : 0));
        JSObject result = new JSObject();
        result.put("path", path);
        result.put("content", content);
        result.put("size", reportedSize);
        result.put("offset", offset);
        result.put("nextOffset", nextOffset);
        result.put("hasMore", truncated);
        result.put("truncated", truncated);
        result.put("encoding", charset.name());
        return result;
    }

    void onMountSelected(PluginCall call, ActivityResult result) {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }
        Uri treeUri = result.getData().getData();
        if (treeUri == null || !DocumentsContract.isTreeUri(treeUri)) {
            call.reject("系统返回的手机文件夹无效，请重新选择");
            return;
        }
        boolean grantTaken = false;
        try {
            getContext().getContentResolver().takePersistableUriPermission(
                treeUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            );
            grantTaken = true;
            DocumentFile root = DocumentFile.fromTreeUri(getContext(), treeUri);
            if (root == null || !root.isDirectory() || !root.canRead()) {
                throw new IOException("所选文件夹不可读取");
            }
            String displayName = root.getName();
            if (displayName == null || displayName.trim().isEmpty()) {
                displayName = "手机文件夹";
            }
            List<JSONObject> records = loadMountRecords();
            String replaceId = call.getString("replaceId", "");
            JSONObject replaced = findMountRecord(records, replaceId);
            JSONObject existing = findMountRecordByUri(records, treeUri.toString());
            JSONObject record;
            if (existing != null) {
                record = existing;
            } else {
                if (records.size() >= MAX_MOUNTS) {
                    throw new IOException("最多授权 " + MAX_MOUNTS + " 个手机文件夹，请先移除不用的授权");
                }
                record = new JSONObject();
                record.put("id", "m" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
                record.put("uri", treeUri.toString());
                record.put("addedAt", System.currentTimeMillis());
                records.add(record);
            }
            String releaseUri = null;
            if (replaced != null && replaced != record) {
                String replacedUri = replaced.optString("uri", "");
                records.remove(replaced);
                Uri legacy = plugin.storedFolderUri();
                boolean legacySame = legacy != null && replacedUri.equals(legacy.toString());
                if (!legacySame && findMountRecordByUri(records, replacedUri) == null) {
                    releaseUri = replacedUri;
                }
            }
            record.put("name", displayName);
            saveMountRecords(records);
            if (releaseUri != null) {
                releasePersistableReadOrIgnore(releaseUri);
            }
            JSObject data = new JSObject();
            data.put("cancelled", false);
            data.put("mount", mountData(record));
            call.resolve(data);
        } catch (Exception error) {
            if (grantTaken) {
                try {
                    boolean stillUsed = findMountRecordByUri(loadMountRecords(), treeUri.toString()) != null;
                    Uri legacy = plugin.storedFolderUri();
                    boolean legacySame = legacy != null && treeUri.toString().equals(legacy.toString());
                    if (!stillUsed && !legacySame) {
                        releasePersistableReadOrIgnore(treeUri.toString());
                    }
                } catch (IOException ignored) {
                    // 记录读取失败时保留系统授权，避免误撤销其他会话正在使用的同一文件夹授权。
                }
            }
            call.reject("无法保存手机文件夹授权：" + error.getMessage());
        }
    }
}
