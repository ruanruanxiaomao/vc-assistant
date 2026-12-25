package org.apache.commons.compress.archivers.sevenz;

/** 测试专用：桥接 commons-compress 包内 AES256Options 以生成 AES-256 加密的 7z 样本。 */
public final class TestAesSupport {
    private TestAesSupport() {
    }

    public static Object aesOptions(char[] password) {
        return new AES256Options(password);
    }
}
