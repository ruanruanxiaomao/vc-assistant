import { createId } from '../../utils/id.js'
import {
  deletePhonePath,
  listPhonePath,
  movePhonePath,
  purgePhoneTrash,
  restorePhonePath,
} from './phoneFiles.js'

/**
 * 手机文件写操作日志（本机 localStorage，最多保留最近 100 条）：
 * 删除已移入回收站、覆盖写入已留备份，因此最近一步可撤销。日志只记路径与类型，不记正文。
 */
export type PhoneOpKind =
  | 'write'
  | 'overwrite'
  | 'delete'
  | 'move'
  | 'mkdir'
  | 'copy'
  | 'zip'
  | 'unzip'

export type PhoneOpRecord = {
  id: string
  at: number
  op: PhoneOpKind
  path: string
  from?: string
  to?: string
  trashPath?: string
  backupPath?: string
  status: 'done' | 'undone' | 'purged'
}

const KEY = 'vc-assistant:phone-oplog-v1'
const MAX_RECORDS = 100

/** 清除已撤销/已彻底删除的历史记录，不影响仍可撤销或待彻底删除的记录。 */
export const clearFinishedPhoneOps = (): PhoneOpRecord[] => {
  const kept = listPhoneOps().filter((op) => op.status === 'done')
  writeOps(kept)
  return kept
}

export const listPhoneOps = (): PhoneOpRecord[] => {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed = raw ? (JSON.parse(raw) as PhoneOpRecord[]) : []
    return Array.isArray(parsed) ? parsed.filter((r) => r && r.id && r.op) : []
  } catch {
    return []
  }
}

const writeOps = (ops: PhoneOpRecord[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(ops.slice(0, MAX_RECORDS)))
  } catch {
    // 存储不可用时日志只存在于本次运行内存中（由调用方状态持有时才可见）
  }
}

export const recordPhoneOp = (record: Omit<PhoneOpRecord, 'id' | 'at' | 'status'>) => {
  const next: PhoneOpRecord = { ...record, id: createId(), at: Date.now(), status: 'done' }
  writeOps([next, ...listPhoneOps()])
  return next
}

/** 撤销最近一步尚未撤销的手机文件操作；无可撤销时抛错由 UI/工具层提示。 */
export const undoLastPhoneOp = async (): Promise<PhoneOpRecord> => {
  const ops = listPhoneOps()
  const index = ops.findIndex((o) => o.status === 'done')
  if (index < 0) {
    throw new Error('没有可撤销的手机文件操作（最近的操作可能已撤销或不在日志中）')
  }
  const op = ops[index]
  switch (op.op) {
    case 'delete': {
      if (!op.trashPath) {
        throw new Error('该删除没有回收站记录，无法自动恢复')
      }
      await restorePhonePath(op.trashPath, op.path)
      break
    }
    case 'overwrite': {
      if (!op.backupPath) {
        throw new Error('该覆盖没有备份记录，无法自动恢复')
      }
      await restorePhonePath(op.backupPath, op.path, true)
      break
    }
    case 'write':
    case 'copy':
    case 'zip':
    case 'unzip': {
      await deletePhonePath(op.path)
      break
    }
    case 'move': {
      if (!op.from || !op.to) {
        throw new Error('该移动缺少源/目标路径记录，无法自动恢复')
      }
      await movePhonePath(op.to, op.from)
      break
    }
    case 'mkdir': {
      const listing = await listPhonePath(op.path).catch(() => null)
      if (listing && listing.entries.length > 0) {
        throw new Error('目录非空，无法自动撤销，请手动处理后再撤销')
      }
      await deletePhonePath(op.path)
      break
    }
  }
  const updated = ops.map((o, i) => (i === index ? { ...o, status: 'undone' as const } : o))
  writeOps(updated)
  return updated[index]
}

/** 永久清除该操作的回收站条目（删除）或覆盖前备份；清除后该记录不再可撤销。 */
export const purgePhoneOp = async (op: PhoneOpRecord) => {
  const target = op.trashPath ?? op.backupPath
  if (!target) {
    throw new Error('该操作没有可永久清除的回收站/备份记录')
  }
  await purgePhoneTrash(target)
  writeOps(listPhoneOps().map((o) => (o.id === op.id ? { ...o, status: 'purged' as const } : o)))
}
