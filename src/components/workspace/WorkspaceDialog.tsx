import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { showToast } from '../base/toastState.js'
import {
  deleteWorkspace,
  deleteWorkspaceFile,
  getWorkspacePath,
  listWorkspaceFiles,
  openWorkspaceFile,
  readWorkspaceFile,
  writeWorkspaceFile,
  type FileEntry,
} from '../../services/agent/tools.js'
import {
  addTask,
  localDateString,
  nextTriggerAt,
  removeTask,
  taskScheduleError,
  updateTask,
  useTasks,
  type ScheduledTask,
  type TaskRepeat,
} from '../../services/tasks.js'
import {
  cancelTask,
  getSchedulerStatus,
  openExactAlarmSettings,
  openNotificationSettings,
  requestNotificationPermission,
  scheduleTask,
  type SchedulerStatus,
} from '../../services/taskScheduler.js'
import {
  createSkill,
  deleteSkill,
  importGithubSkill,
  importSkillArchive,
  importWorkspaceSkill,
  listInstalledSkills,
  readSkill,
  setSkillEnabled,
} from '../../services/skills/skills.js'
import type { SkillEntry } from '../../services/skills/types.js'
import { deliverWorkspaceFileToKy } from '../../services/bridge/localAiServer.js'
import { setSkillsEnabled, useSettings } from '../../services/settings.js'
import {
  getScheduledAutoRun,
  openAutoStartSettings,
  openBatteryOptimizationSettings,
  openOverlaySettings,
  setScheduledAutoRun,
  type ScheduledAutoRunStatus,
} from '../../services/backgroundRun.js'
import type { WorkspaceTab } from './workspaceDialogState.js'
import {
  clearAuthorizedFiles,
  deleteAuthorizedFileByPath,
} from '../../services/systemAccess/files.js'
import {
  clearImportedPhoneFiles,
  deleteImportedPhoneFile,
} from '../../services/systemAccess/phoneFiles.js'
import { PageShell } from '../navigation/PageShell.js'
import styles from './WorkspaceDialog.module.css'

import { WorkspaceIcon } from './WorkspaceIcons.js'
import {
  canPreviewWorkspaceFile,
  errorText,
  schedulerErrorText,
  skillImportSummary,
  workspaceErrorText,
  workspacePageStyle,
  workspaceTabsStyle,
  type DeletionTarget,
  type SkillAction,
} from './workspaceDialogUtils.js'
import { WorkspaceFilesPanel } from './WorkspaceFilesPanel.js'
import { WorkspaceSkillsPanel } from './WorkspaceSkillsPanel.js'
import { WorkspaceTasksPanel } from './WorkspaceTasksPanel.js'
import { WorkspaceDialogModals } from './WorkspaceDialogModals.js'

