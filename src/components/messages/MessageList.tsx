import clsx from 'clsx'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  buildMessageVersions,
  getVisibleMessages,
  type MessageVersions,
} from '../../services/chat/branches.js'
import { selectMessageVersion, useChatStore } from '../../services/chat/store.js'
import { addDraftQuote } from '../../services/chat/drafts.js'
import type { Session } from '../../services/chat/types.js'
import { closeSearchPanel } from '../search/searchPanelState.js'
import { IconChevronDownOutline14 } from '../base/icons.js'
import { AssistantMessage } from './AssistantMessage.js'
import { ScrollToBottomContext } from './scrollContext.js'
import { UserMessage } from './UserMessage.js'
import type { Message } from '../../services/chat/types.js'

/**
 * 会话共用可重试的附件上传失败入口，覆盖当前提问与历史消息中的附件。
 * 点击后按失败的回答重新补传附件并请求。
 */
const getUploadRetryId = (messages: Message[], streaming: boolean) => {
  const last = messages.at(-1)
  return !streaming &&
    last?.role === 'assistant' &&
    last.status === 'error' &&
    last.error?.kind === 'upload' &&
    last.error.retryable
    ? last.id
    : null
}
import styles from './MessageList.module.css'

/** 距底部小于该值时视为在底部，流式内容增长时跟随 */
const STICKY_THRESHOLD = 40
const EMPTY_VERSIONS: MessageVersions = { ids: [], index: -1 }

export const MessageList = ({
  sessionId,
  streaming,
  footer,
}: {
  sessionId: string
  streaming: boolean
  footer: React.ReactNode
}) => {
  const session = useChatStore((state) => state.sessionCache[sessionId])
  if (!session) {
    return null
  }
  return <MessageListContent session={session} streaming={streaming} footer={footer} />
}

