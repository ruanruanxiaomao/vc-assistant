export const RSS_STORAGE_KEY = 'rss-morning-brief:v1'
export const AI_SUMMARY_ENABLED = false

export const RSS_LIMITS = {
  subscriptions: 10,
  itemsPerFeed: 60,
  cachedItems: 300,
  cacheBytes: 2_000_000,
  parsedEntries: 200,
  briefItems: 80,
  previewItems: 40,
  xmlBytes: 1_048_576,
  rawContentChars: 20_000,
  summaryChars: 800,
  titleChars: 300,
  urlChars: 2_048,
  timeoutMs: 12_000,
} as const

export type FeedSubscription = {
  id: string
  url: string
  title: string
  siteUrl: string | null
  addedAt: number
}

export type FeedItem = {
  key: string
  feedId: string
  feedTitle: string
  title: string
  guid: string | null
  link: string | null
  publishedAt: string | null
  summary: string
  summaryTruncated: boolean
}

export type FeedCache = {
  version: 1
  subscriptions: FeedSubscription[]
  items: FeedItem[]
  errors: Record<string, string>
  updatedAt: number
}

export type ParsedFeed = {
  title: string
  siteUrl: string | null
  items: FeedItem[]
}

export type FetchedFeed = {
  xml: string
  finalUrl: string
}

export const createEmptyCache = (): FeedCache => ({
  version: 1,
  subscriptions: [],
  items: [],
  errors: {},
  updatedAt: 0,
})
