import { RSS_LIMITS } from './types.js'

const unsafeUrl = () => new Error('仅支持无账号凭据的 HTTP/HTTPS 地址。')

export const normalizeFeedUrl = (value: string) => {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw new Error('请输入完整的订阅地址，例如 https://example.com/feed.xml。')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw unsafeUrl()
  }
  if (url.username || url.password) {
    throw unsafeUrl()
  }
  url.hash = ''
  if (url.href.length > RSS_LIMITS.urlChars) {
    throw new Error('订阅地址过长。')
  }
  return url.href
}

export const safeHttpUrl = (value: string | null | undefined, baseUrl?: string) => {
  const input = value?.trim()
  if (!input) {
    return null
  }
  try {
    const url = baseUrl ? new URL(input, baseUrl) : new URL(input)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null
    }
    if (url.username || url.password || url.href.length > RSS_LIMITS.urlChars) {
      return null
    }
    url.hash = ''
    return url.href
  } catch {
    return null
  }
}

export const stripUnsafeControls = (value: string) =>
  Array.from(value)
    .filter((character) => {
      const point = character.codePointAt(0) ?? 0
      const control = point <= 8 || point === 11 || point === 12 || (point >= 14 && point <= 31)
      const directionMark =
        (point >= 0x202a && point <= 0x202e) || (point >= 0x2066 && point <= 0x2069)
      return point !== 127 && !control && !directionMark
    })
    .join('')

export const cleanErrorText = (value: unknown) =>
  stripUnsafeControls(String(value)).replace(/\s+/g, ' ').trim().slice(0, 240)

export const rssErrorMessage = (error: unknown) => {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return `请求超时（${RSS_LIMITS.timeoutMs / 1000} 秒），请稍后重试。`
  }
  if (error instanceof TypeError) {
    return '网络请求失败，请检查网络、订阅地址或跨域（CORS）限制。'
  }
  const message = cleanErrorText(
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? error.message
        : error
  )
  return message || '操作失败，请稍后重试。'
}
