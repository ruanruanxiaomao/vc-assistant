package com.vcassistant;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

import org.apache.commons.compress.archivers.sevenz.SevenZArchiveEntry;
import org.apache.commons.compress.archivers.sevenz.SevenZMethod;
import org.apache.commons.compress.archivers.sevenz.SevenZOutputFile;
import org.apache.commons.compress.archivers.tar.TarArchiveEntry;
import org.apache.commons.compress.archivers.tar.TarArchiveOutputStream;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.tukaani.xz.XZOutputStream;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;
import java.util.zip.GZIPOutputStream;

public class ArchiveFormatsTest {
    @Rule
    public TemporaryFolder temp = new TemporaryFolder();

    private static void writeEntry(SevenZOutputFile out, String name, String text) throws IOException {
        SevenZArchiveEntry entry = new SevenZArchiveEntry();
        entry.setName(name);
        byte[] data = text.getBytes(StandardCharsets.UTF_8);
        entry.setSize(data.length);
        out.putArchiveEntry(entry);
        out.write(data);
        out.closeArchiveEntry();
    }

    private static void writeSevenZ(File file, char[] password) throws IOException {
        try (SevenZOutputFile out = password == null ? new SevenZOutputFile(file) : new SevenZOutputFile(file, password)) {
            if (password == null) {
                out.setContentCompression(SevenZMethod.LZMA2);
            } else {
                out.setContentMethods(Collections.singletonList(new org.apache.commons.compress.archivers.sevenz.SevenZMethodConfiguration(
                    SevenZMethod.AES256SHA256, org.apache.commons.compress.archivers.sevenz.TestAesSupport.aesOptions(password))));
            }
            SevenZArchiveEntry dir = new SevenZArchiveEntry();
            dir.setName("资料");
            dir.setDirectory(true);
            out.putArchiveEntry(dir);
            out.closeArchiveEntry();
            writeEntry(out, "资料/数学笔记.txt", "高数重点公式");
            writeEntry(out, "readme.md", "hello-7z");
        }
    }

    private static void writeTarEntry(TarArchiveOutputStream tar, String name, String content, boolean symlink) throws IOException {
        TarArchiveEntry entry = symlink ? new TarArchiveEntry(name, TarArchiveEntry.LF_SYMLINK) : new TarArchiveEntry(name);
        byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
        entry.setSize(symlink ? 0 : bytes.length);
        tar.putArchiveEntry(entry);
        if (!symlink) {
            tar.write(bytes);
        }
        tar.closeArchiveEntry();
    }

    private static void writeTarArchive(File file, String kind) throws IOException {
        try (TarArchiveOutputStream tar = new TarArchiveOutputStream(openCompressor(file, kind))) {
            tar.setLongFileMode(TarArchiveOutputStream.LONGFILE_POSIX);
            writeTarEntry(tar, "docs/", "", false);
            writeTarEntry(tar, "docs/英语作文.txt", "作文模板abc", false);
            writeTarEntry(tar, "main.ts", "console.log(1)", false);
        }
    }

    private static java.io.OutputStream openCompressor(File file, String kind) throws IOException {
        FileOutputStream fos = new FileOutputStream(file);
        if (kind.equals("gz")) {
            return new GZIPOutputStream(fos);
        }
        if (kind.equals("xz")) {
            return new XZOutputStream(fos, new org.tukaani.xz.LZMA2Options());
        }
        return fos;
    }

    @Test
    public void plainSevenZListsAndExtractsSelectively() throws Exception {
        File seven = new File(temp.getRoot(), "study.7z");
        writeSevenZ(seven, null);
        ArchiveEngine.ListResult listed = ArchiveEngine.list(seven, null, "auto", 50);
        assertEquals(3, listed.totalEntries);
        assertFalse(listed.encrypted);
        assertTrue(listed.entries.stream().anyMatch(e -> e.name.equals("资料/数学笔记.txt")));

        File dest = new File(temp.getRoot(), "out7z");
        ArchiveEngine.UnzipOptions options = new ArchiveEngine.UnzipOptions();
        options.entries = Collections.singletonList("资料/数学笔记.txt");
        ArchiveEngine.UnzipResult unzipped = ArchiveEngine.unzip(seven, dest, options, null, null);
        assertEquals(1, unzipped.entryCount);
        assertEquals("高数重点公式", new String(Files.readAllBytes(new File(dest, "资料/数学笔记.txt").toPath()), StandardCharsets.UTF_8));
        assertFalse(new File(dest, "readme.md").exists());
    }

