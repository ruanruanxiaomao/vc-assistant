/**
 * MCP 对话模型：把某个 MCP 服务器（约定的 list_models + chat 工具）接成应用的对话模型。
 *
 * - 设置页通过服务器的 list_models 工具读取可选模型，选中后写入 settings.mcpModel。
 * - 选中期间，主聊天与辅助文本请求（标题/记忆等）都改由 MCP 服务器的 chat 工具生成。
 * - 受 MCP 总开关（mcpEnabled）与服务器启用状态约束：关闭后发送消息会得到明确错误，
 *   不会悄悄回退到普通 API 模型。
 * - chat 为整段返回（MCP tools/call 无输出流）；拿到回复后在本地按小块输出，模拟打字节奏。
 */
import {
  useSettings,
  type McpModelSelection,
  type McpServerConfig,
  type ThinkingLevel,
  type ReasoningMode,
} from '../settings.js'
import { callServerTool, listServerTools } from './client.js'
import type { MessageParam, MessageStreamEvent } from '../api/types.js'
import { throwIfAborted } from '../../utils/abort.js'

/** 对话模型请求的超时：电脑端 MCP 自身限制 240 秒，这里留出网络余量。 */
const MCP_CHAT_TIMEOUT_MS = 250_000
const MCP_MODEL_LIST_TIMEOUT_MS = 30_000

export type McpModelState =
  | { status: 'active'; server: McpServerConfig; selection: McpModelSelection }
  | { status: 'disabled'; selection: McpModelSelection; reason: string }

export type McpModelInfo = {
  id: string
  name: string
  description?: string
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const toModelInfo = (value: unknown): McpModelInfo | null => {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id.trim()) {
    return null
  }
  const id = value.id.trim()
  const name = typeof value.name === 'string' && value.name.trim() ? value.name.trim() : id
  const description = typeof value.description === 'string' ? value.description : undefined
  return { id, name, ...(description ? { description } : {}) }
}

/** 解析 list_models 工具返回值：兼容 [{id,name}]、{models:[...]} 以及多余的 current 字段。 */
export const parseMcpModels = (text: string): McpModelInfo[] => {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('list_models 返回的不是合法 JSON，无法识别模型清单')
  }
  const rawList: unknown[] = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.models)
      ? parsed.models
      : isRecord(parsed) && typeof parsed.id === 'string'
        ? [parsed]
        : []
  const models: McpModelInfo[] = []
  const seen = new Set<string>()
  for (const item of rawList) {
    const info = toModelInfo(item)
    if (info && !seen.has(info.id)) {
      seen.add(info.id)
      models.push(info)
    }
  }
  if (models.length === 0) {
    throw new Error('服务器返回了空的模型清单')
  }
  return models
}

/** 向 MCP 服务器读取可用模型（调用其 list_models 工具，不受工具停用列表影响）。 */
export const listServerModels = async (server: McpServerConfig): Promise<McpModelInfo[]> => {
  const tools = await listServerTools(server, { timeoutMs: MCP_MODEL_LIST_TIMEOUT_MS })
  if (!tools.some((tool) => tool.name === 'list_models')) {
    throw new Error(`服务器「${server.name}」未提供 list_models 工具，不能作为对话模型来源`)
  }
  const text = await callServerTool(
    server,
    'list_models',
    {},
    { timeoutMs: MCP_MODEL_LIST_TIMEOUT_MS }
  )
  return parseMcpModels(text)
}

export type McpModelAvailability =
  | { status: 'active'; server: McpServerConfig }
  | {
      status: 'disabled'
      kind: 'switch-off' | 'server-missing' | 'server-disabled'
      server?: McpServerConfig
    }

/** 判断某个 MCP 模型选择当前是否可用（设置页、顶栏模型按钮与请求层共用同一条规则）。 */
export const resolveMcpModelAvailability = (
  selection: McpModelSelection,
  mcpEnabled: boolean,
  servers: McpServerConfig[]
): McpModelAvailability => {
  const server = servers.find((item) => item.id === selection.serverId)
  if (!mcpEnabled) {
    return { status: 'disabled', kind: 'switch-off', server }
  }
  if (!server) {
    return { status: 'disabled', kind: 'server-missing' }
  }
  if (!server.enabled) {
    return { status: 'disabled', kind: 'server-disabled', server }
  }
  return { status: 'active', server }
}

/**
 * 当前 MCP 对话模型状态：未选择返回 null；已选择但总开关关闭/服务器停用返回 disabled
 * （带可读原因）；可用则返回 active。
 */
