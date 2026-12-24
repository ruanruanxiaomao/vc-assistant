import clsx from 'clsx'
import { useEffect, useId, useState, type CSSProperties } from 'react'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import {
  diffInDays,
  formatDateLabel,
  formatDateRange,
  formatLocalTimestamp,
  relativeDateLabel,
  todayLocalDate,
  weekdayLabel,
} from '../../services/planner/dates.js'
import { exportExamPlan, exportWeeklyReview } from '../../services/planner/export.js'
import { formatMinutes } from '../../services/planner/format.js'
import { createNextWeekDraft } from '../../services/planner/plan.js'
import { buildReviewMetrics } from '../../services/planner/review.js'
import {
  checkInPlanDay,
  saveExamPlan,
  saveWeeklyReview,
  setActivePlan,
  togglePlanTask,
  undoPlanDayCheckIn,
  usePlanner,
} from '../../services/planner/store.js'
import type {
  CheckInInput,
  ExamPlan,
  PlanDay,
  PlanDraft,
  ReviewDraft,
} from '../../services/planner/types.js'
import { CheckInModal } from './CheckInModal.js'
import { PlanFormModal } from './PlanFormModal.js'
import { ReviewFormModal } from './ReviewFormModal.js'
import styles from './PlannerModule.module.css'

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : '操作失败，请重试'

