package com.vcassistant;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.security.GeneralSecurityException;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

import java.nio.charset.StandardCharsets;

/**
 * 基于 Android Keystore 的 AES-256-GCM 密钥保险柜：密钥材料留在硬件/TEE KeyStore，JS 只拿到密文。
 */
@CapacitorPlugin(name = "SecretVault")
public class SecretVaultPlugin extends Plugin {
    private static final String KEY_ALIAS = "vc_assistant_secret_vault_aes256";
    private static final String KEYSTORE_PROVIDER = "AndroidKeyStore";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final Object KEY_LOCK = new Object();

    private SecretKey getOrCreateKey() throws GeneralSecurityException, java.io.IOException {
        synchronized (KEY_LOCK) {
            KeyStore keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER);
            keyStore.load(null);
            if (keyStore.containsAlias(KEY_ALIAS)) {
                return (SecretKey) keyStore.getKey(KEY_ALIAS, null);
            }
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER);
            generator.init(new KeyGenParameterSpec.Builder(
                    KEY_ALIAS,
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
            )
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build());
            return generator.generateKey();
        }
    }

    @PluginMethod
    public void encrypt(PluginCall call) {
        String plaintext = call.getString("plaintext");
        if (plaintext == null) {
            call.reject("plaintext 不能为空");
            return;
        }
        try {
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
            byte[] encrypted = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            String iv = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP);
            String data = Base64.encodeToString(encrypted, Base64.NO_WRAP);
            JSObject result = new JSObject();
            result.put("value", SecretVaultCodec.format(iv, data));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("密钥加密失败", error);
        }
    }

    @PluginMethod
    public void decrypt(PluginCall call) {
        String ciphertext = call.getString("ciphertext");
        if (ciphertext == null) {
            call.reject("ciphertext 不能为空");
            return;
        }
        try {
            SecretVaultCodec.Parts parts = SecretVaultCodec.parse(ciphertext);
            byte[] iv = Base64.decode(parts.iv(), Base64.NO_WRAP);
            byte[] data = Base64.decode(parts.data(), Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(128, iv));
            String plaintext = new String(cipher.doFinal(data), StandardCharsets.UTF_8);
            JSObject result = new JSObject();
            result.put("value", plaintext);
            call.resolve(result);
        } catch (Exception error) {
            // 密文损坏或 Keystore 密钥失效时显式拒绝，绝不返回空字符串覆盖原数据。
            call.reject("密钥解密失败", error);
        }
    }
}
