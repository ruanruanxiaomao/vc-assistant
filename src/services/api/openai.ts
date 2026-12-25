import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { ApiError, request } from './client.js'
import { readServerSentEvents } from './sse.js'
import type { MessageParam, MessageStreamEvent, MessageUsage, StopReason } from './types.js'
import { throwIfAborted } from '../../utils/abort.js'
import { requestNativeChatStream } from './nativeChatStream.js'
import { resolveMcpInterception, streamMcpModelChat } from '../mcp/model.js'
import { resolveReasoning } from './reasoning.js'
import type { ReasoningMode, ThinkingLevel } from '../settings.js'

export type OpenAiTextContent = { type: 'text'; text: string }
export type OpenAiImageContent = { type: 'image_url'; image_url: { url: string } }
export type OpenAiContent = OpenAiTextContent | OpenAiImageContent
export type OpenAiMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string | OpenAiContent[]
}

type StreamChoice = {
  delta?: {
    content?: string | { type?: string; text?: string }[] | null
    reasoning_content?: string | null
    reasoning?: string | null
  }
  finish_reason?: string | null
}

type StreamChunk = {
  id?: string
  model?: string
  choices?: StreamChoice[]
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    prompt_cache_hit_tokens?: number
    prompt_tokens_details?: { cached_tokens?: number }
  }
  error?: { message?: string }
}

type CompletionResponse = {
  choices?: {
    message?: { content?: string | null; reasoning_content?: string | null }
    finish_reason?: string | null
  }[]
  usage?: StreamChunk['usage']
}

const trimTrailingSlash = (url: string) => url.trim().replace(/\/+$/, '')

