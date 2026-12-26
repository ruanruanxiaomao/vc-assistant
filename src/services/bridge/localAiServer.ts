import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSettings } from '../settings.js'
import {
  detectKyJsonModule,
  emitKyFileDelivered,
  KY_DELIVERABLE_EXT_RE,
  type KyDeliveryMeta,
  type KyDeliveryReceipt,
  type KyTargetModule,
} from './kyDeliveryProtocol.js'
import { invalidateKyVocabCache } from '../connectors/kyVocabMatcher.js'

export {
  detectKyJsonModule,
  KY_DELIVERABLE_EXT_RE,
  type KyDeliveryMeta,
  type KyDeliveryReceipt,
  type KyTargetModule,
} from './kyDeliveryProtocol.js'

type LocalAiStatus = {
  running: boolean
  configured: boolean
  model: string
  port: number
}

type KyInboxPushOptions = {
  type: string
  title: string
  content: string
  conversationId?: string
  sessionTitle?: string
  targetModule?: KyTargetModule
  openImmediately?: boolean
}

type KyInboxPushResult = {
  ok: boolean
  count: number
  id?: string
}

type LocalAiServerPlugin = {
  configure(options: { baseUrl: string; apiKey: string; model: string }): Promise<LocalAiStatus>
  start(options?: { port?: number }): Promise<LocalAiStatus>
  stop(): Promise<void>
  status(): Promise<LocalAiStatus>
  inbox(options: KyInboxPushOptions): Promise<KyInboxPushResult>
  /** 取走 MCP 通道（/mcp 的 ky_import_bundle）排队的导入包 JSON 原文并清空队列。 */
  consumeMcpImports(): Promise<{ payloads: string[] }>
  /** 把工作区文件以限时下载链接（24 小时，ACK 后提前失效）投递到 KY 收件箱。 */
  pushFileToKyInbox(options: {
    path: string
    targetModule?: KyTargetModule
    openImmediately?: boolean
    conversationId?: string
    sessionTitle?: string
  }): Promise<{ ok: boolean; count: number; name: string; url: string; id?: string }>
  /** 注册只读 HTML 预览文件并返回带随机令牌的本地预览 URL。 */
  registerPreview(options: { path: string }): Promise<{ url: string }>
  /** 拉起或切前台 KY 学习台并触发立即同步；未安装时 reject。 */
  openKyApp(options?: { route?: string }): Promise<{ ok: boolean }>
  /** 是否有活跃的 KY `GET /mcp` SSE 长连（用于区分分屏在线与后台未运行）。 */
  kyClientOnline(): Promise<{ online: boolean }>
  addListener(
    eventName: 'kyDeliveryReceipt',
    listener: (event: KyDeliveryReceipt) => void
  ): Promise<{ remove: () => Promise<void> }>
  addListener(
    eventName: 'kyVocabSynced',
    listener: (event: {
      dictVersion?: string
      stateSyncedAt?: string
      wordCount?: number
      trackedCount?: number
      updatedDict?: boolean
    }) => void
  ): Promise<{ remove: () => Promise<void> }>
  /** 原生 HTTP POST（供 MCP 客户端绕过 WebView 混合内容限制）；回环与 https 可达。 */
  httpPost(options: {
    url: string
    headers: Record<string, string>
    body: string
  }): Promise<{ status: number; body: string; headers: Record<string, string> }>
}

const LocalAiServer = registerPlugin<LocalAiServerPlugin>('LocalAiServer')

/** 仅用工作区读文件能力（投递 Markdown / JSON 到 KY 时需要原文）。 */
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
    useSettings.subscribe((state, prev) => {
      if (
        state.apiBaseUrl === prev.apiBaseUrl &&
        state.apiKey === prev.apiKey &&
        state.apiModel === prev.apiModel
      ) {
        return
      }
      void pushConfig().catch(() => {
        // 配置推送失败不阻塞界面。
      })
    })
    await LocalAiServer.addListener('kyVocabSynced', () => {
      invalidateKyVocabCache()
    })
  }
}

const requireConnector = (): void => {
  if (!Capacitor.isPluginAvailable('LocalAiServer')) {
    throw new Error('连接器不可用')
  }
}

const envelopeFields = (meta?: KyDeliveryMeta): Partial<KyInboxPushOptions> => ({
  ...(meta?.targetModule ? { targetModule: meta.targetModule } : {}),
  openImmediately: meta?.openImmediately ?? true,
  ...(meta?.conversationId ? { conversationId: meta.conversationId } : {}),
  ...(meta?.sessionTitle ? { sessionTitle: meta.sessionTitle } : {}),
})

const pushInbox = async (options: KyInboxPushOptions): Promise<KyInboxPushResult> => {
  requireConnector()
  return LocalAiServer.inbox(options)
}

/**
 * 把一条生成结果投递到 KY 收件箱；KY 收到后会自动导入并按模块跳转。
 */
export const sendToKyInbox = async (
  title: string,
  content: string,
  meta?: KyDeliveryMeta & { type?: string }
): Promise<number> => {
  const result = await pushInbox({
    type: meta?.type ?? 'note',
    title,
    content,
    ...envelopeFields(meta),
  })
  return result.count
}

/** 投递结构化 JSON 到 KY 收件箱；targetModule 未指定时按内容预识别并传给 KY 优先采用。 */
export const sendJsonToKyInbox = async (
  title: string,
  payload: unknown,
  meta?: KyDeliveryMeta
): Promise<number> => {
  const content = JSON.stringify(payload)
  if (!content) {
    throw new Error('JSON 内容为空')
  }
  const detected = detectKyJsonModule(payload)
  const targetModule: KyTargetModule =
    meta?.targetModule && meta.targetModule !== 'auto'
      ? meta.targetModule
      : detected !== 'bundle' && detected !== 'generic-json'
        ? detected
        : 'auto'
  const result = await pushInbox({
    type: 'json',
    title,
    content,
    ...envelopeFields({ ...meta, targetModule }),
  })
  return result.count
}

