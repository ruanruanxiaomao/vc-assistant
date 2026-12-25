package com.vcassistant;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import net.lingala.zip4j.ZipFile;
import net.lingala.zip4j.model.ZipParameters;
import net.lingala.zip4j.model.enums.EncryptionMethod;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

public class ArchiveEngineTest {
    @Rule
    public TemporaryFolder temp = new TemporaryFolder();

    private static File writeFile(File dir, String name, String content) throws IOException {
        File file = new File(dir, name);
        File parent = file.getParentFile();
        if (parent != null) {
            parent.mkdirs();
        }
        Files.write(file.toPath(), content.getBytes(StandardCharsets.UTF_8));
        return file;
    }

    @Test
    public void zipFilesEncryptsAes256AndUnzipsSelectively() throws Exception {
        File a = writeFile(temp.getRoot(), "src/a.txt", "你好世界");
        File b = writeFile(temp.getRoot(), "src/sub/b.txt", "second-file");
        File zip = new File(temp.getRoot(), "out/bundle.zip");
        zip.getParentFile().mkdirs();

        ArchiveEngine.ZipResult zipResult = ArchiveEngine.zip(
            Arrays.asList(new File(temp.getRoot(), "src/a.txt"), new File(temp.getRoot(), "src/sub")),
            zip, "secret-123", null, null, null);
        assertEquals(3, zipResult.entryCount);
        assertTrue(zip.length() > 0);

        ArchiveEngine.ListResult listed = ArchiveEngine.list(zip, null, "auto", 50);
        assertTrue(listed.encrypted);
        assertTrue(listed.entries.stream().anyMatch(e -> e.name.equals("sub/b.txt") || e.name.equals("sub")));

        File dest = new File(temp.getRoot(), "extracted");
        ArchiveEngine.UnzipOptions options = new ArchiveEngine.UnzipOptions();
        options.password = "secret-123";
        options.entries = Collections.singletonList("sub/b.txt");
        options.smartFolder = true;
        ArchiveEngine.UnzipResult result = ArchiveEngine.unzip(zip, dest, options, null, null);
        assertEquals(1, result.entryCount);
        assertEquals("second-file", new String(Files.readAllBytes(new File(dest, "sub/b.txt").toPath()), StandardCharsets.UTF_8));
        assertFalse(new File(dest, "a.txt").exists());
    }

    @Test
    public void zipCryptoEncryptedArchiveCanBeReadWithPassword() throws Exception {
        File zip = new File(temp.getRoot(), "crypto.zip");
        ZipFile zipFile = new ZipFile(zip, "pass123".toCharArray());
        ZipParameters params = new ZipParameters();
        params.setEncryptionMethod(EncryptionMethod.ZIP_STANDARD);
        params.setEncryptFiles(true);
        params.setFileNameInZip("note.txt");
        zipFile.addStream(new java.io.ByteArrayInputStream("zipcrypto-ok".getBytes(StandardCharsets.UTF_8)), params);

        ArchiveEngine.UnzipOptions options = new ArchiveEngine.UnzipOptions();
        options.password = "pass123";
        File dest = new File(temp.getRoot(), "crypto-out");
        ArchiveEngine.unzip(zip, dest, options, null, null);
        assertEquals("zipcrypto-ok", new String(Files.readAllBytes(new File(dest, "note.txt").toPath()), StandardCharsets.UTF_8));
    }

    @Test
    public void missingAndWrongPasswordReturnStructuredCodes() throws Exception {
        File src = writeFile(temp.getRoot(), "plain.txt", "data");
        File zip = new File(temp.getRoot(), "enc.zip");
        ArchiveEngine.zip(Collections.singletonList(src), zip, "right-pass", null, null, null);

        ArchiveEngine.UnzipOptions missing = new ArchiveEngine.UnzipOptions();
        ArchiveEngine.ArchiveException noPass = expectArchiveError(() ->
            ArchiveEngine.unzip(zip, new File(temp.getRoot(), "d1"), missing, null, null));
        assertEquals("NEED_PASSWORD", noPass.code);

        ArchiveEngine.UnzipOptions wrong = new ArchiveEngine.UnzipOptions();
        wrong.password = "wrong-pass";
        ArchiveEngine.ArchiveException badPass = expectArchiveError(() ->
            ArchiveEngine.unzip(zip, new File(temp.getRoot(), "d2"), wrong, null, null));
        assertEquals("WRONG_PASSWORD", badPass.code);
        assertFalse(new File(temp.getRoot(), "d2").exists());
        String[] leftovers = temp.getRoot().list((dir, name) -> name.startsWith(".vc_unzip_"));
        assertEquals(0, leftovers.length);
    }

