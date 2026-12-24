import { Capacitor } from '@capacitor/core'
import { formatDate } from '../../utils/format.js'
import { enqueueHistoryBackup } from '../chat/backup.js'
import * as db from '../chat/db.js'
import { replaceFullSnapshotData } from '../chat/store.js'
import { useSettings, saveRestoredSettings } from '../settings.js'
import { getFlashcardsSnapshot, replaceFlashcardsSnapshot } from '../flashcards/store.js'
import { usePlanner, replacePlannerSnapshot } from '../planner/store.js'
import { useProjects } from '../projects/projects.js'
import { listInstalledSkills, createSkill, setSkillEnabled } from '../skills/skills.js'
import {
  FULL_SNAPSHOT_SCHEMA_VERSION,
  MAX_FULL_SNAPSHOT_BYTES,
  mergeSettingsPreservingSecrets,
  stripSettingsSecrets,
  validateFullSnapshot,
  type CustomSkillSnapshot,
  type FullSnapshotFile,
} from './fullSnapshot.js'

export {
  MAX_FULL_SNAPSHOT_BYTES,
  mergeSettingsPreservingSecrets,
  stripSettingsSecrets,
  summarizeFullSnapshot,
  validateFullSnapshot,
} from './fullSnapshot.js'
export type { FullSnapshotFile, FullSnapshotSummary } from './fullSnapshot.js'

const APP_VERSION = '0.1.0'
const MEMORY_EVENT = 'memory-updated'

const collectCustomSkills = async (): Promise<CustomSkillSnapshot[]> => {
  if (!Capacitor.isPluginAvailable('AgentTools')) {
    return []
  }
  const skills = await listInstalledSkills(true)
  return skills
    .filter((skill) => skill.source !== 'builtin')
    .map((skill) => ({
      name: skill.name,
      description: skill.description,
      instructions: skill.instructions,
      source: skill.source as CustomSkillSnapshot['source'],
      enabled: skill.enabled,
    }))
}

/** 读取当前全部数据构建 vc-backup-v1 快照（导出的外部文件默认不含密钥与附件二进制）。 */
export const buildFullSnapshot = async (includeSecrets = false): Promise<FullSnapshotFile> => {
  const plannerState = usePlanner.getState()
  const settings = useSettings.getState()
  return {
    schemaVersion: FULL_SNAPSHOT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    payload: {
      settingsWithoutSecrets: includeSecrets
        ? (JSON.parse(JSON.stringify(settings)) as Record<string, unknown>)
        : stripSettingsSecrets(settings),
      projects: await db.loadProjects(),
      sessions: await db.loadAllSessions(),
      memories: await db.listMemories(),
      flashcards: getFlashcardsSnapshot(),
      planner: {
        version: 1,
        plans: plannerState.plans,
        reviews: plannerState.reviews,
        activePlanId: plannerState.activePlanId,
      },
      customSkills: await collectCustomSkills(),
    },
  }
}

/** 导出为 JSON Blob，文件名如 vc-backup-v1-2026-12-24.json。 */
export const exportFullSnapshot = (): Promise<{ name: string; blob: Blob }> =>
  enqueueHistoryBackup(async () => {
    const snapshot = await buildFullSnapshot()
    const name = `vc-backup-v1-${formatDate(new Date())}.json`
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json;charset=utf-8',
    })
    return { name, blob }
  })

export const parseFullSnapshotText = (text: string): FullSnapshotFile => {
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    throw new Error('备份文件不是有效的 JSON 文本')
  }
  return validateFullSnapshot(parsed)
}

/** 仅读取并校验文件，不修改任何本地数据。 */
export const readFullSnapshotFile = async (file: File): Promise<FullSnapshotFile> => {
  if (file.size > MAX_FULL_SNAPSHOT_BYTES) {
    throw new Error('备份文件超过 100 MB 上限，请确认选择的是 vc-assistant 全量快照')
  }
  return parseFullSnapshotText(await file.text())
}

