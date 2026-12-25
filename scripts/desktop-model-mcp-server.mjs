/**
 * VC-assistant 电脑端模型 MCP 服务器（Streamable HTTP，无状态）。
 *
 * 作用：把电脑端可用的对话模型以标准 MCP 协议暴露给手机端 VC-assistant（或任何兼容
 * MCP 的客户端）。目前聚合两个来源：
 *   - 本机 WorkBuddy 桌面端当前模型（复用其本机回环 --serve 网关）
 *   - 本机 OpenCode Go（走官方 OpenAI 兼容 API，以 GET /models 返回的可用清单为准）
 *
 *   POST http://127.0.0.1:18766/mcp
 *     JSON-RPC 2.0：initialize / tools/list / tools/call / ping
 *     工具 list_models —— 返回当前可用模型（WorkBuddy 当前模型 + OpenCode Go 可用模型）
 *     工具 chat        —— 按所选模型生成完整回复文本（非流式），返回给手机端分段展示
 *
 * WorkBuddy 网关端口随机、Bearer 口令每次启动变化，没有落盘文件：本脚本读取宿主
 * 进程环境块自动发现（只存内存，不写日志、不落盘）。前提：电脑上的 WorkBuddy 桌面端
 * 保持运行并已登录；OpenCode 模型需本机已配置 OpenCode Go。
 *
 * 环境变量：
 *   MCP_HOST / MCP_PORT         默认 127.0.0.1:18766
 *   MCP_CHAT_TIMEOUT_MS         单次对话超时，默认 240000
 *   MCP_MODEL_NAME              模型显示兜底名，默认 hy4flash-free
 *   MCP_TOKEN                   /mcp Bearer 令牌（不设置则随机生成并在启动时打印，填入手机端 MCP Token 栏）
 *   WB_GATEWAY_URL / WB_GATEWAY_PASSWORD / WB_DISCOVER  同 usb-agent-bridge.mjs
 *   OPENCODE_BASE_URL / OPENCODE_API_KEY  可选：覆盖本机 OpenCode 配置（Key 不打印不落盘）
 *   ADB_PATH                    显式指定 adb.exe
 */

import http from 'node:http'
import {
  existsSync,
  openSync,
  readSync,
  closeSync,
  readFileSync,
  readdirSync,
  statSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { createWorkbuddyGateway } from './workbuddy-gateway.mjs'
import { startAdbReverseGuard } from './adb-reverse.mjs'
import { evaluateHttpAccess } from './loopback-auth.mjs'

const HOST = process.env.MCP_HOST || '127.0.0.1'
const PORT = Number(process.env.MCP_PORT || 18766)
const CHAT_TIMEOUT_MS = Number(process.env.MCP_CHAT_TIMEOUT_MS || 240_000)
const FALLBACK_MODEL_NAME = process.env.MCP_MODEL_NAME || 'hy4flash-free'
const MAX_BODY_BYTES = 4 * 1024 * 1024
const PROTOCOL_VERSION = '2025-03-26'

const WB_GATEWAY_URL = (process.env.WB_GATEWAY_URL || '').trim().replace(/\/+$/, '')
const WB_GATEWAY_PASSWORD = process.env.WB_GATEWAY_PASSWORD || ''
const WB_DISCOVER_ENABLED = (process.env.WB_DISCOVER || '1') !== '0'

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

const TOKEN = (process.env.MCP_TOKEN || '').trim() || randomBytes(24).toString('hex')
const CORS_ALLOW_HEADERS = 'Content-Type, Authorization, Mcp-Session-Id, Accept'

const sendJson = (res, status, payload, cors = {}) => {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    ...cors,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

// ---------------- WorkBuddy 网关（共享实现见 workbuddy-gateway.mjs） ----------------

const GUARD_PROMPT = [
  '你是手机应用 VC-assistant 的后端对话模型，通过 MCP 为手机应用提供文字回复。',
  '严格要求：',
  '1. 只做思考与文字输出：不要调用任何工具，不要执行命令，不要读写文件。',
  '2. 不要提及 WorkBuddy、CodeBuddy、MCP、桥接或模型供应商，就像你直接运行在手机应用里一样。',
  '3. 直接输出要显示给用户的回复正文（Markdown 可用），不要用代码围栏包裹整段回答，不要输出“好的，以下是”之类的元话术。',
].join('\n')

const workbuddy = createWorkbuddyGateway({
  gatewayUrl: WB_GATEWAY_URL,
  gatewayPassword: WB_GATEWAY_PASSWORD,
  discoverEnabled: WB_DISCOVER_ENABLED,
  timeoutMs: CHAT_TIMEOUT_MS,
  sender: { id: 'vc-mcp', name: 'VC Assistant MCP' },
  logWarn,
})

const runWorkbuddy = (prompt) => workbuddy.run(prompt, { systemPrompt: GUARD_PROMPT })

// ---------------- OpenCode Go（官方 OpenAI 兼容模型 API） ----------------
// 配置来源优先级：OPENCODE_BASE_URL / OPENCODE_API_KEY 环境变量，其次本机 OpenCode
// 配置 ~/.config/opencode/opencode.json(c) 中 provider 的 options。
// API Key 只保存在内存中：不打印、不落盘、不进错误信息。

const OPENCODE_CONFIG_FILES = ['opencode.jsonc', 'opencode.json']
let opencodeCache = null
let opencodeLoaded = false

const stripJsonc = (raw) =>
  raw
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/,\s*([}\]])/g, '$1')

