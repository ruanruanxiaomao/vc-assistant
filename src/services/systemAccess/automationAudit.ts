import { createId } from '../../utils/id.js'

export type AutomationOutcome = 'done' | 'blocked' | 'sensitive' | 'failed' | 'stopped'

/**
 * 无障碍操作审计（本机 localStorage）：记改界面操作与被拦截/敏感读取的尝试。
 * 只保留最近 30 天且最多 100 条，过期自动删除；目标只记操作与标签，不存屏幕内容。
 */
export type AutomationAuditRecord = {
  id: string
  at: number
  op: string
  target: string
  outcome: AutomationOutcome
}

const KEY = 'vc-assistant:automation-audit-v1'
const MAX_RECORDS = 100
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

const pruneExpired = (records: AutomationAuditRecord[]): AutomationAuditRecord[] => {
  const cutoff = Date.now() - MAX_AGE_MS
  return records.filter((r) => r.at >= cutoff)
}

export const listAutomationAudit = (): AutomationAuditRecord[] => {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed = raw ? (JSON.parse(raw) as AutomationAuditRecord[]) : []
    const valid = Array.isArray(parsed) ? parsed.filter((r) => r && r.id && r.op) : []
    return pruneExpired(valid)
  } catch {
    return []
  }
}

export const clearAutomationAudit = () => {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // 存储不可用时无记录可清
  }
}

export const recordAutomationAudit = (op: string, target: string, outcome: AutomationOutcome) => {
  const record: AutomationAuditRecord = {
    id: createId(),
    at: Date.now(),
    op,
    target,
    outcome,
  }
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify(pruneExpired([record, ...listAutomationAudit()]).slice(0, MAX_RECORDS))
    )
  } catch {
    // 存储不可用时审计只存在于本次运行内存中，与手机文件/命令审计同一失效语义
  }
  return record
}
