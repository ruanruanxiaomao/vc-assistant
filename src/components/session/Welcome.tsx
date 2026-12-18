import { useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { CompanionChatInput } from '../chatInput/CompanionChatInput.js'
import { IconClawdAnimated64 } from '../base/icons.js'
import { VoiceCallButton } from '../voiceCall/VoiceCallButton.js'
import { ModelSelector } from '../chatInput/ModelSelector.js'
import { SkillButton } from '../chatInput/SkillButton.js'
import { McpButton } from '../chatInput/McpButton.js'
import { MobileHeader } from './MobileHeader.js'
import { AutoReadToggle } from './AutoReadToggle.js'
import { SessionWorkspaceButton } from './SessionWorkspaceButton.js'
import { useClawd } from '../base/clawdState.js'
import styles from './Welcome.module.css'

const clawdMessages = ['Clawd 随时待命 ✨', '今天也一起高效完成吧', '需要我帮你写点东西吗？']

/** 新对话：品牌欢迎区与输入框。 */
export const Welcome = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const [messageIndex, setMessageIndex] = useState(0)
  const [jumping, setJumping] = useState(false)
  const clawdMode = useClawd((state) => state.mode)

  const interactWithClawd = () => {
    setMessageIndex((index) => (index + 1) % clawdMessages.length)
    setJumping(false)
    requestAnimationFrame(() => setJumping(true))
    window.setTimeout(() => setJumping(false), 700)
  }

  return (
    <div className={styles.container}>
      {isMobile ? <MobileHeader sessionId={null} /> : null}
      {!isMobile ? (
        <div className={styles.topbar}>
          <span className={styles.topbarTitle}>新对话</span>
          <div className={styles.modelTopbar}>
            <ModelSelector compact />
          </div>
          <div className={styles.topbarActions}>
            <AutoReadToggle />
            <SessionWorkspaceButton sessionId={null} />
            <SkillButton sessionId={null} />
            <McpButton />
            <VoiceCallButton label />
          </div>
        </div>
      ) : null}
      <div className={styles.welcome}>
        <div className={styles.hero}>
          <div className={styles.mascotBubble}>{clawdMessages[messageIndex]}</div>
          <button
            type="button"
            className={styles.mascotStage}
            aria-label="与 Clawd 互动"
            onClick={interactWithClawd}
          >
            <span className={styles.logo}>
              <IconClawdAnimated64 mode={clawdMode} jumping={jumping} />
            </span>
            <span className={styles.mascotHint}>点一点 Clawd 打个招呼</span>
          </button>
          <div className={styles.greeting}>{t('welcomeMessageChat250808')}</div>
          <p className={styles.heroText}>
            体验极光输入舱、液态流式输出，以及随通话状态变色的流体语音球。
          </p>
        </div>

        <div className={styles.composer}>
          <CompanionChatInput sessionId={null} />
        </div>
        <div className={styles.caveat}>{t('contentCaveat')}</div>
      </div>
    </div>
  )
}
