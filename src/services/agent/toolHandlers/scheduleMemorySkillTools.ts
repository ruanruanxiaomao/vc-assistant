import {
  addTask,
  localDateString,
  nextTriggerAt,
  removeTask,
  taskScheduleError,
  useTasks,
  type TaskRepeat,
} from '../../tasks.js'
import { cancelTask, getSchedulerStatus, scheduleTask } from '../../taskScheduler.js'
import {
  canAccessMemoryInSpace,
  createMemory,
  loadMemories,
  removeMemory,
  replaceMemory,
  searchMemories,
} from '../../memory/memory.js'
import type { MemoryType } from '../../memory/types.js'
import { createSkill, deleteSkill, importWorkspaceSkill, listInstalledSkills } from '../../skills/skills.js'
import type { ToolExecution } from '../toolRuntime.js'
import { requireTaskScheduler, canReadWorkspacePath, taskToolError } from '../toolRuntime.js'

export const runScheduleMemorySkillTools = async (
  execution: ToolExecution
): Promise<string | undefined> => {
  const { name, args, context, approveWorkspaceChange } = execution
  switch (name) {
    case 'create_scheduled_task': {
      requireTaskScheduler()
      const title = args.title.trim()
      const prompt = args.prompt.trim()
      const category = args.category.trim() || 'Agent'
      const date = args.date.trim()
      const time = args.time.trim()
      const repeat = args.repeat as TaskRepeat
      if (!title || title.length > 80) {
        throw new Error('任务标题不能为空且不能超过 80 字。')
      }
      if (!prompt || prompt.length > 2000) {
        throw new Error('任务内容不能为空且不能超过 2000 字。')
      }
      if (repeat !== 'once' && repeat !== 'daily' && repeat !== 'weekdays') {
        throw new Error('重复方式必须是 once、daily 或 weekdays。')
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
        throw new Error('日期或时间格式无效，请使用 YYYY-MM-DD 和 HH:mm。')
      }
      const parsed = new Date(`${date}T${time}:00`)
      if (!Number.isFinite(parsed.getTime()) || localDateString(parsed) !== date) {
        throw new Error('日期不存在，请重新确认任务时间。')
      }
      const task = addTask({ title, prompt, category, date, time, repeat })
      const validationError = taskScheduleError(task)
      if (validationError) {
        removeTask(task.id)
        throw new Error(validationError)
      }
      const triggerAt = nextTriggerAt(task)
      try {
        const status = await getSchedulerStatus()
        if (status && !status.notifications) {
          throw new Error('NOTIFICATION_PERMISSION_REQUIRED')
        }
        if (status && !status.exactAlarms) {
          throw new Error('EXACT_ALARM_PERMISSION_REQUIRED')
        }
        await scheduleTask(task, triggerAt)
      } catch (error) {
        removeTask(task.id)
        try {
          await cancelTask(task.id)
        } catch {
          // 排程失败时尽力清理原生记录。
        }
        throw new Error(taskToolError(error))
      }
      return JSON.stringify({ created: true, task, triggerAt })
    }
    case 'list_scheduled_tasks': {
      requireTaskScheduler()
      return JSON.stringify(useTasks.getState().tasks)
    }
    case 'cancel_scheduled_task': {
      requireTaskScheduler()
      const id = args.id.trim()
      const task = useTasks.getState().tasks.find((item) => item.id === id)
      if (!task) {
        throw new Error(`未找到定时任务：${id}`)
      }
      try {
        await cancelTask(id)
      } catch (error) {
        throw new Error(taskToolError(error))
      }
      removeTask(id)
      return JSON.stringify({ cancelled: true, id, title: task.title })
    }
    case 'remember_memory': {
      const spaceId = context.sessionId
        ? context.getSessionCache?.()?.[context.sessionId]?.projectId
        : undefined
      const memory = await createMemory(args.text, args.type as MemoryType, {
        sessionId: context.sessionId,
        messageId: context.messageId,
        spaceId,
      })
      return JSON.stringify(memory)
    }
    case 'search_memory': {
      const spaceId = context.sessionId
        ? context.getSessionCache?.()?.[context.sessionId]?.projectId
        : undefined
      return JSON.stringify(await searchMemories(args.query, 8, spaceId))
    }
    case 'update_memory': {
      const spaceId = context.sessionId
        ? context.getSessionCache?.()?.[context.sessionId]?.projectId
        : undefined
      const memory = await replaceMemory(args.id, args.text, args.type as MemoryType, {
        sessionId: context.sessionId,
        messageId: context.messageId,
        spaceId,
      })
      return JSON.stringify(memory)
    }
    case 'forget_memory': {
      const spaceId = context.sessionId
        ? context.getSessionCache?.()?.[context.sessionId]?.projectId
        : undefined
      const target = (await loadMemories()).find(
        (memory) =>
          memory.id === args.id &&
          memory.enabled &&
          !memory.invalidatedAt &&
          canAccessMemoryInSpace(memory, spaceId)
      )
      if (!target) {
        throw new Error('长期记忆不存在、已失效或属于其他项目空间')
      }
      const approver = context.confirmSensitiveAction ?? context.approveChange
      if (!approver) {
        throw new Error('删除长期记忆需要用户确认，请在设置的长期记忆中手动删除')
      }
      const approved = await approver({
        path: '长期记忆',
        kind: 'delete',
        diff: `删除长期记忆：${target.text}`,
      })
      if (!approved) {
        throw new Error('用户拒绝删除，长期记忆未修改')
      }
      await removeMemory(args.id, { spaceId })
      return JSON.stringify({ forgotten: true, id: args.id })
    }
    case 'list_skills':
      return JSON.stringify(
        (await listInstalledSkills())
          .filter((skill) => skill.enabled)
          .map((skill) => ({
            name: skill.name,
            description: skill.description,
            path: skill.path,
            source: skill.source,
            sourceUrl: skill.sourceUrl,
            installedAt: skill.installedAt,
            enabled: skill.enabled,
            autoload: skill.autoload === true,
            fileCount: skill.fileCount,
          }))
      )
    case 'read_skill': {
      const skill = (await listInstalledSkills()).find(
        (item) => item.name === args.name && item.enabled
      )
      if (!skill) {
        throw new Error(`技能不存在或已停用：${args.name}`)
      }
      return JSON.stringify(skill)
    }
    case 'create_skill': {
      await approveWorkspaceChange(
        `skills/${args.name}/SKILL.md`,
        'create',
        `创建技能 ${args.name}\n${args.description}`,
        '用户拒绝创建技能，技能未创建'
      )
      const skill = await createSkill({
        name: args.name,
        description: args.description,
        instructions: args.instructions,
        source: 'agent',
      })
      return JSON.stringify(skill)
    }
    case 'import_workspace_skill': {
      if (!(await canReadWorkspacePath(args.path))) {
        throw new Error('无法从私有授权目录、手机文件夹或已停用技能导入工作区技能')
      }
      await approveWorkspaceChange(
        `技能导入：${args.path}`,
        'create',
        `从工作区 ${args.path} 导入技能`,
        '用户拒绝导入技能，未写入任何文件'
      )
      return JSON.stringify(await importWorkspaceSkill(args.path))
    }
    case 'delete_skill':
      await approveWorkspaceChange(
        `技能：${args.name}`,
        'delete',
        `删除已安装技能：${args.name}`,
        '用户拒绝删除技能，技能未删除'
      )
      await deleteSkill(args.name)
      return JSON.stringify({ deleted: true, name: args.name })
    default:
      return undefined
  }
}
