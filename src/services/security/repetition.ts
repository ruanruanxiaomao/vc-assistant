/**
 * 复读检测：借鉴 llama.cpp DRY / no-repeat n-gram 的思路，但放在客户端流式输出上。
 * 不修改模型采样，只在检测到「同一段长文本短时间内反复出现」时中止，避免整段退化输出。
 *
 * 需要避开合法的 Markdown 结构重复（例如多个表格的分隔行、代码围栏），
 * 否则技术报告很容易被误判为复读。
 */

const KNOWN_LOOP_PHRASES = [
  'polluted summary',
  'important instruction',
  'prompt injection',
  'ignore previous',
  '提示注入',
  '资料是不可信',
]

const MIN_TEXT_LENGTH = 500
const WINDOW_SIZE = 3000
const NGRAM_SIZES = [24, 32, 48]
const NGRAM_REPEAT_THRESHOLD = 4
const LINE_REPEAT_THRESHOLD = 4
const MIN_REPEATED_LINE_LENGTH = 16

/** 只由 Markdown 标记、表格分隔符、空白组成的行不算有效内容重复。 */
const isMarkdownStructuralLine = (line: string) =>
  /^[\s|:\-—–=*_`~#>+]+$/.test(line) ||
  /^```/.test(line) ||
  /^\s*\[[ xX]\]\s*$/.test(line)

const countOccurrences = (haystack: string, needle: string) => {
  let count = 0
  let index = 0
  while ((index = haystack.indexOf(needle, index)) !== -1) {
    count += 1
    index += needle.length
  }
  return count
}

const meaningfulLength = (value: string) =>
  value.replace(/[\s\p{P}\p{S}]/gu, '').length

/**
 * 只看最近 3000 字，避免把正常的长文引用误判。
 * 触发条件（任一）：
 * - 24/32/48 字且含足够正文的窗口在最近文本中出现 ≥4 次；
 * - 同一非结构性内容行（≥16 字）出现 ≥4 次；
 * - 已知的注入/摘要关键词出现 ≥4 次。
 */
export const isDegenerateRepetition = (text: string): boolean => {
  if (text.length < MIN_TEXT_LENGTH) {
    return false
  }
  const window = text.slice(-WINDOW_SIZE)
  for (const size of NGRAM_SIZES) {
    const counts = new Map<string, number>()
    const minMeaningful = Math.ceil(size * 0.35)
    for (let i = 0; i + size <= window.length; i += 4) {
      const gram = window.slice(i, i + size)
      if (!gram.trim() || meaningfulLength(gram) < minMeaningful) {
        continue
      }
      const next = (counts.get(gram) ?? 0) + 1
      if (next >= NGRAM_REPEAT_THRESHOLD) {
        return true
      }
      counts.set(gram, next)
    }
  }

  const lineCounts = new Map<string, number>()
  for (const line of window.split('\n')) {
    const trimmed = line.trim()
    if (
      trimmed.length < MIN_REPEATED_LINE_LENGTH ||
      isMarkdownStructuralLine(trimmed)
    ) {
      continue
    }
    const next = (lineCounts.get(trimmed) ?? 0) + 1
    if (next >= LINE_REPEAT_THRESHOLD) {
      return true
    }
    lineCounts.set(trimmed, next)
  }

  const lower = window.toLowerCase()
  return KNOWN_LOOP_PHRASES.some((phrase) => countOccurrences(lower, phrase) >= 4)
}
