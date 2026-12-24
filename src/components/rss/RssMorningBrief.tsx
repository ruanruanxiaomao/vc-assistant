import { useId, useMemo, useState, type FormEvent } from 'react'
import {
  AI_SUMMARY_ENABLED,
  RSS_LIMITS,
  addRssSubscription,
  buildRssBrief,
  dedupeFeedItems,
  formatItemTime,
  loadRssCache,
  localDateString,
  openRssBriefFile,
  refreshRssFeeds,
  removeRssSubscription,
  writeRssBriefFile,
  type FeedCache,
} from '../../services/rss/index.js'
import { rssErrorMessage } from '../../services/rss/urls.js'
import styles from './RssMorningBrief.module.css'

type BusyAction = 'add' | 'refresh' | 'delete' | 'write' | 'open' | null

const formatMastheadDate = (date: string) => {
  const parsed = new Date(`${date}T00:00:00`)
  return Number.isNaN(parsed.getTime())
    ? date
    : new Intl.DateTimeFormat('zh-CN', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        weekday: 'long',
      }).format(parsed)
}

const formatCacheTime = (value: number) =>
  value
    ? new Intl.DateTimeFormat('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(value)
    : '尚未刷新'

export const RssMorningBrief = () => {
  const titleId = useId()
  const inputId = useId()
  const [initial] = useState(loadRssCache)
  const [cache, setCache] = useState(initial.cache)
  const [storageWarning, setStorageWarning] = useState(initial.warning)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState<BusyAction>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [savedPath, setSavedPath] = useState<string | null>(null)
  const [savedDate, setSavedDate] = useState<string | null>(null)
  const briefDate = localDateString()
  const subscriptionById = useMemo(
    () => new Map(cache.subscriptions.map((subscription) => [subscription.id, subscription])),
    [cache.subscriptions]
  )
  const previewGroups = useMemo(() => {
    const selected = dedupeFeedItems(cache.items).slice(0, RSS_LIMITS.previewItems)
    const groups = new Map<string, typeof selected>()
    for (const item of selected) {
      const group = groups.get(item.feedId) ?? []
      group.push(item)
      groups.set(item.feedId, group)
    }
    return { selected, groups }
  }, [cache.items])

  const applyCache = (next: FeedCache) => {
    setCache(next)
    setSavedPath(null)
    setSavedDate(null)
    setStorageWarning(null)
  }

  const handleAdd = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) {
      return
    }
    setBusy('add')
    setError(null)
    setNotice(null)
    try {
      const result = await addRssSubscription(cache, url)
      applyCache(result.cache)
      setUrl('')
      setNotice(`已添加「${result.added.title}」，当前共 ${result.cache.items.length} 条缓存。`)
    } catch (addError) {
      setError(rssErrorMessage(addError))
    } finally {
      setBusy(null)
    }
  }

  const handleRefresh = async () => {
    if (busy || cache.subscriptions.length === 0) {
      return
    }
    setBusy('refresh')
    setError(null)
    setNotice(null)
    try {
      const next = await refreshRssFeeds(cache)
      applyCache(next)
      const failed = Object.keys(next.errors).length
      if (failed > 0) {
        setError(`${failed} 个订阅刷新失败，已保留这些订阅的旧缓存；请查看下方原因。`)
      } else {
        setNotice(`刷新完成，当前共 ${next.items.length} 条缓存。`)
      }
    } catch (refreshError) {
      setError(rssErrorMessage(refreshError))
    } finally {
      setBusy(null)
    }
  }

  const handleDelete = async (feedId: string) => {
    if (busy) {
      return
    }
    setBusy('delete')
    setError(null)
    setNotice(null)
    try {
      const next = removeRssSubscription(cache, feedId)
      applyCache(next)
      setNotice('订阅和相关缓存已删除。')
    } catch (deleteError) {
      setError(rssErrorMessage(deleteError))
    } finally {
      setBusy(null)
    }
  }

  const handleWrite = async () => {
    if (busy || cache.items.length === 0) {
      return
    }
    setBusy('write')
    setError(null)
    setNotice(null)
    try {
      const now = new Date()
      const date = localDateString(now)
      const markdown = buildRssBrief(cache.items, now, cache.subscriptions)
      const path = await writeRssBriefFile(markdown, date)
      setSavedPath(path)
      setSavedDate(date)
      setNotice(`早报已写入工作区：${path}`)
    } catch (writeError) {
      setError(rssErrorMessage(writeError))
    } finally {
      setBusy(null)
    }
  }

  const handleOpen = async () => {
    if (busy) {
      return
    }
    setBusy('open')
    setError(null)
    setNotice(null)
    try {
      const path = await openRssBriefFile(savedDate ?? briefDate)
      setNotice(`已请求打开工作区文件：${path}`)
    } catch (openError) {
      setError(rssErrorMessage(openError))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className={styles.panel} aria-labelledby={titleId} aria-busy={busy !== null}>
      <header className={styles.header}>
        <div>
          <div className={styles.eyebrow}>无需账号 · 本地缓存</div>
          <h2 id={titleId} className={styles.title}>
            RSS 早报
          </h2>
        </div>
        <div className={styles.aiBadge}>AI 摘要{AI_SUMMARY_ENABLED ? '开启' : '关闭'}</div>
      </header>

      <div className={styles.content}>
        <p className={styles.description}>
          添加 RSS/Atom 地址，刷新后生成 Markdown 早报。仅整理订阅原文，不调用模型，也不渲染 Feed
          HTML。
        </p>

        <form className={styles.addForm} onSubmit={handleAdd}>
          <label className={styles.inputLabel} htmlFor={inputId}>
            订阅地址
          </label>
          <div className={styles.inputRow}>
            <input
              id={inputId}
              className={styles.input}
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://example.com/feed.xml"
              maxLength={RSS_LIMITS.urlChars}
              required
              disabled={busy !== null}
            />
            <button
              className={styles.primaryButton}
              type="submit"
              disabled={busy !== null || cache.subscriptions.length >= RSS_LIMITS.subscriptions}
            >
              {busy === 'add' ? '添加中…' : '添加并刷新'}
            </button>
          </div>
          <div className={styles.metaRow}>
            <span>
              订阅 {cache.subscriptions.length}/{RSS_LIMITS.subscriptions}
            </span>
            <span>
              缓存 {cache.items.length}/{RSS_LIMITS.cachedItems} 条
            </span>
            <span>上次刷新：{formatCacheTime(cache.updatedAt)}</span>
          </div>
        </form>

        <div className={styles.toolbar}>
          <button
            className={styles.button}
            type="button"
            onClick={() => void handleRefresh()}
            disabled={busy !== null || cache.subscriptions.length === 0}
          >
            {busy === 'refresh' ? '刷新中…' : '刷新全部'}
          </button>
          <button
            className={styles.primaryButton}
            type="button"
            onClick={() => void handleWrite()}
            disabled={busy !== null || cache.items.length === 0}
          >
            {busy === 'write' ? '写入中…' : '写入早报'}
          </button>
          <button
            className={styles.button}
            type="button"
            onClick={() => void handleOpen()}
            disabled={busy !== null}
          >
            {busy === 'open' ? '打开中…' : '打开工作区文件'}
          </button>
        </div>

        {storageWarning && (
          <p className={styles.warning} role="alert">
            {storageWarning}
          </p>
        )}
        {error && (
          <p className={styles.warning} role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        )}
        {savedPath && <p className={styles.filePath}>工作区文件：{savedPath}</p>}

        <section className={styles.section} aria-labelledby={`${titleId}-feeds`}>
          <div className={styles.sectionHeading}>
            <h3 id={`${titleId}-feeds`}>订阅</h3>
            {cache.subscriptions.length >= RSS_LIMITS.subscriptions && (
              <span className={styles.muted}>已达 10 个上限</span>
            )}
          </div>
          {cache.subscriptions.length === 0 ? (
            <p className={styles.empty}>还没有订阅。输入完整的 HTTP/HTTPS Feed 地址开始。</p>
          ) : (
            <ul className={styles.feedList}>
              {cache.subscriptions.map((subscription) => (
                <li className={styles.feedCard} key={subscription.id}>
                  <div className={styles.feedInfo}>
                    <div className={styles.feedTitle}>
                      {subscription.siteUrl ? (
                        <a
                          href={subscription.siteUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                          title={subscription.title}
                        >
                          {subscription.title}
                        </a>
                      ) : (
                        subscription.title
                      )}
                    </div>
                    <div className={styles.feedUrl} title={subscription.url}>
                      {subscription.url}
                    </div>
                    <div className={styles.muted}>
                      {cache.items.filter((item) => item.feedId === subscription.id).length} 条缓存
                    </div>
                    {cache.errors[subscription.id] && (
                      <p className={styles.feedError} role="alert">
                        刷新失败：{cache.errors[subscription.id]}
                      </p>
                    )}
                  </div>
                  <button
                    className={styles.deleteButton}
                    type="button"
                    onClick={() => void handleDelete(subscription.id)}
                    disabled={busy !== null}
                    aria-label={`删除订阅 ${subscription.title}`}
                  >
                    {busy === 'delete' ? '删除中…' : '删除'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={styles.section} aria-labelledby={`${titleId}-preview`}>
          <div className={styles.sectionHeading}>
            <h3 id={`${titleId}-preview`}>Markdown 早报预览</h3>
            <span className={styles.muted}>按发布时间排序</span>
          </div>
          <div className={styles.paper}>
            <div className={styles.masthead}>
              <span className={styles.mastheadKicker}>Morning Edition · 私人晨报</span>
              <strong className={styles.mastheadTitle}>晨报</strong>
              <time className={styles.mastheadDate} dateTime={briefDate}>
                {formatMastheadDate(briefDate)}
              </time>
            </div>
            <p className={styles.previewNote}>
              预览前 {RSS_LIMITS.previewItems} 条，写入文件最多 {RSS_LIMITS.briefItems} 条。
            </p>
            {previewGroups.selected.length === 0 ? (
              <p className={styles.empty}>暂无条目。刷新订阅后即可预览和写入早报。</p>
            ) : (
              <div className={styles.preview}>
                {Array.from(previewGroups.groups.entries()).map(([feedId, items]) => (
                  <section className={styles.previewGroup} key={feedId}>
                    <h4>
                      {subscriptionById.get(feedId)?.title ?? items[0]?.feedTitle ?? '未知订阅源'}
                    </h4>
                    {items.map((item) => (
                      <article className={styles.article} key={item.key}>
                        <h5>{item.title}</h5>
                        <div className={styles.articleMeta}>
                          <time dateTime={item.publishedAt ?? undefined}>
                            {formatItemTime(item.publishedAt)}
                          </time>
                          {item.summaryTruncated && <span>摘要已截断</span>}
                        </div>
                        {item.summary && <p className={styles.summary}>{item.summary}</p>}
                        {item.link && (
                          <a
                            className={styles.originalLink}
                            href={item.link}
                            target="_blank"
                            rel="noreferrer noopener"
                          >
                            阅读原文
                          </a>
                        )}
                      </article>
                    ))}
                  </section>
                ))}
                {cache.items.length > previewGroups.selected.length && (
                  <p className={styles.muted}>
                    另有 {cache.items.length - previewGroups.selected.length} 条未在预览中展开。
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </section>
  )
}
