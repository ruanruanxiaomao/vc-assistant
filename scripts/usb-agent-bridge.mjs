#!/usr/bin/env node
/**
 * VC-assistant USB 桥接网关（零第三方依赖，Node 20+）
 *
 * 手机 VC-assistant → http://127.0.0.1:18765/v1/chat/completions
 *   → adb reverse tcp:18765 tcp:18765（本脚本自带守护，断线/重插自动重建）
 *   → 电脑端大脑，三选一：
 *       qoder（默认）  本机 Qoder CLI 无头 -p 模式，复用电脑登录态
 *       workbuddy      复用 WorkBuddy 桌面端在本机开放的已登录网关（消耗其账号额度，
 *                      要求 WorkBuddy 桌面端保持运行并登录；端口/口令每次启动变化，
 *                      本脚本通过读取宿主进程环境块自动发现）
 *       mock           不调用任何上游，仅验证 USB 隧道与 SSE 协议
 *
 * 环境变量（均有默认值，通常无需配置）：
 *   BRIDGE_HOST         监听地址，默认 127.0.0.1（仅回环，不暴露局域网）
 *   BRIDGE_PORT         监听端口，默认 18765
 *   BRIDGE_BACKEND      qoder（默认）| workbuddy | mock
 *   BRIDGE_TOKEN        接口 Bearer 令牌（不设置则每次启动随机生成并打印到终端；手机端 API Key 需填此值）
 *   BRIDGE_MODEL_ID     /v1/models 对外暴露的模型 ID（仅展示/回显，不校验手机传的 model）
 *                       默认：qoder 后端=qoder-cli，workbuddy 后端=workbuddy-hy4flash
 *   QODER_ENTRY         显式指定 qoderclicn.js 入口路径
 *   QODER_MODEL         透传给 qoder -m 的模型名/模型 ID
 *   WB_GATEWAY_URL      workbuddy：显式指定网关地址（如 http://127.0.0.1:52273），
 *                       需同时提供 WB_GATEWAY_PASSWORD；不填则自动发现
 *   WB_GATEWAY_PASSWORD workbuddy：网关 Bearer 口令（仅存内存，不写日志/不落盘）
 *   WB_DISCOVER         workbuddy：是否允许自动发现，默认 1；设为 0 时必须给齐上面两个变量
 *   ADB_PATH            显式指定 adb.exe 路径
 *   BRIDGE_TIMEOUT_MS   单次 Agent 调用总超时，默认 300000
 */

import http from 'node:http'
import { spawn, execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createWorkbuddyGateway } from './workbuddy-gateway.mjs'
import { startAdbReverseGuard } from './adb-reverse.mjs'
import { evaluateHttpAccess } from './loopback-auth.mjs'

const HOST = process.env.BRIDGE_HOST || '127.0.0.1'
const PORT = Number(process.env.BRIDGE_PORT || 18765)
const BACKEND = (process.env.BRIDGE_BACKEND || 'qoder').toLowerCase()
const DEFAULT_MODEL_ID = BACKEND === 'workbuddy' ? 'workbuddy-hy4flash' : 'qoder-cli'
const MODEL_ID = process.env.BRIDGE_MODEL_ID || DEFAULT_MODEL_ID
const QODER_MODEL = process.env.QODER_MODEL || ''
const REQUEST_TIMEOUT_MS = Number(process.env.BRIDGE_TIMEOUT_MS || 300_000)
const IMAGE_DIR = process.env.BRIDGE_IMAGE_DIR || join(tmpdir(), 'vc-usb-bridge-images')
const TOKEN = (process.env.BRIDGE_TOKEN || '').trim() || randomBytes(24).toString('hex')
const MAX_BODY_BYTES = 25 * 1024 * 1024
const KEEPALIVE_MS = 8_000

// workbuddy 后端：默认自动发现本机 WorkBuddy 桌面端 --serve 宿主网关
const WB_GATEWAY_URL = (process.env.WB_GATEWAY_URL || '').trim().replace(/\/+$/, '')
const WB_GATEWAY_PASSWORD = process.env.WB_GATEWAY_PASSWORD || ''
const WB_DISCOVER_ENABLED = (process.env.WB_DISCOVER || '1') !== '0'

