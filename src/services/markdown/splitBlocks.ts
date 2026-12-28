export interface StableMarkdownSplit {
  stableBlocks: string[]
  tail: string
}

const FOOTNOTE_DEFINITION = /^\[\^[^\]]+\]:/m

/**
 * 将流式 Markdown 切为「已闭合的稳定块」与「最后一个未闭合尾块」。
 * 只在围栏代码块与块级公式均闭合的顶层空行处分块；拼接结果严格等于原文。
 * 含脚注/引用定义时退回整篇，避免跨块引用断裂。
 */
export const splitStableMarkdownBlocks = (markdown: string): StableMarkdownSplit => {
  if (!markdown || FOOTNOTE_DEFINITION.test(markdown)) {
    return { stableBlocks: [], tail: markdown }
  }
  const lines = markdown.split('\n')
  const stableBlocks: string[] = []
  let current = ''
  let fenceChar = ''
  let fenceLen = 0
  let inMath = false

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()
    const sep = i < lines.length - 1 ? '\n' : ''
    const fence = /^(`{3,}|~{3,})/.exec(trimmed)

    if (fenceChar) {
      current += line + sep
      if (
        trimmed.startsWith(fenceChar.repeat(fenceLen)) &&
        trimmed.slice(fenceLen).trim() === ''
      ) {
        fenceChar = ''
        fenceLen = 0
      }
      continue
    }
    if (fence) {
      fenceChar = fence[1][0]
      fenceLen = fence[1].length
      current += line + sep
      continue
    }
    if (((trimmed.match(/\$\$/g) ?? []).length & 1) === 1) {
      inMath = !inMath
    }
    if (inMath) {
      current += line + sep
      continue
    }
    if (
      trimmed === '' &&
      i < lines.length - 1 &&
      lines[i + 1].trim() !== '' &&
      current.trim() !== ''
    ) {
      stableBlocks.push(current + line + sep)
      current = ''
      continue
    }
    current += line + sep
  }

  return { stableBlocks, tail: current }
}
