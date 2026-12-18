import clsx from 'clsx'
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
import { SessionWorkspaceButton } from './SessionWorkspaceButton.js'
import { Button } from '../base/Button.js'
import { openGroupSettings } from '../sider/groupSettingsState.js'
import { MessageList } from '../messages/MessageList.js'
import { TodoPanel } from '../messages/TodoPanel.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './SessionView.module.css'

/** 会话页：标题栏（移动端为顶栏）+ 消息列表，输入框吸底 */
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
  const title = session.title || (session.ephemeral ? t('temporaryChat') : t('untitledChat'))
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
            <AutoReadToggle />
            <BrowserPaneToggle sessionId={session.id} />
            <SessionWorkspaceButton sessionId={session.id} />
            <SkillButton sessionId={session.id} />
            <McpButton />
            <ModelSelector compact />
            <VoiceCallButton label />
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
