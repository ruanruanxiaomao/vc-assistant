import { useId } from 'react'
import styles from './FlashcardsPanel.module.css'

export type FlashcardFieldsValue = {
  front: string
  back: string
  tagsText: string
  sourceMessageId: string
}

export const toFlashcardFields = (card: {
  front: string
  back: string
  tags: string[]
  sourceMessageId: string | null
}): FlashcardFieldsValue => ({
  front: card.front,
  back: card.back,
  tagsText: card.tags.join('，'),
  sourceMessageId: card.sourceMessageId ?? '',
})

export const FlashcardFields = ({
  value,
  onChange,
  disabled = false,
}: {
  value: FlashcardFieldsValue
  onChange: (patch: Partial<FlashcardFieldsValue>) => void
  disabled?: boolean
}) => {
  const id = useId()
  return (
    <div className={styles.fields}>
      <label className={styles.field} htmlFor={`${id}-front`}>
        <span>正面 · 问题</span>
        <textarea
          id={`${id}-front`}
          rows={3}
          value={value.front}
          disabled={disabled}
          placeholder="例如：FSRS 中的 Again 表示什么？"
          onChange={(event) => onChange({ front: event.target.value })}
        />
      </label>
      <label className={styles.field} htmlFor={`${id}-back`}>
        <span>背面 · 答案</span>
        <textarea
          id={`${id}-back`}
          rows={5}
          value={value.back}
          disabled={disabled}
          placeholder="写下希望回忆起来的答案"
          onChange={(event) => onChange({ back: event.target.value })}
        />
      </label>
      <label className={styles.field} htmlFor={`${id}-tags`}>
        <span>标签</span>
        <input
          id={`${id}-tags`}
          value={value.tagsText}
          disabled={disabled}
          placeholder="用逗号分隔，例如：FSRS，复习"
          onChange={(event) => onChange({ tagsText: event.target.value })}
        />
      </label>
      <label className={styles.field} htmlFor={`${id}-source`}>
        <span>来源消息 ID（可选）</span>
        <input
          id={`${id}-source`}
          value={value.sourceMessageId}
          disabled={disabled}
          placeholder="用于追溯生成这张卡片的消息"
          onChange={(event) => onChange({ sourceMessageId: event.target.value })}
        />
      </label>
    </div>
  )
}
