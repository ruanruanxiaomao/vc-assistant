import { Capacitor } from '@capacitor/core'
import { isSkillWorkspacePathAllowed } from '../skills/skills.js'
import { useSettings } from '../settings.js'
import { normalizeWorkspacePath } from '../workspacePath.js'
import { parseMountPath } from '../workspaceMounts.js'
import { type AgentTodoItem } from './todo.js'
import { buildTextDiff, hashText, MAX_SNAPSHOT_CHARS, type AgentFileChange } from './changes.js'
import { setBrowserAiBusy } from '../web/browserPane.js'
import { invalidateStudyNotesIndex } from '../studyNotes/index.js'
import type { KnowledgeCitation, Session } from '../chat/types.js'
import { type DocumentSheet, type DocumentSlide } from '../documents/index.js'
import { AgentTools } from './agentToolsPlugin.js'
import { readUrl } from './pageReader.js'

export type AgentToolContext = {
  searchEnabled: boolean
  searchApiKey: string | null
  sessionId?: string
  messageId?: string
  /** 本会话绑定的手机文件夹授权 id；只读虚拟路径 phone-folders/<id> */
  workspaceMountIds?: string[]
  /** 临时对话不读取本地历史会话（默认允许） */
  historySearchEnabled?: boolean
  /** 当前内存中的会话缓存，供 search_chat_history 读取尚未落盘的最新内容。 */
  getSessionCache?: () => Readonly<Record<string, Session>>
  /** 当前 Agent 模式实际暴露给模型的工具名；执行层必须拒绝未下发的工具。 */
  allowedToolNames?: ReadonlySet<string>
  /** 手机写删/Shell/删除记忆等敏感操作确认；不随“工作区文件确认”开关关闭。 */
  confirmSensitiveAction?: (change: {
    path: string
    kind: 'create' | 'update' | 'delete'
    diff: string
  }) => Promise<boolean>
  /** search_study_notes 命中后把结构化来源回传给界面（用于引用来源卡）。 */
  onKnowledgeCitations?: (citations: KnowledgeCitation[]) => void
  askUser?: (question: string, options: string[], signal: AbortSignal) => Promise<string>
  /** Agent 维护的任务清单；由 update_todo 工具更新。 */
  onTodos?: (todos: AgentTodoItem[]) => void
  /** 写入/删除前的用户确认；未提供时直接执行。 */
  approveChange?: (change: {
    path: string
    kind: 'create' | 'update' | 'delete'
    diff: string
  }) => Promise<boolean>
  /** 生成文档/PDF 前的确认（可选，默认关闭）。 */
  approveCreate?: (change: { path: string; diff: string }) => Promise<boolean>
  /** 完成写入/删除后记录改动，用于展示和撤销。 */
  onFileChange?: (change: AgentFileChange) => void
  /** 截图回灌：把图片作为下一条用户消息交给主模型（避免二次识图丢细节）。 */
  onModelImage?: (imageDataUrl: string, note: string) => void
}


export { getAgentTools } from './toolCatalog.js'
export { readUrl }

export const requireAgentTools = () => {
  if (!Capacitor.isPluginAvailable('AgentTools')) {
    throw new Error('Agent 文件工具仅在 Android App 中可用。')
  }
}

export const requirePhoneFilesAccess = () => {
  const settings = useSettings.getState()
  if (!settings.systemAccessEnabled || !settings.systemPhoneFilesEnabled) {
    throw new Error('用户尚未授权手机文件访问，请到设置 → 设备与权限中开启')
  }
}

export const requireAutomationAccess = () => {
  const settings = useSettings.getState()
  if (!settings.systemAccessEnabled || !settings.systemAutomationEnabled) {
    throw new Error('用户尚未开启无障碍自动化，请到设置 → 设备与权限中开启')
  }
}

