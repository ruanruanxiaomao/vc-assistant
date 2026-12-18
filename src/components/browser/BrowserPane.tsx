import { useEffect, useRef, useState } from 'react'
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
  getBrowserRememberPreference,
  registerBrowserPaneBounds,
  requestOpenBrowserPane,
  resolveBrowserLogin,
  revealBrowserPane,
  setBrowserPaneOwner,
  useBrowserPaneUi,
} from '../../services/web/browserPane.js'
import { useChatStore } from '../../services/chat/store.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import {
  IconBrowseOutline16,
  IconCloseOutline16,
  IconRefreshOutline16,
} from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import styles from './BrowserPane.module.css'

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
  if (!enabled) {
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
      size="xl"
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
 * 右侧栏内置浏览器：工具栏与占位区在 React 里，原生 WebView 浮层只覆盖占位区。
 * AI 调用 browser_open 后这里展开；浏览本身（滚动、点链接、填表）都在原生页内完成。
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
  const paneRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const [address, setAddress] = useState('')
  const [editingAddress, setEditingAddress] = useState(false)
  const [rememberLogin, setRememberLogin] = useState(true)

  // 登录横幅出现时，勾选状态默认恢复该站点上次的选择（没选过默认记住）。
  useEffect(() => {
    if (pendingLogin) {
      setRememberLogin(getBrowserRememberPreference(pendingLogin.host))
    }
  }, [pendingLogin])
  const available = isBrowserPaneAvailable()

  // 用户关掉浏览器操控开关时，立刻关闭右栏并卸载原生页面。
  useEffect(() => {
    if (!browserControlEnabled && open) {
      void closeBrowserPane()
    }
  }, [browserControlEnabled, open])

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

  // 订阅原生页面状态（地址/标题/加载/报错），并在重新挂载时把浮层显示回占位区。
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
    void revealBrowserPane()
    return () => {
      cancelled = true
      removeListener?.()
      void hideBrowserPane()
    }
  }, [])

  // 占位区尺寸/位置变化时同步给原生浮层（窗口缩放、侧栏收起、手机旋转都会触发）。
  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport || !available) {
      return
    }
    const syncBounds = () => {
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
    syncBounds()
    const observer = new ResizeObserver(syncBounds)
    observer.observe(viewport)
    window.addEventListener('resize', syncBounds)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', syncBounds)
    }
  }, [available, open, collapsed])

  // 从收起展开回右栏时把保留中的原生页面显示回占位区（不重载）。
  useEffect(() => {
    if (open && !collapsed) {
      void revealBrowserPane()
    }
  }, [open, collapsed])

  if (!open) {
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

  return (
    <section
      ref={paneRef}
      className={`${styles.panel} ${aiBusyLabel ? styles.aiActive : ''}`}
      aria-label="内置浏览器"
    >
      <header className={styles.header}>
        <span className={styles.headingIcon}>
          <IconBrowseOutline16 />
        </span>
        <span className={styles.title}>{title || '内置浏览器'}</span>
        {aiBusyLabel ? (
          <span className={styles.aiPill} role="status">
            <span className={styles.aiDot} />
            AI 操作中 · {aiBusyLabel}
          </span>
        ) : null}
        <IconButton
          icon={<PanelRightIcon />}
          tooltip="收起（保留页面）"
          aria-label="收起浏览器面板"
          onClick={() => collapseBrowserPane()}
        />
        <IconButton
          icon={<IconCloseOutline16 />}
          tooltip="关闭页面"
          aria-label="关闭浏览器页面"
          onClick={() => void closeBrowserPane()}
        />
      </header>

      <div className={styles.toolbar}>
        <IconButton
          icon={<Chevron direction="left" />}
          tooltip="后退"
          disabled={!canGoBack}
          onClick={run(() => actBrowserPane({ action: 'back' }))}
        />
        <IconButton
          icon={<Chevron direction="right" />}
          tooltip="前进"
          disabled={!canGoForward}
          onClick={run(() => actBrowserPane({ action: 'forward' }))}
        />
        <IconButton
          icon={<IconRefreshOutline16 />}
          tooltip="重新加载"
          disabled={!url}
          onClick={run(() => actBrowserPane({ action: 'reload' }))}
        />
        <input
          className={styles.address}
          value={address}
          disabled={!available}
          placeholder="输入网址后回车"
          aria-label="网址"
          onFocus={() => setEditingAddress(true)}
          onBlur={() => setEditingAddress(false)}
          onChange={(event) => setAddress(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              submitAddress()
            }
          }}
        />
        {loading ? <span className={styles.loading}>加载中…</span> : null}
      </div>

      {pendingLogin ? (
        <div className={styles.loginBanner} role="alert">
          <div className={styles.loginText}>
            <strong>需要你先登录</strong>
            <span>
              请在下方页面里完成登录（密码和验证码由你自己输入，AI 看不到），再点继续。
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
        {!available ? (
          <div className={styles.fallback}>
            内置浏览器仅在 Android App 中可用。
            <br />
            网页预览模式请让 AI 使用 read_url 读取公开页面。
          </div>
        ) : !url ? (
          <div className={styles.fallback}>在上方输入网址打开页面，或让 AI 调用 browser_open 打开。</div>
        ) : null}
      </div>

      <footer className={styles.footer}>
        收起只缩回右侧（页面保留），点 × 才是关闭并卸载。AI 按结构化快照操作本页（引用
        @eN），看不到 Cookie；密码与验证码请自己在页内输入。
      </footer>
    </section>
  )
}
