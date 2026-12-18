package com.vcassistant;

import static com.vcassistant.PhoneFileTree.copyStreamLimited;
import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;

public class FileAccessLimitsTest {
    @Test
    public void copyStreamLimitedStopsBeforeExceedingQuota() throws Exception {
        byte[] source = new byte[] {1, 2, 3, 4, 5};
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        boolean failed = false;
        try {
            copyStreamLimited(new ByteArrayInputStream(source), output, 4);
        } catch (IOException expected) {
            failed = true;
        }
        assertEquals(true, failed);
        assertEquals(0, output.size());
    }

    @Test
    public void copyStreamLimitedAllowsExactQuota() throws Exception {
        byte[] source = new byte[] {1, 2, 3, 4};
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        long copied = copyStreamLimited(new ByteArrayInputStream(source), output, 4);
        assertEquals(4L, copied);
        assertArrayEquals(source, output.toByteArray());
    }

    @Test
    public void traversalSegmentsAreDetectedBeforeCanonicalization() {
        assertTrue(WorkspaceFileStore.hasTraversalSegment("a/../phone-folders/m1/x.md"));
        assertTrue(WorkspaceFileStore.hasTraversalSegment("../escape.txt"));
        assertFalse(WorkspaceFileStore.hasTraversalSegment("notes/..hidden/file.md"));
    }

    @Test
    public void continuationChunkReusesFirstChunkEncoding() {
        String key = "unit-test-utf16-le";
        byte[] first = new byte[] {(byte) 0xFF, (byte) 0xFE, 'A', 0, 'B', 0};
        Charset firstCharset = WorkspaceFileStore.resolveTextCharsetForChunk(key, true, 2, first);
        assertEquals(StandardCharsets.UTF_16LE, firstCharset);

        byte[] continuation = new byte[] {'C', 0, 'D', 0};
        Charset nextCharset = WorkspaceFileStore.resolveTextCharsetForChunk(key, false, 0, continuation);
        assertNotNull(nextCharset);
        assertEquals(StandardCharsets.UTF_16LE, nextCharset);
    }
}
