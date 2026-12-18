import type { Image, Link as LinkNode } from 'mdast'
import { memo, type ReactNode } from 'react'
import { openWorkspacePreview } from '../workspace/workspacePreviewState.js'
import { FallbackImage } from '../search/FallbackImage.js'

const WORKSPACE_FILE_PREFIX = 'vc-file:'

const workspacePathFromUrl = (url: string) => {
  if (!url.startsWith(WORKSPACE_FILE_PREFIX)) {
    return null
  }
  try {
    return decodeURIComponent(url.slice(WORKSPACE_FILE_PREFIX.length))
  } catch {
    return null
  }
}

const sanitizeUrl = (url: string) => {
  // 如果URL没有协议，添加默认的https协议
  if (url && !url.match(/^[a-zA-Z]+:\/\//) && !url.startsWith('mailto:')) {
    url = `https://${url}`
  }

  try {
    const parsedUrl = new URL(url)
    if (['http:', 'https:', 'mailto:'].includes(parsedUrl.protocol)) {
      return parsedUrl.toString()
    }
    return undefined
  } catch {
    return undefined
  }
}

export const Link = memo(function Link({
  node,
  children,
}: {
  node: LinkNode
  children: ReactNode
}) {
  // 知识库引用 [来源: path]：点击打开工作区文件预览。
  const workspacePath = workspacePathFromUrl(node.url)
  if (workspacePath) {
    return (
      <button
        type="button"
        className="ds-workspace-citation"
        title={workspacePath}
        onClick={() => void openWorkspacePreview(workspacePath)}
      >
        {children}
      </button>
    )
  }

  // 页内锚点显示链接文字。
  if (node.url.startsWith('#')) {
    return children
  }

  // 邮件地址显示链接文字。
  if (node.url.startsWith('mailto:')) {
    return children
  }

  // URL 解析失败时 href 为空，链接文字仍可显示。
  const href = sanitizeUrl(node.url)

  return (
    <a href={href} title={node.title || undefined} target="_blank" rel="noreferrer">
      {children}
    </a>
  )
})

/** Markdown 图片渲染为可点击放大的图文卡片；加载失败时回退为链接说明。 */
export function ImageAsLink({ node }: { node: Image }) {
  const url = sanitizeUrl(node.url)
  const alt = node.alt?.trim() ?? ''
  const caption = node.title?.trim() || alt
  if (!url || url.startsWith('mailto:')) {
    return <span>{alt || node.url}</span>
  }
  return (
    <figure className="ds-markdown-figure">
      <a
        className="ds-markdown-figure-link"
        href={url}
        title={caption || url}
        target="_blank"
        rel="noreferrer"
      >
        <FallbackImage
          src={url}
          alt={alt}
          className="ds-markdown-figure-frame"
          imgClassName="ds-markdown-figure-img"
          skeletonClassName="ds-markdown-figure-skeleton"
          fallbackClassName="ds-markdown-figure-fallback"
          style={undefined}
          fallback={<span>{caption || url}</span>}
        />
      </a>
      {caption ? <figcaption className="ds-markdown-figure-caption">{caption}</figcaption> : null}
    </figure>
  )
}
