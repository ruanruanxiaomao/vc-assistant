import assert from 'node:assert/strict'
import { test } from 'node:test'
import { callServerTool, testMcpServer } from '../src/services/mcp/client.js'
import { isAllowedMcpEndpointUrl } from '../src/services/mcp/registry.js'
import type { McpServerConfig } from '../src/services/settings.js'

const server = (id: string): McpServerConfig => ({
  id,
  name: 'Test MCP',
  url: `https://mcp-${id}.example.com/mcp`,
  enabled: true,
})

const jsonResponse = (id: unknown, result: Record<string, unknown>) =>
  new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

test('registry only accepts public https or explicit loopback http endpoints', () => {
  assert.equal(isAllowedMcpEndpointUrl('https://mcp.example.com/mcp'), true)
  assert.equal(isAllowedMcpEndpointUrl('http://127.0.0.1:18766/mcp'), true)
  assert.equal(isAllowedMcpEndpointUrl('https://127.0.0.1:8443/mcp'), false)
  assert.equal(isAllowedMcpEndpointUrl('https://192.168.1.10/mcp'), false)
  assert.equal(isAllowedMcpEndpointUrl('https://169.254.169.254/latest/meta-data'), false)
  assert.equal(isAllowedMcpEndpointUrl('https://user:pass@mcp.example.com/mcp'), false)
  assert.equal(isAllowedMcpEndpointUrl('http://mcp.example.com/mcp'), false)
})

test('SSE response ignores notifications and matches the JSON-RPC request id', async () => {
  const originalFetch = globalThis.fetch
  try {
    let toolsListId: unknown
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { id?: unknown; method: string }
      if (body.method === 'notifications/initialized') {
        return new Response('', { status: 202 })
      }
      if (body.method === 'tools/list') {
        toolsListId = body.id
        const sse = [
          'data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":1}}',
          '',
          `data: {"jsonrpc":"2.0","id":${String(body.id)},"result":{"tools":[{"name":"alpha"}]}}`,
          '',
        ].join('\n')
        return new Response(sse, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        })
      }
      return jsonResponse(body.id, {})
    }) as typeof fetch

    const count = await testMcpServer(server('sse'))
    assert.equal(count, 1)
    assert.equal(typeof toolsListId, 'number')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('force test fails even when a cached tool list exists and does not keep an empty cache', async () => {
  const originalFetch = globalThis.fetch
  const target = server('cache')
  try {
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { id?: unknown; method: string }
      if (body.method === 'notifications/initialized') {
        return new Response('', { status: 202 })
      }
      if (body.method === 'tools/list') {
        return jsonResponse(body.id, { tools: [{ name: 'alpha' }] })
      }
      return jsonResponse(body.id, {})
    }) as typeof fetch
    assert.equal(await testMcpServer(target), 1)

    globalThis.fetch = (async () => {
      throw new Error('network down')
    }) as typeof fetch
    await assert.rejects(testMcpServer(target), /network down/)

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { id?: unknown; method: string }
      if (body.method === 'notifications/initialized') {
        return new Response('', { status: 202 })
      }
      if (body.method === 'tools/list') {
        return jsonResponse(body.id, { tools: [{ name: 'alpha' }, { name: 'beta' }] })
      }
      return jsonResponse(body.id, {})
    }) as typeof fetch
    assert.equal(await testMcpServer(target), 2)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('MCP blocks oversized responses, excessive tool pages and oversized fallback JSON', async () => {
  const originalFetch = globalThis.fetch
  try {
    globalThis.fetch = (async () =>
      new Response(new Uint8Array(2 * 1024 * 1024 + 1), { status: 200 })) as typeof fetch
    await assert.rejects(testMcpServer(server('large')), /超过 2 MB/)

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { id?: unknown; method: string }
      if (body.method === 'notifications/initialized') {
        return new Response('', { status: 202 })
      }
      if (body.method === 'tools/list') {
        return jsonResponse(body.id, { tools: [], nextCursor: 'next' })
      }
      return jsonResponse(body.id, {})
    }) as typeof fetch
    await assert.rejects(testMcpServer(server('pages')), /分页超过/)

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { id?: unknown; method: string }
      if (body.method === 'notifications/initialized') {
        return new Response('', { status: 202 })
      }
      if (body.method === 'tools/call') {
        return jsonResponse(body.id, { content: [], image: 'x'.repeat(30_000) })
      }
      return jsonResponse(body.id, {})
    }) as typeof fetch
    const result = await callServerTool(server('fallback'), 'alpha')
    assert.ok(result.includes('结果过长已截断'))
    assert.ok(result.length < 21_000)
  } finally {
    globalThis.fetch = originalFetch
  }
})