/** 浏览器系工具共用的开关门（preview/console/screenshot/eval 与 browser_* 同一条）。 */
export const requireBrowserControl = () => {
  if (!useSettings.getState().browserControlEnabled) {
    throw new Error('内置浏览器操控未开启，请在设置 → 搜索与 Agent 中开启「AI 操控内置浏览器」')
  }
}

/** 浏览器面板「AI 正在操作」提示的统一包装。 */
export const withBrowserBusy = async <T>(label: string, run: () => Promise<T>): Promise<T> => {
  setBrowserAiBusy(label)
  try {
    return await run()
  } finally {
    setBrowserAiBusy(null)
  }
}

/**
 * 截图能否直接塞给主模型：开了视觉识图，且没有单独指定识图档案
 * （指定了独立识图档案说明主模型可能不支持图片，此时仍走那个档案转述）。
 */
export const canAttachImageToModel = () => {
  const settings = useSettings.getState()
  return settings.screenVisionEnabled && !settings.screenVisionProfileId
}

export const parseUiIndex = (raw: string) => {
  const index = Number(raw)
  if (!Number.isInteger(index) || index < 0) {
    throw new Error('节点索引无效，请先用 get_screen_snapshot 获取界面并使用其中的 index。')
  }
  return index
}

export const parseNormalizedCoordinate = (raw: string, field: string) => {
  const value = Number(raw)
  if (!Number.isInteger(value) || value < 0 || value > 1000) {
    throw new Error(`坐标无效：${field}=${raw}，必须是 0..1000 的整数（看截图网格标签读数）。`)
  }
  return value
}

export const requireShellAccess = () => {
  const settings = useSettings.getState()
  if (!settings.systemAccessEnabled || !settings.systemShellEnabled) {
    throw new Error('用户尚未开启系统命令，请到设置 → 设备与权限中开启「系统命令」并授权 Shizuku')
  }
}

export const requireTaskScheduler = () => {
  if (!Capacitor.isPluginAvailable('TaskScheduler')) {
    throw new Error('定时任务工具仅在 Android App 中可用。')
  }
}

export const isSystemFilesPath = (path: string) => {
  const normalized = normalizeWorkspacePath(path)
  return normalized === 'system-files' || normalized.startsWith('system-files/')
}

export const isPhoneFilesPath = (path: string) => {
  const normalized = normalizeWorkspacePath(path)
  return normalized === 'phone-files' || normalized.startsWith('phone-files/')
}

const isPrivateWorkspacePath = (path: string) =>
  isSystemFilesPath(path) || isPhoneFilesPath(path) || parseMountPath(path) !== null

export const canReadWorkspacePath = async (path: string) => {
  // 私有授权/手机导入目录只能通过专用工具访问，通用文件工具永久排除，不能靠开关绕过。
  if (isPrivateWorkspacePath(path)) {
    return false
  }
  return isSkillWorkspacePathAllowed(path, useSettings.getState().skillsEnabled)
}

/** 写、移、建目录、打包等操作共用的可写范围；空路径与只读挂载不放行。 */
export const canWriteWorkspacePath = async (path: string) => {
  if (!path || isPrivateWorkspacePath(path)) {
    return false
  }
  return isSkillWorkspacePathAllowed(path, useSettings.getState().skillsEnabled)
}

export const rejectMountPath = (path: string, action: string) => {
  if (parseMountPath(path) !== null) {
    throw new Error(`项目挂载的手机文件夹是只读的，不能${action}；请改用应用知识库路径`)
  }
}

export const stringListArg = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? '').trim()).filter(Boolean)
  }
  if (typeof value !== 'string' || !value.trim()) {
    return []
  }
  const trimmed = value.trim()
  if (trimmed.startsWith('[')) {
    const parsed: unknown = JSON.parse(trimmed)
    return Array.isArray(parsed) ? stringListArg(parsed) : []
  }
  return [trimmed]
}

/** 将原生密码类拒绝码转成模型可直接读到的结构化 JSON，避免笼统的插件异常文本。 */
export const passwordErrorToJson = (error: unknown): string | null => {
  const code = (error as { code?: unknown } | null)?.code
  if (code === 'NEED_PASSWORD' || code === 'WRONG_PASSWORD') {
    const message = error instanceof Error ? error.message : String(error)
    return JSON.stringify({ ok: false, code, message })
  }
  return null
}

