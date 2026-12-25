/**
 * 安卓 USB 反向隧道守护（共享实现）。
 *
 * 周期性执行 adb reverse tcp:<port> tcp:<port>，手机断线/重插后自动重建映射。
 * 被 usb-agent-bridge.mjs 与 desktop-model-mcp-server.mjs 复用，避免两套 adb 发现/重试逻辑漂移。
 */

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const DEFAULT_INTERVAL_MS = 5_000

const ADB_CANDIDATES = [
  process.env.ADB_PATH,
  join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
  'adb',
].filter(Boolean)

export const resolveAdbPath = () =>
  ADB_CANDIDATES.find((p) => (p === 'adb' ? true : existsSync(p))) || 'adb'

const execFileAsync = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          error.stdout = stdout
          error.stderr = stderr
          reject(error)
        } else {
          resolve({ stdout, stderr })
        }
      }
    )
  })

/**
 * @param {object} options
 * @param {number} options.port 需要映射的本地/手机回环端口
 * @param {(...args: unknown[]) => void} options.logOk
 * @param {(...args: unknown[]) => void} options.logWarn
 * @param {number} [options.intervalMs]
 * @param {boolean} [options.enabled] 传 false（或环境变量 ADB_REVERSE=0）时仅提供空实现，不调用 adb
 */
export const startAdbReverseGuard = ({
  port,
  logOk,
  logWarn,
  intervalMs = DEFAULT_INTERVAL_MS,
  enabled = process.env.ADB_REVERSE !== '0',
}) => {
  const adbPath = resolveAdbPath()
  if (!enabled) {
    return { adbPath, ensureReverse: async () => {}, stop: () => {} }
  }
  const state = { available: null, signature: '' }

  const listAdbDevices = async () => {
    const { stdout } = await execFileAsync(adbPath, ['devices'])
    return stdout
      .split(/\r?\n/)
      .slice(1)
      .map((line) => line.trim().split(/\s+/))
      .filter((parts) => parts.length >= 2 && parts[1] === 'device')
      .map((parts) => parts[0])
  }

  const ensureReverse = async () => {
    let serials
    try {
      serials = await listAdbDevices()
    } catch {
      if (state.available !== false) {
        state.available = false
        logWarn(
          `未找到或无法运行 adb（${adbPath}）。请确认已安装 Android platform-tools，或用 ADB_PATH 指定 adb.exe。`
        )
      }
      return
    }
    if (state.available === false) {
      state.available = true
      logOk('adb 已可用')
    }
    if (serials.length === 0) {
      if (state.signature !== 'none') {
        state.signature = 'none'
        logWarn(
          '未检测到已授权的 Android 设备：请用 USB 连接平板，并在弹窗中允许 USB 调试。设备接入后将自动建立映射。'
        )
      }
      return
    }

    for (const serial of serials) {
      const signature = `${serial}:${port}`
      try {
        const { stdout } = await execFileAsync(adbPath, ['-s', serial, 'reverse', '--list'])
        if (stdout.includes(`tcp:${port}`)) {
          if (state.signature !== signature) {
            state.signature = signature
            logOk(
              `USB 反向隧道正常：手机 127.0.0.1:${port} → 电脑 127.0.0.1:${port}（设备 ${serial}）`
            )
          }
        } else {
          await execFileAsync(adbPath, ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`])
          state.signature = signature
          logOk(`已建立 USB 反向隧道：adb -s ${serial} reverse tcp:${port} tcp:${port}`)
        }
      } catch (error) {
        logWarn(
          `设备 ${serial} 的 reverse 设置失败：${String(error.message || error).slice(0, 200)}`
        )
      }
    }
  }

  void ensureReverse()
  const timer = setInterval(() => void ensureReverse(), intervalMs)
  return {
    adbPath,
    ensureReverse,
    stop: () => clearInterval(timer),
  }
}
