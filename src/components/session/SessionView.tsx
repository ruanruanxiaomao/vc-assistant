import clsx from 'clsx'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import type { Session } from '../../services/chat/types.js'
import { CompanionChatInput } from '../chatInput/CompanionChatInput.js'
import { ModelSelector } from '../chatInput/ModelSelector.js'
import { SkillButton } from '../chatInput/SkillButton.js'
import { McpButton } from '../chatInput/McpButton.js'
import { VoiceCallButton } from '../voiceCall/VoiceCallButton.js'
import { AutoReadToggle } from './AutoReadToggle.js'
import { BrowserPaneToggle } from '../browser/BrowserPane.js'
import { useBrowserPaneUi } from '../../services/web/browserPane.js'
import { SessionWorkspaceButton } from './SessionWorkspaceButton.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { IconEllipsisOutline16 } from '../base/icons.js'
import { useAnchoredPosition, useDismiss } from '../base/anchored.js'
import { pauseBrowserOverlay } from '../../services/web/browserPane.js'
import menuStyles from '../base/Menu.module.css'
import { openGroupSettings } from '../sider/groupSettingsState.js'
import { useSettings } from '../../services/settings.js'
import { useSkillSelection } from '../chatInput/skillSelection.js'
import { MessageList } from '../messages/MessageList.js'
import { TodoPanel } from '../messages/TodoPanel.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './SessionView.module.css'

/** 会话页：标题栏（移动端为顶栏）+ 消息列表，输入框吸底 */
/** 顶栏信息减负：将朗读开关、技能与 MCP 入口收纳进轻量菜单，子组件保持挂载以便其 Modal 独立显示。 */
const SessionMoreMenu = ({ sessionId }: { sessionId: string }) => {
  const [open, setOpen] = useState(false)
  const { anchorRef, floatingRef, position } = useAnchoredPosition<HTMLSpanElement, HTMLDivElement>(
    open,
    { align: 'end', offset: 6 }
  )
  useDismiss(open, [anchorRef, floatingRef], () => setOpen(false))
  useEffect(() => (open ? pauseBrowserOverlay() : undefined), [open])

  const autoRead = useSettings((state) => state.autoReadAloud)
  const mcpEnabled = useSettings((state) => state.mcpEnabled)
  const mcpServers = useSettings((state) => state.mcpServers)
  const selectedSkills = useSkillSelection((state) => state.selected[sessionId])
  const skillCount = selectedSkills?.length ?? 0
  const mcpCount = mcpEnabled ? mcpServers.filter((server) => server.enabled).length : 0
  const summary = [
    autoRead ? '朗读开启' : '',
    skillCount ? `已启用 ${skillCount} 个技能` : '',
    mcpCount ? `已启用 ${mcpCount} 个 MCP` : '',
  ]
    .filter(Boolean)
    .join('、')

  return (
    <>
      <span ref={anchorRef} className={menuStyles.anchor}>
        <IconButton
          size="m"
          tone={open ? 'primary' : 'tertiary'}
          tooltip={summary ? `会话设置与工具 · ${summary}` : '会话设置与工具'}
          icon={
            <span className={styles.moreButtonWrap}>
              <IconEllipsisOutline16 />
              {summary ? <span className={styles.moreDot} aria-hidden="true" /> : null}
            </span>
          }
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        />
      </span>
      {createPortal(
        <div
          ref={floatingRef}
          className={clsx(menuStyles.menu, styles.moreMenu)}
          style={{ ...(position ?? undefined), display: open ? undefined : 'none' }}
          role="menu"
          aria-label="会话设置与工具"
          aria-hidden={!open}
        >
          <div className={styles.moreMenuItem}>
            <AutoReadToggle compact={false} />
          </div>
          <div className={styles.moreMenuItem} onClick={() => setOpen(false)}>
            <SkillButton compact={false} sessionId={sessionId} />
          </div>
          <div className={styles.moreMenuItem} onClick={() => setOpen(false)}>
            <McpButton compact={false} />
          </div>
        </div>,
        document.body
      )}
    </>
  )
}

export const SessionView = ({
  session,
  streaming,
  siderCollapsed,
}: {
  session: Session
  streaming: boolean
  siderCollapsed: boolean
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const browserPaneExpanded = useBrowserPaneUi((state) => state.open && !state.collapsed)
  const [narrowHeader, setNarrowHeader] = useState(
    () => window.matchMedia('(max-width: 1280px)').matches
  )
  useEffect(() => {
    const query = window.matchMedia('(max-width: 1280px)')
    const onChange = () => setNarrowHeader(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  const title = session.title || (session.ephemeral ? t('temporaryChat') : t('untitledChat'))
  // 浏览器展开或窗口变窄时顶栏只留图标，避免标题被 7 个文字控件挤没。
  const compactHeader = browserPaneExpanded || narrowHeader
  return (
    <div className={clsx(styles.view, session.group && styles.groupView)}>
      {isMobile ? (
        <MobileHeader sessionId={session.id} />
      ) : (
        <div className={styles.header}>
          <div className={clsx(styles.title, siderCollapsed && styles.withCollapsedSider)}>
            {title}
          </div>
          <div className={styles.headerActions}>
            <BrowserPaneToggle compact={compactHeader} sessionId={session.id} />
            <SessionWorkspaceButton compact={compactHeader} sessionId={session.id} />
            <ModelSelector compact />
            <VoiceCallButton label={!compactHeader} size="m" />
            <SessionMoreMenu sessionId={session.id} />
          </div>
        </div>
      )}
      {session.ephemeral ? (
        <div className={styles.groupBar}>
          <span className={styles.groupBadge}>{t('temporaryChat')}</span>
          <span className={styles.groupInfo}>{t('temporaryChatHint')}</span>
        </div>
      ) : session.group ? (
        <div className={styles.groupBar}>
          <span className={styles.groupBadge}>群聊</span>
          <span className={styles.groupInfo}>
            {session.group.participants.length} 位成员 · 轮流发言
          </span>
          <Button
            variant="outlined"
            size="s"
            onClick={() => openGroupSettings({ kind: 'edit', sessionId: session.id })}
          >
            群聊设置
          </Button>
        </div>
      ) : null}
      <TodoPanel session={session} />
      <MessageList
        session={session}
        streaming={streaming}
        footer={
          <div className={styles.inputContainer}>
            <CompanionChatInput sessionId={session.id} />
            <div className={styles.caveat}>{t('contentCaveat')}</div>
          </div>
        }
      />
    </div>
  )
}
