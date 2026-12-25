package com.vcassistant;

/**
 * 保险柜密文封装格式（v1:<base64 iv>:<base64 密文>）校验，纯 Java 便于 JVM 单测。
 */
public final class SecretVaultCodec {
    private static final String VERSION = "v1";
    private static final int MAX_ENCODED_LENGTH = 256 * 1024;

    private SecretVaultCodec() {
    }

    public record Parts(String iv, String data) {
    }

    public static String format(String ivBase64, String dataBase64) {
        if (!isValidBase64(ivBase64) || !isValidBase64(dataBase64)) {
            throw new IllegalArgumentException("密文 Base64 段无效");
        }
        return VERSION + ":" + ivBase64 + ":" + dataBase64;
    }

    public static Parts parse(String encoded) {
        if (encoded == null || encoded.length() > MAX_ENCODED_LENGTH) {
            throw new IllegalArgumentException("密文长度非法");
        }
        String[] parts = encoded.split(":", -1);
        if (parts.length != 3 || !VERSION.equals(parts[0]) || !isValidBase64(parts[1]) || !isValidBase64(parts[2])) {
            throw new IllegalArgumentException("密文格式无效");
        }
        return new Parts(parts[1], parts[2]);
    }

    private static boolean isValidBase64(String value) {
        return value != null
                && value.length() >= 4
                && value.length() % 4 == 0
                && value.matches("[A-Za-z0-9+/]+={0,2}");
    }
}
