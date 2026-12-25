package com.vcassistant;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;

import org.junit.Test;

public class SecretVaultCodecTest {
    @Test
    public void formatAndParseRoundTrip() {
        String encoded = SecretVaultCodec.format("MTIzNDU2Nzg5MDEy", "Z2hvc3Q6YWVzX2djbV9jaXBoZXJ0ZXh0");
        assertEquals("v1:MTIzNDU2Nzg5MDEy:Z2hvc3Q6YWVzX2djbV9jaXBoZXJ0ZXh0", encoded);
        SecretVaultCodec.Parts parts = SecretVaultCodec.parse(encoded);
        assertEquals("MTIzNDU2Nzg5MDEy", parts.iv());
        assertEquals("Z2hvc3Q6YWVzX2djbV9jaXBoZXJ0ZXh0", parts.data());
    }

    @Test
    public void rejectsMalformedCiphertexts() {
        assertThrows(IllegalArgumentException.class, () -> SecretVaultCodec.parse(null));
        assertThrows(IllegalArgumentException.class, () -> SecretVaultCodec.parse(""));
        assertThrows(IllegalArgumentException.class, () -> SecretVaultCodec.parse("v2:MTIzNDU2Nzg5MDEy:YWJjZA=="));
        assertThrows(IllegalArgumentException.class, () -> SecretVaultCodec.parse("v1:onlytwo"));
        assertThrows(IllegalArgumentException.class, () -> SecretVaultCodec.parse("v1:MTIzNDU2Nzg5MDEy:YWJjZA==:extra"));
        assertThrows(IllegalArgumentException.class, () -> SecretVaultCodec.parse("v1::YWJjZA=="));
        assertThrows(IllegalArgumentException.class, () -> SecretVaultCodec.parse("v1:MTIz:bad*base64"));
        assertThrows(IllegalArgumentException.class, () -> SecretVaultCodec.parse("v1:MTIzNDU2Nzg5MDEy:abc"));
        assertThrows(IllegalArgumentException.class, () -> SecretVaultCodec.format("abc", "YWJjZA=="));
    }
}
