import { useId, type ReactNode } from 'react'
import clsx from 'clsx'
import { useIsMobile } from '../../app/viewport.js'
import { useSettings } from '../../services/settings.js'
import styles from './PageShell.module.css'

const BackIcon = () => (
  <svg
    aria-hidden="true"
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    focusable="false"
  >
    <path d="m12 5-7 7 7 7M5 12h14" />
  </svg>
)

/** 独立功能页的统一外壳：固定标题区与单一可滚动内容区。 */
export const PageShell = ({
  title,
  description,
  onBack,
  backLabel = '返回聊天',
  actions,
  children,
  className,
  contentClassName,
}: {
  title: string
  description?: string
  onBack: () => void
  backLabel?: string
  actions?: ReactNode
  children: ReactNode
  className?: string
  contentClassName?: string
}) => {
  const titleId = useId()
  const isMobile = useIsMobile()
  const siderCollapsed = useSettings((state) => state.siderCollapsed) && !isMobile

  return (
    <section
      className={clsx(styles.page, siderCollapsed && styles.withCollapsedSider, className)}
      aria-labelledby={titleId}
    >
      <header className={styles.header}>
        <button type="button" className={styles.back} onClick={onBack}>
          <BackIcon />
          <span>{backLabel}</span>
        </button>
        <div className={styles.heading}>
          <h1 id={titleId}>{title}</h1>
          {description ? <p className={styles.description}>{description}</p> : null}
        </div>
        {actions ? <div className={styles.actions}>{actions}</div> : null}
      </header>
      <div className={clsx(styles.scrollArea, contentClassName)}>{children}</div>
    </section>
  )
}
