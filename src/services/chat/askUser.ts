import { create } from 'zustand'

export type PendingAsk = {
  sessionId: string
  messageId: string
  question: string
  options: string[]
  /** 可选的 diff/预览内容，例如写入文件前的改动对比。 */
  detail?: string
}

type PendingAnswer = PendingAsk & {
  resolve: (answer: string) => void
  reject: (error: Error) => void
}

const pending = new Map<string, PendingAnswer>()

export const useAskUser = create<{ pending: Record<string, PendingAsk> }>(() => ({
  pending: {},
}))

const sync = () => {
  useAskUser.setState({
    pending: Object.fromEntries(
      [...pending.entries()].map(([sessionId, ask]) => [
        sessionId,
        {
          sessionId: ask.sessionId,
          messageId: ask.messageId,
          question: ask.question,
          options: ask.options,
          detail: ask.detail,
        },
      ])
    ),
  })
}

export const requestUserAnswer = ({
  sessionId,
  messageId,
  question,
  options = [],
  detail,
  signal,
}: {
  sessionId: string
  messageId: string
  question: string
  options?: string[]
  detail?: string
  signal: AbortSignal
}): Promise<string> => {
  const cleanQuestion = question.trim().slice(0, 500)
  if (!cleanQuestion) {
    return Promise.reject(new Error('ask_user 缺少问题内容'))
  }
  if (pending.has(sessionId)) {
    return Promise.reject(new Error('当前会话已有等待回答的问题'))
  }
  if (signal.aborted) {
    return Promise.reject(new Error('用户停止了本次回答'))
  }
  return new Promise((resolve, reject) => {
    const ask: PendingAnswer = {
      sessionId,
      messageId,
      question: cleanQuestion,
      options: [...new Set(options.map((option) => option.trim()).filter(Boolean))]
        .slice(0, 6)
        .map((option) => option.slice(0, 80)),
      detail: detail?.trim().slice(0, 6000) || undefined,
      resolve,
      reject,
    }
    const onAbort = () => {
      if (pending.get(sessionId) !== ask) {
        return
      }
      pending.delete(sessionId)
      sync()
      reject(new Error('用户停止了本次回答'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    ask.resolve = (answer) => {
      signal.removeEventListener('abort', onAbort)
      resolve(answer)
    }
    ask.reject = (error) => {
      signal.removeEventListener('abort', onAbort)
      reject(error)
    }
    pending.set(sessionId, ask)
    sync()
  })
}

export const respondToUserAsk = (sessionId: string, answer: string) => {
  const ask = pending.get(sessionId)
  if (!ask) {
    return
  }
  pending.delete(sessionId)
  sync()
  ask.resolve(answer.trim() || '用户选择跳过回答')
}

export const skipUserAsk = (sessionId: string) => {
  respondToUserAsk(sessionId, '用户选择跳过回答')
}
