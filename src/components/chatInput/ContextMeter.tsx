import clsx from 'clsx'
import { memo, useMemo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useIsMobile } from '../../app/viewport.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { useChatStore } from '../../services/chat/store.js'
import type { AssistantMessage, Message, Session } from '../../services/chat/types.js'
import { estimateTokens } from '../../services/api/openai.js'
import { formatAgentTrace } from '../../services/chat/trace.js'
import { useSettings } from '../../services/settings.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { useAnchoredPosition, useDismiss } from '../base/anchored.js'
import { formatTokens } from '../../utils/format.js'
import { ContextUsageSheet, type ContextUsageDetails } from './ContextUsageSheet.js'
import styles from './ContextMeter.module.css'

const lastAssistant = (messages: Message[] | undefined) =>
  [...(messages ?? [])]
    .reverse()
    .find((message): message is AssistantMessage => message.role === 'assistant')

type SessionTotals = { input: number; output: number; cached: number }

type TokenSnapshot = {
  sessionId: string | null
  messageCount: number
  systemPrompt: string
  compactedThroughId: string | undefined
  estimatedTokens: number
  compactedTokens: number
  sessionTotals: SessionTotals
}

const computeTokenSnapshot = (
  session: Session | undefined,
  sessionId: string | null,
  systemPrompt: string,
  visibleMessages: Message[],
  activeCompactionIndex: number | null
): TokenSnapshot => {
  const base = estimateTokens(systemPrompt)
  const estimatedTokens =
    base +
    visibleMessages.reduce((total, message) => total + estimateTokens(messageText(message)), 0)
  const compaction = session?.compaction
  const compactedTokens =
    !compaction || activeCompactionIndex === null
      ? estimatedTokens
      : base +
        estimateTokens(compaction.summary) +
        visibleMessages
          .slice(activeCompactionIndex + 1)
          .reduce((total, message) => total + estimateTokens(messageText(message)), 0)
  const sessionTotals: SessionTotals = { input: 0, output: 0, cached: 0 }
  for (const message of session?.messages ?? []) {
    if (message.role !== 'assistant' || !message.usage) {
      continue
    }
    sessionTotals.input += message.usage.input_tokens
    sessionTotals.output += message.usage.output_tokens
    sessionTotals.cached += message.usage.cache_read_input_tokens
  }
  return {
    sessionId,
    messageCount: session?.messages.length ?? 0,
    systemPrompt,
    compactedThroughId: compaction?.throughMessageId,
    estimatedTokens,
    compactedTokens,
    sessionTotals,
  }
}

