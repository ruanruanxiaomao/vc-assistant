import { useEffect } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  describeReadAloudError,
  toggleReadAloud,
  useReadAloud,
} from '../../services/speech/readAloud.js'
import { useSettings } from '../../services/settings.js'
import { IconPlayMediaOutline16 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { ReadingBars } from './ReadingBars.js'
import { useClawd } from '../base/clawdState.js'
import styles from './ReadAloudButton.module.css'

/** 朗读按钮：未朗读时点击开始，加载中或朗读中点击停止。 */
export const ReadAloudButton = ({
  messageId,
  text,
  voice,
}: {
  messageId: string
  text: string
  voice?: string
}) => {
  const t = useTranslate()
  const status = useReadAloud((state) => (state.messageId === messageId ? state.status : 'idle'))
  const ttsVoice = useSettings((state) => state.ttsVoice)
  const activeVoice = voice || ttsVoice
  const setClawdMode = useClawd((state) => state.setMode)
  useEffect(() => {
    if (status !== 'idle') {
      setClawdMode('speaking')
    } else if (useClawd.getState().mode === 'speaking') {
      setClawdMode('idle')
    }
  }, [status, setClawdMode])
  const label = status === 'idle' ? t('ttsPlay') : t('ttsReading')
  return (
    <button
      type="button"
      className={styles.button}
      aria-label={status === 'idle' ? t('ttsPlay') : t('ttsStop')}
      title={status === 'idle' ? t('ttsPlay') : `${t('ttsReading')} · ${activeVoice}`}
      onClick={() =>
        toggleReadAloud(messageId, text, (error) => showToast(describeReadAloudError(error)), voice)
      }
    >
      {status === 'idle' ? <IconPlayMediaOutline16 /> : <ReadingBars mode={status} />}
      <span>{label}</span>
    </button>
  )
}
