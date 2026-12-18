import { renderPlanMarkdown, renderWeeklyReviewMarkdown } from './markdown.js'
import type { ExamPlan, WeeklyReview } from './types.js'

export type WorkspaceExportResult = {
  path: string
  size: number
}

const safeId = (value: string): string =>
  value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'plan'

/** 写入 AgentTools 私有工作区；仅 Android App 的 AgentTools 插件可用。 */
export const exportExamPlan = async (
  plan: ExamPlan,
  review?: WeeklyReview
): Promise<WorkspaceExportResult> => {
  const { writeWorkspaceFile } = await import('../agent/tools.js')
  return writeWorkspaceFile(
    `plans/kaoyan-plan-${plan.startDate}-${safeId(plan.id)}.md`,
    renderPlanMarkdown(plan, review)
  )
}

export const exportWeeklyReview = async (
  review: WeeklyReview,
  plan?: ExamPlan
): Promise<WorkspaceExportResult> => {
  const { writeWorkspaceFile } = await import('../agent/tools.js')
  return writeWorkspaceFile(
    `plans/kaoyan-review-${review.weekStart}-${safeId(review.planId)}.md`,
    renderWeeklyReviewMarkdown(review, plan)
  )
}