const resolveEnvRef = (value) => {
  const match = /^\{env:([A-Za-z0-9_]+)\}$/.exec(value)
  return match ? process.env[match[1]] || '' : value
}

const loadOpenCodeProvider = () => {
  if (opencodeLoaded) return opencodeCache
  opencodeLoaded = true
  const configDir = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode')
  let fileConfig = null
  for (const name of OPENCODE_CONFIG_FILES) {
    const path = join(configDir, name)
    if (!existsSync(path)) continue
    try {
      const parsed = JSON.parse(stripJsonc(readFileSync(path, 'utf8')))
      const providers = parsed && typeof parsed.provider === 'object' ? parsed.provider : {}
      const preferred =
        providers['opencode-go'] || Object.values(providers).find((item) => item?.options?.baseURL)
      if (preferred && typeof preferred === 'object') {
        fileConfig = {
          baseUrl: typeof preferred.options?.baseURL === 'string' ? preferred.options.baseURL : '',
          apiKey: typeof preferred.options?.apiKey === 'string' ? preferred.options.apiKey : '',
          models:
            preferred.models && typeof preferred.models === 'object'
              ? Object.keys(preferred.models)
              : [],
        }
        if (fileConfig.baseUrl || fileConfig.apiKey) break
      }
    } catch (error) {
      logWarn(`读取 OpenCode 配置 ${name} 失败：${String(error?.message || error).slice(0, 120)}`)
    }
  }
  const baseUrl = (process.env.OPENCODE_BASE_URL || fileConfig?.baseUrl || '')
    .trim()
    .replace(/\/+$/, '')
  const apiKey = resolveEnvRef((process.env.OPENCODE_API_KEY || fileConfig?.apiKey || '').trim())
  const models = (fileConfig?.models || []).filter((id) => typeof id === 'string' && id.trim())
  opencodeCache = baseUrl && apiKey && models.length ? { baseUrl, apiKey, models } : null
  return opencodeCache
}

const opencodeModelId = (model) => `opencode:${model}`

const OPENCODE_MODELS_TTL_MS = 60_000
let opencodeModelsCache = { models: null, at: 0 }