export const ContextMeter = memo(function ContextMeter({
  sessionId,
}: {
  sessionId: string | null
}) {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const [sheetOpen, setSheetOpen] = useState(false)
  const { anchorRef, floatingRef, position } = useAnchoredPosition<HTMLSpanElement, HTMLDivElement>(
    sheetOpen && !isMobile,
    { side: 'top', align: 'end', offset: 8 }
  )
  useDismiss(sheetOpen, [anchorRef, floatingRef], () => setSheetOpen(false))
  const limit = useSettings((state) => state.contextLimit)
  const strategy = useSettings((state) => state.contextStrategy)
  const systemPrompt = useSettings((state) => state.systemPrompt)
  const streaming = useChatStore(
    (state) => sessionId !== null && Object.hasOwn(state.streaming, sessionId)
  )
  const session = useChatStore((state) => (sessionId ? state.sessionCache[sessionId] : undefined))
  const lastReply = lastAssistant(session?.messages)
  const contextError = lastReply?.error?.kind === 'context'
  const storedUsage = lastReply?.contextUsage
  // 设置改变后旧快照的上限已失效，不能继续显示旧百分比。
  const contextUsage = storedUsage?.limit === limit ? storedUsage : undefined
  const compaction = session?.compaction
  const visibleMessages = useMemo(() => (session ? getVisibleMessages(session) : []), [session])
  const activeCompaction = useMemo(() => {
    if (!compaction) {
      return null
    }
    const index = visibleMessages.findIndex((message) => message.id === compaction.throughMessageId)
    return index >= 0 ? { index } : null
  }, [compaction, visibleMessages])
  const tokenSnapshotRef = useRef<TokenSnapshot | null>(null)
  const tokenSnapshot = useMemo(() => {
    const previous = tokenSnapshotRef.current
    if (
      streaming &&
      previous &&
      previous.sessionId === sessionId &&
      previous.messageCount === (session?.messages.length ?? 0) &&
      previous.systemPrompt === systemPrompt &&
      previous.compactedThroughId === compaction?.throughMessageId
    ) {
      return previous
    }
    const next = computeTokenSnapshot(
      session,
      sessionId,
      systemPrompt,
      visibleMessages,
      activeCompaction?.index ?? null
    )
    tokenSnapshotRef.current = next
    return next
  }, [
    activeCompaction?.index,
    compaction?.throughMessageId,
    session,
    sessionId,
    streaming,
    systemPrompt,
    visibleMessages,
  ])
  const estimatedTokens = tokenSnapshot.estimatedTokens
  const compactedTokens = tokenSnapshot.compactedTokens
  const sessionTotals = tokenSnapshot.sessionTotals

  const usedTokens = activeCompaction
    ? compactedTokens
    : (contextUsage?.usedTokens ?? estimatedTokens)
  const breakdown = contextUsage?.breakdown
  const usage = lastReply?.usage
  const promptTokens = usage?.input_tokens ?? 0
  const cachedTokens = usage?.cache_read_input_tokens ?? 0
  const cachePercent =
    promptTokens > 0 ? Math.min(100, Math.round((cachedTokens / promptTokens) * 100)) : 0
  const rawPercent = limit > 0 ? (usedTokens / limit) * 100 : 0
  const percent = Math.min(100, rawPercent)
  const mode: ContextUsageDetails['mode'] = activeCompaction
    ? 'compressed'
    : (contextUsage?.mode ?? 'normal')
  const dropped = Math.max(
    activeCompaction ? (compaction?.messageIds.length ?? 0) : 0,
    contextUsage?.droppedMessages ?? 0
  )
  const approximate = !contextUsage || Boolean(activeCompaction)
  const percentLabel =
    limit === 0
      ? '不限'
      : rawPercent === 0
        ? '0%'
        : rawPercent < 0.1
          ? '<0.1%'
          : rawPercent < 10
            ? `${rawPercent.toFixed(1)}%`
            : `${Math.round(rawPercent)}%`
  const status = contextError
    ? '上限过小，请调高'
    : limit === 0
      ? '不限制'
      : mode === 'compressed'
        ? `已压缩 ${dropped} 条早期消息`
        : mode === 'truncated'
          ? `已截断 ${dropped} 条早期消息`
          : approximate && rawPercent >= 100
            ? strategy === 'compress'
              ? '预计压缩'
              : '预计截断'
            : rawPercent >= 85
              ? '接近上限'
              : '正常'
  const tone = contextError
    ? 'danger'
    : rawPercent >= 95
      ? 'danger'
      : rawPercent >= 75
        ? 'warning'
        : 'normal'
  const ringPercent = usedTokens > 0 && percent < 1 ? 1 : percent
  const details: ContextUsageDetails = {
    percent,
    rawPercent,
    percentLabel,
    usedTokens,
    limit,
    approximate,
    status,
    mode,
    hasUsage: Boolean(usage),
    promptTokens,
    outputTokens: usage?.output_tokens ?? 0,
    cachedTokens,
    cachePercent,
    breakdown,
    compactedCount: activeCompaction && compaction ? compaction.messageIds.length : 0,
    compactedTokens: activeCompaction && compaction ? compaction.tokens : 0,
    droppedCount: dropped,
    strategy,
    sessionTotals,
  }

  return (
    <>
      <span ref={anchorRef} className={styles.anchor}>
        <button
          type="button"
          className={styles.meter}
          title={`${approximate ? '估算' : '本轮'}上下文：约 ${formatTokens(usedTokens)}${
            limit > 0 ? ` / ${formatTokens(limit)} tokens` : ' tokens'
          } · ${status}${activeCompaction && compaction ? ` · 摘要约 ${formatTokens(compaction.tokens)} tokens` : ''}${
            breakdown
              ? ` · 系统 ${formatTokens(breakdown.system)} · 对话与工具 ${formatTokens(
                  breakdown.messages
                )}${breakdown.tools > 0 ? ` · 工具定义 ${formatTokens(breakdown.tools)}` : ''}${
                  breakdown.images > 0
                    ? ` · 图片 ${breakdown.images} 张（约 ${formatTokens(breakdown.imageTokens)}）`
                    : ''
                }`
              : ''
          }${promptTokens > 0 ? ` · 上次请求实际输入 ${formatTokens(promptTokens)}` : ''}${
            promptTokens > 0
              ? cachedTokens > 0
                ? ` · 缓存命中 ${formatTokens(cachedTokens)}（${cachePercent}%）`
                : ' · 缓存未命中'
              : ''
          }${
            sessionTotals.input > 0
              ? ` · 会话累计 输入 ${formatTokens(sessionTotals.input)} · 输出 ${formatTokens(
                  sessionTotals.output
                )}${sessionTotals.cached > 0 ? ` · 缓存 ${formatTokens(sessionTotals.cached)}` : ''}`
              : ''
          }${limit === 0 ? '' : ` · 达上限后${strategy === 'compress' ? '压缩' : '截断'}`}`}
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen((open) => !open)}
        >
          <svg className={styles.ring} viewBox="0 0 16 16" aria-hidden="true">
            <circle className={styles.ringTrack} cx="8" cy="8" r="6" />
            <circle
              className={clsx(
                styles.ringFill,
                tone === 'warning' && styles.ringFillWarning,
                tone === 'danger' && styles.ringFillDanger
              )}
              cx="8"
              cy="8"
              r="6"
              pathLength={100}
              strokeDasharray={`${ringPercent} 100`}
            />
          </svg>
          <span className={styles.label}>{t('contextUsageFooter', { percent: percentLabel })}</span>
        </button>
      </span>
      <ContextUsageSheet
        open={sheetOpen}
        mobile={isMobile}
        position={position}
        floatingRef={floatingRef}
        details={details}
        onClose={() => setSheetOpen(false)}
        onOpenSettings={() => {
          setSheetOpen(false)
          openSettings('model')
        }}
      />
    </>
  )
})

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
  return trace ? `${blocks}\n【工具调用记录】\n${trace}` : blocks
}
