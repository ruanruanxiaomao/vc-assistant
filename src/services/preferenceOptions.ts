export type PreferenceOption = {
  label: string
  memory: string
}

export type PreferencePrompt = {
  question: string
  options: PreferenceOption[]
}

const OPENING_FENCE = /(^|\r?\n)[ \t]*```preference-options[ \t]*(?=\r?\n|$)/gi
const CLOSING_FENCE = /(?:^|\r?\n)[ \t]*```[ \t]*(?=\r?\n|$)/

const textField = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const clamp = (value: string, max: number) => value.trim().slice(0, max)

type TrailingPreferenceBlock = {
  start: number
  /** 已完成闭合围栏时的 JSON 正文；流式未闭合时为 null。 */
  body: string | null
}

/** 只定位位于回答最末尾的 preference-options 围栏块，避免把正文中的示例/提及误当尾部块。 */
const findTrailingPreferenceBlock = (markdown: string): TrailingPreferenceBlock | null => {
  let start = -1
  for (const match of markdown.matchAll(OPENING_FENCE)) {
    start = (match.index ?? 0) + (match[1]?.length ?? 0)
  }
  if (start < 0) {
    return null
  }
  const tail = markdown.slice(start)
  const firstLineBreak = tail.search(/\r?\n/)
  if (firstLineBreak < 0) {
    return { start, body: null }
  }
  const restStart = firstLineBreak + (tail[firstLineBreak] === '\r' ? 2 : 1)
  const rest = tail.slice(restStart)
  const closing = CLOSING_FENCE.exec(rest)
  if (!closing) {
    return { start, body: null }
  }
  const after = rest.slice(closing.index + closing[0].length)
  if (after.trim() !== '') {
    return null
  }
  const body = rest.slice(0, closing.index).replace(/\r?\n$/, '')
  return { start, body }
}

/** 去掉回答最末尾的 preference-options 代码块（流式未闭合时也一并隐藏）；正文中的提及/示例不动。 */
export const stripPreferenceOptions = (markdown: string) => {
  const block = findTrailingPreferenceBlock(markdown)
  if (!block) {
    return markdown
  }
  return markdown.slice(0, block.start).replace(/\s+$/, '')
}

/** 解析回答最末尾的 preference-options JSON；格式无效、不完整或块后还有正文时返回 null。 */
export const parsePreferenceOptions = (markdown: string): PreferencePrompt | null => {
  const block = findTrailingPreferenceBlock(markdown)
  if (!block || block.body === null) {
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(block.body.trim())
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null
  }
  const record = parsed as Record<string, unknown>
  const question = clamp(textField(record.question), 120)
  if (!question || !Array.isArray(record.options)) {
    return null
  }
  const seen = new Set<string>()
  const options: PreferenceOption[] = []
  for (const item of record.options) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue
    }
    const entry = item as Record<string, unknown>
    const label = clamp(textField(entry.label), 24)
    if (!label || seen.has(label)) {
      continue
    }
    // 只保存用户可见的 label 派生出的模板，忽略模型生成的隐藏 memory，避免持久化提示注入。
    const memory = `回答风格：${label}。`
    seen.add(label)
    options.push({ label, memory })
    if (options.length >= 4) {
      break
    }
  }
  if (options.length < 2) {
    return null
  }
  return { question, options }
}
