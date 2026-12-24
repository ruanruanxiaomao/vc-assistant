import { createId } from '../../utils/id.js'
import { useProjects } from '../projects/projects.js'
import { requestUserAnswer } from './askUser.js'
import { revertFileChange } from '../agent/tools.js'
import type { AgentTodoItem } from '../agent/todo.js'
import { clearDraft } from './drafts.js'
import { deletePendingExpertResourcesForSession } from '../expert/resources.js'
import { clearMessageQueue, clearSteering } from './messageQueue.js'
import { DRAFT_SESSION_KEY, useSkillSelection } from '../skills/selection.js'
import { getVisibleMessages } from './branches.js'
import { invalidateConversationHistoryIndex } from './conversationHistory.js'
import * as db from './db.js'
import type { GroupConfig, GroupParticipant } from './group.js'
import type { AssistantMessage, Message, Session } from './types.js'
import { toSessionSummary } from './types.js'
import {
  deletingSessions,
  deletionTasks,
  ensureSessionLoaded,
  get,
  getSession,
  getStreamController,
  historyEpoch,
  immediateDrafts,
  persist,
  pendingFiles,
  sessionAccess,
  sessionLoads,
  set,
  titleRequests,
  touchSession,
  trimSessionCache,
  unsavedSessions,
  updateSession,
  waitForIdle,
} from './storeCore.js'

/** 更新当前任务清单；用户勾选和 Agent 的 update_todo 共用。 */
export const setSessionTodos = (sessionId: string, todos: AgentTodoItem[]) => {
  updateSession(sessionId, (session) => ({ ...session, todos, updatedAt: Date.now() }))
  persist(sessionId)
}

/** 将会话移入/移出项目；项目决定共享的资料路径与手机文件夹挂载。 */
export const setSessionProject = (sessionId: string, projectId: string | null) => {
  if (projectId !== null && !useProjects.getState().projects.some((item) => item.id === projectId)) {
    throw new Error('项目不存在或已被删除')
  }
  updateSession(sessionId, (session) => {
    const next: Session = { ...session, updatedAt: Date.now() }
    if (projectId === null) {
      delete next.projectId
    } else {
      next.projectId = projectId
    }
    return next
  })
  persist(sessionId)
}

/** 本会话内自动允许写入/生成，避免连续操作时反复确认。 */
export const setSessionAutoApproveWrites = (sessionId: string, enabled: boolean) => {
  updateSession(sessionId, (session) => ({
    ...session,
    autoApproveWrites: enabled,
    updatedAt: Date.now(),
  }))
  persist(sessionId)
}

export const requestChangeApproval = async (
  sessionId: string,
  messageId: string,
  change: {
    path: string
    kind?: 'create' | 'update' | 'delete'
    diff: string
  },
  signal: AbortSignal
) => {
  if (getSession(sessionId)?.autoApproveWrites) {
    return true
  }
  const question =
    change.kind === 'delete'
      ? `AI 想删除工作区路径：${change.path}`
      : change.kind
        ? `AI 想${change.kind === 'create' ? '新建' : '修改'}工作区文件：${change.path}`
        : `AI 想生成文件：${change.path}`
  const answer = await requestUserAnswer({
    sessionId,
    messageId,
    question,
    options: ['允许', '本会话自动允许', '拒绝'],
    detail: change.diff,
    signal,
  })
  if (answer.trim() === '本会话自动允许') {
    setSessionAutoApproveWrites(sessionId, true)
    return true
  }
  return answer.trim() === '允许'
}

/** 撤销 Agent 的一次写入/删除，并把该条改动标记为已撤销。 */
export const revertAgentFileChange = async (
  sessionId: string,
  messageId: string,
  changeId: string
) => {
  const message = getSession(sessionId)?.messages.find((item) => item.id === messageId)
  const change =
    message?.role === 'assistant'
      ? message.fileChanges?.find((item) => item.id === changeId)
      : undefined
  if (!change || change.reverted) {
    return
  }
  await revertFileChange(change)
  updateSession(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((item) =>
      item.id === messageId && item.role === 'assistant'
        ? {
            ...item,
            fileChanges: item.fileChanges?.map((entry) =>
              entry.id === changeId ? { ...entry, reverted: true } : entry
            ),
          }
        : item
    ),
  }))
  persist(sessionId)
}

/** 记录回答末尾风格选项卡的确认结果；保存后隐藏可点击状态并落盘。 */
export const setReplyPreferenceChoice = (
  sessionId: string,
  messageId: string,
  choice: NonNullable<AssistantMessage['preferenceChoice']>
) => {
  updateSession(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((item) =>
      item.id === messageId && item.role === 'assistant'
        ? { ...item, preferenceChoice: choice }
        : item
    ),
  }))
  persist(sessionId)
}

