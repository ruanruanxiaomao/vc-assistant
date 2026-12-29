import { memo, useEffect, useState } from 'react'
import { IconEllipsisOutline16, IconMenuOutline20, NewChatIcon } from '../base/icons.js'
import { VoiceCallButton } from '../voiceCall/VoiceCallButton.js'
import { useTranslate } from '../../i18n/index.js'
import { newChat } from '../../services/chat/store.js'
import { IconButton } from '../base/IconButton.js'
import { openMobileSider } from '../sider/mobileSiderState.js'
import { ModelSelector } from '../chatInput/ModelSelector.js'
import { SkillButton } from '../chatInput/SkillButton.js'
import { McpButton } from '../chatInput/McpButton.js'
import { AutoReadToggle } from './AutoReadToggle.js'
import { BrowserPaneToggle } from '../browser/BrowserPane.js'
import { SessionWorkspaceButton } from './SessionWorkspaceButton.js'
import { pauseBrowserOverlay } from '../../services/web/browserPane.js'
import styles from './MobileHeader.module.css'

/** 移动端顶栏：左侧菜单，中间模型切换，右侧新对话与折叠的更多功能。 */
export const MobileHeader = memo(function MobileHeader({
  sessionId,
}: {
  sessionId: string | null
}) {
  const t = useTranslate()
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    setMenuOpen(false)
  }, [sessionId])

  useEffect(() => {
    if (!menuOpen) {
      return
    }
    return pauseBrowserOverlay()
  }, [menuOpen])

  return (
    <div className={styles.header}>
      <IconButton
        size="xl"
        tone="primary"
        icon={<IconMenuOutline20 />}
        aria-label={t('expandSiderbarButton')}
        onClick={openMobileSider}
      />
      <div className={styles.model}>
        <ModelSelector compact />
      </div>
      <div className={styles.actions}>
        <IconButton
          size="xl"
          tone="primary"
          icon={<NewChatIcon size={20} />}
          aria-label={t('newChat')}
          onClick={newChat}
        />
        <div className={styles.menuWrap}>
          <IconButton
            size="xl"
            tone={menuOpen ? 'primary' : 'tertiary'}
            icon={<IconEllipsisOutline16 />}
            aria-label="更多功能"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          />
          {menuOpen ? (
            <div className={styles.menuScrim} onClick={() => setMenuOpen(false)} />
          ) : null}
          <div
            className={styles.menuPanel}
            role="menu"
            aria-label="更多功能"
            hidden={!menuOpen}
            onClick={() => setMenuOpen(false)}
          >
            <AutoReadToggle />
            <BrowserPaneToggle sessionId={sessionId} />
            <SessionWorkspaceButton sessionId={sessionId} />
            <SkillButton sessionId={sessionId} />
            <McpButton />
            <VoiceCallButton label />
          </div>
        </div>
      </div>
    </div>
  )
})
