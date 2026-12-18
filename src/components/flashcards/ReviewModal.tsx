import { useEffect, useState } from 'react'
import {
  REVIEW_OPTIONS,
  previewFlashcard,
  type Flashcard,
  type ReviewGrade,
  type ReviewPreview,
} from '../../services/flashcards/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { formatDateTime, formatRelativeDue } from './format.js'
import styles from './FlashcardsPanel.module.css'

export const ReviewModal = ({
  card,
  onClose,
  onReview,
}: {
  card: Flashcard
  onClose: () => void
  onReview: (id: string, grade: ReviewGrade) => Promise<void>
}) => {
  const [revealed, setRevealed] = useState(false)
  const [previews, setPreviews] = useState<ReviewPreview[]>([])
  const [previewNow, setPreviewNow] = useState(() => new Date())
  const [loading, setLoading] = useState(true)
  const [rating, setRating] = useState<ReviewGrade | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const now = new Date()
    setRevealed(false)
    setPreviews([])
    setPreviewNow(now)
    setLoading(true)
    setError(null)
    previewFlashcard(card.id, now)
      .then((items) => {
        if (!cancelled) {
          setPreviews(items)
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : '复习间隔预览失败')
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [card.id])

  const submitRating = async (grade: ReviewGrade) => {
    setRating(grade)
    setError(null)
    try {
      await onReview(card.id, grade)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '复习保存失败')
      setRating(null)
    }
  }

  return (
    <Modal
      title="复习闪卡"
      closable
      onClose={onClose}
      className={styles.reviewDialog}
      footer={
        revealed ? (
          <span className={styles.muted}>选择一个最符合回忆情况的评分</span>
        ) : (
          <Button block onClick={() => setRevealed(true)}>
            显示答案
          </Button>
        )
      }
    >
      <div className={styles.reviewBody}>
        <div className={styles.reviewMeta}>
          <span>已复习 {card.fsrs.reps} 次</span>
          <span title={formatDateTime(card.fsrs.dueAt)}>
            {card.fsrs.dueAt.getTime() <= Date.now()
              ? '现在到期'
              : `计划 ${formatDateTime(card.fsrs.dueAt)}`}
          </span>
        </div>
        <section className={styles.question}>
          <span className={styles.answerLabel}>问题</span>
          <p>{card.front}</p>
        </section>
        {card.tags.length > 0 ? (
          <div className={styles.tags}>
            {card.tags.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
        ) : null}
        {!revealed ? (
          <div className={styles.recallHint}>
            <strong>先试着回忆答案</strong>
            <span>确认后点击“显示答案”，再选择评分。</span>
          </div>
        ) : (
          <>
            <section className={styles.answer}>
              <span className={styles.answerLabel}>答案</span>
              <p>{card.back}</p>
            </section>
            <div className={styles.grades}>
              {REVIEW_OPTIONS.map((option) => {
                const preview = previews.find((item) => item.grade === option.grade)
                return (
                  <Button
                    key={option.grade}
                    className={styles.gradeButton}
                    variant={
                      option.grade === 1
                        ? 'dangerOutlined'
                        : option.grade === 3
                          ? 'primary'
                          : 'outlined'
                    }
                    disabled={loading || rating !== null}
                    onClick={() => submitRating(option.grade)}
                    title={preview ? `下次到期：${formatDateTime(preview.dueAt)}` : undefined}
                  >
                    <span className={styles.gradeText}>
                      <strong>{option.label}</strong>
                      <small>{option.hint}</small>
                    </span>
                    <span className={styles.gradeDue}>
                      {preview ? formatRelativeDue(preview.dueAt, previewNow) : '计算中'}
                    </span>
                  </Button>
                )
              })}
            </div>
          </>
        )}
        {error ? <p className={styles.error}>{error}</p> : null}
      </div>
    </Modal>
  )
}
