import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSettings } from '../settings.js'

type LocalAiStatus = {
  running: boolean
  configured: boolean
  model: string
  port: number
}

type LocalAiServerPlugin = {
  configure(options: { baseUrl: string; apiKey: string; model: string }): Promise<LocalAiStatus>
  start(options?: { port?: number }): Promise<LocalAiStatus>
  stop(): Promise<void>
  status(): Promise<LocalAiStatus>
  inbox(options: {
    type: string
    title: string
    content: string
    conversationId?: string
    sessionTitle?: string
  }): Promise<{
    ok: boolean
    count: number
  }>
  /** 取走 MCP 通道（/mcp 的 ky_import_bundle）排队的导入包 JSON 原文并清空队列。 */
  consumeMcpImports(): Promise<{ payloads: string[] }>
  /** 把工作区文件以限时下载链接（24 小时，ACK 后提前失效）投递到 KY 收件箱。 */
  pushFileToKyInbox(options: {
    path: string
  }): Promise<{ ok: boolean; count: number; name: string; url: string }>
  /** 注册只读 HTML 预览文件并返回带随机令牌的本地预览 URL。 */
  registerPreview(options: { path: string }): Promise<{ url: string }>
  /** 原生 HTTP POST（供 MCP 客户端绕过 WebView 混合内容限制）；回环与 https 可达。 */
  httpPost(options: {
    url: string
    headers: Record<string, string>
    body: string
  }): Promise<{ status: number; body: string; headers: Record<string, string> }>
}

const LocalAiServer = registerPlugin<LocalAiServerPlugin>('LocalAiServer')

/** 仅用工作区读文件能力（投递 Markdown 内容到 KY 时需要原文）。 */
const AgentTools = registerPlugin<{
  readFile(options: { path: string; maxBytes?: number }): Promise<{
    content: string
    truncated?: boolean
  }>
}>('AgentTools')

export const CONNECTOR_PORT = 18343

/** 工作区预览端口：与工具接口分开，避免 AI 生成的页面与 /mcp 同源；18346 避开 KY 的本地端口。 */
export const WORKSPACE_PREVIEW_PORT = 18346

let started = false

const pushConfig = async (): Promise<void> => {
  const state = useSettings.getState()
  await LocalAiServer.configure({
    baseUrl: state.apiBaseUrl,
    apiKey: state.apiKey ?? '',
    model: state.apiModel,
  })
}

/**
 * 启动本机 AI 连接器，并把当前文本模型配置同步进去；设置变化时自动重推。
 * 连接器把本 App 的模型能力以 OpenAI 兼容接口暴露给同机其它应用（见 LocalAiServer.java）。
 */
export const startLocalAiServer = async (): Promise<void> => {
  if (!Capacitor.isPluginAvailable('LocalAiServer')) {
    return
  }
  await pushConfig()
  await LocalAiServer.start({ port: CONNECTOR_PORT })
  if (!started) {
    started = true
    useSettings.subscribe(() => {
      void pushConfig().catch(() => {
        // 配置推送失败不阻塞界面。
      })
    })
  }
}

/**
 * 把一条生成结果投递到 KY 收件箱；KY 侧「AI 导入」再选择存成文章 / 作文 / 题库 / 笔记。
 * 需要连接器已在运行（见 startLocalAiServer）。
 */
export const sendToKyInbox = async (
  title: string,
  content: string,
  meta?: { conversationId?: string; sessionTitle?: string }
): Promise<number> => {
  if (!Capacitor.isPluginAvailable('LocalAiServer')) {
    throw new Error('连接器不可用')
  }
  const result = await LocalAiServer.inbox({
    type: 'note',
    title,
    content,
    ...(meta?.conversationId ? { conversationId: meta.conversationId } : {}),
    ...(meta?.sessionTitle ? { sessionTitle: meta.sessionTitle } : {}),
  })
  return result.count
}

/** 投递结构化 JSON（如 ky-next/import/v1 错题包）到 KY 收件箱，KY 按 spec/module 落入对应模块。 */
export const sendJsonToKyInbox = async (title: string, payload: unknown): Promise<number> => {
  if (!Capacitor.isPluginAvailable('LocalAiServer')) {
    throw new Error('连接器不可用')
  }
  const content = JSON.stringify(payload)
  if (!content) {
    throw new Error('JSON 内容为空')
  }
  const result = await LocalAiServer.inbox({ type: 'json', title, content })
  return result.count
}

/** 把工作区文件投递到 KY 收件箱（条目带回环下载链接，24 小时内有效，ACK 后提前失效）。 */
export const pushFileToKyInbox = async (
  path: string
): Promise<{ count: number; name: string; url: string }> => {
  if (!Capacitor.isPluginAvailable('LocalAiServer')) {
    throw new Error('连接器不可用')
  }
  return LocalAiServer.pushFileToKyInbox({ path })
}

/**
 * 工作区文件投递到 KY 的唯一入口（工具与两处界面按钮共用）：
 * Markdown/文本走收件箱文本导入，PDF/EPUB/HTML 走文件链接由 KY 拉取打开。
 */
export const deliverWorkspaceFileToKy = async (
  path: string
): Promise<{ via: 'ky-inbox' | 'ky-file-link'; name: string; count: number }> => {
  const name = path.split('/').pop() ?? path
  if (/\.(md|markdown|txt)$/i.test(path)) {
    const file = await AgentTools.readFile({ path, maxBytes: 10 * 1024 * 1024 })
    if (file.truncated) {
      throw new Error('文件超过 10MB 读取上限，未投递到 KY')
    }
    const count = await sendToKyInbox(name, file.content)
    return { via: 'ky-inbox', name, count }
  }
  const result = await pushFileToKyInbox(path)
  return { via: 'ky-file-link', name: result.name, count: result.count }
}

/** 注册工作区 HTML 预览文件；路径权限由调用方先校验，原生只返回随机令牌 URL。 */
export const registerWorkspacePreview = async (path: string): Promise<string> => {
  if (!Capacitor.isPluginAvailable('LocalAiServer')) {
    throw new Error('工作区预览仅在 Android App 中可用')
  }
  const result = await LocalAiServer.registerPreview({ path })
  return result.url
}

/** 原生 HTTP POST；插件不可用（网页端）时返回 null，由调用方走 fetch。 */
export const connectorHttpPost = async (
  url: string,
  headers: Record<string, string>,
  body: string
): Promise<{ status: number; body: string; headers: Record<string, string> } | null> => {
  if (!Capacitor.isPluginAvailable('LocalAiServer')) {
    return null
  }
  return LocalAiServer.httpPost({ url, headers, body })
}

/** 取走 MCP 通道排队的 KY 导入包（插件不可用时返回空数组）。 */
export const consumeMcpImports = async (): Promise<string[]> => {
  if (!Capacitor.isPluginAvailable('LocalAiServer')) {
    return []
  }
  const result = await LocalAiServer.consumeMcpImports()
  return result.payloads ?? []
}