/** 把工作区文件投递到 KY 收件箱（条目带回环下载链接，24 小时内有效，ACK 后提前失效）。 */
export const pushFileToKyInbox = async (
  path: string,
  meta?: KyDeliveryMeta
): Promise<{ count: number; name: string; url: string; id?: string }> => {
  requireConnector()
  const { targetModule, openImmediately, conversationId, sessionTitle } = envelopeFields(meta)
  return LocalAiServer.pushFileToKyInbox({
    path,
    ...(targetModule ? { targetModule } : {}),
    ...(openImmediately !== undefined ? { openImmediately } : {}),
    ...(conversationId ? { conversationId } : {}),
    ...(sessionTitle ? { sessionTitle } : {}),
  })
}

const recordPathDelivery = (
  path: string,
  title: string,
  targetModule: string | undefined,
  inboxId: string | undefined
): void => {
  emitKyFileDelivered({
    path,
    title,
    ...(targetModule ? { targetModule } : {}),
    ...(inboxId ? { inboxId } : {}),
  })
}

/**
 * 工作区文件投递到 KY 的唯一入口（工具与界面按钮共用）：
 * .json 先 JSON.parse 预检与模块识别再走 JSON 信封；Markdown/文本走文本导入；
 * PDF/EPUB/HTML 走文件链接由 KY 拉取打开。全链路透传会话元数据供 KY 回跳原会话。
 */
export const deliverWorkspaceFileToKy = async (
  path: string,
  meta?: KyDeliveryMeta
): Promise<{
  via: 'ky-inbox' | 'ky-file-link'
  name: string
  count: number
  inboxId?: string
  targetModule?: string
}> => {
  if (!KY_DELIVERABLE_EXT_RE.test(path)) {
    throw new Error('仅支持投递 .json / .md / .markdown / .txt / .pdf / .epub / .html 文件到 KY')
  }
  const name = path.split('/').pop() ?? path
  if (/\.(json|md|markdown|txt)$/i.test(path)) {
    const file = await AgentTools.readFile({ path, maxBytes: 10 * 1024 * 1024 })
    if (file.truncated) {
      throw new Error('文件超过 10MB 读取上限，未投递到 KY')
    }
    if (/\.json$/i.test(path)) {
      let parsed: unknown
      try {
        parsed = JSON.parse(file.content) as unknown
      } catch (error) {
        throw new Error(
          `JSON 格式预检失败（${name}）：${error instanceof Error ? error.message : '不是合法 JSON'}`
        )
      }
      const targetModule: KyTargetModule =
        meta?.targetModule && meta.targetModule !== 'auto'
          ? meta.targetModule
          : (() => {
              const detected = detectKyJsonModule(parsed)
              return detected === 'bundle' || detected === 'generic-json' ? 'auto' : detected
            })()
      const result = await pushInbox({
        type: 'json',
        title: name,
        content: JSON.stringify(parsed),
        ...envelopeFields({ ...meta, targetModule }),
      })
      recordPathDelivery(path, name, targetModule, result.id)
      return {
        via: 'ky-inbox',
        name,
        count: result.count,
        ...(result.id ? { inboxId: result.id } : {}),
        targetModule,
      }
    }
    const result = await pushInbox({
      type: 'note',
      title: name,
      content: file.content,
      ...envelopeFields(meta),
    })
    recordPathDelivery(path, name, meta?.targetModule, result.id)
    return {
      via: 'ky-inbox',
      name,
      count: result.count,
      ...(result.id ? { inboxId: result.id } : {}),
      ...(meta?.targetModule ? { targetModule: meta.targetModule } : {}),
    }
  }
  const result = await pushFileToKyInbox(path, meta)
  recordPathDelivery(path, result.name || name, meta?.targetModule, result.id)
  return {
    via: 'ky-file-link',
    name: result.name,
    count: result.count,
    ...(result.id ? { inboxId: result.id } : {}),
    ...(meta?.targetModule ? { targetModule: meta.targetModule } : {}),
  }
}

export const onKyVocabSynced = async (listener: () => void): Promise<() => void> => {
  if (!Capacitor.isPluginAvailable('LocalAiServer')) {
    return () => undefined
  }
  const handle = await LocalAiServer.addListener('kyVocabSynced', listener)
  return () => {
    void handle.remove()
  }
}

export const openKyApp = async (options?: { route?: string }): Promise<void> => {
  requireConnector()
  await LocalAiServer.openKyApp(options)
}

export const kyClientOnline = async (): Promise<boolean> => {
  if (!Capacitor.isPluginAvailable('LocalAiServer')) {
    return false
  }
  const result = await LocalAiServer.kyClientOnline()
  return result.online === true
}

export const onKyDeliveryReceipt = async (
  listener: (receipt: KyDeliveryReceipt) => void
): Promise<() => void> => {
  if (!Capacitor.isPluginAvailable('LocalAiServer')) {
    return () => {}
  }
  const handle = await LocalAiServer.addListener('kyDeliveryReceipt', listener)
  return () => {
    void handle.remove()
  }
}

/** 注册工作区 HTML 预览文件；路径权限由调用方先校验，原生只返回随机令牌 URL。 */
export const registerWorkspacePreview = async (path: string): Promise<string> => {
  if (!Capacitor.isPluginAvailable('LocalAiServer')) {
    throw new Error('工作区预览仅在 Android App 中可用')
  }
  const result = await LocalAiServer.registerPreview({ path })
  return result.url
}

/** 原生 HTTP POST；插件不可用时返回 null，由调用方走 fetch。 */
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
