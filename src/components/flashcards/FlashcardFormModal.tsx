import { useId, useState, type FormEvent } from 'react'
import {
  normalizeCardInput,
  parseTagInput,
  type Flashcard,
  type FlashcardInput,
} from '../../services/flashcards/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { FlashcardFields, toFlashcardFields, type FlashcardFieldsValue } from './FlashcardFields.js'
import styles from './FlashcardsPanel.module.css'

export const FlashcardFormModal = ({
  card,
  onClose,
  onSave,
}: {
  card?: Flashcard
  onClose: () => void
  onSave: (input: FlashcardInput) => void | Promise<void>
}) => {
  const formId = useId()
  const [value, setValue] = useState<FlashcardFieldsValue>(() =>
    card ? toFlashcardFields(card) : { front: '', back: '', tagsText: '', sourceMessageId: '' }
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving) {
      return
    }
    setSaving(true)
    try {
      await onSave(
        normalizeCardInput({
          front: value.front,
          back: value.back,
          tags: parseTagInput(value.tagsText),
          sourceMessageId: value.sourceMessageId,
          createdAt: card?.createdAt,
        })
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '卡片保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={card ? '编辑闪卡' : '新建闪卡'}
      closable
      onClose={onClose}
      className={styles.dialog}
      mainClassName={styles.scrollBody}
      footer={
        <>
          <Button variant="outlined" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button type="submit" form={formId} disabled={saving}>
            {saving ? '保存中…' : '保存'}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.form} onSubmit={submit}>
        <FlashcardFields
          value={value}
          disabled={saving}
          onChange={(patch) => setValue((current) => ({ ...current, ...patch }))}
        />
        {error ? <p className={styles.error}>{error}</p> : null}
      </form>
    </Modal>
  )
}
