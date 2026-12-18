import type { Dispatch, SetStateAction } from 'react'
import { Button } from '../base/Button.js'
import type { ScheduledTask, TaskRepeat } from '../../services/tasks.js'
import type { SchedulerStatus } from '../../services/taskScheduler.js'
import { backgroundRunAvailable, type ScheduledAutoRunStatus } from '../../services/backgroundRun.js'
import { WorkspaceIcon } from './WorkspaceIcons.js'
import { taskScheduleLabel, workspacePanelStyle } from './workspaceDialogUtils.js'
import styles from './WorkspaceDialog.module.css'

type TaskForm = {
  title: string
  prompt: string
  category: string
  date: string
  time: string
  repeat: TaskRepeat
}

type WorkspaceTasksPanelProps = {
  taskFormOpen: boolean
  setTaskFormOpen: Dispatch<SetStateAction<boolean>>
  schedulerStatus: SchedulerStatus | null
  statusLoading: boolean
  autoRunStatus: ScheduledAutoRunStatus | null
  permissionTone: (ready: boolean) => string
  permissionText: (ready: boolean, enabledText: string, disabledText: string) => string
  enableNotifications: (status?: SchedulerStatus | null) => Promise<void>
  openExactAlarms: () => Promise<void>
  toggleAutoRun: () => Promise<void>
  openOverlaySettings: () => Promise<void>
  openBatteryOptimizationSettings: () => Promise<void>
  openAutoStartSettings: () => Promise<void>
  taskForm: TaskForm
  setTaskForm: Dispatch<SetStateAction<TaskForm>>
  groupedTasks: Array<[string, ScheduledTask[]]>
  createTask: () => Promise<void>
  toggleTask: (task: ScheduledTask) => Promise<void>
  deleteTask: (task: ScheduledTask) => Promise<void>
}

