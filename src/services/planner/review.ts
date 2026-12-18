import type { ExamPlan, ReviewMetrics } from './types.js'

const percentage = (completed: number, total: number): number =>
  total === 0 ? 0 : Math.round((completed / total) * 100)

export const buildReviewMetrics = (plan: ExamPlan): ReviewMetrics => {
  const studyDays = plan.days.filter((day) => day.status !== 'unavailable')
  const completedDays = studyDays.filter((day) => day.status === 'completed')
  const plannedMinutes = studyDays.reduce((total, day) => total + day.plannedMinutes, 0)
  const checkedOffMinutes = plan.days.reduce(
    (total, day) =>
      total +
      day.tasks.reduce((dayTotal, task) => dayTotal + (task.completed ? task.minutes : 0), 0),
    0
  )
  const actualMinutes = plan.days.reduce((total, day) => total + day.actualMinutes, 0)
  return {
    studyDays: studyDays.length,
    completedDays: completedDays.length,
    plannedMinutes,
    checkedOffMinutes,
    actualMinutes,
    completionRate: percentage(completedDays.length, studyDays.length),
  }
}
