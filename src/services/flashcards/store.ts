import {
  isReviewGrade,
  previewFlashcardReview,
  createFsrsCard,
  scheduleFlashcardReview,
} from './scheduler.js'
import { normalizeCardInput } from './preview.js'
import type {
  Flashcard,
  FlashcardInput,
  FlashcardReviewLog,
  FlashcardsSnapshot,
  FlashcardUpdate,
  ReviewGrade,
  ReviewPreview,
} from './types.js'

export const FLASHCARDS_STORAGE_KEY = 'vc-assistant:flashcards:v1'
const STORAGE_VERSION = 1
const DATE_KEYS = new Set(['dueAt', 'lastReviewAt', 'reviewTime'])
const EMPTY_SNAPSHOT: FlashcardsSnapshot = { cards: [], reviewLogs: [] }

let snapshot: FlashcardsSnapshot | null = null
const listeners = new Set<() => void>()
let storageListenerAttached = false

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isValidDate = (value: unknown): value is Date =>
  value instanceof Date && Number.isFinite(value.getTime())

const reviveDates = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(reviveDates)
  }
  if (!isRecord(value)) {
    return value
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      DATE_KEYS.has(key) && typeof item === 'string' ? new Date(item) : reviveDates(item),
    ])
  )
}

const isFsrsState = (value: Record<string, unknown>) =>
  isFiniteNumber(value.stability) &&
  isFiniteNumber(value.difficulty) &&
  (value.state === 0 || value.state === 1 || value.state === 2 || value.state === 3) &&
  (value.scheduleStatus === 'new' ||
    value.scheduleStatus === 'learning' ||
    value.scheduleStatus === 'review')

const isFsrsCard = (value: unknown): value is Flashcard['fsrs'] =>
  isRecord(value) &&
  isFsrsState(value) &&
  isValidDate(value.dueAt) &&
  (value.lastReviewAt === null || isValidDate(value.lastReviewAt)) &&
  typeof value.cardId === 'string' &&
  isFiniteNumber(value.reps) &&
  value.reps >= 0 &&
  isFiniteNumber(value.lapses) &&
  value.lapses >= 0 &&
  isFiniteNumber(value.scheduledDays) &&
  value.scheduledDays >= 0 &&
  isFiniteNumber(value.learningStep) &&
  value.learningStep >= 0

const isFlashcard = (value: unknown): value is Flashcard => {
  if (!isRecord(value)) {
    return false
  }
  return (
    typeof value.id === 'string' &&
    typeof value.front === 'string' &&
    value.front.length > 0 &&
    typeof value.back === 'string' &&
    value.back.length > 0 &&
    Array.isArray(value.tags) &&
    value.tags.every((tag) => typeof tag === 'string') &&
    (value.sourceMessageId === null || typeof value.sourceMessageId === 'string') &&
    isFiniteNumber(value.createdAt) &&
    isFsrsCard(value.fsrs) &&
    value.fsrs.cardId === value.id
  )
}

const isReviewLog = (value: unknown): value is FlashcardReviewLog =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.cardId === 'string' &&
  isReviewGrade(value.rating) &&
  isFsrsState(value) &&
  isValidDate(value.dueAt) &&
  (value.lastReviewAt === null || isValidDate(value.lastReviewAt)) &&
  isValidDate(value.reviewTime) &&
  isFiniteNumber(value.scheduledDays) &&
  value.scheduledDays >= 0 &&
  isFiniteNumber(value.learningStep) &&
  value.learningStep >= 0

const readSnapshot = (): FlashcardsSnapshot => {
  try {
    const raw = localStorage.getItem(FLASHCARDS_STORAGE_KEY)
    if (!raw) {
      return EMPTY_SNAPSHOT
    }
    const parsed = reviveDates(JSON.parse(raw) as unknown)
    if (
      !isRecord(parsed) ||
      parsed.version !== STORAGE_VERSION ||
      !Array.isArray(parsed.cards) ||
      !Array.isArray(parsed.reviewLogs)
    ) {
      return EMPTY_SNAPSHOT
    }
    const cards: Flashcard[] = []
    const cardIds = new Set<string>()
    for (const item of parsed.cards) {
      if (isFlashcard(item) && !cardIds.has(item.id)) {
        cards.push(item)
        cardIds.add(item.id)
      }
    }
    const reviewLogs = parsed.reviewLogs.filter(
      (item): item is FlashcardReviewLog => isReviewLog(item) && cardIds.has(item.cardId)
    )
    return { cards, reviewLogs }
  } catch {
    return EMPTY_SNAPSHOT
  }
}

const notify = () => {
  for (const listener of listeners) {
    listener()
  }
}

const handleStorage = (event: StorageEvent) => {
  if (event.key !== FLASHCARDS_STORAGE_KEY) {
    return
  }
  snapshot = readSnapshot()
  notify()
}

const ensureStorageListener = () => {
  if (storageListenerAttached || typeof window === 'undefined') {
    return
  }
  window.addEventListener('storage', handleStorage)
  storageListenerAttached = true
}

const commit = (next: FlashcardsSnapshot) => {
  try {
    localStorage.setItem(
      FLASHCARDS_STORAGE_KEY,
      JSON.stringify({ version: STORAGE_VERSION, ...next }, (_key, value: unknown) =>
        value instanceof Date ? value.toISOString() : value
      )
    )
  } catch (error) {
    throw new Error('闪卡保存失败：浏览器本地存储不可用或空间不足', { cause: error })
  }
  snapshot = next
  notify()
}

