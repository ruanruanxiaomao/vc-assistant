import { useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import {
  addDays,
  diffInDays,
  formatDateLabel,
  parseLocalDate,
  todayLocalDate,
  weekdayLabel,
} from '../../services/planner/dates.js'
import { createEmptyPlanDraft, createPlannerId, planToDraft } from '../../services/planner/plan.js'
import type { ExamPlan, PlanDraft, WeakPoint } from '../../services/planner/types.js'
import { validatePlanDraft, type PlanFormErrors } from '../../services/planner/validation.js'
import styles from './PlannerModule.module.css'

const cloneDraft = (draft: PlanDraft): PlanDraft => ({
  ...draft,
  subjects: draft.subjects.map((subject) => ({ ...subject })),
  weakPoints: draft.weakPoints.map((weakPoint) => ({ ...weakPoint })),
  unavailableDates: [...draft.unavailableDates],
})

const FieldError = ({ id, message }: { id: string; message?: string }) =>
  message ? (
    <span id={id} className={styles.fieldError}>
      {message}
    </span>
  ) : null

export const PlanFormModal = ({
  plan,
  initialDraft,
  onClose,
  onSaved,
}: {
  plan?: ExamPlan
  initialDraft?: PlanDraft
  onClose: () => void
  onSaved: (draft: PlanDraft) => void
}) => {
  const formId = useId()
  const [today] = useState(todayLocalDate)
  const [draft, setDraft] = useState<PlanDraft>(() =>
    plan ? planToDraft(plan) : cloneDraft(initialDraft ?? createEmptyPlanDraft(today))
  )
  const [subjectName, setSubjectName] = useState('')
  const [weakTitle, setWeakTitle] = useState('')
  const [weakSubjectId, setWeakSubjectId] = useState(draft.subjects[0]?.id ?? '')
  const [unavailableDate, setUnavailableDate] = useState('')
  const [errors, setErrors] = useState<PlanFormErrors>({})
  const [formError, setFormError] = useState('')

  const selectedWeakSubjectId = draft.subjects.some((subject) => subject.id === weakSubjectId)
    ? weakSubjectId
    : ''
  const latestStartDate = parseLocalDate(draft.examDate) ? addDays(draft.examDate, -7) : undefined
  const latestUnavailableDate = parseLocalDate(draft.examDate)
    ? addDays(draft.examDate, -1)
    : undefined

  const addSubject = () => {
    const name = subjectName.trim()
    if (!name) {
      setErrors((current) => ({ ...current, subjects: '请输入科目名称' }))
      return
    }
    if (name.length > 24) {
      setErrors((current) => ({ ...current, subjects: '科目名称不能超过 24 个字符' }))
      return
    }
    if (draft.subjects.length >= 12) {
      setErrors((current) => ({ ...current, subjects: '最多添加 12 个科目' }))
      return
    }
    if (
      draft.subjects.some(
        (subject) => subject.name.toLocaleLowerCase('zh-CN') === name.toLocaleLowerCase('zh-CN')
      )
    ) {
      setErrors((current) => ({ ...current, subjects: '科目名称不能重复' }))
      return
    }
    const id = createPlannerId()
    setDraft((current) => ({
      ...current,
      subjects: [...current.subjects, { id, name }],
    }))
    setWeakSubjectId((current) => current || id)
    setSubjectName('')
    setErrors((current) => ({ ...current, subjects: undefined }))
  }

  const handleSubjectKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      addSubject()
    }
  }

  const removeSubject = (subjectId: string) => {
    setDraft((current) => ({
      ...current,
      subjects: current.subjects.filter((subject) => subject.id !== subjectId),
      weakPoints: current.weakPoints.filter((weakPoint) => weakPoint.subjectId !== subjectId),
    }))
    if (weakSubjectId === subjectId) {
      setWeakSubjectId(draft.subjects.find((subject) => subject.id !== subjectId)?.id ?? '')
    }
  }

  const addWeakPoint = () => {
    const title = weakTitle.trim()
    if (!selectedWeakSubjectId) {
      setErrors((current) => ({ ...current, weakPoints: '请先选择关联科目' }))
      return
    }
    if (!title) {
      setErrors((current) => ({ ...current, weakPoints: '请输入薄弱点内容' }))
      return
    }
    if (title.length > 80) {
      setErrors((current) => ({ ...current, weakPoints: '薄弱点不能超过 80 个字符' }))
      return
    }
    if (draft.weakPoints.length >= 30) {
      setErrors((current) => ({ ...current, weakPoints: '最多添加 30 个薄弱点' }))
      return
    }
    if (
      draft.weakPoints.some(
        (weakPoint) =>
          weakPoint.subjectId === selectedWeakSubjectId &&
          weakPoint.title.toLocaleLowerCase('zh-CN') === title.toLocaleLowerCase('zh-CN')
      )
    ) {
      setErrors((current) => ({ ...current, weakPoints: '同一科目下不能添加重复薄弱点' }))
      return
    }
    const weakPoint: WeakPoint = {
      id: createPlannerId(),
      subjectId: selectedWeakSubjectId,
      title,
    }
    setDraft((current) => ({ ...current, weakPoints: [...current.weakPoints, weakPoint] }))
    setWeakTitle('')
    setErrors((current) => ({ ...current, weakPoints: undefined }))
  }

  const addUnavailableDate = () => {
    if (!parseLocalDate(draft.startDate) || !parseLocalDate(draft.examDate)) {
      setErrors((current) => ({ ...current, unavailableDates: '请先选择有效的计划与考试日期' }))
      return
    }
    if (!parseLocalDate(unavailableDate)) {
      setErrors((current) => ({ ...current, unavailableDates: '请选择有效的不可用日期' }))
      return
    }
    if (
      diffInDays(unavailableDate, draft.startDate) < 0 ||
      diffInDays(unavailableDate, draft.examDate) >= 0
    ) {
      setErrors((current) => ({
        ...current,
        unavailableDates: '不可用日期须在计划开始日至考试前一天之间',
      }))
      return
    }
    if (draft.unavailableDates.includes(unavailableDate)) {
      setErrors((current) => ({ ...current, unavailableDates: '该日期已添加' }))
      return
    }
    if (draft.unavailableDates.length >= 90) {
      setErrors((current) => ({ ...current, unavailableDates: '最多添加 90 个不可用日期' }))
      return
    }
    setDraft((current) => ({
      ...current,
      unavailableDates: [...current.unavailableDates, unavailableDate].sort(),
    }))
    setUnavailableDate('')
    setErrors((current) => ({ ...current, unavailableDates: undefined }))
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors = validatePlanDraft(draft, { isEditing: Boolean(plan), today })
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      return
    }
    try {
      onSaved(draft)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '计划保存失败，请重试')
    }
  }

  const errorMessages = Object.values(errors).filter((message): message is string =>
    Boolean(message)
  )

  return (
    <Modal
      title={plan ? '编辑 7 天计划' : initialDraft ? '规划下一周' : '制定 7 天计划'}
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
            保存计划
          </Button>
        </>
      }
    >
      <form id={formId} className={styles.form} onSubmit={handleSubmit} noValidate>
        <p className={styles.dialogHint}>
          所有日期、冲突和任务分配均在本地计算。计划保存在当前浏览器，不调用模型。
        </p>
        {formError ? (
          <p className={styles.formError} role="alert">
            {formError}
          </p>
        ) : null}
        {errorMessages.length > 0 ? (
          <div className={styles.formError} role="alert">
            <strong>请检查以下内容：</strong>
            <ul>
              {errorMessages.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className={styles.formGrid}>
          <label className={styles.field}>
            <span>考试日期</span>
            <input
              className={styles.input}
              type="date"
              min={today}
              value={draft.examDate}
              aria-invalid={Boolean(errors.examDate)}
              aria-describedby={errors.examDate ? `${formId}-exam-error` : undefined}
              onChange={(event) =>
                setDraft((current) => ({ ...current, examDate: event.target.value }))
              }
            />
            <FieldError id={`${formId}-exam-error`} message={errors.examDate} />
          </label>
          <label className={styles.field}>
            <span>计划开始日期</span>
            <input
              className={styles.input}
              type="date"
              min={plan ? undefined : today}
              max={latestStartDate}
              value={draft.startDate}
              aria-invalid={Boolean(errors.startDate)}
              aria-describedby={errors.startDate ? `${formId}-start-error` : undefined}
              onChange={(event) =>
                setDraft((current) => ({ ...current, startDate: event.target.value }))
              }
            />
            <FieldError id={`${formId}-start-error`} message={errors.startDate} />
          </label>
          <label className={styles.field}>
            <span>每日学习时长（分钟）</span>
            <input
              className={styles.input}
              type="number"
              min={15}
              max={960}
              step={15}
              value={draft.dailyMinutes}
              aria-invalid={Boolean(errors.dailyMinutes)}
              aria-describedby={
                errors.dailyMinutes ? `${formId}-minutes-error` : `${formId}-minutes-hint`
              }
              onChange={(event) =>
                setDraft((current) => ({ ...current, dailyMinutes: Number(event.target.value) }))
              }
            />
            <span id={`${formId}-minutes-hint`} className={styles.fieldHint}>
              15–960 分钟，且必须是 15 的倍数
            </span>
            <FieldError id={`${formId}-minutes-error`} message={errors.dailyMinutes} />
          </label>
        </div>

        <section className={styles.formSection}>
          <div className={styles.sectionHeading}>
            <h3>科目</h3>
            <span>{draft.subjects.length}/12</span>
          </div>
          <div className={styles.addRow}>
            <input
              className={styles.input}
              type="text"
              maxLength={24}
              value={subjectName}
              placeholder="输入科目名称，如：高等数学"
              aria-label="新科目名称"
              aria-invalid={Boolean(errors.subjects)}
              onChange={(event) => setSubjectName(event.target.value)}
              onKeyDown={handleSubjectKeyDown}
            />
            <Button variant="outlined" onClick={addSubject}>
              添加科目
            </Button>
          </div>
          <FieldError id={`${formId}-subjects-error`} message={errors.subjects} />
          <div className={styles.chipList}>
            {draft.subjects.map((subject) => (
              <Button
                key={subject.id}
                size="s"
                variant="outlined"
                className={styles.chipButton}
                aria-label={`移除科目 ${subject.name}`}
                onClick={() => removeSubject(subject.id)}
              >
                {subject.name} <span aria-hidden="true">×</span>
              </Button>
            ))}
          </div>
        </section>

        <section className={styles.formSection}>
          <div className={styles.sectionHeading}>
            <h3>薄弱点</h3>
            <span>{draft.weakPoints.length}/30</span>
          </div>
          <div className={styles.addRow}>
            <select
              className={styles.select}
              value={selectedWeakSubjectId}
              aria-label="薄弱点关联科目"
              onChange={(event) => setWeakSubjectId(event.target.value)}
            >
              {draft.subjects.length === 0 ? <option value="">请先添加科目</option> : null}
              {draft.subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
            <input
              className={styles.input}
              type="text"
              maxLength={80}
              value={weakTitle}
              placeholder="如：级数审敛法应用不熟练"
              aria-label="新薄弱点内容"
              aria-invalid={Boolean(errors.weakPoints)}
              onChange={(event) => setWeakTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  addWeakPoint()
                }
              }}
            />
            <Button variant="outlined" onClick={addWeakPoint}>
              添加
            </Button>
          </div>
          <FieldError id={`${formId}-weak-error`} message={errors.weakPoints} />
          <div className={styles.chipList}>
            {draft.weakPoints.map((weakPoint) => (
              <Button
                key={weakPoint.id}
                size="s"
                variant="outlined"
                className={styles.chipButton}
                aria-label={`移除薄弱点 ${weakPoint.title}`}
                onClick={() =>
                  setDraft((current) => ({
                    ...current,
                    weakPoints: current.weakPoints.filter((entry) => entry.id !== weakPoint.id),
                  }))
                }
              >
                {draft.subjects.find((subject) => subject.id === weakPoint.subjectId)?.name}｜
                {weakPoint.title} <span aria-hidden="true">×</span>
              </Button>
            ))}
          </div>
        </section>

        <section className={styles.formSection}>
          <div className={styles.sectionHeading}>
            <h3>不可用日期</h3>
            <span>{draft.unavailableDates.length}/90</span>
          </div>
          <div className={styles.addRow}>
            <input
              className={styles.input}
              type="date"
              min={draft.startDate || today}
              max={latestUnavailableDate}
              value={unavailableDate}
              aria-label="新不可用日期"
              aria-invalid={Boolean(errors.unavailableDates)}
              onChange={(event) => setUnavailableDate(event.target.value)}
            />
            <Button variant="outlined" onClick={addUnavailableDate}>
              添加日期
            </Button>
          </div>
          <FieldError id={`${formId}-unavailable-error`} message={errors.unavailableDates} />
          <div className={styles.chipList}>
            {draft.unavailableDates.map((date) => (
              <Button
                key={date}
                size="s"
                variant="outlined"
                className={styles.chipButton}
                aria-label={`移除不可用日期 ${date}`}
                onClick={() =>
                  setDraft((current) => ({
                    ...current,
                    unavailableDates: current.unavailableDates.filter((entry) => entry !== date),
                  }))
                }
              >
                {formatDateLabel(date)} {weekdayLabel(date)} <span aria-hidden="true">×</span>
              </Button>
            ))}
          </div>
          <p className={styles.fieldHint}>
            落在当前 7 天内的日期会自动变为休息日，不安排学习任务。
          </p>
        </section>
      </form>
    </Modal>
  )
}
