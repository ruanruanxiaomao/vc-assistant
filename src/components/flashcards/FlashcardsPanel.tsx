import { Capacitor } from '@capacitor/core'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  REVIEW_OPTIONS,
  deleteFlashcard,
  exportFlashcardsJson,
  getDueFlashcards,
  getFlashcardsServerSnapshot,
  getFlashcardsSnapshot,
  reviewFlashcard,
  saveFlashcard,
  saveFlashcards,
  subscribeFlashcards,
  updateFlashcard,
  type Flashcard,
  type FlashcardInput,
} from '../../services/flashcards/index.js'
import { saveBlobToDownloads } from '../../services/web/downloads.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { FlashcardFormModal } from './FlashcardFormModal.js'
import { formatDate, formatRelativeDue } from './format.js'
import { PreviewCardsModal } from './PreviewCardsModal.js'
import { ReviewModal } from './ReviewModal.js'
import styles from './FlashcardsPanel.module.css'

type EditorState = { mode: 'create' | 'edit'; card?: Flashcard } | null

export const FlashcardsPanel = () => {
  const snapshot = useSyncExternalStore(
    subscribeFlashcards,
    getFlashcardsSnapshot,
    getFlashcardsServerSnapshot
  )
  const [now, setNow] = useState(() => Date.now())
  const [editor, setEditor] = useState<EditorState>(null)
  const [deleting, setDeleting] = useState<Flashcard | null>(null)
  const [reviewingId, setReviewingId] = useState<string | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const currentDate = useMemo(() => new Date(now), [now])
  const dueCards = useMemo(
    () => getDueFlashcards(snapshot.cards, currentDate),
    [snapshot.cards, currentDate]
  )
  const dueIds = useMemo(() => new Set(dueCards.map((card) => card.id)), [dueCards])
  const sortedCards = useMemo(
    () =>
      [...snapshot.cards].sort(
        (left, right) =>
          left.fsrs.dueAt.getTime() - right.fsrs.dueAt.getTime() || right.createdAt - left.createdAt
      ),
    [snapshot.cards]
  )
  const reviewCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const log of snapshot.reviewLogs) {
      counts.set(log.cardId, (counts.get(log.cardId) ?? 0) + 1)
    }
    return counts
  }, [snapshot.reviewLogs])
  const reviewingCard = snapshot.cards.find((card) => card.id === reviewingId) ?? null

  const openCreate = () => {
    setError(null)
    setEditor({ mode: 'create' })
  }

  const saveEditor = async (input: FlashcardInput) => {
    try {
      if (editor?.mode === 'edit' && editor.card) {
        updateFlashcard(editor.card.id, input)
        setNotice('卡片已更新')
      } else {
        await saveFlashcard(input)
        setNotice('卡片已保存，已加入今日待复习')
      }
      setEditor(null)
      setError(null)
      setNow(Date.now())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '卡片保存失败')
      throw cause
    }
  }

  const savePreviews = async (inputs: FlashcardInput[]) => {
    try {
      const cards = await saveFlashcards(inputs)
      setPreviewOpen(false)
      setNotice(`已保存 ${cards.length} 张预览卡片`)
      setError(null)
      setNow(Date.now())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '预览卡片保存失败')
      throw cause
    }
  }

  const confirmDelete = () => {
    if (!deleting) {
      return
    }
    try {
      deleteFlashcard(deleting.id)
      if (reviewingId === deleting.id) {
        setReviewingId(null)
      }
      setDeleting(null)
      setNotice('卡片及关联复习日志已删除')
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '卡片删除失败')
    }
  }

  const submitReview = async (id: string, grade: (typeof REVIEW_OPTIONS)[number]['grade']) => {
    try {
      await reviewFlashcard(id, grade)
      const option = REVIEW_OPTIONS.find((item) => item.grade === grade)
      setNotice(`已记录 ${option?.label ?? '复习'}，下次到期时间已更新`)
      setReviewingId(null)
      setError(null)
      setNow(Date.now())
    } catch (cause) {
      throw cause instanceof Error ? cause : new Error('复习保存失败')
    }
  }

  const downloadJson = async () => {
    try {
      const blob = new Blob([exportFlashcardsJson()], { type: 'application/json;charset=utf-8' })
      const filename = `flashcards-${new Date().toISOString().slice(0, 10)}.json`
      if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AgentTools')) {
        const saved = await saveBlobToDownloads(filename, blob)
        setNotice(`闪卡和复习日志已导出到下载文件夹：${saved.path}`)
      } else {
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = filename
        document.body.appendChild(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 0)
        setNotice('闪卡和复习日志已导出为 JSON')
      }
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'JSON 导出失败')
    }
  }

  return (
    <section className={styles.panel} aria-label="FSRS 闪卡">
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>FSRS · 间隔重复</p>
          <h2 className={styles.title}>闪卡</h2>
          <p className={styles.subtitle}>把重要内容变成卡片，在合适的时间再次回忆。</p>
        </div>
        <div className={styles.toolbar}>
          <Button size="m" onClick={openCreate}>
            新建卡片
          </Button>
          <Button variant="outlined" size="m" onClick={() => setPreviewOpen(true)}>
            生成预览
          </Button>
          <Button
            variant="outlined"
            size="m"
            onClick={() => void downloadJson()}
            disabled={snapshot.cards.length === 0}
          >
            导出 JSON
          </Button>
        </div>
      </header>

      {error ? <p className={styles.error}>{error}</p> : null}
      {notice ? (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      ) : null}

      <div className={styles.summary}>
        <div className={styles.summaryCount}>
          <span>今日待复习</span>
          <strong>{dueCards.length}</strong>
          <p>{dueCards.length > 0 ? '已到期的卡片会优先出现' : '当前没有到期卡片'}</p>
        </div>
        <Button
          disabled={dueCards.length === 0}
          onClick={() => setReviewingId(dueCards[0]?.id ?? null)}
        >
          开始复习
        </Button>
      </div>

      <div className={styles.listHeader}>
        <h3>全部卡片</h3>
        <span>{snapshot.cards.length} 张</span>
      </div>

      {sortedCards.length === 0 ? (
        <div className={styles.empty}>
          <div className={styles.emptyMark} aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <strong>还没有闪卡</strong>
          <p>新建一张卡片，或生成预览数据并确认保存。</p>
          <div className={styles.emptyActions}>
            <Button onClick={openCreate}>新建第一张卡片</Button>
            <Button variant="outlined" onClick={() => setPreviewOpen(true)}>
              生成预览数据
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles.cardList}>
          {sortedCards.map((card) => {
            const isDue = dueIds.has(card.id)
            return (
              <article key={card.id} className={styles.card}>
                <div className={styles.cardContent}>
                  <div className={styles.cardHeading}>
                    <span className={isDue ? styles.dueBadge : styles.futureBadge}>
                      {isDue ? '待复习' : formatRelativeDue(card.fsrs.dueAt, currentDate)}
                    </span>
                    <span className={styles.reviewCount}>
                      复习 {reviewCounts.get(card.id) ?? card.fsrs.reps} 次
                    </span>
                  </div>
                  <h4>{card.front}</h4>
                  <p className={styles.cardBack}>{card.back}</p>
                  <div className={styles.cardMeta}>
                    {card.tags.map((tag) => (
                      <span key={tag} className={styles.tag}>
                        {tag}
                      </span>
                    ))}
                    <span>创建于 {formatDate(new Date(card.createdAt))}</span>
                    {card.sourceMessageId ? (
                      <span title={card.sourceMessageId}>有来源消息</span>
                    ) : null}
                  </div>
                </div>
                <div className={styles.cardActions}>
                  <Button
                    size="s"
                    variant={isDue ? 'primary' : 'outlined'}
                    disabled={!isDue}
                    onClick={() => setReviewingId(card.id)}
                  >
                    {isDue ? '复习' : '未到期'}
                  </Button>
                  <Button
                    size="s"
                    variant="outlined"
                    onClick={() => setEditor({ mode: 'edit', card })}
                  >
                    编辑
                  </Button>
                  <Button size="s" variant="dangerOutlined" onClick={() => setDeleting(card)}>
                    删除
                  </Button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {editor ? (
        <FlashcardFormModal
          key={editor.card?.id ?? 'new'}
          card={editor.card}
          onClose={() => setEditor(null)}
          onSave={saveEditor}
        />
      ) : null}
      {previewOpen ? (
        <PreviewCardsModal onClose={() => setPreviewOpen(false)} onSave={savePreviews} />
      ) : null}
      {reviewingCard ? (
        <ReviewModal
          card={reviewingCard}
          onClose={() => setReviewingId(null)}
          onReview={submitReview}
        />
      ) : null}
      {deleting ? (
        <Modal
          title="删除闪卡"
          closable
          onClose={() => setDeleting(null)}
          className={styles.dialog}
          footer={
            <>
              <Button variant="outlined" onClick={() => setDeleting(null)}>
                取消
              </Button>
              <Button variant="danger" onClick={confirmDelete}>
                确认删除
              </Button>
            </>
          }
        >
          <p className={styles.deleteText}>
            确定删除“{deleting.front}”吗？该卡片关联的复习日志也会一并删除，此操作无法撤销。
          </p>
        </Modal>
      ) : null}
    </section>
  )
}
