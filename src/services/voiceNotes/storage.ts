import { Capacitor } from '@capacitor/core'
import {
  deleteWorkspaceFile,
  listWorkspaceFiles,
  openWorkspaceFile,
  readWorkspaceFile,
  writeWorkspaceFile,
  type FileEntry,
} from '../agent/tools.js'
import { normalizeWorkspacePath } from '../workspacePath.js'

export const VOICE_NOTES_DIRECTORY = 'captures/voice'
/** 与 AgentTools 原生 readFile 的 UTF-8 读取上限保持一致。 */
export const MAX_VOICE_NOTE_BYTES = 512 * 1024

export type VoiceNoteEntry = FileEntry & {
  type: 'file'
}

export type VoiceNoteDocument = {
  path: string
  content: string
  size: number
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0')

/** 使用设备本地时间生成文件名；毫秒避免同一秒内连续保存时覆盖。 */
export const createVoiceNotePath = (date = new Date()) => {
  const timestamp = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
  const time = [pad(date.getHours()), pad(date.getMinutes()), pad(date.getSeconds())].join('-')
  return `${VOICE_NOTES_DIRECTORY}/${timestamp}_${time}-${pad(date.getMilliseconds(), 3)}.md`
}

export const voiceNotesStorageAvailable = () => Capacitor.isPluginAvailable('AgentTools')

const hasControlCharacters = (value: string) =>
  Array.from(value).some((character) => character.charCodeAt(0) < 32)

const normalizeNotePath = (path: string) => {
  const normalized = normalizeWorkspacePath(path)
  const prefix = `${VOICE_NOTES_DIRECTORY}/`
  const name = normalized.startsWith(prefix) ? normalized.slice(prefix.length) : ''
  // 速记模块只操作该目录下一级的 Markdown 文件，不递归进入其他工作区内容。
  if (
    !name ||
    name.includes('/') ||
    name.includes('\\') ||
    hasControlCharacters(name) ||
    !/\.md$/i.test(name)
  ) {
    throw new Error('不是有效的语音速记路径')
  }
  return normalized
}

const isVoiceNoteEntry = (entry: FileEntry): entry is VoiceNoteEntry => {
  if (entry.type !== 'file') {
    return false
  }
  try {
    return normalizeNotePath(entry.path) === normalizeWorkspacePath(entry.path)
  } catch {
    return false
  }
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))

const prepareContent = (text: string) => {
  if (!text.trim()) {
    throw new Error('速记内容不能为空')
  }
  const content = text.replace(/\r\n/g, '\n')
  if (new TextEncoder().encode(content).byteLength > MAX_VOICE_NOTE_BYTES) {
    throw new Error('速记内容不能超过 512 KB')
  }
  return content
}

export const listVoiceNotes = async (): Promise<VoiceNoteEntry[]> => {
  try {
    const result = await listWorkspaceFiles(VOICE_NOTES_DIRECTORY)
    return result.entries
      .filter(isVoiceNoteEntry)
      .sort((a, b) => b.modifiedAt - a.modifiedAt || b.name.localeCompare(a.name))
  } catch (error) {
    // 第一次保存前目录尚不存在，按空列表展示。
    if (/Directory does not exist/i.test(errorMessage(error))) {
      return []
    }
    throw error
  }
}

export const saveVoiceNote = async (text: string, now = new Date()) => {
  const path = createVoiceNotePath(now)
  const result = await writeWorkspaceFile(path, prepareContent(text))
  return normalizeNotePath(result.path)
}

export const readVoiceNote = async (path: string): Promise<VoiceNoteDocument> => {
  const normalized = normalizeNotePath(path)
  const result = await readWorkspaceFile(normalized)
  if (result.truncated) {
    throw new Error('速记超过 512 KB，无法完整读取')
  }
  return {
    path: normalizeNotePath(result.path),
    content: result.content,
    size: result.size,
  }
}

export const openVoiceNote = async (path: string) => {
  const result = await openWorkspaceFile(normalizeNotePath(path))
  return result.opened
}

export const deleteVoiceNote = async (path: string) => {
  const result = await deleteWorkspaceFile(normalizeNotePath(path))
  return result.deleted
}
