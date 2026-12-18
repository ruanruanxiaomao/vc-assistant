import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSettings } from '../settings.js'

export type ShellStatus = {
  /** Shizuku 服务正在运行（等待授权也为 true）。 */
  available: boolean
  /** 本应用已获得 Shizuku 授权。 */
  granted: boolean
}

export type ShellExecResult = {
  exitCode: number
  output: string
  truncated: boolean
  timedOut: boolean
}

type ShellAccessPlugin = {
  getShellStatus(): Promise<ShellStatus>
  requestShellPermission(): Promise<{ granted: boolean }>
  execShell(options: { argv: string[]; timeoutMs?: number }): Promise<ShellExecResult>
}

const ShellAccess = registerPlugin<ShellAccessPlugin>('ShellAccess')

export const shellAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('ShellAccess')

const requireShellPlugin = () => {
  if (!shellAvailable()) {
    throw new Error('系统命令仅在 Android App 中可用，请先确认 Shizuku 已安装。')
  }
}

export const getShellStatus = async (): Promise<ShellStatus> => {
  if (!shellAvailable()) {
    return { available: false, granted: false }
  }
  return ShellAccess.getShellStatus()
}

export const requestShellPermission = async (): Promise<boolean> => {
  requireShellPlugin()
  const result = await ShellAccess.requestShellPermission()
  return result.granted
}

const UNSUPPORTED_CHARS = /["'`;|&$<>()\\{}\n\r]/

/**
 * 把模型给出的命令字符串切成 argv：只支持空格分隔的简单命令。
 * 引号、管道、重定向、分号都是 shell 语法糖，也正是参数走私的载体，直接拒绝；
 * 原生侧还会再过一遍允许列表校验（见 ShellAccessPlugin.validateShellArgv）。
 */
export const tokenizeShellCommand = (command: string): string[] => {
  const trimmed = command.trim()
  if (!trimmed) {
    throw new Error('命令不能为空。')
  }
  if (UNSUPPORTED_CHARS.test(trimmed)) {
    throw new Error(
      '命令只支持空格分隔的简单参数，不支持引号、管道、重定向、通配符或分号，请改成单条简单命令。'
    )
  }
  return trimmed.split(/\s+/)
}

export const execShellCommand = async (
  argv: string[],
  timeoutMs?: number
): Promise<ShellExecResult> => {
  requireShellPlugin()
  const settings = useSettings.getState()
  if (!settings.systemAccessEnabled || !settings.systemShellEnabled) {
    throw new Error('用户尚未开启系统命令，请到设置 → 设备与权限中开启「系统命令」并授权 Shizuku。')
  }
  return ShellAccess.execShell({ argv, timeoutMs })
}
