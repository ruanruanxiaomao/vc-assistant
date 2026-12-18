import { useId, useState, type FormEvent } from 'react'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { formatDateLabel, weekdayLabel } from '../../services/planner/dates.js'
import { formatMinutes } from '../../services/planner/format.js'
import type { CheckInInput, PlanDay } from '../../services/planner/types.js'
import { validateCheckInInput, type CheckInFormErrors } from '../../services/planner/validation.js'
import styles from './PlannerModule.module.css'

const completedTaskMinutes = (day: PlanDay): number =>
  day.tasks.reduce((total, task) => total + (task.completed ? task.minutes : 0), 0)

export const CheckInModal = ({
  day,
  onClose,
  onSave,
}: {
  day: PlanDay
  onClose: () => void
  onSave: (input: CheckInInput) => void
}) => {
  const formId = useId()
  const [actualMinutes, setActualMinutes] = useState(
    day.actualMinutes > 0 ? day.actualMinutes : completedTaskMinutes(day)
  )
  const [note, setNote] = useState(day.note)
  const [errors, setErrors] = useState<CheckInFormErrors>({})
  const [formError, setFormError] = useState('')

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors = validateCheckInInput({ actualMinutes, note })
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      return
    }
    try {
      onSave({ actualMinutes, note })
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '打卡失败，请重试')
    }
  }

  return (
    <Modal
      title={`${formatDateLabel(day.date)} ${weekdayLabel(day.date)} · 完成打卡`}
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
            保存打卡
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.form} onSubmit={handleSubmit} noValidate>
        <p className={styles.dialogHint}>
          计划 {formatMinutes(day.plannedMinutes)}，已勾选{' '}
          {day.tasks.filter((task) => task.completed).length}/{day.tasks.length} 项任务。
          未完成全部任务也可以打卡。
        </p>
        {formError ? (
          <p className={styles.formError} role="alert">
            {formError}
          </p>
        ) : null}
        <label className={styles.field}>
          <span>实际学习时长（分钟）</span>
          <input
            className={styles.input}
            type="number"
            min={0}
            max={1440}
            step={1}
            value={actualMinutes}
            aria-invalid={Boolean(errors.actualMinutes)}
            aria-describedby={errors.actualMinutes ? `${formId}-actual-error` : undefined}
            onChange={(event) => setActualMinutes(Number(event.target.value))}
          />
          {errors.actualMinutes ? (
            <span id={`${formId}-actual-error`} className={styles.fieldError}>
              {errors.actualMinutes}
            </span>
          ) : null}
        </label>
        <label className={styles.field}>
          <span>打卡备注</span>
          <textarea
            className={styles.textarea}
            rows={4}
            maxLength={500}
            value={note}
            placeholder="今天完成了什么？哪里需要调整？"
            aria-invalid={Boolean(errors.note)}
            aria-describedby={errors.note ? `${formId}-note-error` : undefined}
            onChange={(event) => setNote(event.target.value)}
          />
          <span className={styles.fieldHint}>最多 500 个字符</span>
          {errors.note ? (
            <span id={`${formId}-note-error`} className={styles.fieldError}>
              {errors.note}
            </span>
          ) : null}
        </label>
        <p className={styles.dialogHint}>打卡后修改任务会撤销当日打卡，以便重新确认实际时长。</p>
      </form>
    </Modal>
  )
}
