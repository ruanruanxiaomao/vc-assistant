package com.vcassistant;

import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;

import org.junit.Test;

/** BrowserPanePlugin URL 放行策略回归测试。 */
public class BrowserPolicyTest {

    @Test
    public void allowsHttpsAndLocalPreviewPath() {
        assertNull(BrowserPanePlugin.blockedReason(null));
        assertNull(BrowserPanePlugin.blockedReason(""));
        assertNull(BrowserPanePlugin.blockedReason("about:blank"));
        assertNull(BrowserPanePlugin.blockedReason("https://example.com/page"));
        assertNull(BrowserPanePlugin.blockedReason("http://127.0.0.1:" + WorkspacePreviewServer.PORT + "/preview/token"));
        assertNull(BrowserPanePlugin.blockedReason("http://localhost:" + WorkspacePreviewServer.PORT + "/preview/token"));
        assertNull(BrowserPanePlugin.blockedReason("https://example.com:" + LocalAiServer.PORT + "/mcp"));
    }

    @Test
    public void blocksNonHttpsAndCredentials() {
        assertNotNull(BrowserPanePlugin.blockedReason("http://example.com/"));
        assertNotNull(BrowserPanePlugin.blockedReason("file:///etc/hosts"));
        assertNotNull(BrowserPanePlugin.blockedReason("javascript:alert(1)"));
        assertNotNull(BrowserPanePlugin.blockedReason("https://user:pass@example.com/"));
    }

    @Test
    public void blocksLocalConnectorAndNonPreviewPreviewServerPaths() {
        assertNotNull(BrowserPanePlugin.blockedReason("http://127.0.0.1:" + LocalAiServer.PORT + "/mcp"));
        assertNotNull(BrowserPanePlugin.blockedReason("http://localhost:" + LocalAiServer.PORT + "/health"));
        assertNotNull(BrowserPanePlugin.blockedReason("http://127.0.0.1:" + WorkspacePreviewServer.PORT + "/agent-files/x"));
        assertNotNull(BrowserPanePlugin.blockedReason("http://127.0.0.1:" + WorkspacePreviewServer.PORT + "/preview"));
        assertNotNull(BrowserPanePlugin.blockedReason("http://127.0.0.1:" + WorkspacePreviewServer.PORT + "/preview/../mcp"));
    }
}
