import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from '@capacitor/core'
import { ApiError } from './client.js'
import { getAbortReason, throwIfAborted } from '../../utils/abort.js'

type NativeChatEvent = {
  callId?: string
  status?: number
  contentType?: string
  chunk?: string
  message?: string
}

type NativeChatPlugin = {
  start(options: {
    url: string
    callId: string
    headers: string
    body: string
  }): Promise<{ callId: string }>
  stop(options: { callId: string }): Promise<void>
  addListener(
    eventName: 'meta' | 'chunk' | 'done' | 'error',
    listenerFunc: (data: NativeChatEvent) => void
  ): Promise<PluginListenerHandle>
}

type StreamMeta = {
  status: number
  contentType: string
}

const NativeChat = registerPlugin<NativeChatPlugin>('StreamingChat')

const errorMessage = (value: unknown) =>
  value instanceof Error ? value.message : String(value)

/** 安卓原生 HTTP 流：绕过 WebView 预检，同时保留 SSE 的实时分片。 */
export const requestNativeChatStream = async (
  url: string,
  init: RequestInit
): Promise<Response> => {
  if (!Capacitor.isPluginAvailable('StreamingChat')) {
    throw new ApiError('protocol', '原生流式聊天插件不可用。')
  }
  const signal = init.signal ?? undefined
  throwIfAborted(signal)
  const callId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  const encoder = new TextEncoder()
  const headers: Record<string, string> = {}
  new Headers(init.headers).forEach((value, key) => {
    headers[key] = value
  })
  const body =
    typeof init.body === 'string'
      ? init.body
      : JSON.stringify(init.body ?? {})

  let controller: ReadableStreamDefaultController<Uint8Array> | undefined
  let finished = false
  const listeners: PluginListenerHandle[] = []
  let resolveMeta!: (meta: StreamMeta) => void
  let rejectMeta!: (error: unknown) => void
  const metaPromise = new Promise<StreamMeta>((resolve, reject) => {
    resolveMeta = resolve
    rejectMeta = reject
  })
  void metaPromise.catch(() => {})

  const cleanup = () => {
    for (const listener of listeners.splice(0)) {
      void listener.remove()
    }
    signal?.removeEventListener('abort', onAbort)
  }

  const fail = (error: unknown) => {
    if (finished) {
      return
    }
    finished = true
    const normalized =
      error instanceof ApiError
        ? error
        : new ApiError('network', errorMessage(error))
    controller?.error(normalized)
    rejectMeta(normalized)
    cleanup()
    void NativeChat.stop({ callId }).catch(() => {})
  }

  const onAbort = () => fail(getAbortReason(signal as AbortSignal))

  const stream = new ReadableStream<Uint8Array>({
    start(streamController) {
      controller = streamController
    },
    cancel() {
      if (!finished) {
        finished = true
        cleanup()
        void NativeChat.stop({ callId }).catch(() => {})
      }
    },
  })

  listeners.push(
    await NativeChat.addListener('meta', (data) => {
      if (data.callId !== callId) {
        return
      }
      resolveMeta({
        status: Number(data.status ?? 0),
        contentType: String(data.contentType ?? 'application/octet-stream'),
      })
    })
  )
  listeners.push(
    await NativeChat.addListener('chunk', (data) => {
      if (data.callId !== callId || finished) {
        return
      }
      try {
        controller?.enqueue(encoder.encode(String(data.chunk ?? '')))
      } catch (error) {
        fail(error)
      }
    })
  )
  listeners.push(
    await NativeChat.addListener('done', (data) => {
      if (data.callId !== callId || finished) {
        return
      }
      finished = true
      try {
        controller?.close()
      } finally {
        cleanup()
      }
    })
  )
  listeners.push(
    await NativeChat.addListener('error', (data) => {
      if (data.callId !== callId) {
        return
      }
      const status = Number(data.status ?? 0)
      fail(
        new ApiError(
          status >= 400 ? 'http' : status === 0 ? 'network' : 'stream',
          String(data.message ?? 'Native streaming request failed'),
          status || undefined
        )
      )
    })
  )

  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    await NativeChat.start({
      url,
      callId,
      headers: JSON.stringify(headers),
      body,
    })
    const meta = await metaPromise
    return new Response(stream, {
      status: meta.status,
      headers: { 'Content-Type': meta.contentType },
    })
  } catch (error) {
    fail(error)
    throw error
  }
}
