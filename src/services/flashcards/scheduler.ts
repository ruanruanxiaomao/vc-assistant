import {
  DefaultScheduler,
  Rating,
  type DefaultScheduler as FsrsScheduler,
  type DefaultSchedulerCard,
  type DefaultSchedulerRevlog,
} from 'ts-fsrs'
import type { Flashcard, ReviewGrade, ReviewPreview } from './types.js'

export const REVIEW_OPTIONS = [
  { grade: Rating.Again, label: 'Again', hint: '忘记' },
  { grade: Rating.Hard, label: 'Hard', hint: '困难' },
  { grade: Rating.Good, label: 'Good', hint: '记得' },
  { grade: Rating.Easy, label: 'Easy', hint: '简单' },
] as const

let schedulerPromise: Promise<FsrsScheduler<'FSRS-6'>> | null = null

const getScheduler = () => {
  schedulerPromise ??= DefaultScheduler({
    version: 'FSRS-6',
    desiredRetention: 0.9,
    enableFuzz: false,
  })
  return schedulerPromise
}

export const isReviewGrade = (value: unknown): value is ReviewGrade =>
  value === Rating.Again || value === Rating.Hard || value === Rating.Good || value === Rating.Easy

export const createFsrsCard = async (
  cardId: string,
  now: Date
): Promise<DefaultSchedulerCard<'FSRS-6'>> => {
  const scheduler = await getScheduler()
  return scheduler.newCard({ cardId, now })
}

export const previewFlashcardReview = async (
  card: Flashcard,
  now: Date
): Promise<ReviewPreview[]> => {
  const scheduler = await getScheduler()
  return Array.from(scheduler.preview({ card: card.fsrs, now }), (item) => ({
    grade: item.grade,
    dueAt: item.card.dueAt,
    intervalDays: (item.card.dueAt.getTime() - now.getTime()) / 86_400_000,
  }))
}

export const scheduleFlashcardReview = async (
  card: Flashcard,
  grade: ReviewGrade,
  now: Date
): Promise<{
  card: DefaultSchedulerCard<'FSRS-6'>
  revlog: DefaultSchedulerRevlog<'FSRS-6'>
}> => {
  const scheduler = await getScheduler()
  return scheduler.review({ card: card.fsrs, grade, now })
}
