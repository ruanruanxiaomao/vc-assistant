/**
 * WorkBuddy 桌面端网关客户端（共享实现）。
 *
 * 上游是本机 WorkBuddy 桌面端已登录、在回环上开放的 --serve 网关：
 * POST /api/v1/runs 建任务，GET /api/v1/runs/<id>/stream 消费 SSE。
 * 网关端口随机、Bearer 口令（CODEBUDDY_GATEWAY_PASSWORD）每次启动都变且没有落盘文件，
 * 因此通过内联 PowerShell + C# 读取匹配进程的 PEB 环境块自动发现端口与口令；
 * 口令只保存在内存缓存里，不写日志、不落盘、不进错误信息。
 *
 * 被 usb-agent-bridge.mjs（OpenAI 兼容桥）与 desktop-model-mcp-server.mjs（MCP 服务器）共用，
 * 避免两套发现/调用/取消逻辑各自漂移。
 */

import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'

const PROBE_TIMEOUT_MS = 4_000
const DISCOVERY_TIMEOUT_MS = 45_000
// 比网关侧 run 超时略宽，优先让服务端的 error 帧先返回明确原因。
const HARD_TIMEOUT_EXTRA_MS = 15_000

const PS_DISCOVER = `$ErrorActionPreference = 'Stop'
$code = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class ProcEnvDumper {
  [StructLayout(LayoutKind.Sequential)]
  struct PROCESS_BASIC_INFORMATION { public IntPtr Reserved1; public IntPtr PebBaseAddress; public IntPtr R2a; public IntPtr R2b; public IntPtr UniqueProcessId; public IntPtr R3; }
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr h, int c, ref PROCESS_BASIC_INFORMATION pbi, int len, out int ret);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool ReadProcessMemory(IntPtr h, IntPtr addr, byte[] buf, int size, out int read);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
  public static Dictionary<string,string> Read(int pid) {
    var result = new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
    IntPtr h = OpenProcess(0x0410u, false, pid);
    if (h == IntPtr.Zero) throw new Exception("OpenProcess failed win32err=" + Marshal.GetLastWin32Error());
    try {
      var pbi = new PROCESS_BASIC_INFORMATION();
      int ret;
      int status = NtQueryInformationProcess(h, 0, ref pbi, Marshal.SizeOf(pbi), out ret);
      if (status != 0) throw new Exception("NtQueryInformationProcess status=0x" + status.ToString("X"));
      IntPtr peb = pbi.PebBaseAddress;
      byte[] ptrBuf = new byte[8]; int got;
      if (!ReadProcessMemory(h, (IntPtr)(peb.ToInt64() + 0x20), ptrBuf, 8, out got)) throw new Exception("read ProcessParameters failed");
      IntPtr pp = (IntPtr)BitConverter.ToInt64(ptrBuf, 0);
      if (!ReadProcessMemory(h, (IntPtr)(pp.ToInt64() + 0x80), ptrBuf, 8, out got)) throw new Exception("read Env ptr failed");
      IntPtr envPtr = (IntPtr)BitConverter.ToInt64(ptrBuf, 0);
      byte[] sizeBuf = new byte[8];
      long envSize = 65536;
      if (ReadProcessMemory(h, (IntPtr)(pp.ToInt64() + 0x3F0), sizeBuf, 8, out got)) { long sz = BitConverter.ToInt64(sizeBuf,0); if (sz > 0 && sz < 1048576) envSize = sz; }
      byte[] buf = new byte[envSize];
      if (!ReadProcessMemory(h, envPtr, buf, (int)envSize, out got)) {
        envSize = 32768; buf = new byte[envSize];
        if (!ReadProcessMemory(h, envPtr, buf, (int)envSize, out got)) throw new Exception("read Env block failed err=" + Marshal.GetLastWin32Error());
      }
      string raw = Encoding.Unicode.GetString(buf);
      foreach (string entry in raw.Split('\\0')) {
        if (entry.Length == 0) continue;
        int eq = entry.IndexOf('=');
        if (eq <= 0) continue;
        result[entry.Substring(0, eq)] = entry.Substring(eq + 1);
      }
      return result;
    } finally { CloseHandle(h); }
  }
}
'@
Add-Type -TypeDefinition $code -Language CSharp
$procs = @(Get-CimInstance Win32_Process -Filter "Name='WorkBuddy-app.exe'" | Where-Object { $_.CommandLine -match 'codebuddy' -and $_.CommandLine -match '--serve' })
$list = @()
foreach ($p in $procs) {
  try {
    $m = [ProcEnvDumper]::Read([int]$p.ProcessId)
    $port = $m['SERVER__PORT']
    $pw = $m['CODEBUDDY_GATEWAY_PASSWORD']
    if ($port -and $pw) { $list += [pscustomobject]@{ pid = [int]$p.ProcessId; port = [int]$port; password = [string]$pw } }
  } catch { [Console]::Error.WriteLine("DISCOVER_WARN " + $_.Exception.Message) }
}
if ($list.Count -eq 0) { '[]' }
elseif ($list.Count -eq 1) { '[' + (ConvertTo-Json -InputObject $list[0] -Compress) + ']' }
else { ConvertTo-Json -InputObject $list -Compress }
`

