import { create } from 'zustand'

type ProjectDialogState = {
  open: boolean
  projectId: string | null
  creating: boolean
}

const closed: ProjectDialogState = { open: false, projectId: null, creating: false }

export const useProjectDialog = create<ProjectDialogState>(() => closed)

export const openProjectDialog = (projectId: string) =>
  useProjectDialog.setState({ open: true, projectId, creating: false })

export const openNewProject = () =>
  useProjectDialog.setState({ open: true, projectId: null, creating: true })

export const closeProjectDialog = () => useProjectDialog.setState(closed)
