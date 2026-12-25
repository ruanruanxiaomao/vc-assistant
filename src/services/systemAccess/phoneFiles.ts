import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSettings } from '../settings.js'
import type { ImportedPhoneFile, PhoneFolder, PhoneScanResult } from './types.js'

type ScanOptions = {
  maxDepth?: number
  maxEntries?: number
  timeoutMs?: number
}

type FileAccessPlugin = {
  chooseFolder(): Promise<
    | { cancelled: true }
    | {
        cancelled: false
        folder: PhoneFolder
      }
  >
  getFolderStatus(): Promise<{ selected: boolean; folder: PhoneFolder | null }>
  revokeFolder(): Promise<{ revoked: boolean }>
  scanFolder(options?: ScanOptions): Promise<PhoneScanResult>
  importPhoneFile(options: { uri: string }): Promise<ImportedPhoneFile>
  importPhonePath(options: { path: string }): Promise<ImportedPhoneFile>
  pickDocumentFile(options: {
    mimeTypes: string[]
  }): Promise<
    { cancelled: true } | { cancelled: false; filename: string; size: number; base64: string }
  >
  getAllFilesStatus(): Promise<{ granted: boolean }>
  requestAllFilesAccess(): Promise<{ granted: boolean }>
  analyzePhoneStorage(options?: {
    maxEntries?: number
    timeoutMs?: number
  }): Promise<PhoneStorageOverview>
  listPhonePath(options: { path: string }): Promise<PhoneListResult>
  readPhoneText(options: { path: string; offset?: number }): Promise<PhoneReadResult>
  writePhoneText(options: {
    path: string
    content: string
    overwrite?: boolean
  }): Promise<PhoneWriteResult>
  movePhonePath(options: { from: string; to: string }): Promise<{ from: string; to: string }>
  copyPhonePath(options: { from: string; to: string }): Promise<PhoneCopyResult>
  zipPhonePath(options: {
    from?: string
    sources?: string[]
    to: string
    password?: string
    level?: number
    opId?: string
  }): Promise<PhoneZipResult>
  unzipPhonePath(options: {
    from: string
    to: string
    password?: string
    charset?: string
    entries?: string[]
    smartFolder?: boolean
    opId?: string
  }): Promise<PhoneUnzipResult>
  listPhoneArchive(options: {
    path: string
    password?: string
    charset?: string
    maxEntries?: number
  }): Promise<PhoneArchiveListResult>
  deletePhonePath(options: { path: string }): Promise<PhoneDeleteResult>
  mkdirPhone(options: { path: string }): Promise<{ path: string }>
  inspectPhonePath(options: { path: string }): Promise<PhoneInspectResult>
  restorePhonePath(options: {
    trashPath: string
    toPath: string
    overwrite?: boolean
  }): Promise<{ path: string }>
  purgePhoneTrash(options: { trashPath: string }): Promise<{ purged: boolean }>
  searchPhonePath(options: {
    path: string
    query: string
    content?: boolean
  }): Promise<PhoneSearchResult>
}

export type PhoneDeleteResult = {
  path: string
  deleted: boolean
  trashed?: boolean
  trashPath?: string
  fileCount?: number
  totalBytes?: number
  sensitiveCount?: number
  sensitiveFiles?: string[]
}

export type PhoneCopyResult = {
  from: string
  to: string
  isDirectory: boolean
  fileCount: number
  totalBytes: number
}

export type PhoneZipResult = {
  from: string
  to: string
  isDirectory: boolean
  entryCount: number
  totalBytes: number
  archiveBytes: number
  opId?: string
}

export type PhoneUnzipResult = {
  from: string
  to: string
  entryCount: number
  totalBytes: number
  opId?: string
}

export type PhoneArchiveListResult = {
  path: string
  encrypted: boolean
  totalEntries: number
  returnedEntries: number
  truncated: boolean
  archiveBytes: number
  uncompressedBytes: number
  entries: Array<{
    path: string
    size: number
    compressedSize: number
    isDirectory: boolean
    encrypted: boolean
  }>
}

export type PhoneWriteResult = {
  path: string
  size: number
  backedUp?: boolean
  backupPath?: string
}

export type PhoneInspectResult = {
  path: string
  isDirectory: boolean
  fileCount: number
  totalBytes: number
  sensitiveCount: number
  sensitiveFiles: string[]
  truncated: boolean
}

export type PhoneSearchHit = {
  path: string
  name: string
  isDirectory: boolean
  size: number
  snippet?: string
}

export type PhoneSearchResult = {
  path: string
  query: string
  results: PhoneSearchHit[]
  visited: number
  truncated: boolean
}

