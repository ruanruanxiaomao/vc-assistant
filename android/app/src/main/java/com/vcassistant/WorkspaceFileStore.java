package com.vcassistant;

import android.content.Context;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.IOException;
import java.net.URLConnection;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Locale;
import java.util.UUID;

/** Shared path and atomic-file rules for app-private workspace writes. */
final class WorkspaceFileStore {
    static final long MAX_PDF_BYTES = 25L * 1024 * 1024;
    static final long MAX_PDF_TEXT_BYTES = 2L * 1024 * 1024;
    static final int MAX_PDF_PAGES = 200;
    static final long MAX_GENERATED_PDF_BYTES = 1024 * 1024;
    static final int MAX_GENERATED_PDF_PAGES = 100;
    static final long MAX_PHONE_FILE_BYTES = 25L * 1024 * 1024;
    /** 会话绑定手机文件夹的只读虚拟根路径；应用工作区不落盘同名目录，避免遮蔽挂载命名空间。 */
    static final String VIRTUAL_MOUNT_ROOT = "phone-folders";

    static final Charset GB18030 = Charset.forName("GB18030");
    private static final Charset UTF_16_LE = Charset.forName("UTF-16LE");
    private static final Charset UTF_16_BE = Charset.forName("UTF-16BE");

    private static final Object WRITE_LOCK = new Object();
    private static final int MAX_TEXT_CHARSET_CACHE = 128;
    private static final java.util.Map<String, Charset> TEXT_CHARSETS = new java.util.concurrent.ConcurrentHashMap<>();

    private WorkspaceFileStore() {
    }

    static File root(Context context) {
        File root = new File(context.getFilesDir(), "agent-workspace").getAbsoluteFile();
        if (!root.exists()) {
            root.mkdirs();
        }
        if (!root.isDirectory()) {
            throw new IllegalStateException("Agent workspace is not a directory");
        }
        return root;
    }

    /** 文本 BOM 长度（UTF-8 为 3，UTF-16 为 2）；无 BOM 返回 0。只在文件开头（offset=0）有意义。 */
    static int textBomLength(byte[] bytes, int length) {
        if (length >= 3
            && (bytes[0] & 0xff) == 0xef && (bytes[1] & 0xff) == 0xbb && (bytes[2] & 0xff) == 0xbf) {
            return 3;
        }
        if (length >= 2
            && ((bytes[0] & 0xff) == 0xff && (bytes[1] & 0xff) == 0xfe
                || (bytes[0] & 0xff) == 0xfe && (bytes[1] & 0xff) == 0xff)) {
            return 2;
        }
        return 0;
    }

    static Charset bomCharset(byte[] bytes) {
        int first = bytes[0] & 0xff;
        if (first == 0xff) {
            return UTF_16_LE;
        }
        return first == 0xfe ? UTF_16_BE : StandardCharsets.UTF_8;
    }