export const WorkspaceTasksPanel = ({
  taskFormOpen,
  setTaskFormOpen,
  schedulerStatus,
  statusLoading,
  autoRunStatus,
  permissionTone,
  permissionText,
  enableNotifications,
  openExactAlarms,
  toggleAutoRun,
  openOverlaySettings,
  openBatteryOptimizationSettings,
  openAutoStartSettings,
  taskForm,
  setTaskForm,
  groupedTasks,
  createTask,
  toggleTask,
  deleteTask,
}: WorkspaceTasksPanelProps) => (
            <div
              id="workspace-tasks-panel"
              className={styles.panel}
              style={workspacePanelStyle}
              role="tabpanel"
              aria-labelledby="workspace-tasks-tab"
            >
              <header className={styles.sectionHeader}>
                <div className={styles.sectionHeading}>
                  <h2>定时任务</h2>
                  <p>到点自动执行或通知 · 可在下方切换</p>
                </div>
                <Button
                  className={styles.primaryButton}
                  aria-expanded={taskFormOpen}
                  aria-controls="new-task-form"
                  onClick={() => setTaskFormOpen((visible) => !visible)}
                >
                  <WorkspaceIcon name={taskFormOpen ? 'chevron-up' : 'plus'} size={17} />
                  {taskFormOpen ? '收起表单' : '新建任务'}
                </Button>
              </header>

              <section className={styles.permissionCard} aria-labelledby="permission-title">
                <header className={styles.permissionHeader}>
                  <div>
                    <WorkspaceIcon name="shield" size={17} />
                    <h3 id="permission-title">通知与精确闹钟</h3>
                  </div>
                  <span>
                    {statusLoading ? '正在检查' : schedulerStatus ? '权限检查' : '当前环境'}
                  </span>
                </header>
                <div className={styles.permissionGrid}>
                  <button
                    type="button"
                    className={`${styles.permissionItem} ${permissionTone(
                      schedulerStatus?.notifications === true
                    )}`}
                    onClick={() => void enableNotifications()}
                  >
                    <span className={styles.permissionText}>
                      <strong>通知权限</strong>
                      <small>
                        {permissionText(
                          schedulerStatus?.notifications === true,
                          '已授权',
                          '未授权'
                        )}
                      </small>
                    </span>
                    <WorkspaceIcon
                      name={schedulerStatus?.notifications ? 'bell-check' : 'bell'}
                      size={19}
                    />
                  </button>
                  <button
                    type="button"
                    className={`${styles.permissionItem} ${permissionTone(
                      schedulerStatus?.exactAlarms === true
                    )}`}
                    onClick={() => void openExactAlarms()}
                  >
                    <span className={styles.permissionText}>
                      <strong>精确闹钟</strong>
                      <small>
                        {permissionText(schedulerStatus?.exactAlarms === true, '已开启', '未开启')}
                      </small>
                    </span>
                    <WorkspaceIcon
                      name={schedulerStatus?.exactAlarms ? 'check-circle' : 'alarm'}
                      size={19}
                    />
                  </button>
                </div>
                <p className={styles.permissionHint}>
                  点击状态项可请求权限或打开系统设置。任务创建与启用时会再次检查。
                </p>
              </section>

              {backgroundRunAvailable() ? (
                <section className={styles.permissionCard} aria-labelledby="background-run-title">
                  <header className={styles.permissionHeader}>
                    <div>
                      <WorkspaceIcon name="shield" size={17} />
                      <h3 id="background-run-title">后台与自动执行</h3>
                    </div>
                    <span>{autoRunStatus?.enabled ? '自动执行已开启' : '按需开启'}</span>
                  </header>
                  <div className={styles.permissionGrid}>
                    <button
                      type="button"
                      className={`${styles.permissionItem} ${permissionTone(
                        autoRunStatus?.enabled === true
                      )}`}
                      onClick={() => void toggleAutoRun()}
                    >
                      <span className={styles.permissionText}>
                        <strong>到点自动执行</strong>
                        <small>{autoRunStatus?.enabled ? '已开启' : '未开启'}</small>
                      </span>
                      <WorkspaceIcon
                        name={autoRunStatus?.enabled ? 'check-circle' : 'alarm'}
                        size={19}
                      />
                    </button>
                    <button
                      type="button"
                      className={`${styles.permissionItem} ${permissionTone(
                        autoRunStatus?.overlay === true
                      )}`}
                      onClick={() => void openOverlaySettings()}
                    >
                      <span className={styles.permissionText}>
                        <strong>后台弹出界面</strong>
                        <small>{autoRunStatus?.overlay ? '已允许' : '未允许'}</small>
                      </span>
                      <WorkspaceIcon
                        name={autoRunStatus?.overlay ? 'check-circle' : 'shield'}
                        size={19}
                      />
                    </button>
                    <button
                      type="button"
                      className={`${styles.permissionItem} ${permissionTone(
                        autoRunStatus?.batteryIgnored === true
                      )}`}
                      onClick={() => void openBatteryOptimizationSettings()}
                    >
                      <span className={styles.permissionText}>
                        <strong>忽略电池优化</strong>
                        <small>{autoRunStatus?.batteryIgnored ? '已忽略' : '未忽略'}</small>
                      </span>
                      <WorkspaceIcon
                        name={autoRunStatus?.batteryIgnored ? 'check-circle' : 'shield'}
                        size={19}
                      />
                    </button>
                  </div>
                  <Button variant="outlined" size="s" onClick={() => void openAutoStartSettings()}>
                    打开华为/荣耀自启动设置
                  </Button>
                  <p className={styles.permissionHint}>
                    AI
                    执行时会显示常驻通知并在切到后台时继续。定时任务在设备锁屏或空闲时会自动执行；正在使用其他应用时，系统可能只显示高优先级通知，点击后执行。划掉应用仍会停止任务。
                  </p>
                </section>
              ) : null}

              {taskFormOpen ? (
                <form
                  id="new-task-form"
                  className={styles.taskForm}
                  onSubmit={(event) => {
                    event.preventDefault()
                    void createTask()
                  }}
                >
                  <div className={styles.formHeading}>
                    <div>
                      <WorkspaceIcon name="alarm" size={18} />
                      <strong>创建定时任务</strong>
                    </div>
                    <button
                      type="button"
                      className={styles.iconButton}
                      aria-label="收起任务表单"
                      onClick={() => setTaskFormOpen(false)}
                    >
                      <WorkspaceIcon name="x" size={17} />
                    </button>
                  </div>
                  <label className={styles.field}>
                    <span>任务名称</span>
                    <input
                      autoFocus
                      value={taskForm.title}
                      onChange={(event) =>
                        setTaskForm((form) => ({ ...form, title: event.target.value }))
                      }
                      placeholder="例如：早间科技简报"
                    />
                  </label>
                  <label className={styles.field}>
                    <span>执行内容</span>
                    <textarea
                      value={taskForm.prompt}
                      onChange={(event) =>
                        setTaskForm((form) => ({ ...form, prompt: event.target.value }))
                      }
                      placeholder="到点后要 AI 执行的提示词…"
                      rows={3}
                    />
                  </label>
                  <div className={styles.formGrid}>
                    <label className={styles.field}>
                      <span>分类</span>
                      <input
                        value={taskForm.category}
                        list="workspace-task-categories"
                        onChange={(event) =>
                          setTaskForm((form) => ({ ...form, category: event.target.value }))
                        }
                        placeholder="工作 / 学习 / 个人"
                      />
                      <datalist id="workspace-task-categories">
                        <option value="工作" />
                        <option value="学习" />
                        <option value="个人" />
                      </datalist>
                    </label>
                    <label className={styles.field}>
                      <span>单次日期</span>
                      <input
                        type="date"
                        value={taskForm.date}
                        disabled={taskForm.repeat !== 'once'}
                        onChange={(event) =>
                          setTaskForm((form) => ({ ...form, date: event.target.value }))
                        }
                      />
                    </label>
                    <label className={styles.field}>
                      <span>任务时间</span>
                      <input
                        type="time"
                        value={taskForm.time}
                        onChange={(event) =>
                          setTaskForm((form) => ({ ...form, time: event.target.value }))
                        }
                      />
                    </label>
                    <label className={styles.field}>
                      <span>重复方式</span>
                      <select
                        value={taskForm.repeat}
                        onChange={(event) =>
                          setTaskForm((form) => ({
                            ...form,
                            repeat: event.target.value as TaskRepeat,
                          }))
                        }
                      >
                        <option value="once">单次</option>
                        <option value="daily">每天</option>
                        <option value="weekdays">工作日</option>
                      </select>
                    </label>
                  </div>
                  <div className={styles.formFooter}>
                    <p>
                      <WorkspaceIcon name="info" size={15} />
                      保存后会通过系统闹钟真实排程
                    </p>
                    <div>
                      <Button variant="outlined" onClick={() => setTaskFormOpen(false)}>
                        取消
                      </Button>
                      <Button type="submit" className={styles.primaryButton}>
                        <WorkspaceIcon name="calendar" size={16} />
                        保存并排程
                      </Button>
                    </div>
                  </div>
                </form>
              ) : null}

              <div className={styles.taskGroups}>
                {groupedTasks.length === 0 ? (
                  <div className={styles.emptyCard}>
                    <span className={styles.emptyIcon}>
                      <WorkspaceIcon name="alarm" size={25} />
                    </span>
                    <h3>还没有定时任务</h3>
                    <p>创建一个任务，让系统在指定时间通知并自动发送提示词。</p>
                    <Button className={styles.primaryButton} onClick={() => setTaskFormOpen(true)}>
                      <WorkspaceIcon name="plus" size={16} />
                      新建任务
                    </Button>
                  </div>
                ) : (
                  groupedTasks.map(([category, items]) => (
                    <section key={category} className={styles.taskGroup}>
                      <header className={styles.groupHeader}>
                        <div className={styles.groupName}>
                          <WorkspaceIcon name="tag" size={17} />
                          <h3>{category}</h3>
                        </div>
                        <span className={styles.countBadge}>{items.length} 个任务</span>
                      </header>
                      <div className={styles.taskList}>
                        {items.map((task) => (
                          <article key={task.id} className={styles.taskCard}>
                            <header className={styles.taskCardHeader}>
                              <div className={styles.taskHeading}>
                                <div className={styles.taskTitleRow}>
                                  <span className={styles.categoryBadge}>
                                    {task.category || '未分类'}
                                  </span>
                                  <h4>{task.title}</h4>
                                </div>
                                <div className={styles.taskSchedule}>
                                  <WorkspaceIcon name="alarm" size={15} />
                                  <span>{taskScheduleLabel(task)}</span>
                                  <span
                                    className={`${styles.scheduleState} ${
                                      task.enabled ? styles.scheduled : styles.disabled
                                    }`}
                                  >
                                    <WorkspaceIcon
                                      name={task.enabled ? 'check-circle' : 'pause'}
                                      size={14}
                                    />
                                    {task.enabled ? '已排程' : '已停用'}
                                  </span>
                                </div>
                              </div>
                              <div className={styles.taskActions}>
                                <button
                                  type="button"
                                  className={`${styles.taskToggle} ${
                                    task.enabled ? styles.toggleEnabled : styles.toggleDisabled
                                  }`}
                                  aria-pressed={task.enabled}
                                  aria-label={`${task.enabled ? '停用' : '启用'}任务 ${task.title}`}
                                  title={task.enabled ? '点击停用任务' : '点击启用任务'}
                                  onClick={() => void toggleTask(task)}
                                >
                                  <WorkspaceIcon name={task.enabled ? 'pause' : 'play'} size={14} />
                                  {task.enabled ? '停用' : '启用'}
                                </button>
                                <button
                                  type="button"
                                  className={`${styles.iconButton} ${styles.dangerIcon}`}
                                  aria-label={`删除任务 ${task.title}`}
                                  title={`删除任务 ${task.title}`}
                                  onClick={() => void deleteTask(task)}
                                >
                                  <WorkspaceIcon name="trash" size={17} />
                                </button>
                              </div>
                            </header>
                            <div className={styles.taskPrompt}>
                              <span>预设提示词</span>
                              <p title={task.prompt}>{task.prompt}</p>
                            </div>
                          </article>
                        ))}
                      </div>
                    </section>
                  ))
                )}
              </div>
            </div>
)
