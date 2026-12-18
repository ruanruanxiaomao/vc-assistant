import { create } from 'zustand'
import { closeAppPage, openAppPage } from '../navigation/appPageState.js'

export type GroupSettingsMode = { kind: 'create' } | { kind: 'edit'; sessionId: string }

export const useGroupSettings = create<{ mode: GroupSettingsMode | null }>(() => ({
  mode: null,
}))

export const openGroupSettings = (mode: GroupSettingsMode) => {
  useGroupSettings.setState({ mode })
  openAppPage('group')
}

export const closeGroupSettings = () => {
  useGroupSettings.setState({ mode: null })
  closeAppPage()
}