    /**
     * 结尾允许截断一个未写完的字符（至多回退 3 字节），返回可严格解码的字节数；解码不了返回 -1。
     * 截断到 0 字节不算成功，避免 1~2 字节的坏样本被误判为空文本。
     */
    static int strictDecodedLength(byte[] bytes, int start, int length, Charset charset) {
        if (length <= 0) {
            return 0;
        }
        int floor = Math.max(0, length - 3);
        for (int len = length; len >= floor; len -= 1) {
            try {
                charset.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(bytes, start, len));
                if (len > 0) {
                    return len;
                }
            } catch (CharacterCodingException malformed) {
                // 结尾可能切在字符中间，短一截再试
            }
        }
        return -1;
    }

    private static boolean isTextCodePoint(int cp) {
        return cp == '\t' || cp == '\n' || cp == '\r'
            || cp >= 0x20 && cp <= 0x7e
            || cp >= 0xa0 && cp <= 0x2fff
            || cp >= 0x3000 && cp <= 0x30ff
            || cp >= 0x3400 && cp <= 0x4dbf
            || cp >= 0x4e00 && cp <= 0x9fff
            || cp >= 0xac00 && cp <= 0xd7a3
            || cp >= 0xf900 && cp <= 0xfaff
            || cp >= 0xff00 && cp <= 0xff65
            || cp >= 0x10000;
    }

    /**
     * 无 BOM 时按 UTF-8 → GB18030 → UTF-16LE → UTF-16BE 严格解码样本选编码；都不行返回 null。
     * UTF-16 严格解码对随机字节几乎总是“能解”，故再加一层文本合理性门槛（≥90% 为文本码点），
     * 防止二进制文件被误判为 UTF-16 文本。工作区与共享存储读取共用这一套规则。
     */
    static Charset detectTextCharset(byte[] bytes, int start, int length) {
        Charset[] strictFirst = {StandardCharsets.UTF_8, GB18030};
        for (Charset candidate : strictFirst) {
            if (strictDecodedLength(bytes, start, length, candidate) >= 0) {
                return candidate;
            }
        }
        Charset[] utf16 = {UTF_16_LE, UTF_16_BE};
        for (Charset candidate : utf16) {
            int decodedLength = strictDecodedLength(bytes, start, length, candidate);
            if (decodedLength <= 0) {
                continue;
            }
            String sample = new String(bytes, start, decodedLength, candidate);
            int total = 0;
            int plausible = 0;
            for (int i = 0; i < sample.length();) {
                int cp = sample.codePointAt(i);
                i += Character.charCount(cp);
                total += 1;
                if (isTextCodePoint(cp)) {
                    plausible += 1;
                }
            }
            if (total > 0 && plausible * 10 >= total * 9) {
                return candidate;
            }
        }
        return null;
    }

    static Charset cachedTextCharset(String key) {
        return key == null || key.isEmpty() ? null : TEXT_CHARSETS.get(key);
    }

    static void rememberTextCharset(String key, Charset charset) {
        if (key == null || key.isEmpty() || charset == null) {
            return;
        }
        if (TEXT_CHARSETS.size() >= MAX_TEXT_CHARSET_CACHE && !TEXT_CHARSETS.containsKey(key)) {
            TEXT_CHARSETS.clear();
        }
        TEXT_CHARSETS.put(key, charset);
    }

    /** 样本选出的编码若无法严格解码整块字节，改用整块再探测，避免前 8KB ASCII + 后段中文误判 UTF-8。 */
    static Charset detectTextCharsetForChunk(byte[] bytes, int length, int sampleLength) {
        int sample = Math.min(length, sampleLength);
        Charset detected = sample > 0 ? detectTextCharset(bytes, 0, sample) : null;
        if (detected != null && strictDecodedLength(bytes, 0, length, detected) < 0) {
            Charset whole = detectTextCharset(bytes, 0, length);
            if (whole != null) {
                return whole;
            }
        }
        return detected;
    }

    /**
     * 首块探测并把编码按文件缓存，后续分块固定复用同一编码；缓存 key 由调用方包含路径、大小与修改时间。
     * 文件为空时返回 UTF-8；非空且无法识别时返回 null，由调用方报错。
     */
    static Charset resolveTextCharsetForChunk(
        String cacheKey, boolean atStart, int bom, byte[] bytes
    ) {
        if (!atStart) {
            Charset cached = cachedTextCharset(cacheKey);
            if (cached != null) {
                return cached;
            }
        }
        Charset charset = null;
        if (bom > 0) {
            charset = bomCharset(bytes);
        } else if (bytes.length > 0) {
            charset = detectTextCharsetForChunk(bytes, bytes.length, 8192);
        }
        if (charset == null) {
            if (bytes.length > 0) {
                return null;
            }
            charset = StandardCharsets.UTF_8;
        }
        rememberTextCharset(cacheKey, charset);
        return charset;
    }

    static boolean isReservedVirtualPath(String normalized) {
        return normalized.equals(VIRTUAL_MOUNT_ROOT) || normalized.startsWith(VIRTUAL_MOUNT_ROOT + "/");
    }

    static boolean hasTraversalSegment(String normalized) {
        for (String segment : normalized.split("/", -1)) {
            if ("..".equals(segment)) {
                return true;
            }
        }
        return false;
    }

    static File resolve(Context context, String path) throws IOException {
        File root = root(context).getCanonicalFile();
        String normalized = path == null ? "" : path.replace('\\', '/');
        if (normalized.indexOf('\0') >= 0 || normalized.startsWith("/") || normalized.matches("^[A-Za-z]:.*")) {
            throw new IOException("Workspace path must be relative");
        }
        if (hasTraversalSegment(normalized) || isReservedVirtualPath(normalized)) {
            throw new IOException("该路径保留给会话绑定的手机文件夹（只读），不能在应用知识库中读写");
        }
        File target = new File(root, normalized).getCanonicalFile();
        if (!target.toPath().startsWith(root.toPath())) {
            throw new IOException("Path escapes agent workspace");
        }
        String relative = root.toPath().relativize(target.toPath()).toString().replace('\\', '/');
        if (isReservedVirtualPath(relative)) {
            throw new IOException("该路径保留给会话绑定的手机文件夹（只读），不能在应用知识库中读写");
        }
        return target;
    }

    static String relativePath(Context context, File file) throws IOException {
        return root(context)
            .getCanonicalFile()
            .toPath()
            .relativize(file.getCanonicalFile().toPath())
            .toString()
            .replace('\\', '/');
    }

    static String safeName(String name, String fallback) {
        String cleaned = name == null ? "" : name;
        cleaned = cleaned.replaceAll("[\\p{Cntrl}\\\\/:*?\"<>|]", "_");
        cleaned = cleaned.replaceAll("^\\.+", "").trim();
        if (cleaned.length() > 120) {
            cleaned = cleaned.substring(0, 120);
        }
        cleaned = cleaned.replaceAll("[. ]+$", "");
        return cleaned.isEmpty() ? fallback : cleaned;
    }

    static void prepareNewFile(File target) throws IOException {
        if (!target.isAbsolute()) {
            throw new IOException("Workspace target must be absolute");
        }
        File parent = target.getParentFile();
        if (parent == null) {
            throw new IOException("Cannot create workspace directory");
        }
        if (!parent.exists()) {
            parent.mkdirs();
        }
        if (!parent.isDirectory()) {
            throw new IOException("Cannot create workspace directory");
        }
        if (target.exists()) {
            throw new IOException("Target already exists; choose a new filename");
        }
    }

    static File newPartFile(File target) {
        return new File(target.getParentFile(), ".workspace-" + UUID.randomUUID() + ".part");
    }

    /** Publishes a fully written .part without replacing an existing destination. */
    static void publishNewFile(File part, File target) throws IOException {
        synchronized (WRITE_LOCK) {
            if (target.exists()) {
                throw new IOException("Target already exists; choose a new filename");
            }
            if (!part.isFile()) {
                throw new IOException("Temporary workspace file is missing");
            }
            try {
                Files.move(part.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException error) {
                throw new IOException("Atomic workspace publish is not supported", error);
            }
        }
    }

    static void writeBytesAtomically(File target, byte[] bytes) throws IOException {
        prepareNewFile(target);
        File part = newPartFile(target);
        try {
            Files.write(part.toPath(), bytes);
            publishNewFile(part, target);
        } finally {
            deleteQuietly(part);
        }
    }

    static void writeUtf8Atomically(File target, String content) throws IOException {
        writeBytesAtomically(target, content.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    static void deleteQuietly(File file) {
        if (file != null) {
            try {
                Files.deleteIfExists(file.toPath());
            } catch (IOException ignored) {
                // Best-effort cleanup must not hide the original failure.
            }
        }
    }

    static String mimeType(File file) {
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
}
