import type { OpenAiContent } from '../api/openai.js'

export const AGENT_CHECKPOINT_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const MAX_AGENT_CHECKPOINTS = 20

export type AgentCheckpointMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content?: string | OpenAiContent[] | null
  tool_calls?: Array<{
    id: string
    type: 'function'
    function: { name: string; arguments: string }
  }>
  tool_call_id?: string
  name?: string
}

/** 持久化的工具循环检查点：只在「工具结果已写入 messages、下一轮模型请求尚未发出」边界保存。 */
export type StoredAgentCheckpoint = {
  id: string
  messages: AgentCheckpointMessage[]
  nextIndex: number
  updatedAt: number
}

const memoryCheckpoints = new Map<string, StoredAgentCheckpoint>()

export const getCachedAgentCheckpoint = (id: string): StoredAgentCheckpoint | undefined =>
  memoryCheckpoints.get(id)

/** 内存级检查点缓存与 IndexedDB 同步保留一份，替换历史后由调用方显式清空。 */
export const cacheAgentCheckpoint = (record: StoredAgentCheckpoint, now = Date.now()) => {
  memoryCheckpoints.set(record.id, record)
  for (const id of selectCheckpointIdsToPrune([...memoryCheckpoints.values()], now)) {
    memoryCheckpoints.delete(id)
  }
}

export const clearAgentCheckpointCache = (ids?: readonly string[]) => {
  if (!ids) {
    memoryCheckpoints.clear()
    return
  }
  for (const id of ids) {
    memoryCheckpoints.delete(id)
  }
}

export const isStoredAgentCheckpoint = (value: unknown): value is StoredAgentCheckpoint => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    record.id.length > 0 &&
    typeof record.updatedAt === 'number' &&
    Number.isFinite(record.updatedAt) &&
    typeof record.nextIndex === 'number' &&
    Number.isInteger(record.nextIndex) &&
    record.nextIndex >= 0 &&
    Array.isArray(record.messages)
  )
}

/** 返回应删除的检查点 id：过期记录，或超出 maxCount 上限的最旧记录。 */
export const selectCheckpointIdsToPrune = (
  records: ReadonlyArray<{ id: string; updatedAt: number }>,
  now: number,
  maxCount: number = MAX_AGENT_CHECKPOINTS,
  ttlMs: number = AGENT_CHECKPOINT_TTL_MS
): string[] => {
  const fresh = records
    .filter((record) => now - record.updatedAt <= ttlMs)
    .sort((a, b) => b.updatedAt - a.updatedAt)
  const keepIds = new Set(fresh.slice(0, maxCount).map((record) => record.id))
  return records.map((record) => record.id).filter((id) => !keepIds.has(id))
}
