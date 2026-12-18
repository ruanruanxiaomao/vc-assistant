export type AgentFileChange = {
  id: string
  path: string
  kind: 'create' | 'update' | 'delete'
  /** 修改前内容；新建为 null。超过快照上限时不保存，undoable=false。 */
  before: string | null
  beforeHash: string | null
  /** 修改后内容的哈希，用于撤销前确认文件没有被再次改动。 */
  afterHash: string | null
  /** 给用户确认和事后查看的统一 diff 预览，已截断。 */
  diff: string
  undoable: boolean
  reverted?: boolean
}

export const MAX_SNAPSHOT_CHARS = 300_000
const MAX_DIFF_CHARS = 4_000
const MAX_DIFF_LINES = 400

/** 轻量内容指纹；只用于判断文件是否在改动后又被修改。 */
export const hashText = (text: string) => {
  let hash = 5381
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) + hash) ^ text.charCodeAt(index)
  }
  return (hash >>> 0).toString(16)
}

const clipLines = (lines: string[]) =>
  lines.length > MAX_DIFF_LINES
    ? [
        ...lines.slice(0, MAX_DIFF_LINES / 2),
        '…（中间内容省略）…',
        ...lines.slice(-MAX_DIFF_LINES / 2),
      ]
    : lines

const prefixSuffixDiff = (before: string[], after: string[]) => {
  let prefix = 0
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
    prefix += 1
  }
  let suffix = 0
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1
  }
  const contextStart = Math.max(0, prefix - 2)
  const beforeEnd = before.length - suffix
  const afterEnd = after.length - suffix
  const removed = before.slice(contextStart, beforeEnd)
  const added = after.slice(contextStart, afterEnd)
  const tail = after.slice(afterEnd, Math.min(after.length, afterEnd + 2))
  return [
    ...before.slice(contextStart, prefix).map((line) => `  ${line}`),
    ...removed.slice(prefix - contextStart).map((line) => `- ${line}`),
    ...added.slice(prefix - contextStart).map((line) => `+ ${line}`),
    ...tail.map((line) => `  ${line}`),
  ]
}

const lcsDiff = (before: string[], after: string[]) => {
  const rows = before.length
  const cols = after.length
  const dp: number[][] = Array.from({ length: rows + 1 }, () => new Array(cols + 1).fill(0))
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      dp[i][j] =
        before[i] === after[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const lines: string[] = []
  let i = 0
  let j = 0
  while (i < rows && j < cols) {
    if (before[i] === after[j]) {
      lines.push(`  ${before[i]}`)
      i += 1
      j += 1
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push(`- ${before[i]}`)
      i += 1
    } else {
      lines.push(`+ ${after[j]}`)
      j += 1
    }
  }
  while (i < rows) {
    lines.push(`- ${before[i]}`)
    i += 1
  }
  while (j < cols) {
    lines.push(`+ ${after[j]}`)
    j += 1
  }
  return lines
}

/** 生成用于确认弹窗和消息记录的轻量文本 diff。 */
export const buildTextDiff = (before: string, after: string, path: string) => {
  const beforeLines = before.split('\n')
  const afterLines = after.split('\n')
  const body =
    before.length === 0
      ? afterLines.map((line) => `+ ${line}`)
      : beforeLines.length * afterLines.length <= 250_000
        ? lcsDiff(beforeLines, afterLines)
        : prefixSuffixDiff(beforeLines, afterLines)
  const text = [`--- ${path}（修改前）`, `+++ ${path}（修改后）`, ...clipLines(body)].join('\n')
  return text.length > MAX_DIFF_CHARS ? `${text.slice(0, MAX_DIFF_CHARS)}\n…（diff 已截断）` : text
}
