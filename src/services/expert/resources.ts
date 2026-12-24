import type { ExpertResources, Session } from '../chat/types.js'
import * as db from '../chat/db.js'
import { deleteWorkspaceFile } from '../agent/tools.js'
import { deleteSkill } from '../skills/skills.js'
import { updateProject, useProjects } from '../projects/projects.js'

const isMissingError = (error: unknown) =>
  /不存在|does not exist|not exist|no such file|not found/i.test(
    error instanceof Error ? error.message : String(error)
  )

/** 删除一条专家回答自动生成的资料目录、技能，并从关联项目的路径清单中移除资料目录。 */
export const deleteExpertResources = async (resources: ExpertResources): Promise<void> => {
  const errors: string[] = []
  const materialsDir = resources.materialsDir
  if (materialsDir) {
    if (
      !materialsDir.startsWith('knowledge/expert/') ||
      materialsDir.split('/').includes('..')
    ) {
      errors.push('资料目录不在专家模式目录内，已拒绝删除')
    } else {
      try {
        await deleteWorkspaceFile(materialsDir)
      } catch (error) {
        if (!isMissingError(error)) {
          errors.push(
            `删除资料目录失败：${error instanceof Error ? error.message : String(error)}`
          )
        }
      }
    }
  }
  for (const name of resources.skillNames ?? []) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
      errors.push(`技能名无效：${name}`)
      continue
    }
    try {
      await deleteSkill(name)
    } catch (error) {
      if (!isMissingError(error)) {
        errors.push(`删除技能 ${name} 失败：${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }
  if (
    materialsDir &&
    materialsDir.startsWith('knowledge/expert/') &&
    resources.projectId
  ) {
    const project = useProjects
      .getState()
      .projects.find((item) => item.id === resources.projectId)
    if (project?.paths.includes(materialsDir)) {
      try {
        await updateProject(project.id, {
          paths: project.paths.filter((path) => path !== materialsDir),
        })
      } catch (error) {
        errors.push(
          `更新关联项目失败：${error instanceof Error ? error.message : String(error)}`
        )
      }
    }
  }
  if (errors.length > 0) {
    throw new Error(`部分生成资料删除失败：${errors.join('；')}`)
  }
}

const pendingExpertResources = (session: Session): ExpertResources[] =>
  session.messages.flatMap((message) =>
    message.role === 'assistant' &&
    message.expertResources &&
    !message.expertResourcesDisposition
      ? [message.expertResources]
      : []
  )

const activeResourceReferences = (sessions: Session[]) => {
  const materialsDirs = new Set<string>()
  const skillNames = new Set<string>()
  for (const session of sessions) {
    for (const message of session.messages) {
      if (
        message.role !== 'assistant' ||
        !message.expertResources ||
        message.expertResourcesDisposition === 'deleted'
      ) {
        continue
      }
      if (message.expertResources.materialsDir) {
        materialsDirs.add(message.expertResources.materialsDir)
      }
      for (const name of message.expertResources.skillNames ?? []) {
        skillNames.add(name)
      }
    }
  }
  return { materialsDirs, skillNames }
}

/**
 * 删除主会话时，同步清理未选择“保留”的专家模式资料（含子智能体简报）和自动沉淀技能。
 * 已选择“保留”或被其他会话（例如分叉会话）引用的资源不删除。
 */
export const deletePendingExpertResourcesForSession = async (
  deletedSession: Session,
  remainingSessions: Session[]
): Promise<void> => {
  const pending = pendingExpertResources(deletedSession)
  if (pending.length === 0) {
    return
  }
  const referenced = activeResourceReferences(remainingSessions)
  const seen = new Set<string>()
  for (const resource of pending) {
    const materialsDir =
      resource.materialsDir && !referenced.materialsDirs.has(resource.materialsDir)
        ? resource.materialsDir
        : undefined
    const skillNames = (resource.skillNames ?? []).filter(
      (name) => !referenced.skillNames.has(name)
    )
    if (!materialsDir && skillNames.length === 0) {
      continue
    }
    const key = `${materialsDir ?? ''}|${skillNames.join(',')}`
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    try {
      await deleteExpertResources({ ...resource, materialsDir, skillNames })
    } catch (error) {
      db.reportStorageError('delete expert resources for session')(error)
    }
  }
}
