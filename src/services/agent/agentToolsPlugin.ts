import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'

export type FileEntry = {
  name: string
  path: string
  type: 'file' | 'directory'
  size: number
  modifiedAt: number
}

export type AgentToolsPlugin = {
  getWorkspace(): Promise<{ path: string }>
  listFiles(options: { path: string }): Promise<{ entries: FileEntry[] }>
  stat(options: { path: string }): Promise<FileEntry>
  readFile(options: { path: string; offset?: number; maxBytes?: number }): Promise<{
    path: string
    content: string
    size: number
    offset?: number
    nextOffset?: number
    hasMore?: boolean
    truncated: boolean
  }>
  readFileBase64(options: {
    path: string
    maxBytes?: number
  }): Promise<{ path: string; size: number; mimeType: string; base64: string }>
  extractPdfText(options: { path: string }): Promise<{
    path: string
    textPath: string
    size: number
    textSize: number
    pages: number
    characters: number
    mimeType: string
  }>
  writeFile(options: { path: string; content: string }): Promise<{
    path: string
    size: number
  }>
  writeFileBase64(options: { path: string; base64: string }): Promise<unknown>
  generatePdf(options: {
    path: string
    title: string
    content: string
  }): Promise<{ path: string; size: number; pages: number; mimeType: string }>
  openFile(options: { path: string }): Promise<{ path: string; opened: boolean }>
  deleteFile(options: { path: string }): Promise<{ path: string; deleted: boolean }>
  deleteWorkspace(): Promise<{ path: string; deleted: boolean }>
  readPublicUrl(options: {
    url: string
    maxBytes?: number
    callId?: string
  }): Promise<{ text: string; url: string; status: number }>
  cancelReadUrl(options: { callId: string }): Promise<void>
}

export type ArchiveEntry = {
  path: string
  size: number
  compressedSize: number
  isDirectory: boolean
  encrypted: boolean
}

export type ArchiveListResult = {
  path: string
  encrypted: boolean
  totalEntries: number
  returnedEntries: number
  truncated: boolean
  archiveBytes: number
  uncompressedBytes: number
  entries: ArchiveEntry[]
}

export interface AgentToolsPluginArchiveExtensions {
  moveFile(options: { from: string; to: string }): Promise<{
    from: string
    to: string
    moved: boolean
  }>
  mkdir(options: { path: string }): Promise<{ path: string; created: boolean }>
  listArchive(options: {
    path: string
    password?: string
    charset?: string
    maxEntries?: number
  }): Promise<ArchiveListResult>
  zipFiles(options: {
    sources: string[]
    destZip: string
    password?: string
    level?: number
    opId?: string
  }): Promise<{ path: string; entryCount: number; totalBytes: number; archiveBytes: number; opId: string }>
  unzipFile(options: {
    srcArchive: string
    srcScope?: 'workspace' | 'phone'
    destDir?: string
    entries?: string[]
    password?: string
    charset?: string
    smartFolder?: boolean
    opId?: string
  }): Promise<{ path: string; entryCount: number; totalBytes: number; opId: string }>
  cancelArchiveOp(options: { opId: string }): Promise<{ opId: string; cancelled: boolean }>
  transferFile(options: {
    fromScope: 'workspace' | 'phone'
    fromPath: string
    toScope: 'workspace' | 'phone'
    toPath: string
    mode: 'copy' | 'move'
    opId?: string
  }): Promise<{
    fromScope: string
    from: string
    toScope: string
    to: string
    isDirectory: boolean
    size: number
    moved: boolean
    opId: string
  }>
  shareFile(options: {
    path: string
    scope?: 'workspace' | 'phone'
  }): Promise<{ shared: boolean; name: string }>
  importSafFiles(options: { destDir: string }): Promise<
    | { cancelled: true }
    | { cancelled: false; files: Array<{ path: string; name: string; size: number }> }
  >
  addListener(
    eventName: 'archiveProgress',
    listenerFunc: (event: ArchiveProgressEvent) => void
  ): Promise<PluginListenerHandle>
  removeAllListeners(eventName?: string): Promise<void>
}

export type ArchiveProgressEvent = {
  opId: string
  phase: string
  percent: number
  currentEntry: string
  processedBytes: number
  totalBytes: number
}

export const AgentTools = registerPlugin<AgentToolsPlugin & AgentToolsPluginArchiveExtensions>(
  'AgentTools'
)
