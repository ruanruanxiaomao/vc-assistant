import type { FeedItem, FeedSubscription, ParsedFeed } from './types.js'
import { RSS_LIMITS } from './types.js'
import { safeHttpUrl, stripUnsafeControls } from './urls.js'

// rome@12.1.3 没有 XML 解析 API；XML 只在惰性 DOM 中解析，结果始终转为纯文本。
const localName = (element: Element) => element.localName.toLowerCase()

const child = (element: Element, names: readonly string[]) => {
  for (const childElement of Array.from(element.children)) {
    if (names.includes(localName(childElement))) {
      return childElement
    }
  }
  return null
}

const descendant = (element: Element, name: string) =>
  Array.from(element.getElementsByTagNameNS('*', name))[0] ?? null

const text = (element: Element | null) => element?.textContent?.trim() ?? ''

const decodeEntities = (value: string) => {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
  }
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (entity, code: string) => {
    if (code.startsWith('#')) {
      const hexadecimal = code[1]?.toLowerCase() === 'x'
      const point = Number.parseInt(code.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10)
      if (point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)) {
        return String.fromCodePoint(point)
      }
      return '\ufffd'
    }
    return named[code.toLowerCase()] ?? entity
  })
}

const plainText = (value: string) => {
  const input = value.slice(0, RSS_LIMITS.rawContentChars)
  const withoutBlocks = input
    .replace(
      /<(script|style|iframe|object|embed|svg|math|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
      ''
    )
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/(p|div|li|section|article|h[1-6])\s*>/gi, '\n')
    .replace(/<[a-z/!][^>]*>/gi, '')
  return stripUnsafeControls(decodeEntities(withoutBlocks))
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const truncateText = (value: string, maximum: number) => {
  const characters = Array.from(value)
  return characters.length > maximum
    ? `${characters
        .slice(0, maximum - 1)
        .join('')
        .trimEnd()}…`
    : value
}

const stableHash = (value: string) => {
  let hash = 2_166_136_261
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16_777_619)
  }
  return (hash >>> 0).toString(36)
}

const itemTime = (item: FeedItem) => {
  const time = item.publishedAt ? Date.parse(item.publishedAt) : Number.NaN
  return Number.isFinite(time) ? time : 0
}

export const dedupeFeedItems = (items: FeedItem[]) => {
  const sorted = [...items].sort(
    (left, right) => itemTime(right) - itemTime(left) || left.key.localeCompare(right.key)
  )
  const parents = sorted.map((_, index) => index)
  const find = (index: number) => {
    let root = index
    while (parents[root] !== root) {
      root = parents[root]
    }
    while (parents[index] !== index) {
      const next = parents[index]
      parents[index] = root
      index = next
    }
    return root
  }
  const union = (left: number, right: number) => {
    const leftRoot = find(left)
    const rightRoot = find(right)
    if (leftRoot !== rightRoot) {
      parents[rightRoot] = leftRoot
    }
  }

  const keyOwners = new Map<string, number>()
  const guidOwners = new Map<string, number>()
  const linkOwners = new Map<string, number>()
  sorted.forEach((item, index) => {
    const aliases = [
      [keyOwners, item.key],
      [guidOwners, item.guid?.trim()],
      [linkOwners, item.link?.trim()],
    ] as const
    for (const [owners, alias] of aliases) {
      if (!alias) {
        continue
      }
      const owner = owners.get(alias)
      if (owner === undefined) {
        owners.set(alias, index)
      } else {
        union(owner, index)
      }
    }
  })

  const representatives = new Map<number, FeedItem>()
  sorted.forEach((item, index) => {
    const root = find(index)
    if (!representatives.has(root)) {
      // sorted 已按发布时间排序，因此每个别名组保留最新的一条。
      representatives.set(root, item)
    }
  })
  return Array.from(representatives.values()).slice(0, RSS_LIMITS.cachedItems)
}