export const requireBoundMount = (context: AgentToolContext, mountId: string) => {
  if (!context.workspaceMountIds?.includes(mountId)) {
    throw new Error(
      `手机文件夹 ${mountId} 未绑定到当前项目；可用 list_files 查看当前项目可用的文件夹，或请用户在项目设置中绑定`
    )
  }
}

export const taskToolError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('EXACT_ALARM_PERMISSION_REQUIRED')) {
    return '无法创建定时任务：请先允许应用使用精确闹钟。'
  }
  if (message.includes('NOTIFICATION_PERMISSION_REQUIRED')) {
    return '无法创建定时任务：请先允许应用发送通知。'
  }
  return message
}

export const listWorkspaceFiles = async (path = '') => {
  requireAgentTools()
  return AgentTools.listFiles({ path })
}

export const readWorkspaceFile = async (path: string) => {
  requireAgentTools()
  return AgentTools.readFile({ path })
}

export const writeWorkspaceFile = async (path: string, content: string) => {
  requireAgentTools()
  rejectMountPath(path, '写入知识库文件')
  const result = await AgentTools.writeFile({ path, content })
  invalidateStudyNotesIndex()
  return result
}

export const getWorkspacePath = async () => {
  requireAgentTools()
  return AgentTools.getWorkspace()
}

export const openWorkspaceFile = async (path: string) => {
  requireAgentTools()
  return AgentTools.openFile({ path })
}

export const deleteWorkspaceFile = async (path: string) => {
  requireAgentTools()
  rejectMountPath(path, '删除知识库文件')
  if (isSystemFilesPath(path) || isPhoneFilesPath(path)) {
    throw new Error('私有授权目录和手机导入目录不能通过通用工作区工具删除')
  }
  const result = await AgentTools.deleteFile({ path })
  invalidateStudyNotesIndex()
  return result
}

/** 撤销 Agent 的一次文件改动；会先确认文件没有被后续步骤再次修改。 */
export const revertFileChange = async (change: AgentFileChange) => {
  requireAgentTools()
  if (!change.undoable) {
    throw new Error('这次改动没有保存可撤销的快照')
  }
  const current = await readWorkspaceSnapshot(change.path)
  if (change.kind === 'create') {
    if (!current) {
      return
    }
    if (change.afterHash && hashText(current.content) !== change.afterHash) {
      throw new Error('文件在之后又被修改，无法安全撤销')
    }
    await AgentTools.deleteFile({ path: change.path })
    invalidateStudyNotesIndex()
    return
  }
  if (change.before === null) {
    throw new Error('没有保存修改前的内容')
  }
  if (current && change.afterHash && hashText(current.content) !== change.afterHash) {
    throw new Error('文件在之后又被修改，无法安全撤销')
  }
  if (current && change.kind === 'delete') {
    throw new Error('路径上已有新文件，无法安全撤销')
  }
  if (!current && change.kind === 'update') {
    throw new Error('文件已不存在，无法恢复')
  }
  await AgentTools.writeFile({ path: change.path, content: change.before })
  invalidateStudyNotesIndex()
}

export const deleteWorkspace = async () => {
  requireAgentTools()
  return AgentTools.deleteWorkspace()
}

export const parseDocumentSlides = (value: unknown): DocumentSlide[] | undefined => {
  if (!Array.isArray(value)) {
    return undefined
  }
  return value.flatMap((item): DocumentSlide[] => {
    if (!item || typeof item !== 'object') {
      return []
    }
    const record = item as Record<string, unknown>
    if (typeof record.title !== 'string' || !Array.isArray(record.bullets)) {
      return []
    }
    return [
      {
        title: record.title.slice(0, 120),
        bullets: record.bullets
          .filter((bullet): bullet is string => typeof bullet === 'string')
          .map((bullet) => bullet.slice(0, 1000))
          .slice(0, 16),
      },
    ]
  })
}

