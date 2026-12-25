import test from 'node:test'
import assert from 'node:assert/strict'
import {
  detectKyJsonModule,
  KY_DELIVERABLE_EXT_RE,
  kyHashForModule,
  kyExportSlug,
  normalizeKyReaderPayload,
  normalizeKyRoute,
  resolveKyTargetModule,
} from '../src/services/bridge/kyDeliveryProtocol.js'

test('KY_DELIVERABLE_EXT_RE allows .json and learning files, rejects archives and executables', () => {
  for (const name of [
    'a.json',
    'a.md',
    'a.markdown',
    'a.txt',
    'a.pdf',
    'a.epub',
    'a.html',
    'a.HTM',
  ]) {
    assert.equal(KY_DELIVERABLE_EXT_RE.test(name), true, name)
  }
  for (const name of ['a.zip', 'a.exe', 'a.docx', 'a.apk']) {
    assert.equal(KY_DELIVERABLE_EXT_RE.test(name), false, name)
  }
})

test('detectKyJsonModule covers envelopes, bare arrays, single objects and generic fallback', () => {
  const reader = { headline: 'Title', paragraphs: [[{ en: 'A city listens.', cn: '倾听' }]] }
  assert.equal(detectKyJsonModule({ articles: [reader] }), 'reader')
  assert.equal(detectKyJsonModule([reader]), 'reader')
  assert.equal(detectKyJsonModule(reader), 'reader')
  assert.equal(detectKyJsonModule({ title: 'Reading', text: 'Some body text.' }), 'reader')
  assert.equal(detectKyJsonModule([{ stem: '1+1=?', options: ['2'] }]), 'math')
  assert.equal(detectKyJsonModule({ items: [{ stem: '1+1=?' }] }), 'math')
  assert.equal(
    detectKyJsonModule({ items: [{ snap: { stem: 'x' }, causes: ['粗心'] }] }),
    'wrongbook'
  )
  assert.equal(detectKyJsonModule([{ snap: { stem: 'x' } }]), 'wrongbook')
  assert.equal(detectKyJsonModule({ title: 'Essay', model: { paragraphs: [['Hi.']] } }), 'essay')
  assert.equal(detectKyJsonModule([{ title: 'E', model: { paragraphs: [] } }]), 'essay')
  assert.equal(detectKyJsonModule({ format: 'ky-next-connector' }), 'bundle')
  assert.equal(detectKyJsonModule({ spec: 'ky-next/import/v1', module: 'math' }), 'math')
  assert.equal(detectKyJsonModule({ outline: ['a', 'b'], version: 1 }), 'generic-json')
})

test('resolveKyTargetModule honors non-auto hint and falls back to detected module', () => {
  assert.equal(resolveKyTargetModule({ headline: 'H', paragraphs: [] }, 'math'), 'math')
  assert.equal(resolveKyTargetModule({ stem: 'q' }, 'auto'), 'math')
  assert.equal(resolveKyTargetModule({ foo: 1 }, 'auto'), 'generic-json')
})

test('normalizeKyReaderPayload validates required fields and keeps en/cn/vocab/syntax', () => {
  const normalized = normalizeKyReaderPayload({
    headline: '  The Listening City  ',
    source: 'The Economist',
    paragraphs: [
      [
        {
          en: 'The city began to listen.',
          cn: '城市开始倾听。',
          vocab: [{ w: 'listen' }],
          syntax: ['begin to do'],
        },
        { en: '   ', cn: '空句' },
      ],
      ['Standalone string sentence.'],
    ],
  })
  assert.equal(normalized.headline, 'The Listening City')
  assert.equal(normalized.footer, 'The Economist')
  assert.equal(normalized.category, 'intensive')
  const paragraphs = normalized.paragraphs as Array<Array<Record<string, unknown>>>
  assert.equal(paragraphs.length, 2)
  assert.equal(paragraphs[0].length, 1)
  assert.deepEqual(paragraphs[0][0].syntax, ['begin to do'])

  assert.throws(() => normalizeKyReaderPayload({ headline: ' ', paragraphs: [['x']] }), /headline/)
  assert.throws(() => normalizeKyReaderPayload({ headline: 'H', paragraphs: [] }), /paragraphs/)
  assert.throws(
    () => normalizeKyReaderPayload({ headline: 'H', paragraphs: [[{ en: ' ', cn: '无' }]] }),
    /en 不能为空/
  )
})

test('route mapping uses KY real reader routes and normalizes openKyApp routes', () => {
  assert.equal(kyHashForModule('reader', 'art-1'), '#/read/art-1')
  assert.equal(kyHashForModule('reader'), '#/library')
  assert.equal(kyHashForModule('math'), '#/math')
  assert.equal(kyHashForModule('generic-json'), '#/md')
  assert.equal(normalizeKyRoute('#/reader'), '#/library')
  assert.equal(normalizeKyRoute('math'), '#/math')
  assert.equal(normalizeKyRoute(''), '#/library')
  assert.equal(kyExportSlug('A City: Listen!'), 'A-City-Listen!')
})
