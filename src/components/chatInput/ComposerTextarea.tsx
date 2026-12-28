import { memo, useEffect, useRef, useState } from 'react'

/** 60ms 轻节流；中文组合态与斜杠/提及触发词立即上屏提交。 */
const COMMIT_DELAY_MS = 60

export const ComposerTextarea = memo(function ComposerTextarea({
  sessionId,
  externalText,
  textareaRef,
  className,
  placeholder,
  disabled,
  autoFocus,
  isIosSafari,
  onCommitText,
  onCaretChange,
  onKeyDown,
  onPaste,
  flushRef,
}: {
  sessionId: string | null
  externalText: string
  textareaRef: React.RefObject<HTMLTextAreaElement>
  className?: string
  placeholder: string
  disabled: boolean
  autoFocus: boolean
  isIosSafari: boolean
  onCommitText: (text: string, caret: number) => void
  onCaretChange: (caret: number) => void
  onKeyDown: React.KeyboardEventHandler<HTMLTextAreaElement>
  onPaste: React.ClipboardEventHandler<HTMLTextAreaElement>
  flushRef: React.MutableRefObject<(() => void) | null>
}) {
  const [localText, setLocalText] = useState(externalText)
  const lastSyncedRef = useRef(externalText)
  const composingRef = useRef(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestRef = useRef({ text: externalText, caret: externalText.length })
  const callbacksRef = useRef({ onCommitText, onCaretChange })
  callbacksRef.current = { onCommitText, onCaretChange }

  const cancelTimer = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  const commit = (text: string, caret: number) => {
    cancelTimer()
    lastSyncedRef.current = text
    callbacksRef.current.onCommitText(text, caret)
  }

  // 外部清空草稿、插入引用/模板、语音回填、切换会话时立即同步本地值
  useEffect(() => {
    if (externalText !== lastSyncedRef.current) {
      cancelTimer()
      lastSyncedRef.current = externalText
      latestRef.current = { text: externalText, caret: externalText.length }
      setLocalText(externalText)
    }
  }, [externalText, sessionId])

  useEffect(() => {
    flushRef.current = () => {
      if (timerRef.current !== null) {
        commit(latestRef.current.text, latestRef.current.caret)
      }
    }
    return () => {
      // 切会话会卸载本组件：把 60ms 窗口内尚未提交的文字落盘，避免丢字
      if (timerRef.current !== null) {
        callbacksRef.current.onCommitText(latestRef.current.text, latestRef.current.caret)
      }
      cancelTimer()
      flushRef.current = null
    }
  }, [flushRef])

  return (
    <textarea
      ref={textareaRef}
      className={className}
      placeholder={placeholder}
      autoFocus={autoFocus}
      rows={1}
      disabled={disabled}
      value={localText}
      onChange={(event) => {
        const next = event.currentTarget.value
        const caret = event.currentTarget.selectionStart ?? next.length
        latestRef.current = { text: next, caret }
        setLocalText(next)
        // 中文拼音组合期间只更新本地值，不触发外层重渲染
        if (composingRef.current) {
          return
        }
        if (next.startsWith('/') || next.includes('@')) {
          commit(next, caret)
          return
        }
        cancelTimer()
        timerRef.current = setTimeout(() => {
          timerRef.current = null
          commit(latestRef.current.text, latestRef.current.caret)
        }, COMMIT_DELAY_MS)
      }}
      onCompositionStart={() => {
        composingRef.current = true
        cancelTimer()
      }}
      onCompositionEnd={(event) => {
        composingRef.current = false
        const next = event.currentTarget.value
        const caret = event.currentTarget.selectionStart ?? next.length
        latestRef.current = { text: next, caret }
        setLocalText(next)
        commit(next, caret)
      }}
      onSelect={(event) => {
        callbacksRef.current.onCaretChange(
          event.currentTarget.selectionStart ?? event.currentTarget.value.length
        )
      }}
      onMouseDown={(event) => {
        // 仅 iOS Safari 需要手动聚焦补丁；Android WebView 走原生焦点链路。
        if (
          isIosSafari &&
          event.button === 0 &&
          document.activeElement !== event.currentTarget
        ) {
          event.preventDefault()
          event.currentTarget.focus({ preventScroll: true })
        }
      }}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
    />
  )
})
