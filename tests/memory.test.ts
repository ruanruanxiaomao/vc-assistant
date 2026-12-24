import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  canAccessMemoryInSpace,
  isSensitiveMemoryText,
  rankMemoriesInSpace,
} from '../src/services/memory/memory.js'

test('blocks Chinese PII keywords without relying on ASCII word boundaries', () => {
  assert.equal(isSensitiveMemoryText('我的手机号是13800138000'), true)
  assert.equal(isSensitiveMemoryText('身份证123456'), true)
  assert.equal(isSensitiveMemoryText('银行卡 6222'), true)
  assert.equal(isSensitiveMemoryText('信用卡号稍后补充'), true)
})

test('blocks phone, ID and card number formats', () => {
  assert.equal(isSensitiveMemoryText('联系方式 13800138000'), true)
  assert.equal(isSensitiveMemoryText('证件 11010519491231002X'), true)
  assert.equal(isSensitiveMemoryText('卡号 6222021234567890123'), true)
  assert.equal(isSensitiveMemoryText('记住我的电话 138-0013-8000'), true)
  assert.equal(isSensitiveMemoryText('备用联系 138 0013 8000'), true)
  assert.equal(isSensitiveMemoryText('卡号 6222 0212 3456 7890'), true)
  assert.equal(isSensitiveMemoryText('证件号 110105 19491231 002X'), true)
})

test('scopes memory mutations to global or current project space', () => {
  const memory = {
    id: 'm',
    text: 'x',
    type: 'fact' as const,
    keywords: [],
    createdAt: 0,
    updatedAt: 0,
    useCount: 0,
    pinned: false,
    enabled: true,
    spaceId: 'proj-a',
  }
  assert.equal(canAccessMemoryInSpace(memory, 'proj-a'), true)
  assert.equal(canAccessMemoryInSpace(memory, 'proj-b'), false)
  assert.equal(canAccessMemoryInSpace(memory, undefined), false)
  assert.equal(canAccessMemoryInSpace({ ...memory, spaceId: 'global' }, 'proj-b'), true)
})

test('blocks English secrets and allows ordinary preferences', () => {
  assert.equal(isSensitiveMemoryText('我的 password 是 abc'), true)
  assert.equal(isSensitiveMemoryText('sk-1234567890abcdef'), true)
  assert.equal(isSensitiveMemoryText('回答风格：先结论后展开。'), false)
})

test('project space memories never leak into other projects or global chats', () => {
  const now = Date.now()
  const make = (id: string, spaceId?: string) => ({
    id,
    text: '线性代数 特征值 复习重点',
    type: 'project' as const,
    keywords: [],
    createdAt: now,
    updatedAt: now,
    useCount: 0,
    pinned: false,
    enabled: true,
    ...(spaceId ? { spaceId } : {}),
  })
  const pool = [make('global', 'global'), make('math-space', 'proj-math'), make('cs-space', 'proj-cs')]
  assert.deepEqual(
    rankMemoriesInSpace(pool, '特征值', 10, 'proj-math', now).map((m) => m.id),
    ['math-space', 'global']
  )
  assert.deepEqual(
    rankMemoriesInSpace(pool, '特征值', 10, undefined, now).map((m) => m.id),
    ['global']
  )
})

test('rare concept tokens outrank frequent generic words in memory recall', () => {
  const now = Date.now()
  const make = (id: string, text: string) => ({
    id,
    text,
    type: 'fact' as const,
    keywords: [],
    createdAt: now,
    updatedAt: now,
    useCount: 0,
    pinned: false,
    enabled: true,
  })
  const genericReviewNotes = Array.from({ length: 9 }, (_, i) =>
    make(`generic-${i}`, i === 0 ? '期末复习提纲' : `数学科目复习安排 ${i + 1}`)
  )
  const target = make('transformer-note', 'Transformer 模型自注意力机制详解')
  const ranked = rankMemoriesInSpace(
    [...genericReviewNotes, target],
    '复习 Transformer',
    5,
    undefined,
    now
  )
  assert.equal(ranked[0]?.id, 'transformer-note')
})
