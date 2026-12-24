import { create } from 'zustand'
import { diffInDays, isDateString, todayLocalDate } from './dates.js'
import { createPlannerId, generateSevenDayPlan } from './plan.js'
import { buildReviewMetrics } from './review.js'
import {
  PLAN_DAY_COUNT,
  type CheckInInput,
  type ExamPlan,
  type PlanDay,
  type PlanDraft,
  type PlannerSnapshot,
  type WeeklyReview,
  type ReviewDraft,
} from './types.js'
import { validateCheckInInput, validateReviewDraft } from './validation.js'

const STORAGE_KEY = 'vc-assistant:exam-planner:v1'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string')

const isExamPlan = (value: unknown): value is ExamPlan => {
  if (!isRecord(value)) {
    return false
  }
  const subjects = value.subjects
  const weakPoints = value.weakPoints
  const days = value.days
  return (
    typeof value.id === 'string' &&
    isDateString(value.examDate) &&
    isDateString(value.startDate) &&
    isDateString(value.endDate) &&
    isFiniteNumber(value.dailyMinutes) &&
    isStringArray(value.unavailableDates) &&
    isFiniteNumber(value.createdAt) &&
    isFiniteNumber(value.updatedAt) &&
    Array.isArray(subjects) &&
    subjects.length > 0 &&
    subjects.every(
      (subject) =>
        isRecord(subject) && typeof subject.id === 'string' && typeof subject.name === 'string'
    ) &&
    Array.isArray(weakPoints) &&
    weakPoints.every(
      (weakPoint) =>
        isRecord(weakPoint) &&
        typeof weakPoint.id === 'string' &&
        typeof weakPoint.subjectId === 'string' &&
        typeof weakPoint.title === 'string'
    ) &&
    Array.isArray(days) &&
    days.length === PLAN_DAY_COUNT &&
    days.every(
      (day) =>
        isRecord(day) &&
        isDateString(day.date) &&
        (day.status === 'pending' || day.status === 'completed' || day.status === 'unavailable') &&
        isFiniteNumber(day.plannedMinutes) &&
        isFiniteNumber(day.actualMinutes) &&
        (day.completedAt === null || isFiniteNumber(day.completedAt)) &&
        typeof day.note === 'string' &&
        Array.isArray(day.tasks) &&
        day.tasks.every(
          (task) =>
            isRecord(task) &&
            typeof task.id === 'string' &&
            typeof task.subjectId === 'string' &&
            typeof task.subjectName === 'string' &&
            typeof task.title === 'string' &&
            isFiniteNumber(task.minutes) &&
            (task.weakPointId === null || typeof task.weakPointId === 'string') &&
            typeof task.completed === 'boolean'
        )
    )
  )
}

const isWeeklyReview = (value: unknown): value is WeeklyReview => {
  if (!isRecord(value) || !isRecord(value.metrics)) {
    return false
  }
  const metrics = value.metrics
  return (
    typeof value.id === 'string' &&
    typeof value.planId === 'string' &&
    isDateString(value.weekStart) &&
    isDateString(value.weekEnd) &&
    isFiniteNumber(metrics.studyDays) &&
    isFiniteNumber(metrics.completedDays) &&
    isFiniteNumber(metrics.plannedMinutes) &&
    isFiniteNumber(metrics.checkedOffMinutes) &&
    isFiniteNumber(metrics.actualMinutes) &&
    isFiniteNumber(metrics.completionRate) &&
    typeof value.wins === 'string' &&
    typeof value.challenges === 'string' &&
    typeof value.nextFocus === 'string' &&
    isFiniteNumber(value.createdAt) &&
    isFiniteNumber(value.updatedAt)
  )
}

const emptySnapshot = (): PlannerSnapshot => ({
  version: 1,
  plans: [],
  reviews: [],
  activePlanId: null,
})

