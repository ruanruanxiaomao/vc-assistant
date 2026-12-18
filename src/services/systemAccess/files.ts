import { Capacitor, registerPlugin } from '@capacitor/core'
import {
  documentFormatFromName,
  isBinaryDocumentFormat,
  parseDocumentFile,
} from '../documents/index.js'
import { useSettings } from '../settings.js'
import { decodeUtf8Strict } from '../../utils/decodeUtf8.js'
import type { AuthorizedFile } from './types.js'

const STORAGE_KEY = 'vc-assistant:authorized-system-files'
const ROOT = 'system-files'
const MAX_TEXT_FILE_BYTES = 500 * 1024
const MAX_TEXT_TOTAL_BYTES = 16 * 1024 * 1024
const MAX_DOCUMENT_FILE_BYTES = 25 * 1024 * 1024
const MAX_DOCUMENT_TOTAL_BYTES = 256 * 1024 * 1024
const MAX_FILES = 50
export const MAX_AUTHORIZED_DOCUMENT_BYTES = MAX_DOCUMENT_FILE_BYTES
let memoryCache: AuthorizedFile[] | null = null

type PdfExtraction = {
  path: string
  textPath: string
  size: number
  textSize: number
  pages: number
  characters: number
  mimeType: string
}

type WorkspacePlugin = {
  writeFile(options: { path: string; content: string }): Promise<unknown>
  writeFileBase64(options: {
    path: string
    base64: string
    maxBytes?: number
  }): Promise<{ path: string; size: number; mimeType: string }>
  extractPdfText(options: { path: string }): Promise<PdfExtraction>
  readFile(options: { path: string }): Promise<{
    path: string
    content: string
    size: number
    truncated: boolean
  }>
  deleteFile(options: { path: string }): Promise<unknown>
}

const Workspace = registerPlugin<WorkspacePlugin>('AgentTools')
const textEncoder = new TextEncoder()
const documentKinds = new Set<AuthorizedFile['kind']>([
  'pdf',
  'docx',
  'xlsx',
  'xls',
  'pptx',
  'epub',
])

const requireWorkspace = () => {
  if (!Capacitor.isPluginAvailable('AgentTools')) {
    throw new Error('授权文件仅在 Android App 中可用')
  }
}

const requireFileAuthorization = () => {
  const settings = useSettings.getState()
  if (!settings.systemAccessEnabled || !settings.systemFilesEnabled) {
    throw new Error('用户尚未授权读取文件')
  }
}

const isDocumentKind = (kind: AuthorizedFile['kind']) => documentKinds.has(kind)

const load = (): AuthorizedFile[] => {
  if (memoryCache) {
    return memoryCache
  }
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown
    if (!Array.isArray(parsed)) {
      memoryCache = []
      return memoryCache
    }
    memoryCache = parsed.filter((item): item is AuthorizedFile => {
      if (
        !item ||
        typeof item !== 'object' ||
        typeof item.id !== 'string' ||
        typeof item.name !== 'string' ||
        typeof item.path !== 'string' ||
        typeof item.size !== 'number' ||
        typeof item.importedAt !== 'number' ||
        typeof item.characters !== 'number'
      ) {
        return false
      }
      if (item.kind === undefined || item.kind === 'text') {
        return true
      }
      return (
        isDocumentKind(item.kind) &&
        typeof item.textPath === 'string' &&
        typeof item.textSize === 'number' &&
        item.textSize >= 0 &&
        item.textSize <= 2 * 1024 * 1024 &&
        (item.kind !== 'pdf' ||
          (typeof item.pages === 'number' && item.pages >= 1 && item.pages <= 200))
      )
    })
    return memoryCache
  } catch {
    memoryCache = []
    return memoryCache
  }
}

const save = (files: AuthorizedFile[]) => {
  memoryCache = files
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(files))
  } catch {
    // 存储不可用时仅保留内存中的授权记录。
  }
  window.dispatchEvent(new Event('system-files-updated'))
}

const safeName = (name: string, fallback = 'file.txt') =>
  name
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120) || fallback

const bytesToBase64 = (bytes: Uint8Array) => {
  const chunks: string[] = []
  const chunkSize = 3 * 0x2000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))))
  }
  return chunks.join('')
}

export const listAuthorizedFiles = (): AuthorizedFile[] => load()

