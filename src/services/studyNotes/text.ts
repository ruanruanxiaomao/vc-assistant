import lunr from 'lunr'
import type { StudyNoteTextChunk } from './types.js'

export const STUDY_NOTES_CHUNK_SIZE = 500
export const STUDY_NOTES_CHUNK_OVERLAP = 80
export const STUDY_NOTES_SNIPPET_SIZE = 400
export const STUDY_NOTES_MAX_RESULTS = 3

const HAN_RUN = /^\p{Script=Han}+$/u
const HAN_CHARACTER = /^\p{Script=Han}$/u
const TOKEN_PATTERN = /\p{Script=Han}+|[\p{L}\p{N}]+(?:[’'_-][\p{L}\p{N}]+)*/gu
const MAX_WARNINGS = 20
const MAX_SNIPPET_TERMS = 64

/** 仅做文本规范化；不解析或渲染 Markdown/HTML。 */
export const normalizeStudyText = (text: string) => text.normalize('NFKC').replace(/\r\n?/g, '\n')

/**
 * 中文连续字串转换为相邻字二元组，英文和数字保留为词元。
 * 单字仍可建立词元，便于检索只有一个汉字的标题或标签。
 */
export const tokenizeStudyNotes = (input?: null | string | object | object[]): lunr.Token[] => {
  const source = Array.isArray(input) ? input.join(' ') : input == null ? '' : String(input)
  const normalized = normalizeStudyText(source).toLowerCase()
  const tokens: lunr.Token[] = []

  for (const match of normalized.matchAll(TOKEN_PATTERN)) {
    const value = match[0]
    if (!HAN_RUN.test(value)) {
      tokens.push(new lunr.Token(value, {}))
      continue
    }

    const characters = Array.from(value)
    if (characters.length === 1) {
      tokens.push(new lunr.Token(characters[0], {}))
      continue
    }
    for (let index = 0; index < characters.length - 1; index += 1) {
      tokens.push(new lunr.Token(characters[index] + characters[index + 1], {}))
    }
  }

  return tokens
}

export const isSingleHanCharacter = (value: string) => HAN_CHARACTER.test(value)

/** 按 Unicode 码点切片，避免截断 emoji 等代理对。 */
export const chunkStudyNoteContent = (
  content: string,
  chunkSize = STUDY_NOTES_CHUNK_SIZE,
  overlap = STUDY_NOTES_CHUNK_OVERLAP
): StudyNoteTextChunk[] => {
  if (!Number.isInteger(chunkSize) || chunkSize <= 0) {
    throw new Error('资料切片大小必须为正整数')
  }
  if (!Number.isInteger(overlap) || overlap < 0 || overlap >= chunkSize) {
    throw new Error('资料切片重叠必须小于切片大小')
  }

  const characters = Array.from(normalizeStudyText(content))
  if (characters.length === 0) {
    return []
  }

  const chunks: StudyNoteTextChunk[] = []
  const step = chunkSize - overlap
  for (let start = 0; start < characters.length; start += step) {
    const end = Math.min(start + chunkSize, characters.length)
    chunks.push({ text: characters.slice(start, end).join(''), start, end })
    if (end === characters.length) {
      break
    }
  }
  return chunks
}

export const getStudyNoteTitle = (path: string, content: string) => {
  const fileName = path.replace(/\\/g, '/').split('/').at(-1) ?? path
  const fallback = fileName.replace(/\.(?:txt|md)$/i, '').trim() || '未命名资料'

  if (!/\.md$/i.test(fileName)) {
    return fallback.slice(0, 120)
  }

  const heading = content.match(/^[ \t]{0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/m)?.[1]
  const title = heading?.replace(/[ \t]+/g, ' ').trim() || fallback
  return title.slice(0, 120)
}

export type StudyNoteSnippet = {
  text: string
  start: number
  end: number
}

/** 在最佳匹配附近截取约 400 字，同时保留准确的码点范围。 */
export const createStudyNoteSnippetExcerpt = (
  content: string,
  queryTerms: string[],
  size = STUDY_NOTES_SNIPPET_SIZE
): StudyNoteSnippet => {
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error('引用片段大小必须为正整数')
  }
  const characters = Array.from(content)
  if (characters.length <= size) {
    return { text: content, start: 0, end: characters.length }
  }

  const normalized = content.toLowerCase()
  const terms = Array.from(new Set(queryTerms.filter(Boolean)))
    .sort((left, right) => right.length - left.length)
    .slice(0, MAX_SNIPPET_TERMS)
  const utf16Offsets = new Map<number, number>()
  let utf16Offset = 0
  for (let index = 0; index < characters.length; index += 1) {
    utf16Offsets.set(utf16Offset, index)
    utf16Offset += characters[index].length
  }
  utf16Offsets.set(utf16Offset, characters.length)

  const candidates = new Set<number>()
  for (const term of terms) {
    let offset = normalized.indexOf(term)
    while (offset >= 0 && candidates.size < 1000) {
      candidates.add(utf16Offsets.get(offset) ?? Array.from(content.slice(0, offset)).length)
      offset = normalized.indexOf(term, offset + Math.max(1, Array.from(term).length))
    }
  }

  let bestOffset = candidates.values().next().value ?? 0
  let bestHits = -1
  for (const candidate of candidates) {
    const windowStart = Math.max(0, candidate - Math.floor(size / 2))
    const windowEnd = Math.min(characters.length, windowStart + size)
    const windowStartUtf16 = utf16Offsets.get(windowStart) ?? content.length
    const windowEndUtf16 = utf16Offsets.get(windowEnd) ?? content.length
    let hits = 0
    for (const term of terms) {
      const offset = normalized.indexOf(term, windowStartUtf16)
      if (offset >= 0 && offset < windowEndUtf16) {
        hits += 1
      }
    }
    if (hits > bestHits) {
      bestHits = hits
      bestOffset = candidate
    }
  }

  const longestTerm = Array.from(terms[0] ?? '').length
  const desiredStart = bestOffset - Math.floor((size - longestTerm) / 2)
  const start = Math.max(0, Math.min(desiredStart, characters.length - size))
  const end = start + size
  const slice = characters.slice(start, end).join('')
  const leadingWhitespace = slice.match(/^\s*/)?.[0] ?? ''
  const snippet = slice.trim()
  const snippetStart = start + Array.from(leadingWhitespace).length
  const snippetEnd = snippetStart + Array.from(snippet).length
  return {
    text: `${start > 0 ? '…' : ''}${snippet}${end < characters.length ? '…' : ''}`,
    start: snippetStart,
    end: snippetEnd,
  }
}

export const limitStudyNoteWarnings = (warnings: string[]) => warnings.slice(0, MAX_WARNINGS)
