import { useTranslate } from '../../i18n/index.js'
import clsx from 'clsx'
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  IconBrowseOutline16,
  IconBrowseWarningOutline16,
  IconChevronDownOutline14,
  IconCheckedOutline14,
  IconCloseFill14,
  IconCode16,
  IconLinkOutline16,
  IconRightUpOutline14,
  IconSearchOutline16,
  IconSearchWarningOutline16,
  IconThinkOutline16,
} from '../base/icons.js'
import type { AssistantMessage } from '../../services/chat/types.js'
import {
  getTotalThinkingSeconds,
  isDeepSearchKind,
  isImageSearchKind,
  type AgentToolStep,
  type FindStep,
  type OpenStep,
  type PageItem,
  type ReadLinkStep,
  type ReplyView,
  type SearchStep,
  type Source,
  type Step,
  type ThinkingStep,
} from '../../services/chat/view.js'
import { Tooltip } from '../base/Tooltip.js'
import { Markdown } from '../markdown/Markdown.js'
import { SiteThumbnails } from '../search/SiteLogo.js'
import { toggleSearchPanel, useSearchPanel } from '../search/searchPanelState.js'
import styles from './ReplyArea.module.css'
import './thinking.markdown.css'

/** 返回当前时间戳，进行中时按 interval 刷新；0.1s 计时与搜索词轮换共用 */
const useNow = (active: boolean, interval: number) => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) {
      return
    }
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), interval)
    return () => clearInterval(timer)
  }, [active, interval])
  return now
}

const LiveDuration = ({ startedAt }: { startedAt?: number }) => {
  const active = startedAt !== undefined
  const now = useNow(active, 100)
  if (startedAt === undefined) {
    return null
  }
  return (
    <span className={styles.liveDuration} aria-hidden="true">
      {(Math.max(0, now - startedAt) / 1000).toFixed(1)}s
    </span>
  )
}

/** 折叠状态下跟随最新内容的单行滚动预览（左缘渐隐） */
const RollingPreview = ({ text }: { text: string }) => {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef(text)
  const [shown, setShown] = useState(text)
  latest.current = text
  // 每 200ms 最多刷新一次预览，避免文本高速到达时像乱码一样狂跳。
  useEffect(() => {
    const timer = window.setInterval(() => {
      setShown((current) => (current === latest.current ? current : latest.current))
    }, 200)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    const el = ref.current
    if (el) {
      el.scrollLeft = el.scrollWidth
    }
  }, [shown])
  if (!text) {
    return null
  }
  return (
    <div ref={ref} className={styles.rollingPreview} aria-hidden="true">
      {shown}
    </div>
  )
}

const RunningDots = () => (
  <span className={styles.runningDots} aria-hidden="true">
    <span />
    <span />
    <span />
  </span>
)

const previewTextOf = (text: string) => text.replace(/\s+/g, ' ').trim()

const thinkingTextOf = (blocks: ThinkingStep['blocks']) =>
  blocks.map((block) => block.thinking).join('')

const livePreviewOfSteps = (steps: Step[]): string => {
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const step = steps[index]
    if (step.type === 'agent_tool' && step.status === 'wip') {
      return step.text
    }
    if (step.type === 'search' && step.status === 'wip') {
      return step.queries.at(-1) ?? ''
    }
    if (step.type === 'read_link' && step.links.length > 0) {
      return step.links.at(-1)?.title ?? ''
    }
    if (step.type === 'thinking') {
      const last = step.blocks.at(-1)
      if (last?.startedAt !== undefined && last.endedAt === undefined) {
        return previewTextOf(thinkingTextOf(step.blocks)).slice(-120)
      }
    }
  }
  return ''
}

/**
 * 思考与工具步骤的时间线：每轮深度思考独立折叠，思考完成且开始调用工具、搜索或输出正文时自动收起；
 * 工具与搜索步骤单独展示，不再混在深度思考正文里。
 */