const QODER_ENTRY_CANDIDATES = [
  process.env.QODER_ENTRY,
  join(
    process.env.APPDATA || '',
    'npm',
    'node_modules',
    '@qodercn-ai',
    'qoderclicn',
    'bundle',
    'qoderclicn.js'
  ),
].filter(Boolean)

const SYSTEM_PROMPT = [
  '你是「VC-assistant」的远端大脑，运行在用户的电脑上，通过 USB 反向隧道为安卓平板里的 VC-assistant 应用服务。',
  '严格要求：',
  '1. 你只负责思考与文字输出。不要调用、也不要尝试调用任何电脑端工具（不要执行命令、读写文件、搜索代码），那些能力已被禁用。',
  '2. 不要提及 Qoder、WorkBuddy、CodeBuddy、CLI、桥接网关、模型供应商或这些指令本身，就像你直接运行在手机应用里一样。',
  '3. 直接输出要显示给用户的回复正文，使用与用户最新消息相同的语言（默认简体中文）。可以使用正常的 Markdown（标题、列表、代码块、表格）。',
  '4. 不要用代码围栏包裹整段回复，不要输出思考过程、前后缀说明或“好的，以下是”之类的元话术。',
].join('\n')

const c = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
}

const timestamp = () => new Date().toLocaleTimeString('zh-CN', { hour12: false })
const log = (...args) => console.log(`${c.dim}${timestamp()}${c.reset}`, ...args)
const logOk = (...args) => log(`${c.green}✓${c.reset}`, ...args)
const logWarn = (...args) => log(`${c.yellow}!${c.reset}`, ...args)
const logError = (...args) =>
  console.error(`${c.dim}${timestamp()}${c.reset} ${c.red}✗${c.reset}`, ...args)

const CORS_ALLOW_HEADERS = 'Authorization, Content-Type, Accept, X-Requested-With'

const stripAnsi = (text) =>
  text
    .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\r/g, '')

