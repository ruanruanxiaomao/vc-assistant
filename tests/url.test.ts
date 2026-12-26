import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validatePublicHttpUrl } from '../src/utils/url.js'

;(globalThis as Record<string, unknown>).__API_ORIGIN__ = 'https://api.deepseek.com'

test('accepts public http/https URLs', () => {
  assert.equal(validatePublicHttpUrl('https://example.com/a').hostname, 'example.com')
  assert.equal(validatePublicHttpUrl('http://93.184.216.34/').hostname, '93.184.216.34')
})

test('rejects non-http schemes, credentials and private hosts', () => {
  for (const value of [
    'file:///etc/hosts',
    'javascript:alert(1)',
    'https://user:pass@example.com/',
    'http://localhost/',
    'http://127.0.0.1/',
    'http://10.0.0.1/',
    'http://192.168.1.2/',
    'http://169.254.169.254/',
    'http://[::1]/',
  ]) {
    assert.throws(() => validatePublicHttpUrl(value), `expected rejection: ${value}`)
  }
})

test('browser tool normalizes public URLs and only exempts signed workspace preview URLs', async () => {
  const { normalizeBrowserUrl } = await import('../src/services/agent/toolHandlers/browserTools.js')
  assert.equal(normalizeBrowserUrl('example.com/a'), 'https://example.com/a')
  assert.equal(normalizeBrowserUrl('http://93.184.216.34/'), 'http://93.184.216.34/')
  const preview = 'http://127.0.0.1:18346/preview/123e4567-e89b-12d3-a456-426614174000'
  assert.equal(normalizeBrowserUrl(preview), preview)
  for (const value of [
    'http://127.0.0.1:18343/mcp',
    'http://localhost:18343/',
    'http://192.168.1.2/',
    'http://127.0.0.1:18346/preview/not-a-token',
    'file:///etc/hosts',
  ]) {
    assert.throws(() => normalizeBrowserUrl(value), `expected rejection: ${value}`)
  }
})
