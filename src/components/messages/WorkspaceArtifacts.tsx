import { useEffect, useMemo, useRef, useState } from 'react'
import { readWorkspaceImageThumbnail } from '../../services/workspace/preview.js'
import {
  isWorkspaceImagePath,
  isWorkspacePreviewable,
  openWorkspacePreview,
  workspaceExtension,
} from '../workspace/workspacePreviewState.js'
import styles from './WorkspaceArtifacts.module.css'

export const extractWorkspacePaths = (text: string): string[] => {
  // 先移除完整 URL，避免把 Markdown 图片/链接里的域名路径误当成工作区文件卡片。
  const withoutUrls = text.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s)\]}>'"`]+/gi, ' ')
  const matches =
    withoutUrls.match(
      /[\p{L}\p{N}_./-]+\.(?:jpe?g|png|gif|webp|md|markdown|txt|json|csv|log|ya?ml|xml|html|css|js|tsx?|py|java|kt|pdf|docx?|xlsx?|pptx?|epub|odt|ods|odp|zip)/giu
    ) ?? []
  return [
    ...new Set(
      matches
        .map((path) => path.replace(/^[`'"([{]+/, '').replace(/[`'"\])},，。；]+$/, ''))
        .filter((path) => !path.includes('://') && path.includes('/'))
    ),
  ].slice(0, 6)
}

/** 回复里提到的工作区文件卡片：点击统一走全局预览弹窗；知识库引用来源另由 KnowledgeSources 展示。 */
export const WorkspaceArtifacts = ({
  text,
  excludePaths,
}: {
  text: string
  excludePaths?: string[]
}) => {
  const paths = useMemo(() => {
    const excluded = new Set(excludePaths ?? [])
    return extractWorkspacePaths(text).filter((path) => !excluded.has(path))
  }, [text, excludePaths])
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({})
  const loadedImages = useRef(new Set<string>())

  useEffect(() => {
    let cancelled = false
    for (const path of paths) {
      if (!isWorkspaceImagePath(path) || loadedImages.current.has(path)) {
        continue
      }
      loadedImages.current.add(path)
      void readWorkspaceImageThumbnail(path)
        .then((result) => {
          if (!cancelled) {
            setThumbnails((current) => ({
              ...current,
              [path]: `data:${result.mimeType};base64,${result.base64}`,
            }))
          }
        })
        .catch(() => {
          loadedImages.current.delete(path)
          // 单张图片预览失败不影响其他文件卡片。
        })
    }
    return () => {
      cancelled = true
    }
  }, [paths])

  if (paths.length === 0) {
    return null
  }

  return (
    <div className={styles.artifacts} aria-label="本回复生成或下载的文件">
      {paths.map((path) => {
        const ext = workspaceExtension(path)
        return (
          <button
            type="button"
            className={styles.card}
            key={path}
            onClick={() => void openWorkspacePreview(path)}
          >
            {isWorkspaceImagePath(path) && thumbnails[path] ? (
              <img src={thumbnails[path]} alt={path.split('/').at(-1) ?? path} />
            ) : (
              <span className={styles.fileIcon}>{ext.toUpperCase().slice(0, 4) || 'FILE'}</span>
            )}
            <span className={styles.fileText}>
              <strong>{path.split('/').at(-1)}</strong>
              <small>{isWorkspacePreviewable(path) ? '点击预览' : '点击用系统应用打开'}</small>
            </span>
          </button>
        )
      })}
    </div>
  )
}
