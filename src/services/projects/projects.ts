import { create } from 'zustand'
import { createId } from '../../utils/id.js'
import * as db from '../chat/db.js'
import type { Project } from '../chat/types.js'

type ProjectsState = {
  ready: boolean
  projects: Project[]
}

export const useProjects = create<ProjectsState>(() => ({ ready: false, projects: [] }))

export const initProjects = async (): Promise<void> => {
  if (useProjects.getState().ready) {
    return
  }
  try {
    const projects = await db.loadProjects()
    useProjects.setState({ ready: true, projects })
  } catch (error) {
    db.reportStorageError('load projects')(error)
    useProjects.setState({ ready: true, projects: [] })
  }
}

export const createProject = async (name: string, description = ''): Promise<Project> => {
  const now = Date.now()
  const project: Project = {
    id: createId(),
    name: name.trim().slice(0, 80) || '未命名项目',
    description: description.trim().slice(0, 2000),
    paths: [],
    mountIds: [],
    createdAt: now,
    updatedAt: now,
  }
  await db.saveProject(project)
  useProjects.setState((state) => ({ projects: [project, ...state.projects] }))
  return project
}

export const updateProject = async (
  id: string,
  patch: Partial<Pick<Project, 'name' | 'description' | 'paths' | 'mountIds'>>
): Promise<void> => {
  const current = useProjects.getState().projects.find((project) => project.id === id)
  if (!current) {
    return
  }
  const next: Project = {
    ...current,
    name: patch.name === undefined ? current.name : patch.name.trim().slice(0, 80) || current.name,
    description:
      patch.description === undefined
        ? current.description
        : patch.description.trim().slice(0, 2000),
    paths: patch.paths
      ? [...new Set(patch.paths.map((path) => path.trim()).filter(Boolean))]
      : current.paths,
    mountIds: patch.mountIds
      ? [...new Set(patch.mountIds.map((mountId) => mountId.trim()).filter(Boolean))]
      : (current.mountIds ?? []),
    updatedAt: Date.now(),
  }
  await db.saveProject(next)
  useProjects.setState((state) => ({
    projects: state.projects
      .map((project) => (project.id === id ? next : project))
      .sort((a, b) => b.updatedAt - a.updatedAt),
  }))
}

export const removeProject = async (id: string): Promise<void> => {
  await db.deleteProjectRecord(id)
  useProjects.setState((state) => ({
    projects: state.projects.filter((project) => project.id !== id),
  }))
}
