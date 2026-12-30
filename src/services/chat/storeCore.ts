import { create } from 'zustand'
import { createId } from '../../utils/id.js'
import type { AssistantMessage, Project, Session, SessionSummary } from './types.js'
import type { MemoryEntry } from '../memory/types.js'
import { useSettings } from '../settings.js'
import type { Draft } from './drafts.js'
import { clearAllDrafts } from './drafts.js'
import { clearAllMessageQueues } from './messageQueue.js'
import { useSkillSelection } from '../skills/selection.js'
import { invalidateConversationHistoryIndex } from './conversationHistory.js'
import { createContextCompaction, shouldCompactSession } from './compaction.js'
import { clearAgentCheckpointCache } from '../agent/checkpoints.js'
import * as db from './db.js'
import { getVisibleMessages, normalizeSession } from './branches.js'
import { settleReply } from './reply.js'
import { toSessionSummary } from './types.js'

/** 未填写模型时的后备值；实际模型 ID 从设置读取。 */
export const MODEL = 'deepseek-flash'
/** 保留最近打开的详情；当前会话、生成中及尚未成功保存的会话不淘汰。 */
const SESSION_CACHE_LIMIT = 5

/** 允许自动补标题的请求；手动重命名后取消本轮标题写入，包含主动清空标题的情况。 */
export const titleRequests = new Set<AbortController>()

export type ChatState = {
  ready: boolean
  initError: boolean
  /** 历史导入或全部删除期间锁定交互，提交成功前仍展示原有记录。 */
  importingHistory: boolean
  /** 仅列表元数据，按 updatedAt 降序；流式消息更新不会改变此数组。 */
  sessions: SessionSummary[]
  sessionCache: Record<string, Session>
  sessionLoadErrors: Record<string, boolean>
  sessionSaveErrors: Record<string, boolean>
  /** null 表示新对话（欢迎页） */
  activeId: string | null
  /** 正在生成回复的会话 */
  streaming: Record<string, AbortController>
}

export const useChatStore = create<ChatState>(() => ({
  ready: false,
  initError: false,
  importingHistory: false,
  sessions: [],
  sessionCache: {},
  sessionLoadErrors: {},
  sessionSaveErrors: {},
  activeId: null,
  streaming: {},
}))

export const { getState: get, setState: set } = useChatStore

export const sortSessions = (sessions: SessionSummary[]) =>
  [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)

export const getSession = (id: string) => {
  const cache = get().sessionCache
  return Object.hasOwn(cache, id) ? cache[id] : undefined
}

export const getStreamController = (id: string) => {
  const streams = get().streaming
  return Object.hasOwn(streams, id) ? streams[id] : undefined
}

export const sameSummary = (a: SessionSummary, b: SessionSummary) =>
  a.title === b.title && a.createdAt === b.createdAt && a.updatedAt === b.updatedAt

export const sessionAccess = new Map<string, number>()
export const unsavedSessions = new Set<string>()
/** 保存失败时保留原件，重试成功后才释放。 */
export const pendingFiles = new Map<string, db.StoredFile[]>()
export const compactionTasks = new Map<string, Promise<void>>()
export const deletingSessions = new Set<string>()
export const deletionTasks = new Set<Promise<boolean>>()
export const streamFlushes = new Map<string, () => void>()
/** “立即发送”：停止当前回答后要立刻发出的队列消息。 */
export const immediateDrafts = new Map<string, Draft>()

let accessSequence = 0
export let historyEpoch = 0
let initTask: Promise<void> | undefined
export const sessionLoads = new Map<string, { promise: Promise<void> }>()

export const touchSession = (id: string) => sessionAccess.set(id, ++accessSequence)

