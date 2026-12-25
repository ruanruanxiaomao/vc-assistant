import assert from 'node:assert/strict'
import { test } from 'node:test'

// openai 间接导入 API client，需要注入构建期全局常量
;(globalThis as Record<string, unknown>).__API_ORIGIN__ = 'https://api.deepseek.com'
const { estimateTokens } = await import('../src/services/api/openai.js')

test('estimateTokens 不再把中文低估到 length/3', () => {
  assert.equal(estimateTokens(''), 0)
  const chinese = '阅'.repeat(100)
  // 旧公式 length/3 会估成 34，中文约 1 token/字应估算在 95~110 之间
  const est = estimateTokens(chinese)
  assert.ok(est >= 95 && est <= 110, `中文 100 字估算异常: ${est}`)
})

test('estimateTokens 对英文与混合文本保持合理量级', () => {
  const english = 'The quick brown fox jumps over the lazy dog. '.repeat(10)
  const est = estimateTokens(english)
  assert.ok(est >= english.length / 4 && est <= english.length / 3, `英文估算异常: ${est}`)
  const mixed = '单词'.repeat(20) + ' vocabulary'.repeat(20)
  assert.ok(
    estimateTokens(mixed) > mixed.length / 3,
    `混合文本应高于纯 length/3: ${estimateTokens(mixed)}`
  )
})
