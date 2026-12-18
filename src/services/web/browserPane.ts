import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { create } from 'zustand'
import { registerWorkspacePreview } from '../bridge/localAiServer.js'

/**
 * 内嵌浏览器（右侧栏）桥接层。
 *
 * 原生侧是 BrowserPanePlugin 的一个 Android WebView 浮层，React 侧只画工具栏
 * 和占位区，占位区矩形通过 setBounds 与浮层精确对位。
 *
 * AI 操作模型借鉴 Vercel agent-browser / Playwright MCP 的结构化快照
 * （@eN 引用），不在网页里执行任意 JS，也不把 Cookie 交给模型。
 * 登录态就存在本浮层 WebView 自己的 Cookie 存储里：AI 需要登录时调用
 * browser_login 打开页面并等待用户本人在页内登录，用户可在登录横幅里
 * 选择是否记住（不记住则当场清除本站 Cookie 与 localStorage）。
 */

export type BrowserPaneState = {
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  shown?: boolean
  message?: string
}

export type BrowserPaneBounds = { left: number; top: number; width: number; height: number }

export type BrowserSnapshotRef = {
  ref: string
  role: string
  tag: string
  name: string
  state: string
  type?: string
  href?: string
  value?: string
}

export type BrowserSnapshot = {
  url: string
  title: string
  loading: boolean
  refs: BrowserSnapshotRef[]
  headings: Array<{ level: string; text: string }>
  text?: string
}

export type BrowserActResult = {
  ok: boolean
  url: string
  title: string
  message?: string
  error?: string
}

type BrowserPanePlugin = {
  open(options: { url: string } & BrowserPaneBounds): Promise<BrowserPaneState>
  clearSiteCookies(options: { url: string }): Promise<void>
  navigate(options: { url: string }): Promise<BrowserPaneState>
  setBounds(options: BrowserPaneBounds): Promise<void>
  show(): Promise<BrowserPaneState>
  hide(): Promise<BrowserPaneState>
  close(): Promise<BrowserPaneState>
  reload(): Promise<BrowserPaneState>
  back(): Promise<BrowserPaneState>
  forward(): Promise<BrowserPaneState>
  getState(): Promise<BrowserPaneState>
  snapshot(options: { mode?: string; maxChars?: number }): Promise<BrowserSnapshot>
  act(options: {
    action: string
    ref?: string
    text?: string
    key?: string
    amount?: number
  }): Promise<BrowserActResult>
  screenshot(): Promise<{ path: string; size: number }>
  screenshotImage(): Promise<{
    imageDataUrl: string
    width: number
    height: number
    url: string
  }>
  consoleLogs(): Promise<{
    logs: Array<{ level: string; message: string; source: string; line: number }>
    url: string
  }>
  evalScript(options: { script: string }): Promise<{ value: string; url: string }>
  addListener(
    eventName: 'stateChanged',
    listener: (state: BrowserPaneState) => void
  ): Promise<PluginListenerHandle>
}

const BrowserPane = registerPlugin<BrowserPanePlugin>('BrowserPane')

export const isBrowserPaneAvailable = () =>
  Capacitor.isPluginAvailable('BrowserPane') && Capacitor.isNativePlatform()

const requireBrowserPane = () => {
  if (!isBrowserPaneAvailable()) {
    throw new Error(
      '内置浏览器仅在 Android App 中可用。网页预览模式请继续使用 read_url 读取公开页面。'
    )
  }
}

// ---------------------------------------------------------------- 右栏 UI 状态

type BrowserPaneUiState = {
  open: boolean
  /** 收起 = 像侧边栏一样缩回，只留右侧窄轨；页面不卸载，展开即恢复。 */
  collapsed: boolean
  /** 打开它的会话 id；切到别的会话时自动收起且不显示窄轨，回原会话可再展开。 */
  ownerSessionId: string | null
  /** AI 正在通过工具操作页面时的忙碌标签；非空时面板边缘泛光并显示状态丸。 */
  aiBusyLabel: string | null
  /** browser_login 等待用户在页内登录中；非空时显示登录横幅。 */
  pendingLogin: PendingBrowserLogin | null
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  message: string
}

export type PendingBrowserLogin = { nonce: number; url: string; host: string }

export type BrowserLoginChoice = { remembered: boolean; cancelled: boolean }

export const useBrowserPaneUi = create<BrowserPaneUiState>(() => ({
  open: false,
  collapsed: false,
  ownerSessionId: null,
  aiBusyLabel: null,
  pendingLogin: null,
  url: '',
  title: '',
  loading: false,
  canGoBack: false,
  canGoForward: false,
  message: '',
}))