const runPowerShell = (script) =>
  new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: DISCOVERY_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          error.wbStderr = String(stderr || '').slice(-800)
          reject(error)
        } else {
          resolve(stdout)
        }
      }
    )
  })

/**
 * @param {object} options
 * @param {string} [options.gatewayUrl] 手动指定网关地址（需同时给 gatewayPassword）
 * @param {string} [options.gatewayPassword]
 * @param {boolean} [options.discoverEnabled] 是否允许自动发现，默认 true
 * @param {number} [options.timeoutMs] 单次 run 超时，默认 300000
 * @param {{id: string, name: string}} [options.sender] 信封中的发送方标识
 * @param {(message: string) => void} [options.logWarn]
 */
export const createWorkbuddyGateway = ({
  gatewayUrl = '',
  gatewayPassword = '',
  discoverEnabled = true,
  timeoutMs = 300_000,
  sender = { id: 'vc-bridge', name: 'VC Bridge' },
  logWarn = () => {},
} = {}) => {
  let cache = null
  let discoveryInFlight = null

  const probe = async (candidate) => {
    const base = `http://127.0.0.1:${candidate.port}`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
    try {
      const response = await fetch(`${base}/api/v1/auth/status`, {
        headers: { Authorization: `Bearer ${candidate.password}` },
        signal: controller.signal,
      })
      const info = await response.json().catch(() => null)
      if (response.ok && info?.authenticated === true) {
        return { base, password: candidate.password, pid: candidate.pid ?? null, at: Date.now() }
      }
      return null
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * 发现可用的 WorkBuddy 网关。force=true 时丢弃缓存重新发现（WorkBuddy 重启 / 401 /
   * 连接拒绝后使用）。并发调用合并为同一次发现过程。
   */
  const discover = async (force = false) => {
    if (!force && cache) return cache
    if (discoveryInFlight) return discoveryInFlight

    discoveryInFlight = (async () => {
      if (gatewayUrl && gatewayPassword) {
        cache = {
          base: gatewayUrl,
          password: gatewayPassword,
          pid: null,
          at: Date.now(),
          override: true,
        }
        return cache
      }
      if (!discoverEnabled) {
        throw new Error(
          'WorkBuddy 自动发现已关闭（WB_DISCOVER=0），且未给齐 WB_GATEWAY_URL / WB_GATEWAY_PASSWORD'
        )
      }

      let stdout
      try {
        stdout = await runPowerShell(PS_DISCOVER)
      } catch (error) {
        throw new Error(
          `读取 WorkBuddy 宿主进程信息失败：${String(error.message || error).slice(0, 240)}` +
            (error.wbStderr ? `｜${error.wbStderr}` : '')
        )
      }

      let parsed
      try {
        parsed = JSON.parse(
          String(stdout)
            .trim()
            .replace(/^\uFEFF/, '')
        )
      } catch {
        throw new Error(`解析 WorkBuddy 网关发现结果失败：${String(stdout).slice(0, 200)}`)
      }
      const candidates = Array.isArray(parsed) ? parsed : [parsed]
      for (const candidate of candidates) {
        if (!candidate?.port || !candidate?.password) continue
        const gateway = await probe(candidate)
        if (gateway) {
          cache = gateway
          return gateway
        }
      }
      throw new Error(
        '未发现已登录且鉴权通过的 WorkBuddy 本地网关：请确认 WorkBuddy 桌面端已启动并登录（保持助手/CodeBuddy 宿主运行）后重试'
      )
    })()

    try {
      return await discoveryInFlight
    } finally {
      discoveryInFlight = null
    }
  }

  /** 在已发现的网关上创建 run 并消费 SSE，聚合出完整回复文本。 */
  const invoke = async (gateway, prompt, externalSignal) => {
    const controller = new AbortController()
    let runId = null
    let timedOut = false
    const hardTimer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs + HARD_TIMEOUT_EXTRA_MS)

    const cancelRunBestEffort = () => {
      if (!runId) return
      fetch(`${gateway.base}/api/v1/runs/${runId}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${gateway.password}` },
        keepalive: true,
      }).catch(() => {})
    }
    const onExternalAbort = () => {
      cancelRunBestEffort()
      controller.abort()
    }
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true })

    try {
      const envelope = {
        id: randomUUID(),
        type: 'message',
        version: '1.0',
        source: {
          platform: 'generic',
          sender,
          // 调用方已把全部历史折叠进单段提示词；每请求使用全新会话，避免网关侧会话串味。
          conversation: { id: randomUUID(), type: 'direct' },
        },
        payload: { text: prompt },
        timeoutMs,
      }

      const createResponse = await fetch(`${gateway.base}/api/v1/runs`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${gateway.password}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(envelope),
        signal: controller.signal,
      })
      const createText = await createResponse.text()
      if (createResponse.status === 401 || createResponse.status === 403) {
        throw Object.assign(new Error(`WorkBuddy 网关鉴权失败 HTTP ${createResponse.status}`), {
          wbStale: true,
        })
      }
      if (!createResponse.ok) {
        throw new Error(
          `创建 WorkBuddy run 失败 HTTP ${createResponse.status}：${createText.slice(0, 300)}`
        )
      }
      let created
      try {
        created = JSON.parse(createText)
      } catch {
        throw new Error(`WorkBuddy 创建 run 返回无法解析：${createText.slice(0, 300)}`)
      }
      runId = created.runId || created.data?.runId || created.id
      if (!runId) throw new Error(`WorkBuddy 未返回 runId：${createText.slice(0, 300)}`)

      const streamResponse = await fetch(`${gateway.base}/api/v1/runs/${runId}/stream`, {
        headers: { Authorization: `Bearer ${gateway.password}`, Accept: 'text/event-stream' },
        signal: controller.signal,
      })
      if (streamResponse.status === 401 || streamResponse.status === 403) {
        throw Object.assign(new Error(`WorkBuddy SSE 鉴权失败 HTTP ${streamResponse.status}`), {
          wbStale: true,
        })
      }
      if (!streamResponse.ok || !streamResponse.body) {
        const detail = await streamResponse.text().catch(() => '')
        throw new Error(
          `打开 WorkBuddy SSE 失败 HTTP ${streamResponse.status}：${detail.slice(0, 300)}`
        )
      }

      let markdown = ''
      const chunks = []
      let frameCount = 0
      let serverError = null
      const reader = streamResponse.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      consume: while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let separator
        while ((separator = buffer.indexOf('\n\n')) !== -1) {
          const rawFrame = buffer.slice(0, separator)
          buffer = buffer.slice(separator + 2)
          let event = 'message'
          const dataLines = []
          for (const line of rawFrame.split(/\r?\n/)) {
            if (line.startsWith('event:')) event = line.slice(6).trim()
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''))
          }
          if (event === 'done') break consume
          if (dataLines.length === 0) continue
          let data
          try {
            data = JSON.parse(dataLines.join('\n'))
          } catch {
            continue
          }
          frameCount += 1
          const status = data.status
          if (event === 'error' || status === 'error') {
            serverError = new Error(
              data.error?.message ||
                data.message ||
                `WorkBuddy run 返回错误（code=${data.error?.code || 'unknown'}）`
            )
            serverError.wbCode = data.error?.code || null
            break consume
          }
          if (status === 'streaming') {
            const piece =
              data.content?.chunk ??
              data.content?.text ??
              (typeof data.content === 'string' ? data.content : '')
            if (piece) chunks.push(piece)
          } else if (status === 'completed') {
            const full =
              data.content?.markdown ??
              data.content?.text ??
              (typeof data.content === 'string' ? data.content : '')
            if (full) markdown = full
          }
        }
      }
      try {
        await reader.cancel()
      } catch {
        /* 流已关闭 */
      }

      if (serverError) throw serverError
      const text = (markdown || chunks.join('')).trim()
      if (!text) throw new Error(`WorkBuddy 未返回文本内容（runId=${runId}，SSE 帧=${frameCount}）`)
      return text
    } catch (error) {
      if (timedOut) {
        cancelRunBestEffort()
        throw new Error(`WorkBuddy 调用超时（>${Math.round(timeoutMs / 1000)}s），已请求取消 run`)
      }
      if (externalSignal?.aborted || error?.code === 'BRIDGE_ABORTED') {
        cancelRunBestEffort()
        throw Object.assign(new Error('客户端已断开，已取消 WorkBuddy 调用'), {
          code: 'BRIDGE_ABORTED',
        })
      }
      if (error?.name === 'AbortError') {
        cancelRunBestEffort()
        throw Object.assign(new Error('WorkBuddy 调用被中止'), { code: 'BRIDGE_ABORTED' })
      }
      throw error
    } finally {
      clearTimeout(hardTimer)
      externalSignal?.removeEventListener('abort', onExternalAbort)
    }
  }

  /**
   * 发起一次对话：自动发现网关、把 systemPrompt 折叠在提示词前、网关失效时强制重新发现并重试一次。
   */
  const run = async (prompt, { systemPrompt = '', signal } = {}) => {
    if (signal?.aborted) {
      throw Object.assign(new Error('请求已中止'), { code: 'BRIDGE_ABORTED' })
    }
    const gateway = await discover(false)
    const foldedPrompt = systemPrompt ? `${systemPrompt}\n\n${prompt}` : prompt
    try {
      return await invoke(gateway, foldedPrompt, signal)
    } catch (error) {
      const causeCode = error?.cause?.code || error?.code
      const stale =
        error?.wbStale === true ||
        causeCode === 'ECONNREFUSED' ||
        causeCode === 'ECONNRESET' ||
        (error?.name === 'TypeError' && /fetch failed/i.test(String(error?.message || '')))
      if (stale && !signal?.aborted) {
        logWarn('WorkBuddy 网关连接/鉴权已失效，重新发现后重试一次…')
        const fresh = await discover(true)
        return invoke(fresh, foldedPrompt, signal)
      }
      throw error
    }
  }

  return { discover, run, getCached: () => cache }
}