/** 校验计划表快照结构；格式不符返回 null，供全量快照导入前拒绝坏文件。 */
export const parsePlannerSnapshot = (parsed: unknown): PlannerSnapshot | null => {
  if (!isRecord(parsed) || parsed.version !== 1) {
    return null
  }
  if (
    (parsed.plans !== undefined && !Array.isArray(parsed.plans)) ||
    (parsed.reviews !== undefined && !Array.isArray(parsed.reviews))
  ) {
    return null
  }
  const rawPlans = (parsed.plans ?? []) as unknown[]
  if (!rawPlans.every(isExamPlan)) {
    return null
  }
  const plans = rawPlans
  const planIds = new Set(plans.map((plan) => plan.id))
  const rawReviews = (parsed.reviews ?? []) as unknown[]
  if (!rawReviews.every(isWeeklyReview)) {
    return null
  }
  const reviews = rawReviews.filter((review) => planIds.has(review.planId))
  const activePlanId =
    typeof parsed.activePlanId === 'string' && planIds.has(parsed.activePlanId)
      ? parsed.activePlanId
      : (plans.at(-1)?.id ?? null)
  return { version: 1, plans, reviews, activePlanId }
}

const loadSnapshot = (): PlannerSnapshot => {
  try {
    if (typeof localStorage === 'undefined') {
      return emptySnapshot()
    }
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as unknown
    return parsePlannerSnapshot(parsed) ?? emptySnapshot()
  } catch {
    return emptySnapshot()
  }
}

export const usePlanner = create<PlannerSnapshot>(() => loadSnapshot())

const commit = (update: (state: PlannerSnapshot) => PlannerSnapshot) => {
  usePlanner.setState((state) => {
    const next = update(state)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      throw new Error('无法保存到本地存储，请检查存储空间或浏览器权限')
    }
    return next
  })
}

/** 全量快照恢复：整体替换计划与复盘并持久化。 */
export const replacePlannerSnapshot = (snapshot: PlannerSnapshot): void => {
  commit(() => snapshot)
}

const firstError = (errors: Record<string, string | undefined>): string | null =>
  Object.values(errors).find((message): message is string => Boolean(message)) ?? null

const requirePlanDay = (plan: ExamPlan, date: string): PlanDay => {
  const day = plan.days.find((entry) => entry.date === date)
  if (!day) {
    throw new Error('该日期不在当前 7 天计划中')
  }
  return day
}

export const saveExamPlan = (draft: PlanDraft, planId?: string): ExamPlan => {
  const state = usePlanner.getState()
  const previous = planId ? state.plans.find((plan) => plan.id === planId) : undefined
  if (planId && !previous) {
    throw new Error('要编辑的计划已不存在，请刷新后重试')
  }
  const plan = generateSevenDayPlan(draft, previous)
  const overlappingPlan = state.plans.find(
    (entry) =>
      entry.id !== plan.id && plan.startDate <= entry.endDate && plan.endDate >= entry.startDate
  )
  if (overlappingPlan) {
    throw new Error('计划周期与已有周计划重叠，请选择其他开始日期')
  }
  commit((current) => ({
    ...current,
    plans: previous
      ? current.plans.map((entry) => (entry.id === plan.id ? plan : entry))
      : [...current.plans, plan],
    activePlanId: plan.id,
  }))
  return plan
}

export const setActivePlan = (planId: string) => {
  if (!usePlanner.getState().plans.some((plan) => plan.id === planId)) {
    throw new Error('计划不存在')
  }
  if (usePlanner.getState().activePlanId === planId) {
    return
  }
  commit((state) => ({ ...state, activePlanId: planId }))
}

