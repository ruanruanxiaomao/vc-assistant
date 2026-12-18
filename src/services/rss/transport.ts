import { Capacitor, CapacitorHttp } from '@capacitor/core'
import type { FetchedFeed } from './types.js'
import { RSS_LIMITS } from './types.js'
import { safeHttpUrl } from './urls.js'

const ACCEPT =
  'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5'

const assertContentLength = (value: string | null) => {
  if (!value) {
    return
  }
  const length = Number(value)
  if (Number.isFinite(length) && length > RSS_LIMITS.xmlBytes) {
    throw new Error('订阅内容超过 1 MB 上限，已停止读取。')
  }
}

const assertXmlSize = (xml: string) => {
  if (new TextEncoder().encode(xml).byteLength > RSS_LIMITS.xmlBytes) {
    throw new Error('订阅内容超过 1 MB 上限，已停止解析。')
  }
}

const readNative = async (url: string): Promise<FetchedFeed> => {
  const response = await CapacitorHttp.request({
    url,
    method: 'GET',
    responseType: 'text',
    headers: { Accept: ACCEPT },
    connectTimeout: RSS_LIMITS.timeoutMs,
    readTimeout: RSS_LIMITS.timeoutMs,
  })
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`订阅服务器返回 HTTP ${response.status}。`)
  }
  assertContentLength(response.headers['content-length'] ?? null)
  const data: unknown = response.data
  if (typeof data !== 'string') {
    throw new Error('订阅服务器未返回可读取的 XML 文本。')
  }
  assertXmlSize(data)
  return { xml: data, finalUrl: safeHttpUrl(response.url, url) ?? url }
}

const readWeb = async (url: string, signal: AbortSignal): Promise<FetchedFeed> => {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: ACCEPT },
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'follow',
  })
  if (!response.ok) {
    throw new Error(`订阅服务器返回 HTTP ${response.status}。`)
  }
  assertContentLength(response.headers.get('content-length'))

  const charset = /charset\s*=\s*["']?([^\s;"']+)/i.exec(
    response.headers.get('content-type') ?? ''
  )?.[1]
  let decoder: TextDecoder
  try {
    decoder = new TextDecoder(charset || 'utf-8')
  } catch {
    decoder = new TextDecoder('utf-8')
  }

  if (!response.body) {
    const xml = await response.text()
    assertXmlSize(xml)
    return { xml, finalUrl: safeHttpUrl(response.url, url) ?? url }
  }

  const reader = response.body.getReader()
  const parts: string[] = []
  let bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      bytes += value.byteLength
      if (bytes > RSS_LIMITS.xmlBytes) {
        await reader.cancel()
        throw new Error('订阅内容超过 1 MB 上限，已停止读取。')
      }
      parts.push(decoder.decode(value, { stream: true }))
    }
    parts.push(decoder.decode())
  } finally {
    reader.releaseLock()
  }

  return { xml: parts.join(''), finalUrl: safeHttpUrl(response.url, url) ?? url }
}

export const fetchFeedXml = async (url: string): Promise<FetchedFeed> => {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`请求超时（${RSS_LIMITS.timeoutMs / 1000} 秒），请稍后重试。`))
      controller.abort()
    }, RSS_LIMITS.timeoutMs)
  })

  try {
    const request = Capacitor.isNativePlatform() ? readNative(url) : readWeb(url, controller.signal)
    return await Promise.race([request, timeout])
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer)
    }
  }
}
