export type StudyNotesFileEntry = {
  name: string
  path: string
  type: 'file' | 'directory'
  size: number
  modifiedAt: number
}

export type StudyNotesReadResult = {
  path: string
  content: string
  size: number
  truncated: boolean
}

export type StudyNotesOpenResult = {
  path: string
  opened: boolean
}

/** 工作区访问边界；默认实现使用 Capacitor 的 AgentTools 插件。 */
export type StudyNotesWorkspace = {
  isAvailable: () => boolean
  listFiles: (options: { path: string }) => Promise<{ entries: StudyNotesFileEntry[] }>
  readFile: (options: { path: string }) => Promise<StudyNotesReadResult>
  openFile: (options: { path: string }) => Promise<StudyNotesOpenResult>
}

export type StudyNoteTextChunk = {
  text: string
  /** Unicode 码点偏移，而不是 UTF-16 单元偏移。 */
  start: number
  end: number
}

export type StudyNotesChunk = StudyNoteTextChunk & {
  id: string
  documentId: string
  path: string
  title: string
  sequence: number
  partial: boolean
}

export type StudyNotesSearchResult = {
  documentId: string
  path: string
  title: string
  snippet: string
  chunkId: string
  /** 引用在规范化原文中的 Unicode 码点范围。 */
  start: number
  end: number
  score: number
  /** AgentTools 单次读取上限导致原文可能只索引了一部分。 */
  partial: boolean
}

export type StudyNotesPhase =
  | 'idle'
  | 'listing'
  | 'reading'
  | 'indexing'
  | 'ready'
  | 'cancelled'
  | 'error'

export type StudyNotesProgress = {
  phase: StudyNotesPhase
  filesFound: number
  filesProcessed: number
  documentsIndexed: number
  chunksIndexed: number
  directoriesScanned: number
  currentPath: string | null
  warnings: string[]
  error: string | null
  startedAt: number | null
  finishedAt: number | null
}

export type StudyNotesBuildResult = {
  documentsIndexed: number
  chunksIndexed: number
  warnings: string[]
}
