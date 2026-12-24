import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deduplicatePapers, normalizeArxivId, normalizeDoi, normalizeTitle } from '../src/services/academic/dedupe.js'
import { searchAcademicPapers } from '../src/services/academic/index.js'
import { fetchAcademicText } from '../src/services/academic/http.js'
import {
  buildArxivQuery,
  buildCrossrefUrl,
  buildOpenAlexUrl,
  buildSemanticScholarUrl,
  parseArxivAtom,
  reconstructAbstract,
  toSemanticScholarPaper,
} from '../src/services/academic/providers.js'
import type { PaperResult } from '../src/services/academic/types.js'

const paper = (overrides: Partial<PaperResult>): PaperResult => ({
  id: '',
  title: 'Attention Is All You Need',
  authors: ['Ashish Vaswani'],
  isOpenAccess: false,
  sources: ['openalex'],
  sourceUrl: '',
  ...overrides,
})

test('normalizes DOI and arXiv identifiers across URL/prefix/version forms', () => {
  assert.equal(normalizeDoi('https://doi.org/10.5555/AbC.123'), '10.5555/abc.123')
  assert.equal(normalizeDoi('  http://dx.doi.org/10.1000/XYZ  '), '10.1000/xyz')
  assert.equal(normalizeDoi(''), null)
  assert.equal(normalizeArxivId('arXiv:1706.03762v7'), '1706.03762')
  assert.equal(normalizeTitle('Attention, Is: ALL You Need!'), 'attention is all you need')
})

test('deduplicates by DOI first, merges sources/citations and fills missing DOI', () => {
  const merged = deduplicatePapers([
    paper({ title: 'Attention Is All You Need', doi: '10.5555/nips.7181', citationCount: 1000, sources: ['openalex'] }),
    paper({ title: 'Attention Is All You Need', doi: 'https://doi.org/10.5555/NIPS.7181', citationCount: 1200, isOpenAccess: true, pdfUrl: 'https://pdf.example/a.pdf', sources: ['crossref'] }),
    paper({ title: 'Attention Is All You Need', arxivId: '1706.03762', sources: ['arxiv'] }),
  ])
  assert.equal(merged.length, 1)
  assert.deepEqual(merged[0].sources, ['openalex', 'crossref', 'arxiv'])
  assert.equal(merged[0].citationCount, 1200)
  assert.equal(merged[0].isOpenAccess, true)
  assert.equal(merged[0].pdfUrl, 'https://pdf.example/a.pdf')
  assert.equal(merged[0].arxivId, '1706.03762')
})

test('gates fuzzy title merging by year or author overlap to avoid false positives', () => {
  const merged = deduplicatePapers([
    paper({ title: 'Deep Learning for Structural Health Monitoring', year: 2020, authors: ['Alice Zhang'] }),
    paper({ title: 'Deep Learning for Structural Health Monitoring', year: 2024, authors: ['Bob Li'], sources: ['crossref'] }),
    paper({ title: 'Deep Learning for Structural Health Monitoring', year: 2024, authors: ['Carol Wang'], sources: ['arxiv'] }),
  ])
  assert.equal(merged.length, 2)
})

test('reconstructs OpenAlex inverted abstract and builds year/openAccess filters', () => {
  assert.equal(reconstructAbstract({ Attention: [0], is: [1], all: [2, 4], you: [3] }), 'Attention is all you all')
  const url = new URL(buildOpenAlexUrl({ query: 'graph transformer', limit: 10, year: '2022-2024', openAccessOnly: true }))
  assert.equal(url.searchParams.get('search'), 'graph transformer')
  assert.equal(url.searchParams.get('filter'), 'publication_year:2022-2024,is_oa:true')

  const crUrl = new URL(buildCrossrefUrl({ query: 'graph', limit: 5, year: '2024' }))
  assert.equal(crUrl.searchParams.get('filter'), 'from-pub-date:2024-01-01,until-pub-date:2024-12-31')
})

