import {
  clearMemoryRecords,
  deleteMemoryRecord,
  getMemory,
  listMemories,
  putMemory,
} from '../chat/db.js'
import type { MemoryCandidate, MemoryEntry, MemoryType } from './types.js'

const MEMORY_TYPES = new Set<MemoryType>(['preference', 'fact', 'project', 'event', 'procedure'])
const PROCESSED_KEY = 'vc-assistant:memory-processed-replies'
const MEMORY_EVENT = 'memory-updated'

const createId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

const notifyChanged = () => window.dispatchEvent(new Event(MEMORY_EVENT))

export const loadMemories = () => listMemories()

export const memoryTextKey = (text: string) =>
  text
    .toLocaleLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .trim()

export const memoryTokens = (text: string) => {
  const normalized = text.toLocaleLowerCase()
  const tokens = new Set<string>()
  for (const match of normalized.matchAll(/[a-z0-9_]{2,}/g)) {
    tokens.add(match[0])
  }
  for (const match of normalized.matchAll(/[\u3400-\u9fff]+/g)) {
    const value = match[0]
    if (value.length === 1) {
      tokens.add(value)
      continue
    }
    tokens.add(value)
    for (let index = 0; index < value.length - 1; index += 1) {
      tokens.add(value.slice(index, index + 2))
    }
  }
  return [...tokens]
}

const isSensitiveMemoryKeyword =
  /(?:sk-[a-z0-9]{12,}|api[\s_-]?key|\b(?:password|passwd|secret|token)\b|身份证|银行卡|手机号|电话|卡号|联系方式|信用卡|密码|验证码|密钥)/i

export const isSensitiveMemoryText = (text: string) =>
  isSensitiveMemoryKeyword.test(text) ||
  /(?<!\d)(?:(?:\+?86)?1[3-9]\d{9}|\d{17}[\dXx]|\d{16,19})(?!\d)/.test(
    text.replace(/[\s\-()（）]/g, '')
  )

const normalizeMemoryText = (text: string) => {
  const next = text.replace(/\s+/g, ' ').trim()
  if (!next) {
    throw new Error('记忆内容不能为空')
  }
  if (next.length > 600) {
    throw new Error('单条记忆不能超过 600 字')
  }
  if (isSensitiveMemoryText(next)) {
    throw new Error('为了安全，不能保存密钥、密码或敏感证件信息')
  }
  return next
}

const normalizeType = (type: MemoryType): MemoryType => {
  if (!MEMORY_TYPES.has(type)) {
    throw new Error('记忆类型无效')
  }
  return type
}

export type MemorySource = { sessionId?: string; messageId?: string; spaceId?: string }

/** 全局记忆对所有会话可见；项目空间记忆只允许当前项目空间读写。 */
export const canAccessMemoryInSpace = (memory: MemoryEntry, spaceId?: string) => {
  const entrySpace = memory.spaceId?.trim() || 'global'
  const activeSpace = spaceId?.trim() || 'global'
  return entrySpace === 'global' || entrySpace === activeSpace
}

export const createMemory = async (
  text: string,
  type: MemoryType,
  source?: MemorySource
): Promise<MemoryEntry> => {
  const now = Date.now()
  const memory: MemoryEntry = {
    id: createId(),
    text: normalizeMemoryText(text),
    type: normalizeType(type),
    keywords: memoryTokens(text),
    sourceSessionId: source?.sessionId,
    sourceMessageId: source?.messageId,
    spaceId: source?.spaceId?.trim() || 'global',
    createdAt: now,
    updatedAt: now,
    useCount: 0,
    pinned: false,
    enabled: true,
  }
  await putMemory(memory)
  notifyChanged()
  return memory
}

/** 保存回答风格选项卡中的一条或多条偏好；相同文本复用已有记忆，避免重复条目。 */
export const savePreferenceMemories = async (
  texts: string[],
  source?: MemorySource
): Promise<string[]> => {
  const existing = (await listMemories()).filter((memory) => memory.enabled && !memory.invalidatedAt)
  const ids: string[] = []
  for (const raw of texts) {
    const text = normalizeMemoryText(raw)
    const key = memoryTextKey(text)
    const duplicate = existing.find(
      (memory) =>
        canAccessMemoryInSpace(memory, source?.spaceId) && memoryTextKey(memory.text) === key
    )
    if (duplicate) {
      ids.push(duplicate.id)
      continue
    }
    const created = await createMemory(text, 'preference', source)
    existing.push(created)
    ids.push(created.id)
  }
  return ids
}

