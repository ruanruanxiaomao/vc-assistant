package com.vcassistant;

import net.lingala.zip4j.ZipFile;
import net.lingala.zip4j.exception.ZipException;

import org.apache.commons.compress.PasswordRequiredException;
import org.apache.commons.compress.archivers.sevenz.SevenZArchiveEntry;
import org.apache.commons.compress.archivers.sevenz.SevenZFile;
import org.apache.commons.compress.archivers.sevenz.SevenZMethodConfiguration;
import org.apache.commons.compress.archivers.tar.TarArchiveEntry;
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream;
import org.tukaani.xz.XZInputStream;

import java.util.zip.GZIPInputStream;
import net.lingala.zip4j.io.inputstream.ZipInputStream;
import net.lingala.zip4j.model.FileHeader;
import net.lingala.zip4j.model.ZipParameters;
import net.lingala.zip4j.model.enums.AesKeyStrength;
import net.lingala.zip4j.model.enums.AesVersion;
import net.lingala.zip4j.model.enums.CompressionLevel;
import net.lingala.zip4j.model.enums.CompressionMethod;
import net.lingala.zip4j.model.enums.EncryptionMethod;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 无路径偏见的 ZIP 引擎：只接收调用方已完成权限与沙箱校验的 File。
 * 目录名按中央目录原始字节逐条解码（UTF-8 标志位 -> 严格 UTF-8 -> GB18030），
 * 数据流由 zip4j 提供以支持 AES-256 / ZipCrypto，同时流式执行 Zip Slip / Zip Bomb 防线。
 */
final class ArchiveEngine {
    static final int MAX_ZIP_ENTRIES = 20_000;
    static final long DEFAULT_MAX_UNZIP_BYTES = 1024L * 1024 * 1024;
    private static final long RATIO_MIN_BYTES = 10L * 1024 * 1024;
    private static final long MAX_RATIO = 100L;
    private static final Charset GB18030 = Charset.forName("GB18030");
    private static final int EOCD_SIG = 0x06054b50;
    private static final int CENTRAL_SIG = 0x02014b50;
    private static final int FLAG_UTF8 = 0x0800;
    private static final int UNIX_SYMLINK_MODE = 0xA000;

    interface ProgressListener {
        void onProgress(String phase, int percent, String currentEntry, long processedBytes, long totalBytes);
    }

    static final class ArchiveException extends IOException {
        final String code;

        ArchiveException(String code, String message) {
            super(message);
            this.code = code;
        }

        ArchiveException(String code, String message, Throwable cause) {
            super(message, cause);
            this.code = code;
        }
    }

    static final class EntryInfo {
        String name;
        long size;
        long compressedSize;
        boolean directory;
        boolean encrypted;
        int externalAttrs;
        boolean symlink;
        FileHeader zipHeader;
        SevenZArchiveEntry sevenEntry;
    }

    private enum Format {
        ZIP, SEVEN_Z, TAR, TAR_GZ, TAR_XZ, GZ, RAR
    }

    static String stripArchiveExtension(String name) {
        return name.replaceFirst("(?i)\\.(tar\\.gz|tgz|tar\\.xz|7z|tar|gz|zip)$", "");
    }

    static final class ListResult {
        boolean encrypted;
        int totalEntries;
        boolean truncated;
        long archiveBytes;
        long uncompressedBytes;
        List<EntryInfo> entries = new ArrayList<>();
    }

    static final class UnzipOptions {
        List<String> entries;
        String password;
        String charset = "auto";
        boolean smartFolder = true;
        long maxTotalBytes = DEFAULT_MAX_UNZIP_BYTES;
    }

    static final class ZipResult {
        int entryCount;
        long totalBytes;
        long archiveBytes;
    }

    static final class UnzipResult {
        int entryCount;
        long totalBytes;
        File outputDir;
    }

    private static final class ZipWorkItem {
        File file;
        String entryName;
        boolean directory;
    }

    private static final class ProgressReporter {
        private final String phase;
        private final ProgressListener listener;
        private final long totalBytes;
        private long lastAt;
        private int lastPercent = -1;

        ProgressReporter(String phase, ProgressListener listener, long totalBytes) {
            this.phase = phase;
            this.listener = listener;
            this.totalBytes = totalBytes;
        }

        void update(long processed, String currentEntry, boolean force) {
            if (listener == null) {
                return;
            }
            int percent = totalBytes > 0
                ? (int) Math.min(100, processed * 100 / totalBytes)
                : (force ? 100 : 0);
            long now = System.currentTimeMillis();
            if (!force && now - lastAt < 200 && percent == lastPercent) {
                return;
            }
            lastAt = now;
            lastPercent = percent;
            listener.onProgress(phase, percent, currentEntry, processed, totalBytes);
        }
    }

    static org.json.JSONArray entriesToJson(List<EntryInfo> entries) {
        org.json.JSONArray array = new org.json.JSONArray();
        for (EntryInfo entry : entries) {
            org.json.JSONObject item = new org.json.JSONObject();
            try {
                item.put("path", entry.name);
                item.put("size", entry.size);
                item.put("compressedSize", entry.compressedSize);
                item.put("isDirectory", entry.directory);
                item.put("encrypted", entry.encrypted);
            } catch (org.json.JSONException error) {
                throw new IllegalStateException("无法序列化压缩包条目", error);
            }
            array.put(item);
        }
        return array;
    }

    static List<String> stringList(org.json.JSONArray array) {
        List<String> result = new ArrayList<>();
        if (array != null) {
            for (int i = 0; i < array.length(); i++) {
                String value = array.optString(i, "").trim();
                if (!value.isEmpty()) {
                    result.add(value);
                }
            }
        }
        return result;
    }