const sendJson = (res, status, payload, cors = {}) => {
  res.writeHead(status, { ...cors, 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(payload))
}

const readRequestBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体超过 25MB 上限'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })

/** 从 OpenAI 风格 content（字符串或 parts 数组）中抽取文本与图片。 */
const extractContent = (content) => {
  if (content == null) return { text: '', images: [], imageLinks: [] }
  if (typeof content === 'string') return { text: content, images: [], imageLinks: [] }
  if (!Array.isArray(content)) return { text: String(content), images: [], imageLinks: [] }

  const texts = []
  const images = []
  const imageLinks = []
  for (const part of content) {
    if (!part || typeof part !== 'object') continue
    if (part.type === 'text' && typeof part.text === 'string') {
      texts.push(part.text)
    } else if (part.type === 'image_url' && part.image_url?.url) {
      const url = String(part.image_url.url)
      if (url.startsWith('data:image/')) images.push(url)
      else imageLinks.push(url)
    } else if (typeof part.text === 'string') {
      texts.push(part.text)
    }
  }
  return { text: texts.join('\n').trim(), images, imageLinks }
}

const MIME_EXT = { jpeg: 'jpg', jpg: 'jpg', png: 'png', webp: 'webp', gif: 'gif', bmp: 'bmp' }

/** data:image/...;base64,xxx 落盘到系统临时目录，返回文件路径。 */
const saveDataImage = (dataUrl, index) => {
  const match = /^data:image\/([a-zA-Z0-9.+-]+);base64,([\s\S]+)$/.exec(dataUrl)
  if (!match) return null
  try {
    const ext = MIME_EXT[match[1].toLowerCase()] || 'img'
    const buffer = Buffer.from(match[2].replace(/\s/g, ''), 'base64')
    const hash = createHash('sha1').update(buffer).digest('hex').slice(0, 12)
    mkdirSync(IMAGE_DIR, { recursive: true })
    const file = join(IMAGE_DIR, `shot-${Date.now()}-${index}-${hash}.${ext}`)
    writeFileSync(file, buffer)
    return file
  } catch {
    return null
  }
}

const describeToolCall = (call) => {
  const name = call?.function?.name || call?.name || 'unknown_tool'
  let args = call?.function?.arguments ?? call?.arguments ?? ''
  if (typeof args !== 'string') {
    try {
      args = JSON.stringify(args)
    } catch {
      args = String(args)
    }
  }
  return `[手机端请求调用工具 ${name}](${args.slice(0, 2000)})`
}

/** 把 OpenAI messages 折叠成单段提示词（CLI 后端无状态，全量历史由手机端重发）。 */
const buildPrompt = (body) => {
  const systemParts = []
  if (typeof body.system === 'string' && body.system.trim()) systemParts.push(body.system.trim())

  const turns = []
  const attachmentPaths = []
  let imageCount = 0
  const rawMessages = Array.isArray(body.messages) ? body.messages : []
  for (const message of rawMessages) {
    if (!message || typeof message !== 'object') continue
    const role = String(message.role || 'user')
    if (role === 'system') {
      const { text } = extractContent(message.content)
      if (text) systemParts.push(text)
      continue
    }
    const { text, images, imageLinks } = extractContent(message.content)
    const savedHere = []
    for (const dataUrl of images) {
      const saved = saveDataImage(dataUrl, imageCount++)
      if (saved) {
        savedHere.push(saved)
        attachmentPaths.push(saved)
      }
    }
    const allImages = [...savedHere, ...imageLinks]
    const toolCalls = Array.isArray(message.tool_calls)
      ? message.tool_calls.map(describeToolCall)
      : []
    const merged = [text, ...toolCalls].filter(Boolean).join('\n\n')
    if (merged || allImages.length) {
      turns.push({ role, text: merged, images: allImages })
    }
  }

  const roleLabel = {
    user: '用户',
    assistant: '助手（你此前的回复）',
    tool: '手机工具结果',
    function: '手机工具结果',
  }
  const lines = []
  lines.push('==== 手机应用「VC-assistant」发来的对话请求 ====')
  lines.push('')
  lines.push('【应用给你的系统设定，必须遵守】')
  lines.push(systemParts.length ? systemParts.join('\n\n') : '（无额外系统设定）')
  lines.push('')
  lines.push('【对话记录，按时间从早到晚】')
  if (turns.length === 0) {
    lines.push('（无历史消息）')
  } else {
    for (const turn of turns) {
      const label = roleLabel[turn.role] || turn.role
      lines.push('')
      lines.push(`----- [${label}] -----`)
      if (turn.text) lines.push(turn.text)
      for (const image of turn.images) {
        lines.push(`[该消息附带图片：${image}]`)
      }
    }
  }
  if (attachmentPaths.length) {
    lines.push('')
    lines.push(
      `【附件】本次请求包含 ${attachmentPaths.length} 张手机截图，已通过 CLI 附件参数传入；本地副本目录：${IMAGE_DIR}`
    )
  }
  if (Array.isArray(body.tools) && body.tools.length > 0) {
    lines.push('')
    lines.push(
      '【注意】手机端本次附带了它自己的工具定义，期待 OpenAI 风格的 tool_calls 返回。当前桥接版本只回传普通文本，' +
        '因此请直接用文字完成回答，不要输出工具调用 JSON、不要假装已经在手机上执行了点击或滑动。'
    )
  }
  lines.push('')
  lines.push('==== 请现在直接输出下一条要显示在手机屏幕上的助手回复 ====')
  return { prompt: lines.join('\n'), attachmentPaths }
}

const resolveQoderEntry = () => QODER_ENTRY_CANDIDATES.find((p) => p && existsSync(p)) || null

const activeChildren = new Set()

const killTree = (child) => {
  if (!child || !child.pid || child.killed) return
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {})
  } else {
    try {
      child.kill('SIGTERM')
    } catch {
      /* 进程已退出 */
    }
  }
}

