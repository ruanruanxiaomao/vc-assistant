import { Capacitor, registerPlugin } from '@capacitor/core'
import { ApiError } from '../api/client.js'
import type { SpeechAudio } from '../api/speech.js'
import { throwIfAborted } from '../../utils/abort.js'

type LocalTtsResult = {
  audio: string
  sampleRate: number
  format: 'pcm'
}

type LocalTtsPlugin = {
  speak(options: { text: string; voice: string; speed?: number }): Promise<LocalTtsResult>
  transcribe(options: { audio: string }): Promise<{ text: string }>
  getVoices(): Promise<{ engine: string; sampleRate: number; voices: string }>
}

const LocalTts = registerPlugin<LocalTtsPlugin>('LocalTts')

const base64ToBytes = (value: string) => {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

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

export const localTtsAvailable = () => Capacitor.isNativePlatform()

export const synthesizeLocalTts = async (
  text: string,
  voice: string,
  speed: number,
  signal: AbortSignal
): Promise<SpeechAudio> => {
  if (!localTtsAvailable()) {
    throw new ApiError('protocol', '本地 Piper TTS 仅支持 Android App。')
  }
  if (/[\u3400-\u9fff]/.test(text)) {
    throw new ApiError(
      'protocol',
      '本地 Piper 目前只有英文音色。中文语音请切换到 DeepSeek 语音 API，并使用 tide 男声或 stella 女声。'
    )
  }
  throwIfAborted(signal)
  let result: LocalTtsResult
  try {
    result = await LocalTts.speak({ text, voice, speed })
  } catch (error) {
    throw new ApiError(
      'protocol',
      error instanceof Error ? error.message : String(error)
    )
  }
  throwIfAborted(signal)
  const bytes = base64ToBytes(result.audio)
  return {
    format: 'pcm',
    sampleRate: result.sampleRate,
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes)
        controller.close()
      },
    }),
  }
}

export const transcribeLocalSpeech = async (
  audio: Blob,
  signal: AbortSignal
): Promise<string> => {
  if (!localTtsAvailable()) {
    throw new ApiError('protocol', '本地 SenseVoice 识别仅支持 Android App。')
  }
  throwIfAborted(signal)
  const base64 = await blobToBase64(audio)
  throwIfAborted(signal)
  try {
    const result = await LocalTts.transcribe({ audio: base64 })
    throwIfAborted(signal)
    return result.text.trim()
  } catch (error) {
    throw new ApiError(
      'protocol',
      error instanceof Error ? error.message : String(error)
    )
  }
}
