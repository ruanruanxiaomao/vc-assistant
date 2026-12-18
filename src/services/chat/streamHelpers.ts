import type { MessageParam } from '../api/types.js'

const FILE_RETRY_BASE_DELAY = 1000

/** 重传前的退避等待；停止生成时立即返回，由调用方按已停止收尾 */
export const waitForRetry = (attempt: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    function onAbort() {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(
      () => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      },
      FILE_RETRY_BASE_DELAY * 2 ** attempt
    )
    signal.addEventListener('abort', onAbort, { once: true })
  })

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
