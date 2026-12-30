import type { OpenAiContent } from '../api/openai.js'
import { requiredCapabilityForTool } from './toolPermissions.js'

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

/** 持久化的工具循环检查点：记录已发生的消息、中断位置与在途工具，旧记录可缺省新增字段。 */
export type StoredAgentCheckpoint = {
  id: string
  messages: AgentCheckpointMessage[]
  nextIndex: number
  updatedAt: number
  round?: number
  reason?: 'in_progress' | 'max_rounds' | 'interrupted' | 'stopped'
  inFlightTool?: { id: string; name: string; arguments: string; startedAt: number }
}

/**
 * 修复末尾 assistant 工具调用缺少配对 tool 结果的损坏检查点，
 * 保证 OpenAI/DeepSeek 的 tool_calls ↔ tool 一一配对约束，并按只读/副作用分级提示。
 */
export const repairCheckpointMessages = (
  messages: AgentCheckpointMessage[]
): AgentCheckpointMessage[] => {
  let assistantIndex = -1
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === 'assistant') {
      assistantIndex = index
      break
    }
  }
  if (assistantIndex === -1) {
    return messages
  }
  const calls = messages[assistantIndex].tool_calls
  if (!calls || calls.length === 0) {
    return messages
  }
  const answered = new Set(
    messages
      .slice(assistantIndex + 1)
      .filter((message) => message.role === 'tool' && message.tool_call_id)
      .map((message) => message.tool_call_id)
  )
  const synthetic: AgentCheckpointMessage[] = []
  for (const call of calls) {
    if (answered.has(call.id)) {
      continue
    }
    const name = call.function.name
    const readonly = requiredCapabilityForTool(name) === 'readonly' && name !== 'ask_user'
    synthetic.push({
      role: 'tool',
      tool_call_id: call.id,
      name,
      content: readonly
        ? '[上次执行因网络中断未返回结果，该工具为只读查询，可直接重新调用获取最新结果。]'
        : '[上次执行因网络中断状态未确认，该工具具有写入或外部副作用。请先用只读工具（如 read_file / list_files）核查目标当前状态，确认未完成再决定是否重试，切勿盲目重复写入。]',
    })
  }
  return synthetic.length > 0 ? [...messages, ...synthetic] : messages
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