    private static ArchiveException findArchiveError(Throwable error) {
        Throwable cursor = error;
        while (cursor != null) {
            if (cursor instanceof ArchiveException archiveError) {
                return archiveError;
            }
            if (cursor.getCause() == cursor) {
                break;
            }
            cursor = cursor.getCause();
        }
        return null;
    }

    static String errorCode(Throwable error) {
        ArchiveException archiveError = findArchiveError(error);
        if (archiveError != null) {
            return archiveError.code;
        }
        if (error instanceof PasswordRequiredException) {
            return "NEED_PASSWORD";
        }
        if (error instanceof ZipException zipError) {
            if (zipError.getType() == ZipException.Type.WRONG_PASSWORD) {
                return "WRONG_PASSWORD";
            }
            if (zipError.getType() == ZipException.Type.TASK_CANCELLED_EXCEPTION) {
                return "CANCELLED";
            }
        }
        return null;
    }

    static ListResult list(File archive, String password, String charset, Integer maxEntries) throws IOException {
        Format format = detectFormat(archive);
        if (format == Format.ZIP) {
            return listZip(archive, charset, maxEntries);
        }
        List<EntryInfo> all;
        if (format == Format.SEVEN_Z) {
            all = readSevenZEntries(archive, password);
        } else if (format == Format.TAR || format == Format.TAR_GZ || format == Format.TAR_XZ) {
            all = readTarEntries(archive, format, charset);
        } else if (format == Format.GZ) {
            all = new ArrayList<>();
            all.add(gzEntryInfo(archive));
        } else {
            throw new ArchiveException("UNSUPPORTED_FORMAT", "暂不支持 RAR 格式（仅支持 ZIP / 7z / TAR / TAR.GZ / TAR.XZ / GZ）");
        }
        return buildListResult(archive, all, maxEntries);
    }

    private static ListResult listZip(File zip, String charset, Integer maxEntries) throws IOException {
        Charset explicit = resolveCharset(charset);
        List<EntryInfo> all = readCentralDirectory(zip, explicit);
        return buildListResult(zip, all, maxEntries);
    }

    private static ListResult buildListResult(File archive, List<EntryInfo> all, Integer maxEntries) throws IOException {
        if (all.size() > MAX_ZIP_ENTRIES) {
            throw new ArchiveException("TOO_MANY_ENTRIES", "压缩包条目数超过上限 " + MAX_ZIP_ENTRIES);
        }
        int limit = maxEntries == null ? 2_000 : Math.max(1, Math.min(MAX_ZIP_ENTRIES, maxEntries));
        ListResult result = new ListResult();
        result.archiveBytes = archive.length();
        result.totalEntries = all.size();
        result.truncated = all.size() > limit;
        result.entries = new ArrayList<>(all.subList(0, Math.min(limit, all.size())));
        for (EntryInfo item : all) {
            result.encrypted = result.encrypted || item.encrypted;
            result.uncompressedBytes += Math.max(0L, item.size);
        }
        return result;
    }

    private static Format detectFormat(File file) throws IOException {
        if (file == null || !file.exists() || !file.isFile()) {
            throw new IOException("压缩包不存在");
        }
        byte[] head = new byte[600];
        int read = 0;
        try (InputStream in = new FileInputStream(file)) {
            while (read < head.length) {
                int n = in.read(head, read, head.length - read);
                if (n < 0) {
                    break;
                }
                read += n;
            }
        }
        if (read >= 4 && head[0] == 'R' && head[1] == 'a' && head[2] == 'r' && head[3] == '!') {
            return Format.RAR;
        }
        if (read >= 6 && (head[0] & 0xFF) == 0x37 && (head[1] & 0xFF) == 0x7A
            && (head[2] & 0xFF) == 0xBC && (head[3] & 0xFF) == 0xAF) {
            return Format.SEVEN_Z;
        }
        if (read >= 6 && (head[0] & 0xFF) == 0xFD && head[1] == '7' && head[2] == 'z'
            && head[3] == 'X' && head[4] == 'Z' && head[5] == 0) {
            return Format.TAR_XZ;
        }
        if (read >= 2 && (head[0] & 0xFF) == 0x1F && (head[1] & 0xFF) == 0x8B) {
            String name = file.getName().toLowerCase(Locale.ROOT);
            if (name.endsWith(".tar.gz") || name.endsWith(".tgz") || containsTarMagic(file, true)) {
                return Format.TAR_GZ;
            }
            return Format.GZ;
        }
        if (read >= 262 && head[257] == 'u' && head[258] == 's' && head[259] == 't' && head[260] == 'a' && head[261] == 'r') {
            return Format.TAR;
        }
        if (read >= 4) {
            int sig = (head[0] & 0xFF) | ((head[1] & 0xFF) << 8) | ((head[2] & 0xFF) << 16) | ((head[3] & 0xFF) << 24);
            if (sig == 0x04034b50 || sig == 0x06054b50 || sig == 0x08074b50) {
                return Format.ZIP;
            }
        }
        throw new ArchiveException("UNSUPPORTED_FORMAT",
            "无法识别的压缩格式（支持 ZIP / 7z / TAR / TAR.GZ / TAR.XZ / GZ，不支持 RAR）");
    }

