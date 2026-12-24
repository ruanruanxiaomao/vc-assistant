import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { DeepResearchStep } from '../../services/chat/types.js'
import { IconChevronDownOutline14, IconThinkOutline16 } from '../base/icons.js'
import replyStyles from './ReplyArea.module.css'
import styles from './ResearchTimeline.module.css'

/** 专家模式时间线：复用思考面板外观，进行中展开、完成后自动收起为一行摘要。 */
export const ResearchTimeline = ({
  steps,
  streaming,
}: {
  steps?: DeepResearchStep[]
  streaming: boolean
}) => {
  const t = useTranslate()
  const active = steps?.some((step) => step.status === 'running') ?? false
  const [open, setOpen] = useState(() => active || streaming)
  const autoCollapsed = useRef(false)
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (active || streaming) {
      autoCollapsed.current = false
      setOpen(true)
      return
    }
    if (autoCollapsed.current) {
      return
    }
    const timer = window.setTimeout(() => {
      autoCollapsed.current = true
      setOpen(false)
    }, 380)
    return () => window.clearTimeout(timer)
  }, [active, streaming])

  useEffect(() => {
    if (active && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight
    }
  }, [active, steps])

  if (!steps || steps.length === 0) {
    return null
  }
  const doneCount = steps.filter((step) => step.status === 'done').length
  const startedAt = Math.min(...steps.map((step) => step.startedAt))
  const endedAt = Math.max(...steps.map((step) => step.endedAt ?? step.startedAt))
  const seconds = Math.max(1, Math.round((endedAt - startedAt) / 1000))
  const title =
    active || streaming
      ? t('expertModeRunning', { done: doneCount, total: steps.length })
      : t('expertModeDone', { seconds })
  const toggle = () => setOpen((value) => !value)

  return (
    <section
      className={clsx(
        replyStyles.thinkingPanel,
        styles.panel,
        active && replyStyles.thinkingActive
      )}
    >
      <div
        className={replyStyles.title}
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
        <span className={clsx(replyStyles.titleIcon, active && replyStyles.titleIconActive)}>
          <IconThinkOutline16 />
        </span>
        <span className={replyStyles.titleMain}>
          <span className={clsx(replyStyles.titleText, active && replyStyles.shimmer)}>
            {title}
          </span>
        </span>
        <span className={clsx(replyStyles.chevron, open && replyStyles.chevronOpen)}>
          <IconChevronDownOutline14 />
        </span>
      </div>
      <div className={clsx(replyStyles.collapse, open && replyStyles.collapseOpen)}>
        <div className={replyStyles.collapseInner}>
          <div className={styles.body} ref={bodyRef}>
            <ol className={styles.steps}>
              {steps.map((step) => (
                <li
                  key={step.id}
                  className={clsx(styles.step, step.status === 'error' && styles.stepError)}
                >
                  <span
                    className={clsx(
                      styles.dot,
                      step.status === 'done' && styles.dotDone,
                      step.status === 'running' && styles.dotRunning
                    )}
                    aria-hidden="true"
                  />
                  <div className={styles.content}>
                    <div className={styles.label}>{step.label}</div>
                    {step.detail ? <div className={styles.detail}>{step.detail}</div> : null}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  )
}