export const trimSessionCache = () => {
  const state = get()
  const ids = Object.keys(state.sessionCache)
  if (ids.length <= SESSION_CACHE_LIMIT) {
    return
  }
  const removable = ids
    .filter(
      (id) =>
        id !== state.activeId &&
        !Object.hasOwn(state.streaming, id) &&
        !unsavedSessions.has(id) &&
        !deletingSessions.has(id)
    )
    .sort((a, b) => (sessionAccess.get(a) ?? 0) - (sessionAccess.get(b) ?? 0))
  const evicted = new Set(removable.slice(0, ids.length - SESSION_CACHE_LIMIT))
  for (const id of evicted) {
    sessionAccess.delete(id)
  }
  if (evicted.size > 0) {
    set({
      sessionCache: Object.fromEntries(
        Object.entries(state.sessionCache).filter(([id]) => !evicted.has(id))
      ),
    })
  }
}

export const updateSession = (
  id: string,
  update: (session: Session) => Session,
  options?: { skipIndexInvalidation?: boolean }
) => {
  set((state) => {
    const previous = Object.hasOwn(state.sessionCache, id) ? state.sessionCache[id] : undefined
    if (!previous) {
      return state
    }
    const session = update(previous)
    if (session === previous) {
      return state
    }
    return {
      sessionCache: { ...state.sessionCache, [id]: session },
      sessions: sameSummary(previous, session)
        ? state.sessions
        : sortSessions(
            state.sessions.map((summary) =>
              summary.id === id ? toSessionSummary(session) : summary
            )
          ),
    }
  })
  if (!options?.skipIndexInvalidation) {
    invalidateConversationHistoryIndex(id)
  }
}

export const updateReply = (sessionId: string, reply: AssistantMessage) =>
  updateSession(
    sessionId,
    (session) => ({
      ...session,
      messages: session.messages.map((message) =>
        message.id === reply.id
          ? { ...reply, parentId: message.parentId, selectedChildId: message.selectedChildId }
          : message
      ),
    }),
    { skipIndexInvalidation: true }
  )

const persistChains = new Map<string, Promise<void>>()

export const persist = (sessionId: string) => {
  const session = getSession(sessionId)
  if (!session || session.ephemeral) {
    return
  }
  unsavedSessions.add(sessionId)
  if (deletingSessions.has(sessionId)) {
    return
  }
  const epoch = historyEpoch
  const run = async () => {
    if (epoch !== historyEpoch) {
      return
    }
    // 写入前重新取最新快照，避免排队期间的新消息被旧快照覆盖。
    const latest = getSession(sessionId)
    if (!latest || latest.ephemeral || deletingSessions.has(sessionId)) {
      return
    }
    const files = pendingFiles.get(sessionId)
    try {
      await db.saveSession(latest, files)
    } catch (error) {
      db.reportStorageError('save session')(error)
      if (epoch === historyEpoch && getSession(sessionId)) {
        set((state) => ({
          sessionSaveErrors: { ...state.sessionSaveErrors, [sessionId]: true },
        }))
      }
      return
    }
    if (epoch !== historyEpoch || !getSession(sessionId)) {
      return
    }
    if (pendingFiles.get(sessionId) === files) {
      pendingFiles.delete(sessionId)
    }
    if (getSession(sessionId) === latest) {
      unsavedSessions.delete(sessionId)
      set((state) => ({
        sessionSaveErrors: Object.fromEntries(
          Object.entries(state.sessionSaveErrors).filter(([id]) => id !== sessionId)
        ),
      }))
      trimSessionCache()
    }
  }
  const previous = persistChains.get(sessionId) ?? Promise.resolve()
  const next = previous.then(run, run).catch((error: unknown) => {
    db.reportStorageError('save session')(error)
  })
  persistChains.set(sessionId, next)
  void next.then(() => {
    if (persistChains.get(sessionId) === next) {
      persistChains.delete(sessionId)
    }
  })
}

export const retrySaveSessions = () => {
  if (!get().importingHistory) {
    unsavedSessions.forEach(persist)
  }
}

