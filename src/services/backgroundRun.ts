import { Capacitor, registerPlugin } from '@capacitor/core'

export type ScheduledAutoRunStatus = {
  enabled: boolean
  overlay: boolean
  batteryIgnored: boolean
}

type BackgroundRunPlugin = {
  start(options: { title: string }): Promise<void>
  stop(): Promise<void>
  getScheduledAutoRun(): Promise<ScheduledAutoRunStatus>
  setScheduledAutoRun(options: { enabled: boolean }): Promise<void>
  openOverlaySettings(): Promise<void>
  openBatteryOptimizationSettings(): Promise<void>
  openAutoStartSettings(): Promise<void>
}

const BackgroundRun = registerPlugin<BackgroundRunPlugin>('BackgroundRun')
let activeRuns = 0

export const backgroundRunAvailable = () =>
  Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('BackgroundRun')

/** 开始一次需要保活的后台 AI 请求；多次调用会累计，最后一次结束才移除通知。 */
export const beginBackgroundRun = async (title = 'AI 正在执行任务') => {
  if (!backgroundRunAvailable()) {
    return
  }
  activeRuns += 1
  try {
    await BackgroundRun.start({ title })
  } catch {
    activeRuns = Math.max(0, activeRuns - 1)
  }
}

export const endBackgroundRun = async () => {
  if (!backgroundRunAvailable() || activeRuns === 0) {
    return
  }
  activeRuns -= 1
  if (activeRuns > 0) {
    return
  }
  try {
    await BackgroundRun.stop()
  } catch {
    // 服务已停止时忽略。
  }
}

export const getScheduledAutoRun = async (): Promise<ScheduledAutoRunStatus | null> => {
  if (!backgroundRunAvailable()) {
    return null
  }
  return BackgroundRun.getScheduledAutoRun()
}

export const setScheduledAutoRun = async (enabled: boolean) => {
  if (!backgroundRunAvailable()) {
    return
  }
  await BackgroundRun.setScheduledAutoRun({ enabled })
}

export const openOverlaySettings = async () => {
  if (!backgroundRunAvailable()) {
    return
  }
  await BackgroundRun.openOverlaySettings()
}

export const openBatteryOptimizationSettings = async () => {
  if (!backgroundRunAvailable()) {
    return
  }
  await BackgroundRun.openBatteryOptimizationSettings()
}

export const openAutoStartSettings = async () => {
  if (!backgroundRunAvailable()) {
    return
  }
  await BackgroundRun.openAutoStartSettings()
}
