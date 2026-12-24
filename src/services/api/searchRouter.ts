import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { useSettings } from '../settings.js'
import { spotlightUntrusted } from '../security/untrusted.js'
import { throwIfAborted } from '../../utils/abort.js'
import { validatePublicHttpUrl } from '../../utils/url.js'
import { searchWebWithDeepSeek } from './webSearch.js'
import { searchAcademicPapers } from '../academic/index.js'

const MAX_RESPONSE_BYTES = 1024 * 1024
const REQUEST_TIMEOUT_MS = 20_000
const MAX_CONTEXT = 6000
const MAX_RESULTS = 8

type SearchItem = { title: string; url: string; snippet: string }
type ParsedSearch = { answer: string; results: SearchItem[] }

export type JsonRequest = {
  url: string
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: Record<string, unknown>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const cleanText = (value: unknown, max = 500) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''

const safeResultUrl = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value.trim()) {
    return null
  }
  try {
    return validatePublicHttpUrl(value.trim()).toString()
  } catch {
    return null
  }
}

const parseItems = (
  value: unknown,
  pick: (item: Record<string, unknown>) => { title: unknown; url: unknown; snippet: unknown }
): SearchItem[] => {
  if (!Array.isArray(value)) {
    return []
  }
  return value.flatMap((item): SearchItem[] => {
    if (!isRecord(item)) {
      return []
    }
    const raw = pick(item)
    const url = safeResultUrl(raw.url)
    if (!url) {
      return []
    }
    return [
      {
        title: cleanText(raw.title, 180) || url,
        url,
        snippet: cleanText(raw.snippet, 500),
      },
    ]
  })
}

export const buildTavilyRequest = (query: string, apiKey: string): JsonRequest => ({
  url: 'https://api.tavily.com/search',
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
  body: {
    api_key: apiKey,
    query,
    search_depth: 'basic',
    include_answer: true,
    max_results: MAX_RESULTS,
  },
})

export const parseTavilyResponse = (value: unknown): ParsedSearch => {
  if (!isRecord(value)) {
    throw new Error('Tavily 返回格式无效')
  }
  return {
    answer: cleanText(value.answer, 2000),
    results: parseItems(value.results, (item) => ({
      title: item.title,
      url: item.url,
      snippet: item.content,
    })),
  }
}

export const buildBraveRequest = (query: string, apiKey: string): JsonRequest => {
  const url = new URL('https://api.search.brave.com/res/v1/web/search')
  url.searchParams.set('q', query)
  url.searchParams.set('count', String(MAX_RESULTS))
  return {
    url: url.toString(),
    method: 'GET',
    headers: { Accept: 'application/json', 'X-Subscription-Token': apiKey },
  }
}

export const parseBraveResponse = (value: unknown): ParsedSearch => {
  if (!isRecord(value)) {
    throw new Error('Brave 返回格式无效')
  }
  const web = isRecord(value.web) ? value.web : {}
  return {
    answer: '',
    results: parseItems(web.results, (item) => ({
      title: item.title,
      url: item.url,
      snippet: item.description,
    })),
  }
}

const validateSearxngBase = (raw: string): string => {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new Error('SearXNG 地址格式无效')
  }
  if (url.username || url.password) {
    throw new Error('SearXNG 地址不能包含凭据')
  }
  if (url.protocol === 'https:') {
    try {
      return validatePublicHttpUrl(url.toString()).toString()
    } catch (error) {
      throw new Error('SearXNG 地址必须是公网 https，或本机回环 http://127.0.0.1 / localhost', {
        cause: error,
      })
    }
  }
  if (url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')) {
    return url.toString()
  }
  throw new Error('SearXNG 地址必须是公网 https，或本机回环 http://127.0.0.1 / localhost')
}

