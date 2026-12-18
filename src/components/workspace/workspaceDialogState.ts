import { create } from 'zustand'
import { closeAppPage, openAppPage } from '../navigation/appPageState.js'

export type WorkspaceTab = 'files' | 'tasks' | 'skills'

export const useWorkspaceDialog = create<{ open: boolean; initialTab: WorkspaceTab }>(() => ({
  open: false,
  initialTab: 'files',
}))

export const openWorkspace = (tab: WorkspaceTab = 'files') => {
  useWorkspaceDialog.setState({ open: true, initialTab: tab })
  openAppPage('workspace')
}

export const closeWorkspace = () => {
  useWorkspaceDialog.setState({ open: false })
  closeAppPage()
}
