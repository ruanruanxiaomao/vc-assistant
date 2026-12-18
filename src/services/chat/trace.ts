import type { AgentToolTraceEntry } from '../agent/agent.js'
import { sanitizeUntrusted } from '../security/untrusted.js'

/** 单轮进入下一轮上下文的工具记录上限，防止长任务把会话撑爆。 */
export const MAX_TRACE_CONTEXT_CHARS = 12_000

/**
 * 把 Agent 工具调用记录整理成纯文本，供历史上下文和滚动摘要使用。
 * 只保留最近的条目，超长时从最旧的开始丢弃，保证最近的工具结果优先进入上下文。
 */
export const formatAgentTrace = (
  trace: AgentToolTraceEntry[] | undefined,
  limit = MAX_TRACE_CONTEXT_CHARS
) => {
  if (!trace || trace.length === 0) {
    return ''
  }
  const lines: string[] = []
  let used = 0
  for (let index = trace.length - 1; index >= 0; index -= 1) {
    const entry = trace[index]
    /* 工具结果统一按不可信内容处理：去注入话术、截断，避免回灌污染下一轮。 */
    const result = sanitizeUntrusted(entry.result, 1600)
    const line = `${index + 1}. ${entry.name}(${entry.arguments}) → ${
      entry.failed ? '失败：' : ''
    }${result}`
    if (used + line.length > limit) {
      const remaining = limit - used
      if (remaining > 120) {
        lines.unshift(`${line.slice(0, remaining)}…`)
      }
      break
    }
    lines.unshift(line)
    used += line.length
  }
  return lines.join('\n')
}
