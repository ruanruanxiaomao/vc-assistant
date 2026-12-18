import { formatDateRange, formatLocalTimestamp, weekdayLabel } from './dates.js'
import { formatMinutes } from './format.js'
import type { ExamPlan, PlanDay, WeeklyReview } from './types.js'

const escapeCell = (value: string): string => value.replace(/\r?\n/g, '<br>').replace(/\|/g, '\\|')

const statusLabel = (day: PlanDay): string => {
  if (day.status === 'completed') {
    return '已完成'
  }
  if (day.status === 'unavailable') {
    return '不可用'
  }
  return '待完成'
}

const renderPlanTable = (plan: ExamPlan): string[] => {
  const lines = [
    '| 日期 | 星期 | 状态 | 计划时长 | 实际时长 | 任务 |',
    '| --- | --- | --- | ---: | ---: | --- |',
  ]
  for (const day of plan.days) {
    const tasks = day.tasks.length
      ? day.tasks
          .map((task) => `${task.completed ? '[x]' : '[ ]'} ${task.title}（${task.minutes} 分钟）`)
          .join('<br>')
      : '休息 / 不可用'
    lines.push(
      `| ${day.date} | ${weekdayLabel(day.date)} | ${statusLabel(day)} | ${day.plannedMinutes} 分钟 | ${
        day.status === 'completed' ? `${day.actualMinutes} 分钟` : '—'
      } | ${escapeCell(tasks)} |`
    )
    if (day.note) {
      lines.push(`| ${day.date} | 备注 |  |  |  | ${escapeCell(day.note)} |`)
    }
  }
  return lines
}

const renderReviewBody = (review: WeeklyReview): string[] => [
  '### 数据快照',
  '',
  `- 可学习日：${review.metrics.studyDays} 天`,
  `- 已打卡：${review.metrics.completedDays} 天`,
  `- 打卡完成率：${review.metrics.completionRate}%`,
  `- 计划总时长：${formatMinutes(review.metrics.plannedMinutes)}`,
  `- 已勾选任务时长：${formatMinutes(review.metrics.checkedOffMinutes)}`,
  `- 实际学习时长：${formatMinutes(review.metrics.actualMinutes)}`,
  '',
  '### 本周收获',
  '',
  review.wins || '未记录',
  '',
  '### 遇到的困难',
  '',
  review.challenges || '未记录',
  '',
  '### 下周调整',
  '',
  review.nextFocus || '未记录',
  '',
  `复盘更新时间：${formatLocalTimestamp(review.updatedAt)}`,
]

export const renderPlanMarkdown = (plan: ExamPlan, review?: WeeklyReview): string => {
  const subjectNames = new Map(plan.subjects.map((subject) => [subject.id, subject.name]))
  const lines = [
    '# 考研 7 天计划',
    '',
    '> 本文件由应用本地规划模块生成，日期计算与排期未调用 AI。',
    '',
    `- 计划周期：${plan.startDate} 至 ${plan.endDate}（${formatDateRange(plan.startDate, plan.endDate)}）`,
    `- 考试日期：${plan.examDate}`,
    `- 每日学习时长：${formatMinutes(plan.dailyMinutes)}`,
    `- 科目：${plan.subjects.map((subject) => subject.name).join('、')}`,
    `- 计划更新时间：${formatLocalTimestamp(plan.updatedAt)}`,
    '',
    '## 薄弱点',
    '',
  ]
  if (plan.weakPoints.length === 0) {
    lines.push('暂未记录薄弱点。')
  } else {
    for (const weakPoint of plan.weakPoints) {
      lines.push(`- ${subjectNames.get(weakPoint.subjectId) ?? '未知科目'}：${weakPoint.title}`)
    }
  }
  lines.push('', '## 不可用日期', '')
  if (plan.unavailableDates.length === 0) {
    lines.push('无。')
  } else {
    lines.push(...plan.unavailableDates.map((date) => `- ${date}（${weekdayLabel(date)}）`))
  }
  lines.push('', '## 每日安排', '', ...renderPlanTable(plan))
  if (review) {
    lines.push('', '## 周复盘', '', ...renderReviewBody(review))
  }
  return `${lines.join('\n')}\n`
}

export const renderWeeklyReviewMarkdown = (review: WeeklyReview, plan?: ExamPlan): string => {
  const lines = [
    '# 考研周复盘',
    '',
    `- 复盘周期：${review.weekStart} 至 ${review.weekEnd}`,
    '',
    ...renderReviewBody(review),
  ]
  if (plan) {
    lines.push('', '## 对应周计划', '', ...renderPlanTable(plan))
  }
  return `${lines.join('\n')}\n`
}
