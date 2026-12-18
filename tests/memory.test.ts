import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isSensitiveMemoryText } from '../src/services/memory/memory.js'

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
})

test('blocks English secrets and allows ordinary preferences', () => {
  assert.equal(isSensitiveMemoryText('我的 password 是 abc'), true)
  assert.equal(isSensitiveMemoryText('sk-1234567890abcdef'), true)
  assert.equal(isSensitiveMemoryText('回答风格：先结论后展开。'), false)
})
