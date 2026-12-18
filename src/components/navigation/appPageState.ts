import { create } from 'zustand'
import { closeSearchPanel } from '../search/searchPanelState.js'

export type AppPage = 'chat' | 'features' | 'workspace' | 'settings' | 'group'

/** 独立功能页与聊天页共用一套顶层导航状态。 */
export const useAppPage = create<{ page: AppPage }>(() => ({
  page: 'chat',
}))

export const openAppPage = (page: Exclude<AppPage, 'chat'>) => {
  closeSearchPanel()
  useAppPage.setState({ page })
}

export const closeAppPage = () => {
  closeSearchPanel()
  useAppPage.setState({ page: 'chat' })
}
