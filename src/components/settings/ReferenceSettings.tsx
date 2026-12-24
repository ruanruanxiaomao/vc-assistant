import { useCallback, useEffect, useState } from 'react'
import { searchAcademicPapers } from '../../services/academic/index.js'
import {
  formatGbt7714,
  formatReferenceContext,
  formatReferenceList,
  referenceId,
  type ReferenceEntry,
} from '../../services/references/library.js'
import { loadReferences, removeReference, savePaperReference } from '../../services/references/store.js'
import { copyText } from '../../utils/clipboard.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import styles from './ReferenceSettings.module.css'

type SearchedPaper = Awaited<ReturnType<typeof searchAcademicPapers>>['papers'][number]

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const copyOrToast = async (text: string, successText: string) => {
  if (!text) {
    showToast('暂无可复制的文献')
    return
  }
  showToast((await copyText(text)) ? successText : '复制失败，请检查剪贴板权限')
}

export const ReferenceSettings = () => {
  const [refs, setRefs] = useState<ReferenceEntry[]>([])

  const refresh = useCallback(async () => {
    try {
      setRefs(await loadReferences())
    } catch (error) {
      showToast(`读取文献库失败：${errorMessage(error)}`)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return (
    <section className={styles.card} aria-labelledby="reference-library-title">
      <div className={styles.heading}>
        <div>
          <h3 id="reference-library-title">论文文献库</h3>
          <p>检索真实学术文献并收入本地库，自动按 DOI / arXiv / 标题去重，一键生成 GB/T 7714 引用。</p>
        </div>
        <span className={styles.count}>{refs.length}</span>
      </div>

      <AddPaperPanel onChanged={refresh} />

      <div className={styles.toolbar}>
        <Button
          size="s"
          variant="outlined"
          disabled={!refs.length}
          onClick={() => void copyOrToast(formatReferenceList(refs), '已复制 GB/T 7714 参考文献列表')}
        >
          复制 GB/T 7714 列表
        </Button>
        <Button
          size="s"
          variant="outlined"
          disabled={!refs.length}
          onClick={() => void copyOrToast(formatReferenceContext(refs), '已复制带编号的写作引用上下文，可直接粘贴到对话中')}
        >
          复制写作引用上下文
        </Button>
      </div>

      <SavedReferenceList refs={refs} onChanged={refresh} />
    </section>
  )
}

const AddPaperPanel = ({ onChanged }: { onChanged: () => Promise<void> }) => {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchedPaper[]>([])
  const [searching, setSearching] = useState(false)
  const [addingKey, setAddingKey] = useState<string | null>(null)

  const search = async () => {
    const keyword = query.trim()
    if (!keyword || searching) {
      return
    }
    setSearching(true)
    try {
      const result = await searchAcademicPapers({ query: keyword, limit: 6 })
      setResults(result.papers)
      if (!result.papers.length) {
        showToast('未检索到匹配论文，可换英文关键词或 DOI 重试')
      } else if (result.failedSources.length) {
        showToast(`部分学术源暂不可用（${result.failedSources.length} 个），已展示其余源结果`)
      }
    } catch (error) {
      showToast(`学术检索失败：${errorMessage(error)}`)
    } finally {
      setSearching(false)
    }
  }

  const add = async (paper: SearchedPaper) => {
    const key = referenceId(paper)
    setAddingKey(key)
    try {
      await savePaperReference(paper)
      setResults((prev) => prev.filter((item) => referenceId(item) !== key))
      await onChanged()
      showToast('已收入文献库（同文献重复项自动合并）')
    } catch (error) {
      showToast(`收入失败：${errorMessage(error)}`)
    } finally {
      setAddingKey(null)
    }
  }

  return (
    <div className={styles.searchBlock}>
      <div className={styles.form}>
        <input
          className={styles.search}
          value={query}
          placeholder="输入论文标题、关键词或 DOI 检索真实文献…"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              void search()
            }
          }}
        />
        <Button size="s" onClick={() => void search()} disabled={searching}>
          {searching ? '检索中…' : '检索论文'}
        </Button>
      </div>
      {results.length > 0 ? (
        <ul className={styles.list}>
          {results.map((paper) => {
            const key = referenceId(paper)
            return (
              <li key={key} className={styles.item}>
                <strong className={styles.title}>{paper.title}</strong>
                <span className={styles.meta}>
                  {paper.authors.slice(0, 3).join(', ') || '佚名'} · {paper.year ?? '年份未知'} · {paper.venue || '预印本/无刊名'}
                </span>
                <div className={styles.itemActions}>
                  <Button size="s" variant="outlined" disabled={addingKey === key} onClick={() => void add(paper)}>
                    {addingKey === key ? '收入中…' : '收入文献库'}
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}

const SavedReferenceList = ({ refs, onChanged }: { refs: ReferenceEntry[]; onChanged: () => Promise<void> }) => {
  const [busyId, setBusyId] = useState<string | null>(null)

  const remove = async (id: string) => {
    setBusyId(id)
    try {
      await removeReference(id)
      await onChanged()
    } catch (error) {
      showToast(`删除失败：${errorMessage(error)}`)
    } finally {
      setBusyId(null)
    }
  }

  if (!refs.length) {
    return <div className={styles.empty}>文献库为空。在上方检索并收入论文，即可生成 GB/T 7714 引用或粘贴到写作对话中。</div>
  }

  return (
    <ul className={styles.list}>
      {refs.map((ref) => (
        <li key={ref.id} className={styles.item}>
          <span className={styles.meta}>{ref.doi ? `DOI: ${ref.doi}` : ref.url || '无 DOI'}</span>
          <p className={styles.citation}>{formatGbt7714(ref)}</p>
          <div className={styles.itemActions}>
            <Button size="s" variant="outlined" onClick={() => void copyOrToast(formatGbt7714(ref), '已复制该条 GB/T 7714 引用')}>
              复制引用
            </Button>
            <Button size="s" variant="dangerOutlined" disabled={busyId === ref.id} onClick={() => void remove(ref.id)}>
              删除
            </Button>
          </div>
        </li>
      ))}
    </ul>
  )
}
