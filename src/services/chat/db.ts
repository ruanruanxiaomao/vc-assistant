import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { toSessionSummary, type Project, type Session, type SessionSummary } from './types.js'
import type { MemoryEntry } from '../memory/types.js'
import type { ReferenceEntry } from '../references/library.js'
import {
  isStoredAgentCheckpoint,
  selectCheckpointIdsToPrune,
  type StoredAgentCheckpoint,
} from '../agent/checkpoints.js'

/** IndexedDB 存储结构版本；新增或调整存储、索引时递增。 */
const DB_VERSION = 16

/** 文件原件按附件的本地 id 存储，所有引用同一 id 的消息共用一份；用于缩略图、打开查看，以及没有 serverId 时补传。 */
export type StoredFile = {
  id: string
  blob: Blob
}

/** 文件引用留在摘要中，删除会话时通过索引判断原件是否仍被引用。 */
type StoredSessionSummary = SessionSummary & { fileIds: string[] }

interface ChatDB extends DBSchema {
  /** 当前使用的会话，界面读写都在这里 */
  sessions: { key: string; value: Session }
  sessionSummaries: {
    key: string
    value: StoredSessionSummary
    indexes: { fileIds: string }
  }
  /** 当前使用的文件原件 */
  files: { key: string; value: StoredFile }
  /**
   * 历史导入的暂存：导入过程中会话与原件只写入这两个存储，`sessions` / `files` 保持不变；
   * 全部校验通过后在一个事务中替换正式数据并清空暂存，失败时只清空暂存。
   */
  sessionsStaging: { key: string; value: Session }
  filesStaging: { key: string; value: StoredFile }
  /** 本地长期记忆；与会话数据分开，删除会话不会删除记忆。 */
  memories: {
    key: string
    value: MemoryEntry
    indexes: { updatedAt: number; sourceSessionId: string }
  }
  /** 项目/文件夹：关联会话与工作区资料。 */
  projects: { key: string; value: Project }
  /** 工具轮次上限时的可恢复检查点（按消息 id 索引，跨重启保留）。 */
  agentCheckpoints: {
    key: string
    value: StoredAgentCheckpoint
    indexes: { updatedAt: number }
  }
  /** 全量快照恢复前的本地自动预备份，仅保留最近一份用于一键撤销恢复。 */
  snapshotBackups: {
    key: string
    value: StoredSnapshotBackup
  }
  /** 论文文献库：独立于会话保存的学术参考文献。 */
  references: {
    key: string
    value: ReferenceEntry
  }
}

export type StoredSnapshotBackup = {
  id: string
  createdAt: number
  json: string
}

let dbPromise: Promise<IDBPDatabase<ChatDB>> | null = null

const storedSummary = (session: Session): StoredSessionSummary => ({
  ...toSessionSummary(session),
  fileIds: [
    ...new Set(
      session.messages.flatMap((message) =>
        message.role === 'user' ? message.files.map((file) => file.id) : []
      )
    ),
  ],
})

const abortTransaction = (tx: { abort(): void }) => {
  try {
    tx.abort()
  } catch {
    // 事务已因请求失败中止。
  }
}

// 每个操作拿到连接后立即创建事务；IndexedDB 按创建顺序执行范围重叠的事务，读取总能看到之前发起的写入。
const getDB = () =>
  (dbPromise ??= openDB<ChatDB>('vc-assistant', DB_VERSION, {
    upgrade(db, _oldVersion, _newVersion, tx) {
      // 初始化当前格式需要的存储与索引，不迁移旧消息。
      for (const name of ['sessions', 'files', 'sessionsStaging', 'filesStaging'] as const) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' })
        }
      }
      const summaries = db.objectStoreNames.contains('sessionSummaries')
        ? tx.objectStore('sessionSummaries')
        : db.createObjectStore('sessionSummaries', { keyPath: 'id' })
      if (!summaries.indexNames.contains('fileIds')) {
        summaries.createIndex('fileIds', 'fileIds', { multiEntry: true })
      }
      const memories = db.objectStoreNames.contains('memories')
        ? tx.objectStore('memories')
        : db.createObjectStore('memories', { keyPath: 'id' })
      if (!memories.indexNames.contains('updatedAt')) {
        memories.createIndex('updatedAt', 'updatedAt')
      }
      if (!memories.indexNames.contains('sourceSessionId')) {
        memories.createIndex('sourceSessionId', 'sourceSessionId')
      }
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'id' })
      }
      const checkpoints = db.objectStoreNames.contains('agentCheckpoints')
        ? tx.objectStore('agentCheckpoints')
        : db.createObjectStore('agentCheckpoints', { keyPath: 'id' })
      if (!checkpoints.indexNames.contains('updatedAt')) {
        checkpoints.createIndex('updatedAt', 'updatedAt')
      }
      if (!db.objectStoreNames.contains('snapshotBackups')) {
        db.createObjectStore('snapshotBackups', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('references')) {
        db.createObjectStore('references', { keyPath: 'id' })
      }
    },
  }).catch((error: unknown) => {
    // 打开失败后允许界面重试，避免一直复用已拒绝的 Promise。
    dbPromise = null
    throw error
  }))

