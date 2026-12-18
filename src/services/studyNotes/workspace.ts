import { Capacitor, registerPlugin } from '@capacitor/core'
import { isSkillWorkspacePathAllowed } from '../skills/skills.js'
import { useSettings } from '../settings.js'
import type {
  StudyNotesFileEntry,
  StudyNotesOpenResult,
  StudyNotesReadResult,
  StudyNotesWorkspace,
} from './types.js'

type AgentToolsPlugin = {
  listFiles(options: { path: string }): Promise<{ entries: StudyNotesFileEntry[] }>
  readFile(options: { path: string }): Promise<StudyNotesReadResult>
  openFile(options: { path: string }): Promise<StudyNotesOpenResult>
}

const AgentTools = registerPlugin<AgentToolsPlugin>('AgentTools')
const unavailableMessage = '本地资料检索仅在 Android App 中可用'
const privateRoots = new Set(['system-files', 'phone-files'])

const requireAgentTools = () => {
  if (!Capacitor.isPluginAvailable('AgentTools')) {
    throw new Error(unavailableMessage)
  }
}

export const studyNotesWorkspace: StudyNotesWorkspace = {
  isAvailable: () => Capacitor.isPluginAvailable('AgentTools'),
  listFiles: async (options) => {
    requireAgentTools()
    const result = await AgentTools.listFiles(options)
    const allowed = await Promise.all(
      result.entries.map((entry) => isAllowedStudyNotesPath(entry.path))
    )
    return {
      ...result,
      entries: result.entries.filter((_, index) => allowed[index]),
    }
  },
  readFile: async (options) => {
    requireAgentTools()
    if (!(await isAllowedStudyNotesPath(options.path))) {
      throw new Error('该路径不能通过资料索引读取')
    }
    return AgentTools.readFile(options)
  },
  openFile: async (options) => {
    requireAgentTools()
    if (!(await isAllowedStudyNotesPath(options.path))) {
      throw new Error('该路径不能通过资料索引打开')
    }
    return AgentTools.openFile(options)
  },
}

/** 插件返回的路径也按不可信输入处理，拒绝绝对路径和目录穿越。 */
export const normalizeStudyNotesWorkspacePath = (path: string) => {
  let normalized = path.replace(/\\/g, '/')
  while (normalized.startsWith('./')) {
    normalized = normalized.slice(2)
  }
  const segments = normalized.split('/')
  if (
    !normalized ||
    normalized.includes('\0') ||
    normalized.startsWith('/') ||
    /^[a-z]:/i.test(normalized) ||
    segments.some((segment) => segment === '..' || segment === '.')
  ) {
    throw new Error('资料路径越界')
  }
  return normalized
}

const isPrivatePath = (path: string) => {
  try {
    const root = normalizeStudyNotesWorkspacePath(path).split('/')[0]?.toLowerCase() ?? ''
    return privateRoots.has(root)
  } catch {
    return false
  }
}

/** 资料检索排除私有授权/手机导入目录、整个技能目录（含停用技能源）与停用技能源路径。 */
const isAllowedStudyNotesPath = async (path: string) => {
  if (isPrivatePath(path)) {
    return false
  }
  try {
    const root = normalizeStudyNotesWorkspacePath(path).split('/')[0]?.toLowerCase() ?? ''
    if (root === 'skills') {
      return false
    }
    return await isSkillWorkspacePathAllowed(path, useSettings.getState().skillsEnabled)
  } catch {
    return false
  }
}

export const isStudyNoteFile = (path: string) => /\.(?:txt|md)$/i.test(path)
