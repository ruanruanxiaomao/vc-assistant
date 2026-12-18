/**
 * MCP（Model Context Protocol）客户端：Streamable HTTP 传输的最小实现。
 *
 * 只做 Agent 需要的四件事：initialize 握手、tools/list 发现、tools/call 调用、结果归一为文本。
 * 传输按规范同时兼容两种响应：普通 JSON 与 SSE 流（从中取 id 匹配的响应帧）。
 * 工具清单缓存 5 分钟；服务器离线时保留上次成功的清单（设置里的「测试连接」走强制刷新并报错）。
 */
import { useSettings, type McpServerConfig } from '../settings.js'
import { connectorHttpPost } from '../bridge/localAiServer.js'

export type McpToolDef = {
  name: string
  title?: string
  description?: string
  inputSchema?: {
    type?: string
    properties?: Record<string, unknown>
    required?: string[]
  }
  annotations?: { readOnlyHint?: boolean }
}

export type McpToolRef = {
  /** 暴露给模型的工具名：mcp_<服务器>_<工具>，只含小写字母、数字与下划线。 */
  agentName: string
  server: McpServerConfig
  tool: McpToolDef
}

const PROTOCOL_VERSION = '2025-03-26'
const CLIENT_INFO = { name: 'vc-assistant', version: '1.0.0' }
const CACHE_TTL_MS = 5 * 60 * 1000
const REQUEST_TIMEOUT_MS = 30_000
const MAX_RESULT_CHARS = 20_000

let nextId = 1
const sessions = new Map<string, string>()
const cache = new Map<string, { tools: McpToolRef[]; at: number }>()
const inflight = new Map<string, Promise<McpToolRef[]>>()

const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'server'

export const mcpAgentName = (serverName: string, toolName: string): string => {
  const name = `mcp_${slug(serverName)}_${slug(toolName)}`
  return name.length <= 60 ? name : name.slice(0, 60).replace(/_+$/, '')
}

type JsonRpcResponse = {
  id?: unknown
  result?: Record<string, unknown>
  error?: { code?: number; message?: string }
}

const parseSseResponse = (text: string, id: number): JsonRpcResponse | null => {
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) {
      continue
    }
    const data = trimmed.slice(5).trim()
    if (!data || data === '[DONE]') {
      continue
    }
    try {
      const parsed = JSON.parse(data) as JsonRpcResponse
      if (parsed && (parsed.id === id || parsed.id === undefined)) {
        return parsed
      }
    } catch {
      // 非 JSON 的 SSE 行忽略，继续找响应帧
    }
  }
  return null
}

const rpc = async (
  server: McpServerConfig,
  method: string,
  params?: Record<string, unknown>,
  id?: number
): Promise<Record<string, unknown> | null> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const sessionId = sessions.get(server.url)
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
      ...(server.token ? { Authorization: `Bearer ${server.token}` } : {}),
    }
    const requestBody = JSON.stringify({
      jsonrpc: '2.0',
      ...(id !== undefined ? { id } : {}),
      method,
      ...(params ? { params } : {}),
    })
    // Android 上走原生 HTTP（WebView 的 https 页面直连 http 回环会被混合内容拦截）；网页端走 fetch。
    const native = await connectorHttpPost(server.url, headers, requestBody)
    let status: number
    let text: string
    let contentType = ''
    if (native !== null) {
      status = native.status
      text = native.body
      contentType = native.headers['content-type'] ?? native.headers['Content-Type'] ?? ''
      const newSession = native.headers['mcp-session-id'] ?? native.headers['Mcp-Session-Id']
      if (newSession) {
        sessions.set(server.url, newSession)
      }
    } else {
      const response = await fetch(server.url, {
        method: 'POST',
        headers,
        body: requestBody,
        signal: controller.signal,
      })
      status = response.status
      text = await response.text()
      contentType = response.headers.get('content-type') ?? ''
      const newSession = response.headers.get('mcp-session-id')
      if (newSession) {
        sessions.set(server.url, newSession)
      }
    }
    if (status < 200 || status >= 300) {
      throw new Error(`HTTP ${status} ${text.slice(0, 200)}`)
    }
    if (!text.trim()) {
      return null
    }
    const parsed = contentType.includes('text/event-stream')
      ? parseSseResponse(text, id ?? -1)
      : (JSON.parse(text) as JsonRpcResponse)
    if (!parsed) {
      throw new Error('响应无法解析')
    }
    if (parsed.error) {
      throw new Error(parsed.error.message || 'JSON-RPC 错误')
    }
    return parsed.result ?? null
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`连接 MCP 服务器「${server.name}」超时（${server.url}）`)
    }
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`MCP 请求失败（${server.name}，${server.url}）：${detail}`)
  } finally {
    clearTimeout(timer)
  }
}

const initialize = async (server: McpServerConfig) => {
  sessions.delete(server.url)
  await rpc(
    server,
    'initialize',
    {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: CLIENT_INFO,
    },
    nextId++
  )
  // notifications/initialized 无 id、无返回值；失败不阻断后续 list/call（部分实现不严格要求）。
  await rpc(server, 'notifications/initialized').catch(() => undefined)
}

