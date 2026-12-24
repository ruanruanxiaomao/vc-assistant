/**
 * Provider logic adapted from @duskmoon/pi-academic-search
 * (src/providers/openalex.ts, crossref.ts, arxiv.ts).
 * Reworked to pure fetchText injection without node:fs or credential files.
 *
 * MIT License
 *
 * Copyright (c) 2026 duskmoon314
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import type { FetchText, PaperResult, SearchOptions } from './types.js'

const OPENALEX_API_BASE = 'https://api.openalex.org'
const CROSSREF_API_BASE = 'https://api.crossref.org'
const ARXIV_API_BASE = 'https://export.arxiv.org/api/query'
const SEMANTIC_SCHOLAR_API_BASE = 'https://api.semanticscholar.org/graph/v1'

// ---------------- OpenAlex ----------------

interface OpenAlexWork {
  id?: string
  title?: string
  display_name?: string
  publication_year?: number
  primary_location?: {
    source?: { display_name?: string }
    landing_page_url?: string
    pdf_url?: string
  }
  authorships?: Array<{ author?: { display_name?: string } }>
  cited_by_count?: number
  referenced_works_count?: number
  open_access?: { is_oa?: boolean; oa_url?: string }
  ids?: { doi?: string; openalex?: string }
  abstract_inverted_index?: Record<string, number[]>
}

export function reconstructAbstract(
  index: Record<string, number[]> | undefined
): string | undefined {
  if (!index) {
    return undefined
  }
  const words: Array<[number, string]> = []
  for (const [word, positions] of Object.entries(index)) {
    for (const pos of positions) {
      words.push([pos, word])
    }
  }
  words.sort((a, b) => a[0] - b[0])
  return words.map(([, word]) => word).join(' ')
}

export function buildOpenAlexUrl(options: SearchOptions): string {
  const params = new URLSearchParams({
    search: options.query,
    per_page: String(Math.min(options.limit, 100)),
  })
  const filters: string[] = []
  if (options.year) {
    const parts = options.year.split('-')
    if (parts.length === 1) {
      filters.push(`publication_year:${parts[0]}`)
    } else if (parts.length === 2) {
      filters.push(`publication_year:${parts[0]}-${parts[1]}`)
    }
  }
  if (options.openAccessOnly) {
    filters.push('is_oa:true')
  }
  if (filters.length > 0) {
    params.set('filter', filters.join(','))
  }
  return `${OPENALEX_API_BASE}/works?${params}`
}

export function toOpenAlexPaper(work: OpenAlexWork): PaperResult {
  const loc = work.primary_location
  const oa = work.open_access
  const doi = work.ids?.doi?.replace(/^https?:\/\/(?:dx\.)?doi\.org\//, '')
  return {
    id: work.ids?.openalex ?? doi ?? '',
    title: work.title ?? work.display_name ?? 'Untitled',
    authors: (work.authorships ?? [])
      .map((item) => item.author?.display_name ?? '')
      .filter(Boolean),
    year: work.publication_year ?? undefined,
    venue: loc?.source?.display_name ?? undefined,
    abstract: reconstructAbstract(work.abstract_inverted_index),
    doi: doi || undefined,
    citationCount: work.cited_by_count ?? undefined,
    referenceCount: work.referenced_works_count ?? undefined,
    isOpenAccess: oa?.is_oa ?? false,
    pdfUrl: oa?.oa_url ?? loc?.pdf_url ?? undefined,
    landingPageUrl: loc?.landing_page_url ?? work.id ?? undefined,
    sources: ['openalex'],
    sourceUrl: loc?.landing_page_url ?? work.id ?? '',
  }
}

export async function searchOpenAlex(
  options: SearchOptions,
  fetchText: FetchText
): Promise<PaperResult[]> {
  const raw = await fetchText(buildOpenAlexUrl(options), options.signal)
  const data = JSON.parse(raw) as { results?: OpenAlexWork[] }
  return (data.results ?? []).map(toOpenAlexPaper)
}

// ---------------- Crossref ----------------

interface CrossrefWork {
  DOI?: string
  title?: string[]
  author?: Array<{ given?: string; family?: string }>
  'published-print'?: { 'date-parts'?: number[][] }
  'published-online'?: { 'date-parts'?: number[][] }
  issued?: { 'date-parts'?: number[][] }
  'container-title'?: string[]
  abstract?: string
  'is-referenced-by-count'?: number
  'references-count'?: number
  link?: Array<{ URL?: string; 'content-type'?: string }>
  URL?: string
  license?: Array<{ URL?: string }>
}

export function buildCrossrefUrl(options: SearchOptions): string {
  const params = new URLSearchParams({
    query: options.query,
    rows: String(Math.min(options.limit, 50)),
  })
  if (options.year) {
    const parts = options.year.split('-')
    if (parts.length === 1) {
      params.set('filter', `from-pub-date:${parts[0]}-01-01,until-pub-date:${parts[0]}-12-31`)
    } else if (parts.length === 2) {
      params.set('filter', `from-pub-date:${parts[0]}-01-01,until-pub-date:${parts[1]}-12-31`)
    }
  }
  return `${CROSSREF_API_BASE}/works?${params}`
}

export function toCrossrefPaper(work: CrossrefWork): PaperResult {
  const pub = work['published-print'] ?? work['published-online'] ?? work.issued
  const year = pub?.['date-parts']?.[0]?.[0]
  const pdfUrl = work.link?.find((link) => link['content-type']?.includes('pdf'))?.URL
  const hasOaLicense = (work.license ?? []).some(
    (item) => item.URL?.includes('creativecommons') || item.URL?.includes('open')
  )
  return {
    id: work.DOI ?? '',
    title: work.title?.[0] ?? 'Untitled',
    authors: (work.author ?? [])
      .map((author) => [author.given, author.family].filter(Boolean).join(' '))
      .filter(Boolean),
    year,
    venue: work['container-title']?.[0] ?? undefined,
    abstract: work.abstract?.replace(/<[^>]+>/g, ''),
    doi: work.DOI,
    citationCount: work['is-referenced-by-count'] ?? undefined,
    referenceCount: work['references-count'] ?? undefined,
    isOpenAccess: hasOaLicense || Boolean(pdfUrl),
    pdfUrl,
    landingPageUrl: work.URL ?? undefined,
    sources: ['crossref'],
    sourceUrl: work.DOI ? `https://doi.org/${work.DOI}` : (work.URL ?? ''),
  }
}

export async function searchCrossref(
  options: SearchOptions,
  fetchText: FetchText
): Promise<PaperResult[]> {
  const raw = await fetchText(buildCrossrefUrl(options), options.signal)
  const data = JSON.parse(raw) as { message?: { items?: CrossrefWork[] } }
  const results = (data.message?.items ?? []).map(toCrossrefPaper)
  return options.openAccessOnly ? results.filter((paper) => paper.isOpenAccess) : results
}

// ---------------- arXiv ----------------

const ARXIV_FIELD_PREFIX_RE = /\b(?:ti|au|abs|cat|all):/i
const ARXIV_BOOLEAN_OP_RE = /\b(?:AND|OR|ANDNOT)\b/

export function buildArxivQuery(query: string): string {
  if (ARXIV_FIELD_PREFIX_RE.test(query) || ARXIV_BOOLEAN_OP_RE.test(query)) {
    return query
  }
  const escaped = query.replace(/"/g, "'")
  return `ti:"${escaped}" OR abs:"${escaped}"`
}

export function buildArxivUrl(options: SearchOptions): string {
  const params = new URLSearchParams({
    search_query: buildArxivQuery(options.query),
    start: '0',
    max_results: String(Math.min(options.limit, 50)),
    sortBy: 'relevance',
    sortOrder: 'descending',
  })
  return `${ARXIV_API_BASE}?${params}`
}

const decodeXmlEntities = (text: string): string =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&')

const extractTag = (xml: string, tag: string): string | undefined => {
  const match = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'm'))
  return match?.[1] ? decodeXmlEntities(match[1]) : undefined
}

const extractLinkAttributes = (xml: string): Array<Map<string, string>> => {
  const results: Array<Map<string, string>> = []
  const linkRe = /<link\s([^>]*)\/>/g
  let match: RegExpExecArray | null
  while ((match = linkRe.exec(xml)) !== null) {
    const attrs = new Map<string, string>()
    const attrRe = /(\w[\w:-]*)\s*=\s*"([^"]*)"/g
    let attrMatch: RegExpExecArray | null
    while ((attrMatch = attrRe.exec(match[1])) !== null) {
      attrs.set(attrMatch[1].toLowerCase(), attrMatch[2])
    }
    results.push(attrs)
  }
  return results
}

const findLinkHref = (xml: string, key: string, value: string): string | undefined => {
  for (const attrs of extractLinkAttributes(xml)) {
    const href = attrs.get('href')
    if (attrs.get(key) === value && href) {
      return decodeXmlEntities(href)
    }
  }
  return undefined
}

export function parseArxivAtom(xml: string): PaperResult[] {
  const papers: PaperResult[] = []
  for (const block of xml.split('<entry>').slice(1)) {
    const endIdx = block.indexOf('</entry>')
    if (endIdx === -1) {
      continue
    }
    const entryXml = block.slice(0, endIdx)
    const title = extractTag(entryXml, 'title')?.replace(/\s+/g, ' ').trim() ?? 'Untitled'
    if (!title || title === 'No results found') {
      continue
    }

    const published = extractTag(entryXml, 'published')
    const idUrl = extractTag(entryXml, 'id')
    const arxivMatch = idUrl?.match(/abs\/(\d+\.\d+(?:v\d+)?|[a-z-]+\/\d+(?:v\d+)?)/i)
    const arxivId = arxivMatch?.[1]
    const doi = entryXml.match(/<arxiv:doi[^>]*>([^<]+)<\/arxiv:doi>/)?.[1]?.trim()
    const authors: string[] = []
    for (const authorBlock of entryXml.split('<author>').slice(1)) {
      const authorEnd = authorBlock.indexOf('</author>')
      if (authorEnd === -1) {
        continue
      }
      const name = extractTag(authorBlock.slice(0, authorEnd), 'name')
      if (name) {
        authors.push(name.trim())
      }
    }
    const pdfUrl =
      findLinkHref(entryXml, 'title', 'pdf') ??
      (arxivId ? `https://arxiv.org/pdf/${arxivId}` : undefined)
    const landingPageUrl =
      findLinkHref(entryXml, 'rel', 'alternate') ??
      findLinkHref(entryXml, 'title', 'abs') ??
      (arxivId ? `https://arxiv.org/abs/${arxivId}` : idUrl ?? '')
    const yearText = published?.slice(0, 4)
    const year = yearText ? parseInt(yearText, 10) : undefined

    papers.push({
      id: arxivId ?? doi ?? landingPageUrl,
      title,
      authors,
      year: year && Number.isFinite(year) ? year : undefined,
      venue: entryXml.match(/<arxiv:primary_category[^>]*term="([^"]+)"/)?.[1],
      abstract: extractTag(entryXml, 'summary')?.replace(/\s+/g, ' ').trim(),
      doi,
      arxivId,
      isOpenAccess: true,
      pdfUrl,
      landingPageUrl,
      sources: ['arxiv'],
      sourceUrl: landingPageUrl,
    })
  }
  return papers
}

export async function searchArxiv(
  options: SearchOptions,
  fetchText: FetchText
): Promise<PaperResult[]> {
  const xml = await fetchText(buildArxivUrl(options), options.signal)
  let results = parseArxivAtom(xml)
  if (options.year) {
    const parts = options.year.split('-')
    const fromYear = parseInt(parts[0], 10)
    const toYear = parts[1] ? parseInt(parts[1], 10) : fromYear
    if (Number.isFinite(fromYear) && Number.isFinite(toYear)) {
      results = results.filter(
        (paper) => paper.year !== undefined && paper.year >= fromYear && paper.year <= toYear
      )
    }
  }
  if (options.openAccessOnly) {
    results = results.filter((paper) => paper.isOpenAccess)
  }
  return results
}

// ---------------- Semantic Scholar ----------------

interface SemanticScholarPaper {
  paperId?: string
  title?: string
  abstract?: string | null
  year?: number | null
  venue?: string | null
  authors?: Array<{ name?: string }>
  externalIds?: { DOI?: string; ArXiv?: string } | null
  citationCount?: number | null
  referenceCount?: number | null
  isOpenAccess?: boolean
  openAccessPdf?: { url?: string } | null
  url?: string | null
}

const SEMANTIC_SCHOLAR_FIELDS = [
  'paperId',
  'title',
  'abstract',
  'year',
  'venue',
  'authors',
  'externalIds',
  'citationCount',
  'referenceCount',
  'isOpenAccess',
  'openAccessPdf',
  'url',
].join(',')

export function buildSemanticScholarUrl(options: SearchOptions): string {
  const params = new URLSearchParams({
    query: options.query,
    limit: String(Math.min(options.limit, 100)),
    fields: SEMANTIC_SCHOLAR_FIELDS,
  })
  if (options.year && /^\d{4}(?:-\d{4})?$/.test(options.year)) {
    params.set('year', options.year)
  }
  return `${SEMANTIC_SCHOLAR_API_BASE}/paper/search?${params}`
}

export function toSemanticScholarPaper(paper: SemanticScholarPaper): PaperResult {
  const doi = paper.externalIds?.DOI ?? undefined
  const arxivId = paper.externalIds?.ArXiv ?? undefined
  const pdfUrl = paper.openAccessPdf?.url ?? undefined
  return {
    id: paper.paperId ?? doi ?? arxivId ?? '',
    title: paper.title?.trim() || 'Untitled',
    authors: (paper.authors ?? []).map((author) => author.name?.trim() ?? '').filter(Boolean),
    year: typeof paper.year === 'number' ? paper.year : undefined,
    venue: paper.venue?.trim() || undefined,
    abstract: paper.abstract?.trim() || undefined,
    doi,
    arxivId,
    citationCount: paper.citationCount ?? undefined,
    referenceCount: paper.referenceCount ?? undefined,
    isOpenAccess: paper.isOpenAccess === true || Boolean(pdfUrl),
    pdfUrl,
    landingPageUrl: paper.url ?? undefined,
    sources: ['semantic-scholar'],
    sourceUrl: paper.url ?? (doi ? `https://doi.org/${doi}` : (pdfUrl ?? '')),
  }
}

export async function searchSemanticScholar(
  options: SearchOptions,
  fetchText: FetchText
): Promise<PaperResult[]> {
  const raw = await fetchText(buildSemanticScholarUrl(options), options.signal)
  const data = JSON.parse(raw) as { data?: SemanticScholarPaper[] }
  const results = (data.data ?? []).map(toSemanticScholarPaper)
  return options.openAccessOnly ? results.filter((paper) => paper.isOpenAccess) : results
}
