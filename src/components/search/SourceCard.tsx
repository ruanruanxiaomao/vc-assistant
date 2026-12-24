import clsx from 'clsx'
import { IconRightUpOutline14 } from '../base/icons.js'
import { getSiteName, type Source } from '../../services/chat/view.js'
import { useSettings } from '../../services/settings.js'
import { useChatStore } from '../../services/chat/store.js'
import { isBrowserPaneAvailable, openBrowserPane } from '../../services/web/browserPane.js'
import { showToast } from '../base/toastState.js'
import { formatDate } from '../../utils/format.js'
import { SiteLogo } from './SiteLogo.js'
import styles from './SourceCard.module.css'

/** 显示为 YYYY/MM/DD；无法解析的日期原样显示 */
const formatPublishedAt = (value: string | null) => (value ? (formatDate(value, '/') ?? value) : '')

/**
 * 搜索结果卡片：引用编号与域名、站点图标与名称、日期、标题、摘要。
 * 元数据缺失时省略摘要，图标使用链接图标兜底；整张卡片是外部网页入口。
 */
export const SourceCard = ({
  source,
  className,
  variant = 'panel',
}: {
  source: Source
  className?: string
  variant?: 'panel' | 'preview'
}) => {
  const date = formatPublishedAt(source.publishedAt)
  const domain = getSiteName(source.url) || source.siteName
  const browserControlEnabled = useSettings((state) => state.browserControlEnabled)
  const canOpenInPane = browserControlEnabled && isBrowserPaneAvailable()
  return (
    <a
      className={styles.anchor}
      href={source.url}
      target="_blank"
      rel="noopener,noreferrer"
      aria-label={`${source.title}${domain ? ` (${domain})` : ''}`}
      title={canOpenInPane ? '在内置浏览器打开' : undefined}
      onClick={(event) => {
        if (
          !canOpenInPane ||
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return
        }
        event.preventDefault()
        void openBrowserPane(source.url, useChatStore.getState().activeId).catch((error) =>
          showToast(error instanceof Error ? error.message : String(error))
        )
      }}
    >
      <div className={clsx(styles.card, variant === 'preview' && styles.preview, className)}>
        <div className={styles.sourceHeader}>
          <span className={styles.domainBadge}>
            <span className={styles.citationIndex}>[{source.index}]</span>
            {domain ? <span className={styles.domain}>{domain}</span> : null}
          </span>
          <span className={styles.externalIcon} aria-hidden="true">
            <IconRightUpOutline14 />
          </span>
        </div>
        <div className={styles.meta}>
          <SiteLogo url={source.siteIcon} className={styles.siteIcon} />
          {source.siteName ? <span className={styles.siteName}>{source.siteName}</span> : null}
          {source.siteName && date ? <span className={styles.divider} /> : null}
          {date ? <span className={styles.date}>{date}</span> : null}
        </div>
        <div className={styles.title}>{source.title}</div>
        {source.snippet ? <div className={styles.snippet}>{source.snippet}</div> : null}
      </div>
    </a>
  )
}