const listToolsFromServer = async (server: McpServerConfig): Promise<McpToolRef[]> => {
  await initialize(server)
  const refs: McpToolRef[] = []
  let cursor: string | undefined
  do {
    const result = await rpc(server, 'tools/list', cursor ? { cursor } : undefined, nextId++)
    const tools = Array.isArray(result?.tools) ? (result.tools as McpToolDef[]) : []
    for (const tool of tools) {
      if (tool && typeof tool.name === 'string' && tool.name) {
        refs.push({ agentName: mcpAgentName(server.name, tool.name), server, tool })
      }
    }
    cursor = typeof result?.nextCursor === 'string' ? result.nextCursor : undefined
  } while (cursor)
  return refs
}

const refreshServer = (server: McpServerConfig, force: boolean): Promise<McpToolRef[]> => {
  const cached = cache.get(server.id)
  if (!force && cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return Promise.resolve(cached.tools)
  }
  const pending = inflight.get(server.id)
  if (pending) {
    return pending
  }
  const task = listToolsFromServer(server)
    .then((tools) => {
      cache.set(server.id, { tools, at: Date.now() })
      return tools
    })
    .catch((error) => {
      if (cached) {
        return cached.tools
      }
      cache.set(server.id, { tools: [], at: Date.now() })
      throw error
    })
    .finally(() => inflight.delete(server.id))
  inflight.set(server.id, task)
  return task
}

const mcpMasterEnabled = () => useSettings.getState().mcpEnabled

/** 已启用服务器的强制刷新结果（刷新全量与按名定位共用同一条枚举逻辑）。 */
const refreshEnabledServers = async (): Promise<McpToolRef[]> => {
  const servers = useSettings.getState().mcpServers.filter((server) => server.enabled)
  const lists = await Promise.allSettled(servers.map((server) => refreshServer(server, true)))
  return lists.flatMap((list) => (list.status === 'fulfilled' ? list.value : []))
}

/** 强制刷新全部已启用服务器的工具清单（设置页「测试连接」与启动时调用）；返回工具总数。总开关关闭时为 0。 */
export const refreshMcpTools = async (): Promise<number> => {
  if (!mcpMasterEnabled()) {
    return 0
  }
  return (await refreshEnabledServers()).length
}

const isToolEnabledForServer = (server: McpServerConfig, toolName: string) =>
  !(server.disabledTools ?? []).includes(toolName)

/** 同步取缓存中的全部 MCP 工具（供 getAgentTools）；清单过期时后台刷新，下个回合生效。总开关关闭时返回空（不注入）。 */
export const getCachedMcpTools = (): McpToolRef[] => {
  if (!mcpMasterEnabled()) {
    return []
  }
  const servers = useSettings.getState().mcpServers.filter((server) => server.enabled)
  const refs: McpToolRef[] = []
  for (const server of servers) {
    const cached = cache.get(server.id)
    if (!cached || Date.now() - cached.at >= CACHE_TTL_MS) {
      void refreshServer(server, false).catch(() => undefined)
    }
    if (cached) {
      refs.push(...cached.tools.filter((ref) => isToolEnabledForServer(server, ref.tool.name)))
    }
  }
  return refs
}

/** 某服务器已缓存的全部工具（设置页工具勾选用；不受 disabledTools 过滤）。 */
export const getCachedServerTools = (serverId: string): McpToolRef[] =>
  cache.get(serverId)?.tools ?? []

/** 测试单个服务器连通性并刷新其缓存；失败抛出可读错误。 */
export const testMcpServer = async (server: McpServerConfig): Promise<number> => {
  const tools = await refreshServer(server, true)
  return tools.length
}

/** 按 Agent 工具名定位 MCP 工具（缓存缺失时强制刷新一次）。总开关关闭时不定位。 */
export const findMcpToolRef = async (agentName: string): Promise<McpToolRef | undefined> => {
  if (!mcpMasterEnabled()) {
    return undefined
  }
  const cached = getCachedMcpTools().find((ref) => ref.agentName === agentName)
  if (cached) {
    return cached
  }
  const refreshed = await refreshEnabledServers()
  return refreshed.find(
    (ref) => ref.agentName === agentName && isToolEnabledForServer(ref.server, ref.tool.name)
  )
}

const resultToText = (result: Record<string, unknown> | null): string => {
  const parts: string[] = []
  const content = Array.isArray(result?.content) ? result.content : []
  for (const item of content as Array<Record<string, unknown>>) {
    if (item?.type === 'text' && typeof item.text === 'string') {
      parts.push(item.text)
    } else if (item?.type === 'resource' && typeof item.text === 'string') {
      parts.push(item.text)
    }
  }
  if (result?.structuredContent !== undefined) {
    parts.push(JSON.stringify(result.structuredContent))
  }
  const text = parts.join('\n')
  return text.length > MAX_RESULT_CHARS
    ? `${text.slice(0, MAX_RESULT_CHARS)}\n…（结果过长已截断）`
    : text
}

/** 调用一个 MCP 工具（按 Agent 工具名定位）；工具报错或服务不可达时抛错。 */
export const callMcpTool = async (
  agentName: string,
  args: Record<string, unknown>
): Promise<string> => {
  const ref = await findMcpToolRef(agentName)
  if (!ref) {
    throw new Error(`未找到 MCP 工具 ${agentName}（服务器可能未启用或不可达）`)
  }
  const result = await rpc(
    ref.server,
    'tools/call',
    { name: ref.tool.name, arguments: args },
    nextId++
  )
  const text = resultToText(result)
  if (result?.isError) {
    throw new Error(`MCP 工具「${ref.tool.name}」返回错误：${text || '（无详情）'}`)
  }
  return text || JSON.stringify(result ?? {})
}