export const WorkspaceDialog = ({
  open,
  onClose,
  initialTab = 'files',
}: {
  open: boolean
  onClose: () => void
  initialTab?: WorkspaceTab
}) => {
  const [tab, setTab] = useState<WorkspaceTab>(initialTab)
  const [knowledgeView, setKnowledgeView] = useState<'files' | 'search'>('files')
  const previousOpen = useRef(false)
  const [path, setPath] = useState('')
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [workspacePath, setWorkspacePath] = useState('')
  const [filesError, setFilesError] = useState('')
  const [loadingFiles, setLoadingFiles] = useState(false)
  const [preview, setPreview] = useState<{ path: string; content: string } | null>(null)
  const [newFile, setNewFile] = useState({ path: '', content: '' })
  const [newFileModalOpen, setNewFileModalOpen] = useState(false)
  const [newFileFormOpen, setNewFileFormOpen] = useState(false)
  const [deletionTarget, setDeletionTarget] = useState<DeletionTarget | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  const [schedulerStatus, setSchedulerStatus] = useState<SchedulerStatus | null>(null)
  const [statusLoading, setStatusLoading] = useState(false)
  const [autoRunStatus, setAutoRunStatus] = useState<ScheduledAutoRunStatus | null>(null)
  const [taskFormOpen, setTaskFormOpen] = useState(false)
  const [taskForm, setTaskForm] = useState({
    title: '',
    prompt: '',
    category: '工作',
    date: localDateString(),
    time: '09:00',
    repeat: 'once' as TaskRepeat,
  })
  const tasks = useTasks((state) => state.tasks)
  const skillsEnabled = useSettings((state) => state.skillsEnabled)
  const [skills, setSkills] = useState<SkillEntry[]>([])
  const [loadingSkills, setLoadingSkills] = useState(false)
  const [skillsError, setSkillsError] = useState('')
  const [githubInput, setGithubInput] = useState('')
  const [workspaceSkillPath, setWorkspaceSkillPath] = useState('')
  const [manualSkill, setManualSkill] = useState({ name: '', description: '', instructions: '' })
  const [manualSkillFormOpen, setManualSkillFormOpen] = useState(false)
  const [skillAction, setSkillAction] = useState<SkillAction | ''>('')
  const [skillActionName, setSkillActionName] = useState('')
  const [skillDeletionTarget, setSkillDeletionTarget] = useState<SkillEntry | null>(null)
  const [skillPreview, setSkillPreview] = useState<{
    name: string
    path: string
    content: string
  } | null>(null)
  const [skillPreviewLoading, setSkillPreviewLoading] = useState(false)
  const zipInputRef = useRef<HTMLInputElement>(null)
  const dialogOpenRef = useRef(open)
  dialogOpenRef.current = open
  const skillsBusy = skillAction !== '' || loadingSkills

  const refreshStatus = async () => {
    setStatusLoading(true)
    try {
      setSchedulerStatus(await getSchedulerStatus())
    } catch (error) {
      showToast(schedulerErrorText(error))
    } finally {
      setStatusLoading(false)
    }
  }

  const refreshAutoRun = async () => {
    try {
      setAutoRunStatus(await getScheduledAutoRun())
    } catch {
      setAutoRunStatus(null)
    }
  }

  const refresh = async (nextPath = path) => {
    setLoadingFiles(true)
    setFilesError('')
    try {
      const [fileList, root] = await Promise.all([listWorkspaceFiles(nextPath), getWorkspacePath()])
      setEntries(fileList.entries)
      setWorkspacePath(root.path)
      setPath(nextPath)
      setPreview(null)
    } catch (error) {
      setFilesError(errorText(error))
    } finally {
      setLoadingFiles(false)
    }
  }

  const refreshSkills = useCallback(async () => {
    setLoadingSkills(true)
    setSkillsError('')
    try {
      setSkills(await listInstalledSkills())
    } catch (error) {
      setSkillsError(errorText(error))
      throw error
    } finally {
      setLoadingSkills(false)
    }
  }, [])

  const refreshSkillsWithToast = useCallback(() => {
    void refreshSkills().catch((error: unknown) => {
      if (dialogOpenRef.current) {
        showToast(`技能加载失败：${errorText(error)}`)
      }
    })
  }, [refreshSkills])

  const toggleSkillsEnabled = () => {
    const enabled = !skillsEnabled
    setSkillsEnabled(enabled)
    showToast(enabled ? '技能库已开启' : '技能库已关闭，已安装技能不会提供给 Agent')
  }

  const importGithub = async () => {
    const input = githubInput.trim()
    if (!input) {
      showToast('请填写 GitHub 仓库链接')
      return
    }
    if (skillsBusy) {
      return
    }
    setSkillAction('github')
    showToast('正在从 GitHub 下载并导入技能…')
    try {
      const result = await importGithubSkill(input)
      await refreshSkills()
      setGithubInput('')
      if (dialogOpenRef.current) {
        showToast(skillImportSummary(result))
      }
    } catch (error) {
      if (dialogOpenRef.current) {
        showToast(`GitHub 导入失败：${errorText(error)}`)
      }
    } finally {
      setSkillAction('')
      setSkillActionName('')
    }
  }

  const importZip = async (file: File) => {
    if (skillsBusy) {
      return
    }
    setSkillAction('zip')
    showToast(`正在导入 ZIP 技能：${file.name}`)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const result = await importSkillArchive(bytes, 'zip')
      await refreshSkills()
      if (dialogOpenRef.current) {
        showToast(skillImportSummary(result))
      }
    } catch (error) {
      if (dialogOpenRef.current) {
        showToast(`ZIP 导入失败：${errorText(error)}`)
      }
    } finally {
      setSkillAction('')
      setSkillActionName('')
    }
  }

  const importWorkspace = async () => {
    const sourcePath = workspaceSkillPath.trim()
    if (!sourcePath) {
      showToast('请填写工作区技能文件夹路径')
      return
    }
    if (skillsBusy) {
      return
    }
    setSkillAction('workspace')
    showToast('正在从工作区导入技能…')
    try {
      const skill = await importWorkspaceSkill(sourcePath)
      await refreshSkills()
      setWorkspaceSkillPath('')
      if (dialogOpenRef.current) {
        showToast(`已从工作区导入：${skill.name}`)
      }
    } catch (error) {
      if (dialogOpenRef.current) {
        showToast(`工作区导入失败：${errorText(error)}`)
      }
    } finally {
      setSkillAction('')
      setSkillActionName('')
    }
  }

  const createManualSkill = async () => {
    const name = manualSkill.name.trim()
    const description = manualSkill.description.trim()
    const instructions = manualSkill.instructions.trim()
    if (!name || !description || !instructions) {
      showToast('请填写技能名称、描述和指令')
      return
    }
    if (skillsBusy) {
      return
    }
    setSkillAction('manual')
    showToast('正在创建技能…')
    try {
      await createSkill({ name, description, instructions, source: 'manual' })
      await refreshSkills()
      setManualSkill({ name: '', description: '', instructions: '' })
      setManualSkillFormOpen(false)
      if (dialogOpenRef.current) {
        showToast(`技能已创建：${name}`)
      }
    } catch (error) {
      if (dialogOpenRef.current) {
        showToast(`技能创建失败：${errorText(error)}`)
      }
    } finally {
      setSkillAction('')
      setSkillActionName('')
    }
  }

  const toggleSkill = async (skill: SkillEntry) => {
    if (skillsBusy) {
      return
    }
    const enabled = !skill.enabled
    setSkillAction('toggle')
    setSkillActionName(skill.name)
    try {
      await setSkillEnabled(skill.name, enabled)
      setSkills((current) =>
        current.map((item) => (item.name === skill.name ? { ...item, enabled } : item))
      )
      if (dialogOpenRef.current) {
        showToast(`已${enabled ? '启用' : '停用'}技能：${skill.name}`)
      }
    } catch (error) {
      if (dialogOpenRef.current) {
        showToast(`技能状态更新失败：${errorText(error)}`)
      }
    } finally {
      setSkillAction('')
      setSkillActionName('')
    }
  }

  const viewSkill = async (skill: SkillEntry) => {
    if (skillsBusy) {
      return
    }
    setSkillAction('view')
    setSkillActionName(skill.name)
    setSkillPreview({ name: skill.name, path: skill.path, content: '' })
    setSkillPreviewLoading(true)
    showToast('正在读取 SKILL.md…')
    try {
      const installed = await readSkill(skill.name)
      const file = await readWorkspaceFile(installed.path)
      if (file.truncated) {
        throw new Error('SKILL.md 超过读取上限')
      }
      if (!dialogOpenRef.current) {
        return
      }
      setSkillPreview({ name: installed.name, path: installed.path, content: file.content })
    } catch (error) {
      if (dialogOpenRef.current) {
        setSkillPreview(null)
        showToast(`SKILL.md 读取失败：${errorText(error)}`)
      }
    } finally {
      setSkillPreviewLoading(false)
      setSkillAction('')
      setSkillActionName('')
    }
  }

  const confirmSkillDeletion = async () => {
    if (!skillDeletionTarget || skillsBusy) {
      return
    }
    const target = skillDeletionTarget
    setSkillAction('delete')
    setSkillActionName(target.name)
    showToast('正在删除技能…')
    try {
      await deleteSkill(target.name)
      setSkills((current) => current.filter((item) => item.name !== target.name))
      if (skillPreview?.name === target.name) {
        setSkillPreview(null)
      }
      setSkillDeletionTarget(null)
      if (dialogOpenRef.current) {
        showToast(`技能已删除：${target.name}`)
      }
    } catch (error) {
      if (dialogOpenRef.current) {
        showToast(`技能删除失败：${errorText(error)}`)
      }
    } finally {
      setSkillAction('')
      setSkillActionName('')
    }
  }

  useEffect(() => {
    if (open && !previousOpen.current) {
      setTab(initialTab)
    }
    previousOpen.current = open
  }, [open, initialTab])

  useEffect(() => {
    if (!open) {
      setNewFileModalOpen(false)
      setNewFileFormOpen(false)
      setTaskFormOpen(false)
      setSkillDeletionTarget(null)
      setSkillPreview(null)
      setSkillPreviewLoading(false)
      return
    }
    void refresh('')
    void refreshStatus()
    void refreshAutoRun()
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshStatus()
        void refreshAutoRun()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [open])

  useEffect(() => {
    if (open && tab === 'skills') {
      refreshSkillsWithToast()
    }
  }, [open, refreshSkillsWithToast, tab])

  const groupedTasks = useMemo(() => {
    const groups = new Map<string, ScheduledTask[]>()
    for (const task of tasks) {
      const category = task.category || '未分类'
      groups.set(category, [...(groups.get(category) ?? []), task])
    }
    return [...groups.entries()]
  }, [tasks])

  const fileGroups = useMemo(() => {
    const sorted = [...entries].sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'directory' ? -1 : 1
      }
      return a.name.localeCompare(b.name, 'zh-CN')
    })
    if (path) {
      return [[path.split('/').at(-1) || '当前目录', sorted]] as Array<[string, FileEntry[]]>
    }
    const directories = sorted.filter((entry) => entry.type === 'directory')
    const looseFiles = sorted.filter((entry) => entry.type !== 'directory')
    const groups = directories.map((entry) => [entry.name, [entry]] as [string, FileEntry[]])
    if (looseFiles.length > 0) {
      groups.push(['未分类文件', looseFiles])
    }
    return groups
  }, [entries, path])

  const openWithSystem = async (path: string) => {
    try {
      await openWorkspaceFile(path)
    } catch (error) {
      showToast(workspaceErrorText(error))
    }
  }

  const openInKy = async (path: string) => {
    try {
      const result = await deliverWorkspaceFileToKy(path)
      showToast(
        result.via === 'ky-inbox'
          ? '已投递到 KY 收件箱，KY 将导入为学习笔记'
          : '已投递文件链接到 KY 收件箱，KY 拉取后打开'
      )
    } catch (error) {
      showToast(workspaceErrorText(error))
    }
  }

  const openFile = async (entry: FileEntry) => {
    if (entry.type === 'directory') {
      await refresh(entry.path)
      return
    }
    if (!canPreviewWorkspaceFile(entry)) {
      await openWithSystem(entry.path)
      return
    }
    try {
      const file = await readWorkspaceFile(entry.path)
      setPreview({ path: file.path, content: file.content })
    } catch (error) {
      showToast(errorText(error))
    }
  }

  const confirmDeletion = async () => {
    if (!deletionTarget || deletePending) {
      return
    }
    setDeletePending(true)
    try {
      if (deletionTarget.kind === 'workspace') {
        await deleteWorkspace()
        // 整个工作区被清空后，同步清理授权记录，避免残留指向不存在文件的条目。
        await clearAuthorizedFiles()
        setPath('')
        setPreview(null)
        setNewFile({ path: '', content: '' })
        await refresh('')
        showToast('知识库已清空')
      } else {
        const targetPath = deletionTarget.path
        if (targetPath === 'system-files') {
          await clearAuthorizedFiles()
        } else if (targetPath.startsWith('system-files/')) {
          await deleteAuthorizedFileByPath(targetPath)
        } else if (targetPath === 'phone-files') {
          await clearImportedPhoneFiles()
        } else if (targetPath.startsWith('phone-files/')) {
          await deleteImportedPhoneFile(targetPath)
        } else {
          await deleteWorkspaceFile(targetPath)
        }
        if (preview?.path === targetPath || preview?.path.startsWith(`${targetPath}/`)) {
          setPreview(null)
        }
        await refresh()
        showToast(`已删除：${deletionTarget.name}`)
      }
      setDeletionTarget(null)
    } catch (error) {
      showToast(errorText(error))
    } finally {
      setDeletePending(false)
    }
  }

  const openNewFileModal = () => {
    setNewFileFormOpen(false)
    setNewFileModalOpen(true)
  }

  const createFile = async () => {
    if (!newFile.path.trim()) {
      showToast('请填写文件路径')
      return
    }
    try {
      await writeWorkspaceFile(newFile.path.trim(), newFile.content)
      setNewFile({ path: '', content: '' })
      setNewFileFormOpen(false)
      setNewFileModalOpen(false)
      await refresh()
      showToast('文件已创建')
    } catch (error) {
      showToast(errorText(error))
    }
  }

  const enableNotifications = async (status: SchedulerStatus | null = schedulerStatus) => {
    try {
      if (status?.canRequestNotifications) {
        await requestNotificationPermission()
      } else {
        await openNotificationSettings()
      }
      await refreshStatus()
    } catch (error) {
      showToast(errorText(error))
    }
  }

  const openExactAlarms = async () => {
    try {
      await openExactAlarmSettings()
    } catch (error) {
      showToast(schedulerErrorText(error))
    }
  }

  const toggleAutoRun = async () => {
    if (!autoRunStatus) {
      return
    }
    const next = !autoRunStatus.enabled
    try {
      await setScheduledAutoRun(next)
      const status = await getScheduledAutoRun()
      setAutoRunStatus(status)
      if (next && status && !status.overlay) {
        showToast('请允许“显示在其他应用上层”，否则到点只能发通知，无法自动打开执行')
      } else if (next && status && !status.batteryIgnored) {
        showToast('建议同时忽略电池优化，避免华为在后台清理任务')
      }
    } catch (error) {
      showToast(errorText(error))
    }
  }

  const createTask = async () => {
    if (!taskForm.title.trim() || !taskForm.prompt.trim()) {
      showToast('请填写任务名称和执行内容')
      return
    }
    const status = await getSchedulerStatus()
    setSchedulerStatus(status)
    if (status && !status.exactAlarms) {
      showToast('请先允许精确闹钟，再创建定时任务')
      void openExactAlarms()
      return
    }
    if (status && !status.notifications) {
      showToast('请先允许通知，再创建定时任务')
      void enableNotifications(status)
      return
    }
    const task = addTask({
      title: taskForm.title.trim(),
      prompt: taskForm.prompt.trim(),
      category: taskForm.category.trim() || '未分类',
      date: taskForm.date,
      time: taskForm.time,
      repeat: taskForm.repeat,
    })
    const validationError = taskScheduleError(task)
    if (validationError) {
      removeTask(task.id)
      showToast(validationError)
      return
    }
    try {
      await scheduleTask(task, nextTriggerAt(task))
      setTaskForm({
        title: '',
        prompt: '',
        category: taskForm.category,
        date: taskForm.date,
        time: taskForm.time,
        repeat: taskForm.repeat,
      })
      setTaskFormOpen(false)
      showToast('定时任务已创建')
    } catch (error) {
      removeTask(task.id)
      showToast(schedulerErrorText(error))
      await refreshStatus()
    }
  }

  const toggleTask = async (task: ScheduledTask) => {
    updateTask(task.id, { enabled: !task.enabled })
    try {
      if (task.enabled) {
        await cancelTask(task.id)
      } else {
        const enabledTask = { ...task, enabled: true }
        const validationError = taskScheduleError(enabledTask)
        if (validationError) {
          throw new Error(validationError)
        }
        await scheduleTask(enabledTask, nextTriggerAt(enabledTask))
      }
    } catch (error) {
      updateTask(task.id, { enabled: task.enabled })
      showToast(schedulerErrorText(error))
      await refreshStatus()
    }
  }

  const deleteTask = async (task: ScheduledTask) => {
    try {
      await cancelTask(task.id)
      removeTask(task.id)
    } catch (error) {
      showToast(errorText(error))
    }
  }

  const permissionTone = (ready: boolean) => {
    if (statusLoading) {
      return styles.checking
    }
    if (!schedulerStatus) {
      return styles.unavailable
    }
    return ready ? styles.good : styles.warning
  }

  const permissionText = (ready: boolean, enabledText: string, disabledText: string) => {
    if (statusLoading) {
      return '检查中…'
    }
    if (!schedulerStatus) {
      return '当前环境不可用'
    }
    return ready ? enabledText : disabledText
  }

  const pageTitle = tab === 'files' ? '知识库' : tab === 'tasks' ? '定时任务' : '技能库'
  const pageDescription =
    tab === 'files'
      ? '管理本地资料与工作区文件，并检索知识库内容与来源。'
      : tab === 'tasks'
        ? '管理定时提醒与预设提示词，到点后自动发送到当前会话。'
        : '导入、启用和管理可复用技能，按需提供给 Agent。'

  return (
    <>
      <PageShell title={pageTitle} description={pageDescription} onBack={onClose}>
        <div className={styles.workspace} style={workspacePageStyle}>
          <div
            className={styles.tabs}
            style={workspaceTabsStyle}
            role="tablist"
            aria-label="知识库、定时任务与技能库"
          >
            <button
              id="workspace-files-tab"
              type="button"
              role="tab"
              aria-selected={tab === 'files'}
              aria-controls="workspace-files-panel"
              className={tab === 'files' ? `${styles.tab} ${styles.active}` : styles.tab}
              onClick={() => setTab('files')}
            >
              <WorkspaceIcon name="folder" size={17} />
              <span>知识库</span>
            </button>
            <button
              id="workspace-tasks-tab"
              type="button"
              role="tab"
              aria-selected={tab === 'tasks'}
              aria-controls="workspace-tasks-panel"
              className={tab === 'tasks' ? `${styles.tab} ${styles.active}` : styles.tab}
              onClick={() => setTab('tasks')}
            >
              <WorkspaceIcon name="alarm" size={17} />
              <span>定时任务</span>
              <span className={styles.tabCount}>{tasks.length}</span>
            </button>
            <button
              id="workspace-skills-tab"
              type="button"
              role="tab"
              aria-selected={tab === 'skills'}
              aria-controls="workspace-skills-panel"
              className={tab === 'skills' ? `${styles.tab} ${styles.active}` : styles.tab}
              onClick={() => setTab('skills')}
            >
              <WorkspaceIcon name="book-open" size={17} />
              <span>技能库</span>
            </button>
          </div>

          {tab === 'files' ? (
            <WorkspaceFilesPanel
              knowledgeView={knowledgeView}
              setKnowledgeView={setKnowledgeView}
              workspacePath={workspacePath}
              openNewFileModal={openNewFileModal}
              path={path}
              refresh={refresh}
              loadingFiles={loadingFiles}
              filesError={filesError}
              fileGroups={fileGroups}
              openFile={openFile}
              preview={preview}
              openInKy={openInKy}
              openWithSystem={openWithSystem}
              setDeletionTarget={setDeletionTarget}
            />
          ) : tab === 'skills' ? (
            <WorkspaceSkillsPanel
              skillsBusy={skillsBusy}
              refreshSkillsWithToast={refreshSkillsWithToast}
              loadingSkills={loadingSkills}
              skillsEnabled={skillsEnabled}
              toggleSkillsEnabled={toggleSkillsEnabled}
              githubInput={githubInput}
              setGithubInput={setGithubInput}
              importGithub={importGithub}
              skillAction={skillAction}
              zipInputRef={zipInputRef}
              importZip={importZip}
              workspaceSkillPath={workspaceSkillPath}
              setWorkspaceSkillPath={setWorkspaceSkillPath}
              importWorkspace={importWorkspace}
              manualSkillFormOpen={manualSkillFormOpen}
              setManualSkillFormOpen={setManualSkillFormOpen}
              manualSkill={manualSkill}
              setManualSkill={setManualSkill}
              createManualSkill={createManualSkill}
              skills={skills}
              skillsError={skillsError}
              skillActionName={skillActionName}
              toggleSkill={toggleSkill}
              viewSkill={viewSkill}
              setSkillDeletionTarget={setSkillDeletionTarget}
            />
          ) : (
            <WorkspaceTasksPanel
              taskFormOpen={taskFormOpen}
              setTaskFormOpen={setTaskFormOpen}
              schedulerStatus={schedulerStatus}
              statusLoading={statusLoading}
              autoRunStatus={autoRunStatus}
              permissionTone={permissionTone}
              permissionText={permissionText}
              enableNotifications={enableNotifications}
              openExactAlarms={openExactAlarms}
              toggleAutoRun={toggleAutoRun}
              openOverlaySettings={openOverlaySettings}
              openBatteryOptimizationSettings={openBatteryOptimizationSettings}
              openAutoStartSettings={openAutoStartSettings}
              taskForm={taskForm}
              setTaskForm={setTaskForm}
              groupedTasks={groupedTasks}
              createTask={createTask}
              toggleTask={toggleTask}
              deleteTask={deleteTask}
            />
          )}
        </div>
      </PageShell>

      <WorkspaceDialogModals
        newFileModalOpen={newFileModalOpen}
        setNewFileModalOpen={setNewFileModalOpen}
        newFileFormOpen={newFileFormOpen}
        setNewFileFormOpen={setNewFileFormOpen}
        newFile={newFile}
        setNewFile={setNewFile}
        createFile={createFile}
        skillPreview={skillPreview}
        setSkillPreview={setSkillPreview}
        skillPreviewLoading={skillPreviewLoading}
        skillDeletionTarget={skillDeletionTarget}
        setSkillDeletionTarget={setSkillDeletionTarget}
        skillsBusy={skillsBusy}
        confirmSkillDeletion={confirmSkillDeletion}
        skillAction={skillAction}
        skillActionName={skillActionName}
        deletionTarget={deletionTarget}
        setDeletionTarget={setDeletionTarget}
        deletePending={deletePending}
        confirmDeletion={confirmDeletion}
      />
    </>
  )
}