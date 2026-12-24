import { useId, useState, type FormEvent } from 'react'
import {
  buildKyWrongbookImport,
  type KyWrongbookSubject,
} from '../../services/bridge/kyPayload.js'
import { sendJsonToKyInbox } from '../../services/bridge/localAiServer.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from './OcrPanel.module.css'

export const OcrWrongbookModal = ({
  stem,
  sourceTitle,
  onClose,
  onSent,
}: {
  stem: string
  sourceTitle: string
  onClose: () => void
  onSent: () => void
}) => {
  const formId = useId()
  const [subject, setSubject] = useState<KyWrongbookSubject>('math')
  const [stemText, setStemText] = useState(stem)
  const [answer, setAnswer] = useState('')
  const [cause, setCause] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sending) {
      return
    }
    setSending(true)
    setError('')
    try {
      const payload = buildKyWrongbookImport({
        stem: stemText,
        sub: subject,
        answer,
        cause,
        sourceTitle,
      })
      await sendJsonToKyInbox(`${payload.items[0].src.title}.json`, payload)
      onSent()
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : String(sendError))
    } finally {
      setSending(false)
    }
  }

  return (
    <Modal
      title="发送到 KY 错题本"
      closable={!sending}
      onClose={() => {
        if (!sending) {
          onClose()
        }
      }}
      className={styles.dialog}
      footer={
        <>
          <Button variant="outlined" disabled={sending} onClick={onClose}>
            取消
          </Button>
          <Button type="submit" form={formId} disabled={sending || !stemText.trim()}>
            {sending ? '发送中…' : '发送到 KY'}
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.modalForm} onSubmit={(event) => void submit(event)}>
        <label className={styles.modalField}>
          <span>学科</span>
          <select
            value={subject}
            disabled={sending}
            onChange={(event) => setSubject(event.target.value === 'en' ? 'en' : 'math')}
          >
            <option value="math">数学（math）</option>
            <option value="en">英语（en）</option>
          </select>
        </label>
        <label className={styles.modalField}>
          <span>题干（可编辑）</span>
          <textarea
            className={styles.stemArea}
            value={stemText}
            disabled={sending}
            onChange={(event) => setStemText(event.target.value)}
          />
        </label>
        <label className={styles.modalField}>
          <span>正确答案（可选）</span>
          <input
            value={answer}
            maxLength={500}
            disabled={sending}
            placeholder="例如：B，或简要答案"
            onChange={(event) => setAnswer(event.target.value)}
          />
        </label>
        <label className={styles.modalField}>
          <span>错因（可选）</span>
          <input
            value={cause}
            maxLength={60}
            disabled={sending}
            placeholder="例如：计算粗心 / 概念不清 / 词汇不认识"
            onChange={(event) => setCause(event.target.value)}
          />
        </label>
        {error ? <div className={styles.error} role="alert">{error}</div> : null}
      </form>
    </Modal>
  )
}