    private static boolean containsTarMagic(File file, boolean gzip) throws IOException {
        try (InputStream raw = new FileInputStream(file);
             InputStream in = gzip ? new GZIPInputStream(raw) : raw) {
            byte[] block = new byte[262];
            int offset = 0;
            while (offset < block.length) {
                int n = in.read(block, offset, block.length - offset);
                if (n < 0) {
                    break;
                }
                offset += n;
            }
            return offset >= 262 && block[257] == 'u' && block[258] == 's';
        } catch (IOException error) {
            return false;
        }
    }

    private static List<EntryInfo> readSevenZEntries(File archive, String password) throws IOException {
        char[] passwordChars = nonEmpty(password) ? password.toCharArray() : null;
        List<EntryInfo> entries = new ArrayList<>();
        try (SevenZFile seven = openSevenZ(archive, passwordChars)) {
            SevenZArchiveEntry entry;
            while ((entry = seven.getNextEntry()) != null) {
                if (entries.size() >= MAX_ZIP_ENTRIES) {
                    throw new ArchiveException("TOO_MANY_ENTRIES", "压缩包条目数超过上限 " + MAX_ZIP_ENTRIES);
                }
                entries.add(sevenEntryInfo(entry));
            }
        } catch (Exception error) {
            if (error instanceof java.io.EOFException) {
                throw new ArchiveException("UNSUPPORTED_FORMAT", "7z 压缩包损坏或文件不完整", error);
            }
            throw mapSevenZError(error, passwordChars);
        }
        return entries;
    }

    private static SevenZFile openSevenZ(File archive, char[] passwordChars) throws IOException {
        SevenZFile.Builder builder = SevenZFile.builder().setFile(archive).setMaxMemoryLimitKb(256 * 1024);
        if (passwordChars != null) {
            builder.setPassword(passwordChars);
        }
        return builder.get();
    }

    private static EntryInfo sevenEntryInfo(SevenZArchiveEntry entry) {
        EntryInfo info = new EntryInfo();
        info.name = entry.getName() == null ? "" : entry.getName();
        info.size = Math.max(0L, entry.getSize());
        info.directory = entry.isDirectory();
        info.encrypted = isSevenEncrypted(entry);
        info.externalAttrs = entry.getWindowsAttributes();
        info.symlink = ((info.externalAttrs >>> 16) & 0xF000L) == UNIX_SYMLINK_MODE;
        info.sevenEntry = entry;
        return info;
    }

    private static boolean isSevenEncrypted(SevenZArchiveEntry entry) {
        Iterable<? extends SevenZMethodConfiguration> methods = entry.getContentMethods();
        if (methods == null) {
            return false;
        }
        for (SevenZMethodConfiguration config : methods) {
            if (config.getMethod() != null && config.getMethod().toString().toUpperCase(Locale.ROOT).contains("AES")) {
                return true;
            }
        }
        return false;
    }

    private static IOException mapSevenZError(Throwable error, char[] passwordChars) {
        if (error instanceof ArchiveException archiveError) {
            return archiveError;
        }
        if (error instanceof PasswordRequiredException) {
            return new ArchiveException("NEED_PASSWORD", "7z 压缩包已加密，请提供 password", error);
        }
        String message = error.getMessage() == null ? "" : error.getMessage().toLowerCase(Locale.ROOT);
        if (message.contains("password")) {
            String code = passwordChars == null ? "NEED_PASSWORD" : "WRONG_PASSWORD";
            String label = passwordChars == null ? "7z 压缩包已加密，请提供 password" : "7z 密码错误";
            return new ArchiveException(code, label, error);
        }
        if (passwordChars != null && (message.contains("crc") || message.contains("corrupt") || message.contains("data error"))) {
            return new ArchiveException("WRONG_PASSWORD", "7z 密码错误或数据损坏", error);
        }
        return asArchiveException(error);
    }

    private static List<EntryInfo> readTarEntries(File archive, Format format, String charset) throws IOException {
        List<EntryInfo> entries = new ArrayList<>();
        try (TarArchiveInputStream tar = openTarStream(archive, format, charset)) {
            TarArchiveEntry entry;
            while ((entry = tar.getNextTarEntry()) != null) {
                if (entries.size() >= MAX_ZIP_ENTRIES) {
                    throw new ArchiveException("TOO_MANY_ENTRIES", "压缩包条目数超过上限 " + MAX_ZIP_ENTRIES);
                }
                entries.add(tarEntryInfo(entry));
            }
        } catch (Exception error) {
            throw asArchiveException(error);
        }
        return entries;
    }

    private static TarArchiveInputStream openTarStream(File archive, Format format, String charset) throws IOException {
        Charset explicit = resolveCharset(charset);
        String encoding = explicit != null ? explicit.name() : StandardCharsets.UTF_8.name();
        InputStream raw = new FileInputStream(archive);
        InputStream stream = raw;
        try {
            if (format == Format.TAR_GZ) {
                stream = new GZIPInputStream(raw, 32 * 1024);
            } else if (format == Format.TAR_XZ) {
                stream = new XZInputStream(raw);
            }
            return new TarArchiveInputStream(stream, encoding);
        } catch (IOException error) {
            raw.close();
            throw error;
        }
    }

    private static EntryInfo tarEntryInfo(TarArchiveEntry entry) {
        EntryInfo info = new EntryInfo();
        info.name = entry.getName();
        info.size = Math.max(0L, entry.getSize());
        info.directory = entry.isDirectory();
        info.symlink = entry.isSymbolicLink() || entry.isLink();
        return info;
    }

    private static EntryInfo gzEntryInfo(File archive) {
        String name = archive.getName().replaceFirst("(?i)\\.gz$", "");
        EntryInfo info = new EntryInfo();
        info.name = name.isEmpty() ? "content" : name;
        info.size = 0;
        info.compressedSize = archive.length();
        return info;
    }


