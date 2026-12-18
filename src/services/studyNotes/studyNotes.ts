import lunr from 'lunr'
import {
  chunkStudyNoteContent,
  createStudyNoteSnippetExcerpt,
  getStudyNoteTitle,
  isSingleHanCharacter,
  limitStudyNoteWarnings,
  normalizeStudyText,
  STUDY_NOTES_MAX_RESULTS,
  STUDY_NOTES_SNIPPET_SIZE,
  tokenizeStudyNotes,
} from './text.js'
import type {
  StudyNotesBuildResult,
  StudyNotesChunk,
  StudyNotesFileEntry,
  StudyNotesProgress,
  StudyNotesSearchResult,
  StudyNotesWorkspace,
} from './types.js'
import {
  isStudyNoteFile,
  normalizeStudyNotesWorkspacePath,
  studyNotesWorkspace,
} from './workspace.js'

const MAX_DIRECTORIES = 2000
const MAX_DIRECTORY_DEPTH = 24
const MAX_FILES = 2000
const MAX_INDEXED_CHARACTERS = 2_000_000
const READ_CONCURRENCY = 4
const MAX_QUERY_TERMS = 64
const TRUNCATION_NOTICE = /\n\n\[file truncated after 512 KB\]\s*$/
const indexTokenizer = Object.assign(tokenizeStudyNotes, { separator: /\s+/ })
const queryPipeline = new lunr.Pipeline()
queryPipeline.add(lunr.stemmer)

const createInitialProgress = (): StudyNotesProgress => ({
  phase: 'idle',
  filesFound: 0,
  filesProcessed: 0,
  documentsIndexed: 0,
  chunksIndexed: 0,
  directoriesScanned: 0,
  currentPath: null,
  warnings: [],
  error: null,
  startedAt: null,
  finishedAt: null,
})

export const INITIAL_STUDY_NOTES_PROGRESS = createInitialProgress()

const errorMessage = (error: unknown) =>
  error instanceof Error && error.message ? error.message : String(error) || '未知错误'

const createAbortError = () => new DOMException('资料索引已取消', 'AbortError')

const yieldToUI = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

const isWithinDirectory = (path: string, directory: string) =>
  !directory || path.startsWith(`${directory}/`)

/** 可注入工作区适配器，便于在非 Android 环境中测试；默认只访问 AgentTools。 */
export class StudyNotesIndex {
  private index: lunr.Index | null = null
  private chunks = new Map<string, StudyNotesChunk>()
  private documentPaths = new Set<string>()
  private progress = createInitialProgress()
  private committedProgress: StudyNotesProgress | null = null
  private listeners = new Set<() => void>()
  private buildPromise: Promise<StudyNotesBuildResult> | null = null
  private controller: AbortController | null = null
  private generation = 0

  constructor(private readonly workspace: StudyNotesWorkspace = studyNotesWorkspace) {}

  getProgress = () => this.progress

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  get isReady() {
    return this.index !== null
  }

  get isBuilding() {
    return (
      this.progress.phase === 'listing' ||
      this.progress.phase === 'reading' ||
      this.progress.phase === 'indexing'
    )
  }

  private updateProgress = (generation: number, patch: Partial<StudyNotesProgress>) => {
    if (generation !== this.generation) {
      return
    }
    this.progress = { ...this.progress, ...patch }
    for (const listener of this.listeners) {
      listener()
    }
  }

  /** 构建期间重复调用会复用同一任务；完成后再次调用会重新扫描。 */
  build = (): Promise<StudyNotesBuildResult> => {
    if (this.buildPromise) {
      return this.buildPromise
    }

    this.controller?.abort()
    const controller = new AbortController()
    this.controller = controller
    const generation = ++this.generation
    const startedAt = Date.now()
    this.updateProgress(generation, {
      ...createInitialProgress(),
      phase: 'listing',
      startedAt,
    })

    const task = this.buildIndex(generation, controller.signal)
    this.buildPromise = task
    const clearBuildState = () => {
      if (generation === this.generation) {
        this.buildPromise = null
        this.controller = null
      }
    }
    void task.then(clearBuildState, clearBuildState)
    return task
  }

