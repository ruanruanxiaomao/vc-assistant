import { Capacitor, registerPlugin } from '@capacitor/core'
import { parseDocumentFile } from './parse.js'
import { documentFormatFromName, isBinaryDocumentFormat, type DocumentFormat } from './types.js'
import { isTextUploadName } from '../uploadExts.js'

type AgentToolsPlugin = {
  writeFileBase64(options: { path: string; base64: string; maxBytes?: number }): Promise<unknown>
  extractPdfText(options: { path: string }): Promise<{
    textPath: string
    pages: number
    characters: number
  }>
  readFile(options: { path: string }): Promise<{ content: string; truncated: boolean }>
  deleteFile(options: { path: string }): Promise<unknown>
}

const AgentTools = registerPlugin<AgentToolsPlugin>('AgentTools')
const MAX_CHAT_DOCUMENT_BYTES = 25 * 1024 * 1024
const MAX_STAGED_CHAT_FILE_BYTES = 25 * 1024 * 1024
const MAX_CHAT_DOCUMENT_CHARS = 20_000
const MAX_KNOWLEDGE_DOCUMENT_CHARS = 400_000
const textEncoder = new TextEncoder()

export type ChatDocumentExtract = {
  name: string
  format: DocumentFormat
  text: string
  truncated: boolean
  pages?: number
  slides?: number
  sheets?: number
  chapters?: number
}

export type StagedChatFile = {
  path: string
  size: number
}

const bytesToBase64 = (bytes: Uint8Array) => {
  const chunks: string[] = []
  const chunkSize = 3 * 0x2000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))))
  }
  return chunks.join('')
}

const requireAgentTools = () => {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('AgentTools')) {
    throw new Error('PDF 本地解析仅在 Android App 中可用')
  }
}

const safeName = (name: string) =>
  name
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120) || 'document.pdf'

const parsePdfFile = async (file: File) => {
  requireAgentTools()
  const directory = `chat-input/${crypto.randomUUID()}`
  const path = `${directory}/${safeName(file.name)}`
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    await AgentTools.writeFileBase64({
      path,
      base64: bytesToBase64(bytes),
      maxBytes: MAX_CHAT_DOCUMENT_BYTES,
    })
    const extracted = await AgentTools.extractPdfText({ path })
    const result = await AgentTools.readFile({ path: extracted.textPath })
    return {
      text: result.content,
      pages: extracted.pages,
    }
  } finally {
    await AgentTools.deleteFile({ path: directory }).catch(() => undefined)
  }
}

export const extractChatDocument = async (file: File): Promise<ChatDocumentExtract> => {
  const format = documentFormatFromName(file.name)
  if (!format || !isBinaryDocumentFormat(format)) {
    throw new Error('该文件不是可本地解析的文档')
  }
  if (file.size > MAX_CHAT_DOCUMENT_BYTES) {
    throw new Error('文档不能超过 25MB')
  }
  if (format === 'pdf') {
    const result = await parsePdfFile(file)
    const truncated = result.text.length > MAX_CHAT_DOCUMENT_CHARS
    return {
      name: file.name,
      format,
      text: result.text.slice(0, MAX_CHAT_DOCUMENT_CHARS),
      truncated,
      pages: result.pages,
    }
  }
  const parsed = await parseDocumentFile(file, format)
  const truncated = parsed.text.length > MAX_CHAT_DOCUMENT_CHARS
  return {
    name: file.name,
    format,
    text: parsed.text.slice(0, MAX_CHAT_DOCUMENT_CHARS),
    truncated: truncated || textEncoder.encode(parsed.text).byteLength > 2 * 1024 * 1024,
    pages: parsed.pages,
    slides: parsed.slides,
    sheets: parsed.sheets,
    chapters: parsed.chapters,
  }
}

/**
 * 为知识库提取较完整的文档文本（比对话上下文更宽松，最多 400,000 字符）。
 * 支持 PDF/Word/Excel/PPT/EPUB/HTML/文本等已支持上传的文档；图片返回 null。
 */
export const extractDocumentForKnowledge = async (
  file: File
): Promise<{ name: string; text: string; truncated: boolean } | null> => {
  const format = documentFormatFromName(file.name)
  if (format === null && !isTextUploadName(file.name)) {
    return null
  }
  if (file.size > MAX_CHAT_DOCUMENT_BYTES) {
    throw new Error('文档不能超过 25MB')
  }
  if (format === 'pdf') {
    const result = await parsePdfFile(file)
    const truncated = result.text.length > MAX_KNOWLEDGE_DOCUMENT_CHARS
    return {
      name: file.name,
      text: result.text.slice(0, MAX_KNOWLEDGE_DOCUMENT_CHARS),
      truncated,
    }
  }
  if (format !== null) {
    const parsed = await parseDocumentFile(file, format)
    const truncated = parsed.text.length > MAX_KNOWLEDGE_DOCUMENT_CHARS
    return {
      name: file.name,
      text: parsed.text.slice(0, MAX_KNOWLEDGE_DOCUMENT_CHARS),
      truncated,
    }
  }
  const text = await file.text()
  const truncated = text.length > MAX_KNOWLEDGE_DOCUMENT_CHARS
  return { name: file.name, text: text.slice(0, MAX_KNOWLEDGE_DOCUMENT_CHARS), truncated }
}

/**
 * 把超过输入框容量的大文本/代码文件原样存进 Agent 工作区，让模型用
 * read_file 的 offset/nextOffset 分段读取，而不是一次性截断或直接拒绝。
 */
export const stageChatFile = async (file: File): Promise<StagedChatFile> => {
  requireAgentTools()
  if (file.size > MAX_STAGED_CHAT_FILE_BYTES) {
    throw new Error('文件不能超过 25MB')
  }
  const directory = `chat-uploads/${crypto.randomUUID()}`
  const path = `${directory}/${safeName(file.name)}`
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    await AgentTools.writeFileBase64({
      path,
      base64: bytesToBase64(bytes),
      maxBytes: MAX_STAGED_CHAT_FILE_BYTES,
    })
    return { path, size: bytes.byteLength }
  } catch (error) {
    await AgentTools.deleteFile({ path: directory }).catch(() => undefined)
    throw error
  }
}
