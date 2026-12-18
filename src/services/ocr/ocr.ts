import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import {
  DEFAULT_OCR_LANGUAGES,
  MAX_OCR_IMAGE_BYTES,
  OcrError,
  type OcrCallbacks,
  type OcrErrorEvent,
  type OcrProgress,
  type OcrResult,
  type OcrSource,
} from './types.js'

type OcrNativePlugin = {
  recognizeImage(options: {
    base64?: string
    path?: string
    languages: string[]
    callId: string
  }): Promise<OcrResult>
  addListener(
    eventName: 'ocrProgress',
    listener: (event: OcrProgress) => void
  ): Promise<PluginListenerHandle>
  addListener(
    eventName: 'ocrError',
    listener: (event: OcrErrorEvent) => void
  ): Promise<PluginListenerHandle>
}

const Ocr = registerPlugin<OcrNativePlugin>('Ocr')

export const ocrAvailable = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Ocr')

export const normalizeOcrLanguages = (languages: readonly string[] = DEFAULT_OCR_LANGUAGES) => {
  const requested = languages.length === 0 ? DEFAULT_OCR_LANGUAGES : languages
  const normalized: string[] = []
  for (const language of requested) {
    const value = language.trim().toLowerCase()
    if (!/^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(value)) {
      throw new OcrError(`无效的 OCR 语言代码：${language}`, 'INVALID_LANGUAGES')
    }
    if (!normalized.includes(value)) {
      normalized.push(value)
    }
  }
  if (normalized.length > 5) {
    throw new OcrError('一次最多加载 5 种 OCR 语言', 'INVALID_LANGUAGES')
  }
  return normalized
}

const asOcrError = (error: unknown): OcrError => {
  if (error instanceof OcrError) {
    return error
  }
  if (error instanceof Error) {
    const code = 'code' in error && typeof error.code === 'string' ? error.code : 'OCR_FAILED'
    return new OcrError(error.message, code)
  }
  return new OcrError(String(error))
}

export const describeOcrError = (error: unknown) => {
  const ocrError = asOcrError(error)
  switch (ocrError.code) {
    case 'UNAVAILABLE':
      return '本地 OCR 仅在 Android App 中可用，请先注册 OcrPlugin。'
    case 'INVALID_SOURCE':
      return '请选择一张图片后再识别。'
    case 'INVALID_BASE64':
      return '图片数据无效，请重新选择。'
    case 'INVALID_PATH':
      return '图片路径无效。'
    case 'IMAGE_TOO_LARGE':
      return '图片不能超过 20 MB。'
    case 'IMAGE_READ_FAILED':
      return '无法读取图片，请通过系统图片选择器重新选择。'
    case 'IMAGE_DECODE_FAILED':
      return '无法解码图片，请选择 PNG、JPEG 或 WebP 图片。'
    case 'MISSING_LANGUAGE_DATA':
      return '缺少 OCR 语言数据，请安装 eng.traineddata 和 chi_sim.traineddata。'
    case 'LANGUAGE_DATA_FAILED':
    case 'LANGUAGE_INIT_FAILED':
      return '本地 OCR 语言数据初始化失败。'
    case 'INVALID_LANGUAGES':
      return ocrError.message
    case 'CANCELLED':
      return 'OCR 已取消。'
    default:
      return ocrError.message
  }
}

/** Reads the picker File in memory. No upload, cache file, or workspace image copy is created. */
export const readImageAsBase64 = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    if (file.size > MAX_OCR_IMAGE_BYTES) {
      reject(new OcrError('图片不能超过 20 MB', 'IMAGE_TOO_LARGE'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new OcrError('无法读取所选图片', 'IMAGE_READ_FAILED'))
    reader.onabort = () => reject(new OcrError('图片读取已取消', 'IMAGE_READ_FAILED'))
    reader.onload = () => {
      const value = String(reader.result)
      const comma = value.indexOf(',')
      if (!value.startsWith('data:') || comma < 0) {
        reject(new OcrError('图片数据无效', 'INVALID_BASE64'))
        return
      }
      resolve(value.slice(comma + 1))
    }
    reader.readAsDataURL(file)
  })

/**
 * Recognizes one base64 image or readable path on-device.
 * Progress and errors are delivered through callbacks and Capacitor events scoped by callId.
 */
export const recognizeImage = async (
  source: OcrSource,
  languages: readonly string[] = DEFAULT_OCR_LANGUAGES,
  callbacks: OcrCallbacks = {}
): Promise<OcrResult> => {
  const callId = crypto.randomUUID()
  let errorNotified = false
  let progressHandle: PluginListenerHandle | undefined
  let errorHandle: PluginListenerHandle | undefined

  try {
    if (!ocrAvailable()) {
      throw new OcrError('本地 OCR 仅在 Android App 中可用', 'UNAVAILABLE')
    }
    const hasBase64 =
      'base64' in source && typeof source.base64 === 'string' && source.base64.length > 0
    const hasPath = 'path' in source && typeof source.path === 'string' && source.path.length > 0
    if (hasBase64 === hasPath) {
      throw new OcrError('base64 和 path 必须且只能提供一个', 'INVALID_SOURCE')
    }
    const normalizedLanguages = normalizeOcrLanguages(languages)
    const options = {
      languages: normalizedLanguages,
      callId,
      ...(hasBase64 ? { base64: source.base64 } : { path: source.path }),
    }

    progressHandle = await Ocr.addListener('ocrProgress', (event: OcrProgress) => {
      if (event.callId === callId) {
        callbacks.onProgress?.(event)
      }
    })
    errorHandle = await Ocr.addListener('ocrError', (event: OcrErrorEvent) => {
      if (event.callId === callId) {
        errorNotified = true
        callbacks.onError?.(new OcrError(event.message, event.code))
      }
    })

    return await Ocr.recognizeImage(options)
  } catch (error) {
    const ocrError = asOcrError(error)
    if (!errorNotified) {
      errorNotified = true
      callbacks.onError?.(ocrError)
    }
    throw ocrError
  } finally {
    await Promise.allSettled([progressHandle?.remove(), errorHandle?.remove()])
  }
}