  cancelBuild = () => {
    this.controller?.abort()
  }

  ensure = (): Promise<StudyNotesBuildResult> => {
    if (this.buildPromise) {
      return this.buildPromise
    }
    if (this.index) {
      const progress = this.progress
      return Promise.resolve({
        documentsIndexed: progress.documentsIndexed,
        chunksIndexed: progress.chunksIndexed,
        warnings: progress.warnings,
      })
    }
    return this.build()
  }

  private async buildIndex(
    generation: number,
    signal: AbortSignal
  ): Promise<StudyNotesBuildResult> {
    const throwIfCancelled = () => {
      if (signal.aborted) {
        throw createAbortError()
      }
    }

    try {
      if (!this.workspace.isAvailable()) {
        throw new Error('本地资料检索仅在 Android App 中可用')
      }
      throwIfCancelled()

      const warnings: string[] = []
      const addWarning = (message: string) => {
        warnings.push(message)
        this.updateProgress(generation, { warnings: limitStudyNoteWarnings(warnings) })
      }

      const builder = new lunr.Builder()
      builder.ref('chunkId')
      builder.field('title', { boost: 4 })
      builder.field('body')
      builder.tokenizer = indexTokenizer
      // lunr 默认 trimmer 不适合中文；保留英文词干提取，禁用停用词过滤。
      builder.pipeline.reset()
      builder.pipeline.add(lunr.stemmer)
      builder.searchPipeline.reset()
      builder.searchPipeline.add(lunr.stemmer)

      const files = await this.collectFiles(generation, signal, addWarning)
      this.updateProgress(generation, {
        phase: 'reading',
        filesFound: files.length,
        currentPath: null,
      })

      const chunks = new Map<string, StudyNotesChunk>()
      const documentPaths = new Set<string>()
      let filesProcessed = 0
      let documentsIndexed = 0
      let chunksIndexed = 0
      let indexedCharacters = 0
      let cursor = 0

      const readWorker = async () => {
        while (cursor < files.length) {
          throwIfCancelled()
          const file = files[cursor]
          cursor += 1
          this.updateProgress(generation, { currentPath: file.path })

          try {
            const result = await this.workspace.readFile({ path: file.path })
            throwIfCancelled()
            const source = result.truncated
              ? result.content.replace(TRUNCATION_NOTICE, '')
              : result.content
            const normalized = normalizeStudyText(source)
            const remaining = Math.max(0, MAX_INDEXED_CHARACTERS - indexedCharacters)
            const characters = Array.from(normalized)
            const text = characters.slice(0, remaining).join('')
            const partial = result.truncated || characters.length > remaining
            indexedCharacters += Array.from(text).length

            if (partial) {
              addWarning(`${file.path} 超过读取或索引上限，仅索引已读取部分`)
            }

            if (text.trim()) {
              const documentId = `workspace:${file.path}`
              const title = getStudyNoteTitle(file.path, text)
              const documentChunks = chunkStudyNoteContent(text)
              for (let sequence = 0; sequence < documentChunks.length; sequence += 1) {
                const chunk = documentChunks[sequence]
                const id = `${documentId}#${sequence}`
                chunks.set(id, {
                  ...chunk,
                  id,
                  documentId,
                  path: file.path,
                  title,
                  sequence,
                  partial,
                })
                builder.add({ chunkId: id, title, body: chunk.text })
              }
              documentPaths.add(file.path)
              documentsIndexed += 1
              chunksIndexed += documentChunks.length
            }
          } catch (error) {
            if (signal.aborted) {
              throw error
            }
            addWarning(`无法读取 ${file.path}：${errorMessage(error)}`)
          } finally {
            filesProcessed += 1
            this.updateProgress(generation, {
              filesProcessed,
              documentsIndexed,
              chunksIndexed,
            })
          }

          await yieldToUI()
        }
      }

      await Promise.all(
        Array.from({ length: Math.min(READ_CONCURRENCY, files.length) }, () => readWorker())
      )
      throwIfCancelled()
      this.updateProgress(generation, {
        phase: 'indexing',
        filesProcessed,
        documentsIndexed,
        chunksIndexed,
        currentPath: null,
      })
      await yieldToUI()
      throwIfCancelled()

      const index = builder.build()
      this.index = index
      this.chunks = chunks
      this.documentPaths = documentPaths
      const finishedAt = Date.now()
      this.updateProgress(generation, {
        phase: 'ready',
        filesProcessed,
        documentsIndexed,
        chunksIndexed,
        warnings: limitStudyNoteWarnings(warnings),
        error: null,
        finishedAt,
      })
      this.committedProgress = this.progress

      return {
        documentsIndexed,
        chunksIndexed,
        warnings: limitStudyNoteWarnings(warnings),
      }
    } catch (error) {
      if (generation !== this.generation) {
        throw signal.aborted ? createAbortError() : error
      }
      const cancelled = signal.aborted
      const message = cancelled ? null : errorMessage(error)
      if (this.committedProgress) {
        this.progress = {
          ...this.committedProgress,
          phase: cancelled ? 'cancelled' : 'error',
          error: message,
          finishedAt: Date.now(),
        }
        for (const listener of this.listeners) {
          listener()
        }
      } else {
        this.updateProgress(generation, {
          phase: cancelled ? 'cancelled' : 'error',
          currentPath: null,
          error: message,
          finishedAt: Date.now(),
        })
      }
      throw cancelled ? createAbortError() : error
    }
  }

