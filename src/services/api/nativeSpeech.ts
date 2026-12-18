import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { throwIfAborted } from '../../utils/abort.js'
import { ApiError } from './client.js'
import type { SpeechAudio, SpeechAudioFormat } from './speech.js'

/** 安卓 WebView 直接请求部分语音 API 会受 CORS 限制；原生 HTTP 仅用于语音上传/下载。 */
export const nativeSpeechAvailable = () => Capacitor.isNativePlatform()

const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => {
      const result = String(reader.result)
      resolve(result.slice(result.indexOf(',') + 1))
    }
    reader.readAsDataURL(blob)
  })

const base64ToBytes = (value: unknown): Uint8Array => {
  if (typeof value !== 'string') {
    throw new ApiError('protocol', 'Native speech response did not contain base64 audio')
  }
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

const oneChunkStream = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })

const errorMessage = (data: unknown) => {
  if (typeof data === 'string') {
    return data
  }
  try {
    return JSON.stringify(data)
  } catch {
    return String(data)
  }
}

const detectFormat = (contentType: string): SpeechAudioFormat => {
  if (contentType.includes('mp3') || contentType.includes('mpeg')) {
    return 'mp3'
  }
  if (contentType.includes('wav')) {
    return 'wav'
  }
  if (contentType.includes('opus') || contentType.includes('ogg')) {
    return 'opus'
  }
  return 'pcm'
}

export const nativeTranscribe = async (
  url: string,
  apiKey: string,
  audio: Blob,
  model: string | undefined,
  signal?: AbortSignal
): Promise<string> => {
  throwIfAborted(signal)
  const base64 = await blobToBase64(audio)
  throwIfAborted(signal)
  const data: Record<string, string>[] = [
    {
      key: 'file',
      value: base64,
      type: 'base64File',
      contentType: audio.type || 'audio/wav',
      fileName: 'recording.wav',
    },
  ]
  if (model) {
    data.push({ key: 'model', value: model, type: 'string' })
  }
  const boundary = `----VoiceChat${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
  const response = await CapacitorHttp.request({
    url,
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
    },
    dataType: 'formData',
    data,
    responseType: 'json',
    connectTimeout: 30_000,
    readTimeout: 120_000,
  })
  throwIfAborted(signal)
  if (response.status < 200 || response.status >= 300) {
    throw new ApiError('http', errorMessage(response.data), response.status)
  }
  const body = response.data as { text?: unknown }
  if (typeof body?.text !== 'string') {
    throw new ApiError('protocol', 'ASR response missing text')
  }
  return body.text
}

export const nativeSynthesize = async (
  url: string,
  apiKey: string,
  payload: Record<string, unknown>,
  signal: AbortSignal
): Promise<SpeechAudio> => {
  throwIfAborted(signal)
  const response = await CapacitorHttp.request({
    url,
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    data: payload,
    responseType: 'arraybuffer',
    connectTimeout: 30_000,
    readTimeout: 120_000,
  })
  throwIfAborted(signal)
  if (response.status < 200 || response.status >= 300) {
    throw new ApiError('http', errorMessage(response.data), response.status)
  }
  const contentType = response.headers['Content-Type'] || response.headers['content-type'] || ''
  return {
    stream: oneChunkStream(base64ToBytes(response.data)),
    format: detectFormat(contentType),
    sampleRate: 24000,
  }
}
