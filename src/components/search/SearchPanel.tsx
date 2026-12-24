import { useEffect } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useIsMobile } from '../../app/viewport.js'
import { IconCloseOutline16, IconGlobeLanguageOutline14 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import { closeSearchPanel, useSearchPanel } from './searchPanelState.js'
import { collapseBrowserPane, pauseBrowserOverlay } from '../../services/web/browserPane.js'
import { SourceCard } from './SourceCard.js'
import styles from './SearchPanel.module.css'

/** 右侧「搜索结果」面板；窄屏时为带遮罩的底部抽屉。 */
export const SearchPanel = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const entry = useSearchPanel((state) => state.entry)
  const sources = useSearchPanel((state) => state.sources)
  const title = `${t('searchResult')} (${sources.length})`

  useEffect(() => {
    if (!entry) {
      return
    }
    // 双向互斥：打开搜索结果面板时先收起内置浏览器（页面保留在窄轨），再暂停原生浮层防遮挡。
    collapseBrowserPane()
    return pauseBrowserOverlay()
  }, [entry])

  useEffect(() => {
    if (!entry) {
      return
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeSearchPanel()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [entry])

  if (!entry) {
    return null
  }
  return (
    <>
      <div className={styles.backdrop} aria-hidden="true" onClick={closeSearchPanel} />
      <aside
        className={styles.panel}
        role={isMobile ? 'dialog' : undefined}
        aria-modal={isMobile ? true : undefined}
        aria-label={title}
      >
        <div className={styles.header}>
          <div className={styles.heading}>
            <span className={styles.headingIcon} aria-hidden="true">
              <IconGlobeLanguageOutline14 />
            </span>
            <h2 className={styles.title}>{title}</h2>
          </div>
          <IconButton
            icon={<IconCloseOutline16 />}
            aria-label={t('close')}
            onClick={closeSearchPanel}
          />
        </div>
        <div className={styles.content}>
          {sources.map((source) => (
            <SourceCard key={source.url} source={source} className={styles.item} />
          ))}
        </div>
      </aside>
    </>
  )
}