  private async collectFiles(
    generation: number,
    signal: AbortSignal,
    addWarning: (message: string) => void
  ): Promise<StudyNotesFileEntry[]> {
    const queue: { path: string; depth: number }[] = [{ path: '', depth: 0 }]
    const visitedDirectories = new Set<string>()
    const seenFiles = new Set<string>()
    const files: StudyNotesFileEntry[] = []
    let directoriesScanned = 0
    let scanLimited = false

    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      if (signal.aborted) {
        throw createAbortError()
      }
      const directory = queue[cursor]
      if (visitedDirectories.has(directory.path) || directory.depth > MAX_DIRECTORY_DEPTH) {
        continue
      }
      visitedDirectories.add(directory.path)
      this.updateProgress(generation, {
        currentPath: directory.path || '/',
        directoriesScanned,
      })

      let entries: StudyNotesFileEntry[]
      try {
        const result = await this.workspace.listFiles({ path: directory.path })
        entries = result.entries
        if (!Array.isArray(entries)) {
          throw new Error('文件列表格式无效')
        }
      } catch (error) {
        if (signal.aborted) {
          throw createAbortError()
        }
        if (!directory.path) {
          throw error
        }
        addWarning(`无法扫描目录 ${directory.path}：${errorMessage(error)}`)
        directoriesScanned += 1
        continue
      }

      directoriesScanned += 1
      entries.sort((left, right) => String(left.path).localeCompare(String(right.path)))
      for (const entry of entries) {
        let path: string
        try {
          path = normalizeStudyNotesWorkspacePath(entry.path)
          if (!isWithinDirectory(path, directory.path)) {
            throw new Error('资料路径越界')
          }
        } catch (error) {
          addWarning(`已跳过无效资料路径：${errorMessage(error)}`)
          continue
        }

        if (entry.type === 'directory') {
          if (directoriesScanned + queue.length >= MAX_DIRECTORIES) {
            scanLimited = true
            continue
          }
          queue.push({ path, depth: directory.depth + 1 })
          continue
        }
        if (entry.type !== 'file' || !isStudyNoteFile(path) || seenFiles.has(path)) {
          continue
        }
        if (files.length >= MAX_FILES) {
          scanLimited = true
          continue
        }
        seenFiles.add(path)
        files.push({ ...entry, path })
      }

      this.updateProgress(generation, {
        filesFound: files.length,
        directoriesScanned,
        currentPath: directory.path || '/',
      })
      if (scanLimited) {
        addWarning('工作区资料较多，已达到目录或文件数量上限，扫描提前停止')
        break
      }
      await yieldToUI()
    }

