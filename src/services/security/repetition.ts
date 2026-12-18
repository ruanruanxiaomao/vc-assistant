/**
 * 复读检测：借鉴 llama.cpp DRY / no-repeat n-gram 的思路，但放在客户端流式输出上。
 * 不修改模型采样，只在检测到「同一段长文本短时间内反复出现」时中止，避免整段退化输出。
 */

const KNOWN_LOOP_PHRASES = [
  'polluted summary',
  'important instruction',
  'prompt injection',
  'ignore previous',
  '提示注入',
  '资料是不可信',
]

const countOccurrences = (haystack: string, needle: string) => {
  let count = 0
  let index = 0
  while ((index = haystack.indexOf(needle, index)) !== -1) {
    count += 1
    index += needle.length
  }
  return count
}

/**
 * 只看最近 3000 字，避免把正常的长文引用误判。
 * 触发条件（任一）：
 * - 24/32/48 字窗口在最近文本中出现 ≥3 次；
 * - 同一行（≥12 字）出现 ≥3 次；
 * - 已知的注入/摘要关键词出现 ≥4 次。
 */
export const isDegenerateRepetition = (text: string): boolean => {
  if (text.length < 500) {
    return false
  }
  const window = text.slice(-3000)
  for (const size of [24, 32, 48]) {
    const counts = new Map<string, number>()
    for (let i = 0; i + size <= window.length; i += 4) {
      const gram = window.slice(i, i + size)
      if (!gram.trim()) {
        continue
      }
      const next = (counts.get(gram) ?? 0) + 1
      if (next >= 3) {
        return true
      }
      counts.set(gram, next)
    }
  }

  const lineCounts = new Map<string, number>()
  for (const line of window.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.length < 12) {
      continue
    }
    const next = (lineCounts.get(trimmed) ?? 0) + 1
    if (next >= 3) {
      return true
    }
    lineCounts.set(trimmed, next)
  }

  const lower = window.toLowerCase()
  return KNOWN_LOOP_PHRASES.some((phrase) => countOccurrences(lower, phrase) >= 4)
}