    @Test
    public void aesSevenZHandlesNeedAndWrongAndCorrectPassword() throws Exception {
        File seven = new File(temp.getRoot(), "enc.7z");
        writeSevenZ(seven, "aes-pass-9".toCharArray());
        ArchiveEngine.ListResult listed = ArchiveEngine.list(seven, null, "auto", 50);
        assertTrue(listed.encrypted);

        ArchiveEngine.UnzipOptions noPass = new ArchiveEngine.UnzipOptions();
        try {
            ArchiveEngine.unzip(seven, new File(temp.getRoot(), "no-pass"), noPass, null, null);
            fail("缺少密码应失败");
        } catch (ArchiveEngine.ArchiveException error) {
            assertEquals("NEED_PASSWORD", error.code);
        }

        ArchiveEngine.UnzipOptions wrong = new ArchiveEngine.UnzipOptions();
        wrong.password = "wrong-pass";
        try {
            ArchiveEngine.unzip(seven, new File(temp.getRoot(), "wrong-pass"), wrong, null, null);
            fail("错误密码应失败");
        } catch (ArchiveEngine.ArchiveException error) {
            assertEquals("WRONG_PASSWORD", error.code);
        }

        ArchiveEngine.UnzipOptions right = new ArchiveEngine.UnzipOptions();
        right.password = "aes-pass-9";
        File dest = new File(temp.getRoot(), "right-pass");
        ArchiveEngine.unzip(seven, dest, right, null, null);
        assertEquals("hello-7z", new String(Files.readAllBytes(new File(dest, "readme.md").toPath()), StandardCharsets.UTF_8));
    }

    @Test
    public void tarGzAndTarXzListExtractAndSmartFolder() throws Exception {
        File tgz = new File(temp.getRoot(), "src.tar.gz");
        writeTarArchive(tgz, "gz");
        File txz = new File(temp.getRoot(), "src.tar.xz");
        writeTarArchive(txz, "xz");

        ArchiveEngine.ListResult listed = ArchiveEngine.list(tgz, null, "auto", 50);
        assertEquals(3, listed.totalEntries);

        File destGz = new File(temp.getRoot(), "out-gz");
        ArchiveEngine.UnzipResult resultGz = ArchiveEngine.unzip(tgz, destGz, new ArchiveEngine.UnzipOptions(), null, null);
        assertEquals(3, resultGz.entryCount);
        assertEquals("作文模板abc", new String(Files.readAllBytes(new File(destGz, "docs/英语作文.txt").toPath()), StandardCharsets.UTF_8));
        assertTrue(new File(destGz, "main.ts").isFile());

        File destXz = new File(temp.getRoot(), "out-xz");
        ArchiveEngine.UnzipOptions opts = new ArchiveEngine.UnzipOptions();
        opts.entries = Collections.singletonList("main.ts");
        ArchiveEngine.unzip(txz, destXz, opts, null, null);
        assertEquals("console.log(1)", new String(Files.readAllBytes(new File(destXz, "main.ts").toPath()), StandardCharsets.UTF_8));
    }

    @Test
    public void tarSlipAndSymlinkAreRejectedAtomically() throws Exception {
        File slip = new File(temp.getRoot(), "slip.tar");
        try (TarArchiveOutputStream tar = new TarArchiveOutputStream(openCompressor(slip, "tar"))) {
            writeTarEntry(tar, "ok.txt", "safe", false);
            writeTarEntry(tar, "../escape.txt", "bad", false);
        }
        File slipDest = new File(temp.getRoot(), "slip-out");
        try {
            ArchiveEngine.unzip(slip, slipDest, new ArchiveEngine.UnzipOptions(), null, null);
            fail("Zip Slip 应失败");
        } catch (ArchiveEngine.ArchiveException error) {
            assertEquals("ZIP_SLIP", error.code);
        }
        assertFalse(slipDest.exists());
        assertFalse(new File(temp.getRoot(), "escape.txt").exists());

        File sym = new File(temp.getRoot(), "sym.tar");
        try (TarArchiveOutputStream tar = new TarArchiveOutputStream(openCompressor(sym, "tar"))) {
            TarArchiveEntry link = new TarArchiveEntry("evil-link", TarArchiveEntry.LF_SYMLINK);
            link.setLinkName("/etc/passwd");
            tar.putArchiveEntry(link);
            tar.closeArchiveEntry();
        }
        try {
            ArchiveEngine.unzip(sym, new File(temp.getRoot(), "sym-out"), new ArchiveEngine.UnzipOptions(), null, null);
            fail("符号链接应失败");
        } catch (ArchiveEngine.ArchiveException error) {
            assertEquals("ZIP_SLIP", error.code);
        }
    }

    @Test
    public void singleGzipFileExtractsWithOriginalName() throws Exception {
        File gz = new File(temp.getRoot(), "paper.txt.gz");
        try (GZIPOutputStream out = new GZIPOutputStream(new FileOutputStream(gz))) {
            out.write("gzip single body".getBytes(StandardCharsets.UTF_8));
        }
        ArchiveEngine.ListResult listed = ArchiveEngine.list(gz, null, "auto", 10);
        assertEquals(1, listed.totalEntries);
        File dest = new File(temp.getRoot(), "gz-out");
        ArchiveEngine.unzip(gz, dest, new ArchiveEngine.UnzipOptions(), null, null);
        assertEquals("gzip single body", new String(Files.readAllBytes(new File(dest, "paper.txt").toPath()), StandardCharsets.UTF_8));
    }
}
