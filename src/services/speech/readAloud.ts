import { create } from 'zustand'
import type { TranslationMessage } from '../../i18n/index.js'
import { ApiError } from '../api/client.js'
import { classifyApiError } from '../api/errors.js'
import { synthesizeSpeech } from './providers.js'
import { toSpeechText } from './speechText.js'

/**
 * 朗读：同一时间只读一条回复。
 * PCM 音频边收边按顺序排程播放；MP3/WAV 等压缩格式先解码再播放。
 * 状态：loading（已请求、未出声）→ playing → 结束回到 idle。
 */
export type ReadAloudStatus = 'idle' | 'loading' | 'playing'

type ReadAloudState = {
  /** 正在朗读的回复 id */
  messageId: string | null
  status: ReadAloudStatus
}

export const useReadAloud = create<ReadAloudState>(() => ({ messageId: null, status: 'idle' }))

/** 首帧前多缓冲一点，减少网络抖动造成的断续 */
const START_DELAY = 0.1

let current: {
  controller: AbortController
  context: AudioContext
  sources: Set<AudioBufferSourceNode>
} | null = null

/** 共享 AudioContext：自动朗读没有点击手势，需要复用用户开启朗读时解锁的上下文。 */
let sharedContext: AudioContext | null = null
let autoQueue: Promise<void> = Promise.resolve()
let stopGeneration = 0

const getAudioContext = () => {
  if (!sharedContext || sharedContext.state === 'closed') {
    sharedContext = new AudioContext()
  }
  return sharedContext
}

/** 在用户点击“朗读”开关时调用，提前解锁音频上下文供自动朗读使用。 */
export const primeReadAloud = () => {
  void getAudioContext()
    .resume()
    .catch(() => {})
}

const finish = (controller: AbortController) => {
  if (current?.controller !== controller) {
    return
  }
  for (const source of current.sources) {
    try {
      source.stop()
    } catch {
      // 已结束的节点无需处理
    }
  }
  current = null
  useReadAloud.setState({ messageId: null, status: 'idle' })
}

const stopCurrent = () => {
  if (current) {
    const { controller } = current
    controller.abort()
    finish(controller)
  }
}

/** 停止当前朗读（发送、停止生成、切换会话等场景调用），同时清空自动朗读队列。 */
export const stopReadAloud = () => {
  stopGeneration += 1
  stopCurrent()
}

/** 16-bit 小端 PCM 转成 Float32；奇数字节留到下一段 */
const toFloat32 = (bytes: Uint8Array) => {
  const samples = new Float32Array(bytes.length >> 1)
  const view = new DataView(bytes.buffer, bytes.byteOffset, samples.length * 2)
  for (let i = 0; i < samples.length; i++) {
    samples[i] = view.getInt16(i * 2, true) / 0x8000
  }
  return samples
}

const playBuffer = (
  context: AudioContext,
  buffer: AudioBuffer,
  startAt: number,
  sources: Set<AudioBufferSourceNode>
) => {
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  sources.add(source)
  source.onended = () => sources.delete(source)
  source.start(startAt)
  return source
}

export const describeReadAloudError = (error: unknown): TranslationMessage | string => {
  if (error instanceof ApiError && error.kind === 'protocol') {
    return error.message
  }
  // 400 表示这段正文服务端无法合成，与其余失败区分开
  if (error instanceof ApiError && error.status === 400) {
    return { key: 'ttsUnavailable' }
  }
  switch (classifyApiError(error)) {
    case 'unauthorized':
      return { key: 'apiKeyInvalidRetry' }
    case 'insufficientBalance':
      return { key: 'insufficientBalance' }
    case 'rateLimited':
      return { key: 'rateLimited' }
    default:
      return { key: 'ttsFailed' }
  }
}