/** 调用 Qoder CLI 无头模式，解析为完整文本。 */
const runQoder = (prompt, attachmentPaths, signal) =>
  new Promise((resolve, reject) => {
    const entry = resolveQoderEntry()
    const cliArgs = [
      '-p',
      '--no-session-persistence',
      '--thinking',
      'disabled',
      // 空值 = 禁用全部内置工具（必须用等号形式，避免可变参数吞掉后续选项）
      '--tools=',
      '--system-prompt',
      SYSTEM_PROMPT,
    ]
    if (QODER_MODEL) cliArgs.push('-m', QODER_MODEL)
    for (const file of attachmentPaths) cliArgs.push('--attachment', file)

    // 优先直接用当前 node 运行 qoder 的 bundle 入口（参数不经 shell 拼接，空值参数最稳）；
    // 找不到入口时退回 PATH 上的 qoderclicn.cmd（需要 shell）。
    const command = entry ? process.execPath : 'qoderclicn.cmd'
    const args = entry ? [entry, ...cliArgs] : cliArgs
    const child = spawn(command, args, {
      windowsHide: true,
      shell: !entry,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    activeChildren.add(child)

    const stdoutChunks = []
    const stderrChunks = []
    let settled = false
    let timedOut = false

    const timer = setTimeout(() => {
      timedOut = true
      killTree(child)
    }, REQUEST_TIMEOUT_MS)

    const cleanup = () => {
      clearTimeout(timer)
      activeChildren.delete(child)
      signal?.removeEventListener('abort', onAbort)
    }

    const onAbort = () => {
      killTree(child)
      const error = new Error('客户端已断开，已取消 Qoder 调用')
      error.code = 'BRIDGE_ABORTED'
      finishReject(error)
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    const finishResolve = (text) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(text)
    }
    const finishReject = (error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }

    child.stdout.on('data', (chunk) => stdoutChunks.push(chunk))
    child.stderr.on('data', (chunk) => stderrChunks.push(chunk))
    child.stdin.on('error', () => {
      /* 子进程提前退出时写入会触发 EPIPE，统一由 close 处理 */
    })
    child.on('error', (error) => finishReject(error))
    child.on('close', (code) => {
      const stdout = stripAnsi(Buffer.concat(stdoutChunks).toString('utf8')).trim()
      const stderr = stripAnsi(Buffer.concat(stderrChunks).toString('utf8')).trim()
      if (timedOut) {
        finishReject(
          new Error(`Qoder 调用超时（>${Math.round(REQUEST_TIMEOUT_MS / 1000)}s），已终止进程`)
        )
        return
      }
      if (signal?.aborted) {
        finishReject(Object.assign(new Error('请求已中止'), { code: 'BRIDGE_ABORTED' }))
        return
      }
      if (code !== 0) {
        finishReject(new Error(`Qoder CLI 退出码 ${code}：${stderr.slice(-800) || '无错误输出'}`))
        return
      }
      if (!stdout) {
        finishReject(new Error(`Qoder CLI 未返回文本内容。${stderr.slice(-400)}`.trim()))
        return
      }
      finishResolve(stdout)
    })

    try {
      child.stdin.end(prompt, 'utf8')
    } catch (error) {
      finishReject(error)
    }
  })

/** mock 后端：不调用任何上游，用于验证 USB 隧道与 SSE 协议。 */
const runMock = async (prompt) => {
  await new Promise((r) => setTimeout(r, 300))
  return `【USB 桥接自检】网关已收到 ${prompt.length} 字符的提示词并正常回传。把 BRIDGE_BACKEND 切回 qoder 或 workbuddy 即可接入真实大脑。`
}

// ---------------- WorkBuddy 桌面端网关后端 ----------------
// 网关自动发现与 runs/SSE 调用实现在 workbuddy-gateway.mjs，与 desktop-model-mcp-server.mjs 共用。

const workbuddyGateway = createWorkbuddyGateway({
  gatewayUrl: WB_GATEWAY_URL,
  gatewayPassword: WB_GATEWAY_PASSWORD,
  discoverEnabled: WB_DISCOVER_ENABLED,
  timeoutMs: REQUEST_TIMEOUT_MS,
  sender: { id: 'vc-bridge', name: 'VC Bridge' },
  logWarn,
})

const runWorkbuddy = (prompt, signal) =>
  workbuddyGateway.run(prompt, { systemPrompt: SYSTEM_PROMPT, signal })

const sseHead = (res, cors) => {
  res.writeHead(200, {
    ...cors,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })
}

const sseWrite = (res, payload) => res.write(`data: ${JSON.stringify(payload)}\n\n`)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** 把完整回复切成小分片以 SSE 流式节奏推送；CLI 无头模式本身只在结束时产出整段文本。 */
const streamTextAsSse = async (res, text, model, signal) => {
  const id = `chatcmpl-${randomUUID().replace(/-/g, '').slice(0, 24)}`
  const created = Math.floor(Date.now() / 1000)
  sseWrite(res, {
    id,
    object: 'chat.completion.chunk',
    created,
    model,
    choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }],
  })

  const chars = Array.from(text)
  const CHUNK = 10
  for (let i = 0; i < chars.length; i += CHUNK) {
    if (signal.aborted || res.destroyed || res.writableEnded) return false
    const piece = chars.slice(i, i + CHUNK).join('')
    sseWrite(res, {
      id,
      object: 'chat.completion.chunk',
      created,
      model,
      choices: [{ index: 0, delta: { content: piece }, finish_reason: null }],
    })
    // 每片让出事件循环，长回复也保持流式观感；总附加延迟很小。
    await sleep(12)
  }
  sseWrite(res, {
    id,
    object: 'chat.completion.chunk',
    created,
    model,
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
  })
  res.write('data: [DONE]\n\n')
  res.end()
  return true
}

