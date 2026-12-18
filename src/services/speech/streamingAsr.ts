import { Capacitor, registerPlugin } from '@capacitor/core'

type StreamingPlugin = {
  startStreaming(): Promise<void>
  acceptWaveform(options: { audio: string }): Promise<{ text: string; endpoint: boolean }>
  finishStreaming(): Promise<{ text: string }>
  cancelStreaming(): Promise<void>
}

const LocalStreaming = registerPlugin<StreamingPlugin>('LocalTts')

export const streamingAsrAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalTts')

const samplesToBase64 = (samples: Float32Array) => {
  const bytes = new Uint8Array(samples.length * 2)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true)
  }
  let binary = ''
  const block = 8192
  for (let i = 0; i < bytes.length; i += block) {
    binary += String.fromCharCode(...bytes.subarray(i, i + block))
  }
  return btoa(binary)
}

export const startStreaming = () => LocalStreaming.startStreaming()

export const acceptStreamingSamples = (samples: Float32Array) =>
  LocalStreaming.acceptWaveform({ audio: samplesToBase64(samples) })

export const finishStreaming = async () => {
  const result = await LocalStreaming.finishStreaming()
  return result.text ?? ''
}

export const cancelStreaming = async () => {
  try {
    await LocalStreaming.cancelStreaming()
  } catch {
    // 流已释放或插件不支持取消时忽略
  }
}