export const applyBrowserPaneState = (state: Partial<BrowserPaneState>) =>
  useBrowserPaneUi.setState({
    ...(state.url !== undefined ? { url: state.url } : {}),
    ...(state.title !== undefined ? { title: state.title } : {}),
    ...(state.loading !== undefined ? { loading: state.loading } : {}),
    ...(state.canGoBack !== undefined ? { canGoBack: state.canGoBack } : {}),
    ...(state.canGoForward !== undefined ? { canGoForward: state.canGoForward } : {}),
    ...(state.message !== undefined ? { message: state.message } : {}),
  })

export const requestOpenBrowserPane = (ownerSessionId?: string | null) =>
  useBrowserPaneUi.setState({
    open: true,
    collapsed: false,
    message: '',
    ...(ownerSessionId ? { ownerSessionId } : {}),
  })

export const setBrowserPaneOwner = (ownerSessionId: string | null) =>
  useBrowserPaneUi.setState({ ownerSessionId })

export const collapseBrowserPane = () => {
  useBrowserPaneUi.setState({ collapsed: true })
  void hideBrowserPane()
}

export const expandBrowserPane = () => useBrowserPaneUi.setState({ collapsed: false })

export const setBrowserAiBusy = (label: string | null) =>
  useBrowserPaneUi.setState({ aiBusyLabel: label })

export const closeBrowserPaneUi = () =>
  useBrowserPaneUi.setState({
    open: false,
    collapsed: false,
    ownerSessionId: null,
    aiBusyLabel: null,
    pendingLogin: null,
    url: '',
    title: '',
    loading: false,
    canGoBack: false,
    canGoForward: false,
    message: '',
  })

// ---------------------------------------------------------------- 登录等待（browser_login）

/** 每个站点上次在登录横幅里的「是否记住」选择；没选过默认记住。 */
const rememberKey = (host: string) => `vc-assistant:browser-remember:${host}`

export const getBrowserRememberPreference = (host: string) => {
  if (!host) {
    return true
  }
  try {
    return localStorage.getItem(rememberKey(host)) !== '0'
  } catch {
    return true
  }
}

const setBrowserRememberPreference = (host: string, remembered: boolean) => {
  if (!host) {
    return
  }
  try {
    localStorage.setItem(rememberKey(host), remembered ? '1' : '0')
  } catch {
    // 存储不可用时只影响下次默认勾选。
  }
}

let loginResolver: ((choice: BrowserLoginChoice) => void) | null = null

const finishBrowserLogin = (choice: BrowserLoginChoice) => {
  const resolver = loginResolver
  if (!resolver) {
    return
  }
  loginResolver = null
  const pending = useBrowserPaneUi.getState().pendingLogin
  useBrowserPaneUi.setState({ pendingLogin: null })
  if (pending && !choice.cancelled) {
    setBrowserRememberPreference(pending.host, choice.remembered)
    if (!choice.remembered && isBrowserPaneAvailable()) {
      void BrowserPane.clearSiteCookies({ url: pending.url }).catch(() => undefined)
    }
  }
  resolver(choice)
}

/** 用户点登录横幅按钮后调用。 */
export const resolveBrowserLogin = (remembered: boolean, cancelled = false) =>
  finishBrowserLogin({ remembered, cancelled })

/** AI 发起：展开右栏并挂起，等用户在页内登录后点「登录完成，继续」。 */
export const requestBrowserLogin = (
  url: string,
  signal?: AbortSignal
): Promise<BrowserLoginChoice> =>
  new Promise((resolve) => {
    if (loginResolver) {
      finishBrowserLogin({ remembered: true, cancelled: true })
    }
    loginResolver = resolve
    let host = ''
    try {
      host = new URL(url).hostname
    } catch {
      host = ''
    }
    useBrowserPaneUi.setState({
      pendingLogin: { nonce: Date.now(), url, host },
      open: true,
      collapsed: false,
    })
    if (signal) {
      if (signal.aborted) {
        finishBrowserLogin({ remembered: true, cancelled: true })
      } else {
        signal.addEventListener(
          'abort',
          () => finishBrowserLogin({ remembered: true, cancelled: true }),
          { once: true }
        )
      }
    }
  })

// 占位区矩形由 React 面板测量后登记；工具调用打开浮层前等它在下一帧就位。
let lastBounds: BrowserPaneBounds | null = null

export const registerBrowserPaneBounds = (bounds: BrowserPaneBounds) => {
  lastBounds = bounds
  const ui = useBrowserPaneUi.getState()
  if (isBrowserPaneAvailable() && ui.open && !ui.collapsed) {
    void BrowserPane.setBounds(bounds).catch(() => undefined)
  }
}

