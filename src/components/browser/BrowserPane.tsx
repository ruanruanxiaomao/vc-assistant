import clsx from 'clsx'
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { useSettings } from '../../services/settings.js'
import {
  actBrowserPane,
  addBrowserPaneStateListener,
  applyBrowserPaneState,
  closeBrowserPane,
  collapseBrowserPane,
  expandBrowserPane,
  hideBrowserPane,
  isBrowserPaneAvailable,
  navigateBrowserPane,
  openBrowserPane,
  openBrowserPaneExternal,
  getBrowserRememberPreference,
  registerBrowserPaneBounds,
  requestOpenBrowserPane,
  resolveBrowserLogin,
  revealBrowserPane,
  setBrowserPaneActiveSession,
  setBrowserPaneOwner,
  useBrowserPaneUi,
} from '../../services/web/browserPane.js'
import { useChatStore } from '../../services/chat/store.js'
import { copyText } from '../../utils/clipboard.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import {
  IconBrowseOutline16,
  IconCloseOutline16,
  IconCopyOutline16,
  IconRefreshOutline16,
  IconRightUpOutline14,
} from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import styles from './BrowserPane.module.css'

const PANE_WIDTH_KEY = 'vc-assistant:browser-pane-width'
const PANE_MIN_WIDTH = 320
const PANE_MAX_WIDTH = 680
const PANE_DEFAULT_WIDTH = 420

const clampPaneWidth = (value: number) => {
  const viewportMax =
    typeof window === 'undefined'
      ? PANE_MAX_WIDTH
      : Math.max(PANE_MIN_WIDTH, Math.min(PANE_MAX_WIDTH, window.innerWidth * 0.5))
  return Math.round(Math.min(viewportMax, Math.max(PANE_MIN_WIDTH, value)))
}

const readPaneWidth = () => {
  try {
    const stored = Number(localStorage.getItem(PANE_WIDTH_KEY))
    if (Number.isFinite(stored) && stored > 0) {
      return clampPaneWidth(stored)
    }
  } catch {
    // 本地存储不可用时使用默认宽度。
  }
  return clampPaneWidth(PANE_DEFAULT_WIDTH)
}

const savePaneWidth = (value: number) => {
  try {
    localStorage.setItem(PANE_WIDTH_KEY, String(clampPaneWidth(value)))
  } catch {
    // 宽度保存失败不影响当前会话。
  }
}

const compactAddress = (value: string) => {
  try {
    const parsed = new URL(value)
    const path = parsed.pathname === '/' ? '' : parsed.pathname
    return `${parsed.hostname}${path}`.slice(0, 96)
  } catch {
    return value
  }
}

