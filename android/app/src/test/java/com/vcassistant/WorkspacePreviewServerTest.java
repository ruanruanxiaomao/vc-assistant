package com.vcassistant;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;

public class WorkspacePreviewServerTest {

    @Test
    public void evictsOnlyLeastRecentlyUsedTokensWithoutWipingActivePreviews() {
        synchronized (WorkspacePreviewServer.class) {
            WorkspacePreviewServer.PREVIEW_FILES.clear();
        }
        List<String> tokens = new ArrayList<>();
        for (int i = 0; i < 64; i++) {
            tokens.add(WorkspacePreviewServer.registerFile(new File("preview-" + i + ".html")));
        }
        // 触碰第一个 token（模拟 serve 中 PREVIEW_FILES.get），使其变为最近使用
        WorkspacePreviewServer.PREVIEW_FILES.get(tokens.get(0));

        for (int i = 64; i < 70; i++) {
            tokens.add(WorkspacePreviewServer.registerFile(new File("preview-" + i + ".html")));
        }
        assertEquals(64, WorkspacePreviewServer.PREVIEW_FILES.size());
        assertTrue("刚被访问过的旧 token 不应被淘汰", WorkspacePreviewServer.PREVIEW_FILES.containsKey(tokens.get(0)));
        // 淘汰的是最久未访问的 tokens[1..6] 共 6 个，而不是清空全部
        assertFalse(WorkspacePreviewServer.PREVIEW_FILES.containsKey(tokens.get(1)));
        assertFalse(WorkspacePreviewServer.PREVIEW_FILES.containsKey(tokens.get(6)));
        assertTrue(WorkspacePreviewServer.PREVIEW_FILES.containsKey(tokens.get(7)));
        assertTrue(WorkspacePreviewServer.PREVIEW_FILES.containsKey(tokens.get(63)));
        assertTrue(WorkspacePreviewServer.PREVIEW_FILES.containsKey(tokens.get(69)));
        WorkspacePreviewServer.PREVIEW_FILES.clear();
    }
}
