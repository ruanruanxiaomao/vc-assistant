import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'

type MdNode = {
  type: string
  value?: string
  url?: string
  alt?: string | null
  title?: string | null
  ordered?: boolean | null
  depth?: number
  lang?: string | null
  children?: MdNode[]
  align?: Array<string | null>
  [key: string]: unknown
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

const safeUrl = (value: string, allowImage = false) => {
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '#'
    }
    return parsed.toString()
  } catch {
    if (allowImage) {
      return ''
    }
    return value.startsWith('#') ? value : '#'
  }
}

const renderChildren = (node: MdNode): string =>
  (node.children ?? []).map(renderNode).join('')

const renderNode = (node: MdNode): string => {
  switch (node.type) {
    case 'root':
      return renderChildren(node)
    case 'heading': {
      const depth = Math.max(1, Math.min(6, Number(node.depth) || 1))
      return `<h${depth}>${renderChildren(node)}</h${depth}>`
    }
    case 'paragraph':
      return `<p>${renderChildren(node)}</p>`
    case 'text':
      return escapeHtml(node.value ?? '')
    case 'strong':
      return `<strong>${renderChildren(node)}</strong>`
    case 'emphasis':
      return `<em>${renderChildren(node)}</em>`
    case 'delete':
      return `<del>${renderChildren(node)}</del>`
    case 'inlineCode':
      return `<code>${escapeHtml(node.value ?? '')}</code>`
    case 'code': {
      const lang = node.lang ? ` class="language-${escapeHtml(node.lang)}"` : ''
      return `<pre><code${lang}>${escapeHtml(node.value ?? '')}</code></pre>`
    }
    case 'blockquote':
      return `<blockquote>${renderChildren(node)}</blockquote>`
    case 'list': {
      const tag = node.ordered ? 'ol' : 'ul'
      return `<${tag}>${renderChildren(node)}</${tag}>`
    }
    case 'listItem':
      return `<li>${renderChildren(node)}</li>`
    case 'link': {
      const href = safeUrl(node.url ?? '')
      const title = node.title ? ` title="${escapeHtml(node.title)}"` : ''
      return `<a href="${escapeHtml(href)}"${title} target="_blank" rel="noreferrer">${renderChildren(node)}</a>`
    }
    case 'image': {
      const src = safeUrl(node.url ?? '', true)
      if (!src) {
        return escapeHtml(node.alt ?? '')
      }
      const caption = node.title || node.alt
      return `<figure><img src="${escapeHtml(src)}" alt="${escapeHtml(node.alt ?? '')}" loading="lazy" />${
        caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''
      }</figure>`
    }
    case 'table': {
      const rows = node.children ?? []
      const [header, ...body] = rows
      const renderRow = (row: MdNode, head: boolean) => {
        const tag = head ? 'th' : 'td'
        const cells = (row.children ?? [])
          .map((cell) => `<${tag}>${renderChildren(cell)}</${tag}>`)
          .join('')
        return `<tr>${cells}</tr>`
      }
      return `<table><thead>${header ? renderRow(header, true) : ''}</thead><tbody>${body
        .map((row) => renderRow(row, false))
        .join('')}</tbody></table>`
    }
    case 'thematicBreak':
      return '<hr />'
    case 'break':
      return '<br />'
    case 'html':
      return `<pre>${escapeHtml(node.value ?? '')}</pre>`
    case 'definition':
      return ''
    default:
      return node.children ? renderChildren(node) : escapeHtml(node.value ?? '')
  }
}

export type ReportImageCandidate = {
  title?: string
  url: string
  creator?: string
  license?: string
  sourceUrl?: string | null
}

const escapeMarkdownUrl = (url: string) =>
  url.trim().replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29')

const markdownLinkText = (value: string) =>
  value.replace(/[[\]\n\r]/g, ' ').replace(/\s+/g, ' ').trim()

const IMAGE_STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'into',
  'about',
  'using',
  'used',
  'based',
  'analysis',
  'research',
  'report',
  'study',
  'guide',
])

