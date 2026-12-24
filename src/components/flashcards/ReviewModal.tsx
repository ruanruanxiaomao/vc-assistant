import clsx from 'clsx'
import { useCallback, useEffect, useState } from 'react'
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

  const submitRating = useCallback(
    async (grade: ReviewGrade) => {
      setRating(grade)
      setError(null)
      try {
        await onReview(card.id, grade)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '复习保存失败')
        setRating(null)
      }
    },
    [card.id, onReview]
  )

  // 桌面端连刷：Space 翻面，1–4 直接对应四个评分。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return
      }
      if (!revealed) {
        if (event.key === ' ' || event.code === 'Space') {
          event.preventDefault()
          setRevealed(true)
        }
        return
      }
      const index = ['1', '2', '3', '4'].indexOf(event.key)
      const option = index >= 0 ? REVIEW_OPTIONS[index] : undefined
      if (option && !loading && rating === null) {
        event.preventDefault()
        void submitRating(option.grade)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [revealed, loading, rating, submitRating])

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
            <span className={styles.keyHint} aria-hidden="true">
              Space
            </span>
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
        {card.tags.length > 0 ? (
          <div className={styles.tags}>
            {card.tags.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
        ) : null}
        <div className={styles.cardStage}>
          <div className={clsx(styles.flipCard, revealed && styles.flipCardRevealed)}>
            <section className={clsx(styles.cardFace, styles.cardFront)} aria-hidden={revealed}>
              <span className={styles.cardLabel}>问题</span>
              <p className={styles.cardText}>{card.front}</p>
              <span className={styles.cardHint}>想好了再翻面</span>
            </section>
            <section className={clsx(styles.cardFace, styles.cardBack)} aria-hidden={!revealed}>
              <span className={styles.cardLabel}>答案</span>
              <p className={styles.cardText}>{card.back}</p>
            </section>
          </div>
        </div>
        {!revealed ? (
          <div className={styles.recallHint}>
            <strong>先试着回忆答案</strong>
            <span>确认后点击“显示答案”，再选择评分。</span>
          </div>
        ) : (
          <div className={styles.grades}>
            {REVIEW_OPTIONS.map((option, index) => {
              const preview = previews.find((item) => item.grade === option.grade)
              return (
                <Button
                  key={option.grade}
                  className={styles.gradeButton}
                  variant="outlined"
                  data-grade={option.grade}
                  disabled={loading || rating !== null}
                  onClick={() => submitRating(option.grade)}
                  title={preview ? `下次到期：${formatDateTime(preview.dueAt)}` : undefined}
                >
                  <span className={styles.gradeKey} aria-hidden="true">
                    {index + 1}
                  </span>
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
        )}
        {error ? <p className={styles.error}>{error}</p> : null}
      </div>
    </Modal>
  )
}
