import { Capacitor, registerPlugin } from '@capacitor/core'
import type { ScheduledTask } from './tasks.js'

export type SchedulerStatus = {
  notifications: boolean
  exactAlarms: boolean
  canRequestNotifications: boolean
}

type TaskSchedulerPlugin = {
  schedule(options: {
    id: string
    title: string
    prompt: string
    category: string
    date: string
    time: string
    repeat: string
    enabled: boolean
    triggerAt: number
  }): Promise<void>
  cancel(options: { id: string }): Promise<void>
  getPendingTask(): Promise<Partial<ScheduledTask>>
  status(): Promise<SchedulerStatus>
  notificationsEnabled(): Promise<{ enabled: boolean }>
  requestPermissions(options?: { permissions?: string[] }): Promise<unknown>
  openNotificationSettings(): Promise<void>
  openExactAlarmSettings(): Promise<void>
}

const TaskScheduler = registerPlugin<TaskSchedulerPlugin>('TaskScheduler')

export const scheduleTask = async (task: ScheduledTask, triggerAt: number) => {
  if (!Capacitor.isPluginAvailable('TaskScheduler')) {
    return
  }
  await TaskScheduler.schedule({
    id: task.id,
    title: task.title,
    prompt: task.prompt,
    category: task.category,
    date: task.date,
    time: task.time,
    repeat: task.repeat,
    enabled: task.enabled,
    triggerAt,
  })
}

export const cancelTask = async (id: string) => {
  if (!Capacitor.isPluginAvailable('TaskScheduler')) {
    return
  }
  await TaskScheduler.cancel({ id })
}

export const consumePendingTask = async (): Promise<Partial<ScheduledTask> | null> => {
  if (!Capacitor.isPluginAvailable('TaskScheduler')) {
    return null
  }
  const task = await TaskScheduler.getPendingTask()
  return task.id ? task : null
}

export const getSchedulerStatus = async (): Promise<SchedulerStatus | null> => {
  if (!Capacitor.isPluginAvailable('TaskScheduler')) {
    return null
  }
  return TaskScheduler.status()
}

export const requestNotificationPermission = async () => {
  if (!Capacitor.isPluginAvailable('TaskScheduler')) {
    return
  }
  await TaskScheduler.requestPermissions({ permissions: ['notifications'] })
}

export const openNotificationSettings = async () => {
  if (!Capacitor.isPluginAvailable('TaskScheduler')) {
    return
  }
  await TaskScheduler.openNotificationSettings()
}

export const openExactAlarmSettings = async () => {
  if (!Capacitor.isPluginAvailable('TaskScheduler')) {
    return
  }
  await TaskScheduler.openExactAlarmSettings()
}