const useToday = (): string => {
  const [today, setToday] = useState(todayLocalDate)
  useEffect(() => {
    const refresh = () => setToday(todayLocalDate())
    const timer = window.setInterval(refresh, 60_000)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  return today
}

const dayStatusText = (day: PlanDay, today: string): string => {
  if (day.status === 'unavailable') {
    return '不可用'
  }
  if (day.status === 'completed') {
    return '已打卡'
  }
  if (diffInDays(day.date, today) > 0) {
    return '待开始'
  }
  if (diffInDays(day.date, today) < 0) {
    return '未打卡'
  }
  return '待打卡'
}

export const PlannerPanel = () => {
  const today = useToday()
  const tabsId = useId()
  const plans = usePlanner((state) => state.plans)
  const reviews = usePlanner((state) => state.reviews)
  const activePlanId = usePlanner((state) => state.activePlanId)
  const activePlan = plans.find((plan) => plan.id === activePlanId)
  const review = reviews.find((entry) => entry.planId === activePlanId)
  const [tab, setTab] = useState<'plan' | 'review'>('plan')
  const [planForm, setPlanForm] = useState<{
    plan?: ExamPlan
    initialDraft?: PlanDraft
  } | null>(null)
  const [reviewFormOpen, setReviewFormOpen] = useState(false)
  const [checkInDay, setCheckInDay] = useState<PlanDay | null>(null)
  const [exporting, setExporting] = useState<'plan' | 'review' | null>(null)

  const metrics = activePlan ? buildReviewMetrics(activePlan) : null
  const sortedPlans = [...plans].sort((left, right) =>
    right.startDate.localeCompare(left.startDate)
  )
  const countdown = activePlan ? diffInDays(activePlan.examDate, today) : null

  const handleSavePlan = (draft: PlanDraft) => {
    saveExamPlan(draft, planForm?.plan?.id)
    setPlanForm(null)
    setTab('plan')
    showToast(planForm?.plan ? '计划已更新，未变化的打卡记录已保留' : '7 天计划已保存')
  }

  const handleSaveReview = (draft: ReviewDraft) => {
    if (!activePlan) {
      return
    }
    saveWeeklyReview(activePlan.id, draft)
    setReviewFormOpen(false)
    showToast('周复盘已保存，数据快照已刷新')
  }

  const handleSaveCheckIn = (input: CheckInInput) => {
    if (!activePlan || !checkInDay) {
      return
    }
    checkInPlanDay(activePlan.id, checkInDay.date, input)
    setCheckInDay(null)
    showToast('打卡成功，今天的学习记录已保存')
  }

  const handleTaskToggle = (day: PlanDay, taskId: string) => {
    if (!activePlan) {
      return
    }
    const resetCheckIn = day.status === 'completed'
    try {
      togglePlanTask(activePlan.id, day.date, taskId)
      showToast(resetCheckIn ? '任务已修改，当日打卡已撤销，请重新确认' : '任务进度已更新')
    } catch (error) {
      showToast(errorText(error))
    }
  }

  const handleExportPlan = async () => {
    if (!activePlan) {
      return
    }
    setExporting('plan')
    try {
      const result = await exportExamPlan(activePlan, review)
      showToast(`Markdown 已导出到 ${result.path}`)
    } catch (error) {
      showToast(errorText(error))
    } finally {
      setExporting(null)
    }
  }

  const handleExportReview = async () => {
    if (!activePlan || !review) {
      return
    }
    setExporting('review')
    try {
      const result = await exportWeeklyReview(review, activePlan)
      showToast(`Markdown 已导出到 ${result.path}`)
    } catch (error) {
      showToast(errorText(error))
    } finally {
      setExporting(null)
    }
  }

  return (
    <section className={styles.planner} aria-label="考研计划与周复盘">
      <header className={styles.panelHeader}>
        <div>
          <p className={styles.eyebrow}>本地规划 · 日期计算不调用 AI</p>
          <h2>考研计划与周复盘</h2>
          <p className={styles.intro}>把考试目标拆成可执行的 7 天，用打卡和复盘持续调整。</p>
        </div>
        <div className={styles.headerActions}>
          {activePlan ? (
            <>
              <Button variant="outlined" onClick={() => setPlanForm({ plan: activePlan })}>
                编辑本周
              </Button>
              <Button
                onClick={() =>
                  setPlanForm({ initialDraft: createNextWeekDraft(activePlan, today) })
                }
              >
                新一周
              </Button>
              <Button variant="outlined" disabled={exporting !== null} onClick={handleExportPlan}>
                {exporting === 'plan' ? '导出中…' : '导出 Markdown'}
              </Button>
            </>
          ) : (
            <Button onClick={() => setPlanForm({})}>制定 7 天计划</Button>
          )}
        </div>
      </header>

      {sortedPlans.length > 1 && activePlan ? (
        <label className={styles.planSwitcher}>
          <span>当前周计划</span>
          <select
            className={styles.select}
            value={activePlan.id}
            onChange={(event) => {
              try {
                setActivePlan(event.target.value)
              } catch (error) {
                showToast(errorText(error))
              }
            }}
          >
            {sortedPlans.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {formatDateRange(plan.startDate, plan.endDate)}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {!activePlan || !metrics || countdown === null ? (
        <div className={styles.empty}>
          <div className={styles.emptyMark} aria-hidden="true">
            7
          </div>
          <h3>从这一周开始</h3>
          <p>设置考试日期、科目、每日时长和不可用日期，立即生成本地 7 天计划。</p>
          <Button onClick={() => setPlanForm({})}>开始规划</Button>
          <ul>
            <li>自动避开不可用日期</li>
            <li>薄弱点获得优先任务分配</li>
            <li>支持每日打卡与周复盘</li>
          </ul>
        </div>
      ) : (
        <>
          <div className={styles.summaryGrid}>
            <div className={styles.summaryCard}>
              <span>考试倒计时</span>
              <strong>
                {countdown < 0 ? '已结束' : countdown === 0 ? '今天' : `${countdown} 天`}
              </strong>
              <small>{activePlan.examDate}</small>
            </div>
            <div className={styles.summaryCard}>
              <span>每日学习</span>
              <strong>{formatMinutes(activePlan.dailyMinutes)}</strong>
              <small>{activePlan.subjects.map((subject) => subject.name).join(' · ')}</small>
            </div>
            <div className={clsx(styles.summaryCard, styles.progressCard)}>
              <span>本周打卡</span>
              <strong>
                {metrics.completedDays}/{metrics.studyDays} 天
              </strong>
              <small>完成率 {metrics.completionRate}%</small>
              <span
                className={styles.progressRing}
                style={
                  {
                    '--ring-progress': `${Math.max(0, Math.min(100, metrics.completionRate)) * 3.6}deg`,
                  } as CSSProperties
                }
                aria-hidden="true"
              >
                <span>{metrics.completionRate}%</span>
              </span>
            </div>
            <div className={styles.summaryCard}>
              <span>实际学习</span>
              <strong>{formatMinutes(metrics.actualMinutes)}</strong>
              <small>计划 {formatMinutes(metrics.plannedMinutes)}</small>
            </div>
          </div>

          <div className={styles.tabs} role="tablist" aria-label="计划视图">
            <Button
              role="tab"
              variant={tab === 'plan' ? 'primary' : 'outlined'}
              aria-selected={tab === 'plan'}
              aria-controls={`${tabsId}-plan-panel`}
              id={`${tabsId}-plan-tab`}
              onClick={() => setTab('plan')}
            >
              7 天计划
            </Button>
            <Button
              role="tab"
              variant={tab === 'review' ? 'primary' : 'outlined'}
              aria-selected={tab === 'review'}
              aria-controls={`${tabsId}-review-panel`}
              id={`${tabsId}-review-tab`}
              onClick={() => setTab('review')}
            >
              每周复盘
            </Button>
          </div>

          {tab === 'plan' ? (
            <div
              id={`${tabsId}-plan-panel`}
              role="tabpanel"
              aria-labelledby={`${tabsId}-plan-tab`}
              className={styles.tabPanel}
            >
              <div className={styles.sectionHeader}>
                <div>
                  <h3>{formatDateRange(activePlan.startDate, activePlan.endDate)}</h3>
                  <p>勾选任务记录进度；今天和过去日期可以打卡。</p>
                </div>
                <span>
                  {activePlan.weakPoints.length} 个薄弱点 · {activePlan.unavailableDates.length}{' '}
                  个不可用日期
                </span>
              </div>
              <div className={styles.dayList}>
                {activePlan.days.map((day) => {
                  const isFuture = diffInDays(day.date, today) > 0
                  const completedTasks = day.tasks.filter((task) => task.completed).length
                  return (
                    <article
                      key={day.date}
                      className={clsx(
                        styles.dayCard,
                        day.status === 'completed' && styles.dayCompleted,
                        day.status === 'unavailable' && styles.dayUnavailable
                      )}
                    >
                      <header className={styles.dayHeader}>
                        <div>
                          <strong>{formatDateLabel(day.date)}</strong>
                          <span>
                            {weekdayLabel(day.date)} · {relativeDateLabel(day.date, today)}
                          </span>
                        </div>
                        <span
                          className={clsx(
                            styles.badge,
                            day.status === 'completed'
                              ? styles.badgeCompleted
                              : day.status === 'unavailable'
                                ? styles.badgeUnavailable
                                : styles.badgePending
                          )}
                        >
                          {dayStatusText(day, today)}
                        </span>
                      </header>
                      {day.tasks.length > 0 ? (
                        <div className={styles.taskList}>
                          {day.tasks.map((task) => (
                            <label key={task.id} className={styles.taskRow}>
                              <input
                                type="checkbox"
                                checked={task.completed}
                                disabled={isFuture}
                                aria-label={`${task.title}，${task.minutes} 分钟`}
                                onChange={() => handleTaskToggle(day, task.id)}
                              />
                              <span
                                className={clsx(
                                  styles.taskTitle,
                                  task.completed && styles.taskCompleted
                                )}
                              >
                                {task.title}
                              </span>
                              <span className={styles.taskMinutes}>{task.minutes} 分钟</span>
                            </label>
                          ))}
                        </div>
                      ) : (
                        <p className={styles.restDay}>今天不安排学习，留作休息或处理其他事务。</p>
                      )}
                      <footer className={styles.dayFooter}>
                        <div>
                          <span>
                            计划 {formatMinutes(day.plannedMinutes)} · 勾选 {completedTasks}/
                            {day.tasks.length}
                          </span>
                          {day.status === 'completed' ? (
                            <small>
                              实际 {formatMinutes(day.actualMinutes)} ·{' '}
                              {day.completedAt === null
                                ? '时间未知'
                                : formatLocalTimestamp(day.completedAt)}
                            </small>
                          ) : (
                            <small>{isFuture ? '到期后可打卡' : '尚未打卡'}</small>
                          )}
                        </div>
                        {day.status === 'unavailable' ? null : day.status === 'completed' ? (
                          <Button
                            size="s"
                            variant="outlined"
                            onClick={() => {
                              try {
                                undoPlanDayCheckIn(activePlan.id, day.date)
                                showToast('已撤销当日打卡')
                              } catch (error) {
                                showToast(errorText(error))
                              }
                            }}
                          >
                            撤销打卡
                          </Button>
                        ) : (
                          <Button
                            size="s"
                            variant={isFuture ? 'outlined' : 'primary'}
                            disabled={isFuture}
                            onClick={() => setCheckInDay(day)}
                          >
                            完成打卡
                          </Button>
                        )}
                      </footer>
                      {day.note ? <p className={styles.dayNote}>备注：{day.note}</p> : null}
                    </article>
                  )
                })}
              </div>
            </div>
          ) : (
            <div
              id={`${tabsId}-review-panel`}
              role="tabpanel"
              aria-labelledby={`${tabsId}-review-tab`}
              className={styles.tabPanel}
            >
              <div className={styles.sectionHeader}>
                <div>
                  <h3>{formatDateRange(activePlan.startDate, activePlan.endDate)} 复盘</h3>
                  <p>复盘内容由你填写，计划数据仅保存在本地。</p>
                </div>
                <div className={styles.inlineActions}>
                  {review ? (
                    <Button
                      variant="outlined"
                      disabled={exporting !== null}
                      onClick={handleExportReview}
                    >
                      {exporting === 'review' ? '导出中…' : '导出复盘'}
                    </Button>
                  ) : null}
                  <Button onClick={() => setReviewFormOpen(true)}>
                    {review ? '编辑复盘' : '写本周复盘'}
                  </Button>
                </div>
              </div>
              {review ? (
                <>
                  {review.updatedAt < activePlan.updatedAt ? (
                    <p className={styles.notice}>
                      计划在复盘后有过更新。编辑并保存复盘时，会刷新为最新数据快照。
                    </p>
                  ) : null}
                  <div className={styles.reviewMetrics}>
                    <div>
                      <strong>{review.metrics.completionRate}%</strong>
                      <span>打卡完成率</span>
                    </div>
                    <div>
                      <strong>
                        {review.metrics.completedDays}/{review.metrics.studyDays}
                      </strong>
                      <span>已打卡天数</span>
                    </div>
                    <div>
                      <strong>{formatMinutes(review.metrics.actualMinutes)}</strong>
                      <span>实际学习</span>
                    </div>
                    <div>
                      <strong>{formatMinutes(review.metrics.checkedOffMinutes)}</strong>
                      <span>勾选任务</span>
                    </div>
                  </div>
                  <article className={styles.reviewCard}>
                    {(
                      [
                        ['本周收获', review.wins],
                        ['遇到的困难', review.challenges],
                        ['下周调整', review.nextFocus],
                      ] as const
                    ).map(([title, content]) => (
                      <section key={title}>
                        <h4>{title}</h4>
                        <p>{content || '未记录'}</p>
                      </section>
                    ))}
                    <footer>保存于 {formatLocalTimestamp(review.updatedAt)}</footer>
                  </article>
                </>
              ) : (
                <div className={styles.emptyReview}>
                  <h4>这一周有哪些值得留下的经验？</h4>
                  <p>复盘会带上打卡天数、计划时长和实际学习时长，帮助你决定下周怎么调整。</p>
                  <Button onClick={() => setReviewFormOpen(true)}>开始复盘</Button>
                </div>
              )}
              <aside className={styles.reviewGuide}>
                <h4>复盘提示</h4>
                <ul>
                  <li>完成率低于 70%：优先减少单日任务量，而不是延长学习时间。</li>
                  <li>实际时长明显低于计划：检查不可用日期和时间安排是否真实。</li>
                  <li>下周只调整 1–3 个重点，保留已经有效的学习习惯。</li>
                </ul>
                {sortedPlans.length > 1 ? <p>切换上方周计划可查看历史复盘。</p> : null}
              </aside>
            </div>
          )}
        </>
      )}

      {planForm ? (
        <PlanFormModal
          plan={planForm.plan}
          initialDraft={planForm.initialDraft}
          onClose={() => setPlanForm(null)}
          onSaved={handleSavePlan}
        />
      ) : null}
      {reviewFormOpen && activePlan ? (
        <ReviewFormModal
          plan={activePlan}
          review={review}
          onClose={() => setReviewFormOpen(false)}
          onSave={handleSaveReview}
        />
      ) : null}
      {checkInDay ? (
        <CheckInModal
          day={checkInDay}
          onClose={() => setCheckInDay(null)}
          onSave={handleSaveCheckIn}
        />
      ) : null}
    </section>
  )
}