const completeAsJson = (text, model) => ({
  id: `chatcmpl-${randomUUID().replace(/-/g, '').slice(0, 24)}`,
  object: 'chat.completion',
  created: Math.floor(Date.now() / 1000),
  model,
  choices: [
    {
      index: 0,
      message: { role: 'assistant', content: text },
      finish_reason: 'stop',
    },
  ],
  usage: {
    prompt_tokens: 0,
    completion_tokens: Array.from(text).length,
    total_tokens: Array.from(text).length,
  },
})

// ---------------- adb reverse 守护 ----------------

const adbGuard = startAdbReverseGuard({ port: PORT, logOk, logWarn })

// ---------------- HTTP 服务 ----------------

/** 清理临时截图：启动时清除超过 24h 的遗留文件，单次请求结束后删除本次落盘的图片。 */
const cleanupStaleBridgeImages = () => {
  try {
    if (!existsSync(IMAGE_DIR)) return
    const cutoff = Date.now() - 24 * 60 * 60 * 1000
    for (const name of readdirSync(IMAGE_DIR)) {
      if (!name.startsWith('shot-')) continue
      const file = join(IMAGE_DIR, name)
      try {
        if (statSync(file).mtimeMs < cutoff) rmSync(file, { force: true })
      } catch {
        /* 单文件清理失败不影响服务启动 */
      }
    }
  } catch {
    /* 目录不可读时由请求时创建逻辑处理 */
  }
}
cleanupStaleBridgeImages()