const createId = (prefix: 'card' | 'review') =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? `${prefix}-${crypto.randomUUID()}`
    : `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

export const getFlashcardsSnapshot = (): FlashcardsSnapshot => {
  snapshot ??= readSnapshot()
  return snapshot
}

/** 校验外部 JSON（ISO 日期字符串会被还原为 Date）；卡片结构非法时返回 null 而不是静默清空。 */
export const parseFlashcardsSnapshot = (value: unknown): FlashcardsSnapshot | null => {
  const revived = reviveDates(value)
  if (!isRecord(revived) || !Array.isArray(revived.cards)) {
    return null
  }
  if (revived.version !== undefined && revived.version !== STORAGE_VERSION) {
    return null
  }
  const rawLogs = revived.reviewLogs === undefined ? [] : revived.reviewLogs
  if (!Array.isArray(rawLogs)) {
    return null
  }
  const cards: Flashcard[] = []
  const cardIds = new Set<string>()
  for (const item of revived.cards) {
    if (!isFlashcard(item)) {
      return null
    }
    if (!cardIds.has(item.id)) {
      cards.push(item)
      cardIds.add(item.id)
    }
  }
  for (const item of rawLogs) {
    if (!isReviewLog(item)) {
      return null
    }
  }
  const reviewLogs = rawLogs.filter(
    (item): item is FlashcardReviewLog => isReviewLog(item) && cardIds.has(item.cardId)
  )
  return { cards, reviewLogs }
}

/** 全量快照恢复：整体替换闪卡与复习记录并通知订阅者。 */
export const replaceFlashcardsSnapshot = (next: FlashcardsSnapshot): void => {
  commit({ cards: next.cards, reviewLogs: next.reviewLogs })
}

export const getFlashcardsServerSnapshot = (): FlashcardsSnapshot => EMPTY_SNAPSHOT

export const subscribeFlashcards = (listener: () => void): (() => void) => {
  ensureStorageListener()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const saveFlashcards = async (inputs: readonly FlashcardInput[]): Promise<Flashcard[]> => {
  if (inputs.length === 0) {
    return []
  }
  const normalized = inputs.map(normalizeCardInput)
  const now = new Date()
  const cards = await Promise.all(
    normalized.map(async (input) => {
      const id = createId('card')
      return { ...input, id, fsrs: await createFsrsCard(id, now) }
    })
  )
  const current = getFlashcardsSnapshot()
  commit({ ...current, cards: [...current.cards, ...cards] })
  return cards
}

export const saveFlashcard = async (input: FlashcardInput): Promise<Flashcard> => {
  const [card] = await saveFlashcards([input])
  if (!card) {
    throw new Error('闪卡保存失败')
  }
  return card
}

export const updateFlashcard = (id: string, patch: FlashcardUpdate): Flashcard => {
  const current = getFlashcardsSnapshot()
  const existing = current.cards.find((card) => card.id === id)
  if (!existing) {
    throw new Error('卡片不存在或已被删除')
  }
  const input = normalizeCardInput({
    front: patch.front ?? existing.front,
    back: patch.back ?? existing.back,
    tags: patch.tags ?? existing.tags,
    sourceMessageId:
      patch.sourceMessageId === undefined ? existing.sourceMessageId : patch.sourceMessageId,
    createdAt: existing.createdAt,
  })
  const updated: Flashcard = { ...existing, ...input }
  commit({
    ...current,
    cards: current.cards.map((card) => (card.id === id ? updated : card)),
  })
  return updated
}

export const deleteFlashcard = (id: string): boolean => {
  const current = getFlashcardsSnapshot()
  if (!current.cards.some((card) => card.id === id)) {
    return false
  }
  commit({
    cards: current.cards.filter((card) => card.id !== id),
    reviewLogs: current.reviewLogs.filter((log) => log.cardId !== id),
  })
  return true
}

export const reviewFlashcard = async (
  id: string,
  grade: ReviewGrade,
  now = new Date()
): Promise<FlashcardReviewLog> => {
  if (!isReviewGrade(grade)) {
    throw new Error('复习评分无效')
  }
  const existing = getFlashcardsSnapshot().cards.find((card) => card.id === id)
  if (!existing) {
    throw new Error('卡片不存在或已被删除')
  }
  const result = await scheduleFlashcardReview(existing, grade, now)
  const current = getFlashcardsSnapshot()
  const latest = current.cards.find((card) => card.id === id)
  if (!latest) {
    throw new Error('卡片不存在或已被删除')
  }
  const log: FlashcardReviewLog = {
    ...result.revlog,
    id: createId('review'),
    cardId: id,
  }
  commit({
    cards: current.cards.map((card) => (card.id === id ? { ...card, fsrs: result.card } : card)),
    reviewLogs: [...current.reviewLogs, log],
  })
  return log
}

export const previewFlashcard = async (id: string, now = new Date()): Promise<ReviewPreview[]> => {
  const card = getFlashcardsSnapshot().cards.find((item) => item.id === id)
  if (!card) {
    throw new Error('卡片不存在或已被删除')
  }
  return previewFlashcardReview(card, now)
}

export const getDueFlashcards = (cards: readonly Flashcard[], now: Date): Flashcard[] =>
  cards
    .filter((card) => card.fsrs.dueAt.getTime() <= now.getTime())
    .sort(
      (left, right) =>
        left.fsrs.dueAt.getTime() - right.fsrs.dueAt.getTime() || left.createdAt - right.createdAt
    )

export const exportFlashcardsJson = (): string => {
  const current = getFlashcardsSnapshot()
  return JSON.stringify(
    {
      format: 'vc-assistant-flashcards',
      version: STORAGE_VERSION,
      exportedAt: new Date().toISOString(),
      ...current,
    },
    (_key, value: unknown) => (value instanceof Date ? value.toISOString() : value),
    2
  )
}
