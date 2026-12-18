import { ApiError, request } from './client.js'
import { nativeSpeechAvailable, nativeSynthesize, nativeTranscribe } from './nativeSpeech.js'

export type SpeechAudioFormat = 'pcm' | 'wav' | 'mp3' | 'opus'

/** 播放器需要的音频流描述；DeepSeek TTS 输出 24kHz、16-bit、单声道 PCM。 */
export type SpeechAudio = {
  stream: ReadableStream<Uint8Array>
  format: SpeechAudioFormat
  sampleRate: number
}

export const TTS_SAMPLE_RATE = 24000

const trimTrailingSlash = (url: string) => url.trim().replace(/\/+$/, '')

/** 同时兼容 https://api.deepseek.com 与 https://api.deepseek.com/v1 两种填法。 */
export const deepseekToolUrl = (baseUrl: string, tool: 'asr' | 'tts') => {
  const base = trimTrailingSlash(baseUrl)
  return `${base.endsWith('/v1') ? base : `${base}/v1`}/tools/${tool}`
}

/** DeepSeek ASR：整段上传 WAV / Ogg Opus，返回完整文本。 */
export const transcribeDeepSeek = async (
  config: { baseUrl: string; apiKey: string },
  audio: Blob,
  signal?: AbortSignal
): Promise<string> => {
  const url = deepseekToolUrl(config.baseUrl, 'asr')
  if (nativeSpeechAvailable()) {
    return nativeTranscribe(url, config.apiKey, audio, undefined, signal)
  }
  const form = new FormData()
  form.append('file', audio, 'recording.wav')
  const response = await request(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.apiKey}` },
    body: form,
    signal,
  })
  const raw = await response.text()
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    throw new ApiError('protocol', raw)
  }
  if (
    typeof body !== 'object' ||
    body === null ||
    !('text' in body) ||
    typeof body.text !== 'string'
  ) {
    throw new ApiError('protocol', raw)
  }
  return body.text
}

/** DeepSeek TTS：请求裸 PCM，响应边合成边返回。 */
export const synthesizeDeepSeek = async (
  config: { baseUrl: string; apiKey: string; voice: string },
  text: string,
  signal: AbortSignal
): Promise<SpeechAudio> => {
  const payload = { text, voice_id: config.voice, format: 'pcm', filter_markdown: true }
  const url = deepseekToolUrl(config.baseUrl, 'tts')
  if (nativeSpeechAvailable()) {
    return nativeSynthesize(url, config.apiKey, payload, signal)
  }
  const response = await request(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  })
  if (!response.body) {
    throw new ApiError('protocol', await response.text())
  }
  return { stream: response.body, format: 'pcm', sampleRate: TTS_SAMPLE_RATE }
}