const removeRequestImages = (files) => {
  for (const file of files) {
    try {
      rmSync(file, { force: true })
    } catch (error) {
      logWarn(`清理临时图片失败 ${file}：${String(error?.message || error).slice(0, 160)}`)
    }
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`)
  const isProtected =
    (req.method === 'GET' && url.pathname === '/v1/models') ||
    (req.method === 'POST' && url.pathname === '/v1/chat/completions')
  const access = evaluateHttpAccess(req, {
    token: TOKEN,
    allowHeaders: CORS_ALLOW_HEADERS,
    authRequired: isProtected,
  })
  if (!access.ok) {
    res.writeHead(access.status, {
      ...access.cors,
      ...(access.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}),
      'Content-Type': 'application/json; charset=utf-8',
    })
    res.end(JSON.stringify({ error: { message: access.error || 'forbidden', type: 'forbidden' } }))
    return
  }
  if (access.preflight) {
    res.writeHead(204, access.cors)
    res.end()
    return
  }
  const cors = access.cors

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/healthz')) {
    const cachedGateway = workbuddyGateway.getCached()
    sendJson(res, 200, {
      ok: true,
      service: 'vc-usb-agent-bridge',
      backend: BACKEND,
      model: MODEL_ID,
      port: PORT,
      qoderEntry: BACKEND === 'qoder' ? resolveQoderEntry() : null,
      workbuddy:
        BACKEND === 'workbuddy'
          ? {
              discovery: WB_DISCOVER_ENABLED,
              manualOverride: Boolean(WB_GATEWAY_URL && WB_GATEWAY_PASSWORD),
              gateway: cachedGateway
                ? { base: cachedGateway.base, pid: cachedGateway.pid ?? null }
                : null,
            }
          : undefined,
    }, cors)
    return
  }

  if (req.method === 'GET' && url.pathname === '/v1/models') {
    sendJson(res, 200, {
      object: 'list',
      data: [{ id: MODEL_ID, object: 'model', created: 0, owned_by: 'vc-usb-bridge' }],
    }, cors)
    return
  }

  if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
    const requestId = randomUUID().slice(0, 8)
    const startedAt = Date.now()
    let body
    try {
      const raw = await readRequestBody(req)
      body = raw ? JSON.parse(raw) : {}
    } catch (error) {
      sendJson(res, 400, {
        error: { message: `请求解析失败：${error.message}`, type: 'invalid_request_error' },
      }, cors)
      return
    }

    const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : MODEL_ID
    const wantsStream = body.stream === true
    const { prompt, attachmentPaths } = buildPrompt(body)

    const toolCount = Array.isArray(body.tools) ? body.tools.length : 0
    log(
      `${c.cyan}POST${c.reset} /v1/chat/completions ` +
        `${c.dim}id=${requestId} model=${model} stream=${wantsStream} 提示词=${prompt.length}字 图片=${attachmentPaths.length} tools=${toolCount}${c.reset}`
    )
    if (toolCount > 0) {
      logWarn(
        `请求携带 ${toolCount} 个手机端工具定义：本版桥接只回文本，手机自动操控（tool_calls 闭环）将在后续版本支持。`
      )
    }

    const abortController = new AbortController()
    const onClientClose = () => {
      if (!res.writableEnded) abortController.abort()
    }
    // 用响应流的 close 判定客户端中途断开；正常结束后 writableEnded 为 true，不会误杀。
    res.on('close', onClientClose)

    // 必须在任何保活字节之前先发好 SSE 响应头，否则首个 res.write 会隐式用 text/plain，
    // 手机端会因 Content-Type 不是 text/event-stream 而误走“整段 JSON”分支导致解析失败。
    if (wantsStream) sseHead(res, cors)

    const heartbeat = setInterval(() => {
      if (!res.writableEnded && wantsStream) res.write(': vc-bridge keepalive\n\n')
    }, KEEPALIVE_MS)

    try {
      const text =
        BACKEND === 'mock'
          ? await runMock(prompt)
          : BACKEND === 'workbuddy'
            ? await runWorkbuddy(prompt, abortController.signal)
            : await runQoder(prompt, attachmentPaths, abortController.signal)
      // 后端已读完附件，在向客户端写响应前先删除临时图片，避免响应先到达造成的清理竞态。
      removeRequestImages(attachmentPaths)
      clearInterval(heartbeat)
      res.off('close', onClientClose)

      if (wantsStream) {
        await streamTextAsSse(res, text, model, abortController.signal)
      } else {
        sendJson(res, 200, completeAsJson(text, model), cors)
      }
      logOk(
        `完成 id=${requestId} 回复=${Array.from(text).length}字 耗时=${((Date.now() - startedAt) / 1000).toFixed(1)}s`
      )
    } catch (error) {
      clearInterval(heartbeat)
      res.off('close', onClientClose)
      if (error?.code === 'BRIDGE_ABORTED' || abortController.signal.aborted) {
        logWarn(`客户端断开 id=${requestId}，已取消后端调用`)
        if (!res.writableEnded) res.destroy()
        return
      }
      const message = String(error?.message || error)
      logError(`调用失败 id=${requestId}：${message.slice(0, 500)}`)
      if (wantsStream && res.headersSent) {
        sseWrite(res, { error: { message, type: 'bridge_backend_error' } })
        res.write('data: [DONE]\n\n')
        res.end()
      } else if (!res.headersSent) {
        sendJson(res, 502, { error: { message, type: 'bridge_backend_error' } }, cors)
      }
    } finally {
      clearInterval(heartbeat)
      res.off('close', onClientClose)
      removeRequestImages(attachmentPaths)
    }
    return
  }

  if (!res.headersSent && !res.writableEnded) {
    sendJson(res, 404, {
      error: { message: `Not found: ${req.method} ${url.pathname}`, type: 'not_found' },
    }, cors)
  }
})

server.on('error', (error) => {
  if (error?.code === 'EADDRINUSE') {
    logError(
      `端口 ${PORT} 已被占用。请关闭旧的桥接/mock 进程，或用 BRIDGE_PORT=其他端口 启动（同时修改手机端 Base URL）。`
    )
  } else {
    logError('服务异常：', error)
  }
  process.exitCode = 1
})

const shutdown = () => {
  log('\n正在关闭桥接网关…')
  adbGuard.stop()
  for (const child of activeChildren) killTree(child)
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 1500).unref()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
// 常驻桥接不能因单个请求的意外异常而整体退出（否则 USB 隧道守护也会一起消失）。
process.on('uncaughtException', (error) => logError('未捕获异常（服务继续运行）：', error))
process.on('unhandledRejection', (error) => logError('未处理的 Promise 异常：', error))

server.listen(PORT, HOST, () => {
  const qoderEntry = resolveQoderEntry()
  const backendDetail =
    BACKEND === 'qoder'
      ? `（${qoderEntry ? '已找到 Qoder CLI' : c.red + '未找到 Qoder CLI 入口' + c.reset}）`
      : BACKEND === 'workbuddy'
        ? '（复用本机 WorkBuddy 桌面端登录额度，网关自动发现）'
        : '（自检模式，不调用真实模型）'
  log('')
  log(`${c.green}${c.cyan}VC-assistant USB 桥接网关已启动${c.reset}`)
  log(`  监听地址   : ${c.cyan}http://${HOST}:${PORT}${c.reset}（仅本机回环）`)
  log(`  后端       : ${BACKEND}${backendDetail}`)
  log(
    `  模型 ID    : ${MODEL_ID}（手机端“模型名称”填这个；workbuddy 后端的实际模型跟随其桌面端当前选择）`
  )
  log(`  adb        : ${adbGuard.adbPath}`)
  log('')
  log('手机端填写：')
  log(`  接口协议   : OpenAI 兼容`)
  log(`  Base URL   : ${c.cyan}http://127.0.0.1:${PORT}/v1${c.reset}`)
  log(`  API Key    : ${c.yellow}${TOKEN}${c.reset}（必填，填入接口令牌而非任意占位符；可用环境变量 BRIDGE_TOKEN 固定）`)
  log(`  模型名称   : ${c.cyan}${MODEL_ID}${c.reset}`)
  log('')
  if (!qoderEntry && BACKEND === 'qoder') {
    logWarn(
      '未在默认位置找到 Qoder CLI，请确认已安装 Qoder CLI CN，或设置 QODER_ENTRY 指向 qoderclicn.js。'
    )
  }
  if (BACKEND === 'workbuddy') {
    if (WB_GATEWAY_URL && WB_GATEWAY_PASSWORD) {
      logOk(`使用手动指定的 WorkBuddy 网关：${WB_GATEWAY_URL}`)
    } else if (WB_DISCOVER_ENABLED) {
      log('  正在自动发现 WorkBuddy 桌面端网关（读取宿主进程环境块，约 2-5 秒）…')
      workbuddyGateway
        .discover(false)
        .then((gateway) =>
          logOk(`已连接 WorkBuddy 网关：${gateway.base}（宿主 pid=${gateway.pid ?? '手动指定'}）`)
        )
        .catch((error) =>
          logWarn(
            `启动时未发现 WorkBuddy 网关：${String(error.message || error).slice(0, 220)}。收到手机请求时会再次尝试。`
          )
        )
    }
    logWarn(
      'workbuddy 后端要求 WorkBuddy 桌面端保持运行并登录；可用模型与额度以其当前账号/套餐为准。'
    )
  }
})
