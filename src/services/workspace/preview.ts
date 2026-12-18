import { Capacitor, registerPlugin } from '@capacitor/core'

type PreviewPlugin = {
  readFileBase64(options: { path: string; maxBytes?: number }): Promise<{
    path: string
    size: number
    mimeType: string
    base64: string
  }>
  readImageThumbnail(options: { path: string; maxWidth?: number }): Promise<{
    path: string
    size: number
    mimeType: string
    base64: string
  }>
}

const Preview = registerPlugin<PreviewPlugin>('AgentTools')

const requirePreview = () => {
  if (!Capacitor.isPluginAvailable('AgentTools')) {
    throw new Error('文件预览仅在 Android App 中可用')
  }
}

export const readWorkspaceImageThumbnail = async (path: string, maxWidth = 960) => {
  requirePreview()
  return Preview.readImageThumbnail({ path, maxWidth })
}