export const togglePlanTask = (planId: string, date: string, taskId: string) => {
  commit((state) => {
    const plan = state.plans.find((entry) => entry.id === planId)
    if (!plan) {
      throw new Error('计划不存在')
    }
    const day = requirePlanDay(plan, date)
    if (day.status === 'unavailable') {
      throw new Error('不可用日期不能打卡')
    }
    if (diffInDays(date, todayLocalDate()) > 0) {
      throw new Error('不能为未来日期打卡')
    }
    if (!day.tasks.some((task) => task.id === taskId)) {
      throw new Error('学习任务不存在')
    }
    const wasCompleted = day.status === 'completed'
    return {
      ...state,
      plans: state.plans.map((entry) =>
        entry.id === planId
          ? {
              ...entry,
              updatedAt: Date.now(),
              days: entry.days.map((entryDay) =>
                entryDay.date === date
                  ? {
                      ...entryDay,
                      tasks: entryDay.tasks.map((task) =>
                        task.id === taskId ? { ...task, completed: !task.completed } : task
                      ),
                      status: wasCompleted ? 'pending' : entryDay.status,
                      completedAt: wasCompleted ? null : entryDay.completedAt,
                      actualMinutes: wasCompleted ? 0 : entryDay.actualMinutes,
                    }
                  : entryDay
              ),
            }
          : entry
      ),
    }
  })
}

export const checkInPlanDay = (planId: string, date: string, input: CheckInInput) => {
  const errors = firstError(validateCheckInInput(input))
  if (errors) {
    throw new Error(errors)
  }
  commit((state) => {
    const plan = state.plans.find((entry) => entry.id === planId)
    if (!plan) {
      throw new Error('计划不存在')
    }
    const day = requirePlanDay(plan, date)
    if (day.status === 'unavailable') {
      throw new Error('不可用日期不能打卡')
    }
    if (diffInDays(date, todayLocalDate()) > 0) {
      throw new Error('不能为未来日期打卡')
    }
    return {
      ...state,
      plans: state.plans.map((entry) =>
        entry.id === planId
          ? {
              ...entry,
              updatedAt: Date.now(),
              days: entry.days.map((entryDay) =>
                entryDay.date === date
                  ? {
                      ...entryDay,
                      status: 'completed',
                      actualMinutes: input.actualMinutes,
                      completedAt: Date.now(),
                      note: input.note.trim(),
                    }
                  : entryDay
              ),
            }
          : entry
      ),
    }
  })
}

export const undoPlanDayCheckIn = (planId: string, date: string) => {
  commit((state) => {
    const plan = state.plans.find((entry) => entry.id === planId)
    if (!plan) {
      throw new Error('计划不存在')
    }
    const day = requirePlanDay(plan, date)
    if (day.status === 'unavailable') {
      throw new Error('不可用日期不能撤销打卡')
    }
    if (day.status !== 'completed') {
      return state
    }
    return {
      ...state,
      plans: state.plans.map((entry) =>
        entry.id === planId
          ? {
              ...entry,
              updatedAt: Date.now(),
              days: entry.days.map((entryDay) =>
                entryDay.date === date
                  ? {
                      ...entryDay,
                      status: 'pending',
                      actualMinutes: 0,
                      completedAt: null,
                    }
                  : entryDay
              ),
            }
          : entry
      ),
    }
  })
}

export const saveWeeklyReview = (planId: string, draft: ReviewDraft): WeeklyReview => {
  const errors = firstError(validateReviewDraft(draft))
  if (errors) {
    throw new Error(errors)
  }
  const plan = usePlanner.getState().plans.find((entry) => entry.id === planId)
  if (!plan) {
    throw new Error('计划不存在')
  }
  const previous = usePlanner.getState().reviews.find((review) => review.planId === planId)
  const now = Date.now()
  const review: WeeklyReview = {
    id: previous?.id ?? createPlannerId(),
    planId,
    weekStart: plan.startDate,
    weekEnd: plan.endDate,
    metrics: buildReviewMetrics(plan),
    wins: draft.wins.trim(),
    challenges: draft.challenges.trim(),
    nextFocus: draft.nextFocus.trim(),
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  }
  commit((state) => ({
    ...state,
    activePlanId: planId,
    reviews: previous
      ? state.reviews.map((entry) => (entry.id === review.id ? review : entry))
      : [...state.reviews, review],
  }))
  return review
}