export const buildSearxngRequest = (baseUrl: string, query: string): JsonRequest => {
  const rawBase = validateSearxngBase(baseUrl)
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`
  const url = new URL('search', base)
  url.searchParams.set('q', query)
  url.searchParams.set('format', 'json')
  return { url: url.toString(), method: 'GET', headers: { Accept: 'application/json' } }
}

export const parseSearxngResponse = (value: unknown): ParsedSearch => {
  if (!isRecord(value)) {
    throw new Error('SearXNG 返回格式无效')
  }
  const answers = Array.isArray(value.answers)
    ? value.answers
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter(Boolean)
        .join('\n')
    : ''
  return {
    answer: cleanText(answers, 2000),
    results: parseItems(value.results, (item) => ({
      title: item.title,
      url: item.url,
      snippet: item.content,
    })),
  }
}

const formatProviderResult = (provider: string, parsed: ParsedSearch): string => {
  const lines: string[] = []
  if (parsed.answer) {
    lines.push(parsed.answer)
  }
  if (parsed.results.length > 0) {
    lines.push(`来源（${provider}）：`)
    for (const item of parsed.results.slice(0, MAX_RESULTS)) {
      lines.push(`- ${item.title}: ${item.url}${item.snippet ? `\n  ${item.snippet}` : ''}`)
    }
  }
  if (lines.length === 0) {
    throw new Error('未返回搜索结果')
  }
  return spotlightUntrusted(lines.join('\n'), `web_search:${provider}`, MAX_CONTEXT)
}

const readLimitedText = async (response: Response): Promise<string> => {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error('搜索响应超过 1 MB 上限')
  }
  if (!response.body) {
    const text = await response.text()
    if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) {
      throw new Error('搜索响应超过 1 MB 上限')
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
      if (totalBytes > MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined)
        throw new Error('搜索响应超过 1 MB 上限')
      }
      text += decoder.decode(value, { stream: true })
    }
    return text + decoder.decode()
  } finally {
    reader.releaseLock()
  }
}

const requestJsonOnWeb = async (request: JsonRequest, signal: AbortSignal): Promise<unknown> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('搜索请求超时')), REQUEST_TIMEOUT_MS)
  const forwardAbort = () => controller.abort(signal.reason)
  signal.addEventListener('abort', forwardAbort, { once: true })
  if (signal.aborted) {
    forwardAbort()
  }
  try {
    let response: Response
    try {
      response = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        ...(request.body ? { body: JSON.stringify(request.body) } : {}),
        signal: controller.signal,
      })
    } catch (error) {
      // 超时或用户主动取消保留原始原因；非 abort 的网络 fetch 拒绝在浏览器中即断网或 CORS 拦截。
      if (controller.signal.aborted) {
        throw error
      }
      throw new Error('网络请求失败或被 CORS 跨域拦截（网页端限制，Android 端不受影响）', {
        cause: error,
      })
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      if (response.status === 401 || response.status === 403) {
        throw new Error(`API Key 无效或无权限（HTTP ${response.status}）`)
      }
      throw new Error(`HTTP ${response.status}`)
    }
    const text = await readLimitedText(response)
    return JSON.parse(text) as unknown
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', forwardAbort)
  }
}

const requestJsonOnNative = async (request: JsonRequest, signal: AbortSignal): Promise<unknown> => {
  throwIfAborted(signal)
  let rejectAbort: ((reason: unknown) => void) | undefined
  const abortGate = new Promise<never>((_, reject) => {
    rejectAbort = reject
  })
  const onAbort = () => {
    rejectAbort?.(signal.reason ?? new Error('搜索已取消'))
  }
  signal.addEventListener('abort', onAbort, { once: true })
  const work = CapacitorHttp.request({
    url: request.url,
    method: request.method,
    headers: request.headers,
    responseType: 'text',
    connectTimeout: REQUEST_TIMEOUT_MS,
    readTimeout: REQUEST_TIMEOUT_MS,
    ...(request.body ? { data: request.body } : {}),
  })
  // 原生请求无法真正打断；取消后不再等待，同时避免稍后的拒绝变成未处理错误。
  work.catch(() => undefined)
  try {
    const response = await Promise.race([work, abortGate])
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status}`)
    }
    if (typeof response.data !== 'string') {
      throw new Error('返回格式无效')
    }
    if (new TextEncoder().encode(response.data).byteLength > MAX_RESPONSE_BYTES) {
      throw new Error('搜索响应超过 1 MB 上限')
    }
    return JSON.parse(response.data) as unknown
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

const requestJson = (request: JsonRequest, signal: AbortSignal): Promise<unknown> =>
  Capacitor.isNativePlatform()
    ? requestJsonOnNative(request, signal)
    : requestJsonOnWeb(request, signal)

export const hasWebSearchProvider = (deepseekKey?: string | null): boolean => {
  const settings = useSettings.getState()
  return Boolean(
    (deepseekKey ?? settings.searchApiKey)?.trim() ||
    settings.tavilyApiKey?.trim() ||
    settings.braveSearchApiKey?.trim() ||
    settings.searxngUrl.trim()
  )
}

type SearchTask = { id: string; run: () => Promise<string> }

