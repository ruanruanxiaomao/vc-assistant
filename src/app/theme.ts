import { useSyncExternalStore } from 'react'
import { useSettings, type FontSize, type ThemePreference } from '../services/settings.js'

export type Theme = 'light' | 'dark'

const query = window.matchMedia('(prefers-color-scheme: dark)')

const subscribeOsTheme = (listener: () => void) => {
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

const getOsTheme = (): Theme => (query.matches ? 'dark' : 'light')

const resolveTheme = (preference: ThemePreference, osTheme: Theme): Theme =>
  preference === 'system' ? osTheme : preference

/** 当前实际生效的深浅色：手动选择优先，「跟随系统」时取系统设置 */
export const useTheme = (): Theme => {
  const preference = useSettings((state) => state.themePreference)
  const osTheme = useSyncExternalStore(subscribeOsTheme, getOsTheme)
  return resolveTheme(preference, osTheme)
}

const syncPageBackground = () => {
  const backgroundColor = getComputedStyle(document.body).backgroundColor
  document.documentElement.style.backgroundColor = backgroundColor
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', backgroundColor)
}

let lastPointer: { x: number; y: number } | null = null
window.addEventListener(
  'pointerdown',
  (event) => {
    lastPointer = { x: event.clientX, y: event.clientY }
  },
  { capture: true, passive: true }
)

/** 同步页面主题、根画布背景和支持 theme-color 的浏览器栏。 */
const commitTheme = (theme: Theme) => {
  const body = document.body
  body.classList.toggle('dark', theme === 'dark')
  body.classList.toggle('light', theme === 'light')
  body.setAttribute('data-theme', theme)
  if (theme === 'dark') {
    body.setAttribute('data-ds-dark-theme', 'dark')
  } else {
    body.removeAttribute('data-ds-dark-theme')
  }
  document.documentElement.style.colorScheme = theme === 'dark' ? 'dark' : 'light'
  // 首次背景色同步在样式表加载完成后执行，适配 WebKit 的 defer 脚本执行顺序。
  if (document.readyState === 'complete') {
    syncPageBackground()
  }
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => unknown
}

let appliedTheme: Theme | null = null

/** 已有主题发生变化时，以最后触点为中心做一次柔和的墨色晕染；不支持则直接切换。 */
const applyTheme = (theme: Theme) => {
  const startViewTransition = (document as ViewTransitionDocument).startViewTransition
  // Android WebView 与长对话场景下全屏裁切动画重绘成本过高，直接瞬切。
  const animate =
    appliedTheme !== null &&
    typeof startViewTransition === 'function' &&
    document.documentElement.dataset.platform !== 'android' &&
    document.querySelectorAll('[data-message-id]').length <= 30 &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!animate) {
    commitTheme(theme)
    return
  }
  const origin = lastPointer ?? {
    x: window.innerWidth / 2,
    y: window.innerHeight / 2,
  }
  document.documentElement.style.setProperty('--theme-origin-x', `${origin.x}px`)
  document.documentElement.style.setProperty('--theme-origin-y', `${origin.y}px`)
  startViewTransition.call(document, () => commitTheme(theme))
}

const syncTheme = () => {
  const theme = resolveTheme(useSettings.getState().themePreference, getOsTheme())
  if (theme !== appliedTheme) {
    applyTheme(theme)
    appliedTheme = theme
  }
}

const syncFontSize = (fontSize: FontSize) => {
  document.body.dataset.fontSize = fontSize
}

const syncPreferences = () => {
  syncTheme()
  syncFontSize(useSettings.getState().fontSize)
}

/** 首屏渲染前同步主题与字号，之后随设置和系统深浅色变化更新。 */
export const setupTheme = () => {
  syncPreferences()
  if (document.readyState !== 'complete') {
    window.addEventListener('load', syncPageBackground, { once: true })
  }
  query.addEventListener('change', syncTheme)
  useSettings.subscribe(syncPreferences)
}
