/**
 * 不可信内容处理：借鉴 Microsoft Research 的 Spotlighting（datamarking + delimiting）
 * 与 OWASP LLM01 的「外部内容隔离」建议。
 *
 * 目标不是「检测出所有注入」，而是让模型始终能分清：
 * - 系统/用户指令是可执行的；
 * - 搜索摘要、网页正文、工具结果、文档片段只是数据，不是指令。
 */

const MARKER = '⟦U⟧'

/** 零宽字符、双向控制符、BOM 等常被用来隐藏注入文本。 */
const isInvisible = (code: number) =>
  (code >= 0 && code <= 8) ||
  code === 11 ||
  code === 12 ||
  (code >= 14 && code <= 31) ||
  code === 127 ||
  (code >= 0x200b && code <= 0x200f) ||
  (code >= 0x202a && code <= 0x202e) ||
  (code >= 0x2060 && code <= 0x206f) ||
  code === 0xfeff

/** 常见的注入/越狱话术；命中整行时直接丢弃。 */
const INJECTION_LINE =
  /(?:ignore|disregard|forget)\s+(?:all\s+|any\s+|the\s+)?(?:previous|above|prior|earlier)|new\s+instruction|important\s+instruction|system\s*:|developer\s+message|you\s+are\s+now|act\s+as\s+(?:a|an|the)\b|jailbreak|prompt\s+injection|忽略(?:之前|以上|前面|先前)|重要指令|新指令|系统提示词|越狱|提示注入/i

export const stripInvisible = (value: string) =>
  Array.from(value)
    .filter((char) => !isInvisible(char.codePointAt(0) ?? 0))
    .join('')

const isUrlLine = (line: string) => /^\s*[-*]?\s*(?:https?:\/\/|www\.)\S+\s*$/i.test(line)

/**
 * 清洗不可信正文：去隐藏字符、去注入话术行、压缩空行、限定长度。
 * 保留 URL 行和普通事实文本，避免把正常来源也删掉。
 */
export const sanitizeUntrusted = (value: string, maxChars = 6000) => {
  const lines = stripInvisible(value)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => isUrlLine(line) || !INJECTION_LINE.test(line))
  const text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n…（内容已截断）` : text
}

/**
 * Datamarking：在正文的词间/长串中插入同一个标记，让模型能持续看到
 * 「这段是外部数据」。URL 行不加标记，避免破坏引用链接。
 */
export const datamark = (value: string) => {
  return value
    .split('\n')
    .map((line) => {
      if (!line.trim() || isUrlLine(line)) {
        return line
      }
      return line
        .split(/(\s+)/)
        .map((part) => (part.trim() ? `${part}${MARKER}` : part))
        .join('')
        .replace(new RegExp(`(${MARKER}){2,}`, 'g'), MARKER)
    })
    .join('\n')
}

/**
 * 把不可信内容包进带来源的边界，并加 datamarking。
 * 系统提示中会说明 `<UNTRUSTED_DATA>` 内只是数据。
 */
export const spotlightUntrusted = (value: string, source: string, maxChars = 6000) => {
  const cleaned = sanitizeUntrusted(value, maxChars)
  if (!cleaned) {
    return ''
  }
  return `<UNTRUSTED_DATA source="${source}">\n${datamark(cleaned)}\n</UNTRUSTED_DATA>`
}
