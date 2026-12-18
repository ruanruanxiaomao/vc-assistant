import type { FlashcardDraft, FlashcardInput } from './types.js'

export type FlashcardPreviewSource = {
  text?: string
  sourceMessageId?: string | null
}

const EXAMPLES = [
  {
    front: 'FSRS 中的 Again 表示什么？',
    back: '完全忘记或回答错误。卡片会很快再次出现，并进入重新学习流程。',
    tags: ['FSRS', '复习评分'],
  },
  {
    front: '为什么 Hard、Good、Easy 会得到不同的下次到期时间？',
    back: 'FSRS 根据评分更新记忆难度和稳定性，再计算符合目标保留率的间隔。',
    tags: ['FSRS', '间隔重复'],
  },
  {
    front: '闪卡中的 sourceMessageId 有什么作用？',
    back: '记录卡片来源消息，便于之后跳回原文、追溯上下文或重新生成卡片。',
    tags: ['闪卡', '来源追溯'],
  },
] as const

const createId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? `preview-${crypto.randomUUID()}`
    : `preview-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

export const normalizeTags = (tags: readonly string[]): string[] => {
  const result: string[] = []
  const seen = new Set<string>()
  for (const tag of tags) {
    const value = tag.trim()
    if (value && !seen.has(value)) {
      seen.add(value)
      result.push(value)
    }
  }
  return result
}

export const parseTagInput = (value: string): string[] =>
  normalizeTags(value.split(/[\s,，、]+/u).filter(Boolean))

export const normalizeCardInput = (
  input: Omit<FlashcardInput, 'createdAt'> & { createdAt?: number }
): FlashcardInput => {
  const front = input.front.trim()
  const back = input.back.trim()
  if (!front) {
    throw new Error('请填写卡片正面')
  }
  if (!back) {
    throw new Error('请填写卡片背面')
  }
  return {
    front,
    back,
    tags: normalizeTags(input.tags),
    sourceMessageId: input.sourceMessageId?.trim() || null,
    createdAt: input.createdAt ?? Date.now(),
  }
}

export const createPreviewCard = (
  input: Omit<FlashcardInput, 'createdAt'> & { createdAt?: number }
): FlashcardDraft => ({
  ...normalizeCardInput(input),
  previewId: createId(),
})

/**
 * 将显式问答文本转换为未保存草稿。每行格式：正面 | 背面 | 标签1，标签2。
 * 未提供文本时返回示例数据；调用方应展示预览，确认后再写入存储。
 */
export const generatePreviewCards = (source: FlashcardPreviewSource = {}): FlashcardDraft[] => {
  const sourceMessageId = source.sourceMessageId?.trim() || null
  const text = source.text?.trim()
  if (!text) {
    return EXAMPLES.map((example) =>
      createPreviewCard({ ...example, tags: [...example.tags], sourceMessageId })
    )
  }

  const drafts: FlashcardDraft[] = []
  for (const [index, rawLine] of text.split(/\r?\n/u).entries()) {
    const line = rawLine.trim()
    if (!line) {
      continue
    }
    const [front, back, tags = ''] = line.split('|').map((part) => part.trim())
    if (!front || !back) {
      throw new Error(`第 ${index + 1} 行格式不正确，请使用“正面 | 背面 | 标签”`)
    }
    drafts.push(
      createPreviewCard({
        front,
        back,
        tags: parseTagInput(tags),
        sourceMessageId,
      })
    )
  }
  if (drafts.length === 0) {
    throw new Error('没有识别到可预览的问答内容')
  }
  return drafts
}
