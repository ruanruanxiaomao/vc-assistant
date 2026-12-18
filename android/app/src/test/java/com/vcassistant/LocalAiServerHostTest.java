package com.vcassistant;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LocalAiServerHostTest {
    @Test
    public void loopbackHostHeadersAreAccepted() {
        assertTrue(LocalAiServer.isLoopbackHostHeader("127.0.0.1:18343"));
        assertTrue(LocalAiServer.isLoopbackHostHeader("localhost:18343"));
        assertTrue(LocalAiServer.isLoopbackHostHeader("LOCALHOST"));
        assertTrue(LocalAiServer.isLoopbackHostHeader("[::1]:18343"));
    }

    @Test
    public void nonLoopbackHostHeadersAreRejected() {
        assertFalse(LocalAiServer.isLoopbackHostHeader(null));
        assertFalse(LocalAiServer.isLoopbackHostHeader(""));
        assertFalse(LocalAiServer.isLoopbackHostHeader("evil.example:18343"));
        assertFalse(LocalAiServer.isLoopbackHostHeader("127.0.0.1.evil.example"));
        assertFalse(LocalAiServer.isLoopbackHostHeader("127.0.0.1:18343:evil"));
        assertFalse(LocalAiServer.isLoopbackHostHeader("[::2]:18343"));
    }
}
