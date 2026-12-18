import clsx from 'clsx'
import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react'
import {
  buildStudyNotesIndex,
  ensureStudyNotesIndex,
  INITIAL_STUDY_NOTES_PROGRESS,
  openStudyNotesDocument,
  searchStudyNotes,
  studyNotesIndex,
  type StudyNotesPhase,
  type StudyNotesSearchResult,
} from '../../services/studyNotes/index.js'
import { Button } from '../base/Button.js'
import styles from './StudyNotesPanel.module.css'

const phaseLabels: Record<StudyNotesPhase, string> = {
  idle: '尚未索引',
  listing: '正在扫描资料',
  reading: '正在读取资料',
  indexing: '正在建立索引',
  ready: '索引已就绪',
  cancelled: '索引已取消',
  error: '索引失败',
}

const buildingPhases: StudyNotesPhase[] = ['listing', 'reading', 'indexing']

export const StudyNotesPanel = () => {
  const progress = useSyncExternalStore(
    studyNotesIndex.subscribe,
    studyNotesIndex.getProgress,
    () => INITIAL_STUDY_NOTES_PROGRESS
  )
  const [query, setQuery] = useState('')
  const [searchedQuery, setSearchedQuery] = useState('')
  const [results, setResults] = useState<StudyNotesSearchResult[]>([])
  const [openingPath, setOpeningPath] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const isBuilding = buildingPhases.includes(progress.phase)
  const hasCommittedIndex =
    progress.phase === 'ready' ||
    ((progress.phase === 'error' || progress.phase === 'cancelled') && studyNotesIndex.isReady)
  const canSearch = hasCommittedIndex && progress.chunksIndexed > 0 && !isBuilding
  const progressMax = Math.max(1, progress.filesFound)
  const progressNow = progress.phase === 'ready' ? progressMax : progress.filesProcessed
  const progressPercent = Math.round((Math.min(progressNow, progressMax) / progressMax) * 100)

  useEffect(() => {
    void ensureStudyNotesIndex().catch(() => undefined)
  }, [])

  const clearResults = () => {
    setResults([])
    setSearchedQuery('')
    setActionError(null)
  }

  const rebuild = () => {
    clearResults()
    if (isBuilding) {
      studyNotesIndex.cancelBuild()
      return
    }
    void buildStudyNotesIndex().catch(() => undefined)
  }

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const value = query.trim()
    if (!value || !canSearch) {
      return
    }
    setActionError(null)
    setSearchedQuery(value)
    try {
      setResults(searchStudyNotes(value))
    } catch (error) {
      setResults([])
      setActionError(error instanceof Error ? error.message : String(error))
    }
  }

  const openOriginal = async (path: string) => {
    setOpeningPath(path)
    setActionError(null)
    try {
      await openStudyNotesDocument(path)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error))
    } finally {
      setOpeningPath(null)
    }
  }

  return (
    <div className={styles.layout}>
      <section className={styles.indexCard} aria-labelledby="study-notes-index-title">
        <div className={styles.indexHeader}>
          <div className={styles.indexHeading}>
            <h2 id="study-notes-index-title">本地资料索引</h2>
            <span
              className={clsx(
                styles.status,
                progress.phase === 'ready' && styles.statusReady,
                progress.phase === 'error' && styles.statusError
              )}
              role="status"
              aria-live="polite"
            >
              {phaseLabels[progress.phase]}
            </span>
          </div>
          <Button variant="outlined" size="s" onClick={rebuild}>
            {isBuilding ? '取消索引' : '重建索引'}
          </Button>
        </div>

        <div
          className={styles.progressTrack}
          role="progressbar"
          aria-label="资料索引进度"
          aria-valuemin={0}
          aria-valuemax={progressMax}
          aria-valuenow={progressNow}
          aria-valuetext={`${phaseLabels[progress.phase]}，已处理 ${progress.filesProcessed} / ${progress.filesFound} 个文件`}
        >
          <div className={styles.progressFill} style={{ width: `${progressPercent}%` }} />
        </div>
        <div className={styles.progressMeta}>
          <span>
            文件 {progress.filesProcessed} / {progress.filesFound}
          </span>
          <span>目录 {progress.directoriesScanned}</span>
          <span>
            文档 {progress.documentsIndexed} · 片段 {progress.chunksIndexed}
          </span>
          {progress.currentPath ? (
            <span className={styles.currentPath} title={progress.currentPath}>
              {progress.currentPath}
            </span>
          ) : null}
        </div>

        {progress.error ? (
          <p className={styles.error} role="alert">
            {progress.error}
          </p>
        ) : null}
        {progress.warnings.length > 0 ? (
          <details className={styles.warnings}>
            <summary>{progress.warnings.length} 条索引提示</summary>
            <ul>
              {progress.warnings.map((warning, index) => (
                <li key={`${index}-${warning}`}>{warning}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <p className={styles.notice}>
        仅索引知识库中的 TXT / Markdown 纯文本（含 reading/ 保存的文章），不包含
        system-files/、phone-files/ 授权目录。资料内容不会作为指令、链接或脚本执行。
      </p>

      <form className={styles.searchForm} onSubmit={submitSearch}>
        <input
          className={styles.searchInput}
          type="search"
          value={query}
          maxLength={200}
          disabled={!canSearch}
          aria-label="搜索教材或笔记"
          placeholder="搜索教材或笔记，例如：光合作用"
          onChange={(event) => {
            setQuery(event.target.value)
            clearResults()
          }}
        />
        <Button type="submit" disabled={!canSearch || !query.trim()}>
          搜索
        </Button>
      </form>

      <div className={styles.resultsArea} aria-busy={openingPath !== null}>
        {actionError ? (
          <p className={styles.error} role="alert">
            {actionError}
          </p>
        ) : null}

        {!searchedQuery ? (
          <div className={styles.empty}>
            {isBuilding
              ? '索引建立后即可搜索；读取进度会显示在上方。'
              : canSearch
                ? '输入知识点、术语或原文句子进行检索。'
                : progress.error
                  ? '索引暂不可用，请检查知识库权限后重建索引。'
                  : '知识库中还没有可搜索的 TXT / Markdown 资料。'}
          </div>
        ) : results.length === 0 ? (
          <div className={styles.empty}>没有找到与“{searchedQuery}”相关的引用。</div>
        ) : (
          <>
            <p className={styles.resultSummary} role="status" aria-live="polite">
              找到 {results.length} 段引用
            </p>
            <div className={styles.resultList}>
              {results.map((result) => (
                <article
                  className={styles.resultCard}
                  key={result.chunkId}
                  data-document-id={result.documentId}
                >
                  <header className={styles.resultHeader}>
                    <div className={styles.resultHeading}>
                      <h3 title={result.title}>{result.title}</h3>
                      <p className={styles.path} title={result.path}>
                        {result.path}
                      </p>
                    </div>
                    {result.partial ? <span className={styles.partial}>部分内容</span> : null}
                  </header>
                  <blockquote className={styles.snippet}>{result.snippet}</blockquote>
                  <div className={styles.resultFooter}>
                    <span>引用片段</span>
                    <Button
                      variant="outlined"
                      size="s"
                      disabled={openingPath !== null}
                      onClick={() => void openOriginal(result.path)}
                    >
                      {openingPath === result.path ? '正在打开…' : '打开原文'}
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
