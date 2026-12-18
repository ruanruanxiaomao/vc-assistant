import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import {
  closeSideChat,
  sendSideChatMessage,
  stopSideChat,
  useSideChat,
} from '../../services/chat/sideChat.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Markdown } from '../markdown/Markdown.js'
import styles from './SideChatPanel.module.css'

/** 侧聊面板：基于主对话上下文临时追问，不写入主对话、历史或记忆。 */
export const SideChatPanel = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const open = useSideChat((state) => state.open)
  const context = useSideChat((state) => state.context)
  const messages = useSideChat((state) => state.messages)
  const streaming = useSideChat((state) => state.streaming)
  const error = useSideChat((state) => state.error)
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!open) {
      setQuery('')
      return
    }
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [open])

  if (!open) {
    return null
  }

  const send = () => {
    const value = query.trim()
    if (!value || streaming) {
      return
    }
    setQuery('')
    void sendSideChatMessage(value)
  }

  return (
    <Modal
      title={t('sideChatTitle')}
      onClose={closeSideChat}
      closable
      className={styles.dialog}
      mainClassName={styles.main}
    >
      <p className={styles.hint}>
        {t('sideChatHint')}
        {context ? ` · ${t('sideChatContextReady')}` : ''}
      </p>
      <div className={styles.messages}>
        {messages.length === 0 ? <div className={styles.empty}>{t('sideChatEmpty')}</div> : null}
        {messages.map((message, index) => {
          if (message.role === 'assistant' && !message.content) {
            return null
          }
          return (
            <div
              key={index}
              className={clsx(styles.message, message.role === 'user' && styles.user)}
            >
              {message.role === 'user' ? (
                <div className={styles.userText}>{message.content}</div>
              ) : (
                <Markdown
                  className={styles.answer}
                  content={message.content}
                  loading={streaming && index === messages.length - 1}
                  cacheKey={`side-${index}`}
                  disableLink={false}
                />
              )}
            </div>
          )
        })}
        {streaming && messages.at(-1)?.role === 'assistant' && !messages.at(-1)?.content ? (
          <div className={styles.pending} aria-label="正在生成">
            <span />
            <span />
            <span />
          </div>
        ) : null}
        {error ? (
          <div className={styles.error} role="alert">
            {error}
          </div>
        ) : null}
      </div>
      <div className={styles.inputRow}>
        <textarea
          ref={inputRef}
          rows={2}
          value={query}
          placeholder={t('sideChatPlaceholder')}
          disabled={streaming}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              !isMobile
            ) {
              event.preventDefault()
              send()
            }
          }}
        />
        {streaming ? (
          <Button variant="outlined" onClick={stopSideChat}>
            {t('sideChatStop')}
          </Button>
        ) : (
          <Button disabled={!query.trim()} onClick={send}>
            {t('send')}
          </Button>
        )}
      </div>
    </Modal>
  )
}
