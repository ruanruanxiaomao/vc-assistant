import clsx from 'clsx'
import { useId, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { formatTokens } from '../../utils/format.js'
import { IconCloseOutline16, IconDataOutline16 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import type { AnchoredPosition } from '../base/anchored.js'
import styles from './ContextUsageSheet.module.css'

export type ContextUsageDetails = {
  percent: number
  rawPercent: number
  percentLabel: string
  usedTokens: number
  limit: number
  approximate: boolean
  status: string
  mode: 'normal' | 'compressed' | 'truncated'
  hasUsage: boolean
  promptTokens: number
  outputTokens: number
  cachedTokens: number
  cachePercent: number
  breakdown?: {
    system: number
    messages: number
    tools: number
    images: number
    imageTokens: number
  }
  compactedCount: number
  compactedTokens: number
  droppedCount: number
  strategy: 'compress' | 'truncate'
  sessionTotals: { input: number; output: number; cached: number }
}

const UsageRing = ({
  percent,
  tone,
}: {
  percent: number
  tone: 'normal' | 'warning' | 'danger'
}) => (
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
      strokeDasharray={`${percent} 100`}
    />
  </svg>
)

/**
 * 上下文用量面板：手机上是从底部滑出的抽屉，平板上贴着用量按钮上方弹出浮层卡片。
 * 输入/输出/上下文构成与压缩状态参照 DeepSeek 的用量面板，底部圆环显示已用比例。
 */
export const ContextUsageSheet = ({
  open,
  mobile,
  position,
  floatingRef,
  details,
  onClose,
  onOpenSettings,
}: {
  open: boolean
  mobile: boolean
  position: AnchoredPosition | null
  floatingRef: RefObject<HTMLDivElement>
  details: ContextUsageDetails
  onClose: () => void
  onOpenSettings: () => void
}) => {
  const t = useTranslate()
  const titleId = useId()

  if (!open) {
    return null
  }
  const tone = details.rawPercent >= 95 ? 'danger' : details.rawPercent >= 75 ? 'warning' : 'normal'
  const ringPercent = details.usedTokens > 0 && details.percent < 1 ? 1 : details.percent
  const limitLabel =
    details.limit > 0 ? `${formatTokens(details.limit)} tokens` : t('contextUsageUnlimited')
  const caption = `${details.approximate ? t('contextUsageEstimate') : t('contextUsageCurrent')} · ${formatTokens(details.usedTokens)} / ${limitLabel} · ${details.status}`
  const inputUsage = details.hasUsage
    ? `${formatTokens(details.promptTokens)} tokens`
    : `${t('contextUsageEstimate')} ${formatTokens(details.usedTokens)} tokens`
  const cacheHit = details.hasUsage
    ? `${formatTokens(details.cachedTokens)} tokens (${details.cachePercent}%)`
    : t('contextUsageNoData')
  const outputUsage = details.hasUsage
    ? `${formatTokens(details.outputTokens)} tokens`
    : t('contextUsageNoData')
  const sessionTotal =
    details.sessionTotals.input > 0 || details.sessionTotals.output > 0
      ? t('contextUsageSessionTotalValue', {
          input: formatTokens(details.sessionTotals.input),
          output: formatTokens(details.sessionTotals.output),
        })
      : t('contextUsageNoData')
  const earlyMessages =
    details.compactedCount > 0
      ? t('contextUsageCompactionDone', {
          count: details.compactedCount,
          tokens: formatTokens(details.compactedTokens),
        })
      : details.droppedCount > 0
        ? t(details.mode === 'truncated' ? 'contextUsageTruncated' : 'contextUsageCompressed', {
            count: details.droppedCount,
          })
        : t('contextUsageCompactionNone')

  const content = (
    <>
      <div className={styles.header}>
        <div className={styles.heading}>
          <span className={styles.headingIcon} aria-hidden="true">
            <IconDataOutline16 />
          </span>
          <span id={titleId} className={styles.title}>
            {t('contextUsageTitle')}
          </span>
        </div>
        <div className={styles.headerRight}>
          <span className={styles.percent}>{details.percentLabel}</span>
          <IconButton
            size="xs"
            icon={<IconCloseOutline16 />}
            aria-label={t('close')}
            onClick={onClose}
          />
        </div>
      </div>
      <div className={styles.caption}>{caption}</div>

      <div className={styles.card}>
        <div className={styles.group}>
          <div className={styles.groupLabel}>{t('contextUsageInput')}</div>
          <div className={styles.rows}>
            <div className={styles.row}>
              <span>{t('contextUsageUsed')}</span>
              <span className={styles.value}>{inputUsage}</span>
            </div>
            <div className={styles.row}>
              <span>{t('contextUsageCacheHit')}</span>
              <span className={styles.value}>{cacheHit}</span>
            </div>
            {details.breakdown ? (
              <>
                <div className={styles.row}>
                  <span>{t('contextUsageSystemPrompt')}</span>
                  <span className={styles.value}>
                    {formatTokens(details.breakdown.system)} tokens
                  </span>
                </div>
                <div className={styles.row}>
                  <span>{t('contextUsageMessages')}</span>
                  <span className={styles.value}>
                    {formatTokens(details.breakdown.messages)} tokens
                  </span>
                </div>
                {details.breakdown.tools > 0 ? (
                  <div className={styles.row}>
                    <span>{t('contextUsageTools')}</span>
                    <span className={styles.value}>
                      {formatTokens(details.breakdown.tools)} tokens
                    </span>
                  </div>
                ) : null}
                {details.breakdown.images > 0 ? (
                  <div className={styles.row}>
                    <span>{t('contextUsageImages', { count: details.breakdown.images })}</span>
                    <span className={styles.value}>
                      {formatTokens(details.breakdown.imageTokens)} tokens
                    </span>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
        <div className={styles.divider} />
        <div className={styles.group}>
          <div className={styles.groupLabel}>{t('contextUsageOutput')}</div>
          <div className={styles.rows}>
            <div className={styles.row}>
              <span>{t('contextUsageLastTurn')}</span>
              <span className={styles.value}>{outputUsage}</span>
            </div>
            <div className={styles.row}>
              <span>{t('contextUsageSessionTotal')}</span>
              <span className={styles.value}>{sessionTotal}</span>
            </div>
          </div>
        </div>
        <div className={styles.divider} />
        <div className={styles.group}>
          <div className={styles.groupLabel}>{t('contextUsageCompression')}</div>
          <div className={styles.rows}>
            <div className={styles.row}>
              <span>{t('contextUsageEarlyMessages')}</span>
              <span className={styles.value}>{earlyMessages}</span>
            </div>
            <div className={styles.row}>
              <span>{t('contextUsageReachLimit')}</span>
              <span className={styles.value}>
                {details.strategy === 'compress'
                  ? t('contextUsageAutoCompress')
                  : t('contextUsageAutoTruncate')}
              </span>
            </div>
          </div>
        </div>
      </div>

      <button type="button" className={styles.settingsLink} onClick={onOpenSettings}>
        {t('contextUsageSettings')}
      </button>
      <div className={styles.footer}>
        <UsageRing percent={ringPercent} tone={tone} />
        <span>{t('contextUsageFooter', { percent: details.percentLabel })}</span>
      </div>
    </>
  )

  if (mobile) {
    return createPortal(
      <div
        className={styles.overlay}
        onMouseDown={(event) => event.target === event.currentTarget && onClose()}
      >
        <div
          ref={floatingRef}
          className={styles.sheet}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <div className={styles.handle} aria-hidden="true" />
          {content}
        </div>
      </div>,
      document.body
    )
  }
  return createPortal(
    <div
      ref={floatingRef}
      className={styles.popover}
      style={position ?? { visibility: 'hidden' }}
      role="dialog"
      aria-labelledby={titleId}
    >
      {content}
    </div>,
    document.body
  )
}
