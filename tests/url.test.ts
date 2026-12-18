import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validatePublicHttpUrl } from '../src/utils/url.js'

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