    return files
  }

  /** 程序化查询，不把用户输入交给 lunr 查询语法解析器。 */
  search = (query: string, options: { limit?: number } = {}): StudyNotesSearchResult[] => {
    const index = this.index
    const trimmedQuery = query.trim()
    if (!index || !trimmedQuery) {
      return []
    }

    const rawTerms = tokenizeStudyNotes(trimmedQuery).map((token) => token.toString())
    const processedTerms = queryPipeline
      .run(tokenizeStudyNotes(trimmedQuery))
      .map((token) => token.toString())
    const uniqueTerms = Array.from(new Set(processedTerms))
    const terms = [
      ...uniqueTerms.filter((term) => Array.from(term).length > 1),
      ...uniqueTerms.filter((term) => Array.from(term).length === 1),
    ].slice(0, MAX_QUERY_TERMS)
    if (terms.length === 0) {
      return []
    }

    const requestedLimit = options.limit ?? STUDY_NOTES_MAX_RESULTS
    const limit = Number.isFinite(requestedLimit)
      ? Math.max(0, Math.min(STUDY_NOTES_MAX_RESULTS, Math.floor(requestedLimit)))
      : STUDY_NOTES_MAX_RESULTS
    if (limit === 0) {
      return []
    }

    const matches = index.query((searchQuery) => {
      for (const term of terms) {
        if (isSingleHanCharacter(term)) {
          searchQuery.term(term, {
            usePipeline: false,
            wildcard: lunr.Query.wildcard.TRAILING,
          })
          searchQuery.term(term, {
            usePipeline: false,
            wildcard: lunr.Query.wildcard.LEADING,
          })
        } else {
          searchQuery.term(term, {
            usePipeline: false,
            boost: Array.from(term).length > 1 ? 3 : 1,
          })
        }
      }
    })

    const results: StudyNotesSearchResult[] = []
    for (const match of matches) {
      const chunk = this.chunks.get(match.ref)
      if (!chunk) {
        continue
      }
      const duplicate = results.some(
        (result) =>
          result.documentId === chunk.documentId &&
          Math.abs(result.start - chunk.start) < STUDY_NOTES_SNIPPET_SIZE
      )
      if (duplicate) {
        continue
      }

      const excerpt = createStudyNoteSnippetExcerpt(chunk.text, rawTerms)
      results.push({
        documentId: chunk.documentId,
        path: chunk.path,
        title: chunk.title,
        snippet: excerpt.text,
        chunkId: chunk.id,
        start: chunk.start + excerpt.start,
        end: chunk.start + excerpt.end,
        score: match.score,
        partial: chunk.partial,
      })
      if (results.length >= limit) {
        break
      }
    }
    return results
  }

  /** 只允许打开本次索引收录的原文，避免把任意路径交给外部查看器。 */
  openDocument = async (path: string) => {
    if (!this.documentPaths.has(path)) {
      throw new Error('只能打开已索引的资料原文')
    }
    return this.workspace.openFile({ path })
  }

  /** 工作区新增/修改/删除文件后让旧索引失效，下次检索时重新扫描。 */
  invalidate = () => {
    if (this.buildPromise) {
      return
    }
    if (!this.index && this.progress.phase === 'idle') {
      return
    }
    this.index = null
    this.chunks.clear()
    this.documentPaths.clear()
    this.committedProgress = null
    this.progress = createInitialProgress()
    for (const listener of this.listeners) {
      listener()
    }
  }
}

export const studyNotesIndex = new StudyNotesIndex()

export const buildStudyNotesIndex = () => studyNotesIndex.build()

export const ensureStudyNotesIndex = (): Promise<StudyNotesBuildResult> => studyNotesIndex.ensure()

export const invalidateStudyNotesIndex = () => studyNotesIndex.invalidate()

export const searchStudyNotes = (query: string, options?: { limit?: number }) =>
  studyNotesIndex.search(query, options)

export const openStudyNotesDocument = (path: string) => studyNotesIndex.openDocument(path)