export const parseDocumentSheets = (value: unknown): DocumentSheet[] | undefined => {
  if (!Array.isArray(value)) {
    return undefined
  }
  return value.flatMap((item): DocumentSheet[] => {
    if (!item || typeof item !== 'object') {
      return []
    }
    const record = item as Record<string, unknown>
    if (typeof record.name !== 'string' || !Array.isArray(record.rows)) {
      return []
    }
    const rows = record.rows.flatMap((row): string[][] => {
      if (!Array.isArray(row)) {
        return []
      }
      return [row.map((cell) => String(cell ?? '').slice(0, 10_000)).slice(0, 200)]
    })
    return [{ name: record.name.slice(0, 31), rows: rows.slice(0, 5000) }]
  })
}

export const SNAPSHOT_NOTICE = /\n\n\[文件还有后续内容；使用 offset=\d+ 继续读取\]$/

/** 读取改动前的完整快照；目录或读取失败时返回 null。 */
export const readWorkspaceSnapshot = async (path: string) => {
  try {
    const result = await AgentTools.readFile({ path, maxBytes: MAX_SNAPSHOT_CHARS })
    return {
      content: result.content.replace(SNAPSHOT_NOTICE, ''),
      truncated: result.truncated,
    }
  } catch {
    return null
  }
}

/** 生成/下载类只新增文件，撤销时直接删除。 */
export const recordCreatedFile = (context: AgentToolContext, path: string, diff: string) => {
  context.onFileChange?.({
    id: crypto.randomUUID(),
    path,
    kind: 'create',
    before: null,
    beforeHash: null,
    afterHash: null,
    diff,
    undoable: true,
  })
}

/** 写入工作区文件：统一处理权限、差异确认与撤销记录。 */
export const writeWorkspaceFileWithChange = async (
  path: string,
  content: string,
  context: AgentToolContext
) => {
  rejectMountPath(path, '写入文件')
  if (!(await canWriteWorkspacePath(path))) {
    throw new Error('无法写入：授权文件/手机导入文件由用户管理，或所属技能已停用')
  }
  if (content.length > 1_000_000) {
    throw new Error('单次写入内容不能超过 1 MB')
  }
  const snapshot = await readWorkspaceSnapshot(path)
  const before = snapshot?.content ?? null
  const kind = before === null ? 'create' : 'update'
  const diff =
    (snapshot?.truncated ? '[文件较大，仅比较前 300k 字符]\n' : '') +
    buildTextDiff(before ?? '', content, path)
  if (context.approveChange) {
    const approved = await context.approveChange({ path, kind, diff })
    if (!approved) {
      throw new Error('用户拒绝写入，文件未修改')
    }
  }
  const result = await AgentTools.writeFile({ path, content })
  invalidateStudyNotesIndex()
  context.onFileChange?.({
    id: crypto.randomUUID(),
    path,
    kind,
    before: before !== null && !snapshot?.truncated ? before.slice(0, MAX_SNAPSHOT_CHARS) : null,
    beforeHash: before !== null ? hashText(before) : null,
    afterHash: hashText(content),
    diff,
    undoable: !snapshot?.truncated,
  })
  return result
}


export type ToolExecution = {
  name: string
  args: Record<string, string>
  rawArgs: Record<string, unknown>
  context: AgentToolContext
  signal: AbortSignal
  approveWorkspaceChange: (
    path: string,
    kind: 'create' | 'update' | 'delete',
    diff: string,
    rejectedMessage: string
  ) => Promise<void>
  approvePhoneChange: (
    path: string,
    kind: 'create' | 'update' | 'delete',
    diff: string,
    rejectedMessage: string
  ) => Promise<void>
  checkAutomationStopped: (op: string, target: string) => Promise<string | null>
  handleSensitiveBlock: (op: string, target: string, error: unknown) => string
}
