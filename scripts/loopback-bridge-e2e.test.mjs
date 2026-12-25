import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptsDir = fileURLToPath(new URL('.', import.meta.url))

const rawHttp = ({ port, path, method = 'GET', headers = {}, body }) =>
  new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path, method, headers },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) })
        })
      }
    )
    req.on('error', reject)
    req.end(body)
  })

const startScript = async (file, env, port, readyPath) => {
  const child = spawn(process.execPath, [join(scriptsDir, file)], {
    env: { ...process.env, ...env, ADB_REVERSE: '0', WB_DISCOVER: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (d) => (output += d.toString()))
  child.stderr.on('data', (d) => (output += d.toString()))
  const stop = () => {
    try {
      execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {
      /* 进程已退出 */
    }
  }
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) {
      throw new Error(`${file} 提前退出：\n${output}`)
    }
    try {
      await rawHttp({ port, path: readyPath })
      return { child, stop, getOutput: () => output }
    } catch {
      await new Promise((r) => setTimeout(r, 250))
    }
  }
  stop()
  throw new Error(`${file} 启动超时：\n${output}`)
}

test('usb-agent-bridge enforces token/Host/Origin and cleans temporary images', async () => {
  const imageDir = mkdtempSync(join(tmpdir(), 'vc-usb-img-test-'))
  const staleFile = join(imageDir, 'shot-old.png')
  mkdirSync(imageDir, { recursive: true })
  writeFileSync(staleFile, Buffer.from('89504e47', 'hex'))
  const oldTime = new Date(Date.now() - 48 * 3600 * 1000)
  utimesSync(staleFile, oldTime, oldTime)

  const port = 28865
  const proc = await startScript(
    'usb-agent-bridge.mjs',
    { BRIDGE_PORT: String(port), BRIDGE_BACKEND: 'mock', BRIDGE_TOKEN: 'test-bridge-token', BRIDGE_IMAGE_DIR: imageDir },
    port,
    '/healthz'
  )
  try {
    assert.deepEqual(readdirSync(imageDir), [], '启动时应清理超过 24h 的遗留截图')

    const noToken = await rawHttp({ port, path: '/v1/models' })
    assert.equal(noToken.status, 401)
    assert.equal(noToken.headers['www-authenticate'], 'Bearer')

    const chatNoToken = await rawHttp({
      port, path: '/v1/chat/completions', method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: '{"messages":[]}',
    })
    assert.equal(chatNoToken.status, 401)

    const badHost = await rawHttp({
      port, path: '/v1/models',
      headers: { Host: 'evil.example.com', Authorization: 'Bearer test-bridge-token' },
    })
    assert.equal(badHost.status, 403)

    const badOrigin = await rawHttp({
      port, path: '/v1/models',
      headers: { Origin: 'https://evil.example.com', Authorization: 'Bearer test-bridge-token' },
    })
    assert.equal(badOrigin.status, 403)
    assert.equal(badOrigin.headers['access-control-allow-origin'], undefined)

    const preflight = await rawHttp({
      port, path: '/v1/chat/completions', method: 'OPTIONS',
      headers: { Origin: 'https://localhost', 'Access-Control-Request-Headers': 'authorization,content-type' },
    })
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers['access-control-allow-origin'], 'https://localhost')

    // 1x1 PNG data URL（桥接会落盘到 IMAGE_DIR，请求结束后必须删除）
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const body = JSON.stringify({
      model: 'usb-bridge', stream: false,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }, { type: 'image_url', image_url: { url: tinyPng } }] }],
    })
    const okRes = await rawHttp({
      port, path: '/v1/chat/completions', method: 'POST',
      headers: {
        'Content-Type': 'application/json', Origin: 'https://localhost',
        Authorization: 'Bearer test-bridge-token',
      },
      body,
    })
    assert.equal(okRes.status, 200)
    assert.equal(okRes.headers['access-control-allow-origin'], 'https://localhost')
    assert.notEqual(okRes.headers['access-control-allow-origin'], '*')
    assert.ok(okRes.json().choices[0].message.content.includes('USB 桥接自检'))
    assert.deepEqual(readdirSync(imageDir), [], '请求完成后落盘图片必须被删除，不得长期残留')

    console.log('BRIDGE_STDOUT_TOKEN_CHECK:', proc.getOutput().includes('test-bridge-token'))
  } finally {
    proc.stop()
    rmSync(imageDir, { recursive: true, force: true })
  }
})

test('desktop-model-mcp-server requires Bearer token on /mcp and forbids non-loopback Host', async () => {
  const port = 28866
  const proc = await startScript(
    'desktop-model-mcp-server.mjs',
    { MCP_PORT: String(port), MCP_TOKEN: 'test-mcp-token' },
    port,
    '/healthz'
  )
  try {
    const rpcBody = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
    const noToken = await rawHttp({
      port, path: '/mcp', method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://localhost' }, body: rpcBody,
    })
    assert.equal(noToken.status, 401)
    assert.equal(noToken.headers['www-authenticate'], 'Bearer')

    const badHost = await rawHttp({
      port, path: '/mcp', method: 'POST',
      headers: { Host: 'evil.example.com', 'Content-Type': 'application/json', Authorization: 'Bearer test-mcp-token' },
      body: rpcBody,
    })
    assert.equal(badHost.status, 403)

    const ok = await rawHttp({
      port, path: '/mcp', method: 'POST',
      headers: {
        'Content-Type': 'application/json', Origin: 'https://localhost',
        Authorization: 'Bearer test-mcp-token',
      },
      body: rpcBody,
    })
    assert.equal(ok.status, 200)
    assert.equal(ok.json().result.serverInfo.name, 'vc-desktop-model-mcp')
    assert.equal(ok.headers['access-control-allow-origin'], 'https://localhost')

    assert.ok(proc.getOutput().includes('test-mcp-token'), '启动日志应打印接口令牌供用户配置')
  } finally {
    proc.stop()
  }
})
