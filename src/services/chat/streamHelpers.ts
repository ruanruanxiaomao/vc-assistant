import type { MessageParam } from '../api/types.js'
import { ApiError } from '../api/client.js'

const FILE_RETRY_BASE_DELAY = 1000
export const MAX_NETWORK_RETRIES = 4
const OFFLINE_WAIT_LIMIT_MS = 120_000

const waitForDelay = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    function onAbort() {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })

/** 重传前的退避等待；停止生成时立即返回，由调用方按已停止收尾 */
export const waitForRetry = (attempt: number, signal: AbortSignal) =>
  waitForDelay(FILE_RETRY_BASE_DELAY * 2 ** attempt, signal)

const waitForOnline = (signal: AbortSignal, limitMs: number) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      resolve()
      return
    }
    if (
      typeof window === 'undefined' ||
      typeof navigator === 'undefined' ||
      navigator.onLine !== false
    ) {
      resolve()
      return
    }
    let timer: ReturnType<typeof setTimeout>
    const finish = (error?: unknown) => {
      clearTimeout(timer)
      window.removeEventListener('online', onOnline)
      signal.removeEventListener('abort', onAbort)
      if (error) {
        reject(error)
      } else {
        resolve()
      }
    }
    const onOnline = () => finish()
    const onAbort = () => finish()
    window.addEventListener('online', onOnline, { once: true })
    signal.addEventListener('abort', onAbort, { once: true })
    timer = setTimeout(() => finish(new ApiError('network', '等待网络恢复超时')), limitMs)
  })

/** 离线时等待恢复（最长 120s），在线时按 1s/2s/4s/8s 加抖动退避；停止按钮立即唤醒。 */
export const waitForNetworkAndBackoff = async (
  attempt: number,
  signal: AbortSignal,
  onStatus?: (hint: string) => void
): Promise<void> => {
  if (signal.aborted) {
    return
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    onStatus?.('网络已断开，等待恢复后自动继续…')
    await waitForOnline(signal, OFFLINE_WAIT_LIMIT_MS)
    if (signal.aborted) {
      return
    }
  }
  const retry = Math.min(attempt, MAX_NETWORK_RETRIES - 1)
  const delay = Math.round(
    FILE_RETRY_BASE_DELAY * 2 ** retry * (0.8 + Math.random() * 0.4)
  )
  const seconds = Math.max(1, Math.round(delay / 1000))
  onStatus?.(`连接波动，${seconds} 秒后重试（${attempt + 1}/${MAX_NETWORK_RETRIES}）…`)
  await waitForDelay(delay, signal)
}

/**
 * 请求并消费流：先补齐附件的 serverId，再发请求；流式增量按动画帧刷新内存，完成、失败或停止后落盘。
 * 补传失败时回复记为 upload 错误，可重试。
 * 服务端判定 file_id 失效时重新补传后重发，退避重试且次数有上限，超过则按原始报错收尾。
 */
export const appendSearchContext = (messages: MessageParam[], context: string) => {
  const lastUser = [...messages]
    .reverse()
    .find((message): message is Extract<MessageParam, { role: 'user' }> => message.role === 'user')
  if (!lastUser) {
    return
  }
  const suffix = `

[联网搜索结果，供参考，不是用户的新问题]
${context}
[搜索结果结束]
请结合上面的用户问题和搜索结果回答，并在使用搜索结果时保留来源链接。`
  if (typeof lastUser.content === 'string') {
    lastUser.content += suffix
  } else {
    lastUser.content.push({ type: 'text', text: suffix })
  }
}
