import { Capacitor } from '@capacitor/core'
import { throwIfAborted } from '../../utils/abort.js'
import { validatePublicHttpUrl } from '../../utils/url.js'
import { AgentTools } from '../agent/agentToolsPlugin.js'
import type { FetchText } from './types.js'

const HTTP_TIMEOUT_MS = 30_000
const MAX_ACADEMIC_BYTES = 4 * 1024 * 1024
const MAX_REDIRECTS = 4
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

const readLimitedResponseText = async (response: Response): Promise<string> => {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_ACADEMIC_BYTES) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error('文献源响应超过 4 MB 上限')
  }
  if (!response.body) {
    const text = await response.text()
    if (new TextEncoder().encode(text).byteLength > MAX_ACADEMIC_BYTES) {
      throw new Error('文献源响应超过 4 MB 上限')
    }
    return text
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let totalBytes = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      totalBytes += value.byteLength
      if (totalBytes > MAX_ACADEMIC_BYTES) {
        await reader.cancel().catch(() => undefined)
        throw new Error('文献源响应超过 4 MB 上限')
      }
      text += decoder.decode(value, { stream: true })
    }
    return text + decoder.decode()
  } finally {
    reader.releaseLock()
  }
}

const fetchAcademicTextOnWeb = async (
  initialUrl: URL,
  signal: AbortSignal
): Promise<string> => {
  let current = initialUrl
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    const response = await fetch(current.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json, application/atom+xml, text/xml;q=0.9' },
      signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'manual',
    })
    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get('Location')
      if (!location) {
        await response.body?.cancel().catch(() => undefined)
        throw new Error('Redirect is missing a target')
      }
      const next = validatePublicHttpUrl(new URL(location, current).toString())
      if (current.protocol === 'https:' && next.protocol === 'http:') {
        await response.body?.cancel().catch(() => undefined)
        throw new Error('HTTPS sources cannot redirect to HTTP')
      }
      await response.body?.cancel().catch(() => undefined)
      if (redirect === MAX_REDIRECTS) {
        break
      }
      current = next
      continue
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new Error(`HTTP ${response.status}`)
    }
    return await readLimitedResponseText(response)
  }
  throw new Error('Too many redirects')
}

/**
 * 学术 API 文本拉取：Android 走原生 OkHttp（AgentTools.readPublicUrl，带 SSRF 校验且不受
 * arXiv 无 CORS 头限制），Web 预览走浏览器 fetch（带 30s 超时、逐跳重定向校验与 4MB 上限）。
 */
export const fetchAcademicText: FetchText = async (rawUrl, externalSignal) => {
  throwIfAborted(externalSignal)
  const url = validatePublicHttpUrl(rawUrl)

  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AgentTools')) {
    const callId = `acad-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
    let rejectAbort: ((reason: unknown) => void) | undefined
    const abortGate = new Promise<never>((_, reject) => {
      rejectAbort = reject
    })
    const cancelNativeRead = () => {
      // 取消是尽力而为的清理 IPC，失败不改变已取消/超时的事实（与 pageReader 一致）。
      void AgentTools.cancelReadUrl({ callId }).catch(() => undefined)
    }
    const onAbort = () => {
      cancelNativeRead()
      rejectAbort?.(externalSignal?.reason ?? new Error('已取消文献检索'))
    }
    externalSignal?.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => {
      cancelNativeRead()
      rejectAbort?.(new Error('文献源请求超时'))
    }, HTTP_TIMEOUT_MS)
    try {
      const result = await Promise.race([
        AgentTools.readPublicUrl({ url: url.toString(), maxBytes: MAX_ACADEMIC_BYTES, callId }),
        abortGate,
      ])
      throwIfAborted(externalSignal)
      return result.text
    } finally {
      clearTimeout(timer)
      externalSignal?.removeEventListener('abort', onAbort)
    }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('文献源请求超时')), HTTP_TIMEOUT_MS)
  const forwardAbort = () => controller.abort(externalSignal?.reason)
  externalSignal?.addEventListener('abort', forwardAbort, { once: true })
  try {
    return await fetchAcademicTextOnWeb(url, controller.signal)
  } finally {
    clearTimeout(timer)
    externalSignal?.removeEventListener('abort', forwardAbort)
  }
}