/** 新事实替代旧事实，但保留旧记录作为时间历史。 */
export const replaceMemory = async (
  id: string,
  text: string,
  type: MemoryType,
  source?: MemorySource
): Promise<MemoryEntry> => {
  const previous = await getMemory(id)
  if (!previous) {
    throw new Error('记忆不存在')
  }
  if (source && !canAccessMemoryInSpace(previous, source.spaceId)) {
    throw new Error('不能修改其他项目空间的长期记忆')
  }
  const now = Date.now()
  const next: MemoryEntry = {
    ...previous,
    id: createId(),
    text: normalizeMemoryText(text),
    type: normalizeType(type),
    keywords: memoryTokens(text),
    sourceSessionId: source?.sessionId ?? previous.sourceSessionId,
    sourceMessageId: source?.messageId ?? previous.sourceMessageId,
    createdAt: now,
    updatedAt: now,
    useCount: 0,
    pinned: previous.pinned,
    enabled: true,
    supersedesId: previous.id,
    invalidatedAt: undefined,
  }
  await putMemory({ ...previous, enabled: false, invalidatedAt: now, updatedAt: now })
  await putMemory(next)
  notifyChanged()
  return next
}

export const removeMemory = async (id: string, source?: { spaceId?: string }) => {
  if (source) {
    const memory = await getMemory(id)
    if (!memory) {
      throw new Error('记忆不存在')
    }
    if (!canAccessMemoryInSpace(memory, source.spaceId)) {
      throw new Error('不能删除其他项目空间的长期记忆')
    }
  }
  await deleteMemoryRecord(id)
  notifyChanged()
}

export const clearAllMemories = async () => {
  await clearMemoryRecords()
  notifyChanged()
}

export const setMemoryPinned = async (id: string, pinned: boolean) => {
  const memory = await getMemory(id)
  if (!memory) {
    return
  }
  await putMemory({ ...memory, pinned, updatedAt: Date.now() })
  notifyChanged()
}

export const applyMemoryCandidate = async (
  candidate: MemoryCandidate,
  source?: MemorySource
): Promise<boolean> => {
  if (candidate.action === 'delete') {
    if (!candidate.existingId) {
      return false
    }
    await removeMemory(candidate.existingId, source)
    return true
  }
  if (candidate.action === 'update') {
    if (!candidate.existingId) {
      throw new Error('更新记忆缺少 existingId')
    }
    await replaceMemory(candidate.existingId, candidate.text, candidate.type, source)
    return true
  }
  const key = memoryTextKey(candidate.text)
  const existing = (await listMemories()).find(
    (memory) =>
      memory.enabled &&
      !memory.invalidatedAt &&
      canAccessMemoryInSpace(memory, source?.spaceId) &&
      memoryTextKey(memory.text) === key
  )
  if (existing) {
    return false
  }
  await createMemory(candidate.text, candidate.type, source)
  return true
}

const TYPE_WEIGHT: Record<MemoryType, number> = {
  preference: 1.18,
  fact: 1.1,
  project: 1.08,
  procedure: 1.02,
  event: 0.92,
}

/** 候选池内各 token 的平滑 IDF：高频泛词（如「复习」）权重低，稀有概念词权重高，抑制泛词干扰。 */
const tokenIdfWeights = (documents: readonly string[], tokens: readonly string[]) =>
  new Map(
    tokens.map((token) => {
      const df = documents.reduce((count, doc) => count + (doc.includes(token) ? 1 : 0), 0)
      return [token, Math.log(1 + (documents.length + 1) / (df + 0.5))] as const
    })
  )

