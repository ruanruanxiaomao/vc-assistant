import { dedupeFeedItems } from './parser.js'
import type { FeedCache, FeedItem, FeedSubscription } from './types.js'
import { createEmptyCache, RSS_LIMITS, RSS_STORAGE_KEY } from './types.js'
import { cleanErrorText, normalizeFeedUrl, safeHttpUrl, stripUnsafeControls } from './urls.js'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const stringValue = (value: unknown, maximum: number, multiline = false) => {
  if (typeof value !== 'string') {
    return ''
  }
  const cleaned = stripUnsafeControls(value).trim()
  const normalized = multiline
    ? cleaned
        .replace(/[^\S\n]+/g, ' ')
        .replace(/ *\n */g, '\n')
        .replace(/\n{3,}/g, '\n\n')
    : cleaned.replace(/\s+/g, ' ')
  return Array.from(normalized).slice(0, maximum).join('')
}

const subscriptionFrom = (value: unknown): FeedSubscription | null => {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.url !== 'string') {
    return null
  }
  try {
    const url = normalizeFeedUrl(value.url)
    return {
      id: stringValue(value.id, 120),
      url,
      title: stringValue(value.title, RSS_LIMITS.titleChars) || new URL(url).hostname,
      siteUrl: safeHttpUrl(typeof value.siteUrl === 'string' ? value.siteUrl : null),
      addedAt:
        typeof value.addedAt === 'number' && Number.isFinite(value.addedAt) ? value.addedAt : 0,
    }
  } catch {
    return null
  }
}

const itemFrom = (value: unknown, feedIds: Set<string>): FeedItem | null => {
  if (!isRecord(value) || typeof value.feedId !== 'string' || !feedIds.has(value.feedId)) {
    return null
  }
  if (typeof value.key !== 'string' || typeof value.title !== 'string') {
    return null
  }
  const publishedAt =
    typeof value.publishedAt === 'string' && Number.isFinite(Date.parse(value.publishedAt))
      ? new Date(value.publishedAt).toISOString()
      : null
  return {
    key: stringValue(value.key, 120),
    feedId: value.feedId,
    feedTitle: stringValue(value.feedTitle, RSS_LIMITS.titleChars),
    title: stringValue(value.title, RSS_LIMITS.titleChars) || '无标题',
    guid:
      typeof value.guid === 'string'
        ? Array.from(stripUnsafeControls(value.guid).trim())
            .slice(0, RSS_LIMITS.urlChars)
            .join('') || null
        : null,
    link: safeHttpUrl(typeof value.link === 'string' ? value.link : null),
    publishedAt,
    summary: stringValue(value.summary, RSS_LIMITS.summaryChars, true),
    summaryTruncated: value.summaryTruncated === true,
  }
}

const normalizeCache = (value: unknown): FeedCache | null => {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.subscriptions)) {
    return null
  }
  const subscriptions: FeedSubscription[] = []
  const ids = new Set<string>()
  const urls = new Set<string>()
  for (const raw of value.subscriptions) {
    const subscription = subscriptionFrom(raw)
    if (
      !subscription?.id ||
      ids.has(subscription.id) ||
      urls.has(subscription.url) ||
      subscriptions.length >= RSS_LIMITS.subscriptions
    ) {
      continue
    }
    ids.add(subscription.id)
    urls.add(subscription.url)
    subscriptions.push(subscription)
  }

  const candidateLimit = RSS_LIMITS.cachedItems + RSS_LIMITS.subscriptions * RSS_LIMITS.itemsPerFeed
  const candidates: FeedItem[] = []
  if (Array.isArray(value.items)) {
    for (const raw of value.items) {
      const item = itemFrom(raw, ids)
      if (item?.key) {
        candidates.push(item)
      }
      if (candidates.length >= candidateLimit) {
        break
      }
    }
  }
  const grouped = new Map<string, FeedItem[]>()
  for (const item of candidates) {
    const group = grouped.get(item.feedId) ?? []
    group.push(item)
    grouped.set(item.feedId, group)
  }
  const items = dedupeFeedItems(
    Array.from(grouped.values()).flatMap((group) =>
      dedupeFeedItems(group).slice(0, RSS_LIMITS.itemsPerFeed)
    )
  )

  const errors: Record<string, string> = {}
  if (isRecord(value.errors)) {
    for (const [feedId, error] of Object.entries(value.errors)) {
      if (ids.has(feedId) && typeof error === 'string') {
        errors[feedId] = cleanErrorText(error)
      }
    }
  }

  return {
    version: 1,
    subscriptions,
    items,
    errors,
    updatedAt:
      typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt) ? value.updatedAt : 0,
  }
}

export const loadRssCache = (): { cache: FeedCache; warning: string | null } => {
  if (typeof localStorage === 'undefined') {
    return {
      cache: createEmptyCache(),
      warning: '当前环境无法使用 localStorage，刷新结果不会持久保存。',
    }
  }
  try {
    const raw = localStorage.getItem(RSS_STORAGE_KEY)
    if (!raw) {
      return { cache: createEmptyCache(), warning: null }
    }
    const cache = normalizeCache(JSON.parse(raw) as unknown)
    return cache
      ? { cache, warning: null }
      : { cache: createEmptyCache(), warning: '本地 RSS 缓存格式不受支持，已使用空缓存。' }
  } catch {
    return { cache: createEmptyCache(), warning: '无法读取本地 RSS 缓存，已使用空缓存。' }
  }
}

export const saveRssCache = (cache: FeedCache) => {
  if (typeof localStorage === 'undefined') {
    throw new Error('当前环境无法使用 localStorage，无法保存订阅和缓存。')
  }
  try {
    const normalized = normalizeCache(cache)
    if (!normalized) {
      throw new Error('invalid cache')
    }
    let serialized = JSON.stringify(normalized)
    while (
      new TextEncoder().encode(serialized).byteLength > RSS_LIMITS.cacheBytes &&
      normalized.items.length > 0
    ) {
      normalized.items.splice(-Math.max(1, Math.ceil(normalized.items.length / 10)))
      serialized = JSON.stringify(normalized)
    }
    localStorage.setItem(RSS_STORAGE_KEY, serialized)
    return normalized
  } catch {
    throw new Error('保存本地 RSS 缓存失败，可能是存储空间不足或浏览器禁用了本地存储。')
  }
}
