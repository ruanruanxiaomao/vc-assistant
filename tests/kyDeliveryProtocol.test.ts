import test from 'node:test'
import assert from 'node:assert/strict'
import {
  detectKyJsonModule,
  KY_DELIVERABLE_EXT_RE,
  kyHashForModule,
  kyExportSlug,
  normalizeKyMathPayload,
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
  assert.equal(normalized.vocabMode, undefined)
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
  for (const mode of ['article', 'smart', 'weak', 'all', 'off']) {
    const out = normalizeKyReaderPayload({ headline: 'H', paragraphs: [['A sentence.']], vocabMode: mode })
    assert.equal(out.vocabMode, mode)
  }
  assert.equal(
    normalizeKyReaderPayload({ headline: 'H', paragraphs: [['A sentence.']], vocabMode: ' ARTICLE ' }).vocabMode,
    'article'
  )
  assert.throws(
    () => normalizeKyReaderPayload({ headline: 'H', paragraphs: [['A sentence.']], vocabMode: 'bogus' }),
    /vocabMode/
  )
})

test('normalizeKyMathPayload validates stems, choice answers, maps option text and fills source', () => {
  const normalized = normalizeKyMathPayload(
    [
      {
        stem: '求极限 $\\lim_{x\\to 0}\\frac{\\sin x}{x}$',
        type: 'choice',
        options: ['A. $0$', 'B. $1$', 'C. $2$', 'D. 不存在'],
        answer: '$1$',
        explainSteps: [{ h: '考点', md: '重要极限' }],
      },
      {
        stem: '填空 $2x=4$，求 $x$',
        type: 'blank',
        options: [],
        answer: '2',
        source: '已有来源',
        explainSteps: [{ h: '考点', md: '一元一次方程' }],
      },
      {
        stem: '选择题空选项',
        type: 'choice',
        options: ['', 'B. $2$', 'C. $3$', 'D. $4$'],
        answer: '$3$',
        explainSteps: [{ h: '步骤', md: '直接计算' }],
      },
    ],
    { title: 'VC·极限专项' }
  )
  assert.equal(normalized.count, 3)
  const questions = normalized.payload as Array<Record<string, unknown>>
  assert.equal(questions[0].answer, 'B')
  assert.deepEqual(questions[0].options, ['$0$', '$1$', '$2$', '不存在'])
  assert.equal(questions[0].source, 'VC·极限专项')
  assert.equal(questions[1].source, '已有来源')
  assert.equal(questions[2].answer, 'B')
  assert.deepEqual(questions[2].options, ['$2$', '$3$', '$4$'])

  const spec = normalizeKyMathPayload(
    {
      spec: 'ky-next/import/v1',
      module: 'math',
      items: [
        {
          stem: '题干',
          type: 'choice',
          options: ['1', '2'],
          answer: 'A',
          explainSteps: [{ h: '考点', md: '测试' }],
        },
      ],
    },
    { title: '批次' }
  )
  const payload = spec.payload as Record<string, unknown>
  assert.equal((payload.items as Array<Record<string, unknown>>)[0].source, '批次')
  assert.equal((payload.items as Array<Record<string, unknown>>)[0].answer, 'A')

  assert.throws(() => normalizeKyMathPayload([{ stem: ' ', options: ['1', '2'] }], { title: 'x' }), /stem/)
  assert.throws(
    () =>
      normalizeKyMathPayload(
        [{ stem: 'q', type: 'choice', options: ['1', '2'], answer: 'E', explainSteps: ['步骤'] }],
        { title: 'x' }
      ),
    /answer/
  )
  assert.throws(
    () =>
      normalizeKyMathPayload(
        [{ stem: 'q', type: 'choice', options: ['1', '2'], answer: '3', explainSteps: ['步骤'] }],
        { title: 'x' }
      ),
    /answer/
  )
  assert.throws(
    () =>
      normalizeKyMathPayload(
        [{ stem: 'q', type: 'choice', options: ['1', '2'], answer: 'A' }],
        { title: 'x' }
      ),
    /explainSteps/
  )
  assert.throws(
    () =>
      normalizeKyMathPayload(
        [{ stem: 'q', type: 'blank', answer: ' ', explainSteps: ['步骤'] }],
        { title: 'x' }
      ),
    /answer/
  )
})

test('route mapping uses KY real reader routes and normalizes openKyApp routes', () => {
  assert.equal(kyHashForModule('reader', 'art-1'), '#/read/art-1')
  assert.equal(kyHashForModule('reader'), '#/library')
  assert.equal(kyHashForModule('math'), '#/math')
  assert.equal(kyHashForModule('math', 'm-1'), '#/math?focus=m-1')
  assert.equal(
    kyHashForModule('math', 'm-1', 'VC·极限专项'),
    '#/math?batch=VC%C2%B7%E6%9E%81%E9%99%90%E4%B8%93%E9%A1%B9&focus=m-1'
  )
  assert.equal(kyHashForModule('generic-json'), '#/md')
  assert.equal(normalizeKyRoute('#/reader'), '#/library')
  assert.equal(normalizeKyRoute('math'), '#/math')
  assert.equal(normalizeKyRoute(''), '#/library')
  assert.equal(kyExportSlug('A City: Listen!'), 'A-City-Listen!')
})
