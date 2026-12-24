import { streamMessage } from '../api/client.js'
import { streamOpenAiChat } from '../api/openai.js'
import type { MessageParam, MessageStreamEvent } from '../api/types.js'
import { useSettings } from '../settings.js'
import {
  applyMemoryCandidate,
  markReplyProcessed,
  shouldExtractMemory,
  wasReplyProcessed,
} from './memory.js'
import type { MemoryCandidate, MemoryType } from './types.js'

const EXTRACTION_SYSTEM = `你是长期记忆提取器。只从用户与助手的本轮对话中提取值得跨会话保留的新信息。
允许的类型：preference（偏好）、fact（事实）、project（项目/目标）、event（有时间的事件）、procedure（用户希望沿用的做法）。
不要保存密码、API Key、证件号、手机号等敏感信息；不要保存一次性请求、寒暄、模型自己的观点或未经用户确认的推测。
自动提取只允许 action 为 add；不要输出 update 或 delete（修改/删除长期记忆需要用户确认）。
最多输出 5 条。只返回 JSON，格式：{"memories":[{"action":"add","type":"fact","text":"简洁事实"}]}`

const MEMORY_TYPES = new Set<MemoryType>(['preference', 'fact', 'project', 'event', 'procedure'])

const parseCandidates = (raw: string): MemoryCandidate[] => {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start < 0 || end <= start) {
      return []
    }
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1))
    } catch {
      return []
    }
  }
  if (!parsed || typeof parsed !== 'object' || !('memories' in parsed)) {
    return []
  }
  const memories = (parsed as { memories?: unknown }).memories
  if (!Array.isArray(memories)) {
    return []
  }
  return memories
    .slice(0, 5)
    .map((item): MemoryCandidate | null => {
      if (!item || typeof item !== 'object') {
        return null
      }
      const value = item as Record<string, unknown>
      const action = value.action
      const type = value.type
      const text = typeof value.text === 'string' ? value.text.trim() : ''
      if (action !== 'add' || !MEMORY_TYPES.has(type as MemoryType) || !text) {
        return null
      }
      return {
        action: 'add',
        type: type as MemoryType,
        text,
      }
    })
    .filter((item): item is MemoryCandidate => item !== null)
}

const collectText = async (events: AsyncGenerator<MessageStreamEvent>) => {
  let text = ''
  for await (const event of events) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      text += event.delta.text
    }
  }
  return text
}

export const runMemoryExtraction = async ({
  question,
  answer,
  sessionId,
  messageId,
  spaceId,
}: {
  question: string
  answer: string
  sessionId: string
  messageId: string
  spaceId?: string
}) => {
  const settings = useSettings.getState()
  if (settings.memoryMode !== 'auto' || !question.trim() || !answer.trim()) {
    return 0
  }
  const payload = [
    `当前日期：${new Date().toLocaleDateString('zh-CN')}`,
    `用户：${question.slice(0, 4000)}`,
    `助手：${answer.slice(0, 4000)}`,
  ].join('\n\n')
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 25_000)
  try {
    const raw =
      settings.apiProtocol === 'deepseek'
        ? await collectText(
            streamMessage(
              settings.apiKey ?? '',
              {
                model: settings.apiModel || 'deepseek-flash',
                system: EXTRACTION_SYSTEM,
                messages: [{ role: 'user', content: payload }] as MessageParam[],
                thinking: { type: 'disabled' },
                tools: [],
                safety_check: { level: 'high' },
              },
              controller.signal,
              settings.apiBaseUrl
            )
          )
        : await collectText(
            streamOpenAiChat(
              {
                baseUrl: settings.apiBaseUrl,
                apiKey: settings.apiKey ?? '',
                model: settings.apiModel || 'deepseek-flash',
                sessionId,
                maxContextTokens: 12_000,
                contextStrategy: 'truncate',
              },
              {
                system: EXTRACTION_SYSTEM,
                messages: [{ role: 'user', content: payload }],
                thinking: false,
                search: false,
                disableServerTools: true,
              },
              controller.signal
            )
          )
    const candidates = parseCandidates(raw)
    let applied = 0
    for (const candidate of candidates) {
      try {
        const written = await applyMemoryCandidate(candidate, { sessionId, messageId, spaceId })
        if (written) {
          applied += 1
        }
      } catch {
        // 单条记忆不合法不影响其他候选。
      }
    }
    return applied
  } finally {
    window.clearTimeout(timer)
  }
}

export const queueMemoryExtraction = ({
  question,
  answer,
  sessionId,
  messageId,
  spaceId,
}: {
  question: string
  answer: string
  sessionId: string
  messageId: string
  spaceId?: string
}) => {
  if (useSettings.getState().memoryMode !== 'auto' || wasReplyProcessed(messageId)) {
    return
  }
  if (!shouldExtractMemory(question, sessionId)) {
    return
  }
  markReplyProcessed(messageId)
  void runMemoryExtraction({ question, answer, sessionId, messageId, spaceId }).catch(() => {
    // 记忆提取失败不打断聊天，也不在后台重复消耗模型额度。
  })
}
