package com.vcassistant;


import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.documentfile.provider.DocumentFile;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.UUID;

/**
 * User-selected phone folders through Storage Access Framework.
 * No filesystem paths, broad storage permission, or arbitrary content URIs are accepted.
 */
@CapacitorPlugin(name = "FileAccess")
public class FileAccessPlugin extends Plugin {
    private static final String PREFS = "vc-assistant-phone-files";
    private static final String KEY_FOLDER_URI = "selected-folder-uri";
    private static final int DEFAULT_MAX_DEPTH = 6;
    private static final int DEFAULT_MAX_ENTRIES = 1000;
    private static final int DEFAULT_TIMEOUT_MS = 15_000;
    private static final int MAX_DEPTH = 8;
    private static final int MAX_ENTRIES = 2000;
    private static final int MAX_SCAN_MS = 30_000;
    private static final long MAX_IMPORT_BYTES = WorkspaceFileStore.MAX_PHONE_FILE_BYTES;
    static final int MAX_PHONE_READ_BYTES = 512 * 1024;
    static final int MAX_LIST_ENTRIES = 500;

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE);
    }

    Uri storedFolderUri() {
        String value = preferences().getString(KEY_FOLDER_URI, "");
        if (value.isEmpty()) {
            return null;
        }
        Uri uri = Uri.parse(value);
        return DocumentsContract.isTreeUri(uri) ? uri : null;
    }

    boolean hasPersistedReadPermission(Uri treeUri) {
        if (treeUri == null) {
            return false;
        }
        ContentResolver resolver = getContext().getContentResolver();
        for (android.content.UriPermission grant : resolver.getPersistedUriPermissions()) {
            if (treeUri.equals(grant.getUri()) && grant.isReadPermission()) {
                return true;
            }
        }
        return false;
    }

    private DocumentFile selectedRoot() throws IOException {
        Uri treeUri = storedFolderUri();
        if (!hasPersistedReadPermission(treeUri)) {
            throw new IOException("手机文件夹授权已失效，请重新选择");
        }
        DocumentFile root = DocumentFile.fromTreeUri(getContext(), treeUri);
        if (root == null || !root.isDirectory() || !root.canRead()) {
            throw new IOException("无法读取已选择的手机文件夹，请重新选择");
        }
        return root;
    }

    private JSObject folderData(DocumentFile root) {
        JSObject result = new JSObject();
        result.put("uri", root.getUri().toString());
        String name = root.getName();
        result.put("name", name == null || name.trim().isEmpty() ? "已选择的文件夹" : name);
        return result;
    }

    @PluginMethod
    public void chooseFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Uri previous = storedFolderUri();
        if (previous != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, previous);
        }
        try {
            startActivityForResult(call, intent, "onFolderSelected");
        } catch (Exception error) {
            call.reject("无法打开系统文件夹选择器：" + error.getMessage());
        }
    }

    @ActivityCallback
    protected void onFolderSelected(PluginCall call, ActivityResult result) {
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
        try {
            getContext().getContentResolver().takePersistableUriPermission(
                treeUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            );
            DocumentFile root = DocumentFile.fromTreeUri(getContext(), treeUri);
            if (root == null || !root.isDirectory() || !root.canRead()) {
                throw new IOException("所选文件夹不可读取");
            }
            Uri previous = storedFolderUri();
            preferences().edit().putString(KEY_FOLDER_URI, treeUri.toString()).apply();
            if (previous != null && !previous.equals(treeUri)) {
                try {
                    getContext().getContentResolver().releasePersistableUriPermission(
                        previous,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                    );
                } catch (SecurityException ignored) {
                    // The newly selected folder is already persisted; stale grants are harmless.
                }
            }
            JSObject data = new JSObject();
            data.put("cancelled", false);
            data.put("folder", folderData(root));
            call.resolve(data);
        } catch (Exception error) {
            try {
                getContext().getContentResolver().releasePersistableUriPermission(
                    treeUri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                );
            } catch (SecurityException ignored) {
                // The provider may not have issued a persistable grant.
            }
            call.reject("无法保存手机文件夹授权：" + error.getMessage());
        }
    }

    /**
     * 通用单文件选择（系统选择器）。WebView 的 input[type=file] 在部分厂商 ROM 上
     * 不弹选择器，导入导出这类用户主动操作走原生选择器更可靠。
     */
    @PluginMethod
    public void pickDocumentFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            org.json.JSONArray mimeTypes = call.getArray("mimeTypes");
            if (mimeTypes != null && mimeTypes.length() > 0) {
                String[] types = new String[mimeTypes.length()];
                for (int i = 0; i < mimeTypes.length(); i += 1) {
                    types[i] = mimeTypes.optString(i, "*/*");
                }
                intent.putExtra(Intent.EXTRA_MIME_TYPES, types);
            }
        } catch (Exception ignored) {
            // 类型过滤读不到时不限类型。
        }
        try {
            startActivityForResult(call, intent, "onDocumentPicked");
        } catch (Exception error) {
            call.reject("无法打开系统文件选择器：" + error.getMessage());
        }
    }

    @ActivityCallback
    protected void onDocumentPicked(PluginCall call, ActivityResult result) {
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null
            || result.getData().getData() == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }
        Uri uri = result.getData().getData();
        new Thread(() -> {
            try {
                String filename = "selected.zip";
                try (android.database.Cursor cursor = getContext().getContentResolver()
                    .query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) {
                        String name = cursor.getString(0);
                        if (name != null && !name.isEmpty()) {
                            filename = name;
                        }
                    }
                }
                long maxBytes = 100L * 1024 * 1024;
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                try (InputStream input = getContext().getContentResolver().openInputStream(uri)) {
                    if (input == null) {
                        throw new IOException("无法读取所选文件");
                    }
                    byte[] chunk = new byte[8192];
                    int read;
                    while ((read = input.read(chunk)) >= 0) {
                        if (buffer.size() + read > maxBytes) {
                            call.reject("所选文件超过 100MB，无法导入");
                            return;
                        }
                        buffer.write(chunk, 0, read);
                    }
                }
                JSObject data = new JSObject();
                data.put("cancelled", false);
                data.put("filename", filename);
                data.put("size", buffer.size());
                data.put("base64", Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP));
                call.resolve(data);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "读取所选文件失败" : error.getMessage());
            }
        }, "document-pick-read").start();
    }

    @PluginMethod
    public void getFolderStatus(PluginCall call) {
        try {
            JSObject result = new JSObject();
            Uri treeUri = storedFolderUri();
            if (!hasPersistedReadPermission(treeUri)) {
                result.put("selected", false);
                result.put("folder", null);
                call.resolve(result);
                return;
            }
            DocumentFile root = DocumentFile.fromTreeUri(getContext(), treeUri);
            boolean selected = root != null && root.isDirectory() && root.canRead();
            result.put("selected", selected);
            result.put("folder", selected ? folderData(root) : null);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "Cannot read folder status" : error.getMessage());
        }
    }

    @PluginMethod
    public void revokeFolder(PluginCall call) {
        Uri treeUri = storedFolderUri();
        if (treeUri != null) {
            try {
                getContext().getContentResolver().releasePersistableUriPermission(
                    treeUri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                );
            } catch (SecurityException ignored) {
                // It may already have been revoked from system settings.
            }
        }
        preferences().edit().remove(KEY_FOLDER_URI).apply();
        JSObject result = new JSObject();
        result.put("revoked", true);
        call.resolve(result);
    }

    private static final class ScanDirectory {
        final DocumentFile file;
        final String relativePath;
        final int depth;

        ScanDirectory(DocumentFile file, String relativePath, int depth) {
            this.file = file;
            this.relativePath = relativePath;
            this.depth = depth;
        }
    }

    private static String pathSegment(String name) {
        String safe = WorkspaceFileStore.safeName(name, "未命名");
        return safe.length() > 80 ? safe.substring(0, 80) : safe;
    }

    @PluginMethod
    public void scanFolder(PluginCall call) {
        new Thread(() -> {
            long startedAt = SystemClock.elapsedRealtime();
            try {
                int maxDepth = Math.max(1, Math.min(MAX_DEPTH, call.getInt("maxDepth", DEFAULT_MAX_DEPTH)));
                int maxEntries = Math.max(1, Math.min(MAX_ENTRIES, call.getInt("maxEntries", DEFAULT_MAX_ENTRIES)));
                int timeoutMs = Math.max(1000, Math.min(MAX_SCAN_MS, call.getInt("timeoutMs", DEFAULT_TIMEOUT_MS)));
                DocumentFile root = selectedRoot();
                Deque<ScanDirectory> pending = new ArrayDeque<>();
                pending.add(new ScanDirectory(root, "", 0));
                JSONArray entries = new JSONArray();
                boolean[] truncated = {false};
                String[] limitReason = {null};
                int[] visited = {0};

                while (!pending.isEmpty()) {
                    if (SystemClock.elapsedRealtime() - startedAt >= timeoutMs) {
                        truncated[0] = true;
                        limitReason[0] = "time";
                        break;
                    }
                    ScanDirectory directory = pending.removeFirst();
                    DocumentFile[] children = directory.file.listFiles();
                    if (SystemClock.elapsedRealtime() - startedAt >= timeoutMs) {
                        truncated[0] = true;
                        limitReason[0] = "time";
                        break;
                    }
                    for (DocumentFile child : children) {
                        if (SystemClock.elapsedRealtime() - startedAt >= timeoutMs) {
                            truncated[0] = true;
                            limitReason[0] = "time";
                            break;
                        }
                        visited[0] += 1;
                        if (visited[0] > maxEntries) {
                            truncated[0] = true;
                            limitReason[0] = "entries";
                            break;
                        }
                        String name = child.getName();
                        String displayName = name == null || name.trim().isEmpty() ? "未命名文件" : name;
                        String segment = pathSegment(displayName);
                        String relativePath = directory.relativePath.isEmpty()
                            ? segment
                            : directory.relativePath + "/" + segment;
                        if (child.isDirectory()) {
                            if (directory.depth + 1 >= maxDepth) {
                                if (!truncated[0]) {
                                    truncated[0] = true;
                                    limitReason[0] = "depth";
                                }
                            } else {
                                pending.addLast(new ScanDirectory(child, relativePath, directory.depth + 1));
                            }
                            continue;
                        }
                        if (!child.isFile()) {
                            continue;
                        }
                        JSObject item = new JSObject();
                        item.put("uri", child.getUri().toString());
                        item.put("name", displayName.length() > 255 ? displayName.substring(0, 255) : displayName);
                        String mimeType = child.getType();
                        item.put("mimeType", mimeType == null || mimeType.isEmpty()
                            ? "application/octet-stream"
                            : mimeType);
                        item.put("size", Math.max(0, child.length()));
                        item.put("relativePath", relativePath);
                        item.put("modifiedAt", child.lastModified());
                        item.put("depth", directory.depth + 1);
                        item.put("virtual", child.isVirtual());
                        entries.put(item);
                    }
                    if (truncated[0] && ("entries".equals(limitReason[0]) || "time".equals(limitReason[0]))) {
                        break;
                    }
                }

                JSObject result = new JSObject();
                result.put("folder", folderData(root));
                result.put("entries", entries);
                result.put("truncated", truncated[0]);
                result.put("limitReason", limitReason[0] == null ? JSONObject.NULL : limitReason[0]);
                result.put("durationMs", SystemClock.elapsedRealtime() - startedAt);
                result.put("scannedAt", System.currentTimeMillis());
                call.resolve(result);
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Cannot scan phone folder" : error.getMessage());
            }
        }, "phone-folder-scan").start();
    }

    /** 把手机文件复制进工作区 phone-files/：25MB 上限、60 秒超时、原子发布，SAF 导入与路径导入共用。 */
    private JSObject copyIntoWorkspace(InputStream input, long declaredSize, String rawName, String mimeType)
        throws IOException {
        if (declaredSize > MAX_IMPORT_BYTES) {
            throw new IOException("手机文件不能超过 25MB");
        }
        String name = WorkspaceFileStore.safeName(rawName, "phone-file.bin");
        File target = WorkspaceFileStore.resolve(
            getContext(),
            "phone-files/" + UUID.randomUUID() + "/" + name
        );
        WorkspaceFileStore.prepareNewFile(target);
        File part = WorkspaceFileStore.newPartFile(target);
        long written = 0;
        long startedAt = SystemClock.elapsedRealtime();
        try {
            try (InputStream source = input; FileOutputStream output = new FileOutputStream(part)) {
                byte[] buffer = new byte[16 * 1024];
                int read;
                while ((read = source.read(buffer)) != -1) {
                    written += read;
                    if (written > MAX_IMPORT_BYTES) {
                        throw new IOException("手机文件不能超过 25MB");
                    }
                    if (SystemClock.elapsedRealtime() - startedAt > 60_000) {
                        throw new IOException("手机文件复制超时，请重试");
                    }
                    output.write(buffer, 0, read);
                }
                output.flush();
                output.getFD().sync();
            }
            WorkspaceFileStore.publishNewFile(part, target);
            part = null;
        } finally {
            WorkspaceFileStore.deleteQuietly(part);
        }
        String resolvedMime = mimeType == null || mimeType.isEmpty()
            ? WorkspaceFileStore.mimeType(target) : mimeType;
        JSObject result = new JSObject();
        result.put("path", WorkspaceFileStore.relativePath(getContext(), target));
        result.put("name", name);
        result.put("size", written);
        result.put("mimeType", resolvedMime);
        result.put("importedAt", System.currentTimeMillis());
        return result;
    }

    @PluginMethod
    public void importPhoneFile(PluginCall call) {
        new Thread(() -> {
            try {
                String supplied = call.getString("uri", "");
                Uri sourceUri = Uri.parse(supplied);
                if (!"content".equals(sourceUri.getScheme()) || !DocumentsContract.isDocumentUri(getContext(), sourceUri)) {
                    throw new IOException("请选择扫描结果中的有效文件");
                }
                DocumentFile root = selectedRoot();
                Uri rootUri = DocumentsContract.buildDocumentUriUsingTree(
                    root.getUri(),
                    DocumentsContract.getTreeDocumentId(root.getUri())
                );
                if (rootUri.getAuthority() == null || !rootUri.getAuthority().equals(sourceUri.getAuthority())
                    || !DocumentsContract.isChildDocument(getContext().getContentResolver(), rootUri, sourceUri)) {
                    throw new IOException("该文件不在用户已选择的手机文件夹内");
                }
                DocumentFile source = DocumentFile.fromSingleUri(getContext(), sourceUri);
                if (source == null || !source.isFile() || source.isVirtual() || !source.canRead()) {
                    throw new IOException("该文件不可读取，或不是普通文件");
                }
                InputStream input = getContext().getContentResolver().openInputStream(sourceUri);
                if (input == null) {
                    throw new IOException("无法打开所选手机文件");
                }
                call.resolve(copyIntoWorkspace(input, source.length(), source.getName(), source.getType()));
            } catch (Exception error) {
                call.reject(error.getMessage() == null ? "Cannot import phone file" : error.getMessage());
            }
        }, "phone-file-import").start();
    }

    /** 直接把共享存储中的文件复制到工作区，供 read_phone_document 提取文字（PDF/Office/EPUB 等）。 */
    @PluginMethod
    public void importPhonePath(PluginCall call) {
        runAsync(call, "phone-import-path", () -> {
            File source = phoneAllFiles().resolvePhonePath(call.getString("path", ""), false);
            if (!source.isFile()) {
                throw new IOException("只能导入共享存储中的普通文件");
            }
            InputStream input = new FileInputStream(source);
            return copyIntoWorkspace(input, source.length(), source.getName(), null);
        });
    }

    // ---- 所有文件访问（MANAGE_EXTERNAL_STORAGE）直通读写 ----
    // 路径边界：只能落在共享存储根目录内；写操作拒绝 Android/data、obb、media 受保护目录。

    private PhoneAllFiles phoneAllFiles() {
        return new PhoneAllFiles(getContext());
    }

    private PhoneMounts phoneMounts() {
        return new PhoneMounts(this, getContext());
    }

    private interface PluginWork {
        JSObject run() throws Exception;
    }

    private void runAsync(PluginCall call, String threadName, PluginWork work) {
        new Thread(() -> {
            try {
                call.resolve(work.run());
            } catch (Exception error) {
                String message = error.getMessage() == null ? "手机文件操作失败" : error.getMessage();
                String code = ArchiveEngine.errorCode(error);
                if (code != null) {
                    call.reject(message, code, error);
                } else {
                    call.reject(message, error);
                }
            }
        }, threadName).start();
    }


    @PluginMethod
    public void inspectPhonePath(PluginCall call) {
        runAsync(call, "phone-inspect", () -> phoneAllFiles().inspectPhonePath(call));
    }

    @PluginMethod
    public void restorePhonePath(PluginCall call) {
        runAsync(call, "phone-restore", () -> phoneAllFiles().restorePhonePath(call));
    }

    @PluginMethod
    public void purgePhoneTrash(PluginCall call) {
        runAsync(call, "phone-purge", () -> phoneAllFiles().purgePhoneTrash(call));
    }

    @PluginMethod
    public void searchPhonePath(PluginCall call) {
        runAsync(call, "phone-search", () -> phoneAllFiles().searchPhonePath(call));
    }

    @PluginMethod
    public void getAllFilesStatus(PluginCall call) {
        call.resolve(phoneAllFiles().allFilesStatus());
    }

    @PluginMethod
    public void requestAllFilesAccess(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            startActivityForResult(call, intent, "onAllFilesAccessReturned");
        } catch (Exception error) {
            try {
                Intent fallback = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                fallback.setData(Uri.parse("package:" + getContext().getPackageName()));
                startActivityForResult(call, fallback, "onAllFilesAccessReturned");
            } catch (Exception fallbackError) {
                call.reject("无法打开所有文件访问设置：" + fallbackError.getMessage());
            }
        }
    }

    @ActivityCallback
    protected void onAllFilesAccessReturned(PluginCall call, ActivityResult result) {
        call.resolve(phoneAllFiles().allFilesStatus());
    }

    @PluginMethod
    public void listPhonePath(PluginCall call) {
        runAsync(call, "phone-list", () -> phoneAllFiles().listPhonePath(call));
    }

    @PluginMethod
    public void readPhoneText(PluginCall call) {
        runAsync(call, "phone-read", () -> phoneAllFiles().readPhoneText(call));
    }

    @PluginMethod
    public void writePhoneText(PluginCall call) {
        runAsync(call, "phone-write", () -> phoneAllFiles().writePhoneText(call));
    }

    @PluginMethod
    public void movePhonePath(PluginCall call) {
        runAsync(call, "phone-move", () -> phoneAllFiles().movePhonePath(call));
    }

    @PluginMethod
    public void copyPhonePath(PluginCall call) {
        runAsync(call, "phone-copy", () -> phoneAllFiles().copyPhonePath(call));
    }

    @PluginMethod
    public void zipPhonePath(PluginCall call) {
        ArchiveTasks.start(this::notifyListeners, call,
            (opId, cancelled, progress) -> phoneAllFiles().zipPhonePath(call, progress, cancelled));
    }

    @PluginMethod
    public void unzipPhonePath(PluginCall call) {
        ArchiveTasks.start(this::notifyListeners, call,
            (opId, cancelled, progress) -> phoneAllFiles().unzipPhonePath(call, progress, cancelled));
    }

    @PluginMethod
    public void listPhoneArchive(PluginCall call) {
        runAsync(call, "phone-list-archive", () -> phoneAllFiles().listPhoneArchive(call));
    }

    @PluginMethod
    public void deletePhonePath(PluginCall call) {
        runAsync(call, "phone-delete", () -> phoneAllFiles().deletePhonePath(call));
    }

    @PluginMethod
    public void mkdirPhone(PluginCall call) {
        runAsync(call, "phone-mkdir", () -> phoneAllFiles().mkdirPhone(call));
    }

    @PluginMethod
    public void analyzePhoneStorage(PluginCall call) {
        runAsync(call, "phone-analyze", () -> phoneAllFiles().analyzeStorage(call));
    }

    // ---- 会话绑定的手机文件夹（只读 SAF 挂载）----
    // 每个授权文件夹只在系统选择器结果里留下持久读授权，不暴露 content:// URI，也不接受任意路径。

    @PluginMethod
    public void listMounts(PluginCall call) {
        runAsync(call, "mount-list", () -> phoneMounts().listMounts(call));
    }

    @PluginMethod
    public void chooseMount(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        String replaceId = call.getString("replaceId", "");
        try {
            if (!replaceId.isEmpty() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                JSONObject previous = PhoneMounts.findMountRecord(phoneMounts().loadMountRecords(), replaceId);
                if (previous != null) {
                    Uri initial = Uri.parse(PhoneMounts.mountTreeUriValue(previous));
                    if (DocumentsContract.isTreeUri(initial)) {
                        intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, initial);
                    }
                }
            }
        } catch (IOException error) {
            call.reject("无法读取手机文件夹授权记录：" + error.getMessage());
            return;
        }
        try {
            startActivityForResult(call, intent, "onMountSelected");
        } catch (Exception error) {
            call.reject("无法打开系统文件夹选择器：" + error.getMessage());
        }
    }

    @ActivityCallback
    protected void onMountSelected(PluginCall call, ActivityResult result) {
        phoneMounts().onMountSelected(call, result);
    }

    @PluginMethod
    public void removeMount(PluginCall call) {
        runAsync(call, "mount-remove", () -> phoneMounts().removeMount(call));
    }

    @PluginMethod
    public void listMountFiles(PluginCall call) {
        runAsync(call, "mount-list-files", () -> phoneMounts().listMountFiles(call));
    }

    @PluginMethod
    public void readMountText(PluginCall call) {
        runAsync(call, "mount-read", () -> phoneMounts().readMountText(call));
    }
}
