import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isLoopbackHostHeader,
  isLoopbackOrigin,
  corsHeadersForOrigin,
  isBearerTokenValid,
  evaluateHttpAccess,
} from './loopback-auth.mjs'

test('isLoopbackHostHeader accepts only loopback hosts and rejects rebinding hosts', () => {
  assert.equal(isLoopbackHostHeader('127.0.0.1:18765'), true)
  assert.equal(isLoopbackHostHeader('localhost:18765'), true)
  assert.equal(isLoopbackHostHeader('[::1]:18765'), true)
  assert.equal(isLoopbackHostHeader('evil.example.com'), false)
  assert.equal(isLoopbackHostHeader('127.0.0.1.evil.com'), false)
  assert.equal(isLoopbackHostHeader('127.0.0.1:99999:bad'), false)
  assert.equal(isLoopbackHostHeader('192.168.1.10:18765'), false)
  assert.equal(isLoopbackHostHeader(undefined), false)
})

test('isLoopbackOrigin rejects external origins and allows loopback or absent Origin', () => {
  assert.equal(isLoopbackOrigin('https://localhost'), true)
  assert.equal(isLoopbackOrigin('http://127.0.0.1:18344'), true)
  assert.equal(isLoopbackOrigin(undefined), true)
  assert.equal(isLoopbackOrigin('https://evil.example.com'), false)
  assert.equal(isLoopbackOrigin('https://localhost.evil.com'), false)
  assert.equal(isLoopbackOrigin('null'), false)
})

test('corsHeadersForOrigin never uses wildcard and only echoes loopback Origin', () => {
  const ok = corsHeadersForOrigin('https://localhost', 'Content-Type, Authorization')
  assert.equal(ok['Access-Control-Allow-Origin'], 'https://localhost')
  assert.equal(ok.Vary, 'Origin')
  const bad = corsHeadersForOrigin('https://evil.example.com', 'Content-Type, Authorization')
  assert.equal(bad['Access-Control-Allow-Origin'], undefined)
  assert.notEqual(bad['Access-Control-Allow-Origin'], '*')
})

test('isBearerTokenValid uses exact token match', () => {
  assert.equal(isBearerTokenValid('Bearer secret-123', 'secret-123'), true)
  assert.equal(isBearerTokenValid('bearer secret-123', 'secret-123'), false)
  assert.equal(isBearerTokenValid('Bearer wrong', 'secret-123'), false)
  assert.equal(isBearerTokenValid('Bearer ', 'secret-123'), false)
  assert.equal(isBearerTokenValid(undefined, 'secret-123'), false)
})

test('evaluateHttpAccess enforces Host, Origin, preflight and route Bearer token', () => {
  const opts = { token: 'tok-1', allowHeaders: 'Content-Type, Authorization' }

  const preflight = evaluateHttpAccess(
    { method: 'OPTIONS', headers: { host: '127.0.0.1:28765', origin: 'https://localhost' } },
    { ...opts, authRequired: false }
  )
  assert.equal(preflight.ok, true)
  assert.equal(preflight.preflight, true)
  assert.equal(preflight.cors['Access-Control-Allow-Origin'], 'https://localhost')

  const evilHost = evaluateHttpAccess(
    { method: 'POST', headers: { host: 'evil.example.com', origin: 'https://localhost' } },
    { ...opts, authRequired: true }
  )
  assert.equal(evilHost.ok, false)
  assert.equal(evilHost.status, 403)

  const evilOrigin = evaluateHttpAccess(
    { method: 'POST', headers: { host: '127.0.0.1:28765', origin: 'https://evil.example.com' } },
    { ...opts, authRequired: true }
  )
  assert.equal(evilOrigin.ok, false)
  assert.equal(evilOrigin.status, 403)

  const noToken = evaluateHttpAccess(
    { method: 'POST', headers: { host: '127.0.0.1:28765' } },
    { ...opts, authRequired: true }
  )
  assert.equal(noToken.ok, false)
  assert.equal(noToken.status, 401)

  const good = evaluateHttpAccess(
    {
      method: 'POST',
      headers: { host: '127.0.0.1:28765', origin: 'https://localhost', authorization: 'Bearer tok-1' },
    },
    { ...opts, authRequired: true }
  )
  assert.equal(good.ok, true)
  assert.equal(good.cors['Access-Control-Allow-Origin'], 'https://localhost')
})
