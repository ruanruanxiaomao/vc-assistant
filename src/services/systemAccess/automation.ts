import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSettings } from '../settings.js'
import { execShellCommand } from './shell.js'
import { completeTextWithImage } from '../api/completeText.js'

export type UiNode = {
  index: number
  text?: string
  desc?: string
  className?: string
  bounds: string
  clickable?: boolean
  editable?: boolean
  scrollable?: boolean
  focused?: boolean
}

export type ScreenSnapshot = {
  packageName: string
  nodeCount: number
  sensitiveScreen: boolean
  sensitiveReason?: string
  nodes: UiNode[]
}

export type ScreenImageResult = {
  imageDataUrl: string
  width: number
  height: number
  packageName: string
  sensitiveScreen: boolean
  sensitiveReason?: string
}

export type AutomationStatus = {
  enabled: boolean
  packageName: string
}

/** 原生在敏感界面拒绝自动操作时抛出的结构化错误，由工具层转成给用户的提醒，而不是静默失败。 */
export class SensitiveBlockedError extends Error {
  readonly reason: string
  constructor(reason: string) {
    super(reason)
    this.name = 'SensitiveBlockedError'
    this.reason = reason
  }
}

type AgentAccessibilityPlugin = {
  getAutomationStatus(): Promise<AutomationStatus>
  openAccessibilitySettings(): Promise<{ opened: boolean }>
  snapshotScreen(): Promise<ScreenSnapshot>
  tapNode(options: { index: number; expectedText?: string }): Promise<{ done: boolean }>
  tapText(options: { text: string }): Promise<{ done: boolean }>
  inputText(options: {
    index: number
    text: string
    expectedText?: string
  }): Promise<{ done: boolean }>
  scrollNode(options: {
    index: number
    forward: boolean
    expectedText?: string
  }): Promise<{ done: boolean }>
  pressKey(options: { key: string }): Promise<{ done: boolean }>
  tapCoordinates(options: { x: number; y: number }): Promise<{ done: boolean }>
  swipeCoordinates(options: {
    x1: number
    y1: number
    x2: number
    y2: number
  }): Promise<{ done: boolean }>
  inputFocusedText(options: { text: string }): Promise<{ done: boolean }>
  setClipboardText(options: { text: string }): Promise<{ done: boolean }>
  restoreClipboardText(): Promise<{ done: boolean }>
  launchApp(options: { packageName: string }): Promise<{
    done: boolean
    packageName: string
    sensitiveTarget: boolean
    component?: string
  }>
  captureScreenshotImage(options: { grid?: boolean }): Promise<ScreenImageResult>
  consumeStopRequest(): Promise<{ requested: boolean }>
  setOverlayText(options: { text: string }): Promise<{ shown: boolean }>
}

const AgentAccessibility = registerPlugin<AgentAccessibilityPlugin>('AgentAccessibility')

export const automationAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AgentAccessibility')

const SENSITIVE_PREFIX = 'SENSITIVE｜'

const mapError = (error: unknown): never => {
  const message = error instanceof Error ? error.message : String(error)
  if (message.startsWith(SENSITIVE_PREFIX)) {
    throw new SensitiveBlockedError(message.slice(SENSITIVE_PREFIX.length))
  }
  throw error instanceof Error ? error : new Error(message)
}

const requireAutomation = () => {
  if (!automationAvailable()) {
    throw new Error('无障碍自动化仅在 Android App 中可用。')
  }
  const settings = useSettings.getState()
  if (!settings.systemAccessEnabled || !settings.systemAutomationEnabled) {
    throw new Error('用户尚未开启无障碍自动化，请到设置 → 设备与权限中开启。')
  }
}

export const getAutomationStatus = async (): Promise<AutomationStatus> => {
  if (!automationAvailable()) {
    return { enabled: false, packageName: '' }
  }
  return AgentAccessibility.getAutomationStatus()
}

export const openAccessibilitySettings = async (): Promise<void> => {
  if (!automationAvailable()) {
    throw new Error('无障碍自动化仅在 Android App 中可用。')
  }
  await AgentAccessibility.openAccessibilitySettings()
}

export const snapshotScreen = async (): Promise<ScreenSnapshot> => {
  requireAutomation()
  return AgentAccessibility.snapshotScreen().catch(mapError)
}

export const tapUiNode = async (index: number, expectedText?: string) => {
  requireAutomation()
  return AgentAccessibility.tapNode({ index, expectedText }).catch(mapError)
}

export const tapUiText = async (text: string) => {
  requireAutomation()
  return AgentAccessibility.tapText({ text }).catch(mapError)
}

export const inputUiText = async (index: number, text: string, expectedText?: string) => {
  requireAutomation()
  return AgentAccessibility.inputText({ index, text, expectedText }).catch(mapError)
}

export const scrollUiNode = async (index: number, forward: boolean, expectedText?: string) => {
  requireAutomation()
  return AgentAccessibility.scrollNode({ index, forward, expectedText }).catch(mapError)
}

export const captureScreenImage = async (grid = true): Promise<ScreenImageResult> => {
  requireAutomation()
  return AgentAccessibility.captureScreenshotImage({ grid }).catch(mapError)
}

const assertNormalized = (value: number, field: string) => {
  if (!Number.isFinite(value) || value < 0 || value > 1000) {
    throw new Error(
      `坐标越界：${field}=${value}，必须是 0..1000 的归一化坐标（看截图网格标签读数）。`
    )
  }
}