const entryLink = (entry: Element, atom: boolean, baseUrl: string) => {
  if (!atom) {
    const rssLink = text(child(entry, ['link']))
    return safeHttpUrl(rssLink || text(child(entry, ['guid'])), baseUrl)
  }
  const links = Array.from(entry.children).filter((element) => localName(element) === 'link')
  const alternate = links.find((element) => {
    const rel = element.getAttribute('rel')?.trim().toLowerCase()
    return !rel || rel === 'alternate'
  })
  return safeHttpUrl(alternate?.getAttribute('href') ?? links[0]?.getAttribute('href'), baseUrl)
}

const entryBody = (entry: Element, atom: boolean) => {
  const content = child(
    entry,
    atom ? ['summary', 'content'] : ['encoded', 'description', 'content']
  )
  return plainText(text(content))
}

const entryDate = (entry: Element) => {
  const value = text(child(entry, ['published', 'updated', 'pubdate', 'date']))
  const time = Date.parse(value)
  return Number.isFinite(time) ? new Date(time).toISOString() : null
}

const feedLink = (channel: Element, atom: boolean, baseUrl: string) => {
  if (!atom) {
    return safeHttpUrl(text(child(channel, ['link'])), baseUrl)
  }
  const link = Array.from(channel.children).find((element) => {
    const rel = element.getAttribute('rel')?.trim().toLowerCase()
    return localName(element) === 'link' && (!rel || rel === 'alternate')
  })
  return safeHttpUrl(link?.getAttribute('href'), baseUrl)
}

export const parseFeed = (
  xml: string,
  subscription: FeedSubscription,
  baseUrl: string
): ParsedFeed => {
  if (typeof DOMParser === 'undefined') {
    throw new Error('当前环境不支持 XML 解析。')
  }
  if (
    new TextEncoder().encode(xml).byteLength > RSS_LIMITS.xmlBytes ||
    /<!DOCTYPE|<!ENTITY/i.test(xml)
  ) {
    throw new Error('订阅内容超过大小上限或包含不安全的 XML 声明。')
  }

  const document = new DOMParser().parseFromString(xml, 'application/xml')
  const root = document.documentElement
  if (!root || localName(root) === 'parsererror') {
    throw new Error('订阅内容不是有效的 RSS/Atom XML。')
  }
  const rootName = localName(root)
  const atom = rootName === 'feed'
  if (!atom && rootName !== 'rss' && rootName !== 'rdf') {
    throw new Error('未识别到 RSS 或 Atom 订阅格式。')
  }

  const channel = atom ? root : (descendant(root, 'channel') ?? root)
  const defaultTitle = new URL(subscription.url).hostname
  const title = truncateText(
    plainText(text(child(channel, ['title']))) || defaultTitle,
    RSS_LIMITS.titleChars
  )
  const siteUrl = feedLink(channel, atom, baseUrl)
  const entries = Array.from(root.getElementsByTagNameNS('*', atom ? 'entry' : 'item')).slice(
    0,
    RSS_LIMITS.parsedEntries
  )

  const items = entries.map((entry): FeedItem => {
    const rawTitle = plainText(text(child(entry, ['title'])))
    const rawBody = entryBody(entry, atom)
    const guid =
      truncateText(text(child(entry, atom ? ['id'] : ['guid'])), RSS_LIMITS.urlChars) || null
    const link = entryLink(entry, atom, baseUrl)
    const publishedAt = entryDate(entry)
    const itemTitle = truncateText(rawTitle || '无标题', RSS_LIMITS.titleChars)
    return {
      key: `item-${stableHash(
        [subscription.id, guid, link, itemTitle, publishedAt].filter(Boolean).join('|')
      )}`,
      feedId: subscription.id,
      feedTitle: title,
      title: itemTitle,
      guid,
      link,
      publishedAt,
      summary: truncateText(rawBody, RSS_LIMITS.summaryChars),
      summaryTruncated: Array.from(rawBody).length > RSS_LIMITS.summaryChars,
    }
  })

  return { title, siteUrl, items: dedupeFeedItems(items).slice(0, RSS_LIMITS.itemsPerFeed) }
}
