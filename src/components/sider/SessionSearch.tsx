import clsx from 'clsx'
import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  buildSessionSearchIndex,
  type SessionSearchIndex,
} from '../../services/chat/sessionSearch.js'
import { useChatStore } from '../../services/chat/store.js'
import { IconCloseOutline16, IconSearchOutline16 } from '../base/icons.js'
import styles from './SessionSearch.module.css'

/** 侧边栏会话搜索：打开搜索时建立一次全文索引，输入时在内存里筛选标题与消息。 */
export const SessionSearch = ({
  query,
  onQueryChange,
  activeId,
  onPick,
}: {
  query: string
  onQueryChange: (value: string) => void
  activeId: string | null
  onPick: (id: string) => void
}) => {
  const t = useTranslate()
  const searching = query.trim().length > 0
  const [index, setIndex] = useState<SessionSearchIndex | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!searching) {
      setIndex(null)
      setFailed(false)
      return
    }
    let alive = true
    setIndex(null)
    setFailed(false)
    void buildSessionSearchIndex(useChatStore.getState().sessionCache)
      .then((built) => {
        if (alive) {
          setIndex(built)
        }
      })
      .catch(() => {
        if (alive) {
          setFailed(true)
        }
      })
    return () => {
      alive = false
    }
  }, [searching])

  const results = useMemo(
    () => (searching && index ? index.search(query) : []),
    [searching, index, query]
  )

  return (
    <div className={clsx(styles.wrap, searching && styles.wrapActive)}>
      <div className={styles.box}>
        <span className={styles.icon} aria-hidden="true">
          <IconSearchOutline16 />
        </span>
        <input
          className={styles.input}
          type="search"
          value={query}
          placeholder={t('sessionSearchPlaceholder')}
          aria-label={t('sessionSearchPlaceholder')}
          onChange={(event) => onQueryChange(event.target.value)}
        />
        {query ? (
          <button
            type="button"
            className={styles.clear}
            aria-label={t('sessionSearchClear')}
            onClick={() => onQueryChange('')}
          >
            <IconCloseOutline16 />
          </button>
        ) : null}
      </div>
      {searching ? (
        <div className={styles.results}>
          {failed ? (
            <div className={styles.empty}>{t('sessionSearchFailed')}</div>
          ) : !index ? (
            <div className={styles.empty}>{t('sessionSearchLoading')}</div>
          ) : results.length === 0 ? (
            <div className={styles.empty}>
              <svg className={styles.emptySketch} viewBox="0 0 48 48" aria-hidden="true">
                <path d="M15 11h18a2 2 0 0 1 2 2v24a2 2 0 0 1-2 2H15a3 3 0 0 1-3-3V14a3 3 0 0 1 3-3z" />
                <path d="M12 34h23" />
                <path d="M17 17h11M17 22h8" />
                <path d="M28 11v8l-2.5-1.8L23 19v-8" />
              </svg>
              <span>{t('sessionSearchNoResults')}</span>
            </div>
          ) : (
            results.map((hit) => (
              <div
                key={hit.id}
                className={clsx(styles.hit, hit.id === activeId && styles.hitActive)}
                onClick={() => onPick(hit.id)}
              >
                <div className={styles.hitTitle}>
                  <span className={styles.hitName}>{hit.title || t('untitledChat')}</span>
                  <span className={styles.hitCount}>
                    {t('sessionSearchMatchCount', { count: hit.count })}
                  </span>
                </div>
                {hit.snippet ? <div className={styles.snippet}>{hit.snippet}</div> : null}
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  )
}
