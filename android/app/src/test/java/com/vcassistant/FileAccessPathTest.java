package com.vcassistant;

import static com.vcassistant.PhoneFileTree.isPathInsideRoot;
import static com.vcassistant.PhoneFileTree.isSensitiveName;
import static com.vcassistant.PhoneFileTree.mountPathSegments;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.IOException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Random;

/** FileAccessPlugin 路径边界与敏感文件名匹配的回归测试（防前缀混淆、符号链接越界类问题）。 */
public class FileAccessPathTest {

    @Test
    public void insideRootAcceptsNestedAndRootItself() {
        assertTrue(isPathInsideRoot("/storage/emulated/0", "/storage/emulated/0"));
        assertTrue(isPathInsideRoot("/storage/emulated/0", "/storage/emulated/0/Download/a.txt"));
        assertTrue(isPathInsideRoot("/storage/emulated/0/", "/storage/emulated/0/Download"));
    }

    @Test
    public void insideRootRejectsPrefixConfusionAndOutside() {
        assertFalse(isPathInsideRoot("/storage/emulated/0", "/storage/emulated/0-malicious/file"));
        assertFalse(isPathInsideRoot("/storage/emulated/0", "/storage/emulated/1/file"));
        assertFalse(isPathInsideRoot("/storage/emulated/0", "/data/user/0/com.vcassistant/files/x"));
        assertFalse(isPathInsideRoot("/storage/emulated/0", "/storage/emulated"));
    }

    @Test
    public void sensitiveNamesMatchCommonSecretFiles() {
        assertTrue(isSensitiveName(".env"));
        assertTrue(isSensitiveName(".env.production"));
        assertTrue(isSensitiveName("id_rsa"));
        assertTrue(isSensitiveName("cert.pem"));
        assertTrue(isSensitiveName("app.keystore"));
        assertTrue(isSensitiveName("credentials.json"));
        assertTrue(isSensitiveName("my_secret_note.txt"));
        assertTrue(isSensitiveName("db_password.txt"));
    }

    @Test
    public void detectsBomCharsets() {
        byte[] utf8Bom = {(byte) 0xef, (byte) 0xbb, (byte) 0xbf, 'a'};
        byte[] utf16LeBom = {(byte) 0xff, (byte) 0xfe, 'a', 0};
        byte[] utf16BeBom = {(byte) 0xfe, (byte) 0xff, 0, 'a'};
        assertTrue(WorkspaceFileStore.textBomLength(utf8Bom, utf8Bom.length) == 3);
        assertTrue(WorkspaceFileStore.textBomLength(utf16LeBom, utf16LeBom.length) == 2);
        assertTrue(WorkspaceFileStore.bomCharset(utf16LeBom) == Charset.forName("UTF-16LE"));
        assertTrue(WorkspaceFileStore.bomCharset(utf16BeBom) == Charset.forName("UTF-16BE"));
    }

    @Test
    public void detectsGb18030AndUtf16WithoutBom() {
        String text = "今天我们学习考研数学，高等数学与线性代数。Streaming speech recognition.";
        byte[] gb = text.getBytes(Charset.forName("GB18030"));
        byte[] utf16Le = text.getBytes(Charset.forName("UTF-16LE"));
        byte[] utf8 = text.getBytes(StandardCharsets.UTF_8);
        assertTrue(WorkspaceFileStore.detectTextCharset(gb, 0, gb.length) == Charset.forName("GB18030"));
        assertTrue(WorkspaceFileStore.detectTextCharset(utf16Le, 0, utf16Le.length) == Charset.forName("UTF-16LE"));
        assertTrue(WorkspaceFileStore.detectTextCharset(utf8, 0, utf8.length) == StandardCharsets.UTF_8);
    }

    @Test
    public void randomBinaryBytesAreNotDetectedAsText() {
        byte[] random = new byte[8192];
        new Random(42).nextBytes(random);
        assertTrue(WorkspaceFileStore.detectTextCharset(random, 0, random.length) == null);
    }

    @Test
    public void strictDecodedLengthTrimsCutCharacterAtChunkEnd() {
        byte[] gb = "中文中文".getBytes(Charset.forName("GB18030"));
        // 最后一个字切掉一半字节时，应回退到完整字符的边界
        int decoded = WorkspaceFileStore.strictDecodedLength(gb, 0, gb.length - 1, Charset.forName("GB18030"));
        assertTrue(decoded == gb.length - 2);
        // 中部坏字节不能靠截断蒙混过去
        byte[] broken = gb.clone();
        broken[1] = 0x20;
        assertTrue(WorkspaceFileStore.strictDecodedLength(broken, 0, broken.length, Charset.forName("GB18030")) == -1);
    }

    @Test
    public void ordinaryNamesAreNotSensitive() {
        assertFalse(isSensitiveName("notes.txt"));
        assertFalse(isSensitiveName("token-count.md"));
        assertFalse(isSensitiveName("lecture.mp4"));
        assertFalse(isSensitiveName("env-study-plan.md"));
    }

    private boolean rejectsMountPath(String path) {
        try {
            mountPathSegments(path);
            return false;
        } catch (IOException error) {
            return true;
        }
    }

    @Test
    public void mountPathSegmentsAcceptsRootAndNestedNames() throws IOException {
        assertTrue(mountPathSegments("").length == 0);
        String[] segments = mountPathSegments("notes/第一周-数学.md");
        assertTrue(segments.length == 2);
        assertTrue("第一周-数学.md".equals(segments[1]));
    }

    @Test
    public void mountPathSegmentsRejectsTraversalAndUnsafeSyntax() {
        assertTrue(rejectsMountPath("../secret.txt"));
        assertTrue(rejectsMountPath("notes/../../secret.txt"));
        assertTrue(rejectsMountPath("notes/./a.txt"));
        assertTrue(rejectsMountPath("/notes/a.txt"));
        assertTrue(rejectsMountPath("notes//a.txt"));
        assertTrue(rejectsMountPath("notes\\a.txt"));
        assertTrue(rejectsMountPath("notes/\0a.txt"));
    }

    @Test
    public void reservedVirtualMountRootIsNotAWorkspacePath() {
        assertTrue(WorkspaceFileStore.isReservedVirtualPath(WorkspaceFileStore.VIRTUAL_MOUNT_ROOT));
        assertTrue(WorkspaceFileStore.isReservedVirtualPath(WorkspaceFileStore.VIRTUAL_MOUNT_ROOT + "/m1/a.md"));
        assertFalse(WorkspaceFileStore.isReservedVirtualPath("phone-files/a.md"));
        assertFalse(WorkspaceFileStore.isReservedVirtualPath("phone-folders-backup/a.md"));
    }
}
