import { useId, useState, type FormEvent } from 'react'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { formatDateRange } from '../../services/planner/dates.js'
import { formatMinutes } from '../../services/planner/format.js'
import { buildReviewMetrics } from '../../services/planner/review.js'
import type { ExamPlan, ReviewDraft, WeeklyReview } from '../../services/planner/types.js'
import { validateReviewDraft, type ReviewFormErrors } from '../../services/planner/validation.js'
import styles from './PlannerModule.module.css'

const reviewFields: Array<{
  key: keyof ReviewDraft
  label: string
  hint: string
  placeholder: string
}> = [
  {
    key: 'wins',
    label: '本周收获',
    hint: '记录已掌握的知识、稳定的习惯或值得保留的做法。',
    placeholder: '例如：高数错题正确率提高，连续三天完成了英语精读……',
  },
  {
    key: 'challenges',
    label: '遇到的困难',
    hint: '尽量写清场景，方便之后调整计划。',
    placeholder: '例如：专业课背诵时间总被挤占，晚上容易疲劳……',
  },
  {
    key: 'nextFocus',
    label: '下周调整',
    hint: '写下 1–3 个具体、可执行的调整。',
    placeholder: '例如：把专业课移到上午，每天减少 30 分钟任务量……',
  },
]

export const ReviewFormModal = ({
  plan,
  review,
  onClose,
  onSave,
}: {
  plan: ExamPlan
  review?: WeeklyReview
  onClose: () => void
  onSave: (draft: ReviewDraft) => void
}) => {
  const formId = useId()
  const [draft, setDraft] = useState<ReviewDraft>(() => ({
    wins: review?.wins ?? '',
    challenges: review?.challenges ?? '',
    nextFocus: review?.nextFocus ?? '',
  }))
  const [errors, setErrors] = useState<ReviewFormErrors>({})
  const [formError, setFormError] = useState('')
  const metrics = buildReviewMetrics(plan)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors = validateReviewDraft(draft)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      return
    }
    try {
      onSave(draft)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '复盘保存失败，请重试')
    }
  }

  return (
    <Modal
      title={`${formatDateRange(plan.startDate, plan.endDate)} · 周复盘`}
      closable
      onClose={onClose}
      className={styles.dialogModal}
      mainClassName={styles.dialogMain}
      footer={
        <>
          <Button variant="outlined" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" form={formId}>
            保存复盘
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.form} onSubmit={handleSubmit} noValidate>
        <div className={styles.reviewMetrics} aria-label="本周数据快照">
          <div>
            <strong>{metrics.completionRate}%</strong>
            <span>打卡完成率</span>
          </div>
          <div>
            <strong>
              {metrics.completedDays}/{metrics.studyDays}
            </strong>
            <span>已打卡天数</span>
          </div>
          <div>
            <strong>{formatMinutes(metrics.actualMinutes)}</strong>
            <span>实际学习</span>
          </div>
          <div>
            <strong>{formatMinutes(metrics.checkedOffMinutes)}</strong>
            <span>勾选任务</span>
          </div>
        </div>
        <p className={styles.dialogHint}>
          保存时会以当前计划数据刷新复盘快照，不调用 AI 生成内容。
        </p>
        {formError ? (
          <p className={styles.formError} role="alert">
            {formError}
          </p>
        ) : null}
        {reviewFields.map((field) => (
          <label key={field.key} className={styles.field}>
            <span>{field.label}</span>
            <textarea
              className={styles.textarea}
              rows={4}
              maxLength={1000}
              value={draft[field.key]}
              placeholder={field.placeholder}
              aria-invalid={Boolean(errors[field.key])}
              aria-describedby={errors[field.key] ? `${formId}-${field.key}-error` : undefined}
              onChange={(event) =>
                setDraft((current) => ({ ...current, [field.key]: event.target.value }))
              }
            />
            <span className={styles.fieldHint}>{field.hint}</span>
            {errors[field.key] ? (
              <span id={`${formId}-${field.key}-error`} className={styles.fieldError}>
                {errors[field.key]}
              </span>
            ) : null}
          </label>
        ))}
      </form>
    </Modal>
  )
}
