import { addDays, diffInDays, isDateString, parseLocalDate, todayLocalDate } from './dates.js'
import { PLAN_DAY_COUNT, type PlanDraft, type ReviewDraft } from './types.js'

export type PlanFormErrors = Partial<
  Record<
    'examDate' | 'startDate' | 'dailyMinutes' | 'subjects' | 'weakPoints' | 'unavailableDates',
    string
  >
>

export type ReviewFormErrors = Partial<Record<'wins' | 'challenges' | 'nextFocus', string>>

export type CheckInFormErrors = Partial<Record<'actualMinutes' | 'note', string>>

const normalizedName = (value: string) => value.trim().toLocaleLowerCase('zh-CN')

export const validatePlanDraft = (
  draft: PlanDraft,
  options: { isEditing: boolean; today?: string }
): PlanFormErrors => {
  const errors: PlanFormErrors = {}
  const today = options.today ?? todayLocalDate()

  if (!parseLocalDate(draft.examDate)) {
    errors.examDate = '请选择有效的考试日期'
  } else if (diffInDays(draft.examDate, today) < 0) {
    errors.examDate = '考试日期不能早于今天'
  }

  if (!parseLocalDate(draft.startDate)) {
    errors.startDate = '请选择有效的计划开始日期'
  } else if (!options.isEditing && diffInDays(draft.startDate, today) < 0) {
    errors.startDate = '新计划不能从过去的日期开始'
  }

  if (
    !Number.isInteger(draft.dailyMinutes) ||
    draft.dailyMinutes < 15 ||
    draft.dailyMinutes > 960 ||
    draft.dailyMinutes % 15 !== 0
  ) {
    errors.dailyMinutes = '每日时长须为 15–960 分钟，且是 15 的倍数'
  }

  const subjectNames = draft.subjects.map((subject) => normalizedName(subject.name)).filter(Boolean)
  if (draft.subjects.length < 1 || draft.subjects.length > 12) {
    errors.subjects = '请添加 1–12 个科目'
  } else if (
    draft.subjects.some((subject) => !subject.name.trim() || subject.name.trim().length > 24)
  ) {
    errors.subjects = '科目名称须为 1–24 个字符'
  } else if (new Set(subjectNames).size !== subjectNames.length) {
    errors.subjects = '科目名称不能重复'
  }

  const subjectIds = new Set(draft.subjects.map((subject) => subject.id))
  const weakPointKeys = new Set<string>()
  if (draft.weakPoints.length > 30) {
    errors.weakPoints = '薄弱点最多添加 30 个'
  } else {
    for (const weakPoint of draft.weakPoints) {
      const title = weakPoint.title.trim()
      if (!subjectIds.has(weakPoint.subjectId)) {
        errors.weakPoints = '薄弱点关联的科目已不存在，请重新选择'
        break
      }
      if (!title || title.length > 80) {
        errors.weakPoints = '薄弱点须为 1–80 个字符'
        break
      }
      const key = `${weakPoint.subjectId}:${normalizedName(title)}`
      if (weakPointKeys.has(key)) {
        errors.weakPoints = '同一科目下不能添加重复薄弱点'
        break
      }
      weakPointKeys.add(key)
    }
  }

  const unavailableDates = new Set<string>()
  if (draft.unavailableDates.length > 90) {
    errors.unavailableDates = '不可用日期最多添加 90 个'
  } else {
    for (const value of draft.unavailableDates) {
      if (!isDateString(value) || !parseLocalDate(value)) {
        errors.unavailableDates = '请选择有效的不可用日期'
        break
      }
      if (unavailableDates.has(value)) {
        errors.unavailableDates = '不可用日期不能重复'
        break
      }
      unavailableDates.add(value)
    }
  }

  if (!errors.examDate && !errors.startDate) {
    const endDate = addDays(draft.startDate, PLAN_DAY_COUNT - 1)
    if (diffInDays(endDate, draft.examDate) >= 0) {
      errors.startDate = '7 天计划须在考试日期前结束，请提前开始日期'
    }
    if (!errors.unavailableDates) {
      for (const value of draft.unavailableDates) {
        if (diffInDays(value, draft.startDate) < 0 || diffInDays(value, draft.examDate) >= 0) {
          errors.unavailableDates = '不可用日期须在计划开始日至考试前一天之间'
          break
        }
      }
      const availableDays = Array.from({ length: PLAN_DAY_COUNT }, (_, index) =>
        addDays(draft.startDate, index)
      ).filter((value) => !unavailableDates.has(value))
      if (availableDays.length === 0) {
        errors.unavailableDates = '7 天内至少需要保留一个可学习日'
      }
    }
  }

  return errors
}

export const validateReviewDraft = (draft: ReviewDraft): ReviewFormErrors => {
  const errors: ReviewFormErrors = {}
  const fields: Array<keyof ReviewDraft> = ['wins', 'challenges', 'nextFocus']
  for (const field of fields) {
    if (draft[field].length > 1000) {
      errors[field] = '内容不能超过 1000 个字符'
    }
  }
  if (fields.every((field) => !draft[field].trim())) {
    errors.nextFocus = '请至少记录一项收获、困难或下周调整'
  }
  return errors
}

export const validateCheckInInput = (input: {
  actualMinutes: number
  note: string
}): CheckInFormErrors => {
  const errors: CheckInFormErrors = {}
  if (
    !Number.isInteger(input.actualMinutes) ||
    input.actualMinutes < 0 ||
    input.actualMinutes > 1440
  ) {
    errors.actualMinutes = '实际时长须为 0–1440 分钟的整数'
  }
  if (input.note.length > 500) {
    errors.note = '打卡备注不能超过 500 个字符'
  }
  return errors
}