export const importAuthorizedFiles = async (
  selected: File[]
): Promise<{ imported: AuthorizedFile[]; skipped: string[] }> => {
  requireWorkspace()
  requireFileAuthorization()
  const imported: AuthorizedFile[] = []
  const skipped: string[] = []
  for (const file of selected) {
    const existing = load()
    if (existing.length >= MAX_FILES) {
      skipped.push(`${file.name}：最多授权 50 个文件`)
      continue
    }
    const format = documentFormatFromName(file.name)
    const document = format !== null && isBinaryDocumentFormat(format)
    const matching = existing.filter((item) =>
      document ? isDocumentKind(item.kind) : !isDocumentKind(item.kind)
    )
    const totalBytes = matching.reduce((total, item) => total + item.size, 0)
    const totalLimit = document ? MAX_DOCUMENT_TOTAL_BYTES : MAX_TEXT_TOTAL_BYTES
    const fileLimit = document ? MAX_DOCUMENT_FILE_BYTES : MAX_TEXT_FILE_BYTES
    if (file.size > fileLimit) {
      skipped.push(`${file.name}：${document ? '文档不能超过 25MB' : '文本文件不能超过 500KB'}`)
      continue
    }
    if (totalBytes + file.size > totalLimit) {
      skipped.push(
        `${file.name}：${document ? '文档总大小不能超过 256MB' : '文本文件总大小不能超过 16MB'}`
      )
      continue
    }
    const id = crypto.randomUUID()
    const directory = `${ROOT}/${id}`
    const fallback = format ? `document.${format}` : 'file.txt'
    const path = `${directory}/${safeName(file.name, fallback)}`
    try {
      if (format === 'pdf') {
        const bytes = new Uint8Array(await file.arrayBuffer())
        await Workspace.writeFileBase64({
          path,
          base64: bytesToBase64(bytes),
          maxBytes: MAX_DOCUMENT_FILE_BYTES,
        })
        const extracted = await Workspace.extractPdfText({ path })
        if (
          extracted.path !== path ||
          extracted.textPath !== `${path}.extracted.txt` ||
          extracted.pages < 1 ||
          extracted.pages > 200 ||
          extracted.textSize > 2 * 1024 * 1024
        ) {
          throw new Error('PDF 提取结果无效')
        }
        imported.push({
          id,
          name: file.name,
          size: file.size,
          mimeType: 'application/pdf',
          path,
          textPath: extracted.textPath,
          importedAt: Date.now(),
          characters: extracted.characters,
          kind: 'pdf',
          pages: extracted.pages,
          textSize: extracted.textSize,
        })
      } else if (format && isBinaryDocumentFormat(format)) {
        const bytes = new Uint8Array(await file.arrayBuffer())
        await Workspace.writeFileBase64({
          path,
          base64: bytesToBase64(bytes),
          maxBytes: MAX_DOCUMENT_FILE_BYTES,
        })
        const parsed = await parseDocumentFile(file, format)
        const textPath = `${path}.extracted.txt`
        await Workspace.writeFile({ path: textPath, content: parsed.text })
        const textSize = textEncoder.encode(parsed.text).byteLength
        if (textSize > 2 * 1024 * 1024) {
          throw new Error('文档提取文本超过 2MB 上限')
        }
        imported.push({
          id,
          name: file.name,
          size: file.size,
          mimeType: file.type || 'application/octet-stream',
          path,
          textPath,
          importedAt: Date.now(),
          characters: parsed.characters,
          kind: format as AuthorizedFile['kind'],
          pages: parsed.pages,
          slides: parsed.slides,
          sheets: parsed.sheets,
          chapters: parsed.chapters,
          textSize,
        })
      } else {
        const text = decodeUtf8Strict(new Uint8Array(await file.arrayBuffer()))
        if (text === null) {
          skipped.push(`${file.name}：不是 UTF-8 文本`)
          continue
        }
        await Workspace.writeFile({ path, content: text })
        imported.push({
          id,
          name: file.name,
          size: file.size,
          mimeType: file.type,
          path,
          importedAt: Date.now(),
          characters: text.length,
        })
      }
      const record = imported.at(-1)
      if (record) {
        save([...existing, record])
      }
    } catch (error) {
      try {
        await Workspace.deleteFile({ path: directory })
      } catch {
        // 原始写入或提取失败时尽力清理不完整授权目录。
      }
      skipped.push(`${file.name}：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return { imported, skipped }
}

const validId = (id: string) => /^[a-f0-9-]{36}$/i.test(id)

export const readAuthorizedFile = async (id: string) => {
  requireWorkspace()
  requireFileAuthorization()
  if (!validId(id)) {
    throw new Error('授权文件 ID 无效')
  }
  const file = load().find((item) => item.id === id)
  if (!file) {
    throw new Error(`授权文件不存在：${id}`)
  }
  const format = documentFormatFromName(file.name)
  const fallback = format ? `document.${format}` : 'file.txt'
  const expectedPath = `${ROOT}/${file.id}/${safeName(file.name, fallback)}`
  if (file.path !== expectedPath) {
    throw new Error('授权文件记录无效')
  }
  if (isDocumentKind(file.kind)) {
    if (!file.textPath || file.textPath !== `${expectedPath}.extracted.txt`) {
      throw new Error('文档提取文本记录无效')
    }
  }
  const readPath = isDocumentKind(file.kind) ? file.textPath : expectedPath
  if (!readPath) {
    throw new Error('授权文件记录无效')
  }
  const result = await Workspace.readFile({ path: readPath })
  if (result.truncated) {
    throw new Error('授权文件超过读取上限')
  }
  return { file, content: result.content }
}

export const deleteAuthorizedFile = async (id: string) => {
  if (!validId(id)) {
    throw new Error('授权文件 ID 无效')
  }
  const file = load().find((item) => item.id === id)
  if (!file) {
    return
  }
  await Workspace.deleteFile({ path: `${ROOT}/${id}` })
  save(load().filter((item) => item.id !== id))
}

/** 清空全部授权文件：同时删除私有目录、提取文本和 localStorage 授权记录。 */
export const clearAuthorizedFiles = async () => {
  for (const file of load()) {
    await Workspace.deleteFile({ path: `${ROOT}/${file.id}` }).catch(() => undefined)
  }
  await Workspace.deleteFile({ path: ROOT }).catch(() => undefined)
  save([])
}

/** 用户在工作区删除授权文件目录时调用；只允许删除完整的授权目录，避免记录与文件脱节。 */
export const deleteAuthorizedFileByPath = async (path: string) => {
  const match = /^system-files\/([a-f0-9-]{36})$/i.exec(path)
  if (!match) {
    throw new Error('请删除整个授权文件目录，而不是其中的单个文件')
  }
  await deleteAuthorizedFile(match[1])
}