const waitForBrowserPaneBounds = async (timeoutMs = 1200): Promise<BrowserPaneBounds> => {
  const startedAt = Date.now()
  while (!lastBounds && Date.now() - startedAt < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return lastBounds ?? { left: 0, top: 0, width: 0, height: 0 }
}

// ---------------------------------------------------------------- 插件调用

export const addBrowserPaneStateListener = (listener: (state: BrowserPaneState) => void) => {
  if (!isBrowserPaneAvailable()) {
    return Promise.resolve<PluginListenerHandle | null>(null)
  }
  return BrowserPane.addListener('stateChanged', listener).catch(() => null)
}

/** 工具层打开：先展开右栏并等占位区量好尺寸，再让原生浮层加载页面。 */
export const openBrowserPane = async (url: string, ownerSessionId?: string | null) => {
  requireBrowserPane()
  requestOpenBrowserPane(ownerSessionId)
  const bounds = await waitForBrowserPaneBounds()
  const state = await BrowserPane.open({ url, ...bounds })
  applyBrowserPaneState(state)
  return state
}

export const navigateBrowserPane = async (url: string, ownerSessionId?: string | null) => {
  requireBrowserPane()
  requestOpenBrowserPane(ownerSessionId)
  await waitForBrowserPaneBounds()
  const state = await BrowserPane.navigate({ url })
  applyBrowserPaneState(state)
  return state
}

export const snapshotBrowserPane = async (mode: string, maxChars: number) => {
  requireBrowserPane()
  return BrowserPane.snapshot({ mode, maxChars })
}

export const actBrowserPane = async (options: {
  action: string
  ref?: string
  text?: string
  key?: string
  amount?: number
}) => {
  requireBrowserPane()
  if (options.action === 'back' || options.action === 'forward' || options.action === 'reload') {
    const state = await BrowserPane[options.action]()
    applyBrowserPaneState(state)
    return { ok: true, url: state.url, title: state.title }
  }
  return BrowserPane.act(options)
}

export const hideBrowserPane = async () => {
  if (!isBrowserPaneAvailable()) {
    return
  }
  await BrowserPane.hide().catch(() => undefined)
}

/**
 * 真正关闭：原生侧卸载页面（about:blank），UI 清空；Cookie 留在本浮层存储里，
 * 下次开同站仍在（除非用户在登录横幅选了不记住并已清除）。
 * 与「收起」区别：收起只是缩回窄轨且保留页面，关闭后要重新打开才有页面。
 */
export const closeBrowserPane = async () => {
  finishBrowserLogin({ remembered: true, cancelled: true })
  if (!isBrowserPaneAvailable()) {
    closeBrowserPaneUi()
    return null
  }
  const state = await BrowserPane.close().catch(() => null)
  closeBrowserPaneUi()
  return state
}

/** 面板重新挂载（如从设置页返回聊天页）时把原生浮层显示回占位区，不重载页面。 */
export const revealBrowserPane = async () => {
  if (!isBrowserPaneAvailable() || !lastBounds) {
    return
  }
  const state = await BrowserPane.getState().catch(() => null)
  if (state?.url) {
    await BrowserPane.show().catch(() => undefined)
    await BrowserPane.setBounds(lastBounds).catch(() => undefined)
    applyBrowserPaneState(state)
  }
}

/** 工作区预览与连接器分端口：预览页与工具接口不同源，页面脚本无法直接调用 /mcp。 */
/**
 * 注册一个已通过权限校验的工作区 HTML 文件，返回带随机令牌的本地预览 URL。
 * 预览服务只提供该文件，不能按路径读取其他工作区文件。
 */
export const workspacePreviewUrl = async (path: string): Promise<string> => {
  return registerWorkspacePreview(path.replace(/^\/+/, ''))
}

/** 页面控制台输出（含报错），用于判断生成的页面脚本是否正常。 */
export const getBrowserConsole = async () => {
  if (!isBrowserPaneAvailable()) {
    return null
  }
  return BrowserPane.consoleLogs()
}

/** 在页面里执行短 JS 并取回结果（调试渲染状态用）。 */
export const evalBrowserScript = async (script: string) => {
  if (!isBrowserPaneAvailable()) {
    throw new Error('内置浏览器仅在 Android App 中可用')
  }
  return BrowserPane.evalScript({ script })
}

/** 截取浏览器画面为 data URL（供视觉模型检查渲染结果）。 */
export const captureBrowserImage = async () => {
  if (!isBrowserPaneAvailable()) {
    throw new Error('内置浏览器仅在 Android App 中可用')
  }
  return BrowserPane.screenshotImage()
}
