import { create } from 'zustand'
import type { Draft } from './drafts.js'

/** 流式回答期间暂存的下一条消息；回答结束后按顺序自动发送。 */
export const useMessageQueue = create<{
  queues: Record<string, Draft[]>
  /** 真 steering：在 Agent 下一轮工具调用前插入当前回答。 */
  steering: Record<string, Draft[]>
}>(() => ({ queues: {}, steering: {} }))

const keyOf = (sessionId: string | null) => sessionId ?? ''

const setQueues = (sessionId: string | null, drafts: Draft[]) =>
  useMessageQueue.setState((state) => ({
    queues: { ...state.queues, [keyOf(sessionId)]: drafts },
  }))

export const enqueueDraft = (sessionId: string | null, draft: Draft) => {
  if (!draft.text.trim() && draft.attachments.length === 0 && draft.quotes.length === 0) {
    return
  }
  const current = useMessageQueue.getState().queues[keyOf(sessionId)] ?? []
  setQueues(sessionId, [...current, draft])
}

export const dequeueDraft = (sessionId: string | null) => {
  const current = useMessageQueue.getState().queues[keyOf(sessionId)] ?? []
  const next = current[0]
  if (!next) {
    return undefined
  }
  setQueues(sessionId, current.slice(1))
  return next
}

export const removeQueuedDraft = (sessionId: string | null, index: number) => {
  const current = useMessageQueue.getState().queues[keyOf(sessionId)] ?? []
  setQueues(
    sessionId,
    current.filter((_, position) => position !== index)
  )
}

export const takeBackQueuedDraft = (sessionId: string | null, index: number) => {
  const current = useMessageQueue.getState().queues[keyOf(sessionId)] ?? []
  const draft = current[index]
  if (!draft) {
    return undefined
  }
  removeQueuedDraft(sessionId, index)
  return draft
}

export const clearMessageQueue = (sessionId: string | null) => setQueues(sessionId, [])

export const clearAllMessageQueues = () => useMessageQueue.setState({ queues: {}, steering: {} })

/** steering：把新指令插入正在运行的 Agent 下一轮，不改变已发出的请求。 */
export const enqueueSteering = (sessionId: string | null, draft: Draft) => {
  if (!draft.text.trim()) {
    return
  }
  const current = useMessageQueue.getState().steering[keyOf(sessionId)] ?? []
  useMessageQueue.setState((state) => ({
    steering: { ...state.steering, [keyOf(sessionId)]: [...current, draft] },
  }))
}

export const takeSteering = (sessionId: string | null) => {
  const current = useMessageQueue.getState().steering[keyOf(sessionId)] ?? []
  if (current.length > 0) {
    useMessageQueue.setState((state) => ({
      steering: { ...state.steering, [keyOf(sessionId)]: [] },
    }))
  }
  return current
}

export const clearSteering = (sessionId: string | null) =>
  useMessageQueue.setState((state) => ({
    steering: { ...state.steering, [keyOf(sessionId)]: [] },
  }))

/** Agent 结束时把未插入的 steering 退回普通队列，保证消息不丢。 */
export const prependDrafts = (sessionId: string | null, drafts: Draft[]) => {
  if (drafts.length === 0) {
    return
  }
  const current = useMessageQueue.getState().queues[keyOf(sessionId)] ?? []
  setQueues(sessionId, [...drafts, ...current])
}
