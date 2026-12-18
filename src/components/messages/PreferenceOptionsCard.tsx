import { useState } from 'react'
import clsx from 'clsx'
import { setReplyPreferenceChoice } from '../../services/chat/store.js'
import type { AssistantMessage } from '../../services/chat/types.js'
import { savePreferenceMemories } from '../../services/memory/memory.js'
import type { PreferencePrompt } from '../../services/preferenceOptions.js'
import { Button } from '../base/Button.js'
import { IconCheckedOutline14 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import styles from './PreferenceOptionsCard.module.css'

const textOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** 回答末尾的可点选风格偏好：多选后确认，直接存入长期记忆并持久化到消息。 */
export const PreferenceOptionsCard = ({
  sessionId,
  messageId,
  prompt,
  saved,
}: {
  sessionId: string
  messageId: string
  prompt: PreferencePrompt
  saved?: AssistantMessage['preferenceChoice']
}) => {
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (saved) {
    return (
      <section className={styles.card} aria-label="回答风格偏好">
        <div className={styles.savedRow}>
          <span className={styles.savedIcon} aria-hidden="true">
            <IconCheckedOutline14 />
          </span>
          <div>
            <strong>已存入长期记忆</strong>
            <p>{saved.labels.join('、')}</p>
          </div>
        </div>
      </section>
    )
  }

  const toggle = (label: string) => {
    if (busy) {
      return
    }
    setError('')
    setSelected((current) =>
      current.includes(label) ? current.filter((item) => item !== label) : [...current, label]
    )
  }

  const confirm = async () => {
    if (busy || selected.length === 0) {
      return
    }
    setBusy(true)
    setError('')
    try {
      const chosen = prompt.options.filter((option) => selected.includes(option.label))
      const memoryIds = await savePreferenceMemories(
        chosen.map((option) => option.memory),
        { sessionId, messageId }
      )
      setReplyPreferenceChoice(sessionId, messageId, {
        labels: chosen.map((option) => option.label),
        memoryTexts: chosen.map((option) => option.memory),
        memoryIds,
        savedAt: Date.now(),
      })
      showToast('已存入长期记忆')
    } catch (caught) {
      const message = `保存长期记忆失败：${textOf(caught)}`
      setError(message)
      showToast(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={styles.card} aria-label="回答风格偏好">
      <div className={styles.header}>
        <span className={styles.title}>{prompt.question}</span>
        <span className={styles.hint}>可多选，确认后存入长期记忆</span>
      </div>
      <div className={styles.options}>
        {prompt.options.map((option) => {
          const active = selected.includes(option.label)
          return (
            <button
              key={option.label}
              type="button"
              className={clsx(styles.option, active && styles.selected)}
              aria-pressed={active}
              disabled={busy}
              onClick={() => toggle(option.label)}
            >
              {active ? <IconCheckedOutline14 /> : null}
              <span>{option.label}</span>
            </button>
          )
        })}
      </div>
      {error ? (
        <div className={styles.error} role="alert">
          {error}
        </div>
      ) : null}
      <div className={styles.footer}>
        <span className={styles.selectionHint}>
          {selected.length > 0 ? `已选 ${selected.length} 项` : '选择你希望以后默认保持的风格'}
        </span>
        <Button
          size="s"
          disabled={busy || selected.length === 0}
          onClick={() => void confirm()}
        >
          {busy ? '正在记住…' : '确认记住'}
        </Button>
      </div>
    </section>
  )
}
