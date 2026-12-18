import type { KeyboardEvent, MouseEvent } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { useChatStore } from '../../services/chat/store.js'
import { buildReplyView, type Source } from '../../services/chat/view.js'
import { HoverCard, type HoverCardTrigger } from './HoverCard.js'
import { SourceCard } from './SourceCard.js'
import { useSearchPanel } from './searchPanelState.js'

const sameSource = (a: Source, b: Source) =>
  a.url === b.url &&
  a.title === b.title &&
  a.siteName === b.siteName &&
  a.publishedAt === b.publishedAt &&
  a.snippet === b.snippet &&
  a.siteIcon === b.siteIcon &&
  a.index === b.index

/** 从当前回复的真实数据还原完整来源列表；找不到上下文时只展示角标自身来源。 */
const getCitationSources = (source: Source) => {
  const panel = useSearchPanel.getState()
  if (panel.sources.includes(source)) {
    return panel.sources
  }
  const { activeId, sessionCache, streaming } = useChatStore.getState()
  if (activeId === null || !Object.hasOwn(sessionCache, activeId)) {
    return [source]
  }
  const session = sessionCache[activeId]
  const messages = getVisibleMessages(session)
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.role !== 'assistant') {
      continue
    }
    const view = buildReplyView(message, Object.hasOwn(streaming, session.id))
    if (view.sources.some((candidate) => sameSource(candidate, source))) {
      return view.sources
    }
  }
  return [source]
}

/**
 * 正文里的 [citation:N] 数字角标：悬停预览来源，点击打开搜索来源面板。
 * 角标使用带 button 角色的 span，可嵌入链接文字。样式由 .ds-markdown-cite 提供。
 */
export const CitationLink = ({ source }: { source: Source }) => {
  const t = useTranslate()
  const open = (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
    event.preventDefault()
    event.stopPropagation()
    useSearchPanel.setState({
      entry: `citation-${source.index}-${source.url}`,
      sources: getCitationSources(source),
    })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      open(event)
    }
  }
  const renderTrigger: HoverCardTrigger = ({ domRef, domProps }) => (
    <span
      ref={domRef}
      className="ds-markdown-cite"
      {...domProps}
      role="button"
      tabIndex={0}
      aria-haspopup="dialog"
      aria-label={`${t('searchResult')} ${source.index}`}
      onClick={open}
      onKeyDown={onKeyDown}
    >
      {source.index}
    </span>
  )
  return (
    <HoverCard renderTrigger={renderTrigger}>
      <SourceCard source={source} variant="preview" />
    </HoverCard>
  )
}
