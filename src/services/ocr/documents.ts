import { Capacitor, registerPlugin } from '@capacitor/core'

type WorkspacePlugin = {
  listFiles(options: { path: string }): Promise<{
    entries: Array<{ name: string; type: 'file' | 'directory' }>
  }>
  writeFile(options: { path: string; content: string }): Promise<{ path: string; size: number }>
}

const Workspace = registerPlugin<WorkspacePlugin>('AgentTools')

const requireWorkspace = () => {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('AgentTools')) {
    throw new Error('保存识别文档需要 Android App 中的 AgentTools 插件。')
  }
}

const pad = (value: number) => String(value).padStart(2, '0')

export const ocrDocumentFolder = (date = new Date()) =>
  `documents/${date.getFullYear()}/${pad(date.getMonth() + 1)}`

export const sanitizeOcrTitle = (title: string, fallback = '未命名扫描') => {
  const safe = title
    .split('')
    .map((character) => (character.charCodeAt(0) < 32 ? ' ' : character))
    .join('')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 80)
    .trim()
  return safe || fallback
}

export const suggestOcrTitle = (filename: string, date = new Date()) => {
  const withoutExtension = filename.replace(/\.[^.]+$/, '')
  const fallback = `扫描文档 ${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`
  return sanitizeOcrTitle(withoutExtension, fallback)
}

const existingNames = async (folder: string) => {
  try {
    const result = await Workspace.listFiles({ path: folder })
    return new Set(
      result.entries.filter((entry) => entry.type === 'file').map((entry) => entry.name)
    )
  } catch (error) {
    if (error instanceof Error && error.message.includes('Directory does not exist')) {
      return new Set<string>()
    }
    throw error
  }
}

export type SavedOcrDocument = {
  path: string
  size: number
  savedAt: string
}

/** Saves only edited OCR text as Markdown. Existing documents are never overwritten. */
export const saveOcrDocument = async (
  title: string,
  text: string,
  date = new Date()
): Promise<SavedOcrDocument> => {
  requireWorkspace()
  const safeTitle = sanitizeOcrTitle(title)
  if (!text.trim()) {
    throw new Error('识别文本为空，无法保存。')
  }
  if (text.length > 1_000_000) {
    throw new Error('识别文本超过 100 万字符，无法保存。')
  }

  const folder = ocrDocumentFolder(date)
  const names = await existingNames(folder)
  let filename = `${safeTitle}.md`
  let suffix = 2
  while (names.has(filename)) {
    filename = `${safeTitle} (${suffix}).md`
    suffix += 1
  }

  const normalizedText = text.replace(/\r\n?/g, '\n').trimEnd()
  const content = `# ${safeTitle}\n\n${normalizedText}\n`
  const result = await Workspace.writeFile({ path: `${folder}/${filename}`, content })
  return { ...result, savedAt: date.toISOString() }
}
