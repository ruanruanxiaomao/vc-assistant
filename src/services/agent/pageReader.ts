import { Capacitor } from '@capacitor/core'
import { Readability } from '@mozilla/readability'
import { spotlightUntrusted } from '../security/untrusted.js'
import { throwIfAborted } from '../../utils/abort.js'
import { validatePublicHttpUrl } from '../../utils/url.js'
import { AgentTools } from './agentToolsPlugin.js'

const htmlToText = (html: string) => {
  const stripTags = () =>
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  if (typeof DOMParser === 'undefined') {
    return stripTags()
  }
  const doc = new DOMParser().parseFromString(html, 'text/html')
  // 复用 Mozilla Readability（项目已有依赖）：先取正文，去掉导航、页脚和模板残留。
  try {
    const article = new Readability(doc.cloneNode(true) as Document).parse()
    const text = (article?.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
    if (text.length >= 40) {
      return text
    }
  } catch {
    // 短页面或结构异常时退回下面的兜底提取。
  }
  doc.querySelectorAll('script,style,noscript,iframe,svg').forEach((node) => node.remove())
  return (doc.body?.innerText ?? doc.body?.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

const readPublicHtmlOnWeb = async (
  initialUrl: string,
  signal: AbortSignal,
  maxBytes: number
): Promise<string> => {
  let current = validatePublicHttpUrl(initialUrl)
  for (let redirect = 0; redirect < 4; redirect += 1) {
    const response = await fetch(current.toString(), {
      method: 'GET',
      signal,
      redirect: 'manual',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get('Location')
      if (!location) {
        throw new Error('Redirect is missing a target')
      }
      const next = validatePublicHttpUrl(new URL(location, current.toString()).toString())
      if (current.protocol === 'https:' && next.protocol === 'http:') {
        throw new Error('HTTPS pages cannot redirect to HTTP')
      }
      current = next
      continue
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} while reading ${current.toString()}`)
    }
    if (!response.body) {
      return (await response.text()).slice(0, maxBytes)
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let bytes = 0
    let text = ''
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) {
          break
        }
        bytes += value.byteLength
        if (bytes > maxBytes) {
          await reader.cancel()
          text += decoder.decode()
          return `${text}\n…（页面内容过长，已截断）`
        }
        text += decoder.decode(value, { stream: true })
      }
      text += decoder.decode()
      return text
    } finally {
      reader.releaseLock()
    }
  }
  throw new Error('Too many redirects')
}

export const readUrl = async (url: string, signal: AbortSignal) => {
  throwIfAborted(signal)
  const parsed = validatePublicHttpUrl(url)
  let html: string
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AgentTools')) {
    const callId = `url-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
    let rejectAbort: ((reason: unknown) => void) | undefined
    const abortPromise = new Promise<never>((_, reject) => {
      rejectAbort = reject
    })
    const onAbort = () => {
      void AgentTools.cancelReadUrl({ callId }).catch(() => undefined)
      rejectAbort?.(signal.reason ?? new Error('已取消读取'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    try {
      const result = await Promise.race([
        AgentTools.readPublicUrl({
          url: parsed.toString(),
          maxBytes: 2 * 1024 * 1024,
          callId,
        }),
        abortPromise,
      ])
      throwIfAborted(signal)
      html = result.text
    } finally {
      signal.removeEventListener('abort', onAbort)
    }
  } else {
    try {
      html = await readPublicHtmlOnWeb(parsed.toString(), signal, 2 * 1024 * 1024)
    } catch (error) {
      if (signal.aborted) {
        throw error
      }
      if (error instanceof TypeError) {
        throw new Error(
          '网页预览受浏览器跨域（CORS）限制，无法直接读取该站点。请在 Android App 里打开内置浏览器，或改用其他公开来源。'
        )
      }
      throw error
    }
  }
  const text = htmlToText(html)
  if (!text.trim()) {
    return '[page has no readable text]'
  }
  /* 网页正文同样是外部不可信内容，交给模型前先隔离。 */
  return spotlightUntrusted(text, 'read_url', 12_000)
}
