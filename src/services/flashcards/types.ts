import type { DefaultSchedulerCard, DefaultSchedulerRevlog, Grade } from 'ts-fsrs'

export type Flashcard = {
  id: string
  front: string
  back: string
  tags: string[]
  sourceMessageId: string | null
  createdAt: number
  fsrs: DefaultSchedulerCard<'FSRS-6'>
}

export type FlashcardInput = Omit<Flashcard, 'id' | 'fsrs'>

export type FlashcardUpdate = Partial<
  Pick<FlashcardInput, 'front' | 'back' | 'tags' | 'sourceMessageId'>
>

export type FlashcardDraft = FlashcardInput & {
  previewId: string
}

export type FlashcardReviewLog = DefaultSchedulerRevlog<'FSRS-6'> & {
  id: string
  cardId: string
}

export type FlashcardsSnapshot = {
  cards: Flashcard[]
  reviewLogs: FlashcardReviewLog[]
}

export type ReviewGrade = Grade

export type ReviewPreview = {
  grade: ReviewGrade
  dueAt: Date
  intervalDays: number
}
