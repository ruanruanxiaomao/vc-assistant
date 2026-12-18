import { useState } from 'react'
import {
  generatePreviewCards,
  normalizeCardInput,
  parseTagInput,
  type FlashcardInput,
} from '../../services/flashcards/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { FlashcardFields, toFlashcardFields, type FlashcardFieldsValue } from './FlashcardFields.js'
import styles from './FlashcardsPanel.module.css'

type PreviewItem = FlashcardFieldsValue & {
  previewId: string
  createdAt: number
}

export const PreviewCardsModal = ({
  onClose,
  onSave,
}: {
  onClose: () => void
  onSave: (inputs: FlashcardInput[]) => Promise<void>
}) => {
  const [text, setText] = useState('')
  const [sourceMessageId, setSourceMessageId] = useState('')
  const [drafts, setDrafts] = useState<PreviewItem[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const generate = () => {
    try {
      setDrafts(
        generatePreviewCards({ text, sourceMessageId }).map((draft) => ({
          ...toFlashcardFields(draft),
          previewId: draft.previewId,
          createdAt: draft.createdAt,
        }))
      )
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '预览数据生成失败')
    }
  }

  const updateDraft = (id: string, patch: Partial<FlashcardFieldsValue>) => {
    setDrafts((current) =>
      current.map((draft) => (draft.previewId === id ? { ...draft, ...patch } : draft))
    )
  }

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const inputs = drafts.map((draft) =>
        normalizeCardInput({
          front: draft.front,
          back: draft.back,
          tags: parseTagInput(draft.tagsText),
          sourceMessageId: draft.sourceMessageId,
          createdAt: draft.createdAt,
        })
      )
      await onSave(inputs)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '卡片保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title="生成闪卡预览"
      closable
      onClose={onClose}
      className={styles.wideDialog}
      mainClassName={styles.scrollBody}
      footer={
        <>
          <Button variant="outlined" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button onClick={save} disabled={drafts.length === 0 || saving}>
            {saving ? '保存中…' : `保存 ${drafts.length || ''} 张卡片`}
          </Button>
        </>
      }
    >
      <div className={styles.previewBody}>
        <p className={styles.description}>
          粘贴显式问答内容，每行一张卡：<code>正面 | 背面 | 标签1，标签2</code>
          。留空时生成示例数据。 预览不会自动写入存储，可以编辑或删除后再保存。
        </p>
        <label className={styles.field}>
          <span>来源消息 ID（可选）</span>
          <input
            value={sourceMessageId}
            placeholder="所有预览卡片共用的来源消息 ID"
            onChange={(event) => setSourceMessageId(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>问答内容（可选）</span>
          <textarea
            rows={5}
            value={text}
            placeholder={
              '间隔重复有什么作用？ | 降低遗忘并安排合适复习。 | 学习方法\nAgain 表示什么？ | 完全忘记。 | FSRS'
            }
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <div className={styles.previewActions}>
          <Button variant="outlined" size="m" onClick={generate}>
            生成预览数据
          </Button>
          {drafts.length > 0 ? (
            <span className={styles.muted}>已生成 {drafts.length} 张待保存卡片</span>
          ) : null}
        </div>
        {error ? <p className={styles.error}>{error}</p> : null}
        {drafts.length === 0 ? (
          <div className={styles.previewEmpty}>
            <strong>还没有预览数据</strong>
            <span>点击“生成预览数据”查看示例，或先粘贴问答内容。</span>
          </div>
        ) : (
          <div className={styles.previewList}>
            {drafts.map((draft, index) => (
              <article key={draft.previewId} className={styles.previewCard}>
                <div className={styles.previewCardHeader}>
                  <strong>预览 {index + 1}</strong>
                  <Button
                    variant="dangerOutlined"
                    size="s"
                    disabled={saving}
                    onClick={() =>
                      setDrafts((current) =>
                        current.filter((item) => item.previewId !== draft.previewId)
                      )
                    }
                  >
                    移除
                  </Button>
                </div>
                <FlashcardFields
                  value={draft}
                  disabled={saving}
                  onChange={(patch) => updateDraft(draft.previewId, patch)}
                />
              </article>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
