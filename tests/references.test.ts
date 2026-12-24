import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PaperResult } from '../src/services/academic/types.js'
import {
  formatGbt7714,
  formatReferenceContext,
  formatReferenceList,
  mergeReference,
  paperToReference,
  referenceId,
  type ReferenceEntry,
} from '../src/services/references/library.js'

const paper = (overrides: Partial<PaperResult> = {}): PaperResult => ({
  id: 'p1',
  title: 'Attention Is All You Need',
  authors: ['Ashish Vaswani'],
  isOpenAccess: false,
  sources: ['openalex'],
  sourceUrl: 'https://openalex.org/W1',
  ...overrides,
})

const entry = (overrides: Partial<ReferenceEntry> = {}): ReferenceEntry => ({
  id: 'doi:10.5555/3295222',
  title: 'Attention Is All You Need',
  authors: ['Ashish Vaswani'],
  year: 2017,
  venue: 'NeurIPS',
  doi: '10.5555/3295222',
  addedAt: 1000,
  ...overrides,
})

test('referenceId 优先 DOI，其次 arXiv，最后归一化标题', () => {
  assert.equal(
    referenceId(paper({ doi: 'https://doi.org/10.5555/AbC.1', arxivId: '1706.03762' })),
    'doi:10.5555/abc.1'
  )
  assert.equal(referenceId(paper({ arxivId: 'arXiv:1706.03762v3' })), 'arxiv:1706.03762')
  assert.equal(
    referenceId(paper({ title: 'Attention, Is: ALL You Need!' })),
    'title:attention is all you need'
  )
})

test('paperToReference 提取字段、压平换行并推导链接与规范 DOI', () => {
  const ref = paperToReference(
    paper({
      title: 'Attention\n  Is All You Need.',
      authors: ['Ashish Vaswani'],
      doi: 'https://doi.org/10.5555/AbC',
      landingPageUrl: undefined,
      sourceUrl: 'https://arxiv.org/abs/1706.03762',
      abstract: 'We  propose\n a model.',
    }),
    2000
  )
  assert.equal(ref.id, 'doi:10.5555/abc')
  assert.equal(ref.doi, '10.5555/abc')
  assert.equal(ref.title, 'Attention Is All You Need')
  assert.equal(ref.abstract, 'We propose a model.')
  assert.equal(ref.url, 'https://arxiv.org/abs/1706.03762')
  assert.equal(ref.addedAt, 2000)

  const withDoiUrl = paperToReference(paper({ doi: '10.1000/xyz', sourceUrl: '' }))
  assert.equal(withDoiUrl.url, 'https://doi.org/10.1000/xyz')
})

test('mergeReference 保留原 id 与 addedAt，仅补齐缺失字段并保留非空值', () => {
  const merged = mergeReference(
    entry({ abstract: undefined, venue: 'NeurIPS' }),
    entry({
      id: 'doi:other',
      addedAt: 9999,
      venue: 'Other Venue',
      abstract: 'New abstract',
      url: 'https://doi.org/10.5555/3295222',
      authors: [],
    })
  )
  assert.equal(merged.id, 'doi:10.5555/3295222')
  assert.equal(merged.addedAt, 1000)
  assert.equal(merged.venue, 'NeurIPS')
  assert.equal(merged.abstract, 'New abstract')
  assert.equal(merged.url, 'https://doi.org/10.5555/3295222')
})

test('formatGbt7714 处理期刊、预印本、多作者与缺字段', () => {
  assert.equal(
    formatGbt7714(
      entry({
        title: 'Attention Is All You Need.',
        authors: ['Ashish Vaswani', 'Noam Shazeer', 'Niki Parmar', 'Jakob Uszkoreit'],
      })
    ),
    'Ashish Vaswani, Noam Shazeer, Niki Parmar, et al. Attention Is All You Need[J]. NeurIPS, 2017. DOI: 10.5555/3295222.'
  )
  assert.equal(
    formatGbt7714(
      entry({
        title: 'Mask R-CNN',
        authors: ['Kaiming He'],
        venue: undefined,
        doi: undefined,
        url: 'https://arxiv.org/abs/1703.06870',
      })
    ),
    'Kaiming He. Mask R-CNN[EB/OL]. 2017. https://arxiv.org/abs/1703.06870.'
  )
  assert.equal(
    formatGbt7714(entry({ title: 'Deep\n Learning Survey', authors: [], year: undefined, doi: undefined, url: undefined })),
    'Deep Learning Survey[J]. NeurIPS.'
  )
})

test('formatReferenceList 与 formatReferenceContext 输出编号引用与摘要', () => {
  const list = [entry(), entry({ id: 'arxiv:1', title: 'Paper Two', authors: ['Li Ming'] })]
  assert.equal(formatReferenceList(list).split('\n').length, 2)
  const context = formatReferenceContext(list)
  assert.ok(context.includes('[R1] Ashish Vaswani. Attention Is All You Need[J]'))
  assert.ok(context.includes('[R2] Li Ming. Paper Two[J]'))
  assert.equal(formatReferenceList([]), '')
})