/** 无通用搜索 Key 时的免 Key 兜底：返回真实学术文献并显式标注非通用网页，正文走防注入包装。 */
const searchAcademicFallback = async (query: string, signal: AbortSignal): Promise<string> => {
  const notice =
    '未配置通用网页搜索源，本次 web_search 已自动回退到免 Key 学术文献检索（OpenAlex / Crossref / arXiv / Semantic Scholar）。' +
    '以下均为学术文献记录，非通用网页结果；引用文献时请严格依据下列真实标题、作者、年份与 DOI，禁止补全未列出的信息。'
  try {
    const result = await searchAcademicPapers({ query, limit: MAX_RESULTS, signal })
    const lines: string[] = []
    if (result.papers.length === 0) {
      lines.push('未检索到匹配的学术文献，建议换用英文关键词、论文核心术语或作者名重试；搜索普通网页请先配置网页搜索 Key。')
    } else {
      lines.push('学术文献（academic）：')
      for (const paper of result.papers) {
        const title = cleanText(paper.title, 220)
        const meta = [
          paper.authors.slice(0, 6).join(', ') || '作者未标注',
          paper.year ? String(paper.year) : '',
          paper.venue || '',
          paper.doi ? `DOI: ${paper.doi}` : '',
        ]
          .filter(Boolean)
          .join(' | ')
        const abstract = cleanText(paper.abstract, 300)
        const link = paper.url ? `: ${paper.url}` : ''
        lines.push(`- ${paper.ref}. ${title}${link}\n  ${meta}${abstract ? `\n  摘要：${abstract}` : ''}`)
      }
    }
    const partial = result.failedSources.length
      ? `\n部分学术源暂不可用：${result.failedSources.map((item) => item.source).join('、')}`
      : ''
    return `${notice}\n\n${spotlightUntrusted(lines.join('\n'), 'web_search:academic', MAX_CONTEXT)}${partial}`
  } catch (error) {
    if (signal.aborted) {
      throw error
    }
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`未配置通用网页搜索源，回退免 Key 学术检索也失败：${message}`, { cause: error })
  }
}

/**
 * 多源联网搜索：按 DeepSeek → Tavily → Brave → SearXNG 顺序尝试，失败自动降级；
 * 无通用搜索 Key 时自动回退免 Key 学术源。搜索结果统一作为不可信外部数据做 Spotlighting 隔离。
 */
export const searchWeb = async (
  rawQuery: string,
  signal: AbortSignal,
  deepseekKey?: string | null
): Promise<string> => {
  const query = rawQuery.trim()
  if (!query) {
    throw new Error('搜索关键词不能为空')
  }
  throwIfAborted(signal)
  const settings = useSettings.getState()
  const deepseek = (deepseekKey ?? settings.searchApiKey)?.trim()
  const tavilyKey = settings.tavilyApiKey?.trim()
  const braveKey = settings.braveSearchApiKey?.trim()
  const searxngUrl = settings.searxngUrl.trim()
  const tasks: SearchTask[] = []
  if (deepseek) {
    tasks.push({
      id: 'deepseek',
      run: async () => {
        const text = await searchWebWithDeepSeek(query, deepseek, signal)
        if (!text.trim()) {
          throw new Error('返回空结果')
        }
        return text
      },
    })
  }
  if (tavilyKey) {
    tasks.push({
      id: 'tavily',
      run: async () => {
        const data = await requestJson(buildTavilyRequest(query, tavilyKey), signal)
        return formatProviderResult('tavily', parseTavilyResponse(data))
      },
    })
  }
  if (braveKey) {
    tasks.push({
      id: 'brave',
      run: async () => {
        const data = await requestJson(buildBraveRequest(query, braveKey), signal)
        return formatProviderResult('brave', parseBraveResponse(data))
      },
    })
  }
  if (searxngUrl) {
    tasks.push({
      id: 'searxng',
      run: async () => {
        const data = await requestJson(buildSearxngRequest(searxngUrl, query), signal)
        return formatProviderResult('searxng', parseSearxngResponse(data))
      },
    })
  }
  if (tasks.length === 0) {
    return searchAcademicFallback(query, signal)
  }
  const failures: string[] = []
  for (const task of tasks) {
    try {
      const result = await task.run()
      if (result) {
        return result
      }
      failures.push(`${task.id}(空结果)`)
    } catch (error) {
      if (signal.aborted) {
        throw error
      }
      const message = error instanceof Error ? error.message : String(error)
      failures.push(`${task.id}(${message.slice(0, 120)})`)
    }
  }
  throw new Error(`所有联网搜索源均失败：${failures.join('；')}`)
}
