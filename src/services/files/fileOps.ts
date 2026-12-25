import type { PluginListenerHandle } from '@capacitor/core'
import {
  AgentTools,
  type ArchiveListResult,
  type ArchiveProgressEvent,
} from '../agent/agentToolsPlugin.js'
import {
  deletePhonePath,
  listPhoneArchive,
  listPhonePath,
  movePhonePath,
  unzipPhonePath,
  zipPhonePath,
} from '../systemAccess/phoneFiles.js'
import { getAllFilesStatus } from '../systemAccess/phoneFiles.js'

export type FileScope = 'workspace' | 'phone'

export type ScopeEntry = {
  name: string
  path: string
  relPath: string
  type: 'file' | 'directory'
  size: number
  modifiedAt: number
}

export type ArchiveCharset = 'auto' | 'utf-8' | 'gb18030'

export type ArchiveProgress = ArchiveProgressEvent

const ARCHIVE_EXT = /\.(tar\.gz|tgz|tar\.xz|zip|7z|tar|gz)$/i

export const isArchiveName = (name: string) => ARCHIVE_EXT.test(name)

export const archiveBaseName = (name: string) => name.replace(ARCHIVE_EXT, '') || name

export const archiveErrorCode = (error: unknown): string | null => {
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string' && code) {
    return code
  }
  const message = error instanceof Error ? error.message : String(error)
  for (const candidate of ['NEED_PASSWORD', 'WRONG_PASSWORD', 'CANCELLED']) {
    if (message.includes(candidate)) {
      return candidate
    }
  }
  if (message.includes('ALL_FILES_ACCESS_NOT_GRANTED')) {
    return 'ALL_FILES_ACCESS_NOT_GRANTED'
  }
  return null
}

export const checkPhoneAccessGranted = async (): Promise<boolean> => {
  try {
    return await getAllFilesStatus()
  } catch {
    return false
  }
}

export const listScopeEntries = async (
  scope: FileScope,
  path: string
): Promise<ScopeEntry[]> => {
  if (scope === 'phone') {
    const result = await listPhonePath(path)
    return result.entries.map((entry) => ({
      name: entry.name,
      path: entry.relativePath,
      relPath: entry.relativePath,
      type: entry.isDirectory ? 'directory' : 'file',
      size: entry.size,
      modifiedAt: entry.modifiedAt,
    }))
  }
  const result = await AgentTools.listFiles({ path })
  return result.entries.map((entry) => ({
    name: entry.name,
    path: entry.path,
    relPath: entry.path,
    type: entry.type,
    size: entry.size,
    modifiedAt: entry.modifiedAt,
  }))
}

export const listScopeArchive = async (
  scope: FileScope,
  path: string,
  options?: { password?: string; charset?: ArchiveCharset; maxEntries?: number }
): Promise<ArchiveListResult> => {
  if (scope === 'phone') {
    return listPhoneArchive(path, options)
  }
  return AgentTools.listArchive({
    path,
    password: options?.password || undefined,
    charset: options?.charset || 'auto',
    maxEntries: options?.maxEntries,
  })
}

export const zipScopeFiles = async (
  scope: FileScope,
  sources: string[],
  destZip: string,
  options?: { password?: string; level?: number; opId?: string }
): Promise<{ path: string; entryCount: number; opId?: string }> => {
  if (scope === 'phone') {
    const result = await zipPhonePath(sources[0] ?? '', destZip, {
      sources,
      password: options?.password || undefined,
      level: options?.level,
      opId: options?.opId,
    })
    return { path: result.to, entryCount: result.entryCount, opId: result.opId }
  }
  const result = await AgentTools.zipFiles({
    sources,
    destZip,
    password: options?.password || undefined,
    level: options?.level,
    opId: options?.opId,
  })
  return { path: result.path, entryCount: result.entryCount, opId: result.opId }
}

export const unzipScopeFile = async (
  scope: FileScope,
  srcArchive: string,
  destDir: string,
  options?: {
    entries?: string[]
    password?: string
    charset?: ArchiveCharset
    smartFolder?: boolean
    opId?: string
    toWorkspace?: boolean
  }
): Promise<{ path: string; entryCount: number; opId?: string }> => {
  if (scope === 'phone' && !options?.toWorkspace) {
    const result = await unzipPhonePath(srcArchive, destDir, {
      password: options?.password || undefined,
      charset: options?.charset || undefined,
      entries: options?.entries?.length ? options.entries : undefined,
      smartFolder: options?.smartFolder,
      opId: options?.opId,
    })
    return { path: result.to, entryCount: result.entryCount, opId: result.opId }
  }
  const result = await AgentTools.unzipFile({
    srcArchive,
    srcScope: scope === 'phone' ? 'phone' : 'workspace',
    destDir: destDir || undefined,
    entries: options?.entries?.length ? options.entries : undefined,
    password: options?.password || undefined,
    charset: options?.charset || undefined,
    smartFolder: options?.smartFolder ?? true,
    opId: options?.opId,
  })
  return { path: result.path, entryCount: result.entryCount, opId: result.opId }
}

export const moveScopePath = (scope: FileScope, from: string, to: string) =>
  scope === 'phone'
    ? movePhonePath(from, to)
    : AgentTools.moveFile({ from, to })

export const transferScopePath = (
  fromScope: FileScope,
  fromPath: string,
  toScope: FileScope,
  toPath: string,
  mode: 'copy' | 'move',
  opId?: string
) =>
  AgentTools.transferFile({ fromScope, fromPath, toScope, toPath, mode, opId })

export const deleteScopePath = (scope: FileScope, path: string) =>
  scope === 'phone'
    ? deletePhonePath(path)
    : AgentTools.deleteFile({ path })

export const shareScopeFile = (scope: FileScope, path: string) =>
  AgentTools.shareFile({ scope, path })

export const importSafToWorkspace = (destDir: string) =>
  AgentTools.importSafFiles({ destDir })

export const cancelArchiveOp = (opId: string) => AgentTools.cancelArchiveOp({ opId })

export const onArchiveProgress = (
  listener: (event: ArchiveProgressEvent) => void
): (() => void) => {
  let handle: PluginListenerHandle | undefined
  let disposed = false
  void AgentTools.addListener('archiveProgress', listener).then((registered) => {
    if (disposed) {
      void registered.remove()
    } else {
      handle = registered
    }
  })
  return () => {
    disposed = true
    if (handle) {
      void handle.remove()
      handle = undefined
    }
  }
}