    static ZipResult zip(List<File> sources, File destZip, String password, Integer level,
                         ProgressListener listener, AtomicBoolean cancelled) throws IOException {
        if (sources == null || sources.isEmpty()) {
            throw new IOException("至少需要一个打包源");
        }
        File destCanonical = destZip.getCanonicalFile();
        if (destCanonical.exists()) {
            throw new IOException("目标压缩包已存在：" + destZip.getName());
        }
        List<ZipWorkItem> items = collectZipItems(sources, destCanonical, cancelled);
        long totalBytes = 0;
        for (ZipWorkItem item : items) {
            if (!item.directory) {
                totalBytes += item.file.length();
            }
        }
        File parent = destCanonical.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IOException("无法创建目标父目录");
        }
        File tempZip = new File(parent, ".vc_zip_" + UUID.randomUUID().toString().substring(0, 8) + ".tmp");
        char[] passwordChars = nonEmpty(password) ? password.toCharArray() : null;
        try {
            try (ZipFile zipFile = new ZipFile(tempZip, passwordChars)) {
                zipFile.setCharset(StandardCharsets.UTF_8);
                ProgressReporter reporter = new ProgressReporter("zip", listener, totalBytes);
                long[] processed = {0};
                for (ZipWorkItem item : items) {
                    checkCancelled(cancelled);
                    ZipParameters params = baseZipParams(password != null, level);
                    if (item.directory) {
                        params.setFileNameInZip(item.entryName + "/");
                        params.setCompressionMethod(CompressionMethod.STORE);
                        try (InputStream empty = new ByteArrayInputStream(new byte[0])) {
                            zipFile.addStream(empty, params);
                        }
                    } else {
                        params.setFileNameInZip(item.entryName);
                        try (InputStream in = new CountingInputStream(
                            new FileInputStream(item.file), cancelled, processed, reporter, item.entryName)) {
                            zipFile.addStream(in, params);
                        }
                    }
                }
            }
            if (!tempZip.renameTo(destCanonical)) {
                Files.move(tempZip.toPath(), destCanonical.toPath());
            }
        } finally {
            if (tempZip.exists()) {
                deleteQuietlyTree(tempZip);
            }
        }
        ZipResult result = new ZipResult();
        result.entryCount = items.size();
        result.totalBytes = totalBytes;
        result.archiveBytes = destCanonical.length();
        return result;
    }

    static UnzipResult unzip(File archive, File destDir, UnzipOptions options,
                             ProgressListener listener, AtomicBoolean cancelled) throws IOException {
        Format format = detectFormat(archive);
        if (destDir.exists() && !destDir.isDirectory()) {
            throw new IOException("目标路径已存在且不是目录：" + destDir.getName());
        }
        if (destDir.isDirectory()) {
            String[] existing = destDir.list();
            if (existing != null && existing.length > 0) {
                throw new IOException("目标目录非空，拒绝覆盖：" + destDir.getName());
            }
        }
        File parent = destDir.getCanonicalFile().getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IOException("无法创建目标父目录");
        }
        File staging = new File(parent, ".vc_unzip_" + UUID.randomUUID().toString().substring(0, 8) + ".tmp");
        if (!staging.mkdirs()) {
            throw new IOException("无法创建解压临时目录");
        }
        char[] passwordChars = nonEmpty(options.password) ? options.password.toCharArray() : null;
        long maxBytes = options.maxTotalBytes > 0 ? options.maxTotalBytes : DEFAULT_MAX_UNZIP_BYTES;
        try {
            ExtractStats stats = extractToStaging(archive, format, staging, options, passwordChars, maxBytes, listener, cancelled);
            boolean fullArchive = options.entries == null || options.entries.isEmpty();
            placeStaging(staging, destDir.getCanonicalFile(), options.smartFolder && fullArchive);
            UnzipResult result = new UnzipResult();
            result.entryCount = stats.entryCount;
            result.totalBytes = stats.totalBytes;
            result.outputDir = destDir.getCanonicalFile();
            return result;
        } catch (Exception error) {
            throw asArchiveException(error);
        } finally {
            deleteQuietlyTree(staging);
        }
    }

    private static final class ExtractStats {
        int entryCount;
        long totalBytes;
    }

    private static ExtractStats extractToStaging(File archive, Format format, File staging, UnzipOptions options,
                                                 char[] passwordChars, long maxBytes,
                                                 ProgressListener listener, AtomicBoolean cancelled) throws IOException {
        if (format == Format.ZIP) {
            return extractZipToStaging(archive, staging, options, passwordChars, maxBytes, listener, cancelled);
        }
        if (format == Format.SEVEN_Z) {
            return extractSevenZToStaging(archive, staging, options, passwordChars, maxBytes, listener, cancelled);
        }
        if (format == Format.GZ) {
            return extractGzToStaging(archive, staging, options, maxBytes, listener, cancelled);
        }
        if (format == Format.TAR || format == Format.TAR_GZ || format == Format.TAR_XZ) {
            return extractTarToStaging(archive, format, staging, options, maxBytes, listener, cancelled);
        }
        throw new ArchiveException("UNSUPPORTED_FORMAT", "暂不支持 RAR 格式解压");
    }

    private static void validateSelectedEntries(List<EntryInfo> selected, File staging, char[] passwordChars) throws IOException {
        boolean anyEncrypted = false;
        for (EntryInfo item : selected) {
            anyEncrypted = anyEncrypted || item.encrypted;
            if (item.symlink) {
                throw new ArchiveException("ZIP_SLIP", "拒绝解压符号链接条目：" + item.name);
            }
            safeEntryTarget(staging, item.name);
        }
        if (anyEncrypted && passwordChars == null) {
            throw new ArchiveException("NEED_PASSWORD", "压缩包包含加密条目，请提供 password");
        }
    }

    private static void makeStagingDir(File staging, String name) throws IOException {
        File dir = safeEntryTarget(staging, name);
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IOException("无法创建解压目录：" + name);
        }
    }

    private static ExtractStats statsOf(int count, long[] totals) {
        ExtractStats stats = new ExtractStats();
        stats.entryCount = count;
        stats.totalBytes = totals[0];
        return stats;
    }

    private static ExtractStats extractZipToStaging(File zip, File staging, UnzipOptions options,
                                                    char[] passwordChars, long maxBytes,
                                                    ProgressListener listener, AtomicBoolean cancelled) throws IOException {
        Charset explicit = resolveCharset(options.charset);
        List<EntryInfo> all = readCentralDirectory(zip, explicit);
        if (all.size() > MAX_ZIP_ENTRIES) {
            throw new ArchiveException("TOO_MANY_ENTRIES", "压缩包条目数超过上限 " + MAX_ZIP_ENTRIES);
        }
        List<EntryInfo> selected = selectEntries(all, options.entries);
        validateSelectedEntries(selected, staging, passwordChars);
        long declaredTotal = 0;
        for (EntryInfo item : selected) {
            if (!item.directory) {
                declaredTotal += Math.max(0L, item.size);
            }
        }
        ProgressReporter reporter = new ProgressReporter("unzip", listener, declaredTotal);
        long[] totals = {0};
        int count = 0;
        try (ZipFile zipFile = new ZipFile(zip, passwordChars)) {
            List<FileHeader> headers = zipFile.getFileHeaders();
            if (headers.size() != all.size()) {
                throw new IOException("压缩包目录解析不一致");
            }
            for (int i = 0; i < all.size(); i++) {
                all.get(i).zipHeader = headers.get(i);
            }
            for (EntryInfo item : selected) {
                checkCancelled(cancelled);
                if (item.directory) {
                    makeStagingDir(staging, item.name);
                } else {
                    try (ZipInputStream in = zipFile.getInputStream(item.zipHeader)) {
                        writeExtractedStream(in, safeEntryTarget(staging, item.name), item.name,
                            item.compressedSize, totals, maxBytes, reporter, cancelled);
                    }
                }
                count += 1;
            }
        } catch (Exception error) {
            throw asArchiveException(error);
        }
        return statsOf(count, totals);
    }

    private static ExtractStats extractSevenZToStaging(File archive, File staging, UnzipOptions options,
                                                       char[] passwordChars, long maxBytes,
                                                       ProgressListener listener, AtomicBoolean cancelled) throws IOException {
        try (SevenZFile seven = openSevenZ(archive, passwordChars)) {
            List<EntryInfo> all = new ArrayList<>();
            SevenZArchiveEntry entry;
            while ((entry = seven.getNextEntry()) != null) {
                if (all.size() >= MAX_ZIP_ENTRIES) {
                    throw new ArchiveException("TOO_MANY_ENTRIES", "压缩包条目数超过上限 " + MAX_ZIP_ENTRIES);
                }
                all.add(sevenEntryInfo(entry));
            }
            List<EntryInfo> selected = selectEntries(all, options.entries);
            validateSelectedEntries(selected, staging, passwordChars);
            long declaredTotal = 0;
            for (EntryInfo item : selected) {
                if (!item.directory) {
                    declaredTotal += item.size;
                }
            }
            ProgressReporter reporter = new ProgressReporter("unzip", listener, declaredTotal);
            long[] totals = {0};
            int count = 0;
            for (EntryInfo item : selected) {
                checkCancelled(cancelled);
                if (item.directory) {
                    makeStagingDir(staging, item.name);
                } else {
                    try (InputStream in = seven.getInputStream(item.sevenEntry)) {
                        writeExtractedStream(in, safeEntryTarget(staging, item.name), item.name,
                            0L, totals, maxBytes, reporter, cancelled);
                    } catch (Exception streamError) {
                        if (streamError instanceof ArchiveException archiveErr
                            && ("CANCELLED".equals(archiveErr.code) || "ZIP_BOMB_LIMIT".equals(archiveErr.code))) {
                            throw archiveErr;
                        }
                        if (item.encrypted) {
                            throw new ArchiveException(passwordChars == null ? "NEED_PASSWORD" : "WRONG_PASSWORD",
                                passwordChars == null ? "7z 条目已加密，请提供 password" : "7z 密码错误或数据损坏", streamError);
                        }
                        throw streamError;
                    }
                }
                count += 1;
            }
            return statsOf(count, totals);
        } catch (Exception error) {
            throw mapSevenZError(error, passwordChars);
        }
    }

    private static ExtractStats extractTarToStaging(File archive, Format format, File staging, UnzipOptions options,
                                                    long maxBytes, ProgressListener listener,
                                                    AtomicBoolean cancelled) throws IOException {
        List<String> requested = options.entries == null ? new ArrayList<>() : options.entries;
        Set<String> wanted = new HashSet<>();
        for (String raw : requested) {
            wanted.add(normalizeEntryKey(raw));
        }
        Set<String> matched = new HashSet<>();
        ProgressReporter reporter = new ProgressReporter("unzip", listener, 0);
        long[] totals = {0};
        int count = 0;
        try (TarArchiveInputStream tar = openTarStream(archive, format, options.charset)) {
            TarArchiveEntry entry;
            while ((entry = tar.getNextTarEntry()) != null) {
                checkCancelled(cancelled);
                count += 1;
                if (count > MAX_ZIP_ENTRIES) {
                    throw new ArchiveException("TOO_MANY_ENTRIES", "压缩包条目数超过上限 " + MAX_ZIP_ENTRIES);
                }
                String key = normalizeEntryKey(entry.getName());
                if (!wanted.isEmpty() && !wanted.contains(key)) {
                    continue;
                }
                matched.add(key);
                EntryInfo info = tarEntryInfo(entry);
                if (info.symlink) {
                    throw new ArchiveException("ZIP_SLIP", "拒绝解压符号链接或硬链接条目：" + info.name);
                }
                if (info.directory) {
                    makeStagingDir(staging, info.name);
                } else {
                    File target = safeEntryTarget(staging, info.name);
                    writeExtractedStream(tar, target, info.name, 0L, totals, maxBytes, reporter, cancelled);
                }
            }
        } catch (ArchiveException error) {
            throw error;
        } catch (Exception error) {
            throw asArchiveException(error);
        }
        List<String> missing = new ArrayList<>(wanted);
        missing.removeAll(matched);
        if (!missing.isEmpty()) {
            throw new IOException("压缩包中不存在指定条目：" + String.join(", ", missing));
        }
        return statsOf(count, totals);
    }

    private static ExtractStats extractGzToStaging(File archive, File staging, UnzipOptions options,
                                                   long maxBytes, ProgressListener listener,
                                                   AtomicBoolean cancelled) throws IOException {
        EntryInfo info = gzEntryInfo(archive);
        if (options.entries != null && !options.entries.isEmpty()) {
            Set<String> wanted = new HashSet<>();
            for (String raw : options.entries) {
                wanted.add(normalizeEntryKey(raw));
            }
            if (!wanted.contains(normalizeEntryKey(info.name))) {
                throw new IOException("压缩包中不存在指定条目：" + String.join(", ", options.entries));
            }
        }
        ProgressReporter reporter = new ProgressReporter("unzip", listener, 0);
        long[] totals = {0};
        try (InputStream in = new GZIPInputStream(new FileInputStream(archive))) {
            writeExtractedStream(in, safeEntryTarget(staging, info.name), info.name,
                archive.length(), totals, maxBytes, reporter, cancelled);
        }
        return statsOf(1, totals);
    }

    private static void writeExtractedStream(InputStream in, File target, String entryName, long compressedSize,
                                             long[] totalBytes, long maxBytes,
                                             ProgressReporter reporter, AtomicBoolean cancelled) throws IOException {
        File entryParent = target.getParentFile();
        if (entryParent != null && !entryParent.exists() && !entryParent.mkdirs()) {
            throw new IOException("无法创建解压子目录");
        }
        long entryBytes = 0;
        byte[] buffer = new byte[16 * 1024];
        try (OutputStream out = new FileOutputStream(target)) {
            int read;
            while ((read = in.read(buffer)) != -1) {
                checkCancelled(cancelled);
                out.write(buffer, 0, read);
                entryBytes += read;
                totalBytes[0] += read;
                if (totalBytes[0] > maxBytes) {
                    throw new ArchiveException("ZIP_BOMB_LIMIT", "解压总字节数超过上限 " + maxBytes);
                }
                if (entryBytes > RATIO_MIN_BYTES && compressedSize > 0 && entryBytes > compressedSize * MAX_RATIO) {
                    throw new ArchiveException("ZIP_BOMB_LIMIT", "条目压缩比异常（疑似 Zip Bomb）：" + entryName);
                }
                reporter.update(totalBytes[0], entryName, false);
            }
        } catch (Exception error) {
            throw asArchiveException(error);
        }
        reporter.update(totalBytes[0], entryName, false);
    }

    private static IOException asArchiveException(Throwable error) {
        ArchiveException archiveError = findArchiveError(error);
        if (archiveError != null) {
            return archiveError;
        }
        if (error instanceof PasswordRequiredException) {
            return new ArchiveException("NEED_PASSWORD", "压缩包已加密，请提供 password", error);
        }
        if (error instanceof ZipException zipError && zipError.getType() == ZipException.Type.WRONG_PASSWORD) {
            return new ArchiveException("WRONG_PASSWORD", "压缩包密码错误", zipError);
        }
        if (error instanceof ZipException zipError && zipError.getType() == ZipException.Type.TASK_CANCELLED_EXCEPTION) {
            return new ArchiveException("CANCELLED", "压缩任务已取消", zipError);
        }
        String message = error.getMessage();
        if (message != null && message.contains("aes verification failed")) {
            return new ArchiveException("WRONG_PASSWORD", "压缩包密码错误或数据校验失败", error);
        }
        if (error instanceof IOException ioError) {
            return ioError;
        }
        return new IOException(message == null ? "压缩操作失败" : message, error);
    }

    private static List<EntryInfo> selectEntries(List<EntryInfo> all, List<String> requested) throws IOException {
        if (requested == null || requested.isEmpty()) {
            return all;
        }
        Map<String, EntryInfo> byName = new LinkedHashMap<>();
        for (EntryInfo item : all) {
            byName.put(normalizeEntryKey(item.name), item);
        }
        List<EntryInfo> selected = new ArrayList<>();
        List<String> missing = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (String raw : requested) {
            String key = normalizeEntryKey(raw);
            EntryInfo found = byName.get(key);
            if (found == null) {
                missing.add(raw);
            } else if (seen.add(key)) {
                selected.add(found);
            }
        }
        if (!missing.isEmpty()) {
            throw new IOException("压缩包中不存在指定条目：" + String.join(", ", missing));
        }
        return selected;
    }

    private static String normalizeEntryKey(String name) {
        String value = name == null ? "" : name.replace('\\', '/');
        while (value.startsWith("./")) {
            value = value.substring(2);
        }
        while (value.endsWith("/") && value.length() > 1) {
            value = value.substring(0, value.length() - 1);
        }
        return value;
    }

    private static File safeEntryTarget(File rootDir, String entryName) throws IOException {
        String clean = entryName == null ? "" : entryName.replace('\\', '/');
        if (clean.indexOf('\0') >= 0 || clean.startsWith("/") || clean.matches("^[A-Za-z]:.*")) {
            throw new ArchiveException("ZIP_SLIP", "压缩包条目路径非法：" + entryName);
        }
        File canonicalRoot = rootDir.getCanonicalFile();
        File target = new File(canonicalRoot, clean).getCanonicalFile();
        if (target.equals(canonicalRoot) || !target.getPath().startsWith(canonicalRoot.getPath() + File.separator)) {
            throw new ArchiveException("ZIP_SLIP", "压缩包条目越界，已拒绝解压：" + entryName);
        }
        return target;
    }

    private static void placeStaging(File staging, File destDir, boolean smartFolder) throws IOException {
        File sourceToMove = staging;
        File[] children = staging.listFiles();
        if (smartFolder && children != null && children.length == 1 && children[0].isDirectory()) {
            sourceToMove = children[0];
        }
        if (destDir.exists()) {
            if (!destDir.delete()) {
                throw new IOException("无法替换空目标目录");
            }
        }
        if (!sourceToMove.renameTo(destDir)) {
            Files.move(sourceToMove.toPath(), destDir.toPath());
        }
    }

    private static List<ZipWorkItem> collectZipItems(List<File> sources, File destZip,
                                                      AtomicBoolean cancelled) throws IOException {
        List<ZipWorkItem> items = new ArrayList<>();
        Set<String> rootNames = new HashSet<>();
        for (File source : sources) {
            File canonical = source.getCanonicalFile();
            if (!canonical.exists()) {
                throw new IOException("打包源不存在：" + source.getName());
            }
            if (canonical.isDirectory() && isInsideDir(canonical, destZip)) {
                throw new IOException("压缩包不能放在源目录内部");
            }
            if (!rootNames.add(canonical.getName())) {
                throw new IOException("多个打包源同名，无法合并到同一压缩包：" + canonical.getName());
            }
            collectOneItem(canonical, canonical.getCanonicalFile(), canonical.getName(), items, cancelled);
        }
        return items;
    }

    private static void collectOneItem(File file, File rootDir, String entryName,
                                       List<ZipWorkItem> items, AtomicBoolean cancelled) throws IOException {
        checkCancelled(cancelled);
        if (items.size() >= MAX_ZIP_ENTRIES) {
            throw new ArchiveException("TOO_MANY_ENTRIES", "打包条目数超过上限 " + MAX_ZIP_ENTRIES);
        }
        if (Files.isSymbolicLink(file.toPath())) {
            throw new IOException("不支持打包符号链接：" + file.getName());
        }
        if (!file.getCanonicalFile().toPath().startsWith(rootDir.getCanonicalFile().toPath())) {
            throw new IOException("打包源越界：" + file.getName());
        }
        ZipWorkItem item = new ZipWorkItem();
        item.file = file;
        item.entryName = entryName.replace(File.separatorChar, '/');
        item.directory = file.isDirectory();
        items.add(item);
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                Arrays.sort(children, Comparator.comparing(File::getName));
                for (File child : children) {
                    collectOneItem(child, rootDir, item.entryName + "/" + child.getName(), items, cancelled);
                }
            }
        }
    }

    private static ZipParameters baseZipParams(boolean encrypted, Integer level) {
        ZipParameters params = new ZipParameters();
        params.setCompressionMethod(CompressionMethod.DEFLATE);
        params.setCompressionLevel(mapLevel(level));
        params.setOverrideExistingFilesInZip(false);
        if (encrypted) {
            params.setEncryptFiles(true);
            params.setEncryptionMethod(EncryptionMethod.AES);
            params.setAesKeyStrength(AesKeyStrength.KEY_STRENGTH_256);
            params.setAesVersion(AesVersion.TWO);
        }
        return params;
    }

    private static CompressionLevel mapLevel(Integer level) {
        if (level == null) {
            return CompressionLevel.NORMAL;
        }
        if (level <= 0) {
            return CompressionLevel.NO_COMPRESSION;
        }
        if (level <= 2) {
            return CompressionLevel.FASTEST;
        }
        if (level <= 4) {
            return CompressionLevel.FAST;
        }
        if (level <= 6) {
            return CompressionLevel.NORMAL;
        }
        if (level <= 8) {
            return CompressionLevel.HIGHER;
        }
        return CompressionLevel.MAXIMUM;
    }

    private static List<EntryInfo> readCentralDirectory(File zip, Charset explicitCharset) throws IOException {
        List<EntryInfo> entries = new ArrayList<>();
        try (RandomAccessFile raf = new RandomAccessFile(zip, "r")) {
            long length = raf.length();
            if (length < 22) {
                throw new ArchiveException("UNSUPPORTED_FORMAT", "不是有效的 ZIP 压缩包");
            }
            int tailLength = (int) Math.min(length, 65_557);
            byte[] tail = new byte[tailLength];
            raf.seek(length - tailLength);
            raf.readFully(tail);
            int eocdIndex = findEocd(tail);
            if (eocdIndex < 0) {
                throw new ArchiveException("UNSUPPORTED_FORMAT", "不是有效的 ZIP 压缩包（缺少中央目录结尾记录）");
            }
            int total = u16(tail, eocdIndex + 10);
            long cdOffset = u32(tail, eocdIndex + 16);
            if (total == 0xFFFF || cdOffset == 0xFFFFFFFFL) {
                throw new ArchiveException("TOO_MANY_ENTRIES", "ZIP64 超大分卷条目超出当前上限");
            }
            if (total > MAX_ZIP_ENTRIES) {
                throw new ArchiveException("TOO_MANY_ENTRIES", "压缩包条目数超过上限 " + MAX_ZIP_ENTRIES);
            }
            raf.seek(cdOffset);
            for (int i = 0; i < total; i++) {
                byte[] header = new byte[46];
                raf.readFully(header);
                if (u32(header, 0) != CENTRAL_SIG) {
                    throw new ArchiveException("UNSUPPORTED_FORMAT", "中央目录记录签名损坏");
                }
                int flags = u16(header, 8);
                int nameLen = u16(header, 28);
                int extraLen = u16(header, 30);
                int commentLen = u16(header, 32);
                byte[] nameBytes = new byte[nameLen];
                raf.readFully(nameBytes);
                long extraPosition = raf.getFilePointer() + extraLen + commentLen;
                EntryInfo info = new EntryInfo();
                info.name = decodeEntryName(nameBytes, (flags & FLAG_UTF8) != 0, explicitCharset);
                info.compressedSize = u32(header, 20);
                info.size = u32(header, 24);
                info.encrypted = (flags & 1) != 0;
                info.externalAttrs = (int) u32(header, 38);
                String normalized = info.name.replace('\\', '/');
                info.directory = normalized.endsWith("/") || ((info.externalAttrs >>> 16) & 0x4000) != 0;
                entries.add(info);
                raf.seek(extraPosition);
            }
        }
        return entries;
    }

    private static int findEocd(byte[] tail) {
        for (int i = tail.length - 22; i >= 0; i--) {
            if (u32(tail, i) == EOCD_SIG) {
                int commentLength = u16(tail, i + 20);
                if (i + 22 + commentLength == tail.length) {
                    return i;
                }
            }
        }
        return -1;
    }

    private static long u32(byte[] data, int offset) {
        return ((long) data[offset] & 0xFF)
            | (((long) data[offset + 1] & 0xFF) << 8)
            | (((long) data[offset + 2] & 0xFF) << 16)
            | (((long) data[offset + 3] & 0xFF) << 24);
    }

    private static int u16(byte[] data, int offset) {
        return (data[offset] & 0xFF) | ((data[offset + 1] & 0xFF) << 8);
    }

    private static String decodeEntryName(byte[] raw, boolean utf8Flag, Charset explicitCharset) {
        if (explicitCharset != null) {
            return new String(raw, explicitCharset);
        }
        if (utf8Flag) {
            return new String(raw, StandardCharsets.UTF_8);
        }
        try {
            return StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(raw)).toString();
        } catch (CharacterCodingException notUtf8) {
            return new String(raw, GB18030);
        }
    }

    static Charset resolveCharset(String charset) {
        if (!nonEmpty(charset) || charset.equalsIgnoreCase("auto")) {
            return null;
        }
        String normalized = charset.toLowerCase(Locale.ROOT);
        if (normalized.equals("utf-8") || normalized.equals("utf8")) {
            return StandardCharsets.UTF_8;
        }
        if (normalized.equals("gb18030") || normalized.equals("gbk")) {
            return GB18030;
        }
        throw new IllegalArgumentException("不支持的编码：" + charset + "（可选 auto / utf-8 / gb18030）");
    }



    private static boolean isInsideDir(File dir, File target) {
        String rootPath = dir.getPath();
        String targetPath = target.getPath();
        return targetPath.startsWith(rootPath.endsWith(File.separator) ? rootPath : rootPath + File.separator);
    }

    private static boolean nonEmpty(String value) {
        return value != null && !value.isEmpty();
    }

    private static void checkCancelled(AtomicBoolean cancelled) throws ArchiveException {
        if (cancelled != null && cancelled.get()) {
            throw new ArchiveException("CANCELLED", "操作已取消");
        }
    }

    private static void deleteQuietlyTree(File target) {
        if (target == null || !target.exists()) {
            return;
        }
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteQuietlyTree(child);
                }
            }
        }
        if (!target.delete() && target.exists()) {
            // 尽力清理临时目录；主流程已通过异常或返回值反馈真实结果。
        }
    }

    private static final class CountingInputStream extends FilterInputStream {
        private final AtomicBoolean cancelled;
        private final long[] processed;
        private final ProgressReporter reporter;
        private final String entryName;

        CountingInputStream(InputStream in, AtomicBoolean cancelled, long[] processed,
                            ProgressReporter reporter, String entryName) {
            super(in);
            this.cancelled = cancelled;
            this.processed = processed;
            this.reporter = reporter;
            this.entryName = entryName;
        }

        @Override
        public int read() throws IOException {
            int value = super.read();
            if (value >= 0) {
                advance(1);
            }
            return value;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            int read = super.read(buffer, offset, length);
            if (read > 0) {
                advance(read);
            }
            return read;
        }

        private void advance(int count) throws ArchiveException {
            checkCancelled(cancelled);
            processed[0] += count;
            reporter.update(processed[0], entryName, false);
        }
    }
}