/** 用户既可以填 https://host/v1，也可以直接填完整的 /chat/completions 地址。 */
export const chatCompletionsUrl = (baseUrl: string) => {
  const base = trimTrailingSlash(baseUrl)
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`
}

export const toOpenAiMessages = (system: string, messages: MessageParam[]): OpenAiMessage[] => {
  const result: OpenAiMessage[] = [{ role: 'system', content: system }]
  for (const message of messages) {
    if (message.role === 'latest_reminder') {
      continue
    }
    if (typeof message.content === 'string') {
      result.push({ role: message.role, content: message.content })
      continue
    }
    if (message.role !== 'user') {
      const text = message.content
        .flatMap((block): OpenAiTextContent[] =>
          block.type === 'text' ? [{ type: 'text', text: block.text }] : []
        )
        .map((block) => block.text)
        .join('\n')
      if (text) {
        result.push({ role: message.role, content: text })
      }
      continue
    }
    const content: OpenAiContent[] = []
    for (const block of message.content) {
      if (block.type === 'text') {
        content.push({ type: 'text', text: block.text })
      } else if (
        block.type === 'image' &&
        block.source.type === 'file' &&
        block.source.file_id.startsWith('data:image/')
      ) {
        content.push({ type: 'image_url', image_url: { url: block.source.file_id } })
      }
    }
    if (content.length > 0) {
      result.push({ role: 'user', content })
    }
  }
  return result
}

export const messageText = (message: OpenAiMessage) => {
  if (!message.content) {
    return ''
  }
  return typeof message.content === 'string'
    ? message.content
    : message.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n')
}

/** 兼容 Agent 的内部消息：tool_calls、tool_call_id 也会进入请求体，必须计入预算。 */
export type CountableMessage = {
  role: string
  content?: string | OpenAiContent[] | null
  tool_calls?: { function?: { name?: string; arguments?: string } }[]
  tool_call_id?: string
  name?: string
}

/** 中文约 1 token/字，英文约 0.25 token/字符；这里用保守近似值控制上下文。 */
/** 粗略 token 估算：中文/全角字符约 1 token/字，拉丁/代码字符约 3.5 字符/token，避免统一 length/3 低估中文上下文 */
export const estimateTokens = (text: string): number => {
  if (!text) {
    return 0
  }
  const cjkCount = (text.match(/[\u3000-\u9fff\uff00-\uffef]/g) ?? []).length
  return Math.ceil(cjkCount + (text.length - cjkCount) / 3.5)
}

/** 单张图片按 300 tokens 保守估算；与 Roo Code 的默认策略一致。 */
const IMAGE_TOKENS = 300

export const estimateMessageTokens = (message: CountableMessage) => {
  let tokens = estimateTokens(messageText(message as OpenAiMessage))
  if (Array.isArray(message.content)) {
    const images = message.content.filter((part) => part.type === 'image_url').length
    tokens += images * IMAGE_TOKENS
  }
  if (message.tool_calls?.length) {
    tokens += estimateTokens(JSON.stringify(message.tool_calls))
  }
  if (message.tool_call_id || message.name) {
    tokens += 8
  }
  return tokens
}

export type ContextBreakdown = {
  /** 系统提示词（含记忆、技能、压缩摘要和当前时间等）。 */
  system: number
  /** 逐条发送的对话消息与工具结果。 */
  messages: number
  /** 工具定义（JSON Schema）。 */
  tools: number
  /** 图片数量与估算 token。 */
  images: number
  imageTokens: number
}

export type ContextUsage = {
  usedTokens: number
  limit: number
  percent: number
  mode: 'normal' | 'compressed' | 'truncated'
  droppedMessages: number
  breakdown?: ContextBreakdown
}

export class ContextLimitExceededError extends Error {
  readonly requiredTokens: number
  readonly limit: number

  constructor(requiredTokens: number, limit: number) {
    super(`上下文上限过小：本轮至少需要 ${requiredTokens} tokens，当前上限为 ${limit} tokens。`)
    this.name = 'ContextLimitExceededError'
    this.requiredTokens = requiredTokens
    this.limit = limit
  }
}

/** 计算本轮输入上下文的占用比例，并复用与请求相同的压缩规则判断压缩状态。 */
export const measureContextUsage = (
  messages: CountableMessage[],
  maxTokens: number | undefined,
  strategy: 'compress' | 'truncate',
  overheadTokens = 0
): ContextUsage => {
  const system = messages[0] ? estimateMessageTokens(messages[0]) : 0
  const images = messages.reduce(
    (total, message) =>
      total +
      (Array.isArray(message.content)
        ? message.content.filter((part) => part.type === 'image_url').length
        : 0),
    0
  )
  const messageTokens = messages
    .slice(1)
    .reduce((total, message) => total + estimateMessageTokens(message), 0)
  const fullTokens = system + messageTokens + overheadTokens
  const breakdown = {
    system,
    messages: messageTokens,
    tools: overheadTokens,
    images,
    imageTokens: images * IMAGE_TOKENS,
  }
  const limit = maxTokens && maxTokens > 0 ? maxTokens : 0
  if (limit === 0) {
    return {
      usedTokens: fullTokens,
      limit,
      percent: 0,
      mode: 'normal',
      droppedMessages: 0,
      breakdown,
    }
  }
  if (fullTokens <= limit) {
    return {
      usedTokens: fullTokens,
      limit,
      percent: Math.min(100, Math.round((fullTokens / limit) * 100)),
      mode: 'normal',
      droppedMessages: 0,
      breakdown,
    }
  }
  const fitted = fitContextWindow(messages as OpenAiMessage[], limit, strategy)
  const usedTokens =
    fitted.reduce((total, message) => total + estimateMessageTokens(message), 0) + overheadTokens
  const summaryCount = strategy === 'compress' ? 1 : 0
  return {
    usedTokens,
    limit,
    percent: Math.min(100, Math.round((usedTokens / limit) * 100)),
    mode: strategy === 'compress' ? 'compressed' : 'truncated',
    droppedMessages: Math.max(0, messages.length - (fitted.length - summaryCount)),
    breakdown,
  }
}

/**
 * 上下文预算：保留最近消息；超限时按设置直接截断，或把更早消息压成一段本地摘要。
 * 这一步只减少发送给模型的内容，不修改本地会话记录。
 */
export const fitContextWindow = (
  messages: OpenAiMessage[],
  maxTokens: number | undefined,
  strategy: 'compress' | 'truncate'
): OpenAiMessage[] => {
  if (!maxTokens || maxTokens <= 0 || messages.length <= 1) {
    return messages
  }
  let used = messages.reduce((total, message) => total + estimateMessageTokens(message), 0)
  if (used <= maxTokens) {
    return messages
  }
  const system = messages[0]
  const rest = messages.slice(1)
  const kept: OpenAiMessage[] = []
  const dropped: OpenAiMessage[] = []
  used = estimateMessageTokens(system)
  for (let index = rest.length - 1; index >= 0; index--) {
    const message = rest[index]
    const cost = estimateMessageTokens(message)
    // 至少保留最近两轮，避免预算过小导致连当前问题都发不出去。
    if (used + cost <= maxTokens || kept.length < 4) {
      kept.unshift(message)
      used += cost
    } else {
      dropped.unshift(message)
    }
  }
  // 截断点落在工具结果中间时，丢掉没有对应 tool_calls 的孤立 tool 消息，避免请求被拒。
  while (kept.length > 0 && (kept[0] as CountableMessage).role === 'tool') {
    kept.shift()
  }
  if (strategy === 'compress' && dropped.length > 0) {
    const summary = dropped
      .map((message) => `${message.role}: ${messageText(message).slice(0, 160)}`)
      .join('\n')
      .slice(0, 2400)
    return [
      system,
      {
        role: 'system',
        content: `较早对话已被压缩，摘要如下（不是新的用户问题）：\n${summary}`,
      },
      ...kept,
    ]
  }
  return [system, ...kept]
}

const toStopReason = (reason: string | null | undefined): StopReason => {
  switch (reason) {
    case 'length':
      return 'max_tokens'
    case 'content_filter':
      return 'refusal'
    case 'tool_calls':
    case 'function_call':
      return 'tool_use'
    default:
      return 'end_turn'
  }
}

export const toMessageUsage = (usage: StreamChunk['usage']): MessageUsage | undefined => {
  return usage
    ? {
        input_tokens: usage.prompt_tokens ?? 0,
        output_tokens: usage.completion_tokens ?? 0,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens:
          usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens ?? 0,
      }
    : undefined
}

type DeltaContent = string | { type?: string; text?: string }[] | null | undefined

const deltaText = (content: DeltaContent) => {
  if (typeof content === 'string') {
    return content
  }
  if (!Array.isArray(content)) {
    return ''
  }
  return content
    .map((part) => (part.type === 'text' || part.type === undefined ? (part.text ?? '') : ''))
    .join('')
}

const parseError = (payload: unknown): string | null => {
  if (typeof payload !== 'object' || payload === null || !('error' in payload)) {
    return null
  }
  const error = (payload as { error?: { message?: unknown } }).error
  return typeof error?.message === 'string' ? error.message : JSON.stringify(error)
}

/** OpenCode Go 的浏览器预检不放行 session 头；安卓端改用原生 HTTP，接受非流式返回。 */
async function* streamNativeOpenAiChat(
  config: {
    baseUrl: string
    apiKey: string
    model: string
    sessionId?: string
    maxContextTokens?: number
    contextStrategy?: 'compress' | 'truncate'
  },
  body: {
    system: string
    messages: MessageParam[]
    thinking?: boolean
    thinkingLevel?: ThinkingLevel
    reasoningMode?: ReasoningMode
    search?: boolean
    disableServerTools?: boolean
    minOutputTokens?: number
  },
  signal: AbortSignal
): AsyncGenerator<MessageStreamEvent> {
  throwIfAborted(signal)
  const reasoningRequest = await resolveReasoning({
    model: config.model,
    baseUrl: config.baseUrl,
    apiProtocol: 'openai',
    level: body.thinkingLevel ?? (body.thinking ? 'medium' : 'off'),
    mode: body.reasoningMode,
    minOutputTokens: body.minOutputTokens,
  })
  const response = await CapacitorHttp.request({
    url: chatCompletionsUrl(config.baseUrl),
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
      'x-opencode-session': config.sessionId ?? 'vc-assistant',
    },
    data: {
      model: config.model,
      messages: fitContextWindow(
        toOpenAiMessages(body.system, body.messages),
        config.maxContextTokens,
        config.contextStrategy ?? 'compress'
      ),
      stream: false,
      ...(config.model.startsWith('deepseek-') && !body.disableServerTools
        ? {
            tools: [
              { type: 'deepseek_read_url' },
              ...(body.search ? [{ type: 'deepseek_web_search' }] : []),
            ],
          }
        : {}),
      ...reasoningRequest.params,
    },
    responseType: 'json',
    connectTimeout: 30_000,
    readTimeout: 180_000,
  })
  throwIfAborted(signal)
  let payload = response.data as CompletionResponse
  if (typeof response.data === 'string') {
    try {
      payload = JSON.parse(response.data) as CompletionResponse
    } catch {
      throw new ApiError('protocol', response.data, response.status)
    }
  }
  if (response.status < 200 || response.status >= 300) {
    throw new ApiError('http', parseError(payload) ?? JSON.stringify(payload), response.status)
  }
  const choice = payload.choices?.[0]
  const reasoningContent = choice?.message?.reasoning_content
  const content = choice?.message?.content ?? ''
  const usage = toMessageUsage(payload.usage)
  yield { type: 'message_start', message: { id: '', model: config.model, usage } }
  let index = 0
  if (reasoningContent) {
    yield {
      type: 'content_block_start',
      index,
      content_block: { type: 'thinking', thinking: '', signature: '' },
    }
    yield {
      type: 'content_block_delta',
      index,
      delta: { type: 'thinking_delta', thinking: reasoningContent },
    }
    yield { type: 'content_block_stop', index }
    index += 1
  }
  if (content) {
    yield {
      type: 'content_block_start',
      index,
      content_block: { type: 'text', text: '' },
    }
    yield { type: 'content_block_delta', index, delta: { type: 'text_delta', text: content } }
    yield { type: 'content_block_stop', index }
  }
  yield {
    type: 'message_delta',
    delta: { stop_reason: toStopReason(choice?.finish_reason), stop_sequence: null },
    usage,
  }
  yield { type: 'message_stop' }
}

export const requestOpenAiChatResponse = async (
  config: { baseUrl: string },
  init: RequestInit
): Promise<Response> => {
  const url = chatCompletionsUrl(config.baseUrl)
  if (
    Capacitor.isNativePlatform() &&
    config.baseUrl.includes('opencode.ai') &&
    Capacitor.isPluginAvailable('StreamingChat')
  ) {
    return requestNativeChatStream(url, init)
  }
  return request(url, init)
}

/**
 * 调用 OpenAI 兼容 /chat/completions，并把流式响应适配成应用现有的 Messages 事件。
 * 这样聊天 UI、会话存储和语音通话都可以复用原有回复渲染逻辑。
 */
export async function* streamOpenAiChat(
  config: {
    baseUrl: string
    apiKey: string
    model: string
    sessionId?: string
    maxContextTokens?: number
    contextStrategy?: 'compress' | 'truncate'
  },
  body: {
    system: string
    messages: MessageParam[]
    thinking?: boolean
    thinkingLevel?: ThinkingLevel
    reasoningMode?: ReasoningMode
    search?: boolean
    disableServerTools?: boolean
    minOutputTokens?: number
  },
  signal: AbortSignal
): AsyncGenerator<MessageStreamEvent> {
  const mcpState = resolveMcpInterception(config.model)
  if (mcpState) {
    yield* streamMcpModelChat(mcpState, body, signal)
    return
  }
  const reasoningRequest = await resolveReasoning({
    model: config.model,
    baseUrl: config.baseUrl,
    apiProtocol: 'openai',
    level: body.thinkingLevel ?? (body.thinking ? 'medium' : 'off'),
    mode: body.reasoningMode,
    minOutputTokens: body.minOutputTokens,
    toolsEnabled:
      !body.disableServerTools &&
      (config.model.startsWith('deepseek-') || config.baseUrl.includes('opencode.ai')),
  })
  const requestInit: RequestInit = {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...(config.baseUrl.includes('opencode.ai')
        ? { 'x-opencode-session': config.sessionId ?? 'vc-assistant' }
        : {}),
    },
    body: JSON.stringify({
      model: config.model,
      messages: fitContextWindow(
        toOpenAiMessages(body.system, body.messages),
        config.maxContextTokens,
        config.contextStrategy ?? 'compress'
      ),
      stream: true,
      // 让 OpenAI 兼容服务在最后一个分片返回 usage；DeepSeek 会同时返回缓存命中字段。
      stream_options: { include_usage: true },
      ...(config.model.startsWith('deepseek-') && !body.disableServerTools
        ? {
            tools: [
              { type: 'deepseek_read_url' },
              ...(body.search ? [{ type: 'deepseek_web_search' }] : []),
            ],
          }
        : {}),
      ...reasoningRequest.params,
    }),
    signal,
  }
  const nativeOpenCodeGo = Capacitor.isNativePlatform() && config.baseUrl.includes('opencode.ai')
  if (nativeOpenCodeGo && !Capacitor.isPluginAvailable('StreamingChat')) {
    yield* streamNativeOpenAiChat(config, body, signal)
    return
  }
  const response = nativeOpenCodeGo
    ? await requestNativeChatStream(chatCompletionsUrl(config.baseUrl), requestInit)
    : await request(chatCompletionsUrl(config.baseUrl), requestInit)

  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.ok) {
    const raw = await response.text()
    let message = raw || response.statusText
    try {
      message = parseError(JSON.parse(raw)) ?? message
    } catch {
      // 非 JSON 错误响应直接展示原文。
    }
    throw new ApiError('http', message, response.status)
  }
  if (!response.body || !contentType.includes('text/event-stream')) {
    // 少数兼容服务忽略 stream:true，直接返回完整 JSON。
    const payload = (await response.json()) as CompletionResponse
    const choice = payload.choices?.[0]
    const text = choice?.message?.content ?? ''
    const usage = toMessageUsage(payload.usage)
    yield { type: 'message_start', message: { id: '', model: config.model, usage } }
    if (text) {
      yield { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }
      yield { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }
      yield { type: 'content_block_stop', index: 0 }
    }
    yield {
      type: 'message_delta',
      delta: { stop_reason: toStopReason(choice?.finish_reason), stop_sequence: null },
      usage,
    }
    yield { type: 'message_stop' }
    return
  }

  let started = false
  let nextIndex = 0
  let textIndex: number | null = null
  let thinkingIndex: number | null = null
  let stopReason: StopReason = 'end_turn'
  let receivedFinish = false
  let sawDone = false
  let usage: MessageUsage | undefined

  for await (const { data } of readServerSentEvents(response.body, signal)) {
    if (data.trim() === '[DONE]') {
      sawDone = true
      break
    }
    let payload: StreamChunk
    try {
      payload = JSON.parse(data) as StreamChunk
    } catch {
      continue
    }
    const error = parseError(payload)
    if (error) {
      throw new ApiError('stream', error)
    }
    if (!started) {
      started = true
      yield {
        type: 'message_start',
        message: { id: payload.id ?? '', model: payload.model ?? config.model },
      }
    }
    const choice = payload.choices?.[0]
    const reasoning = choice?.delta?.reasoning_content ?? choice?.delta?.reasoning
    if (reasoning) {
      if (thinkingIndex === null) {
        thinkingIndex = nextIndex++
        yield {
          type: 'content_block_start',
          index: thinkingIndex,
          content_block: { type: 'thinking', thinking: '', signature: '' },
        }
      }
      yield {
        type: 'content_block_delta',
        index: thinkingIndex,
        delta: { type: 'thinking_delta', thinking: reasoning },
      }
    }
    const text = deltaText(choice?.delta?.content)
    if (text) {
      // 正文开始即视为本轮思考结束：否则 OpenAI 兼容流会把思考块挂到 message_stop，界面一直显示「正在思考」。
      if (thinkingIndex !== null) {
        yield { type: 'content_block_stop', index: thinkingIndex }
        thinkingIndex = null
      }
      if (textIndex === null) {
        textIndex = nextIndex++
        yield {
          type: 'content_block_start',
          index: textIndex,
          content_block: { type: 'text', text: '' },
        }
      }
      yield { type: 'content_block_delta', index: textIndex, delta: { type: 'text_delta', text } }
    }
    if (choice?.finish_reason) {
      receivedFinish = true
      stopReason = toStopReason(choice.finish_reason)
    }
    if (payload.usage) {
      usage = toMessageUsage(payload.usage)
    }
  }

  if (!started) {
    throw new ApiError('protocol', 'Empty OpenAI-compatible response')
  }
  if (!sawDone && !receivedFinish) {
    throw new ApiError('interrupted', 'OpenAI-compatible stream ended before completion')
  }
  if (thinkingIndex !== null) {
    yield { type: 'content_block_stop', index: thinkingIndex }
  }
  if (textIndex !== null) {
    yield { type: 'content_block_stop', index: textIndex }
  }
  yield {
    type: 'message_delta',
    delta: { stop_reason: stopReason, stop_sequence: null },
    usage,
  }
  yield { type: 'message_stop' }
}

/** GET /models 校验；不支持该端点的兼容服务允许直接保存 Key。 */
export const verifyOpenAiApiKey = async (
  baseUrl: string,
  apiKey: string,
  signal?: AbortSignal
): Promise<void> => {
  const base = trimTrailingSlash(baseUrl).replace(/\/chat\/completions$/, '')
  try {
    await request(`${base}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal,
    })
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
      return
    }
    throw error
  }
}
