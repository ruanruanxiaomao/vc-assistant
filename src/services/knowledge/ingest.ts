import { Capacitor } from '@capacitor/core'
import { extractDocumentForKnowledge } from '../documents/index.js'
import { writeWorkspaceFile } from '../agent/tools.js'

export type KnowledgeIngestResult = {
  saved: string[]
  failed: { name: string; reason: string }[]
}

const safeStem = (name: string) => {
  const base = name.replace(/\.[^.]+$/, '').trim() || 'document'
  const slug = base
    .replace(/[\\/:*?"<>|\n\r]/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60)
  return { base, slug: slug || 'document' }
}

/**
 * 上传文档自动进入本地知识库：提取文本写入工作区 knowledge/*.md，
 * writeWorkspaceFile 会让 Lunr 索引失效，下一次 search_study_notes 会自动重建并命中。
 */
export const ingestDocumentsToKnowledge = async (files: File[]): Promise<KnowledgeIngestResult> => {
  const result: KnowledgeIngestResult = { saved: [], failed: [] }
  if (!Capacitor.isNativePlatform()) {
    return result
  }
  for (const file of files) {
    if (file.type.startsWith('image/')) {
      continue
    }
    try {
      const extracted = await extractDocumentForKnowledge(file)
      if (!extracted) {
        continue
      }
      const text = extracted.text.trim()
      if (!text) {
        throw new Error('没有可提取的文本')
      }
      const { base, slug } = safeStem(file.name)
      const now = new Date()
      const pad = (value: number) => String(value).padStart(2, '0')
      const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
      const path = `knowledge/${slug}.md`
      const markdown = [
        `# ${base}`,
        '',
        `> 来源：上传文档 ${file.name}`,
        `> 入库时间：${date}`,
        ...(extracted.truncated ? ['> 注：文档较长，仅收录前 400,000 个字符。'] : []),
        '',
        '---',
        '',
        text,
        '',
      ].join('\n')
      await writeWorkspaceFile(path, markdown)
      result.saved.push(path)
    } catch (error) {
      result.failed.push({
        name: file.name,
        reason: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return result
}