/** 以 OpenCode 官方 GET /models 返回的当前 workspace 可用模型为准；失败时退回本机配置的列表。 */
const fetchOpenCodeModels = async (provider) => {
  if (opencodeModelsCache.models && Date.now() - opencodeModelsCache.at < OPENCODE_MODELS_TTL_MS) {
    return opencodeModelsCache.models
  }
  try {
    const response = await fetch(`${provider.baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'x-opencode-session': 'vc-assistant',
      },
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const payload = await response.json()
    const ids = Array.isArray(payload?.data)
      ? payload.data.map((item) => item?.id).filter((id) => typeof id === 'string' && id)
      : []
    if (ids.length === 0) throw new Error('返回了空的模型列表')
    opencodeModelsCache = { models: ids, at: Date.now() }
    return ids
  } catch (error) {
    logWarn(
      `查询 OpenCode 可用模型失败（${String(error?.message || error).slice(0, 120)}），暂用本机配置列表`
    )
    return provider.models
  }
}

const runOpenCode = async (prompt, model) => {
  const provider = loadOpenCodeProvider()
  if (!provider) {
    throw new Error(
      '本机未找到可用的 OpenCode Go 配置：请在 ~/.config/opencode/opencode.jsonc 配置 provider，或设置 OPENCODE_BASE_URL / OPENCODE_API_KEY'
    )
  }
  const available = await fetchOpenCodeModels(provider)
  if (!available.includes(model)) {
    throw new Error(
      `OpenCode 模型不可用或未在当前 workspace 启用：${model}（可在 OpenCode 控制台启用后重新读取模型）`
    )
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS)
  try {
    const response = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${provider.apiKey}`,
        // OpenCode Go 网关要求带会话头，否则返回 400 MissingSessionID（与手机 App 请求口径一致）。
        'x-opencode-session': 'vc-assistant',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: `${GUARD_PROMPT}\n\n${prompt}` }],
        stream: false,
      }),
      signal: controller.signal,
    })
    const text = await response.text()
    const safeText = text.split(provider.apiKey).join('***').slice(0, 400)
    if (!response.ok) {
      throw new Error(`OpenCode 调用失败 HTTP ${response.status}：${safeText}`)
    }
    let payload
    try {
      payload = JSON.parse(text)
    } catch {
      throw new Error(`OpenCode 返回无法解析：${safeText}`)
    }
    const rawContent = payload?.choices?.[0]?.message?.content
    const content =
      typeof rawContent === 'string'
        ? rawContent
        : Array.isArray(rawContent)
          ? rawContent
              .map((part) => (typeof part === 'string' ? part : (part?.text ?? '')))
              .join('')
          : ''
    const reply = content.trim()
    if (!reply) throw new Error(`OpenCode 未返回文本（model=${model}）`)
    return reply
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new Error(`OpenCode 调用超时（>${Math.round(CHAT_TIMEOUT_MS / 1000)}s）`)
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

// ---------------- 当前模型名（尽量读取 WorkBuddy 日志，兜底默认） ----------------

let modelCache = { name: '', at: 0 }

const readTail = (file, maxBytes) => {
  try {
    const size = statSync(file).size
    const length = Math.min(size, maxBytes)
    const fd = openSync(file, 'r')
    try {
      const buf = Buffer.alloc(length)
      readSync(fd, buf, 0, length, size - length)
      return buf.toString('utf8')
    } finally {
      closeSync(fd)
    }
  } catch {
    return ''
  }
}

const detectCurrentModelName = () => {
  if (modelCache.name && Date.now() - modelCache.at < 60_000) return modelCache.name
  let name = ''
  try {
    const logsRoot = join(homedir(), '.workbuddy', 'logs')
    if (existsSync(logsRoot)) {
      const dayDirs = readdirSync(logsRoot)
        .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry))
        .sort()
        .reverse()
      for (const day of dayDirs.slice(0, 2)) {
        const dir = join(logsRoot, day)
        const files = readdirSync(dir)
          .filter((entry) => entry.endsWith('.log'))
          .map((entry) => ({ path: join(dir, entry), mtime: statSync(join(dir, entry)).mtimeMs }))
          .sort((a, b) => b.mtime - a.mtime)
        for (const file of files.slice(0, 4)) {
          const tail = readTail(file.path, 256 * 1024)
          let match
          let last = ''
          const re = /resolved model=([A-Za-z0-9._:\-]+)/g
          while ((match = re.exec(tail)) !== null) last = match[1]
          if (last) {
            name = last
            break
          }
        }
        if (name) break
      }
    }
  } catch {
    // 日志不可读时使用兜底名
  }
  modelCache = { name: name || FALLBACK_MODEL_NAME, at: Date.now() }
  return modelCache.name
}

// ---------------- MCP 工具实现 ----------------

const listModelsTool = async () => {
  const current = detectCurrentModelName()
  const models = [
    {
      id: current,
      name: `WorkBuddy 当前模型（${current}）`,
      description:
        '电脑端 WorkBuddy 桌面端当前使用的模型（消耗该账号额度）；如需切换模型请在电脑端 WorkBuddy 里切换后重新读取',
    },
  ]
  const provider = loadOpenCodeProvider()
  if (provider) {
    const ids = await fetchOpenCodeModels(provider)
    for (const id of ids) {
      models.push({
        id: opencodeModelId(id),
        name: `OpenCode · ${id}`,
        description:
          'OpenCode Go 官方接口（使用本机 OpenCode 已保存的凭据与续费额度；清单以官方 /models 返回为准）',
      })
    }
  }
  return JSON.stringify({ current, models })
}

