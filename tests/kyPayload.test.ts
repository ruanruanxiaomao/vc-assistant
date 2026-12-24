import assert from 'node:assert/strict'
import test from 'node:test'
import { buildKyWrongbookImport } from '../src/services/bridge/kyPayload.js'
import { sendJsonToKyInbox } from '../src/services/bridge/localAiServer.js'

test('buildKyWrongbookImport 生成 KY wrongbook 模块的 ky-next/import/v1 结构', () => {
  const now = new Date('2026-12-24T08:00:00.000Z')
  const payload = buildKyWrongbookImport(
    { stem: '  求 lim(x→0) sinx/x  \n', sub: 'math', answer: ' 1 ', cause: ' 公式记错/记混 ' },
    now
  )
  assert.deepEqual(payload, {
    spec: 'ky-next/import/v1',
    module: 'wrongbook',
    generatedAt: '2026-12-24T08:00:00.000Z',
    items: [
      {
        sub: 'math',
        stem: '求 lim(x→0) sinx/x',
        answer: '1',
        causes: ['公式记错/记混'],
        src: { title: 'VC 拍题', from: 'vc-ocr' },
      },
    ],
  })
})

test('buildKyWrongbookImport 支持英语学科、默认来源并省略空答案/错因', () => {
  const payload = buildKyWrongbookImport(
    { stem: 'Which word means abundant?', sub: 'en', answer: '  ', cause: '', sourceTitle: ' 阅读错题 ' },
    new Date('2026-12-24T00:00:00.000Z')
  )
  assert.deepEqual(payload.items[0], {
    sub: 'en',
    stem: 'Which word means abundant?',
    src: { title: '阅读错题', from: 'vc-ocr' },
  })
})

test('buildKyWrongbookImport 空题干显式报错且不产生导入包', () => {
  assert.throws(() => buildKyWrongbookImport({ stem: '   ', sub: 'math' }), /题干不能为空/)
})

test('sendJsonToKyInbox 在非原生环境（连接器插件不可用）显式抛错而非静默成功', async () => {
  await assert.rejects(sendJsonToKyInbox('test.json', { a: 1 }), /连接器不可用/)
})