/** 记录专家模式生成资料的保留/删除选择，并持久化到会话。 */
export const setReplyExpertDisposition = (
  sessionId: string,
  messageId: string,
  disposition: NonNullable<AssistantMessage['expertResourcesDisposition']>
) => {
  updateSession(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((item) =>
      item.id === messageId && item.role === 'assistant'
        ? { ...item, expertResourcesDisposition: disposition }
        : item
    ),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
}

const cleanupEphemeralSession = (id: string) => {
  getStreamController(id)?.abort()
  clearMessageQueue(id)
  clearSteering(id)
  immediateDrafts.delete(id)
  clearDraft(id)
  useSkillSelection.getState().remove(id)
  sessionAccess.delete(id)
  unsavedSessions.delete(id)
  pendingFiles.delete(id)
  sessionLoads.delete(id)
}

/** 临时对话只留在内存：新建、切换会话或换到另一个临时对话时立即丢弃。 */
const discardEphemeralSessions = (exceptId?: string) => {
  const state = get()
  const ids = Object.keys(state.sessionCache).filter(
    (id) => id !== exceptId && state.sessionCache[id]?.ephemeral
  )
  if (ids.length === 0) {
    return
  }
  ids.forEach(cleanupEphemeralSession)
  const removed = new Set(ids)
  set((current) => ({
    sessionCache: Object.fromEntries(
      Object.entries(current.sessionCache).filter(([id]) => !removed.has(id))
    ),
    activeId: current.activeId && removed.has(current.activeId) ? null : current.activeId,
  }))
}

export const newChat = () => {
  if (!get().importingHistory) {
    discardEphemeralSessions()
    useSkillSelection.getState().clear(DRAFT_SESSION_KEY)
    set({ activeId: null })
    trimSessionCache()
  }
}

/** 开启一个不落盘、不进历史与记忆的临时对话。 */
export const startTemporaryChat = () => {
  if (get().importingHistory) {
    return
  }
  discardEphemeralSessions()
  const now = Date.now()
  const session: Session = {
    id: createId(),
    title: '',
    titleSource: 'auto',
    createdAt: now,
    updatedAt: now,
    messages: [],
    rootMessageId: null,
    ephemeral: true,
  }
  touchSession(session.id)
  set((state) => ({
    sessionCache: { ...state.sessionCache, [session.id]: session },
    activeId: session.id,
  }))
}

/** 在某项目中新建会话，后续回答会带上项目说明与关联资料路径。 */
export const createProjectSession = (projectId: string) => {
  if (get().importingHistory) {
    return null
  }
  const project = useProjects.getState().projects.find((item) => item.id === projectId)
  if (!project) {
    return null
  }
  const now = Date.now()
  const session: Session = {
    id: createId(),
    title: '',
    titleSource: 'auto',
    createdAt: now,
    updatedAt: now,
    messages: [],
    rootMessageId: null,
    projectId,
  }
  touchSession(session.id)
  set((state) => ({
    sessions: [toSessionSummary(session), ...state.sessions],
    sessionCache: { ...state.sessionCache, [session.id]: session },
    activeId: session.id,
  }))
  persist(session.id)
  return session.id
}

/** 新建一个 AI 角色群聊会话。 */
export const createGroupSession = (participants: GroupParticipant[]) => {
  if (get().importingHistory || participants.length < 2) {
    return null
  }
  const now = Date.now()
  const session: Session = {
    id: createId(),
    title: 'AI 讨论组',
    titleSource: 'manual',
    createdAt: now,
    updatedAt: now,
    messages: [],
    rootMessageId: null,
    group: { participants: participants.slice(0, 6).map((person) => ({ ...person })) },
  }
  touchSession(session.id)
  set((state) => ({
    sessions: [toSessionSummary(session), ...state.sessions],
    sessionCache: { ...state.sessionCache, [session.id]: session },
    activeId: session.id,
  }))
  persist(session.id)
  return session.id
}

/** 更新群聊名称、成员和发言上限；锁定项不在此暴露。 */
export const updateGroupSession = (
  sessionId: string,
  patch: { title?: string; group?: GroupConfig }
) => {
  updateSession(sessionId, (session) => ({
    ...session,
    title: patch.title?.trim() ? patch.title.trim().slice(0, 40) : session.title,
    group: patch.group ? { ...session.group, ...patch.group } : session.group,
    updatedAt: Date.now(),
  }))
  persist(sessionId)
}

/** 从某条消息分叉出一个独立会话，原会话保持不变。 */
export const forkSession = (sessionId: string, messageId?: string): string | null => {
  if (get().importingHistory || deletingSessions.has(sessionId) || getStreamController(sessionId)) {
    return null
  }
  const source = getSession(sessionId)
  if (!source) {
    return null
  }
  const visible = getVisibleMessages(source)
  const index = messageId ? visible.findIndex((item) => item.id === messageId) : visible.length - 1
  if (index < 0) {
    return null
  }
  const path = visible.slice(0, index + 1)
  const idMap = new Map(path.map((item) => [item.id, createId()]))
  const remap = (id?: string | null) => (id ? (idMap.get(id) ?? id) : id)
  const messages = path.map((item) => ({
    ...item,
    id: remap(item.id) ?? item.id,
    parentId: remap(item.parentId),
    selectedChildId: remap(item.selectedChildId),
  })) as Message[]
  const now = Date.now()
  const session: Session = {
    id: createId(),
    title: `${source.title || '对话'}（分叉）`,
    titleSource: 'manual',
    createdAt: now,
    updatedAt: now,
    messages,
    rootMessageId: path[0] ? (remap(path[0].id) ?? null) : null,
    todos: source.todos ? source.todos.map((item) => ({ ...item })) : undefined,
    group: source.group
      ? {
          ...source.group,
          participants: source.group.participants.map((person) => ({ ...person })),
        }
      : undefined,
  }
  touchSession(session.id)
  set((state) => ({
    sessions: [toSessionSummary(session), ...state.sessions],
    sessionCache: { ...state.sessionCache, [session.id]: session },
    activeId: session.id,
  }))
  persist(session.id)
  return session.id
}

export const selectSession = (id: string) => {
  if (!get().importingHistory && get().sessions.some((session) => session.id === id)) {
    discardEphemeralSessions(id)
    touchSession(id)
    set({ activeId: id })
    void ensureSessionLoaded(id)
    trimSessionCache()
  }
}

export const renameSession = (id: string, title: string) => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return
  }
  const controller = getStreamController(id)
  if (controller) {
    titleRequests.delete(controller)
  }
  if (getSession(id)) {
    updateSession(id, (session) => ({ ...session, title, titleSource: 'manual' }))
    persist(id)
  } else {
    set((state) => ({
      sessions: state.sessions.map((session) =>
        session.id === id ? { ...session, title, titleSource: 'manual' as const } : session
      ),
    }))
    void db.renameSession(id, title).catch(db.reportStorageError('rename session'))
  }
  invalidateConversationHistoryIndex(id)
}