/** 按归一化坐标点击（无节点页面的兜底通道）：坐标必须来自最近一次 see_screen 的网格截图。 */
export const tapScreenCoordinates = async (x: number, y: number) => {
  requireAutomation()
  assertNormalized(x, 'x')
  assertNormalized(y, 'y')
  return AgentAccessibility.tapCoordinates({ x, y }).catch(mapError)
}

/** 按归一化坐标滑动（无节点页面滚动列表用）。 */
export const swipeScreenCoordinates = async (x1: number, y1: number, x2: number, y2: number) => {
  requireAutomation()
  assertNormalized(x1, 'x1')
  assertNormalized(y1, 'y1')
  assertNormalized(x2, 'x2')
  assertNormalized(y2, 'y2')
  return AgentAccessibility.swipeCoordinates({ x1, y1, x2, y2 }).catch(mapError)
}

/** 向当前已聚焦的输入框写文字（坐标点开输入框后的配套输入通道）。 */
export const inputFocusedText = async (text: string) => {
  requireAutomation()
  return AgentAccessibility.inputFocusedText({ text }).catch(mapError)
}

/** 把文本放入系统剪贴板（无节点页面中文输入：随后发 KEYCODE_PASTE 粘贴键）。 */
export const setClipboardText = async (text: string) => {
  requireAutomation()
  return AgentAccessibility.setClipboardText({ text }).catch(mapError)
}

/** 恢复 setClipboardText 之前保存的剪贴板内容。 */
export const restoreClipboardText = async () => {
  requireAutomation()
  return AgentAccessibility.restoreClipboardText().catch(mapError)
}

const SCREEN_DESCRIBE_PROMPT =
  '请详细描述这张手机截图：逐字列出所有可见文字与按钮，并说明它们在屏幕上的大致位置。截图上画有黄色坐标网格（横轴、纵轴标签均为 0..1000 的归一化坐标）：对每个关键可点击元素（会话行、输入框、按钮等），除了文字描述，还要给出它的中心点归一化坐标，格式 (x=123, y=456)。只描述截图里真实可见的内容，不要推测。如果画面涉及支付、转账、密码、验证码、银行卡号、余额等敏感信息，只说明界面类型与控件布局，不要复述金额、账号、验证码、手机号等具体数字。'

/**
 * 把当前屏幕截图交给识图模型识别：用设置里选的视觉档案（留空跟随当前档案）。
 * 未开启视觉识图或模型不支持图片时抛错，由工具层明确提示用户更换/开启，不自动降级本地 OCR。
 */
export const describeScreenImage = async (
  image: ScreenImageResult,
  signal: AbortSignal
): Promise<string> => {
  const settings = useSettings.getState()
  if (!settings.screenVisionEnabled) {
    throw new Error(
      '视觉识图已关闭：请在设置 → 设备与权限 → 无障碍自动化中开启「启用视觉识图」后再试。'
    )
  }
  return completeTextWithImage(
    '你是一个屏幕内容识别助手，只描述截图中真实可见的内容，不推测。',
    SCREEN_DESCRIBE_PROMPT,
    image.imageDataUrl,
    signal,
    'screen-vision',
    settings.screenVisionProfileId || undefined
  )
}

/** 悬浮步骤提示：尽力而为，服务未启用或系统拒绝时不阻断主操作。 */
export const setAutomationOverlay = async (text: string) => {
  if (!automationAvailable()) {
    return
  }
  try {
    await AgentAccessibility.setOverlayText({ text })
  } catch {
    // 悬浮窗不可用时操作本身照常进行，进度靠对话里的步骤标签
  }
}

/** 消费悬浮窗停止请求：用户点过停止且在 30 秒内才为 true；读取失败按未请求处理。 */
export const consumeStopRequest = async (): Promise<boolean> => {
  if (!automationAvailable()) {
    return false
  }
  try {
    const result = await AgentAccessibility.consumeStopRequest()
    return result.requested
  } catch {
    return false
  }
}

export const pressKey = async (key: string) => {
  requireAutomation()
  return AgentAccessibility.pressKey({ key }).catch(mapError)
}

export const launchApp = async (packageName: string) => {
  requireAutomation()
  const result = await AgentAccessibility.launchApp({ packageName }).catch(mapError)
  const foreground = async () => {
    await new Promise((resolve) => setTimeout(resolve, 900))
    const status = await AgentAccessibility.getAutomationStatus().catch(() => null)
    return status?.packageName ?? ''
  }
  let current = await foreground()
  // 部分 ROM（华为 EMUI）会拦截服务进程的后台启动：前台没切换且已开启并授权 Shizuku 命令时，用 am start 兜底。
  const settings = useSettings.getState()
  if (current !== packageName && settings.systemShellEnabled && result.component) {
    try {
      await execShellCommand(['am', 'start', '-n', result.component], 10_000)
    } catch {
      // 兜底失败按前台未切换如实返回，不做虚假成功
    }
    current = await foreground()
  }
  if (current === packageName) {
    return { ...result, foregroundOk: true }
  }
  return {
    ...result,
    foregroundOk: false,
    warning:
      `已发出打开 ${packageName} 的请求，但前台仍是 ${current || '未知应用'}：系统拦截了后台启动（华为等 ROM 常见），` +
      '或目标应用被应用锁/密码拦住。可开启系统命令用 am start 兜底；否则请让用户手动切换到目标应用后再继续，不要重试或猜测界面。',
  }
}