    @Test
    public void gb18030EntryNamesDecodeWithoutMojibake() throws Exception {
        Charset gbk = Charset.forName("GBK");
        byte[] rawName = "考研资料/政治笔记.txt".getBytes(gbk);
        byte[] data = "政治笔记内容".getBytes(StandardCharsets.UTF_8);
        File rawZip = writeRawZip("raw-gbk.zip", rawName, 0, data);

        ArchiveEngine.ListResult listed = ArchiveEngine.list(rawZip, null, "auto", 20);
        assertEquals("考研资料/政治笔记.txt", listed.entries.get(0).name);
        ArchiveEngine.UnzipOptions options = new ArchiveEngine.UnzipOptions();
        options.smartFolder = true;
        File dest = new File(temp.getRoot(), "gbk-out");
        ArchiveEngine.unzip(rawZip, dest, options, null, null);
        assertEquals("政治笔记内容", new String(Files.readAllBytes(new File(dest, "政治笔记.txt").toPath()), StandardCharsets.UTF_8));

        File noFlagUtf8 = writeRawZip("raw-utf8-no-flag.zip", "数学公式.txt".getBytes(StandardCharsets.UTF_8), 0, data);
        assertEquals("数学公式.txt", ArchiveEngine.list(noFlagUtf8, null, "auto", 20).entries.get(0).name);
    }

    private static void writeInt(ByteArrayOutputStream out, int value) {
        out.write(value & 0xFF); out.write((value >>> 8) & 0xFF); out.write((value >>> 16) & 0xFF); out.write((value >>> 24) & 0xFF);
    }

    private static void writeShort(ByteArrayOutputStream out, int value) {
        out.write(value & 0xFF); out.write((value >>> 8) & 0xFF);
    }

    @Test
    public void smartFolderAvoidsNestedSameNameDirectory() throws Exception {
        File root = new File(temp.getRoot(), "pack/资料");
        writeFile(root, "第一章.md", "one");
        writeFile(root, "第二章.md", "two");
        File zip = new File(temp.getRoot(), "资料.zip");
        ArchiveEngine.zip(Collections.singletonList(root), zip, null, null, null, null);

        File dest = new File(temp.getRoot(), "result/资料");
        ArchiveEngine.UnzipOptions options = new ArchiveEngine.UnzipOptions();
        options.smartFolder = true;
        ArchiveEngine.unzip(zip, dest, options, null, null);
        assertTrue(new File(dest, "第一章.md").isFile());
        assertFalse(new File(dest, "资料").exists());

        File looseZip = new File(temp.getRoot(), "零散.zip");
        ArchiveEngine.zip(Arrays.asList(new File(root, "第一章.md"), new File(root, "第二章.md")), looseZip, null, null, null, null);
        File looseDest = new File(temp.getRoot(), "result/零散");
        ArchiveEngine.unzip(looseZip, looseDest, options, null, null);
        assertTrue(new File(looseDest, "第一章.md").isFile());
        assertTrue(new File(looseDest, "第二章.md").isFile());
    }

    @Test
    public void zipSlipAndUnsupportedFormatsAreRejected() throws Exception {
        File evilZip = writeRawZip("evil.zip", "../escape.txt".getBytes(StandardCharsets.UTF_8), 0x0800, new byte[0]);
        ArchiveEngine.UnzipOptions options = new ArchiveEngine.UnzipOptions();
        ArchiveEngine.ArchiveException slip = expectArchiveError(() ->
            ArchiveEngine.unzip(evilZip, new File(temp.getRoot(), "slip-out"), options, null, null));
        assertEquals("ZIP_SLIP", slip.code);
        assertFalse(new File(temp.getRoot(), "escape.txt").exists());
        assertFalse(new File(temp.getRoot(), "slip-out").exists());

        File sevenZ = new File(temp.getRoot(), "demo.7z");
        Files.write(sevenZ.toPath(), new byte[] {0x37, 0x7A, (byte) 0xBC, (byte) 0xAF, 0x27, 0x1C});
        ArchiveEngine.ArchiveException format = expectArchiveError(() ->
            ArchiveEngine.list(sevenZ, null, "auto", 10));
        assertEquals("UNSUPPORTED_FORMAT", format.code);
    }