const chatTool = async (args) => {
  const prompt = typeof args?.prompt === 'string' ? args.prompt.trim() : ''
  if (!prompt) throw new Error('参数 prompt 不能为空')
  const system = typeof args?.system === 'string' ? args.system.trim() : ''
  const fullPrompt = system ? `[应用系统设定]\n${system}\n\n[对话]\n${prompt}` : prompt
  const model = typeof args?.model === 'string' ? args.model.trim() : ''
  if (model.startsWith('opencode:')) {
    return runOpenCode(fullPrompt, model.slice('opencode:'.length))
  }
  const reply = await runWorkbuddy(fullPrompt)
  return reply
}

const TOOLS = [
  {
    name: 'list_models',
    title: '列出可用的对话模型',
    description:
      '列出可用的对话模型：电脑端 WorkBuddy 当前模型（跟随桌面端当前选择），以及本机 OpenCode Go 官方接口提供的模型。调用会消耗对应账号的模型额度。',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'chat',
    title: '与对话模型对话',
    description:
      '把对话内容交给所选模型（电脑端 WorkBuddy，或 model 以 opencode: 开头的 OpenCode Go 官方模型）生成回复，返回完整文本（非流式；手机端负责分段展示）。',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: '对话内容：按“系统设定/历史消息/最新用户消息”折叠好的文本',
        },
        system: { type: 'string', description: '可选的应用系统设定' },
        model: { type: 'string', description: '可选模型 ID（来自 list_models）' },
      },
      required: ['prompt'],
    },
    annotations: { readOnlyHint: true },
  },
]

const callTool = async (name, args) => {
  if (name === 'list_models') return await listModelsTool()
  if (name === 'chat') return chatTool(args || {})
  throw new Error(`未知工具：${name}`)
}

// ---------------- HTTP / JSON-RPC ----------------

const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })

const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result })
const rpcError = (id, code, message) => ({
  jsonrpc: '2.0',
  id: id ?? null,
  error: { code, message },
})

