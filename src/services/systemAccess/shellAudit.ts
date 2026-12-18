import { createId } from '../../utils/id.js'
import type { ShellExecResult } from './shell.js'

/**
 * 系统命令审计记录（本机 localStorage）：只记命令与结果摘要，不记密钥。
 * 只保留最近 30 天且最多 100 条，过期自动删除，可在设置中一键清空。
 */
export type ShellAuditRecord = {
  id: string
  at: number
  command: string
  exitCode: number
  timedOut: boolean
}

const KEY = 'vc-assistant:shell-audit-v1'
const MAX_RECORDS = 100
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

const pruneExpired = (records: ShellAuditRecord[]): ShellAuditRecord[] => {
  const cutoff = Date.now() - MAX_AGE_MS
  return records.filter((r) => r.at >= cutoff)
}

export const listShellAudit = (): ShellAuditRecord[] => {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed = raw ? (JSON.parse(raw) as ShellAuditRecord[]) : []
    const valid = Array.isArray(parsed) ? parsed.filter((r) => r && r.id && r.command) : []
    return pruneExpired(valid)
  } catch {
    return []
  }
}

export const clearShellAudit = () => {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // 存储不可用时无记录可清
  }
}

export const recordShellAudit = (command: string, result: ShellExecResult) => {
  const record: ShellAuditRecord = {
    id: createId(),
    at: Date.now(),
    command,
    exitCode: result.exitCode,
    timedOut: result.timedOut,
  }
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify(pruneExpired([record, ...listShellAudit()]).slice(0, MAX_RECORDS))
    )
  } catch {
    // 存储不可用时审计只存在于本次运行内存中，与手机文件操作日志同一失效语义
  }
  return record
}
