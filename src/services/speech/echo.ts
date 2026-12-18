type NormalizedText = {
  value: string
  /** 每个归一化字符在原始字符串中的索引 */
  indexes: number[]
}

const normalizeWithMap = (value: string): NormalizedText => {
  let normalized = ''
  const indexes: number[] = []
  for (let i = 0; i < value.length; i++) {
    const char = value[i].toLowerCase()
    if (/[\s\p{P}\p{S}]/u.test(char)) {
      continue
    }
    normalized += char
    indexes.push(i)
  }
  return { value: normalized, indexes }
}

const cleanBoundary = (value: string) =>
  value
    .replace(/^[\s\p{P}\p{S}]+/u, '')
    .replace(/[\s\p{P}\p{S}]+$/u, '')
    .replace(/[\s\p{P}\p{S}]+[一的了和与及或]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim()

const stripOnce = (transcript: string, assistantText: string): string => {
  const a = normalizeWithMap(transcript)
  const b = normalizeWithMap(assistantText).value
  if (a.value.length < 8 || b.length < 8) {
    return transcript
  }

  // LCS 对齐：先判断整句是否有足够覆盖率，再移除转写中所有较长的匹配片段。
  // 这样可同时处理“用户前半句 + AI 原句”以及 ASR 个别字词不一致的情况。
  const dp = Array.from({ length: a.value.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = 1; i <= a.value.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] =
        a.value[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1] + 1
          : Math.max(dp[i - 1][j], dp[i][j - 1])
    }
  }
  const matched = new Uint8Array(a.value.length)
  let matches = 0
  let i = a.value.length
  let j = b.length
  while (i > 0 && j > 0) {
    if (a.value[i - 1] === b[j - 1]) {
      matched[i - 1] = 1
      matches += 1
      i -= 1
      j -= 1
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i -= 1
    } else {
      j -= 1
    }
  }
  if (matches / b.length < 0.45) {
    return transcript
  }

  const ranges: [number, number][] = []
  let start = -1
  for (let index = 0; index <= matched.length; index++) {
    if (matched[index] && start === -1) {
      start = index
    }
    if (!matched[index] && start !== -1) {
      if (index - start >= 6) {
        ranges.push([a.indexes[start], a.indexes[index - 1] + 1])
      }
      start = -1
    }
  }
  if (ranges.length === 0) {
    return transcript
  }

  let cleaned = ''
  let cursor = 0
  for (const [rangeStart, rangeEnd] of ranges) {
    cleaned += transcript.slice(cursor, rangeStart)
    cursor = rangeEnd
  }
  cleaned += transcript.slice(cursor)
  return cleanBoundary(cleaned)
}

/**
 * 半双工通话中，麦克风可能把刚播放的 TTS 再次识别成用户话语。
 * 从转写中剥离与上一句 AI 回答高度重合的片段，只保留真正的用户输入。
 */
export const stripAssistantEcho = (transcript: string, assistantText: string): string => {
  let cleaned = transcript
  for (let i = 0; i < 2; i++) {
    const next = stripOnce(cleaned, assistantText)
    if (next === cleaned) {
      break
    }
    cleaned = next
  }
  return cleanBoundary(cleaned)
}