    @Test
    public void zipBombRatioIsStoppedByStreamedByteCount() throws Exception {
        File bombZip = new File(temp.getRoot(), "bomb.zip");
        byte[] zeros = new byte[12 * 1024 * 1024];
        try (ZipOutputStream out = new ZipOutputStream(new FileOutputStream(bombZip))) {
            out.putNextEntry(new ZipEntry("zeros.bin"));
            out.write(zeros);
            out.closeEntry();
        }
        ArchiveEngine.UnzipOptions options = new ArchiveEngine.UnzipOptions();
        options.smartFolder = false;
        ArchiveEngine.ArchiveException bomb = expectArchiveError(() ->
            ArchiveEngine.unzip(bombZip, new File(temp.getRoot(), "bomb-out"), options, null, null));
        assertEquals("ZIP_BOMB_LIMIT", bomb.code);
        assertFalse(new File(temp.getRoot(), "bomb-out").exists());
    }

    @Test
    public void cancelFlagAbortsZipBeforeProducingArchive() throws Exception {
        File src = writeFile(temp.getRoot(), "big.bin", "content");
        java.util.concurrent.atomic.AtomicBoolean cancelled = new java.util.concurrent.atomic.AtomicBoolean(true);
        ArchiveEngine.ArchiveException cancelledError = expectArchiveError(() ->
            ArchiveEngine.zip(Collections.singletonList(src), new File(temp.getRoot(), "cancelled.zip"), null, null, null, cancelled));
        assertEquals("CANCELLED", cancelledError.code);
        assertFalse(new File(temp.getRoot(), "cancelled.zip").exists());
    }

    private interface Call {
        void run() throws Exception;
    }

    private static ArchiveEngine.ArchiveException expectArchiveError(Call call) throws Exception {
        try {
            call.run();
        } catch (ArchiveEngine.ArchiveException expected) {
            return expected;
        }
        fail("Expected ArchiveException");
        return null;
    }

    private File writeRawZip(String name, byte[] nameBytes, int flags, byte[] data) throws IOException {
        CRC32 crc = new CRC32();
        crc.update(data);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        writeInt(out, 0x04034b50);
        writeShort(out, 20); writeShort(out, flags); writeShort(out, 0); writeShort(out, 0); writeShort(out, 0);
        writeInt(out, (int) crc.getValue()); writeInt(out, data.length); writeInt(out, data.length);
        writeShort(out, nameBytes.length); writeShort(out, 0);
        out.write(nameBytes); out.write(data);
        int centralOffset = out.size();
        writeInt(out, 0x02014b50);
        writeShort(out, 20); writeShort(out, 20); writeShort(out, flags); writeShort(out, 0); writeShort(out, 0); writeShort(out, 0);
        writeInt(out, (int) crc.getValue()); writeInt(out, data.length); writeInt(out, data.length);
        writeShort(out, nameBytes.length); writeShort(out, 0); writeShort(out, 0); writeShort(out, 0); writeShort(out, 0);
        writeInt(out, 0); writeInt(out, 0);
        out.write(nameBytes);
        int centralSize = out.size() - centralOffset;
        writeInt(out, 0x06054b50);
        writeShort(out, 0); writeShort(out, 0); writeShort(out, 1); writeShort(out, 1);
        writeInt(out, centralSize); writeInt(out, centralOffset); writeShort(out, 0);
        File zip = new File(temp.getRoot(), name);
        Files.write(zip.toPath(), out.toByteArray());
        return zip;
    }

    @Test
    public void charsetOverrideCanForceGb18030() throws Exception {
        byte[] rawName = "中文文件.txt".getBytes(Charset.forName("GB18030"));
        File rawZip = writeRawZip("override.zip", rawName, 0, "x".getBytes(StandardCharsets.UTF_8));
        ArchiveEngine.ListResult auto = ArchiveEngine.list(rawZip, null, "auto", 10);
        assertEquals("中文文件.txt", auto.entries.get(0).name);
        ArchiveEngine.ListResult forced = ArchiveEngine.list(rawZip, null, "gb18030", 10);
        assertEquals("中文文件.txt", forced.entries.get(0).name);
        assertFalse(auto.entries.isEmpty());
    }
}
