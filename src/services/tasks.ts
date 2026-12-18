import { create } from 'zustand'

export type TaskRepeat = 'once' | 'daily' | 'weekdays'

export type ScheduledTask = {
  id: string
  title: string
  prompt: string
  category: string
  date: string
  time: string
  repeat: TaskRepeat
  enabled: boolean
  createdAt: number
}

const STORAGE_KEY = 'vc-assistant:scheduled-tasks'

export const localDateString = (date = new Date()) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}

const isValidTask = (task: unknown): task is ScheduledTask => {
  if (typeof task !== 'object' || task === null) {
    return false
  }
  const value = task as Partial<ScheduledTask>
  return (
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.prompt === 'string' &&
    typeof value.category === 'string' &&
    typeof value.date === 'string' &&
    typeof value.time === 'string' &&
    (value.repeat === 'once' || value.repeat === 'daily' || value.repeat === 'weekdays') &&
    typeof value.enabled === 'boolean' &&
    typeof value.createdAt === 'number'
  )
}

const loadTasks = (): ScheduledTask[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown
    if (!Array.isArray(parsed)) {
      return []
    }
    const now = Date.now()
    return parsed.filter(isValidTask).filter((task) => {
      if (task.repeat !== 'once') {
        return true
      }
      const trigger = new Date(`${task.date}T${task.time}:00`).getTime()
      return Number.isFinite(trigger) && trigger > now
    })
  } catch {
    return []
  }
}

const saveTasks = (tasks: ScheduledTask[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks))
  } catch {
    // 存储不可用时仅保留内存状态。
  }
}

const createId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

export const useTasks = create<{ tasks: ScheduledTask[] }>(() => ({
  tasks: loadTasks(),
}))

export const addTask = (task: Omit<ScheduledTask, 'id' | 'createdAt' | 'enabled'> & {
  enabled?: boolean
}) => {
  const next: ScheduledTask = {
    ...task,
    id: createId(),
    createdAt: Date.now(),
    enabled: task.enabled ?? true,
  }
  useTasks.setState((state) => {
    const tasks = [...state.tasks, next]
    saveTasks(tasks)
    return { tasks }
  })
  return next
}

export const updateTask = (id: string, patch: Partial<ScheduledTask>) => {
  useTasks.setState((state) => {
    const tasks = state.tasks.map((task) => (task.id === id ? { ...task, ...patch } : task))
    saveTasks(tasks)
    return { tasks }
  })
}

export const removeTask = (id: string) => {
  useTasks.setState((state) => {
    const tasks = state.tasks.filter((task) => task.id !== id)
    saveTasks(tasks)
    return { tasks }
  })
}

export const nextTriggerAt = (task: ScheduledTask): number => {
  const now = new Date()
  const [hours, minutes] = task.time.split(':').map(Number)
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return Number.NaN
  }
  if (task.repeat === 'once') {
    return new Date(`${task.date}T${task.time}:00`).getTime()
  }
  const target = new Date(now)
  target.setHours(hours, minutes, 0, 0)
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1)
  }
  if (task.repeat === 'weekdays') {
    while (target.getDay() === 0 || target.getDay() === 6) {
      target.setDate(target.getDate() + 1)
    }
  }
  return target.getTime()
}

export const taskScheduleError = (task: ScheduledTask): string | null => {
  const triggerAt = nextTriggerAt(task)
  if (!Number.isFinite(triggerAt)) {
    return '请选择有效的日期和时间'
  }
  if (triggerAt <= Date.now()) {
    return '单次任务时间已经过去，请选择未来的时间'
  }
  return null
}
