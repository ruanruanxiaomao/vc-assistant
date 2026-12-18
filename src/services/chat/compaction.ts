import { estimateTokens } from '../api/openai.js'
import { completeText } from '../api/completeText.js'
import { useSettings } from '../settings.js'
import { getVisibleMessages } from './branches.js'
import { formatAgentTrace } from './trace.js'
import type { ContextCompaction, Message, Session } from './types.js'

const COMPACTION_SYSTEM = `你是对话上下文压缩器。把较早的对话整理成一份可供后续轮次继续工作的结构化摘要。
必须保留：用户目标与约束、已确认决定、关键事实/数字/日期/文件名、已完成事项、未完成事项与下一步、失败过的方案、需要原样保留的短引用。
不要编造，不要保存密码、API Key、证件号等敏感信息。输出简洁 Markdown，不超过 1200 字，使用这些标题：
## 目标与约束
## 已确认决定
## 关键事实与文件
## 已完成
## 未完成与下一步
## 失败尝试
只输出摘要正文，不要解释过程。`

const MAX_TRANSCRIPT_CHARS = 30_000
const MAX_SUMMARY_CHARS = 6_000

const messageText = (message: Message) => {
  if (message.role === 'user') {
    return message.content
  }
  const blocks = message.blocks
    .flatMap((block) => {
      if (block.type === 'text') {
        return [block.text]
      }
      return block.type === 'thinking' && block.kind === 'tool' ? [block.thinking] : []
    })
    .join('\n')
  const trace = formatAgentTrace(message.agentTrace)
  const speaker =
    message.role === 'assistant' && message.participantName ? `[${message.participantName}]\n` : ''
  return `${speaker}${blocks}${trace ? `\n【工具调用记录】\n${trace}` : ''}`
}

const summarize = async (
  existing: string,
  transcript: string,
  sessionId: string,
  signal: AbortSignal
) => {
  const payload = [existing ? `此前摘要：\n${existing}` : '', `新增较早对话：\n${transcript}`]
    .filter(Boolean)
    .join('\n\n')
  const raw = await completeText(COMPACTION_SYSTEM, payload, signal, sessionId)
  return raw
    .trim()
    .replace(/^```(?:markdown)?\s*/i, '')
    .replace(/\s*```$/, '')
    .slice(0, MAX_SUMMARY_CHARS)
}

/**
 * 按时间顺序把候选消息切成不超过 maxChars 的 transcript 批次；单条超长消息按字符切片，
 * 保证所有消息都至少进入一个批次。
 */
export const buildCompactionTranscriptBatches = (
  messages: Message[],
  maxChars = MAX_TRANSCRIPT_CHARS
): string[] => {
  const batches: string[] = []
  let pending: string[] = []
  let pendingChars = 0
  const flush = () => {
    if (pending.length === 0) {
      return
    }
    batches.push(pending.join('\n\n'))
    pending = []
    pendingChars = 0
  }
  for (const message of messages) {
    const line = `${message.role === 'user' ? '用户' : '助手'}：${messageText(message)}`
    if (line.length > maxChars) {
      flush()
      for (let start = 0; start < line.length; start += maxChars) {
        batches.push(line.slice(start, start + maxChars))
      }
      continue
    }
    if (pending.length > 0 && pendingChars + line.length + 2 > maxChars) {
      flush()
    }
    pending.push(line)
    pendingChars += line.length + 2
  }
  flush()
  return batches
}

/**
 * 按批次顺序摘要全部候选消息，保证每一条都会进入摘要，而不是只截取最后一段 transcript 后
 * 却把更早的消息也标记为已压缩。
 */
const summarizeCandidates = async (
  existing: string,
  messages: Message[],
  sessionId: string,
  signal: AbortSignal
) => {
  let summary = existing
  const merge = async (transcript: string) => {
    const next = await summarize(summary, transcript, sessionId, signal)
    if (next) {
      summary = next
    }
  }
  for (const batch of buildCompactionTranscriptBatches(messages)) {
    await merge(batch)
  }
  return summary
}

/** 按保留最近原文轮数切出可摘要的较早消息；只在有新增完整轮次时返回。 */
export const compactionCandidate = (
  session: Session,
  recentTurns: number
): { messages: Message[]; existing?: ContextCompaction } | null => {
  const visible = getVisibleMessages(session)
  let cut = visible.length - Math.max(2, recentTurns * 2)
  while (cut > 0 && visible[cut - 1]?.role === 'user') {
    cut -= 1
  }
  if (cut <= 0) {
    return null
  }
  const stored = session.compaction
  const existingIndex = stored
    ? visible.findIndex((message) => message.id === stored.throughMessageId)
    : -1
  const existing = stored && existingIndex >= 0 ? stored : undefined
  const start = existingIndex >= 0 ? existingIndex + 1 : 0
  const messages = visible.slice(start, cut)
  if (messages.length < 2) {
    return null
  }
  return { messages, existing }
}

export const shouldCompactSession = (session: Session) => {
  const settings = useSettings.getState()
  if (settings.contextStrategy !== 'compress' || settings.contextLimit <= 0) {
    return false
  }
  const visible = getVisibleMessages(session)
  if (visible.length < Math.max(4, settings.contextRecentTurns * 2 + 2)) {
    return false
  }
  const latestAssistant = [...visible].reverse().find((message) => message.role === 'assistant')
  const usedTokens =
    latestAssistant?.contextUsage?.usedTokens ??
    visible.reduce((total, message) => total + estimateTokens(messageText(message)), 0) +
      estimateTokens(settings.systemPrompt)
  return usedTokens >= (settings.contextLimit * settings.contextCompactionThreshold) / 100
}

export const createContextCompaction = async (
  session: Session,
  signal: AbortSignal
): Promise<ContextCompaction | null> => {
  const settings = useSettings.getState()
  const candidate = compactionCandidate(session, settings.contextRecentTurns)
  if (!candidate) {
    return null
  }
  const summary = await summarizeCandidates(
    candidate.existing?.summary ?? '',
    candidate.messages,
    session.id,
    signal
  )
  if (!summary) {
    return null
  }
  const through = candidate.messages.at(-1)
  if (!through) {
    return null
  }
  return {
    summary,
    throughMessageId: through.id,
    messageIds: [
      ...(candidate.existing?.messageIds ?? []),
      ...candidate.messages.map((message) => message.id),
    ],
    createdAt: Date.now(),
    tokens: estimateTokens(summary),
    sourceTokens: candidate.messages.reduce(
      (total, message) => total + estimateTokens(messageText(message)),
      0
    ),
  }
}

/** 应用摘要：返回摘要之后仍需逐条发送的最近原文。 */
export const applyContextCompaction = (history: Message[], compaction?: ContextCompaction) => {
  if (!compaction) {
    return { history, summary: '', dropped: 0 }
  }
  const index = history.findIndex((message) => message.id === compaction.throughMessageId)
  if (index < 0) {
    return { history, summary: '', dropped: 0 }
  }
  return {
    history: history.slice(index + 1),
    summary: compaction.summary,
    dropped: compaction.messageIds.length,
  }
}
