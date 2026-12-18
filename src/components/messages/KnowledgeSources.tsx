import { useMemo } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { KnowledgeCitation } from '../../services/chat/types.js'
import { normalizeWorkspacePath } from '../../services/workspacePath.js'
import { openWorkspacePreview } from '../workspace/workspacePreviewState.js'
import styles from './KnowledgeSources.module.css'

const fileLabel = (path: string) => {
  const ext = path.split('.').at(-1)?.toUpperCase() ?? ''
  return ext.slice(0, 4) || 'MD'
}

const citedPathsOf = (text: string) => {
  const paths = new Set<string>()
  for (const match of text.matchAll(/\[来源[:：]\s*([^\]\n]+?)\s*\]/g)) {
    try {
      const path = normalizeWorkspacePath(match[1])
      if (path) {
        paths.add(path)
      }
    } catch {
      // 非法引用路径忽略，不影响其余来源卡。
    }
  }
  return paths
}

/** 知识库引用来源卡：优先展示正文实际引用到的片段，点击打开对应工作区原文。 */
export const KnowledgeSources = ({
  citations,
  answerText,
}: {
  citations?: KnowledgeCitation[]
  answerText: string
}) => {
  const t = useTranslate()
  const visible = useMemo(() => {
    if (!citations || citations.length === 0) {
      return []
    }
    const cited = citedPathsOf(answerText)
    if (cited.size === 0) {
      return citations
    }
    const matched = citations.filter((citation) => cited.has(citation.path))
    return matched.length > 0 ? matched : citations
  }, [citations, answerText])
  if (visible.length === 0) {
    return null
  }
  return (
    <section className={styles.sources} aria-label={t('knowledgeSourcesTitle')}>
      <div className={styles.header}>
        <span>{t('knowledgeSourcesTitle')}</span>
        <small>{visible.length}</small>
      </div>
      <div className={styles.list}>
        {visible.slice(0, 6).map((citation) => (
          <button
            key={citation.path}
            type="button"
            className={styles.card}
            title={citation.path}
            onClick={() => void openWorkspacePreview(citation.path)}
          >
            <span className={styles.fileIcon}>{fileLabel(citation.path)}</span>
            <span className={styles.text}>
              <strong>{citation.title || citation.path.split('/').at(-1)}</strong>
              <span className={styles.snippet}>{citation.snippet}</span>
              <small className={styles.path}>{citation.path}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}