export type PhonePathEntry = {
  name: string
  path: string
  relativePath: string
  isDirectory: boolean
  size: number
  modifiedAt: number
  mimeType: string
}

export type PhoneStorageOverview = {
  totalBytes: number
  fileCount: number
  entries: number
  truncated: boolean
  sensitiveCount: number
  topFolders: Array<{
    name: string
    path: string
    totalBytes: number
    fileCount: number
  }>
  largeFiles: Array<{
    path: string
    name: string
    size: number
    modifiedAt: number
    mimeType: string
  }>
}

export type PhoneListResult = {
  path: string
  entries: PhonePathEntry[]
  truncated: boolean
}

export type PhoneReadResult = {
  path: string
  content: string
  size: number
  offset: number
  nextOffset: number
  hasMore: boolean
  truncated: boolean
  /** 本块实际解码编码（UTF-8/GB18030/UTF-16LE/UTF-16BE），由原生自动检测。 */
  encoding?: string
}

const FileAccess = registerPlugin<FileAccessPlugin>('FileAccess')
const AgentTools = registerPlugin<{
  deleteFile(options: { path: string }): Promise<unknown>
}>('AgentTools')

export const phoneFilesAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('FileAccess')

const requirePlugin = () => {
  if (!phoneFilesAvailable()) {
    throw new Error('手机文件夹扫描仅在 Android App 中可用')
  }
}

const requireAuthorization = () => {
  requirePlugin()
  const settings = useSettings.getState()
  if (!settings.systemAccessEnabled || !settings.systemPhoneFilesEnabled) {
    throw new Error('请先开启设备访问和手机文件夹权限')
  }
}

export const choosePhoneFolder = async () => {
  requireAuthorization()
  return FileAccess.chooseFolder()
}

/**
 * 系统文件选择器选一个文件并读成 File（安卓 WebView 的 input[type=file] 在部分
 * ROM 上不弹选择器时由调用方改走这里）。用户取消返回 null。
 */
export const pickDocumentFileAsFile = async (mimeTypes: string[]): Promise<File | null> => {
  requirePlugin()
  const picked = await FileAccess.pickDocumentFile({ mimeTypes })
  if (picked.cancelled) {
    return null
  }
  const binary = atob(picked.base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new File([bytes], picked.filename || 'selected.zip', {
    type: 'application/zip',
  })
}

export const getPhoneFolderStatus = async () => {
  requireAuthorization()
  return FileAccess.getFolderStatus()
}

export const revokePhoneFolder = async () => {
  requirePlugin()
  return FileAccess.revokeFolder()
}

export const scanPhoneFiles = async (options?: ScanOptions) => {
  requireAuthorization()
  return FileAccess.scanFolder(options)
}

export const importPhoneFile = async (uri: string) => {
  requireAuthorization()
  if (!uri.startsWith('content://') || uri.length > 4096) {
    throw new Error('手机文件 URI 无效')
  }
  return FileAccess.importPhoneFile({ uri })
}

/**
 * 把共享存储中的文件复制到工作区 phone-files/，供 read_phone_document 提取文字。
 * 与 SAF 导入共用同一个工作区副本目录，调用方需先确认（写工作区）。
 */
export const importPhonePath = (path: string): Promise<ImportedPhoneFile> =>
  callPhone(() => FileAccess.importPhonePath({ path }))

/** 清空工作区 phone-files/ 中的应用内副本；手机原文件和文件夹授权保持不变。 */
export const clearImportedPhoneFiles = async () => {
  if (!Capacitor.isPluginAvailable('AgentTools')) {
    throw new Error('清理手机导入文件仅在 Android App 中可用')
  }
  await AgentTools.deleteFile({ path: 'phone-files' })
}

/** 用户在工作区删除单个手机导入文件或子目录时调用。 */
export const deleteImportedPhoneFile = async (path: string) => {
  if (!path.startsWith('phone-files/')) {
    throw new Error('不是手机导入目录中的文件')
  }
  if (!Capacitor.isPluginAvailable('AgentTools')) {
    throw new Error('删除手机导入文件仅在 Android App 中可用')
  }
  await AgentTools.deleteFile({ path })
}

// ---- 所有文件访问（MANAGE_EXTERNAL_STORAGE）：共享存储内直通读写，授权状态需用户单独在系统设置中授予 ----

const NOT_GRANTED_HINT =
  '尚未授予所有文件访问权限，请到设置 → 设备与权限 → 手机文件夹中授权后再试。'

const mapAllFilesError = (error: unknown): never => {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('ALL_FILES_ACCESS_NOT_GRANTED')) {
    throw new Error(NOT_GRANTED_HINT)
  }
  throw error instanceof Error ? error : new Error(message)
}