/** 达到阈值后在后台生成滚动摘要；失败或仍未超限时不影响当前对话。 */
export const queueContextCompaction = (sessionId: string) => {
  if (compactionTasks.has(sessionId) || getStreamController(sessionId)) {
    return
  }
  const task = (async () => {
    const session = getSession(sessionId)
    if (!session || !shouldCompactSession(session)) {
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 45_000)
    try {
      const compaction = await createContextCompaction(session, controller.signal)
      const current = getSession(sessionId)
      if (
        !compaction ||
        !current ||
        !getVisibleMessages(current).some((message) => message.id === compaction.throughMessageId)
      ) {
        return
      }
      updateSession(sessionId, (latest) => ({ ...latest, compaction }))
      persist(sessionId)
    } catch {
      // 摘要失败时回退到原有滑动窗口，不打断聊天。
    } finally {
      window.clearTimeout(timer)
    }
  })().finally(() => compactionTasks.delete(sessionId))
  compactionTasks.set(sessionId, task)
}

/** 离开前先合并尚未绘制的增量；隐藏期间浏览器可能暂停动画帧。 */
export const bindChatPersistence = () => {
  const save = () => {
    if (get().importingHistory) {
      return
    }
    for (const [id, flush] of streamFlushes) {
      flush()
      persist(id)
    }
    for (const id of unsavedSessions) {
      if (!streamFlushes.has(id)) {
        persist(id)
      }
    }
  }
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      save()
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', save)
  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pagehide', save)
  }
}

/** 按当前设置创建回复；语音轮次记录 voice 标记，使用独立的语音提示词。 */
export const createReply = (voice = false): AssistantMessage => {
  const { thinkingLevel, search, expertMode, apiModel } = useSettings.getState()
  return {
    id: createId(),
    role: 'assistant',
    createdAt: Date.now(),
    model: apiModel || MODEL,
    voice,
    expertMode: expertMode || undefined,
    thinking: thinkingLevel !== 'off',
    thinkingLevel,
    search,
    prefix: true,
    status: 'pending',
    blocks: [],
  }
}

/** 仍在生成中的回复（页面关闭或导出时未结束）按「已停止」处理 */
export const settleInterrupted = (session: Session): Session => {
  if (
    !session.messages.some(
      (m) => m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming')
    )
  ) {
    return session
  }
  return {
    ...session,
    messages: session.messages.map((m) =>
      m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming')
        ? settleReply(m, 'stopped', session.updatedAt)
        : m
    ),
  }
}

export const initChat = (): Promise<void> => {
  if (get().ready) {
    return Promise.resolve()
  }
  if (initTask) {
    return initTask
  }
  const epoch = historyEpoch
  set({ initError: false })
  initTask = (async () => {
    try {
      const summaries = await db.loadSessionSummaries()
      if (epoch === historyEpoch) {
        set({ ready: true, sessions: sortSessions(summaries) })
      }
    } catch (error) {
      if (epoch === historyEpoch) {
        set({ initError: true })
        db.reportStorageError('read local sessions')(error)
      }
    } finally {
      if (epoch === historyEpoch) {
        initTask = undefined
      }
    }
  })()
  return initTask
}

/** 同一会话合并并发读取；切换只改变 activeId，旧请求不会把界面切回去。 */
export const ensureSessionLoaded = (id: string): Promise<void> => {
  if (getSession(id)) {
    return Promise.resolve()
  }
  const pending = sessionLoads.get(id)
  if (pending) {
    return pending.promise
  }
  const epoch = historyEpoch
  set((state) => ({ sessionLoadErrors: { ...state.sessionLoadErrors, [id]: false } }))
  const load = { promise: Promise.resolve() }
  sessionLoads.set(id, load)
  load.promise = (async () => {
    try {
      const stored = await db.loadSession(id)
      if (epoch !== historyEpoch || sessionLoads.get(id) !== load) {
        return
      }
      const summary = get().sessions.find((session) => session.id === id)
      if (!summary) {
        return
      }
      if (!stored) {
        throw new Error(`Session ${id} is missing from local storage`)
      }
      const settled = settleInterrupted(normalizeSession(stored))
      // 读取期间可能已在列表重命名，保留最新元数据，不能让旧读取覆盖它。
      const session = sameSummary(settled, summary) ? settled : { ...settled, ...summary }
      touchSession(id)
      set((state) => ({ sessionCache: { ...state.sessionCache, [id]: session } }))
      if (session !== stored) {
        persist(id)
      }
      trimSessionCache()
      queueContextCompaction(id)
    } catch (error) {
      if (epoch === historyEpoch && sessionLoads.get(id) === load) {
        set((state) => ({ sessionLoadErrors: { ...state.sessionLoadErrors, [id]: true } }))
        db.reportStorageError('read session')(error)
      }
    } finally {
      if (sessionLoads.get(id) === load) {
        sessionLoads.delete(id)
      }
    }
  })()
  return load.promise
}

