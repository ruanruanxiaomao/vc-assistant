import { addDays, diffInDays, todayLocalDate } from './dates.js'
import {
  PLAN_DAY_COUNT,
  type ExamPlan,
  type PlanDay,
  type PlanDraft,
  type PlanTask,
  type Subject,
  type WeakPoint,
} from './types.js'
import { validatePlanDraft } from './validation.js'

const DEFAULT_SUBJECTS = ['数学', '英语', '政治', '专业课']
const TASK_BLOCK_MINUTES = 90
const TIME_STEP_MINUTES = 15

export const createPlannerId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

export const createEmptyPlanDraft = (today = todayLocalDate()): PlanDraft => ({
  examDate: addDays(today, 180),
  startDate: today,
  dailyMinutes: 180,
  subjects: DEFAULT_SUBJECTS.map((name) => ({ id: createPlannerId(), name })),
  weakPoints: [],
  unavailableDates: [],
})

export const planToDraft = (plan: ExamPlan): PlanDraft => ({
  examDate: plan.examDate,
  startDate: plan.startDate,
  dailyMinutes: plan.dailyMinutes,
  subjects: plan.subjects.map((subject) => ({ ...subject })),
  weakPoints: plan.weakPoints.map((weakPoint) => ({ ...weakPoint })),
  unavailableDates: [...plan.unavailableDates],
})

export const createNextWeekDraft = (plan: ExamPlan, today = todayLocalDate()): PlanDraft => {
  const draft = planToDraft(plan)
  const followingWeek = addDays(plan.startDate, PLAN_DAY_COUNT)
  draft.startDate = diffInDays(followingWeek, today) < 0 ? today : followingWeek
  draft.unavailableDates = draft.unavailableDates.filter(
    (value) => diffInDays(value, draft.startDate) >= 0 && diffInDays(value, draft.examDate) < 0
  )
  return draft
}

const taskSignature = (tasks: PlanTask[]): string =>
  tasks.map((task) => `${task.id}:${task.subjectName}:${task.title}:${task.minutes}`).join('|')

const buildTasks = (draft: PlanDraft, date: string, dayIndex: number): PlanTask[] => {
  const weakPointCount = (subjectId: string) =>
    draft.weakPoints.filter((weakPoint) => weakPoint.subjectId === subjectId).length
  const orderedSubjects = [...draft.subjects].sort(
    (left, right) =>
      weakPointCount(right.id) - weakPointCount(left.id) ||
      left.name.localeCompare(right.name, 'zh-CN')
  )
  const offset = dayIndex % orderedSubjects.length
  const rotatedSubjects = [...orderedSubjects.slice(offset), ...orderedSubjects.slice(0, offset)]
  const slotsBySubject = new Map<string, number>()
  const totalSlots = draft.dailyMinutes / TIME_STEP_MINUTES
  for (let index = 0; index < totalSlots; index += 1) {
    const subject = rotatedSubjects[index % rotatedSubjects.length]
    slotsBySubject.set(subject.id, (slotsBySubject.get(subject.id) ?? 0) + 1)
  }

  return rotatedSubjects.flatMap((subject) => {
    const minutes = (slotsBySubject.get(subject.id) ?? 0) * TIME_STEP_MINUTES
    if (minutes === 0) {
      return []
    }
    const subjectWeakPoints = draft.weakPoints.filter(
      (weakPoint) => weakPoint.subjectId === subject.id
    )
    const blockCount = Math.ceil(minutes / TASK_BLOCK_MINUTES)
    return Array.from({ length: blockCount }, (_, blockIndex): PlanTask => {
      const weakPoint = subjectWeakPoints[blockIndex % subjectWeakPoints.length]
      const blockMinutes = Math.min(TASK_BLOCK_MINUTES, minutes - blockIndex * TASK_BLOCK_MINUTES)
      const focus = weakPoint ? weakPoint.title : '基础巩固与错题回顾'
      const blockLabel = blockCount > 1 ? `（${blockIndex + 1}/${blockCount}）` : ''
      return {
        id: `${date}-${subject.id}-${blockIndex + 1}`,
        subjectId: subject.id,
        subjectName: subject.name,
        title: `${subject.name}｜${focus}${blockLabel}`,
        minutes: blockMinutes,
        weakPointId: weakPoint?.id ?? null,
        completed: false,
      }
    })
  })
}

const mergePreviousDay = (day: PlanDay, previous?: PlanDay): PlanDay => {
  if (!previous || day.status === 'unavailable') {
    return day
  }
  const previousTasks = new Map(previous.tasks.map((task) => [task.id, task]))
  const tasks = day.tasks.map((task) => {
    const oldTask = previousTasks.get(task.id)
    const unchanged =
      oldTask &&
      oldTask.subjectName === task.subjectName &&
      oldTask.title === task.title &&
      oldTask.minutes === task.minutes
    return unchanged ? { ...task, completed: oldTask.completed } : task
  })
  const unchangedDay = taskSignature(tasks) === taskSignature(previous.tasks)
  if (!unchangedDay || previous.status === 'unavailable') {
    return { ...day, tasks }
  }
  return {
    ...day,
    tasks,
    status: previous.status,
    actualMinutes: previous.actualMinutes,
    completedAt: previous.completedAt,
    note: previous.note,
  }
}

/** 纯本地、确定性的 7 天排期；不请求模型或网络。 */
export const generateSevenDayPlan = (draft: PlanDraft, previous?: ExamPlan): ExamPlan => {
  const errors = validatePlanDraft(draft, { isEditing: Boolean(previous) })
  const firstError = Object.values(errors)[0]
  if (firstError) {
    throw new Error(firstError)
  }
  const now = Date.now()
  const unavailable = new Set(draft.unavailableDates)
  const previousDays = new Map(previous?.days.map((day) => [day.date, day]))
  const days = Array.from({ length: PLAN_DAY_COUNT }, (_, index): PlanDay => {
    const date = addDays(draft.startDate, index)
    const isAvailable = !unavailable.has(date)
    const tasks = isAvailable ? buildTasks(draft, date, index) : []
    const plannedMinutes = isAvailable ? tasks.reduce((total, task) => total + task.minutes, 0) : 0
    if (isAvailable && plannedMinutes !== draft.dailyMinutes) {
      throw new Error('本地排期校验失败，请调整科目或每日时长')
    }
    return mergePreviousDay(
      {
        date,
        status: isAvailable ? 'pending' : 'unavailable',
        plannedMinutes,
        actualMinutes: 0,
        completedAt: null,
        note: '',
        tasks,
      },
      previousDays.get(date)
    )
  })

  return {
    id: previous?.id ?? createPlannerId(),
    examDate: draft.examDate,
    startDate: draft.startDate,
    endDate: addDays(draft.startDate, PLAN_DAY_COUNT - 1),
    subjects: draft.subjects.map((subject: Subject) => ({ ...subject })),
    dailyMinutes: draft.dailyMinutes,
    weakPoints: draft.weakPoints.map((weakPoint: WeakPoint) => ({ ...weakPoint })),
    unavailableDates: [...draft.unavailableDates].sort(),
    days,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  }
}