const applyCustomSkills = async (skills: readonly CustomSkillSnapshot[]): Promise<void> => {
  if (!skills.length || !Capacitor.isPluginAvailable('AgentTools')) {
    return
  }
  const existing = new Map(
    (await listInstalledSkills(true)).map((skill) => [skill.name, skill] as const)
  )
  for (const skill of skills) {
    // 内置技能（含考研引擎）由 App 自带版本管理，快照恢复不覆盖内置内容。
    if (existing.get(skill.name)?.source === 'builtin') {
      continue
    }
    await createSkill({
      name: skill.name,
      description: skill.description,
      instructions: skill.instructions,
      source: skill.source,
    })
    if (!skill.enabled) {
      await setSkillEnabled(skill.name, false)
    }
  }
}

const applyLocalStores = async (
  snapshot: FullSnapshotFile,
  restoreStoredSecrets = false
): Promise<void> => {
  const { payload } = snapshot
  const nextSettings = mergeSettingsPreservingSecrets(
    useSettings.getState(),
    payload.settingsWithoutSecrets,
    { restoreStoredSecrets }
  )
  replaceFlashcardsSnapshot(payload.flashcards)
  replacePlannerSnapshot(payload.planner)
  saveRestoredSettings(nextSettings)
  useProjects.setState({
    ready: true,
    projects: [...payload.projects].sort((a, b) => b.updatedAt - a.updatedAt),
  })
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(MEMORY_EVENT))
  }
  await applyCustomSkills(payload.customSkills)
}

const restoreValidatedSnapshot = async (
  snapshot: FullSnapshotFile,
  restoreStoredSecrets = false
): Promise<void> => {
  // 1. 覆盖前先落盘当前完整快照到 IndexedDB（含本机密钥，供撤销时还原已删除的档案）；
  //    预备份写不进去就绝不覆盖现有数据。
  const before = await buildFullSnapshot(true)
  try {
    await db.savePreRestoreSnapshotJson(JSON.stringify(before))
  } catch (error) {
    throw new Error('恢复前自动备份失败，已取消恢复以保护现有数据', { cause: error })
  }

  // 2. 单事务原子替换会话/项目/记忆；随后恢复闪卡、计划表、设置与自定义技能。
  // 若后续步骤失败，补偿回滚 IndexedDB 与本地存储；回滚失败必须显式报出。
  await replaceFullSnapshotData({
    sessions: snapshot.payload.sessions,
    projects: snapshot.payload.projects,
    memories: snapshot.payload.memories,
    applyLocalStores: async () => {
      try {
        await applyLocalStores(snapshot, restoreStoredSecrets)
      } catch (error) {
        try {
          await db.replaceSessionsProjectsMemories(
            before.payload.sessions,
            before.payload.projects,
            before.payload.memories
          )
          await applyLocalStores(before, true)
        } catch (rollbackError) {
          throw new Error('恢复失败，且回滚到恢复前状态时再次失败，请使用备份文件重试', {
            cause: rollbackError,
          })
        }
        throw error
      }
    },
  })
}

export const hasPreRestoreSnapshot = async (): Promise<boolean> => {
  const json = await db.loadPreRestoreSnapshotJson()
  if (!json) {
    return false
  }
  try {
    validateFullSnapshot(JSON.parse(json) as unknown)
    return true
  } catch {
    return false
  }
}

/** 确认后执行全量恢复；调用前界面应先完成 parse/Schema 校验并展示确认弹窗。 */
export const importFullSnapshot = (snapshot: FullSnapshotFile): Promise<void> =>
  enqueueHistoryBackup(async () => {
    const validated = validateFullSnapshot(snapshot)
    await restoreValidatedSnapshot(validated)
  })

/** 撤销最近一次全量恢复：把恢复前自动保存的快照再恢复回来（本次撤销前同样会再备份）。 */
export const undoLastFullSnapshotRestore = (): Promise<void> =>
  enqueueHistoryBackup(async () => {
    const json = await db.loadPreRestoreSnapshotJson()
    if (!json) {
      throw new Error('没有可撤销的恢复记录')
    }
    const snapshot = parseFullSnapshotText(json)
    await restoreValidatedSnapshot(snapshot, true)
  })
