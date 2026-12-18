import { create } from 'zustand'
import { openWorkspaceFile, readWorkspaceFile } from '../../services/agent/tools.js'
import { readWorkspaceImageThumbnail } from '../../services/workspace/preview.js'
import { normalizeWorkspacePath } from '../../services/workspacePath.js'
import { showToast } from '../base/toastState.js'

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp'])
const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown'])
const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'json',
  'csv',
  'log',
  'yaml',
  'yml',
  'xml',
  'html',
  'css',
  'js',
  'ts',
  'tsx',
  'py',
  'java',
  'kt',
])

export const workspaceExtension = (path: string) => path.split('.').at(-1)?.toLowerCase() ?? ''
export const isWorkspaceImagePath = (path: string) => IMAGE_EXTENSIONS.has(workspaceExtension(path))
export const isWorkspacePreviewable = (path: string) => {
  const ext = workspaceExtension(path)
  return IMAGE_EXTENSIONS.has(ext) || TEXT_EXTENSIONS.has(ext)
}

export type WorkspacePreview = {
  path: string
  kind: 'image' | 'markdown' | 'text'
  content?: string
  image?: string
  loading?: boolean
}

export const useWorkspacePreview = create<{ preview: WorkspacePreview | null }>(() => ({
  preview: null,
}))

export const closeWorkspacePreview = () => useWorkspacePreview.setState({ preview: null })

const updatePreview = (path: string, patch: Partial<WorkspacePreview>) =>
  useWorkspacePreview.setState((state) =>
    state.preview?.path === path ? { preview: { ...state.preview, ...patch } } : state
  )

/** 全局唯一的文件预览入口：卡片、引用角标等所有入口都走这里打开工作区文件。 */
export const openWorkspacePreview = async (rawPath: string): Promise<void> => {
  let path: string
  try {
    path = normalizeWorkspacePath(rawPath)
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error))
    return
  }
  if (!path) {
    return
  }
  const ext = workspaceExtension(path)
  if (!IMAGE_EXTENSIONS.has(ext) && !TEXT_EXTENSIONS.has(ext)) {
    try {
      await openWorkspaceFile(path)
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
    }
    return
  }
  const kind = IMAGE_EXTENSIONS.has(ext)
    ? 'image'
    : MARKDOWN_EXTENSIONS.has(ext)
      ? 'markdown'
      : 'text'
  useWorkspacePreview.setState({ preview: { path, kind, loading: true } })
  try {
    if (kind === 'image') {
      const result = await readWorkspaceImageThumbnail(path, 1600)
      updatePreview(path, {
        loading: false,
        image: `data:${result.mimeType};base64,${result.base64}`,
      })
    } else {
      const result = await readWorkspaceFile(path)
      if (result.truncated) {
        throw new Error('文件超过预览读取上限')
      }
      updatePreview(path, { loading: false, content: result.content })
    }
  } catch (error) {
    updatePreview(path, { loading: false })
    useWorkspacePreview.setState((state) =>
      state.preview?.path === path ? { preview: null } : state
    )
    showToast(error instanceof Error ? error.message : String(error))
  }
}
