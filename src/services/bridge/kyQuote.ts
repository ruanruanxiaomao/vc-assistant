import { Capacitor, registerPlugin } from '@capacitor/core'
import { initChat, newChat, selectSession, useChatStore } from '../chat/store.js'
import { setDraftText } from '../chat/drafts.js'
import { showToast } from '../../components/base/toastState.js'

type KyQuotePlugin = {
  consume(): Promise<{ payload: string }>
}

type KyQuotePayload = {
  markdown?: string
  title?: string
  selection?: string
  fullText?: string
  conversationId?: string
  source?: string
}

const KyQuote = registerPlugin<KyQuotePlugin>('KyQuote')

let handling = false
let lastRaw = ''
let lastAt = 0

/**
 * 处理 KY 学习台发来的引用：
 * 1. 来源会话仍存在 → 打开该会话，输入框只预填「标题 + 引用内容」；
 * 2. 来源会话已删除 → 新建对话，退化为「标题 + 引用 + 全文」；
 * 3. 非 VC 文档 → KY 已在 markdown 里带全文，直接预填。
 */
export const handleKyQuotePayload = async (raw: string): Promise<void> => {
  if (!raw || handling) {
    return
  }
  const now = Date.now()
  if (raw === lastRaw && now - lastAt < 1500) {
    return
  }
  lastRaw = raw
  lastAt = now
  handling = true
  try {
    let data: KyQuotePayload
    try {
      data = JSON.parse(raw) as KyQuotePayload
    } catch {
      return
    }
    const markdown = (data.markdown ?? '').trim()
    if (!markdown) {
      return
    }
    const conversationId = (data.conversationId ?? '').trim()
    const fullText = (data.fullText ?? '').trim()
    const fallback = conversationId && fullText ? `${markdown}\n\n全文如下：\n\n${fullText}` : markdown

    await initChat()
    const state = useChatStore.getState()
    const exists = !!conversationId && state.sessions.some((session) => session.id === conversationId)
    if (exists) {
      selectSession(conversationId)
      setDraftText(conversationId, markdown)
      showToast('已引用 KY 选中内容')
    } else {
      newChat()
      setDraftText(null, fallback)
      showToast(conversationId ? '原会话已删除，已改为引用全文' : '已引用全文')
    }
  } finally {
    handling = false
  }
}

/** 冷启动：取走启动 Intent 里暂存的引用。 */
export const consumePendingKyQuote = async (): Promise<void> => {
  if (!Capacitor.isPluginAvailable('KyQuote')) {
    return
  }
  try {
    const result = await KyQuote.consume()
    if (result?.payload) {
      await handleKyQuotePayload(result.payload)
    }
  } catch {
    /* 插件不可用时忽略 */
  }
}

/** 已在运行时：监听原生派发的 ky-quote 事件。 */
export const initKyQuoteReceiver = (): (() => void) => {
  const onEvent = (event: Event) => {
    const detail = (event as CustomEvent<string>).detail
    if (typeof detail === 'string') {
      void handleKyQuotePayload(detail)
    }
  }
  window.addEventListener('ky-quote', onEvent)
  return () => window.removeEventListener('ky-quote', onEvent)
}