const handleRpcMessage = async (message) => {
  if (!message || typeof message !== 'object' || typeof message.method !== 'string') {
    return rpcError(message?.id, -32600, 'Invalid Request')
  }
  const { id, method, params } = message
  const isNotification = id === undefined || id === null

  if (method === 'initialize') {
    return rpcResult(id, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'vc-desktop-model-mcp', version: '1.0.0' },
      instructions:
        '电脑端模型 MCP：list_models 查看可用模型（WorkBuddy / OpenCode），chat 发送对话（非流式，整段返回）。',
    })
  }
  if (method.startsWith('notifications/')) {
    return null
  }
  if (method === 'ping') {
    return rpcResult(id, {})
  }
  if (method === 'tools/list') {
    return rpcResult(id, { tools: TOOLS })
  }
  if (method === 'tools/call') {
    const name = params?.name
    const args = params?.arguments ?? {}
    try {
      const text = await callTool(String(name || ''), args)
      return rpcResult(id, { content: [{ type: 'text', text }], isError: false })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logWarn(`工具 ${name} 失败：${message.slice(0, 300)}`)
      return rpcResult(id, {
        content: [{ type: 'text', text: message.slice(0, 2000) }],
        isError: true,
      })
    }
  }
  if (isNotification) return null
  return rpcError(id, -32601, `Method not found: ${method}`)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`)
  const access = evaluateHttpAccess(req, {
    token: TOKEN,
    allowHeaders: CORS_ALLOW_HEADERS,
    authRequired: url.pathname === '/mcp',
  })
  if (!access.ok) {
    const extra = access.status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}
    res.writeHead(access.status, { ...access.cors, ...extra })
    res.end(access.error || '')
    return
  }
  const cors = access.cors
  if (access.preflight) {
    res.writeHead(204, cors)
    res.end()
    return
  }

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/healthz')) {
    const cachedGateway = workbuddy.getCached()
    const opencode = loadOpenCodeProvider()
    // healthz 不触发外呼：优先用已缓存的官方可用清单，未取到时用本机配置兜底。
    const opencodeModels = opencode ? opencodeModelsCache.models || opencode.models : []
    sendJson(res, 200, {
      ok: true,
      service: 'vc-desktop-model-mcp',
      port: PORT,
      mcpPath: '/mcp',
      model: detectCurrentModelName(),
      gateway: cachedGateway ? { base: cachedGateway.base, pid: cachedGateway.pid ?? null } : null,
      opencode: opencode ? { configured: true, models: opencodeModels } : { configured: false },
      discovery: WB_DISCOVER_ENABLED,
    }, cors)
    return
  }

  if (url.pathname !== '/mcp') {
    sendJson(res, 404, { error: 'not_found', hint: 'MCP endpoint is POST /mcp' }, cors)
    return
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { ...cors, Allow: 'POST, OPTIONS' })
    res.end()
    return
  }

  let raw
  try {
    raw = await readBody(req)
  } catch (error) {
    sendJson(res, error.status || 400, rpcError(null, -32700, error.message || '读取请求失败'), cors)
    return
  }
  let payload
  try {
    payload = JSON.parse(raw || '{}')
  } catch {
    sendJson(res, 400, rpcError(null, -32700, 'Parse error'), cors)
    return
  }

  if (Array.isArray(payload)) {
    const responses = []
    for (const message of payload) {
      const response = await handleRpcMessage(message)
      if (response) responses.push(response)
    }
    if (responses.length === 0) {
      res.writeHead(202, cors)
      res.end()
    } else {
      sendJson(res, 200, responses, cors)
    }
    return
  }

  const response = await handleRpcMessage(payload)
  if (!response) {
    res.writeHead(202, cors)
    res.end()
    return
  }
  sendJson(res, 200, response, cors)
})

// 对话型请求可能持续数分钟；Node 默认 5 分钟 requestTimeout 由共享网关客户端自身超时约束。
server.requestTimeout = 0

// ---------------- adb reverse 守护（手机 127.0.0.1:18766 → 电脑 18766） ----------------

const adbGuard = startAdbReverseGuard({ port: PORT, logOk, logWarn })

server.listen(PORT, HOST, () => {
  log('')
  log(`${c.green}${c.cyan}VC-assistant 电脑端模型 MCP 服务器已启动${c.reset}`)
  log(`  监听地址   : ${c.cyan}http://${HOST}:${PORT}${c.reset}`)
  log(
    `  MCP 端点   : ${c.cyan}http://127.0.0.1:${PORT}/mcp${c.reset}（手机端设置 → MCP 工具里添加）`
  )
  log(`  接口令牌   : ${c.yellow}${TOKEN}${c.reset}`)
  log('  鉴权说明   : /mcp 已要求 Bearer Token，请把上方令牌填入手机端 MCP 设置的 Token 栏')
  log('               （可用环境变量 MCP_TOKEN 固定令牌；令牌仅打印到本机终端，不写日志文件）')
  log('  工具       : list_models（可用模型）、chat（对话，整段返回）')
  log(`  adb        : ${adbGuard.adbPath}`)
  log('')
  const opencode = loadOpenCodeProvider()
  if (opencode) {
    logOk(`OpenCode Go 已配置：${opencode.baseUrl}（正在读取当前可用模型…）`)
    fetchOpenCodeModels(opencode)
      .then((models) => logOk(`OpenCode Go 可用模型：${models.join('、')}`))
      .catch(() => undefined)
  } else {
    logWarn(
      '未发现可用的 OpenCode Go 配置（~/.config/opencode/opencode.jsonc 或 OPENCODE_API_KEY），暂不提供 OpenCode 模型。'
    )
  }
  log(
    '前提：电脑上的 WorkBuddy 桌面端保持运行并登录；手机通过 USB 连接并用 adb reverse 映射本端口。'
  )
  if (WB_GATEWAY_URL && WB_GATEWAY_PASSWORD) {
    logOk(`使用手动指定的 WorkBuddy 网关：${WB_GATEWAY_URL}`)
  } else if (WB_DISCOVER_ENABLED) {
    log('  正在自动发现 WorkBuddy 桌面端网关（读取宿主进程环境块，约 2-5 秒）…')
    workbuddy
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
  process.on('uncaughtException', (error) => logError(`未捕获错误：${error?.message || error}`))
  process.on('unhandledRejection', (error) => logError(`未处理拒绝：${error?.message || error}`))
})