/** 所有直通存储调用共用：先查应用内授权，再把“未授予所有文件访问”映射为可操作提示。 */
const callPhone = async <T>(call: () => Promise<T>): Promise<T> => {
  requireAuthorization()
  try {
    return await call()
  } catch (error) {
    return mapAllFilesError(error)
  }
}

export const getAllFilesStatus = async (): Promise<boolean> => {
  requirePlugin()
  const result = await FileAccess.getAllFilesStatus()
  return result.granted
}

/** 打开系统设置页让用户授予所有文件访问；返回时重新查询状态（不在应用内假装已授权）。 */
export const requestAllFilesAccess = async (): Promise<boolean> => {
  requirePlugin()
  const result = await FileAccess.requestAllFilesAccess()
  return result.granted
}

export const listPhonePath = (path: string): Promise<PhoneListResult> =>
  callPhone(() => FileAccess.listPhonePath({ path }))

export const analyzePhoneStorage = (
  options: { maxEntries?: number; timeoutMs?: number } = {}
): Promise<PhoneStorageOverview> =>
  callPhone(() => FileAccess.analyzePhoneStorage(options))

export const readPhoneText = (path: string, offset = 0): Promise<PhoneReadResult> =>
  callPhone(() => FileAccess.readPhoneText({ path, offset }))

export const writePhoneText = (
  path: string,
  content: string,
  overwrite = false
): Promise<PhoneWriteResult> =>
  callPhone(() => FileAccess.writePhoneText({ path, content, overwrite }))

export const movePhonePath = (from: string, to: string): Promise<{ from: string; to: string }> =>
  callPhone(() => FileAccess.movePhonePath({ from, to }))

export const copyPhonePath = (from: string, to: string): Promise<PhoneCopyResult> =>
  callPhone(() => FileAccess.copyPhonePath({ from, to }))

export const zipPhonePath = (
  from: string,
  to: string,
  options?: { sources?: string[]; password?: string; level?: number; opId?: string }
): Promise<PhoneZipResult> =>
  callPhone(() =>
    FileAccess.zipPhonePath({
      from: from || undefined,
      sources: options?.sources?.length ? options.sources : undefined,
      to,
      password: options?.password || undefined,
      level: options?.level,
      opId: options?.opId,
    })
  )

export const unzipPhonePath = (
  from: string,
  to: string,
  options?: {
    password?: string
    charset?: string
    entries?: string[]
    smartFolder?: boolean
    opId?: string
  }
): Promise<PhoneUnzipResult> =>
  callPhone(() =>
    FileAccess.unzipPhonePath({
      from,
      to,
      password: options?.password || undefined,
      charset: options?.charset || undefined,
      entries: options?.entries?.length ? options.entries : undefined,
      smartFolder: options?.smartFolder,
      opId: options?.opId,
    })
  )

export const listPhoneArchive = (
  path: string,
  options?: { password?: string; charset?: string; maxEntries?: number }
): Promise<PhoneArchiveListResult> =>
  callPhone(() =>
    FileAccess.listPhoneArchive({
      path,
      password: options?.password || undefined,
      charset: options?.charset || undefined,
      maxEntries: options?.maxEntries,
    })
  )

export const deletePhonePath = (path: string): Promise<PhoneDeleteResult> =>
  callPhone(() => FileAccess.deletePhonePath({ path }))

export const mkdirPhonePath = (path: string): Promise<{ path: string }> =>
  callPhone(() => FileAccess.mkdirPhone({ path }))

/** 删除前的只读巡检：统计文件数/总大小，并列出命中的敏感文件名（不拦截，只供确认提示）。 */
export const inspectPhonePath = (path: string): Promise<PhoneInspectResult> =>
  callPhone(() => FileAccess.inspectPhonePath({ path }))

/** 从回收站恢复到共享存储路径（undo 与设置页恢复共用）；overwrite 时先把现目标移到回收站。 */
export const restorePhonePath = (
  trashPath: string,
  toPath: string,
  overwrite = false
): Promise<{ path: string }> =>
  callPhone(() => FileAccess.restorePhonePath({ trashPath, toPath, overwrite }))

/** 永久清理一条回收站/备份条目（设置页操作日志与测试清理共用）。 */
export const purgePhoneTrash = (trashPath: string): Promise<{ purged: boolean }> =>
  callPhone(() => FileAccess.purgePhoneTrash({ trashPath }))

/** 在共享存储内按文件名搜索（可选正文内容搜索）；只读，授权与列目录相同。 */
export const searchPhonePath = (
  path: string,
  query: string,
  includeContent = false
): Promise<PhoneSearchResult> =>
  callPhone(() => FileAccess.searchPhonePath({ path, query, content: includeContent }))