/** 纯函数排序（借 Operit2 Space 空间隔离思路）：非全局空间只允许「全局 + 当前项目」召回，同相关度项目记忆优先。 */
export const rankMemoriesInSpace = (
  memories: MemoryEntry[],
  query: string,
  limit: number,
  spaceId?: string,
  now: number = Date.now()
): MemoryEntry[] => {
  const activeSpace = spaceId?.trim() || 'global'
  const queryTokens = memoryTokens(query)
  if (queryTokens.length === 0) {
    return []
  }
  const candidates = memories
    .filter((memory) => {
      if (!memory.enabled || memory.invalidatedAt) {
        return false
      }
      const entrySpace = memory.spaceId || 'global'
      return entrySpace === 'global' || entrySpace === activeSpace
    })
    .map((memory) => ({ memory, memoryKey: memoryTextKey(memory.text) }))
  const weights = tokenIdfWeights(candidates.map((item) => item.memoryKey), queryTokens)
  const totalWeight = queryTokens.reduce((sum, token) => sum + (weights.get(token) ?? 0), 0)
  const queryKey = memoryTextKey(query)
  return candidates
    .map(({ memory, memoryKey }) => {
      const matchedWeight = queryTokens.reduce(
        (sum, token) => sum + (memoryKey.includes(token) ? (weights.get(token) ?? 0) : 0),
        0
      )
      if (matchedWeight === 0 || totalWeight === 0) {
        return { memory, score: 0 }
      }
      const overlap = (matchedWeight / totalWeight) * queryTokens.length
      const coverage =
        overlap / Math.sqrt(Math.max(1, queryTokens.length) * Math.max(1, memoryKey.length))
      const phrase = queryKey && memoryKey.includes(queryKey) ? 0.8 : 0
      const ageDays = Math.max(0, (now - memory.updatedAt) / 86_400_000)
      const recency = Math.max(0, 0.22 - ageDays * 0.003)
      const pin = memory.pinned ? 0.65 : 0
      const use = Math.min(0.2, memory.useCount * 0.02)
      const spaceAffinity = activeSpace !== 'global' && (memory.spaceId || 'global') === activeSpace ? 0.4 : 0
      return {
        memory,
        score: coverage * 4 + phrase + recency + pin + use + TYPE_WEIGHT[memory.type] + spaceAffinity,
      }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.memory)
}

export const searchMemories = async (
  query: string,
  limit = 6,
  spaceId?: string
): Promise<MemoryEntry[]> =>
  rankMemoriesInSpace(await listMemories(), query, limit, spaceId)

export const buildMemoryContext = (memories: MemoryEntry[]) => {
  if (memories.length === 0) {
    return ''
  }
  const lines = memories.map((memory) => `- [${memory.type}] ${memory.text}`).join('\n')
  return `\n\n长期记忆（仅在与当前问题相关时使用，不要主动复述无关资料）：\n${lines}`
}

export const recordMemoryUse = async (ids: string[]) => {
  const now = Date.now()
  await Promise.all(
    ids.map(async (id) => {
      const memory = await getMemory(id)
      if (!memory) {
        return
      }
      await putMemory({ ...memory, lastUsedAt: now, useCount: memory.useCount + 1 })
    })
  )
}

const readProcessed = (): string[] => {
  try {
    const value = JSON.parse(localStorage.getItem(PROCESSED_KEY) ?? '[]') as unknown
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string')
      : []
  } catch {
    return []
  }
}

export const wasReplyProcessed = (replyId: string) => readProcessed().includes(replyId)

export const markReplyProcessed = (replyId: string) => {
  try {
    const next = [...readProcessed().filter((id) => id !== replyId), replyId].slice(-300)
    localStorage.setItem(PROCESSED_KEY, JSON.stringify(next))
  } catch {
    // 本地存储不可用时放弃去重记录。
  }
}

const TURN_COUNT_KEY = 'vc-assistant:memory-turn-counts'
const turnCount = (sessionId: string) => {
  try {
    const counts = JSON.parse(localStorage.getItem(TURN_COUNT_KEY) ?? '{}') as Record<
      string,
      number
    >
    const next = (counts[sessionId] ?? 0) + 1
    counts[sessionId] = next
    localStorage.setItem(TURN_COUNT_KEY, JSON.stringify(counts))
    return next
  } catch {
    return 1
  }
}

export const shouldExtractMemory = (question: string, sessionId: string) => {
  const explicit =
    /(?:记住|记得|我喜欢|我偏好|我是|我在|我的目标|我通常|以后请|不要忘记|remember|i prefer|my goal|i am|i work|don't forget)/i.test(
      question
    )
  return explicit || turnCount(sessionId) % 8 === 0
}
