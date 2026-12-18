import { dedupeFeedItems } from './parser.js'
import type { FeedItem, FeedSubscription } from './types.js'
import { RSS_LIMITS } from './types.js'
import { safeHttpUrl } from './urls.js'

const pad = (value: number) => String(value).padStart(2, '0')

export const localDateString = (date = new Date()) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

export const briefPathForDate = (date = localDateString()) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('早报日期格式无效。')
  }
  return `briefs/${date}.md`
}

export const formatItemTime = (value: string | null) => {
  if (!value) {
    return '时间未知'
  }
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(date)
    : '时间未知'
}

const escapeMarkdown = (value: string) =>
  value.replace(/([\\`*_[\]<>#|~])/g, '\\$1').replace(/(^|\n)(\s*)([-+]|\d+\.)(?=\s)/g, '$1$2\\$3')

const quote = (value: string) =>
  value
    .split('\n')
    .map((line) => `> ${escapeMarkdown(line)}`)
    .join('\n')

const originalLink = (item: FeedItem) => {
  const url = safeHttpUrl(item.link)
  return url ? `[阅读原文](<${url}>)` : '无原文链接'
}

export const buildRssBrief = (
  items: FeedItem[],
  now = new Date(),
  subscriptions: FeedSubscription[] = []
) => {
  const uniqueItems = dedupeFeedItems(items)
  const selected = uniqueItems.slice(0, RSS_LIMITS.briefItems)
  const subscriptionById = new Map(
    subscriptions.map((subscription) => [subscription.id, subscription])
  )
  const groups = new Map<string, { title: string; url: string | null; items: FeedItem[] }>()
  for (const item of selected) {
    const subscription = subscriptionById.get(item.feedId)
    const group = groups.get(item.feedId) ?? {
      title: subscription?.title || item.feedTitle || '未知订阅源',
      url: subscription?.siteUrl ?? subscription?.url ?? null,
      items: [],
    }
    group.items.push(item)
    groups.set(item.feedId, group)
  }

  const generatedAt = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now)
  const lines = [
    `# RSS 早报 · ${localDateString(now)}`,
    '',
    `> 生成时间：${generatedAt}`,
    `> 条目：${selected.length} 条 · 订阅源：${groups.size} 个`,
    '> AI 摘要：关闭（仅整理订阅原文，不调用模型）。',
    '>',
    '> 内容来自第三方订阅，可能不准确；请通过原文链接核实。',
    '',
    '## 订阅源',
    '',
  ]

  if (groups.size === 0) {
    lines.push('暂无缓存条目，请先添加并刷新订阅。')
  } else {
    for (const group of groups.values()) {
      const url = safeHttpUrl(group.url)
      lines.push(
        url ? `- [${escapeMarkdown(group.title)}](<${url}>)` : `- ${escapeMarkdown(group.title)}`
      )
    }
  }

  lines.push('', '## 早报内容', '')
  let index = 0
  for (const group of groups.values()) {
    lines.push(`### ${escapeMarkdown(group.title)}`, '')
    for (const item of group.items) {
      index += 1
      lines.push(
        `#### ${index}. ${escapeMarkdown(item.title)}`,
        '',
        `- 发布时间：${formatItemTime(item.publishedAt)}`,
        `- 来源：${escapeMarkdown(item.feedTitle || '未知订阅源')}`,
        `- 原文：${originalLink(item)}`,
        '',
        quote(item.summary || '暂无摘要。'),
        ''
      )
      if (item.summaryTruncated) {
        lines.push('（正文摘要已截断。）', '')
      }
    }
  }

  const omitted = uniqueItems.length - selected.length
  if (omitted > 0) {
    lines.push(`> 另有 ${omitted} 条缓存条目未写入本次早报。`)
  }
  return `${lines.join('\n').trimEnd()}\n`
}
