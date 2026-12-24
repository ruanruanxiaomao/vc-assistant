/**
 * 公开 MCP 注册表（registry.modelcontextprotocol.io）检索。
 *
 * 安卓端只能连接远程 Streamable HTTP 端点，stdio/npm 包类的服务器无法在本机运行，
 * 因此只保留 remotes 里 type=streamable-http 且 URL 为 https（或本机回环 http）的条目。
 * 参考官方 OpenAPI 与 MCPfinder 的 agent 侧约定：
 * - version=latest 避免同一服务器多条旧版本混进结果；
 * - 跳过非 active 状态与带 {变量} 模板的 URL（客户端无法解析）；
 * - 返回仓库地址与鉴权头，供模型如实告知用户风险与所需凭据。
 */
import { validatePublicHttpUrl } from '../../utils/url.js'

export type RegistryCandidate = {
  /** 注册表里的唯一名（如 io.github.upstash/context7），也用作默认显示名 */
  name: string
  title?: string
  description: string
  url: string
  version?: string
  requiresAuth: boolean
  authHeaders: string[]
  repositoryUrl?: string
}

const REGISTRY_URL = 'https://registry.modelcontextprotocol.io/v0/servers'
const REQUEST_TIMEOUT_MS = 12_000

type RegistryRemote = {
  type?: string
  url?: string
  headers?: Array<{ name?: string }>
}

type RegistryServer = {
  name?: string
  title?: string
  description?: string
  version?: string
  repository?: { url?: string }
  remotes?: RegistryRemote[]
}

type RegistryEntry = {
  server?: RegistryServer
  _meta?: {
    'io.modelcontextprotocol.registry/official'?: {
      status?: string
      isLatest?: boolean
    }
  }
}

/** MCP 端点只允许公网 https，或显式标注的本机回环 http；拒绝私网/链路本地 https。 */
export const isAllowedMcpEndpointUrl = (url: string): boolean => {
  if (/[{}]/.test(url)) {
    return false
  }
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:') {
      validatePublicHttpUrl(parsed.toString())
      return true
    }
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    )
  } catch {
    return false
  }
}

const pickRemote = (server: RegistryServer): RegistryRemote | undefined =>
  (server.remotes ?? []).find(
    (remote) =>
      remote.type === 'streamable-http' &&
      typeof remote.url === 'string' &&
      isAllowedMcpEndpointUrl(remote.url)
  )

/** 按关键词检索注册表，返回可直连的远程 Streamable HTTP 服务器（最多 limit 条）。 */
export const searchMcpRegistry = async (query: string, limit = 5): Promise<RegistryCandidate[]> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const params = new URLSearchParams({
      search: query,
      limit: String(Math.max(1, Math.min(20, limit))),
      version: 'latest',
    })
    const response = await fetch(`${REGISTRY_URL}?${params.toString()}`, {
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new Error(`MCP 注册表返回 HTTP ${response.status}`)
    }
    const payload = (await response.json()) as { servers?: RegistryEntry[] }
    const seen = new Set<string>()
    const candidates: RegistryCandidate[] = []
    for (const entry of payload.servers ?? []) {
      const server = entry?.server
      if (!server?.name) {
        continue
      }
      const official = entry._meta?.['io.modelcontextprotocol.registry/official']
      if (official?.status && official.status !== 'active') {
        continue
      }
      const remote = pickRemote(server)
      if (!remote?.url || seen.has(remote.url)) {
        continue
      }
      seen.add(remote.url)
      const authHeaders = (remote.headers ?? []).map((header) => header?.name ?? '').filter(Boolean)
      const description = (server.description ?? '').replace(/\s+/g, ' ').trim()
      candidates.push({
        name: server.name,
        ...(server.title ? { title: server.title } : {}),
        description: description.length > 180 ? `${description.slice(0, 180)}…` : description,
        url: remote.url,
        ...(server.version ? { version: server.version } : {}),
        requiresAuth: authHeaders.length > 0,
        authHeaders,
        ...(server.repository?.url ? { repositoryUrl: server.repository.url } : {}),
      })
      if (candidates.length >= limit) {
        break
      }
    }
    return candidates
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('检索 MCP 注册表超时，请稍后重试')
    }
    throw error instanceof Error ? error : new Error(String(error))
  } finally {
    clearTimeout(timer)
  }
}
