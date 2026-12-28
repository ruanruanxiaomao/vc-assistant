import { Capacitor } from '@capacitor/core'
import { useEffect, useState } from 'react'

export interface InputCapabilities {
  /** 是否运行在 Capacitor 原生壳内（Android / iOS） */
  isNative: boolean
  /** 是否运行在 Android 原生壳内 */
  isNativeAndroid: boolean
  /** 是否运行在 iOS Safari（用于限定 Safari 专属焦点补丁） */
  isIosSafari: boolean
  /** 主指针是否为粗粒度触控（手机/平板为 true，插鼠标的桌面为 false） */
  isCoarsePointer: boolean
  /** 是否允许进页面/切会话时自动聚焦输入框（仅纯桌面非触控环境为 true） */
  allowAutoFocus: boolean
}

export const detectCapabilities = (): InputCapabilities => {
  const isNative = Capacitor.isNativePlatform()
  const platform = Capacitor.getPlatform()
  const isNativeAndroid = isNative && platform === 'android'
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const isIosSafari =
    !isNative &&
    /iP(hone|ad|od)/.test(ua) &&
    /WebKit/.test(ua) &&
    !/CriOS|FxiOS|EdgiOS/.test(ua)
  const isCoarsePointer =
    typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

  return {
    isNative,
    isNativeAndroid,
    isIosSafari,
    isCoarsePointer,
    // 原生 App 或触控主设备永不自动聚焦弹软键盘
    allowAutoFocus: !isNative && !isCoarsePointer,
  }
}

/** 在应用启动早期标记平台能力，供 CSS 精准分层控制。 */
export const applyPlatformAttributes = () => {
  const root = document.documentElement
  const caps = detectCapabilities()
  root.dataset.platform = caps.isNative ? Capacitor.getPlatform() : 'web'
  if (caps.isNative) {
    root.dataset.native = 'true'
  } else {
    delete root.dataset.native
  }
}

export const useInputCapabilities = (): InputCapabilities => {
  const [caps, setCaps] = useState<InputCapabilities>(detectCapabilities)

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)')
    const onChange = () => setCaps(detectCapabilities())
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  return caps
}
