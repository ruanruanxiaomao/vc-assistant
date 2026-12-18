import { create } from 'zustand'
import { useSettings } from '../../services/settings.js'
import { closeAppPage, openAppPage } from '../navigation/appPageState.js'

/** 设置页面的分类 */
export type SettingsSection =
  | 'appearance'
  | 'profile'
  | 'persona'
  | 'memory'
  | 'location'
  | 'model'
  | 'voice'
  | 'agent'
  | 'device'
  | 'skills'
  | 'mcp'
  | 'data'

/** 设置页：侧边栏底部、没有 API Key 时的操作与 401 提示都可以打开；section 为打开时选中的分组 */
export const useSettingsDialog = create(() => ({
  open: false,
  section: 'appearance' as SettingsSection,
}))

export const openSettings = (section: SettingsSection) => {
  useSettingsDialog.setState({ open: true, section })
  openAppPage('settings')
}

export const closeSettings = () => {
  useSettingsDialog.setState({ open: false })
  closeAppPage()
}

/** 没有 API Key 时打开设置并选中 API Key 所在的「文本模型」，返回是否已有 Key */
export const ensureApiKey = () => {
  if (useSettings.getState().apiKey) {
    return true
  }
  openSettings('model')
  return false
}
