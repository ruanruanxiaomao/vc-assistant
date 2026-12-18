export const PLAN_DAY_COUNT = 7

export type Subject = {
  id: string
  name: string
}

export type WeakPoint = {
  id: string
  subjectId: string
  title: string
}

export type PlanTask = {
  id: string
  subjectId: string
  subjectName: string
  title: string
  minutes: number
  weakPointId: string | null
  completed: boolean
}

export type PlanDayStatus = 'pending' | 'completed' | 'unavailable'

export type PlanDay = {
  date: string
  status: PlanDayStatus
  plannedMinutes: number
  actualMinutes: number
  completedAt: number | null
  note: string
  tasks: PlanTask[]
}

export type ExamPlan = {
  id: string
  examDate: string
  startDate: string
  endDate: string
  subjects: Subject[]
  dailyMinutes: number
  weakPoints: WeakPoint[]
  unavailableDates: string[]
  days: PlanDay[]
  createdAt: number
  updatedAt: number
}

export type PlanDraft = {
  examDate: string
  startDate: string
  subjects: Subject[]
  dailyMinutes: number
  weakPoints: WeakPoint[]
  unavailableDates: string[]
}

export type CheckInInput = {
  actualMinutes: number
  note: string
}

export type ReviewMetrics = {
  studyDays: number
  completedDays: number
  plannedMinutes: number
  checkedOffMinutes: number
  actualMinutes: number
  completionRate: number
}

export type WeeklyReview = {
  id: string
  planId: string
  weekStart: string
  weekEnd: string
  metrics: ReviewMetrics
  wins: string
  challenges: string
  nextFocus: string
  createdAt: number
  updatedAt: number
}

export type ReviewDraft = {
  wins: string
  challenges: string
  nextFocus: string
}

export type PlannerSnapshot = {
  version: 1
  plans: ExamPlan[]
  reviews: WeeklyReview[]
  activePlanId: string | null
}
