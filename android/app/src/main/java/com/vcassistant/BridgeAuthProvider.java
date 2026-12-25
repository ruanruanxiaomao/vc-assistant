package com.vcassistant;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;

/**
 * 向 KY 学习台下发本机连接器随机 Bearer Token 的窄接口。
 * 调用方身份由系统在 Binder 层按调用 UID 解析（getCallingPackage），无法伪造。
 */
public class BridgeAuthProvider extends ContentProvider {

    public static final String AUTHORITY = "com.vcassistant.bridgeauth";
    private static final String KY_PACKAGE = "com.kaoyan.vocab";

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Bundle call(String method, String arg, Bundle extras) {
        String caller = getCallingPackage();
        if (!KY_PACKAGE.equals(caller)) {
            throw new SecurityException("调用方无权获取连接器令牌");
        }
        if (!"getToken".equals(method)) {
            throw new IllegalArgumentException("不支持的调用方法: " + method);
        }
        Bundle result = new Bundle();
        result.putString("token", LocalAiServer.getAuthToken());
        return result;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        return null;
    }

    @Override
    public String getType(Uri uri) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
