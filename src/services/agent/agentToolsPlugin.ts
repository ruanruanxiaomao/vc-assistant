import { registerPlugin } from '@capacitor/core'

export type FileEntry = {
  name: string
  path: string
  type: 'file' | 'directory'
  size: number
  modifiedAt: number
}

export type AgentToolsPlugin = {
  getWorkspace(): Promise<{ path: string }>
  listFiles(options: { path: string }): Promise<{ entries: FileEntry[] }>
  stat(options: { path: string }): Promise<FileEntry>
  readFile(options: { path: string; offset?: number; maxBytes?: number }): Promise<{
    path: string
    content: string
    size: number
    offset?: number
    nextOffset?: number
    hasMore?: boolean
    truncated: boolean
  }>
  readFileBase64(options: {
    path: string
    maxBytes?: number
  }): Promise<{ path: string; size: number; mimeType: string; base64: string }>
  extractPdfText(options: { path: string }): Promise<{
    path: string
    textPath: string
    size: number
    textSize: number
    pages: number
    characters: number
    mimeType: string
  }>
  writeFile(options: { path: string; content: string }): Promise<{
    path: string
    size: number
  }>
  writeFileBase64(options: { path: string; base64: string }): Promise<unknown>
  generatePdf(options: {
    path: string
    title: string
    content: string
  }): Promise<{ path: string; size: number; pages: number; mimeType: string }>
  openFile(options: { path: string }): Promise<{ path: string; opened: boolean }>
  deleteFile(options: { path: string }): Promise<{ path: string; deleted: boolean }>
  deleteWorkspace(): Promise<{ path: string; deleted: boolean }>
  readPublicUrl(options: {
    url: string
    maxBytes?: number
    callId?: string
  }): Promise<{ text: string; url: string; status: number }>
  cancelReadUrl(options: { callId: string }): Promise<void>
}

export const AgentTools = registerPlugin<AgentToolsPlugin>('AgentTools')