export const loadSessionSummaries = async (): Promise<SessionSummary[]> =>
  (await (await getDB()).getAll('sessionSummaries')).map(toSessionSummary)

export const loadSession = async (id: string): Promise<Session | undefined> =>
  (await getDB()).get('sessions', id)

/** 会话全文搜索索引一次性读取所有会话；不进入列表状态，避免把消息带进侧边栏缓存。 */
export const loadAllSessions = async (): Promise<Session[]> => (await getDB()).getAll('sessions')

export const saveSession = async (session: Session, files: StoredFile[] = []): Promise<void> => {
  const summary = storedSummary(session)
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        for (const file of files) {
          await tx.objectStore('files').put(file)
        }
        await tx.objectStore('sessions').put(session)
        await tx.objectStore('sessionSummaries').put(summary)
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 未打开的会话也可重命名，只读取该会话，原子更新详情和列表。 */
export const renameSession = async (id: string, title: string): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const sessions = tx.objectStore('sessions')
        const session = await sessions.get(id)
        if (session) {
          session.title = title
          await sessions.put(session)
          await tx.objectStore('sessionSummaries').put(storedSummary(session))
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 删除会话，仅清理已无会话引用的本地原件；远端文件不删。 */
export const deleteSession = async (sessionId: string): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const summaries = tx.objectStore('sessionSummaries')
        const summary = await summaries.get(sessionId)
        await tx.objectStore('sessions').delete(sessionId)
        await summaries.delete(sessionId)
        for (const id of summary?.fileIds ?? []) {
          if ((await summaries.index('fileIds').count(id)) === 0) {
            await tx.objectStore('files').delete(id)
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

const putFiles = async (store: 'files' | 'filesStaging', files: StoredFile[]) => {
  if (!files.length) {
    return
  }
  const tx = (await getDB()).transaction(store, 'readwrite')
  await Promise.all([...files.map((file) => tx.store.put(file)), tx.done])
}

export const loadFile = async (id: string): Promise<Blob | undefined> =>
  (await (await getDB()).get('files', id))?.blob

/** 清空导入暂存：开始导入前清除上次中断（如关闭页面）遗留的数据，导入失败后清除本次写入。 */
export const clearStaging = async (): Promise<void> => {
  const tx = (await getDB()).transaction(['sessionsStaging', 'filesStaging'], 'readwrite')
  await Promise.all([
    tx.objectStore('sessionsStaging').clear(),
    tx.objectStore('filesStaging').clear(),
    tx.done,
  ])
}

export const addStagingSessions = async (sessions: Session[]): Promise<void> => {
  if (!sessions.length) {
    return
  }
  const tx = (await getDB()).transaction('sessionsStaging', 'readwrite')
  await Promise.all([...sessions.map((session) => tx.store.add(session)), tx.done])
}

export const saveStagingFiles = (files: StoredFile[]): Promise<void> =>
  putFiles('filesStaging', files)

/** 回填 MIME，保留归档中的 isImage 标识。 */
export const updateStagingFileTypes = async (
  types: ReadonlyMap<string, string>,
  sessionIds: ReadonlySet<string>
): Promise<void> => {
  if (sessionIds.size === 0) {
    return
  }
  const tx = (await getDB()).transaction('sessionsStaging', 'readwrite')
  await Promise.all([
    (async () => {
      try {
        for (const id of sessionIds) {
          const session = await tx.store.get(id)
          if (!session) {
            continue
          }
          let changed = false
          for (const message of session.messages) {
            if (message.role !== 'user') {
              continue
            }
            for (const file of message.files) {
              const type = types.get(file.id) ?? ''
              if (file.mimeType !== type) {
                file.mimeType = type
                changed = true
              }
            }
          }
          if (changed) {
            await tx.store.put(session)
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/**
 * 导入完成后用暂存替换正式数据：同一事务中替换会话、摘要和原件，并清空暂存。
 * 逐条游标复制，同一时间只读取一条记录；事务失败时整体回滚，正式数据不变。
 */
export const commitStaging = async (): Promise<SessionSummary[]> => {
  const summaries: SessionSummary[] = []
  const tx = (await getDB()).transaction(
    ['sessions', 'sessionSummaries', 'files', 'sessionsStaging', 'filesStaging', 'agentCheckpoints'],
    'readwrite'
  )
  const move = async (from: 'sessionsStaging' | 'filesStaging', to: 'sessions' | 'files') => {
    try {
      const target = tx.objectStore(to)
      await target.clear()
      if (to === 'sessions') {
        await tx.objectStore('sessionSummaries').clear()
        await tx.objectStore('agentCheckpoints').clear()
      }
      for (
        let cursor = await tx.objectStore(from).openCursor();
        cursor;
        cursor = await cursor.continue()
      ) {
        await target.put(cursor.value)
        if (to === 'sessions') {
          const summary = storedSummary(cursor.value as Session)
          await tx.objectStore('sessionSummaries').put(summary)
          summaries.push(toSessionSummary(summary))
        }
      }
      await tx.objectStore(from).clear()
    } catch (error) {
      // 同步抛出的错误不会让事务自动回滚，需显式中止，避免只提交清空和部分移入。
      abortTransaction(tx)
      throw error
    }
  }
  await Promise.all([move('sessionsStaging', 'sessions'), move('filesStaging', 'files'), tx.done])
  // 直接返回本次提交的列表，调用方无需在替换成功后再发起可能失败的读取。
  return summaries
}

/**
 * 全量快照恢复会话/项目/记忆：单个事务原子替换三张表。
 * 刻意不触碰 files 表，保留本机已有图片/附件二进制 Blob；失败时事务整体回滚，原数据不变。
 */
export const replaceSessionsProjectsMemories = async (
  sessions: Session[],
  projects: Project[],
  memories: MemoryEntry[]
): Promise<SessionSummary[]> => {
  const summaries: SessionSummary[] = []
  const tx = (await getDB()).transaction(
    ['sessions', 'sessionSummaries', 'projects', 'memories', 'agentCheckpoints'],
    'readwrite'
  )
  await Promise.all([
    (async () => {
      try {
        const sessionsStore = tx.objectStore('sessions')
        const summariesStore = tx.objectStore('sessionSummaries')
        const projectsStore = tx.objectStore('projects')
        const memoriesStore = tx.objectStore('memories')
        await Promise.all([
          sessionsStore.clear(),
          summariesStore.clear(),
          projectsStore.clear(),
          memoriesStore.clear(),
          tx.objectStore('agentCheckpoints').clear(),
        ])
        const seenSessionIds = new Set<string>()
        for (const session of sessions) {
          if (seenSessionIds.has(session.id)) {
            continue
          }
          seenSessionIds.add(session.id)
          await sessionsStore.put(session)
          const summary = storedSummary(session)
          await summariesStore.put(summary)
          summaries.push(toSessionSummary(summary))
        }
        for (const project of projects) {
          await projectsStore.put(project)
        }
        for (const memory of memories) {
          await memoriesStore.put(memory)
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
  return summaries
}

export const savePreRestoreSnapshotJson = async (json: string): Promise<void> => {
  const record: StoredSnapshotBackup = { id: 'latest', createdAt: Date.now(), json }
  await (await getDB()).put('snapshotBackups', record)
}

export const loadPreRestoreSnapshotJson = async (): Promise<string | undefined> =>
  (await (await getDB()).get('snapshotBackups', 'latest'))?.json

export const loadProjects = async (): Promise<Project[]> =>
  (await (await getDB()).getAll('projects')).sort((a, b) => b.updatedAt - a.updatedAt)

export const saveProject = async (project: Project): Promise<void> => {
  await (await getDB()).put('projects', project)
}

export const deleteProjectRecord = async (id: string): Promise<void> => {
  await (await getDB()).delete('projects', id)
}

export const listMemories = async (): Promise<MemoryEntry[]> =>
  (await (await getDB()).getAll('memories')).sort((a, b) => b.updatedAt - a.updatedAt)

export const getMemory = async (id: string): Promise<MemoryEntry | undefined> =>
  (await getDB()).get('memories', id)

export const putMemory = async (memory: MemoryEntry): Promise<void> => {
  await (await getDB()).put('memories', memory)
}

export const deleteMemoryRecord = async (id: string): Promise<void> => {
  await (await getDB()).delete('memories', id)
}

export const clearMemoryRecords = async (): Promise<void> => {
  await (await getDB()).clear('memories')
}

export const listReferenceRecords = async (): Promise<ReferenceEntry[]> =>
  (await (await getDB()).getAll('references')).sort((a, b) => b.addedAt - a.addedAt)

export const putReferenceRecord = async (entry: ReferenceEntry): Promise<void> => {
  await (await getDB()).put('references', entry)
}

export const deleteReferenceRecord = async (id: string): Promise<void> => {
  await (await getDB()).delete('references', id)
}

export const saveAgentCheckpointRecord = async (record: StoredAgentCheckpoint): Promise<void> => {
  const tx = (await getDB()).transaction('agentCheckpoints', 'readwrite')
  try {
    const store = tx.objectStore('agentCheckpoints')
    await store.put(record)
    const all = await store.getAll()
    for (const id of selectCheckpointIdsToPrune(all, Date.now())) {
      if (id !== record.id) {
        await store.delete(id)
      }
    }
  } catch (error) {
    abortTransaction(tx)
    throw error
  }
  await tx.done
}

export const loadAgentCheckpointRecord = async (
  id: string
): Promise<StoredAgentCheckpoint | undefined> => {
  const db = await getDB()
  const value: unknown = await db.get('agentCheckpoints', id)
  if (value === undefined) {
    return undefined
  }
  if (!isStoredAgentCheckpoint(value) || selectCheckpointIdsToPrune([value], Date.now()).length > 0) {
    await db.delete('agentCheckpoints', id)
    return undefined
  }
  return value
}

export const deleteAgentCheckpointRecord = async (id: string): Promise<void> => {
  await (await getDB()).delete('agentCheckpoints', id)
}

/** 本地存储失败不打断对话，只在控制台留痕 */
export const reportStorageError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[storage] ${action} failed`, error)
}