/** 等所有回复的收尾（落盘）完成 */
export const waitForIdle = (sessionId?: string) =>
  new Promise<void>((resolve) => {
    const isIdle = (state: ChatState) =>
      sessionId === undefined
        ? Object.keys(state.streaming).length === 0
        : !Object.hasOwn(state.streaming, sessionId)
    if (isIdle(get())) {
      resolve()
      return
    }
    const unsubscribe = useChatStore.subscribe((state) => {
      if (isIdle(state)) {
        unsubscribe()
        resolve()
      }
    })
  })

const runHistoryReplacement = async (
  replace: () => Promise<SessionSummary[]>
): Promise<number> => {
  if (get().importingHistory) {
    throw new Error('History replacement is already in progress')
  }
  set({ importingHistory: true })
  try {
    for (const controller of Object.values(get().streaming)) {
      controller.abort()
    }
    // 已开始的单条删除先同步到内存，避免本次替换失败后列表残留已被删除的记录。
    await Promise.all(deletionTasks)
    historyEpoch += 1
    initTask = undefined
    sessionLoads.clear()
    await waitForIdle()
    const summaries = await replace()
    sessionAccess.clear()
    unsavedSessions.clear()
    pendingFiles.clear()
    clearAllDrafts()
    clearAllMessageQueues()
    immediateDrafts.clear()
    useSkillSelection.getState().clearAll()
    invalidateConversationHistoryIndex()
    set({
      ready: true,
      initError: false,
      sessions: sortSessions(summaries),
      sessionCache: {},
      sessionLoadErrors: {},
      sessionSaveErrors: {},
      activeId: null,
    })
    return summaries.length
  } finally {
    clearAgentCheckpointCache()
    set({ importingHistory: false })
    retrySaveSessions()
    const { activeId, ready } = get()
    // 替换失败时恢复被取消的详情读取，原有记录继续可用。
    if (activeId !== null) {
      void ensureSessionLoaded(activeId)
    } else if (!ready) {
      void initChat()
    }
  }
}

/**
 * 替换历史对话：先写入暂存，成功后原子替换旧记录；写入为空即删除全部会话与附件。
 * 期间停止生成并禁止修改会话；失败时清除暂存，保留原有记录。
 */
export const replaceHistory = (write: () => Promise<void>): Promise<number> =>
  runHistoryReplacement(async () => {
    await db.clearStaging()
    try {
      await write()
      return await db.commitStaging()
    } catch (error) {
      await db.clearStaging().catch(db.reportStorageError('clear unfinished history replacement'))
      throw error
    }
  })

/**
 * 全量快照恢复：在会话替换锁内原子替换会话/项目/记忆（保留 files 附件原件），再刷新本地其他存储。
 */
export const replaceFullSnapshotData = (input: {
  sessions: Session[]
  projects: Project[]
  memories: MemoryEntry[]
  applyLocalStores: () => Promise<void>
}): Promise<number> =>
  runHistoryReplacement(async () => {
    const summaries = await db.replaceSessionsProjectsMemories(
      input.sessions,
      input.projects,
      input.memories
    )
    await input.applyLocalStores()
    return summaries
  })
