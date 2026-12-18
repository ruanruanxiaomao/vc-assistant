import { create } from 'zustand'
import type { TranslationMessage } from '../../i18n/index.js'
import { createId } from '../../utils/id.js'
import {
  cancelUpload,
  isImage,
  resolveMimeType,
  uploadAttachment,
  useUploads,
  validateFiles,
  type UploadTask,
} from '../attachments.js'
import type { FileAttachment } from './types.js'

export type DraftAttachment = {
  /** 本地标识，也是 IndexedDB 原件与上传任务的 key */
  id: string
  file: File
  isImage: boolean
}

export type DraftQuote = {
  id: string
  text: string
}

type Draft = { text: string; attachments: DraftAttachment[]; quotes: DraftQuote[] }

export type { Draft }

export const EMPTY_DRAFT: Draft = { text: '', attachments: [], quotes: [] }

/** 草稿只保存在本次页面的内存中，独立于会话详情缓存；null 是新对话的草稿。 */
export const useDrafts = create<{ drafts: Map<string | null, Draft> }>(() => ({
  drafts: new Map(),
}))

export const getDraft = (sessionId: string | null): Draft =>
  useDrafts.getState().drafts.get(sessionId) ?? EMPTY_DRAFT

const updateDraft = (sessionId: string | null, update: (draft: Draft) => Draft) =>
  useDrafts.setState((state) => {
    const draft = update(state.drafts.get(sessionId) ?? EMPTY_DRAFT)
    const drafts = new Map(state.drafts)
    if (draft.text || draft.attachments.length > 0 || draft.quotes.length > 0) {
      drafts.set(sessionId, draft)
    } else {
      drafts.delete(sessionId)
    }
    return { drafts }
  })

export const setDraftText = (sessionId: string | null, text: string) =>
  updateDraft(sessionId, (draft) => ({ ...draft, text }))

/** 恢复整份草稿（排队消息取回、回答结束后自动发送时使用）。 */
export const setDraft = (sessionId: string | null, draft: Draft) =>
  updateDraft(sessionId, () => draft)

const MAX_QUOTES = 10
const MAX_QUOTE_CHARS = 1500

/** 从回答里引用一段文字，作为下一条问题的上下文。 */
export const addDraftQuote = (sessionId: string | null, text: string) => {
  const value = text.replace(/\s+/g, ' ').trim().slice(0, MAX_QUOTE_CHARS)
  if (!value) {
    return
  }
  updateDraft(sessionId, (draft) => {
    if (draft.quotes.length >= MAX_QUOTES || draft.quotes.some((quote) => quote.text === value)) {
      return draft
    }
    return { ...draft, quotes: [...draft.quotes, { id: createId(), text: value }] }
  })
}

export const removeDraftQuote = (sessionId: string | null, quoteId: string) =>
  updateDraft(sessionId, (draft) => ({
    ...draft,
    quotes: draft.quotes.filter((quote) => quote.id !== quoteId),
  }))

const upload = (attachment: DraftAttachment, apiKey: string) => {
  // 上传任务负责记录错误，输入框的附件卡片展示失败及重试入口。
  void uploadAttachment(
    apiKey,
    attachment.id,
    attachment.file,
    attachment.file.name,
    attachment.isImage
  ).catch(() => {})
}

/** 整批校验通过后才加入草稿并开始上传。 */
export const addDraftFiles = (
  sessionId: string | null,
  files: File[],
  apiKey: string
): TranslationMessage | null => {
  if (files.length === 0) {
    return null
  }
  const error = validateFiles(files, getDraft(sessionId).attachments.length)
  if (error) {
    return error
  }
  const added = files.map(
    (file): DraftAttachment => ({
      id: createId(),
      file,
      isImage: isImage(resolveMimeType(file)),
    })
  )
  updateDraft(sessionId, (draft) => ({ ...draft, attachments: [...draft.attachments, ...added] }))
  added.forEach((attachment) => upload(attachment, apiKey))
  return null
}

export const retryDraftAttachment = (
  sessionId: string | null,
  attachmentId: string,
  apiKey: string
) => {
  const attachment = getDraft(sessionId).attachments.find((item) => item.id === attachmentId)
  if (attachment) {
    upload(attachment, apiKey)
  }
}

/**
 * OpenAI 兼容模式没有 DeepSeek Files API，图片直接用 data URL 内联发送。
 * 上传任务标记为完成，发送时由 openai.ts 转成 image_url。
 */
export const addInlineImageDraft = (
  sessionId: string | null,
  file: File,
  dataUrl: string
): TranslationMessage | null => {
  const error = validateFiles([file], getDraft(sessionId).attachments.length)
  if (error) {
    return error
  }
  const id = createId()
  updateDraft(sessionId, (draft) => ({
    ...draft,
    attachments: [...draft.attachments, { id, file, isImage: isImage(resolveMimeType(file)) }],
  }))
  useUploads.setState((state) => ({
    tasks: { ...state.tasks, [id]: { status: 'done', serverId: dataUrl } },
  }))
  return null
}

/** 发送按钮和实际提交共用规则：有内容，且全部附件已上传成功。 */
export const prepareDraftMessage = (draft: Draft, tasks: Record<string, UploadTask>) => {
  const quotes = draft.quotes.map((quote) => `> ${quote.text.replace(/\n/g, '\n> ')}`).join('\n\n')
  const text = [quotes, draft.text.trim()].filter(Boolean).join('\n\n')
  if (!text && draft.attachments.length === 0) {
    return null
  }
  const files: (FileAttachment & { serverId: string; blob: Blob })[] = []
  for (const attachment of draft.attachments) {
    const task = tasks[attachment.id]
    if (task?.status !== 'done' || !task.serverId) {
      return null
    }
    files.push({
      id: attachment.id,
      serverId: task.serverId,
      name: attachment.file.name,
      size: attachment.file.size,
      isImage: attachment.isImage,
      mimeType: resolveMimeType(attachment.file),
      blob: attachment.file,
    })
  }
  return { text, files }
}

export const removeDraftAttachment = (sessionId: string | null, attachmentId: string) => {
  const attachment = getDraft(sessionId).attachments.find((item) => item.id === attachmentId)
  if (!attachment) {
    return
  }
  cancelUpload(attachment.id)
  updateDraft(sessionId, (draft) => ({
    ...draft,
    attachments: draft.attachments.filter((item) => item.id !== attachmentId),
  }))
}

/** 发送成功后原件与 serverId 已交给会话，保留上传完成态。 */
export const clearSentDraft = (sessionId: string | null) => {
  updateDraft(sessionId, () => EMPTY_DRAFT)
}

/** 删除会话或替换历史成功后，释放尚未发送的草稿及上传任务。 */
export const clearDraft = (sessionId: string | null) => {
  getDraft(sessionId).attachments.forEach((attachment) => cancelUpload(attachment.id))
  updateDraft(sessionId, () => EMPTY_DRAFT)
}

export const clearAllDrafts = () => {
  for (const draft of useDrafts.getState().drafts.values()) {
    draft.attachments.forEach((attachment) => cancelUpload(attachment.id))
  }
  useDrafts.setState({ drafts: new Map() })
}
