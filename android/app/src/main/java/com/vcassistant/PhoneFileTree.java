package com.vcassistant;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.Locale;

/** 手机文件树与流复制工具；保持包内静态函数便于单测。 */
final class PhoneFileTree {
    private PhoneFileTree() {}

    static void assertInsideRoot(File root, File file) throws IOException {
        String path = file.getCanonicalFile().getPath();
        if (!isPathInsideRoot(root.getPath(), path)) {
            throw new IOException("路径越界，已拒绝操作");
        }
    }

    static void deleteRecursive(File root, File target) throws IOException {
        assertInsideRoot(root, target);
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(root, child);
                }
            }
        }
        if (!target.delete()) {
            throw new IOException("无法删除：" + target.getName());
        }
    }

    static void copyRecursive(File root, File source, File target) throws IOException {
        if (source.isDirectory()) {
            if (!target.mkdirs() && !target.isDirectory()) {
                throw new IOException("无法创建目录：" + target.getName());
            }
            File[] children = source.listFiles();
            if (children != null) {
                for (File child : children) {
                    assertInsideRoot(root, child);
                    copyRecursive(root, child, new File(target, child.getName()));
                }
            }
        } else {
            Files.copy(source.toPath(), target.toPath());
        }
    }

    // 纯函数：路径组件级包含判断与敏感文件名匹配（可单测覆盖，见 FileAccessPathTest）。
    static boolean isPathInsideRoot(String rootPath, String path) {
        String root = rootPath.replace('\\', '/');
        while (root.endsWith("/")) {
            root = root.substring(0, root.length() - 1);
        }
        String normalized = path.replace('\\', '/');
        return normalized.equals(root) || normalized.startsWith(root + "/");
    }

    static boolean isSensitiveName(String name) {
        String n = name.toLowerCase(Locale.ROOT);
        return n.startsWith(".env")
            || n.endsWith(".pem") || n.endsWith(".key") || n.endsWith(".p12")
            || n.endsWith(".pfx") || n.endsWith(".keystore") || n.endsWith(".jks")
            || n.contains("id_rsa") || n.contains("id_ed25519")
            || n.contains("credentials") || n.contains("private_key")
            || n.contains("privatekey") || n.contains("secret")
            || n.contains("password") || n.contains("passwd");
    }

    static long copyStream(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[8192];
        long total = 0;
        int read;
        while ((read = in.read(buffer)) >= 0) {
            if (read > 0) {
                out.write(buffer, 0, read);
                total += read;
            }
        }
        return total;
    }

    /** 带剩余配额限制的单条目复制；超过上限立即中止，避免 zip bomb 先写满磁盘再检查。 */
    static long copyStreamLimited(InputStream in, OutputStream out, long maxBytes) throws IOException {
        if (maxBytes < 0) {
            throw new IOException("解压总量超过上限，已中止");
        }
        byte[] buffer = new byte[8192];
        long total = 0;
        int read;
        while ((read = in.read(buffer)) >= 0) {
            if (read <= 0) {
                continue;
            }
            if (total + read > maxBytes) {
                throw new IOException("解压总量超过上限，已中止");
            }
            out.write(buffer, 0, read);
            total += read;
        }
        return total;
    }
    static String[] mountPathSegments(String path) throws IOException {
        if (path == null || path.isEmpty()) {
            return new String[0];
        }
        if (path.indexOf('\0') >= 0 || path.indexOf('\\') >= 0 || path.startsWith("/")) {
            throw new IOException("手机文件夹路径无效");
        }
        String[] segments = path.split("/", -1);
        if (segments.length > 64) {
            throw new IOException("手机文件夹路径层级过深");
        }
        for (String segment : segments) {
            if (segment.isEmpty() || ".".equals(segment) || "..".equals(segment) || segment.length() > 255) {
                throw new IOException("手机文件夹路径无效");
            }
        }
        return segments;
    }

}