export const ReplyArea = memo(function ReplyArea({
  message,
  view,
  streaming,
  hasResponse,
}: {
  message: AssistantMessage
  view: ReplyView
  streaming: boolean
  hasResponse: boolean
}) {
  const t = useTranslate()
  const groups = useMemo(() => groupSteps(view.steps), [view.steps])
  // 刚开始/正在生成时展开；历史消息或生成结束后默认收起整列。
  const [open, setOpen] = useState(streaming || !hasResponse)
  const autoCollapsed = useRef(false)

  useEffect(() => {
    if (streaming) {
      autoCollapsed.current = false
      setOpen(true)
      return
    }
    if (!hasResponse || autoCollapsed.current) {
      return
    }
    // 流程结束后先停留一拍，让用户看清最后一步，再平滑收起为一行摘要。
    const timer = window.setTimeout(() => {
      autoCollapsed.current = true
      setOpen(false)
    }, 380)
    return () => window.clearTimeout(timer)
  }, [streaming, hasResponse])

  if (view.steps.length === 0) {
    return null
  }
  // 只有思考、没有工具或搜索时只保留一层折叠，点击一次即可查看完整思维链。
  if (view.steps.length === 1 && view.steps[0].type === 'thinking') {
    return (
      <ThinkingSection
        step={view.steps[0]}
        message={message}
        streaming={streaming}
        hasFollowing={hasResponse}
        standalone
      />
    )
  }
  const thinkingSteps = view.steps.filter((step): step is ThinkingStep => step.type === 'thinking')
  const seconds = streaming ? null : getTotalThinkingSeconds(thinkingSteps, Date.now())
  const title = streaming
    ? t('processRunning')
    : seconds === null
      ? t('processSteps', { count: view.steps.length })
      : t('processStepsWithTime', { count: view.steps.length, seconds })
  const livePreview = streaming ? livePreviewOfSteps(view.steps) : ''

  return (
    <div className={clsx(styles.area, streaming && styles.areaActive)}>
      <div
        className={clsx(styles.processHeader, streaming && styles.processHeaderActive)}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-label={open ? t('processCollapse') : t('processExpand')}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            setOpen((value) => !value)
          }
        }}
      >
        <span className={clsx(styles.titleIcon, streaming && styles.titleIconActive)}>
          <IconThinkOutline16 />
        </span>
        <span className={styles.titleMain}>
          <span className={clsx(styles.processTitle, streaming && styles.shimmer)}>{title}</span>
          {streaming && open ? <RunningDots /> : null}
          {streaming && !open ? <RollingPreview text={livePreview} /> : null}
        </span>
        <span className={clsx(styles.chevron, open && styles.chevronOpen)}>
          <IconChevronDownOutline14 />
        </span>
      </div>
      <div className={clsx(styles.collapse, open && styles.collapseOpen)}>
        <div className={styles.collapseInner}>
          <div className={styles.processBody}>
            {groups.map((group, index) => {
              const hasFollowing = index < groups.length - 1 || hasResponse
              if (group.type === 'tools' && group.steps.length > 1) {
                return (
                  <div className={styles.group} key={group.steps[0].key}>
                    <ToolGroupSection steps={group.steps} />
                  </div>
                )
              }
              const step = group.type === 'tools' ? group.steps[0] : group.step
              return (
                <div className={styles.group} key={stepKey(step, group.index)}>
                  {step.type === 'thinking' ? (
                    <ThinkingSection
                      step={step}
                      message={message}
                      streaming={streaming}
                      hasFollowing={hasFollowing}
                      embedded
                    />
                  ) : (
                    <div className={styles.steps}>
                      <StepItem
                        step={step}
                        message={message}
                        sources={view.sources}
                        streaming={streaming}
                        isLast={group.index === view.steps.length - 1}
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
})

type StepGroup =
  | { type: 'single'; step: Step; index: number }
  | { type: 'tools'; steps: AgentToolStep[]; index: number }

/** 把连续的 Agent 工具步骤合并成一组，避免长任务占满屏幕。 */
const groupSteps = (steps: Step[]): StepGroup[] => {
  const groups: StepGroup[] = []
  steps.forEach((step, index) => {
    if (step.type !== 'agent_tool') {
      groups.push({ type: 'single', step, index })
      return
    }
    const last = groups.at(-1)
    if (last?.type === 'tools') {
      last.steps.push(step)
    } else {
      groups.push({ type: 'tools', steps: [step], index })
    }
  })
  return groups
}

/** 单轮深度思考：结束后有后续步骤或正文时自动折叠，用户仍可手动展开。 */
const ThinkingSection = ({
  step,
  message,
  streaming,
  hasFollowing,
  standalone = false,
  embedded = false,
}: {
  step: ThinkingStep
  message: AssistantMessage
  streaming: boolean
  hasFollowing: boolean
  standalone?: boolean
  embedded?: boolean
}) => {
  const t = useTranslate()
  const [open, setOpen] = useState(true)
  const autoCollapsed = useRef(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)
  const lastBlock = step.blocks.at(-1)
  const active = streaming && lastBlock?.startedAt !== undefined && lastBlock.endedAt === undefined
  const content = useMemo(() => thinkingTextOf(step.blocks), [step.blocks])
  const preview = previewTextOf(content)

  useEffect(() => {
    if (active || !hasFollowing || autoCollapsed.current) {
      return
    }
    const timer = window.setTimeout(() => {
      autoCollapsed.current = true
      setOpen(false)
    }, 380)
    return () => window.clearTimeout(timer)
  }, [active, hasFollowing])

  // 展开且仍在生成时自动跟随到底部；用户向上翻看后暂停跟随，回到底部附近再恢复。
  useEffect(() => {
    if (!open || !active) {
      return
    }
    stickToBottom.current = true
    const frame = requestAnimationFrame(() => {
      const el = contentRef.current
      if (el) {
        el.scrollTop = el.scrollHeight
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [open, active])

  const handleRendered = () => {
    if (!active) {
      return
    }
    const el = contentRef.current
    if (el && stickToBottom.current) {
      el.scrollTop = el.scrollHeight
    }
  }

  const handleScroll = () => {
    const el = contentRef.current
    if (!el) {
      return
    }
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 36
  }

  const toggle = () => setOpen((value) => !value)
  const seconds = getTotalThinkingSeconds([step], Date.now())
  const title = active
    ? t('messageThinking')
    : seconds === null
      ? t('thinkingSwitch')
      : t('messageThinkDuration', { count: seconds })

  return (
    <section
      className={clsx(
        styles.thinkingPanel,
        active && styles.thinkingActive,
        standalone && styles.standalonePanel,
        embedded && styles.embeddedPanel
      )}
    >
      <div
        className={styles.title}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            toggle()
          }
        }}
      >
        <span className={clsx(styles.titleIcon, active && styles.titleIconActive)}>
          <IconThinkOutline16 />
        </span>
        <span className={styles.titleMain}>
          <span className={clsx(styles.titleText, active && styles.shimmer)}>{title}</span>
          {active && !open ? <RollingPreview text={preview} /> : null}
        </span>
        {active ? <LiveDuration startedAt={lastBlock?.startedAt} /> : null}
        <span className={clsx(styles.chevron, open && styles.chevronOpen)}>
          <IconChevronDownOutline14 />
        </span>
      </div>
      <div className={clsx(styles.collapse, open && styles.collapseOpen)}>
        <div className={styles.collapseInner}>
          <div
            ref={contentRef}
            className={clsx(
              styles.thinkingContent,
              'ds-think-content',
              active && styles.thinkingContentActive
            )}
            aria-label={t('thinkingContent')}
            onScroll={handleScroll}
          >
            <Markdown
              content={content}
              loading={active}
              cacheKey={`${message.id}-${step.key}`}
              disableLink
              onRender={handleRendered}
            />
          </div>
        </div>
      </div>
    </section>
  )
}

/** 连续工具步骤的折叠组：执行中展开，结束后自动收起。 */
const ToolGroupSection = ({ steps }: { steps: AgentToolStep[] }) => {
  const t = useTranslate()
  const active = steps.some((step) => step.status === 'wip')
  const [open, setOpen] = useState(active)
  useEffect(() => {
    if (active) {
      setOpen(true)
      return
    }
    const timer = window.setTimeout(() => setOpen(false), 380)
    return () => window.clearTimeout(timer)
  }, [active])
  const summary = steps.at(-1)?.text ?? ''
  const title = active
    ? t('toolGroupRunning', { count: steps.length })
    : t('toolGroupDone', { count: steps.length })
  const toggle = () => setOpen((value) => !value)
  return (
    <section
      className={clsx(styles.thinkingPanel, styles.embeddedPanel, active && styles.thinkingActive)}
    >
      <div
        className={styles.title}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            toggle()
          }
        }}
      >
        <span className={clsx(styles.titleIcon, active && styles.titleIconActive)}>
          <IconCode16 />
        </span>
        <span className={styles.titleMain}>
          <span className={clsx(styles.titleText, active && styles.shimmer)}>{title}</span>
          {active && open ? <RunningDots /> : null}
          {!open ? <RollingPreview text={summary} /> : null}
        </span>
        <span className={clsx(styles.chevron, open && styles.chevronOpen)}>
          <IconChevronDownOutline14 />
        </span>
      </div>
      <div className={clsx(styles.collapse, open && styles.collapseOpen)}>
        <div className={styles.collapseInner}>
          <div className={styles.toolGroupBody}>
            {steps.map((step, index) => (
              <AgentToolRow key={step.key} step={step} isLast={index === steps.length - 1} />
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

const stepKey = (step: Step, index: number) =>
  step.type === 'thinking' ||
  step.type === 'text' ||
  step.type === 'search' ||
  step.type === 'agent_tool'
    ? step.key
    : `${step.type}-${index}`

const StepItem = ({
  step,
  message,
  sources,
  streaming,
  isLast,
}: {
  step: Step
  message: AssistantMessage
  sources: Source[]
  streaming: boolean
  isLast: boolean
}) => {
  switch (step.type) {
    case 'thinking': {
      const lastBlock = step.blocks.at(-1)
      const thinking =
        streaming && lastBlock?.startedAt !== undefined && lastBlock.endedAt === undefined
      return (
        <ContentItem isLast={isLast} active={thinking}>
          <Markdown
            content={thinkingTextOf(step.blocks)}
            loading={thinking}
            cacheKey={`${message.id}-${step.key}`}
            disableLink
          />
        </ContentItem>
      )
    }
    case 'agent_tool':
      return <AgentToolRow step={step} isLast={isLast} />
    case 'text':
      return (
        <ContentItem isLast={isLast} active={false}>
          <Markdown
            content={step.markdown}
            loading={streaming && isLast}
            cacheKey={`${message.id}-${step.key}`}
            disableLink={false}
            sources={sources}
          />
        </ContentItem>
      )
    case 'search':
      return <SearchRow step={step} message={message} streaming={streaming} isLast={isLast} />
    case 'open':
      return <OpenRow step={step} sources={sources} isLast={isLast} />
    case 'find':
      return <FindRow step={step} isLast={isLast} />
    case 'read_link':
      return <ReadLinkRow step={step} isLast={isLast} />
    default:
      return null
  }
}

/** 思考或过程性文字：左侧圆点 + 竖线，小号 markdown */
const ContentItem = ({
  children,
  active,
  isLast,
}: {
  children: ReactNode
  active: boolean
  isLast: boolean
}) => (
  <div className={clsx(styles.content, 'ds-think-content', isLast && styles.lastItem)}>
    <span className={styles.dot}>
      <span className={clsx(styles.dotInner, !active && styles.inactive)} />
    </span>
    {children}
  </div>
)

/** 搜索：普通搜索为「已阅读 N 个网页」，边想边搜为「搜索到 N 个网页」，点击打开搜索结果 */
const SearchRow = ({
  step,
  message,
  streaming,
  isLast,
}: {
  step: SearchStep
  message: AssistantMessage
  streaming: boolean
  isLast: boolean
}) => {
  const t = useTranslate()
  const entry = useSearchPanel((state) => state.entry)
  const wip = step.status === 'wip'
  const now = useNow(wip && step.queries.length > 1, 2000)
  const tick = Math.floor(now / 2000)
  const count = step.results.length
  const clickable = !wip && count > 0
  const panelEntry = `${message.id}-search-${step.key}`
  const failed = step.status === 'failed'
  const interrupted = failed && !streaming && message.status === 'stopped'

  let body: ReactNode
  if (wip) {
    body =
      step.queries.length > 0 ? (
        <>
          <span className={styles.prefix}>{t('toolSearchIntro')}</span>
          <span className={styles.query} key={tick}>
            {step.queries[tick % step.queries.length]}
          </span>
          <RunningDots />
        </>
      ) : (
        <>
          <span>{t(isImageSearchKind(step.kind) ? 'imageSearching' : 'messageSearching')}</span>
          <RunningDots />
        </>
      )
  } else if (interrupted) {
    body = <span>{t('searchStopped')}</span>
  } else if (failed) {
    body = <span>{t('toolSearchFail')}</span>
  } else if (count === 0) {
    body = (
      <span>{t(isDeepSearchKind(step.kind) ? 'toolSearchNoResult' : 'messageSearchNoResult')}</span>
    )
  } else {
    const text = t(
      isDeepSearchKind(step.kind)
        ? count === 1
          ? 'toolSearch1Result'
          : 'toolSearchResults'
        : count === 1
          ? 'messageSearchResult'
          : 'messageSearchResults',
      { count }
    )
    body = (
      <>
        <span className={styles.summary}>{text}</span>
        <SiteThumbnails sources={step.results} />
      </>
    )
  }
  return (
    <div
      className={clsx(
        styles.row,
        !isLast && styles.withLine,
        clickable && styles.clickable,
        entry === panelEntry && styles.active
      )}
      onClick={clickable ? () => toggleSearchPanel(panelEntry, step.results) : undefined}
    >
      <span className={clsx(styles.rowIcon, wip && styles.rowIconActive)}>
        {failed ? <IconSearchWarningOutline16 /> : <IconSearchOutline16 />}
      </span>
      {body}
    </div>
  )
}

/** 工具行外壳：左侧图标，右侧可换行的内容 */
const ToolRow = ({
  icon,
  children,
  isLast,
  active = false,
  failed = false,
}: {
  icon: ReactNode
  children: ReactNode
  isLast: boolean
  active?: boolean
  failed?: boolean
}) => (
  <div
    className={clsx(
      styles.tool,
      !isLast && styles.withLine,
      active && styles.toolActive,
      failed && styles.toolFailedRow
    )}
  >
    <span
      className={clsx(
        styles.rowIcon,
        styles.toolIcon,
        active && styles.rowIconActive,
        failed && styles.rowIconFailed
      )}
    >
      {icon}
    </span>
    <div className={styles.toolBody}>{children}</div>
  </div>
)

/** Agent 工具调用进度：作为独立步骤显示，不与深度思考混排。 */
const AgentToolRow = ({ step, isLast }: { step: AgentToolStep; isLast: boolean }) => {
  const running = step.status === 'wip'
  const failed = step.text.includes('失败') || step.text.includes('错误')
  const searching = step.text.includes('搜索') || step.text.includes('检索')
  const browsing = /浏览|网页|链接|URL|http/i.test(step.text)
  return (
    <ToolRow
      icon={
        failed ? (
          <IconSearchWarningOutline16 />
        ) : searching ? (
          <IconSearchOutline16 />
        ) : browsing ? (
          <IconBrowseOutline16 />
        ) : (
          <IconCode16 />
        )
      }
      isLast={isLast}
      active={running}
      failed={failed}
    >
      <span className={clsx(styles.toolText, running && styles.toolRunning)}>{step.text}</span>
      {running ? <RunningDots /> : null}
    </ToolRow>
  )
}

const PageLink = ({ page, failedTip }: { page: PageItem; failedTip?: string }) => (
  <span
    className={clsx(
      styles.page,
      page.status === 'failed' || !page.url ? styles.pageFailed : styles.pageDone
    )}
  >
    {page.status === 'failed' ? (
      <Tooltip content={failedTip}>
        <span className={styles.pageText}>{page.title}</span>
      </Tooltip>
    ) : (
      <a className={styles.pageText} href={page.url} target="_blank" rel="noreferrer">
        {page.title}
      </a>
    )}
    <span className={styles.pageIcon}>
      <IconRightUpOutline14 />
    </span>
  </span>
)

/** 边想边搜打开的网页：「浏览 N 个页面」+ 最多 5 个页面 */
const OpenRow = ({
  step,
  sources,
  isLast,
}: {
  step: OpenStep
  sources: Source[]
  isLast: boolean
}) => {
  const t = useTranslate()
  const allFailed = step.pages.every((page) => page.status === 'failed')
  const count = step.pages.length
  const intro = t(count === 1 ? 'toolOpenOneIntro' : 'toolOpensIntro', { count })
  const panelEntry = `open-${step.pages[0]?.id}`
  return (
    <ToolRow
      icon={allFailed ? <IconBrowseWarningOutline16 /> : <IconBrowseOutline16 />}
      isLast={isLast}
      failed={allFailed}
    >
      {allFailed ? (
        t('toolOpenFail')
      ) : (
        <>
          <span className={styles.intro}>{intro}</span>
          {step.pages.slice(0, 5).map((page) => (
            <PageLink key={page.id} page={page} failedTip={t('toolOpenFailTooltip')} />
          ))}
          {count > 5 ? (
            <span
              className={styles.chip}
              onClick={() =>
                toggleSearchPanel(
                  panelEntry,
                  sources.filter((source) => step.pages.some((page) => page.url === source.url))
                )
              }
            >
              {t('toolOpenViewAll')}
            </span>
          ) : null}
        </>
      )}
    </ToolRow>
  )
}

/** 边想边搜的页内查找：「查找关键词」+ 关键词标签 */
const FindRow = ({ step, isLast }: { step: FindStep; isLast: boolean }) => {
  const t = useTranslate()
  const allFailed = step.patterns.every((item) => item.status === 'failed')
  return (
    <ToolRow
      icon={allFailed ? <IconBrowseWarningOutline16 /> : <IconBrowseOutline16 />}
      isLast={isLast}
      failed={allFailed}
    >
      {allFailed ? (
        t('toolFindFail')
      ) : (
        <>
          <span className={styles.intro}>{t('toolFindIntro')}</span>
          {step.patterns.map((item) => (
            <Tooltip
              key={item.id}
              content={item.status === 'failed' ? t('toolFindFailTooltip') : null}
            >
              <span className={clsx(styles.chip, item.status === 'failed' && styles.chipFailed)}>
                {item.status === 'wip' ? null : (
                  <span className={styles.chipIcon}>
                    {item.status === 'failed' ? <IconCloseFill14 /> : <IconCheckedOutline14 />}
                  </span>
                )}
                <span className={styles.chipText}>{item.pattern}</span>
              </span>
            </Tooltip>
          ))}
        </>
      )}
    </ToolRow>
  )
}

/** 阅读用户消息中的链接：视图只保留仍在读取的链接。 */
const ReadLinkRow = ({ step, isLast }: { step: ReadLinkStep; isLast: boolean }) => {
  const t = useTranslate()
  return (
    <ToolRow icon={<IconLinkOutline16 />} isLast={isLast} active>
      <span className={clsx(styles.intro, styles.readingLabel)}>{t('readingLink')}</span>
      <RunningDots />
      {step.links.map((link) => (
        <PageLink key={link.id} page={link} />
      ))}
    </ToolRow>
  )
}
