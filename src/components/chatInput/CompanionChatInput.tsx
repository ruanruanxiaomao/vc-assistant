import { useIsMobile } from '../../app/viewport.js'
import { useChatStore, stopReply } from '../../services/chat/store.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import { useTranslate } from '../../i18n/index.js'
import { IconStopFill16 } from '../base/icons.js'
import { ClawdStatus } from '../base/ClawdStatus.js'
import { ChatInput } from './ChatInput.js'
import { McpButton } from './McpButton.js'
import styles from './CompanionChatInput.module.css'

export const CompanionChatInput = ({ sessionId }: { sessionId: string | null }) => {
  const isMobile = useIsMobile()
  const t = useTranslate()
  const streaming = useChatStore(
    (state) => sessionId !== null && Object.hasOwn(state.streaming, sessionId)
  )
  return (
    <div className={styles.companion}>
      <div className={styles.side}>
        {streaming && sessionId ? (
          <button
            type="button"
            className={styles.stopButton}
            aria-label={t('chatInputStopButtonTooltip')}
            title={t('chatInputStopButtonTooltip')}
            onClick={() => {
              stopReadAloud()
              stopReply(sessionId)
            }}
          >
            <IconStopFill16 />
          </button>
        ) : null}
        {/* 移动端页眉已满，MCP 入口放左侧纵向栏；桌面端在页眉与技能按钮并排。 */}
        {isMobile ? <McpButton compact /> : null}
        <ClawdStatus compact={isMobile} />
      </div>
      <div className={styles.composer}>
        <ChatInput sessionId={sessionId} />
      </div>
    </div>
  )
}
