import { useEffect, useState } from 'react'
import { useChatStore } from '../../services/chat/store.js'
import { respondToUserAsk, skipUserAsk, useAskUser } from '../../services/chat/askUser.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from './AskUserDialog.module.css'

export const AskUserDialog = () => {
  const activeId = useChatStore((state) => state.activeId)
  const pending = useAskUser((state) => (activeId ? state.pending[activeId] : undefined))
  const [answer, setAnswer] = useState('')

  useEffect(() => setAnswer(''), [pending?.question])

  if (!pending) {
    return null
  }

  const approval = pending.options.includes('允许')

  const submit = () => {
    if (!answer.trim()) {
      return
    }
    respondToUserAsk(pending.sessionId, answer)
    setAnswer('')
  }

  return (
    <Modal
      title={approval ? 'AI 请求修改工作区' : 'AI 需要你的回答'}
      onClose={() => skipUserAsk(pending.sessionId)}
      className={styles.dialog}
      footer={
        approval ? (
          <Button variant="outlined" onClick={() => skipUserAsk(pending.sessionId)}>
            取消
          </Button>
        ) : (
          <>
            <Button variant="outlined" onClick={() => skipUserAsk(pending.sessionId)}>
              跳过
            </Button>
            <Button disabled={!answer.trim()} onClick={submit}>
              回答并继续
            </Button>
          </>
        )
      }
    >
      <div className={styles.body}>
        <p className={styles.question}>{pending.question}</p>
        {pending.detail ? <pre className={styles.detail}>{pending.detail}</pre> : null}
        {pending.options.length > 0 ? (
          <div className={styles.options}>
            {pending.options.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => respondToUserAsk(pending.sessionId, option)}
              >
                {option}
              </button>
            ))}
          </div>
        ) : null}
        {approval ? (
          <div className={styles.hint}>允许后 AI 才会写入或删除；拒绝不会改动任何文件。</div>
        ) : (
          <>
            <textarea
              autoFocus
              value={answer}
              rows={3}
              placeholder="也可以输入自己的回答…"
              onChange={(event) => setAnswer(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  submit()
                }
              }}
            />
            <div className={styles.hint}>回答后 AI 会从暂停的位置继续，不需要重新发送问题。</div>
          </>
        )}
      </div>
    </Modal>
  )
}
