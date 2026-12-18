import { Capacitor, registerPlugin } from '@capacitor/core'
import type { DeviceStatus, InstalledApp } from './types.js'

type SystemAccessPlugin = {
  getDeviceStatus(): Promise<DeviceStatus>
  listInstalledApps(): Promise<{ apps: InstalledApp[] }>
}

const SystemAccess = registerPlugin<SystemAccessPlugin>('AgentTools')
const requirePlugin = () => {
  if (!Capacitor.isPluginAvailable('AgentTools')) {
    throw new Error('设备信息仅在 Android App 中可用')
  }
}

export type CurrentTimeInfo = {
  localTime: string
  weekday: string
  timeZone: string
  epochMs: number
}

/** 当前设备本地时间（按需查询通道；不再每轮注入对话，保住系统提示前缀缓存）。 */
export const getCurrentTimeInfo = (): CurrentTimeInfo => {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return {
    localTime: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
    weekday: new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(now),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Unknown',
    epochMs: now.getTime(),
  }
}

export const getDeviceStatus = () => {
  requirePlugin()
  return SystemAccess.getDeviceStatus().then((status) => ({
    ...status,
    ...getCurrentTimeInfo(),
  }))
}

export const listInstalledApps = () => {
  requirePlugin()
  return SystemAccess.listInstalledApps().then((result) => result.apps)
}