const relevanceTokens = (text: string) => {
  const lower = text.toLowerCase()
  const tokens: string[] = []
  for (const match of lower.matchAll(/[a-z][a-z0-9-]{2,}/g)) {
    if (!IMAGE_STOPWORDS.has(match[0])) {
      tokens.push(match[0])
    }
  }
  for (const match of lower.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
    const run = match[0]
    if (run.length <= 6) {
      tokens.push(run)
    }
    for (let index = 0; index < run.length - 1; index += 1) {
      tokens.push(run.slice(index, index + 2))
    }
  }
  return [...new Set(tokens)].slice(0, 80)
}

const pickRelevantImage = (
  images: ReportImageCandidate[],
  relevance: string
): ReportImageCandidate | undefined => {
  const tokens = relevanceTokens(relevance)
  if (tokens.length === 0) {
    return undefined
  }
  let best: { image: ReportImageCandidate; score: number } | undefined
  for (const image of images) {
    if (!/^https?:\/\//i.test(image.url)) {
      continue
    }
    const title = (image.title ?? '').toLowerCase()
    if (!title) {
      continue
    }
    const score = tokens.reduce(
      (sum, token) => sum + (title.includes(token) ? (token.length >= 3 ? 2 : 1) : 0),
      0
    )
    if (score > 0 && (!best || score > best.score)) {
      best = { image, score }
    }
  }
  return best?.image
}

/** 报告若未引用图片，则只在候选配图标题与主题明确匹配时附带一张并署名。 */
export const ensureReportImage = (
  markdown: string,
  images: ReportImageCandidate[],
  relevance: string
): string => {
  if (/!\[[^\]]*\]\([^)]+\)/.test(markdown)) {
    return markdown
  }
  const image = pickRelevantImage(images, relevance)
  if (!image) {
    return markdown
  }
  const alt = markdownLinkText(image.title || '研究配图').slice(0, 80) || '研究配图'
  const credits = [image.creator, image.license]
    .map((item) => (item ?? '').trim())
    .filter(Boolean)
    .map(markdownLinkText)
    .join(' / ')
  const sourceUrl =
    image.sourceUrl && /^https?:\/\//i.test(image.sourceUrl)
      ? escapeMarkdownUrl(image.sourceUrl)
      : ''
  const note = [credits, sourceUrl ? `[来源页面](${sourceUrl})` : '']
    .filter(Boolean)
    .join(' · ')
  return `${markdown.trimEnd()}\n\n## 配图\n\n![${alt}](${escapeMarkdownUrl(image.url)})${
    note ? `\n\n*${note}*` : ''
  }\n`
}

/** 把最终 Markdown 报告转成可独立预览的 HTML（图片/表格/代码/链接均保留）。 */
export const markdownToStandaloneHtml = (title: string, markdown: string): string => {
  const tree = fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  }) as unknown as MdNode
  const body = renderNode(tree)
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
:root { color-scheme: light dark; }
body { margin: 0; padding: 28px 20px; font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; line-height: 1.75; color: #25221e; background: #f8f5ef; }
main { max-width: 920px; margin: 0 auto; }
h1, h2, h3 { line-height: 1.35; }
h1 { font-size: 2rem; }
h2 { margin-top: 2rem; padding-bottom: .35rem; border-bottom: 1px solid #e4ddd2; }
h3 { margin-top: 1.5rem; }
a { color: #8a5a2b; }
blockquote { margin: 1rem 0; padding: .5rem 1rem; border-left: 4px solid #c7a77b; background: #f1ebe2; }
table { width: 100%; border-collapse: collapse; margin: 1rem 0; }
th, td { padding: .55rem .7rem; border: 1px solid #d9d0c3; text-align: left; vertical-align: top; }
th { background: #eee6da; }
code { padding: .15rem .35rem; border-radius: 4px; background: #ebe4da; font-family: ui-monospace, monospace; }
pre { overflow-x: auto; padding: 1rem; border-radius: 8px; background: #282521; color: #f6f1e8; }
pre code { padding: 0; background: transparent; color: inherit; }
figure { margin: 1rem 0; }
img { max-width: 100%; height: auto; border-radius: 8px; }
figcaption { margin-top: .35rem; color: #756b5f; font-size: .9rem; }
hr { border: 0; border-top: 1px solid #ded5c8; margin: 2rem 0; }
</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>`
}