/**
 * 删除会话；本地原件仅在没有其他会话引用时清理。远端文件不删：导入、编辑、重新生成都会复用同一个附件，
 * 同一服务端文件可能被多个会话引用，不维护引用计数。
 */
export const removeSession = (id: string): Promise<boolean> => {
  const task = removeSessionData(id).finally(() => deletionTasks.delete(task))
  deletionTasks.add(task)
  return task
}

const removeSessionData = async (id: string): Promise<boolean> => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return false
  }
  const epoch = historyEpoch
  deletingSessions.add(id)
  try {
    getStreamController(id)?.abort()
    // 等本会话的流收尾，避免删除之后又被收尾保存写回来。
    await waitForIdle(id)
    if (epoch !== historyEpoch) {
      return false
    }
    clearMessageQueue(id)
    clearSteering(id)
    immediateDrafts.delete(id)
    const sessionBeforeDelete = getSession(id) ?? (await db.loadSession(id))
    await db.deleteSession(id)
    if (sessionBeforeDelete) {
      let remainingSessions: Session[]
      try {
        remainingSessions = await db.loadAllSessions()
      } catch {
        remainingSessions = Object.values(get().sessionCache).filter((session) => session.id !== id)
      }
      await deletePendingExpertResourcesForSession(sessionBeforeDelete, remainingSessions)
    }
    invalidateConversationHistoryIndex(id)
    if (epoch !== historyEpoch) {
      return true
    }
    sessionLoads.delete(id)
    sessionAccess.delete(id)
    unsavedSessions.delete(id)
    pendingFiles.delete(id)
    clearDraft(id)
    useSkillSelection.getState().remove(id)
    set((state) => ({
      sessions: state.sessions.filter((session) => session.id !== id),
      sessionCache: Object.fromEntries(
        Object.entries(state.sessionCache).filter(([key]) => key !== id)
      ),
      sessionLoadErrors: Object.fromEntries(
        Object.entries(state.sessionLoadErrors).filter(([key]) => key !== id)
      ),
      sessionSaveErrors: Object.fromEntries(
        Object.entries(state.sessionSaveErrors).filter(([key]) => key !== id)
      ),
      activeId: state.activeId === id ? null : state.activeId,
    }))
    return true
  } catch (error) {
    db.reportStorageError('delete session')(error)
    return false
  } finally {
    deletingSessions.delete(id)
    // 删除失败时保留会话，并保存停止生成后的最新状态。
    if (getSession(id)) {
      if (get().importingHistory) {
        unsavedSessions.add(id)
      } else {
        persist(id)
      }
    }
  }
}

export const stopReply = (sessionId: string) => getStreamController(sessionId)?.abort()