test('builds safe arXiv queries and parses Atom XML links/entities without misreading tags', () => {
  assert.equal(buildArxivQuery('state space models'), 'ti:"state space models" OR abs:"state space models"')
  assert.equal(buildArxivQuery('ti:mamba AND cat:cs.LG'), 'ti:mamba AND cat:cs.LG')
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
    <entry>
      <id>http://arxiv.org/abs/2312.00752v1</id>
      <published>2023-12-01T00:00:00Z</published>
      <title>Mamba: Linear-Time Sequence Modeling with Selective State Spaces</title>
      <summary>We propose &amp; evaluate a model for &lt;sequences&gt;.</summary>
      <author><name>Albert Gu</name></author>
      <author><name>Tri Dao</name></author>
      <link href="http://arxiv.org/abs/2312.00752v1" rel="alternate" type="text/html"/>
      <link title="pdf" href="http://arxiv.org/pdf/2312.00752v1" rel="related" type="application/pdf"/>
      <arxiv:primary_category term="cs.LG"/>
    </entry>
  </feed>`
  const papers = parseArxivAtom(xml)
  assert.equal(papers.length, 1)
  assert.equal(papers[0].arxivId, '2312.00752v1')
  assert.equal(papers[0].abstract, 'We propose & evaluate a model for <sequences>.')
  assert.deepEqual(papers[0].authors, ['Albert Gu', 'Tri Dao'])
  assert.equal(papers[0].pdfUrl, 'http://arxiv.org/pdf/2312.00752v1')
  assert.equal(papers[0].landingPageUrl, 'http://arxiv.org/abs/2312.00752v1')
  assert.equal(papers[0].venue, 'cs.LG')
})

const ATOM_SAMPLE = `<?xml version="1.0"?><feed><entry><id>http://arxiv.org/abs/1706.03762v1</id><published>2017-06-12T00:00:00Z</published><title>Attention Is All You Need</title><summary>Transformer</summary><author><name>Ashish Vaswani</name></author><link rel="alternate" title="abs" href="http://arxiv.org/abs/1706.03762v1"/><link rel="related" title="pdf" href="http://arxiv.org/pdf/1706.03762v1"/></entry></feed>`

test('maps Semantic Scholar records and builds year-filtered search URLs', () => {
  const url = new URL(buildSemanticScholarUrl({ query: 'retrieval augmented generation', limit: 7, year: '2022-2025' }))
  assert.equal(url.searchParams.get('query'), 'retrieval augmented generation')
  assert.equal(url.searchParams.get('limit'), '7')
  assert.equal(url.searchParams.get('year'), '2022-2025')
  assert.match(url.searchParams.get('fields') ?? '', /openAccessPdf/)
  assert.equal(buildSemanticScholarUrl({ query: 'x', limit: 5, year: '2024;drop' }).includes('year='), false)

  const paper = toSemanticScholarPaper({
    paperId: 's2-1',
    title: '  A Survey  ',
    abstract: '  Abstract text  ',
    year: 2024,
    venue: 'NeurIPS',
    authors: [{ name: 'Alice Zhang' }, { name: '' }],
    externalIds: { DOI: '10.1000/ABC', ArXiv: '2401.00001' },
    citationCount: 42,
    referenceCount: 30,
    isOpenAccess: true,
    openAccessPdf: { url: 'https://example.com/paper.pdf' },
    url: 'https://www.semanticscholar.org/paper/s2-1',
  })
  assert.equal(paper.id, 's2-1')
  assert.equal(paper.title, 'A Survey')
  assert.equal(paper.abstract, 'Abstract text')
  assert.deepEqual(paper.authors, ['Alice Zhang'])
  assert.equal(paper.doi, '10.1000/ABC')
  assert.equal(paper.arxivId, '2401.00001')
  assert.equal(paper.pdfUrl, 'https://example.com/paper.pdf')
  assert.equal(paper.isOpenAccess, true)
  assert.deepEqual(paper.sources, ['semantic-scholar'])
  assert.equal(paper.sourceUrl, 'https://www.semanticscholar.org/paper/s2-1')
})

test('interleaves sources, dedupes DOI duplicates and reports partial source failures explicitly', async () => {
  const result = await searchAcademicPapers({
    query: 'attention',
    limit: 5,
    fetchText: async (url) => {
      if (url.includes('openalex.org')) {
        return JSON.stringify({
          results: [
            { id: 'https://openalex.org/W1', title: 'Attention Is All You Need', publication_year: 2017, ids: { doi: 'https://doi.org/10.5555/1706.03762' }, authorships: [{ author: { display_name: 'Ashish Vaswani' } }] },
            { id: 'https://openalex.org/W2', title: 'BERT: Pre-training of Deep Bidirectional Transformers', publication_year: 2019, ids: { doi: 'https://doi.org/10.5555/bert' }, authorships: [{ author: { display_name: 'Jacob Devlin' } }] },
          ],
        })
      }
      if (url.includes('crossref.org')) {
        throw new Error('HTTP 503')
      }
      if (url.includes('semanticscholar.org')) {
        return JSON.stringify({
          data: [
            {
              paperId: 's2-attention',
              title: 'Attention Is All You Need',
              year: 2017,
              externalIds: { DOI: '10.5555/1706.03762' },
              citationCount: 150000,
              isOpenAccess: true,
              openAccessPdf: { url: 'https://example.com/attention.pdf' },
            },
          ],
        })
      }
      return ATOM_SAMPLE
    },
  })
  assert.equal(result.count, 2)
  assert.deepEqual(result.failedSources, [{ source: 'crossref', error: 'HTTP 503' }])
  assert.deepEqual(result.papers[0].sources, ['openalex', 'arxiv', 'semantic-scholar'])
  assert.equal(result.papers[0].ref, 1)
  assert.equal(result.papers[0].citationCount, 150000)
  assert.ok(result.papers.every((item) => item.doi !== null))
})

test('web fetchAcademicText validates each redirect manually and enforces max response bytes', async () => {
  const originalFetch = globalThis.fetch
  try {
    let redirectMode: RequestRedirect | undefined
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      redirectMode = init?.redirect
      return new Response(null, {
        status: 302,
        headers: { Location: 'http://127.0.0.1:8080/private' },
      })
    }) as typeof fetch
    await assert.rejects(fetchAcademicText('https://example.com/works'), /不允许访问/)
    assert.equal(redirectMode, 'manual')

    globalThis.fetch = (async () =>
      new Response(new Uint8Array(4 * 1024 * 1024 + 1), { status: 200 })) as typeof fetch
    await assert.rejects(fetchAcademicText('https://example.com/works'), /超过 4 MB/)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('throws explicitly instead of returning empty results when every source fails', async () => {
  await assert.rejects(
    searchAcademicPapers({
      query: 'attention',
      fetchText: async () => {
        throw new Error('network down')
      },
    }),
    /全部学术检索源均不可用/
  )
  await assert.rejects(
    searchAcademicPapers({ query: '   ', fetchText: async () => '' }),
    /关键词不能为空/
  )
})
