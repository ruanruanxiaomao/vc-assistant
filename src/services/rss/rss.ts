import { dedupeFeedItems, parseFeed } from './parser.js'
import { saveRssCache } from './storage.js'
import type { FeedCache, FeedItem, FeedSubscription } from './types.js'
import { RSS_LIMITS } from './types.js'
import { normalizeFeedUrl, rssErrorMessage } from './urls.js'
import { fetchFeedXml } from './transport.js'

const createFeedId = () => {
  const random =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return `feed-${random}`
}

const limitCacheItems = (items: FeedItem[], subscriptions: FeedSubscription[]) => {
  const groups = new Map<string, FeedItem[]>()
  for (const subscription of subscriptions) {
    groups.set(
      subscription.id,
      dedupeFeedItems(items.filter((item) => item.feedId === subscription.id)).slice(
        0,
        RSS_LIMITS.itemsPerFeed
      )
    )
  }
  return dedupeFeedItems(Array.from(groups.values()).flat())
}

const fetchSubscription = async (subscription: FeedSubscription) => {
  const response = await fetchFeedXml(subscription.url)
  const feed = parseFeed(response.xml, subscription, response.finalUrl)
  return {
    subscription: {
      ...subscription,
      title: feed.title,
      siteUrl: feed.siteUrl,
    },
    items: feed.items,
  }
}

const commit = (cache: FeedCache) => saveRssCache(cache)

export const addRssSubscription = async (cache: FeedCache, rawUrl: string) => {
  const url = normalizeFeedUrl(rawUrl)
  if (cache.subscriptions.length >= RSS_LIMITS.subscriptions) {
    throw new Error(`最多只能添加 ${RSS_LIMITS.subscriptions} 个订阅，请先删除一个。`)
  }
  if (cache.subscriptions.some((subscription) => subscription.url === url)) {
    throw new Error('这个订阅已经添加过了。')
  }

  const subscription: FeedSubscription = {
    id: createFeedId(),
    url,
    title: new URL(url).hostname,
    siteUrl: null,
    addedAt: Date.now(),
  }
  const result = await fetchSubscription(subscription)
  const subscriptions = [...cache.subscriptions, result.subscription]
  const next = commit({
    version: 1,
    subscriptions,
    items: limitCacheItems([...cache.items, ...result.items], subscriptions),
    errors: {},
    updatedAt: Date.now(),
  })
  return { cache: next, added: result.subscription }
}

export const refreshRssFeeds = async (cache: FeedCache) => {
  const results = await Promise.all(
    cache.subscriptions.map(async (subscription) => {
      try {
        return await fetchSubscription(subscription)
      } catch (error) {
        return { subscription, items: null, error: rssErrorMessage(error) }
      }
    })
  )
  const subscriptions = results.map((result) => result.subscription)
  const errors: Record<string, string> = {}
  const freshItems: FeedItem[] = []
  for (const result of results) {
    if (result.items) {
      freshItems.push(...result.items)
    } else if (result.error) {
      errors[result.subscription.id] = result.error
    }
  }
  const retainedItems = cache.items.filter((item) =>
    subscriptions.some((subscription) => subscription.id === item.feedId)
  )
  return commit({
    version: 1,
    subscriptions,
    items: limitCacheItems([...retainedItems, ...freshItems], subscriptions),
    errors,
    updatedAt: Date.now(),
  })
}

export const removeRssSubscription = (cache: FeedCache, feedId: string) => {
  const subscriptions = cache.subscriptions.filter((subscription) => subscription.id !== feedId)
  const errors = Object.fromEntries(Object.entries(cache.errors).filter(([id]) => id !== feedId))
  return commit({
    version: 1,
    subscriptions,
    items: limitCacheItems(
      cache.items.filter((item) => item.feedId !== feedId),
      subscriptions
    ),
    errors,
    updatedAt: Date.now(),
  })
}
