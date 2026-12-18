import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Message } from '../src/services/chat/types.js'

// compaction 间接导入 API client，它依赖构建期注入的全局常量。
;(globalThis as Record<string, unknown>).__API_ORIGIN__ = 'https://api.deepseek.com'
const { buildCompactionTranscriptBatches } = await import(
  '../src/services/chat/compaction.js'
)

const userMessage = (id: string, content: string): Message =>
  ({
    id,
    role: 'user',
    createdAt: 1,
    content,
    files: [],
  }) as Message

test('splits long candidate ranges into chronological batches without losing early messages', () => {
  const messages = [
    userMessage('m1', 'EARLY_MARKER ' + 'a'.repeat(4000)),
    userMessage('m2', 'b'.repeat(4000)),
    userMessage('m3', 'c'.repeat(4000)),
    userMessage('m4', 'LATE_MARKER ' + 'd'.repeat(4000)),
  ]
  const batches = buildCompactionTranscriptBatches(messages, 6000)
  assert.ok(batches.length >= 2)
  assert.ok(batches[0]?.includes('EARLY_MARKER'))
  assert.ok(batches.at(-1)?.includes('LATE_MARKER'))
})

test('splits a single oversized message across batches', () => {
  const message = userMessage('big', 'START ' + 'x'.repeat(9000) + ' END')
  const batches = buildCompactionTranscriptBatches([message], 5000)
  assert.equal(batches.length, 2)
  assert.ok(batches[0]?.startsWith('用户：START'))
  assert.ok(batches[1]?.includes('END'))
})