const MessageListContent = ({
  session,
  streaming,
  footer,
}: {
  session: Session
  streaming: boolean
  footer: React.ReactNode
}) => {
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const scrollFrameRef = useRef<number | null>(null)
  const stickyRef = useRef(true)
  const scrollTopRef = useRef(0)
  const restoreScrollRef = useRef<{ messageId: string; top: number } | null>(null)
  const tapRef = useRef<{ x: number; y: number; time: number } | null>(null)
  const prevVersionsRef = useRef<ReadonlyMap<string, MessageVersions>>(new Map())
  const [showScrollBottom, setShowScrollBottom] = useState(false)
  const showScrollBottomRef = useRef(false)
  const messages = getVisibleMessages(session)
  const versions = useMemo(() => {
    const next = buildMessageVersions(session, prevVersionsRef.current)
    prevVersionsRef.current = next
    return next
  }, [session])
  const lastMessageId = messages.at(-1)?.id
  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (el && stickyRef.current) {
      el.scrollTop = el.scrollHeight
      scrollTopRef.current = el.scrollTop
    }
  }, [])
  const scrollToBottomSmooth = useCallback(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    stickyRef.current = true
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    showScrollBottomRef.current = false
    setShowScrollBottom(false)
  }, [])

  // 内容、键盘和输入框高度变化时，继续遵循当前跟随状态。
  useLayoutEffect(() => {
    const content = contentRef.current
    const scroll = scrollRef.current
    if (!content || !scroll) {
      return
    }
    const scheduleScroll = () => {
      if (scrollFrameRef.current !== null) {
        return
      }
      scrollFrameRef.current = requestAnimationFrame(() => {
        scrollFrameRef.current = null
        scrollToBottom()
      })
    }
    const observer = new ResizeObserver(scheduleScroll)
    observer.observe(content)
    observer.observe(scroll)
    return () => {
      observer.disconnect()
      if (scrollFrameRef.current !== null) {
        cancelAnimationFrame(scrollFrameRef.current)
        scrollFrameRef.current = null
      }
    }
  }, [scrollToBottom])

  // 切换版本后将选择器留在原位置，避免回答长短变化导致操作区跳出视口。
  useLayoutEffect(() => {
    const anchor = restoreScrollRef.current
    const scroll = scrollRef.current
    if (anchor && scroll) {
      const switcher = scroll.querySelector<HTMLElement>(
        `[data-message-version="${CSS.escape(anchor.messageId)}"]`
      )
      if (switcher) {
        scroll.scrollTop += switcher.getBoundingClientRect().top - anchor.top
      }
      restoreScrollRef.current = null
      return
    }
    stickyRef.current = true
    scrollToBottom()
  }, [session.id, lastMessageId, scrollToBottom])

  useEffect(closeSearchPanel, [session.id, lastMessageId])

  const selectVersion = useCallback(
    (messageId: string, anchorTop: number) => {
      if (streaming) {
        return
      }
      restoreScrollRef.current = { messageId, top: anchorTop }
      stickyRef.current = false
      closeSearchPanel()
      selectMessageVersion(session.id, messageId)
    },
    [session.id, streaming]
  )

  // 维持当前阅读位置与贴底跟随状态。
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    if (stickyRef.current) {
      scrollToBottom()
    } else {
      el.scrollTop = scrollTopRef.current
    }
    const onScroll = () => {
      const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight
      const nearBottom = distanceToBottom < STICKY_THRESHOLD
      // 仅在用户向上滚动时停止跟随底部，布局或内容增高时保持跟随状态。
      if (nearBottom) {
        stickyRef.current = true
      } else if (el.scrollTop < scrollTopRef.current) {
        stickyRef.current = false
      }
      scrollTopRef.current = el.scrollTop
      const shouldShow = distanceToBottom > 240
      if (shouldShow !== showScrollBottomRef.current) {
        showScrollBottomRef.current = shouldShow
        setShowScrollBottom(shouldShow)
      }
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [scrollToBottom])

  const onTapStart = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!document.activeElement?.matches('textarea, input')) {
      tapRef.current = null
      return
    }
    tapRef.current = { x: event.clientX, y: event.clientY, time: Date.now() }
  }

  // 轻点消息区空白处收起软键盘，不干扰长按选词、按钮与引用气泡。
  const onTapEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = tapRef.current
    tapRef.current = null
    if (!start || !document.activeElement?.matches('textarea, input')) {
      return
    }
    if (Date.now() - start.time >= 260) {
      return
    }
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 8) {
      return
    }
    if (window.getSelection()?.isCollapsed === false) {
      return
    }
    const target = event.target
    if (
      target instanceof Element &&
      target.closest('button, a, textarea, input, select, [contenteditable="true"], [role="button"]')
    ) {
      return
    }
    ;(document.activeElement as HTMLElement | null)?.blur()
  }

  const lastIndex = messages.length - 1
  const uploadRetryId = getUploadRetryId(messages, streaming)
  const [quoteBubble, setQuoteBubble] = useState<{
    text: string
    x: number
    y: number
  } | null>(null)

  // 选中回答文字后显示「引用」气泡；点击把片段放进输入框草稿。
  useEffect(() => {
    let timer = 0
    const update = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const selection = window.getSelection()
        const text = selection?.toString().trim() ?? ''
        if (!text || text.length > 1500 || streaming) {
          setQuoteBubble(null)
          return
        }
        const anchor = selection?.anchorNode
        const anchorElement = anchor instanceof Element ? anchor : anchor?.parentElement
        const messageElement = anchorElement?.closest<HTMLElement>(
          '[data-message-id][data-role="assistant"]'
        )
        const focus = selection?.focusNode
        const focusElement = focus instanceof Element ? focus : focus?.parentElement
        if (!messageElement || !focusElement || !messageElement.contains(focusElement)) {
          setQuoteBubble(null)
          return
        }
        const rect = selection?.getRangeAt(0)?.getBoundingClientRect()
        if (!rect) {
          setQuoteBubble(null)
          return
        }
        setQuoteBubble({
          text,
          x: Math.min(window.innerWidth - 30, Math.max(30, rect.left + rect.width / 2)),
          y: Math.max(56, rect.top - 8),
        })
      }, 180)
    }
    document.addEventListener('selectionchange', update)
    return () => {
      document.removeEventListener('selectionchange', update)
      window.clearTimeout(timer)
    }
  }, [streaming])
  return (
    <ScrollToBottomContext.Provider value={scrollToBottom}>
      <div
        className={styles.container}
        onPointerDown={onTapStart}
        onPointerUp={onTapEnd}
        onPointerCancel={() => {
          tapRef.current = null
        }}
      >
        <div className={styles.scrollWrap}>
          <div ref={scrollRef} className={styles.scroll}>
            <div ref={contentRef} className={styles.column}>
              {messages.map((message, index) => (
                <div
                  key={message.id}
                  className={clsx(index < lastIndex ? styles.settledMessage : styles.entering)}
                >
                  {message.role === 'user' ? (
                    <UserMessage
                      sessionId={session.id}
                      message={message}
                      retryUploadId={uploadRetryId}
                      isFirst={index === 0}
                      isLast={index === lastIndex || index === lastIndex - 1}
                      busy={streaming}
                      versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                      onSelectVersion={selectVersion}
                    />
                  ) : (
                    <AssistantMessage
                      sessionId={session.id}
                      message={message}
                      ephemeral={session.ephemeral === true}
                      isLast={index === lastIndex}
                      streaming={streaming && index === lastIndex}
                      busy={streaming}
                      voice={
                        message.participantId
                          ? session.group?.participants.find(
                              (person) => person.id === message.participantId
                            )?.ttsVoice
                          : undefined
                      }
                      versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                      onSelectVersion={selectVersion}
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
          {showScrollBottom ? (
            <button
              type="button"
              className={styles.scrollBottomFab}
              aria-label="回到底部"
              title="回到底部"
              onClick={scrollToBottomSmooth}
            >
              <IconChevronDownOutline14 />
              {streaming ? <span className={styles.streamingDot} /> : null}
            </button>
          ) : null}
        </div>
        {footer}
        {quoteBubble ? (
          <button
            type="button"
            className={styles.quoteBubble}
            style={{ left: quoteBubble.x, top: quoteBubble.y }}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              addDraftQuote(session.id, quoteBubble.text)
              setQuoteBubble(null)
              window.getSelection()?.removeAllRanges()
            }}
          >
            引用
          </button>
        ) : null}
      </div>
    </ScrollToBottomContext.Provider>
  )
}
