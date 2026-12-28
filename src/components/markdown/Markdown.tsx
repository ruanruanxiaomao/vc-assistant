import { memo, useEffect, useMemo, useRef } from 'react'
import type { Source } from '../../services/chat/view.js'
import { splitStableMarkdownBlocks } from '../../services/markdown/splitBlocks.js'
import { toMdAst, type StreamFadeSegment } from '../../services/markdown/parse.js'
import { useScrollToBottom } from '../messages/scrollContext.js'
import { MarkdownAstRenderer } from './MarkdownAstRenderer.js'
import { useThrottleMarkdownRender } from './useThrottleMarkdownRender.js'
import './markdown.css'
import './highlight.css'

/** 新增片段保留淡入动画的时长；更早的片段不再包动画节点，避免重播历史 */
const FADE_RETENTION_MS = 360

type FadeSegment = StreamFadeSegment & { at: number }

type StreamFadeState = {
  key: string
  text: string | null
  segments: FadeSegment[]
}

/**
 * 按「相对上次新增的文本」切出淡入片段：
 * 只在流式追加（text 以前一次内容开头）时生成，普通重渲染、reduced-motion 由 CSS 兜底。
 */
const useStreamFadeSegments = (
  text: string,
  loading: boolean,
  cacheKey: string
): StreamFadeSegment[] => {
  const stateRef = useRef<StreamFadeState>({ key: cacheKey, text: null, segments: [] })
  if (stateRef.current.key !== cacheKey) {
    stateRef.current = { key: cacheKey, text: null, segments: [] }
  }
  const previous = stateRef.current
  const now = Date.now()
  let segments: FadeSegment[] = []
  if (loading && text) {
    if (previous.text === null) {
      segments = [{ start: 0, end: text.length, key: `0-${text.length}`, at: now }]
    } else if (text === previous.text) {
      segments = previous.segments
    } else if (text.length > previous.text.length && text.startsWith(previous.text)) {
      segments = [
        ...previous.segments.filter((segment) => now - segment.at <= FADE_RETENTION_MS),
        {
          start: previous.text.length,
          end: text.length,
          key: `${previous.text.length}-${text.length}`,
          at: now,
        },
      ]
    } else {
      segments = []
    }
  }
  stateRef.current = {
    key: cacheKey,
    text: loading ? text : null,
    segments: loading ? segments : [],
  }
  return segments
}

/** 已闭合的稳定块：内容不变即永远不重解析 AST、不重渲染 */
const StableMarkdownBlock = memo(function StableMarkdownBlock({
  content,
  className,
  disableLink,
  sources,
  onUpdate = () => {},
}: {
  content: string
  className?: string
  disableLink: boolean
  sources?: Source[]
  onUpdate?: () => void
}) {
  const ast = useMemo(
    () => (content ? toMdAst(content, { sources, disableLink }) : null),
    [content, sources, disableLink]
  )
  return ast ? (
    <MarkdownAstRenderer className={className} ast={ast} loading={false} onUpdate={onUpdate} />
  ) : null
})

/**
 * 渲染链路：流式态闭合块冻结 + 尾块节流解析 → AST → 渲染；
 * 传入 sources 时把正文里的 [citation:N] 渲染为角标；末尾新增文本淡入并绘制内联光标。
 */
export const Markdown = memo(function Markdown({
  content,
  loading,
  cacheKey,
  className,
  disableLink,
  sources,
  onRender,
  marginToc = false,
}: {
  content: string
  loading: boolean
  cacheKey: string
  className?: string
  disableLink: boolean
  sources?: Source[]
  onRender?: () => void
  marginToc?: boolean
}) {
  const scrollToBottom = useScrollToBottom()
  const canSplit = loading && !marginToc
  const { stableBlocks, tail } = useMemo(
    () => (canSplit ? splitStableMarkdownBlocks(content) : { stableBlocks: [], tail: content }),
    [canSplit, content]
  )
  const throttledText = useThrottleMarkdownRender(tail, canSplit)
  const streamFade = useStreamFadeSegments(
    throttledText,
    canSplit,
    `${cacheKey}:tail:${stableBlocks.length}`
  )
  const ast = useMemo(
    () =>
      throttledText ? toMdAst(throttledText, { sources, disableLink, streamFade }) : null,
    [throttledText, sources, disableLink, streamFade]
  )
  const onRenderRef = useRef(onRender)
  onRenderRef.current = onRender
  useEffect(() => {
    onRenderRef.current?.()
  }, [throttledText, stableBlocks.length])
  return (
    <>
      {stableBlocks.map((block, index) => (
        <StableMarkdownBlock
          key={`${cacheKey}:stable:${index}`}
          content={block}
          className={className}
          sources={sources}
          disableLink={disableLink}
          onUpdate={scrollToBottom}
        />
      ))}
      {ast ? (
        <MarkdownAstRenderer
          key={`${cacheKey}:${canSplit ? 'tail' : 'full'}`}
          className={className}
          ast={ast}
          loading={canSplit}
          onUpdate={scrollToBottom}
          marginToc={marginToc}
        />
      ) : null}
    </>
  )
})
