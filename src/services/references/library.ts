import { normalizeArxivId, normalizeDoi, normalizeTitle } from '../academic/dedupe.js'

/** 兼容学术检索接口返回条目（doi/url 为 null）与原始 PaperResult 的结构。 */
export interface LibraryPaper {
  title: string
  authors: string[]
  year?: number
  venue?: string
  doi?: string | null
  arxivId?: string | null
  abstract?: string | null
  url?: string | null
  landingPageUrl?: string
  sourceUrl?: string
}

export interface ReferenceEntry {
  id: string
  title: string
  authors: string[]
  year?: number
  venue?: string
  doi?: string
  url?: string
  abstract?: string
  addedAt: number
}

const cleanText = (value: string | null | undefined, maxLength = 0, stripDot = true): string => {
  const flat = (value ?? '').replace(/\s+/g, ' ').trim()
  const text = stripDot ? flat.replace(/\.+$/, '') : flat
  return maxLength > 0 && text.length > maxLength ? text.slice(0, maxLength) : text
}

export const referenceId = (paper: LibraryPaper): string => {
  const doi = normalizeDoi(paper.doi ?? undefined)
  if (doi) {
    return `doi:${doi}`
  }
  const arxivId = normalizeArxivId(paper.arxivId ?? undefined)
  if (arxivId) {
    return `arxiv:${arxivId}`
  }
  return `title:${normalizeTitle(paper.title) ?? cleanText(paper.title).toLowerCase()}`
}

export const paperToReference = (paper: LibraryPaper, now = Date.now()): ReferenceEntry => {
  const doi = normalizeDoi(paper.doi ?? undefined) ?? undefined
  const url =
    paper.landingPageUrl || paper.url || paper.sourceUrl || (doi ? `https://doi.org/${doi}` : undefined)
  return {
    id: referenceId(paper),
    title: cleanText(paper.title),
    authors: paper.authors.map((author) => cleanText(author)).filter(Boolean),
    ...(paper.year !== undefined ? { year: paper.year } : {}),
    ...(cleanText(paper.venue) ? { venue: cleanText(paper.venue) } : {}),
    ...(doi ? { doi } : {}),
    ...(url ? { url } : {}),
    ...(cleanText(paper.abstract, 0, false)
      ? { abstract: cleanText(paper.abstract, 0, false) }
      : {}),
    addedAt: now,
  }
}

/** 同一论文重复收入时保留首次入库时间，仅补齐此前缺失的字段。 */
export const mergeReference = (existing: ReferenceEntry, incoming: ReferenceEntry): ReferenceEntry => ({
  ...existing,
  title: existing.title || incoming.title,
  authors: existing.authors.length ? existing.authors : incoming.authors,
  year: existing.year ?? incoming.year,
  venue: existing.venue ?? incoming.venue,
  doi: existing.doi ?? incoming.doi,
  url: existing.url ?? incoming.url,
  abstract: existing.abstract ?? incoming.abstract,
})

export const formatGbt7714 = (entry: ReferenceEntry): string => {
  const authors = entry.authors.map((author) => cleanText(author)).filter(Boolean)
  const authorText =
    authors.length > 3 ? `${authors.slice(0, 3).join(', ')}, et al` : authors.join(', ')
  const title = cleanText(entry.title) || 'Untitled'
  const venue = cleanText(entry.venue)
  const doi = normalizeDoi(entry.doi) ?? undefined
  const url = cleanText(entry.url)
  const segments: string[] = []
  if (authorText) {
    segments.push(authorText)
  }
  segments.push(`${title}[${venue ? 'J' : 'EB/OL'}]`)
  if (venue) {
    segments.push(entry.year !== undefined ? `${venue}, ${entry.year}` : venue)
  } else if (entry.year !== undefined) {
    segments.push(String(entry.year))
  }
  if (doi) {
    segments.push(`DOI: ${doi}`)
  } else if (url) {
    segments.push(url)
  }
  return `${segments.join('. ')}.`
}

export const formatReferenceList = (entries: ReferenceEntry[]): string =>
  entries.map(formatGbt7714).join('\n')

/** 供论文写作对话粘贴的文献清单：带 [R1] 编号约束模型按真实条目引用。 */
export const formatReferenceContext = (entries: ReferenceEntry[]): string => {
  if (!entries.length) {
    return ''
  }
  const header =
    '以下为用户文献库中的真实参考文献，写作引用时按编号 [R1]、[R2] 标注，文末按 GB/T 7714 格式列出，禁止编造其他文献：'
  const body = entries.flatMap((ref, index) => {
    const itemLines = [`[R${index + 1}] ${formatGbt7714(ref)}`]
    if (ref.abstract) {
      itemLines.push(`摘要：${cleanText(ref.abstract, 500, false)}`)
    }
    return itemLines
  })
  return [header, ...body].join('\n')
}