export const resolveMcpModelState = (): McpModelState | null => {
  const settings = useSettings.getState()
  const selection = settings.mcpModel
  if (!selection) {
    return null
  }
  const availability = resolveMcpModelAvailability(
    selection,
    settings.mcpEnabled,
    settings.mcpServers
  )
  if (availability.status === 'active') {
    return { status: 'active', server: availability.server, selection }
  }
  const reason =
    availability.kind === 'switch-off'
      ? `当前对话模型来自 MCP「${selection.modelName}」，但 MCP 总开关已关闭。请在「设置 → MCP 工具」打开总开关，或在「MCP 对话模型」里切回普通模型。`
      : `当前对话模型来自 MCP「${selection.modelName}」，但对应服务器（${availability.server?.name ?? '已删除'}）不可用。请在「设置 → MCP 工具」启用该服务器，或切回普通模型。`
  return { status: 'disabled', selection, reason }
}

/**
 * 主聊天/辅助请求的拦截判定：若当前选中的是 MCP 模型，且请求模型就是当前主模型
 * （不是群聊参与者等指定的其它模型档案），则由 MCP 接管。
 */
export const resolveMcpInterception = (configModel: string): McpModelState | null => {
  const settings = useSettings.getState()
  if (!settings.mcpModel) {
    return null
  }
  if (
    configModel &&
    configModel !== settings.apiModel &&
    configModel !== settings.mcpModel.modelId
  ) {
    return null
  }
  return resolveMcpModelState()
}

const blockText = (content: unknown): string => {
  if (typeof content === 'string') {
    return content
  }
  if (!Array.isArray(content)) {
    return ''
  }
  const parts: string[] = []
  for (const raw of content) {
    if (!isRecord(raw)) {
      continue
    }
    if (raw.type === 'text' && typeof raw.text === 'string') {
      parts.push(raw.text)
    } else if (raw.type === 'image') {
      parts.push('[用户附带了一张图片]')
    }
  }
  return parts.join('\n')
}

const ROLE_LABEL: Record<string, string> = {
  user: '用户',
  assistant: '助手',
  latest_reminder: '提醒',
}

/** 把对话消息折叠成一段文本（MCP chat 工具接收完整上下文）。 */
export const foldMessagesForMcp = (messages: MessageParam[]): string =>
  messages
    .map((message) => {
      const text = blockText(message.content).trim()
      if (!text) {
        return ''
      }
      const label = ROLE_LABEL[message.role] ?? message.role
      return `【${label}】\n${text}`
    })
    .filter(Boolean)
    .join('\n\n')

/**
 * 走 MCP 的 chat 工具生成回复，并适配成应用现有的 MessageStreamEvent 事件流。
 * disabled 状态直接抛错（不自动回退到普通模型）。
 */
export async function* streamMcpModelChat(
  state: McpModelState,
  body: {
    system: string
    messages: MessageParam[]
    thinkingLevel?: ThinkingLevel
    reasoningMode?: ReasoningMode
  },
  signal: AbortSignal
): AsyncGenerator<MessageStreamEvent> {
  throwIfAborted(signal)
  if (state.status === 'disabled') {
    throw new Error(state.reason)
  }
  const { server, selection } = state
  const prompt = foldMessagesForMcp(body.messages)
  if (!prompt.trim()) {
    throw new Error('没有可发送给电脑端 MCP 模型的内容')
  }

  let reply: string
  try {
    reply = await callServerTool(
      server,
      'chat',
      {
        prompt,
        ...(body.system.trim() ? { system: body.system } : {}),
        model: selection.modelId,
      },
      { timeoutMs: MCP_CHAT_TIMEOUT_MS, signal }
    )
  } catch (error) {
    if (signal.aborted) {
      throw Object.assign(new Error('请求已取消'), { name: 'AbortError' })
    }
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`电脑端 MCP 模型调用失败：${detail}`)
  }
  throwIfAborted(signal)
  const text = reply.trim()
  if (!text) {
    throw new Error('电脑端 MCP 模型返回了空回复')
  }

  const modelId = selection.modelId || selection.modelName || server.name
  yield { type: 'message_start', message: { id: '', model: modelId } }
  yield { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }
  const chars = Array.from(text)
  const CHUNK = 36
  for (let index = 0; index < chars.length; index += CHUNK) {
    throwIfAborted(signal)
    yield {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: chars.slice(index, index + CHUNK).join('') },
    }
    if (chars.length > CHUNK) {
      await sleep(12)
    }
  }
  yield { type: 'content_block_stop', index: 0 }
  yield {
    type: 'message_delta',
    delta: { stop_reason: 'end_turn', stop_sequence: null },
  }
  yield { type: 'message_stop' }
}
