export type MemoryType = 'preference' | 'fact' | 'project' | 'event' | 'procedure'

export type MemoryEntry = {
  id: string
  text: string
  type: MemoryType
  keywords: string[]
  sourceSessionId?: string
  sourceMessageId?: string
  createdAt: number
  updatedAt: number
  lastUsedAt?: number
  useCount: number
  pinned: boolean
  enabled: boolean
  supersedesId?: string
  invalidatedAt?: number
}

export type MemoryCandidate = {
  action: 'add' | 'update' | 'delete'
  type: MemoryType
  text: string
  existingId?: string
}

export type MemoryMode = 'off' | 'manual' | 'auto'