const playPcm = async (
  stream: ReadableStream<Uint8Array>,
  sampleRate: number,
  context: AudioContext,
  controller: AbortController,
  sources: Set<AudioBufferSourceNode>
) => {
  const reader = stream.getReader()
  controller.signal.addEventListener('abort', () => void reader.cancel().catch(() => {}))
  let nextTime = 0
  let lastSource: AudioBufferSourceNode | null = null
  let rest = new Uint8Array(0)
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    const bytes = new Uint8Array(rest.length + value.length)
    bytes.set(rest)
    bytes.set(value, rest.length)
    const samples = toFloat32(bytes)
    rest = bytes.slice(samples.length * 2)
    if (samples.length === 0) {
      continue
    }
    const buffer = context.createBuffer(1, samples.length, sampleRate)
    buffer.copyToChannel(samples, 0)
    // 网络慢于播放时从当前时间续上，不补播过去的时间
    nextTime = Math.max(nextTime, context.currentTime + (lastSource ? 0 : START_DELAY))
    lastSource = playBuffer(context, buffer, nextTime, sources)
    nextTime += buffer.duration
    if (useReadAloud.getState().status === 'loading') {
      useReadAloud.setState({ status: 'playing' })
    }
  }
  if (!lastSource || !sources.has(lastSource)) {
    return
  }
  await new Promise<void>((resolve) => {
    lastSource?.addEventListener('ended', () => resolve(), { once: true })
  })
}

const playCompressed = async (
  stream: ReadableStream<Uint8Array>,
  context: AudioContext,
  controller: AbortController,
  sources: Set<AudioBufferSourceNode>
) => {
  const reader = stream.getReader()
  controller.signal.addEventListener('abort', () => void reader.cancel().catch(() => {}))
  const chunks: Uint8Array[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    if (value) {
      chunks.push(value)
    }
  }
  const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0))
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  const buffer = await context.decodeAudioData(bytes.buffer)
  const source = playBuffer(context, buffer, context.currentTime + START_DELAY, sources)
  useReadAloud.setState({ status: 'playing' })
  await new Promise<void>((resolve) => {
    source.addEventListener('ended', () => resolve(), { once: true })
  })
}

/** 开始播放一条回复，返回播放结束（或失败）后 resolve 的 Promise。 */
const startRead = (
  messageId: string,
  text: string,
  onError: (error: unknown) => void,
  voice?: string
) => {
  stopCurrent()
  const controller = new AbortController()
  const context = getAudioContext()
  const sources = new Set<AudioBufferSourceNode>()
  current = { controller, context, sources }
  useReadAloud.setState({ messageId, status: 'loading' })

  return new Promise<void>((resolve) => {
    void (async () => {
      try {
        if (context.state === 'suspended') {
          await context.resume()
        }
        const audio = await synthesizeSpeech(text, controller.signal, voice)
        if (audio.format === 'pcm') {
          await playPcm(audio.stream, audio.sampleRate, context, controller, sources)
        } else {
          await playCompressed(audio.stream, context, controller, sources)
        }
        finish(controller)
      } catch (error) {
        if (!controller.signal.aborted) {
          finish(controller)
          onError(error)
        }
      } finally {
        resolve()
      }
    })()
  })
}

/**
 * 手动朗读：同一条正在朗读时调用等于停止。
 * 必须在点击事件中同步调用：AudioContext 需要用户手势才能出声。
 */
export const toggleReadAloud = (
  messageId: string,
  text: string,
  onError: (error: unknown) => void,
  voice?: string
) => {
  const speechText = toSpeechText(text)
  if (!speechText) {
    onError(new ApiError('protocol', '这段内容没有可朗读的文字。'))
    return
  }
  const reading = useReadAloud.getState().messageId
  stopGeneration += 1
  stopCurrent()
  if (reading === messageId) {
    return
  }
  void startRead(messageId, speechText, onError, voice)
}

/** 自动朗读：按回复完成顺序串行播放，避免多条回答互相打断。 */
export const enqueueReadAloud = (
  messageId: string,
  text: string,
  onError: (error: unknown) => void,
  voice?: string
) => {
  const speechText = toSpeechText(text)
  if (!speechText) {
    return
  }
  const generation = stopGeneration
  autoQueue = autoQueue
    .then(async () => {
      if (generation !== stopGeneration) {
        return
      }
      await startRead(messageId, speechText, onError, voice)
    })
    .catch(() => {})
}
