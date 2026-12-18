import { getVisibleMessages } from './branches.js'
import { loadAllSessions } from './db.js'
import { getReplyText } from './reply.js'
import type { Session } from './types.js'

export type SessionSearchHit = {
  id: string
  title: string
  updatedAt: number
  snippet: string
  count: number
}

export type SessionSearchIndex = {
  search(query: string): SessionSearchHit[]
}

type Chunk = { text: string; lower: string }

type IndexedSession = {
  id: string
  title: string
  titleLower: string
  updatedAt: number
  chunks: Chunk[]
}

const SNIPPET_RADIUS = 24
const MAX_RESULTS = 50

const collapse = (value: string) => value.replace(/\s+/g, ' ').trim()

const chunksOf = (session: Session): Chunk[] => {
  const raw: string[] = []
  for (const message of getVisibleMessages(session)) {
    if (message.role === 'user') {
      if (message.content) {
        raw.push(message.content)
      }
      for (const file of message.files) {
        raw.push(file.name)
      }
    } else {
      const text = getReplyText(message)
      if (text) {
        raw.push(text)
      }
    }
  }
  const chunks: Chunk[] = []
  for (const item of raw) {
    const text = collapse(item)
    if (text) {
      chunks.push({ text, lower: text.toLowerCase() })
    }
  }
  return chunks
}

const findMatches = (chunks: Chunk[], needle: string): { snippet: string; count: number } => {
  let count = 0
  let snippet = ''
  for (const chunk of chunks) {
    let from = 0
    while (from <= chunk.lower.length - needle.length) {
      const at = chunk.lower.indexOf(needle, from)
      if (at < 0) {
        break
      }
      count += 1
      if (!snippet) {
        const start = Math.max(0, at - SNIPPET_RADIUS)
        const end = Math.min(chunk.text.length, at + needle.length + SNIPPET_RADIUS * 2)
        snippet = `${start > 0 ? '…' : ''}${chunk.text.slice(start, end)}${end < chunk.text.length ? '…' : ''}`
      }
      from = at + needle.length
    }
  }
  return { snippet, count }
}

const searchIndexed = (indexed: IndexedSession[], query: string): SessionSearchHit[] => {
  const needle = collapse(query).toLowerCase()
  if (!needle) {
    return []
  }
  const hits: SessionSearchHit[] = []
  for (const session of indexed) {
    const matches = findMatches(session.chunks, needle)
    const titleMatch = session.titleLower.includes(needle)
    const count = matches.count + (titleMatch ? 1 : 0)
    if (count === 0) {
      continue
    }
    hits.push({
      id: session.id,
      title: session.title,
      updatedAt: session.updatedAt,
      snippet: matches.snippet,
      count,
    })
  }
  return hits.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_RESULTS)
}

/** 读取全部会话（并用内存缓存覆盖未落盘版本）建立一次搜索索引；只搜索当前选中的分支。 */
export const buildSessionSearchIndex = async (
  cache: Readonly<Record<string, Session>>
): Promise<SessionSearchIndex> => {
  const sessions = await loadAllSessions()
  const byId = new Map(sessions.map((session) => [session.id, session]))
  for (const session of Object.values(cache)) {
    if (session.ephemeral) {
      continue
    }
    byId.set(session.id, session)
  }
  const indexed: IndexedSession[] = [...byId.values()].map((session) => ({
    id: session.id,
    title: session.title,
    titleLower: session.title.toLowerCase(),
    updatedAt: session.updatedAt,
    chunks: chunksOf(session),
  }))
  return { search: (query) => searchIndexed(indexed, query) }
}