const Chevron = ({ direction }: { direction: 'left' | 'right' }) => (
  <svg width={16} height={16} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path
      d={direction === 'left' ? 'M10 2.5 4.5 8l5.5 5.5' : 'M6 2.5 11.5 8 6 13.5'}
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

const PanelRightIcon = () => (
  <svg width={16} height={16} viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" strokeWidth="1.5" />
    <path d="M10 2.5v11" stroke="currentColor" strokeWidth="1.5" />
  </svg>
)

/** 顶栏手动开关：未打开时打开右栏；展开时收起为窄轨（保留页面）；收起时展开。 */
export const BrowserPaneToggle = ({
  compact = false,
  sessionId = null,
}: {
  compact?: boolean
  sessionId?: string | null
}) => {
  const enabled = useSettings((state) => state.browserControlEnabled)
  const open = useBrowserPaneUi((state) => state.open)
  const collapsed = useBrowserPaneUi((state) => state.collapsed)
  // 非 Android 网页预览没有原生浮层，不显示空壳入口。
  if (!enabled || !isBrowserPaneAvailable()) {
    return null
  }
  const expanded = open && !collapsed
  const toggle = () => {
    if (!open) {
      requestOpenBrowserPane(sessionId)
    } else if (collapsed) {
      if (sessionId) {
        setBrowserPaneOwner(sessionId)
      }
      expandBrowserPane()
    } else {
      collapseBrowserPane()
    }
  }
  const label = `内置浏览器 · ${!open ? '关' : collapsed ? '已收起' : '开'}`
  return compact ? (
    <IconButton
      size="m"
      tooltip={label}
      tone={expanded ? 'primary' : 'tertiary'}
      icon={<IconBrowseOutline16 />}
      aria-label={label}
      aria-pressed={expanded}
      onClick={toggle}
    />
  ) : (
    <Button
      variant={expanded ? 'primary' : 'outlined'}
      size="s"
      aria-pressed={expanded}
      aria-label={label}
      onClick={toggle}
    >
      <IconBrowseOutline16 />
      浏览器
    </Button>
  )
}

const normalizeUrlInput = (value: string) => {
  const trimmed = value.trim()
  if (!trimmed) {
    return ''
  }
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

/**
 * 右侧栏内置浏览器：紧凑单行工具栏与占位区在 React 里，原生 WebView 浮层只覆盖占位区。
 * 桌面/横屏可拖动左缘调宽；窄屏展开时保留 AI 步骤条与一键返回对话。
 */
export const BrowserPane = () => {
  const open = useBrowserPaneUi((state) => state.open)
  const collapsed = useBrowserPaneUi((state) => state.collapsed)
  const ownerSessionId = useBrowserPaneUi((state) => state.ownerSessionId)
  const aiBusyLabel = useBrowserPaneUi((state) => state.aiBusyLabel)
  const activeId = useChatStore((state) => state.activeId)
  const url = useBrowserPaneUi((state) => state.url)
  const title = useBrowserPaneUi((state) => state.title)
  const loading = useBrowserPaneUi((state) => state.loading)
  const canGoBack = useBrowserPaneUi((state) => state.canGoBack)
  const canGoForward = useBrowserPaneUi((state) => state.canGoForward)
  const pendingLogin = useBrowserPaneUi((state) => state.pendingLogin)
  const message = useBrowserPaneUi((state) => state.message)
  const browserControlEnabled = useSettings((state) => state.browserControlEnabled)
  const siderCollapsed = useSettings((state) => state.siderCollapsed)
  const paneRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const addressInputRef = useRef<HTMLInputElement>(null)
  const dragRef = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null)
  const [width, setWidth] = useState(readPaneWidth)
  const widthRef = useRef(width)
  widthRef.current = width
  const [resizing, setResizing] = useState(false)
  const [address, setAddress] = useState('')
  const [editingAddress, setEditingAddress] = useState(false)
  const [rememberLogin, setRememberLogin] = useState(true)
  const available = isBrowserPaneAvailable()
  const displayAddress = title.trim() || (url ? compactAddress(url) : '')

  // 登录横幅出现时，勾选状态默认恢复该站点上次的选择（没选过默认记住）。
  useEffect(() => {
    if (pendingLogin) {
      setRememberLogin(getBrowserRememberPreference(pendingLogin.host))
    }
  }, [pendingLogin])

  // 用户关掉浏览器操控开关或插件不可用时，立刻关闭右栏并卸载原生页面。
  useEffect(() => {
    if ((!browserControlEnabled || !available) && open) {
      void closeBrowserPane()
    }
  }, [browserControlEnabled, available, open])

  // 会话归属：切到别的会话就自动收起（页面保留但不显示），回到原会话窄轨恢复。
  // 没有归属（旧状态/手动打开）时认当前会话为主人，不强制收起。
  useEffect(() => {
    if (!open) {
      return
    }
    if (!ownerSessionId && activeId) {
      setBrowserPaneOwner(activeId)
      return
    }
    if (ownerSessionId && activeId !== ownerSessionId && !collapsed) {
      collapseBrowserPane()
    }
  }, [open, ownerSessionId, activeId, collapsed])

  // 收起时隐藏原生浮层（页面不卸载），展开时重新显示到占位区。
  useEffect(() => {
    if (collapsed) {
      void hideBrowserPane()
    }
  }, [collapsed])

  useEffect(() => {
    if (!editingAddress) {
      setAddress(url)
    }
  }, [url, editingAddress])

  useEffect(() => {
    setBrowserPaneActiveSession(activeId)
  }, [activeId])
  useEffect(() => () => setBrowserPaneActiveSession(null), [])

  // 订阅原生页面状态（地址/标题/加载/报错）；重新显示由下方占位区测量后的 reveal 负责。
  useEffect(() => {
    let cancelled = false
    let removeListener: (() => void) | null = null
    void addBrowserPaneStateListener((state) => applyBrowserPaneState(state)).then((handle) => {
      if (cancelled) {
        void handle?.remove()
        return
      }
      removeListener = () => void handle?.remove()
    })
    return () => {
      cancelled = true
      removeListener?.()
      void hideBrowserPane()
    }
  }, [])

  // 占位区尺寸或位置变化时同步给原生浮层：只观察自身/父容器尺寸与过渡结束，避免全树 MutationObserver 拖慢流式打字。
  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport || !available || !open || collapsed) {
      return
    }
    let frame = 0
    const measure = () => {
      frame = 0
      const rect = viewport.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        registerBrowserPaneBounds({
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        })
      }
    }
    const schedule = () => {
      if (frame) {
        return
      }
      frame = requestAnimationFrame(measure)
    }
    measure()
    const resizeObserver = new ResizeObserver(schedule)
    resizeObserver.observe(viewport)
    if (paneRef.current) {
      resizeObserver.observe(paneRef.current)
      if (paneRef.current.parentElement) {
        resizeObserver.observe(paneRef.current.parentElement)
      }
    }
    const onTransitionEnd = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('button, a')) {
        return
      }
      schedule()
    }
    window.addEventListener('resize', schedule)
    window.visualViewport?.addEventListener('resize', schedule)
    document.addEventListener('transitionend', onTransitionEnd, true)
    return () => {
      if (frame) {
        cancelAnimationFrame(frame)
      }
      resizeObserver.disconnect()
      window.removeEventListener('resize', schedule)
      window.visualViewport?.removeEventListener('resize', schedule)
      document.removeEventListener('transitionend', onTransitionEnd, true)
    }
  }, [available, open, collapsed, width, pendingLogin, message, siderCollapsed])

  // 从收起展开/切回所属会话时，把保留中的原生页面显示回占位区（不重载）。
  useEffect(() => {
    if (open && !collapsed) {
      void revealBrowserPane()
    }
  }, [open, collapsed, activeId])

  // 窗口宽度变化时夹紧面板宽度，避免把聊天区挤没。
  useEffect(() => {
    const onResize = () => {
      const next = clampPaneWidth(widthRef.current)
      if (next !== widthRef.current) {
        widthRef.current = next
        setWidth(next)
      }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // 拖动过程中恢复页面光标/选择；组件卸载也不会把样式留在 body 上。
  useEffect(
    () => () => {
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    },
    []
  )

  if (!available || !open) {
    return null
  }

  // 收起态只剩右侧窄轨；且仅在所属会话里显示，别的会话连窄轨都没有（页面仍保留在原生层）。
  if (collapsed) {
    if (ownerSessionId && activeId !== ownerSessionId) {
      return null
    }
    return (
      <button
        type="button"
        className={styles.rail}
        data-open={url ? 'true' : undefined}
        aria-label="展开内置浏览器"
        title="展开内置浏览器"
        onClick={() => expandBrowserPane()}
      >
        <Chevron direction="left" />
        <span className={styles.railText}>浏览器{url ? ' · 已打开页面' : ''}</span>
      </button>
    )
  }

  const run = (action: () => Promise<unknown>) => async () => {
    try {
      await action()
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
    }
  }

  const submitAddress = () => {
    const target = normalizeUrlInput(address)
    setEditingAddress(false)
    if (!target) {
      return
    }
    void run(async () => {
      if (useBrowserPaneUi.getState().url) {
        await navigateBrowserPane(target)
      } else {
        await openBrowserPane(target, activeId)
      }
    })()
  }

  const copyLink = async () => {
    if (!url) {
      return
    }
    if (await copyText(url)) {
      showToast('已复制链接')
    } else {
      showToast('复制失败，请长按地址栏复制')
    }
  }

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pane = paneRef.current
    if (!pane || event.button !== 0 || window.innerWidth < 1024) {
      return
    }
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: pane.getBoundingClientRect().width,
    }
    setResizing(true)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  const moveResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) {
      return
    }
    const next = clampPaneWidth(drag.startWidth + drag.startX - event.clientX)
    widthRef.current = next
    setWidth(next)
  }

  const endResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) {
      return
    }
    dragRef.current = null
    setResizing(false)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    savePaneWidth(widthRef.current)
  }

  const resizeByKey = (value: number) => {
    const next = clampPaneWidth(value)
    if (next === widthRef.current) {
      return
    }
    widthRef.current = next
    setWidth(next)
    savePaneWidth(next)
  }

  const onResizeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 48 : 24
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      resizeByKey(widthRef.current + step)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      resizeByKey(widthRef.current - step)
    } else if (event.key === 'Home') {
      event.preventDefault()
      resizeByKey(PANE_MIN_WIDTH)
    } else if (event.key === 'End') {
      event.preventDefault()
      resizeByKey(PANE_MAX_WIDTH)
    }
  }

  const maxWidth = clampPaneWidth(PANE_MAX_WIDTH)

  return (
    <section
      ref={paneRef}
      className={clsx(styles.panel, aiBusyLabel && styles.aiActive)}
      style={{ '--pane-width': `${width}px` } as CSSProperties}
      data-resizing={resizing ? 'true' : undefined}
      aria-label="内置浏览器"
    >
      <div
        className={styles.resizeHandle}
        role="separator"
        aria-orientation="vertical"
        aria-label="调整内置浏览器宽度"
        aria-valuemin={PANE_MIN_WIDTH}
        aria-valuemax={maxWidth}
        aria-valuenow={Math.round(width)}
        aria-valuetext={`${Math.round(width)} 像素`}
        tabIndex={0}
        title="拖动调整宽度"
        onPointerDown={startResize}
        onPointerMove={moveResize}
        onPointerUp={endResize}
        onPointerCancel={endResize}
        onKeyDown={onResizeKeyDown}
      />

      <div className={styles.mobileAiBar}>
        <span className={styles.mobileDot} data-busy={aiBusyLabel ? 'true' : undefined} />
        <span className={styles.mobileAiText}>
          {aiBusyLabel ? `AI 正在${aiBusyLabel}` : title || '内置浏览器'}
        </span>
        <button type="button" className={styles.backToChat} onClick={() => collapseBrowserPane()}>
          <Chevron direction="left" />
          <span>返回对话</span>
        </button>
      </div>

      <header className={styles.header}>
        <div className={styles.navGroup}>
          <IconButton
            size="s"
            icon={<Chevron direction="left" />}
            tooltip="后退"
            disabled={!canGoBack}
            onClick={run(() => actBrowserPane({ action: 'back' }))}
          />
          <IconButton
            size="s"
            icon={<Chevron direction="right" />}
            tooltip="前进"
            disabled={!canGoForward}
            onClick={run(() => actBrowserPane({ action: 'forward' }))}
          />
          <IconButton
            size="s"
            icon={<IconRefreshOutline16 />}
            tooltip="重新加载"
            disabled={!url}
            onClick={run(() => actBrowserPane({ action: 'reload' }))}
          />
        </div>

        <input
          ref={addressInputRef}
          className={styles.address}
          value={editingAddress ? address : displayAddress}
          placeholder="输入网址，回车打开"
          aria-label="网址或页面标题"
          title={url || '输入网址'}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onFocus={() => {
            setEditingAddress(true)
            setAddress(url)
            requestAnimationFrame(() => addressInputRef.current?.select())
          }}
          onBlur={() => setEditingAddress(false)}
          onChange={(event) => setAddress(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              submitAddress()
              event.currentTarget.blur()
            } else if (event.key === 'Escape') {
              setAddress(url)
              setEditingAddress(false)
              event.currentTarget.blur()
            }
          }}
        />

        <div className={styles.actions}>
          {aiBusyLabel ? (
            <span
              className={styles.aiStatus}
              role="status"
              aria-label={`AI 正在${aiBusyLabel}`}
              title={`AI 正在${aiBusyLabel}`}
            >
              <span className={styles.aiDot} />
            </span>
          ) : null}
          <span className={styles.copyButton}>
            <IconButton
              size="s"
              icon={<IconCopyOutline16 />}
              tooltip="复制链接"
              disabled={!url}
              onClick={() => void copyLink()}
            />
          </span>
          <IconButton
            size="s"
            icon={<IconRightUpOutline14 />}
            tooltip="用系统浏览器打开"
            disabled={!url}
            onClick={run(() => openBrowserPaneExternal(url))}
          />
          <IconButton
            size="s"
            icon={<PanelRightIcon />}
            tooltip="收起（保留页面）"
            aria-label="收起浏览器面板"
            onClick={() => collapseBrowserPane()}
          />
          <IconButton
            size="s"
            icon={<IconCloseOutline16 />}
            tooltip="关闭页面"
            aria-label="关闭浏览器页面"
            onClick={() => void closeBrowserPane()}
          />
        </div>

        {loading ? <span className={styles.loadingLine} aria-hidden="true" /> : null}
      </header>

      {pendingLogin ? (
        <div className={styles.loginBanner} role="alert">
          <div className={styles.loginText}>
            <strong>需要你在这个页面登录</strong>
            <span>
              请在下方页面里自行登录（密码和验证码只输入给网站，AI 看不到），完成后点继续。
            </span>
          </div>
          <label className={styles.loginRemember}>
            <input
              type="checkbox"
              checked={rememberLogin}
              onChange={(event) => setRememberLogin(event.target.checked)}
            />
            记住登录态
          </label>
          {!rememberLogin ? (
            <small className={styles.loginNote}>不记住时，会在关闭浏览器后清除本站登录状态。</small>
          ) : null}
          <div className={styles.loginActions}>
            <Button
              variant="primary"
              size="s"
              onClick={() => resolveBrowserLogin(rememberLogin, false)}
            >
              登录完成，继续
            </Button>
            <Button
              variant="outlined"
              size="s"
              onClick={() => resolveBrowserLogin(rememberLogin, true)}
            >
              取消
            </Button>
          </div>
        </div>
      ) : null}

      {message ? (
        <div className={styles.message} role="alert">
          {message}
        </div>
      ) : null}

      <div ref={viewportRef} className={styles.viewport}>
        {!url ? (
          <div className={styles.fallback}>
            <span className={styles.fallbackMark}>
              <IconBrowseOutline16 />
            </span>
            <span>输入网址，或让 AI 打开一个页面。</span>
          </div>
        ) : null}
      </div>
    </section>
  )
}
