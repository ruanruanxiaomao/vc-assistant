import { Capacitor, registerPlugin } from '@capacitor/core'
import { create } from 'zustand'
import { createId } from '../../utils/id.js'
import { dataUrlToFile } from '../../utils/dataUrlFile.js'
import { closeAppPage } from '../../components/navigation/appPageState.js'
import { showToast } from '../../components/base/toastState.js'
import { initChat, newChat } from '../chat/store.js'

type ShareIntentPayload = {
  pending?: boolean
  text?: string
  imageDataUrl?: string
  imageName?: string
  imageError?: boolean
}

type ShareIntentPlugin = {
  consume(): Promise<ShareIntentPayload>
}

const ShareIntent = registerPlugin<ShareIntentPlugin>('ShareIntent')

type PendingShare = {
  id: string
  text: string
  files: File[]
}

/** 分享内容先放进待处理槽，由新会话的 ChatInput 走现有草稿/上传链路消费。 */
export const usePendingShare = create<{ pending: PendingShare | null }>(() => ({ pending: null }))

export const claimPendingShare = (id: string): PendingShare | null => {
  const pending = usePendingShare.getState().pending
  if (!pending || pending.id !== id) {
    return null
  }
  usePendingShare.setState({ pending: null })
  return pending
}

const handleSharePayload = async (payload: ShareIntentPayload): Promise<void> => {
  const text = (payload.text ?? '').trim()
  const files: File[] = []
  if (payload.imageDataUrl && payload.imageName) {
    try {
      files.push(dataUrlToFile(payload.imageDataUrl, payload.imageName))
    } catch {
      showToast({ key: 'shareImageReadFailed' })
    }
  }
  if (payload.imageError) {
    showToast({ key: 'shareImageReadFailed' })
  }
  if (!text && files.length === 0) {
    return
  }
  await initChat()
  closeAppPage()
  newChat()
  usePendingShare.setState({ pending: { id: createId(), text, files } })
}

export const consumePendingShare = async (): Promise<void> => {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('ShareIntent')) {
    return
  }
  try {
    await handleSharePayload(await ShareIntent.consume())
  } catch {
    // 插件不可用或原生读取失败时不影响正常聊天。
  }
}

/** 运行中收到分享：监听原生派发的 share-intent 事件。 */
export const initShareIntentReceiver = (): (() => void) => {
  const onEvent = () => {
    void consumePendingShare()
  }
  window.addEventListener('share-intent', onEvent)
  return () => window.removeEventListener('share-intent', onEvent)
}
