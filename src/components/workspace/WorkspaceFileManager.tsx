import { useCallback, useEffect, useMemo, useState } from 'react'
import { showToast } from '../base/toastState.js'
import { Modal } from '../base/Modal.js'
import { Button } from '../base/Button.js'
import { AgentTools } from '../../services/agent/agentToolsPlugin.js'
import {
  mkdirPhonePath,
  readPhoneText,
  requestAllFilesAccess,
} from '../../services/systemAccess/phoneFiles.js'
import { deleteAuthorizedFileByPath } from '../../services/systemAccess/files.js'
import {
  archiveBaseName,
  archiveErrorCode,
  cancelArchiveOp,
  checkPhoneAccessGranted,
  importSafToWorkspace,
  isArchiveName,
  listScopeEntries,
  moveScopePath,
  onArchiveProgress,
  shareScopeFile,
  transferScopePath,
  unzipScopeFile,
  deleteScopePath,
  zipScopeFiles,
  type FileScope,
  type ScopeEntry,
} from '../../services/files/fileOps.js'
import { KY_DELIVERABLE_EXT_RE } from '../../services/bridge/localAiServer.js'
import { detectKyJsonModule, kyJsonModuleLabel } from '../../services/bridge/kyDeliveryProtocol.js'
import { canPreviewWorkspaceFile, formatFileSize } from './workspaceDialogUtils.js'
import { WorkspaceIcon } from './WorkspaceIcons.js'
import { ArchiveInspectorModal } from './ArchiveInspectorModal.js'
import styles from './WorkspaceDialog.module.css'

type DeletionRequest = {
  kind: 'file'
  path: string
  name: string
  type: ScopeEntry['type']
  scope?: FileScope
}

type ZipDialogState = {
  sources: ScopeEntry[]
  fileName: string
  password: string
  exportMode: 'none' | 'share' | 'download'
}

type TransferDialogState = {
  items: ScopeEntry[]
  mode: 'copy' | 'move'
  destScope: FileScope
  destDir: string
}

type PasswordRetryState = {
  message: string
  retry: (password: string) => Promise<void>
}

const joinPath = (base: string, name: string) => (base ? `${base}/${name}` : name)
const parentDir = (path: string) => {
  const index = path.lastIndexOf('/')
  return index > 0 ? path.slice(0, index) : ''
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))

const friendlyError = (error: unknown) => {
  const code = archiveErrorCode(error)
  if (code === 'ALL_FILES_ACCESS_NOT_GRANTED') {
    return '尚未授予手机「所有文件访问」权限，可点击下方授权按钮或到系统设置开启。'
  }
  return errorMessage(error)
}

const stampName = (ext = '.zip') => {
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12)
  return `archive-${stamp}${ext}`
}

const formatBadgeLabel = (name: string) => {
  const lower = name.toLowerCase()
  if (lower.endsWith('.tar.gz')) {
    return 'TAR.GZ'
  }
  if (lower.endsWith('.tar.xz')) {
    return 'TAR.XZ'
  }
  return (lower.split('.').pop() || '').toUpperCase()
}

const isProtectedRoot = (entry: ScopeEntry) =>
  entry.path === 'system-files' || entry.path === 'phone-files'

const uniqueFolder = (dir: string, base: string, entries: ScopeEntry[]) => {
  const names = new Set(entries.map((entry) => entry.name.toLowerCase()))
  let candidate = base || 'unpacked'
  let index = 1
  while (names.has(candidate.toLowerCase())) {
    candidate = `${base}-${++index}`
  }
  return joinPath(dir, candidate)
}

const deleteManagedScopePath = (scope: FileScope, path: string) => {
  if (scope === 'workspace') {
    if (path.startsWith('system-files/')) {
      return deleteAuthorizedFileByPath(path)
    }
  }
  return deleteScopePath(scope, path)
}

export const WorkspaceFileManager = ({
  openNewFileModal,
  openInKy,
  onDeleteOne,
  filesVersion,
}: {
  openNewFileModal: () => void
  openInKy: (workspacePath: string) => Promise<void>
  onDeleteOne: (request: DeletionRequest) => void
  filesVersion: number
}) => {
  const [scope, setScope] = useState<FileScope>('workspace')
  const [dir, setDir] = useState('')
  const [entries, setEntries] = useState<ScopeEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [phoneGranted, setPhoneGranted] = useState(true)
  const [filter, setFilter] = useState('')
  const [multiSelect, setMultiSelect] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [menuEntry, setMenuEntry] = useState<ScopeEntry | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<ScopeEntry | null>(null)
  const [preview, setPreview] = useState<{
    path: string
    content: string
    fromWorkspace: boolean
  } | null>(null)
  const [zipDialog, setZipDialog] = useState<ZipDialogState | null>(null)
  const [zipBusy, setZipBusy] = useState(false)
  const [transferDialog, setTransferDialog] = useState<TransferDialogState | null>(null)
  const [renameDialog, setRenameDialog] = useState<{ entry: ScopeEntry; value: string } | null>(
    null
  )
  const [mkdirOpen, setMkdirOpen] = useState(false)
  const [mkdirName, setMkdirName] = useState('')
  const [passwordRetry, setPasswordRetry] = useState<
    (PasswordRetryState & { value: string }) | null
  >(null)
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)
  const [batchBusy, setBatchBusy] = useState(false)
  const [tasks, setTasks] = useState<
    Array<{ opId: string; label: string; percent: number; entry: string }>
  >([])

  const reload = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const list = await listScopeEntries(scope, dir)
      list.sort((a, b) =>
        a.type !== b.type
          ? a.type === 'directory'
            ? -1
            : 1
          : a.name.localeCompare(b.name, 'zh-CN')
      )
      setEntries(list)
      setSelected(new Set())
    } catch (err) {
      setError(friendlyError(err))
      setEntries([])
    } finally {
      setLoading(false)
    }
  }, [dir, scope])

  useEffect(() => {
    void reload()
  }, [reload, filesVersion])

  useEffect(() => {
    void checkPhoneAccessGranted().then(setPhoneGranted)
  }, [])

  useEffect(
    () =>
      onArchiveProgress((event) => {
        setTasks((prev) =>
          prev.map((task) =>
            task.opId === event.opId
              ? { ...task, percent: event.percent, entry: event.currentEntry }
              : task
          )
        )
      }),
    []
  )

  const runTracked = useCallback(
    async <T,>(label: string, work: (opId: string) => Promise<T>): Promise<T> => {
      const opId = crypto.randomUUID()
      setTasks((prev) => [...prev, { opId, label, percent: 0, entry: '' }])
      try {
        return await work(opId)
      } finally {
        setTasks((prev) => prev.filter((task) => task.opId !== opId))
      }
    },
    []
  )

  const openDir = (nextScope: FileScope, nextDir: string) => {
    setScope(nextScope)
    setDir(nextDir)
    setMultiSelect(false)
    setSelected(new Set())
    setPreview(null)
    setFilter('')
  }

  const openTextPreview = async (scopeToRead: FileScope, entryPath: string) => {
    if (scopeToRead === 'phone') {
      const file = await readPhoneText(entryPath)
      setPreview({ path: entryPath, content: file.content, fromWorkspace: false })
      return
    }
    const file = await AgentTools.readFile({ path: entryPath, maxBytes: 2 * 1024 * 1024 })
    setPreview({ path: entryPath, content: file.content, fromWorkspace: true })
  }

  const openEntry = async (entry: ScopeEntry) => {
    if (entry.type === 'directory') {
      openDir(scope, entry.path)
      return
    }
    if (isArchiveName(entry.name)) {
      setArchiveTarget(entry)
      return
    }
    if (
      canPreviewWorkspaceFile({
        name: entry.name,
        path: entry.path,
        type: 'file',
        size: entry.size,
        modifiedAt: entry.modifiedAt,
      }) &&
      entry.size <= 2 * 1024 * 1024
    ) {
      try {
        await openTextPreview(scope, entry.path)
      } catch (err) {
        showToast(friendlyError(err))
      }
      return
    }
    if (scope === 'workspace') {
      try {
        await AgentTools.openFile({ path: entry.path })
      } catch (err) {
        showToast(
          errorMessage(err).includes('NO_APP_TO_OPEN_FILE')
            ? '没有找到可以打开此文件的应用'
            : friendlyError(err)
        )
      }
    } else {
      setMenuEntry(entry)
    }
  }

  const toggleSelect = (path: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(path)) {
        next.delete(path)
      } else {
        next.add(path)
      }
      return next
    })
  }

  const selectedEntries = useMemo(
    () => entries.filter((entry) => selected.has(entry.path)),
    [entries, selected]
  )

  const doZip = async (state: ZipDialogState, targetScope: FileScope, targetDir: string) => {
    const cleanName = state.fileName.trim().endsWith('.zip')
      ? state.fileName.trim()
      : `${state.fileName.trim() || stampName()}.zip`
    if (!state.sources.length || !cleanName) {
      showToast('请填写压缩包名称')
      return
    }
    setZipBusy(true)
    try {
      const result = await runTracked('打包 ZIP', (opId) =>
        zipScopeFiles(
          targetScope,
          state.sources.map((item) => item.path),
          joinPath(targetDir, cleanName),
          { password: state.password || undefined, opId }
        )
      )
      setZipDialog(null)
      setMultiSelect(false)
      showToast(`已打包 ${result.entryCount} 项：${cleanName}`)
      if (state.exportMode === 'share') {
        await shareScopeFile(targetScope, result.path)
      } else if (state.exportMode === 'download' && targetScope !== 'phone') {
        await exportItemsToDownload(targetScope, [
          { ...state.sources[0], path: result.path, name: cleanName },
        ])
      }
      await reload()
    } catch (err) {
      showToast(friendlyError(err))
    } finally {
      setZipBusy(false)
    }
  }

  const exportItemsToDownload = async (fromScope: FileScope, items: ScopeEntry[]) => {
    for (const item of items) {
      try {
        await runTracked('导出到 Download', (opId) =>
          transferScopePath(fromScope, item.path, 'phone', `Download/${item.name}`, 'copy', opId)
        )
      } catch {
        const suffix = new Date().toISOString().slice(11, 19).replace(/:/g, '')
        await runTracked('导出到 Download', (opId) =>
          transferScopePath(
            fromScope,
            item.path,
            'phone',
            `Download/${item.name}-${suffix}`,
            'copy',
            opId
          )
        )
      }
    }
    showToast(`已导出 ${items.length} 项到手机 Download 目录`)
  }

  const submitTransfer = async () => {
    if (!transferDialog) {
      return
    }
    const { items, mode, destScope, destDir } = transferDialog
    try {
      for (const item of items) {
        const toPath = joinPath(destDir.trim(), item.name)
        await runTracked(mode === 'move' ? '移动文件' : '复制文件', (opId) =>
          scope === destScope && mode === 'move'
            ? moveScopePath(scope, item.path, toPath)
            : transferScopePath(scope, item.path, destScope, toPath, mode, opId)
        )
      }
      setTransferDialog(null)
      setMultiSelect(false)
      showToast(`已${mode === 'move' ? '移动' : '复制'} ${items.length} 项`)
      await reload()
    } catch (err) {
      showToast(friendlyError(err))
    }
  }

  const submitRename = async () => {
    if (!renameDialog) {
      return
    }
    const clean = renameDialog.value.trim().replace(/[\\/]/g, '')
    if (!clean || clean === renameDialog.entry.name) {
      setRenameDialog(null)
      return
    }
    try {
      await moveScopePath(
        scope,
        renameDialog.entry.path,
        joinPath(parentDir(renameDialog.entry.path), clean)
      )
      setRenameDialog(null)
      showToast('已重命名')
      await reload()
    } catch (err) {
      showToast(friendlyError(err))
    }
  }

  const submitMkdir = async () => {
    const clean = mkdirName.trim().replace(/[\\/]/g, '')
    if (!clean) {
      showToast('请输入文件夹名称')
      return
    }
    try {
      if (scope === 'phone') {
        await mkdirPhonePath(joinPath(dir, clean))
      } else {
        await AgentTools.mkdir({ path: joinPath(dir, clean) })
      }
      setMkdirOpen(false)
      setMkdirName('')
      showToast('文件夹已创建')
      await reload()
    } catch (err) {
      showToast(friendlyError(err))
    }
  }

  const runUnzip = async (options: {
    archive: ScopeEntry
    archiveScope: FileScope
    destDir: string
    entries?: string[]
    password: string
    smartFolder: boolean
    toWorkspace?: boolean
  }) => {
    await runTracked('解压文件', (opId) =>
      unzipScopeFile(options.archiveScope, options.archive.path, options.destDir, {
        entries: options.entries,
        password: options.password || undefined,
        smartFolder: options.smartFolder,
        opId,
        toWorkspace: options.toWorkspace,
      })
    )
    showToast(`已解压到 ${options.destDir}`)
    await reload()
  }

  const startQuickUnzip = async (entry: ScopeEntry, withPassword = '') => {
    const destDir = uniqueFolder(dir, archiveBaseName(entry.name), entries)
    try {
      await runUnzip({
        archive: entry,
        archiveScope: scope,
        destDir,
        password: withPassword,
        smartFolder: true,
      })
    } catch (err) {
      const code = archiveErrorCode(err)
      if ((code === 'NEED_PASSWORD' || code === 'WRONG_PASSWORD') && !withPassword) {
        setPasswordRetry({
          value: '',
          message:
            code === 'WRONG_PASSWORD'
              ? '密码不正确，请重新输入解压密码'
              : '该压缩包已加密，请输入解压密码',
          retry: async (pass) => {
            await startQuickUnzip(entry, pass)
          },
        })
        return
      }
      showToast(friendlyError(err))
    }
  }

  const openInspectorEntry = async (entryPath: string, password: string, toKy: boolean) => {
    const target = archiveTarget
    if (!target) {
      throw new Error('压缩包已关闭')
    }
    const baseDir = await runTracked('提取包内文件', async (opId) => {
      const targetBase = uniqueFolder('archive-imports', archiveBaseName(target.name), [])
      const extracted = await unzipScopeFile(scope, target.path, targetBase, {
        entries: [entryPath],
        password: password || undefined,
        smartFolder: false,
        opId,
        toWorkspace: true,
      })
      return extracted.path
    })
    const workspacePath = joinPath(baseDir, entryPath)
    if (toKy) {
      await openInKy(workspacePath)
      return
    }
    await openTextPreview('workspace', workspacePath)
  }

  const submitImportSaf = async () => {
    try {
      const targetDir = scope === 'workspace' ? dir : 'imports'
      const result = await importSafToWorkspace(targetDir)
      if (result.cancelled) {
        return
      }
      if (scope !== 'workspace') {
        openDir('workspace', targetDir)
      }
      showToast(`已从系统导入 ${result.files.length} 个文件到 ${targetDir || '工作区根目录'}`)
      await reload()
    } catch (err) {
      showToast(friendlyError(err))
    }
  }

  const batchTargets = selectedEntries.filter((entry) => !isProtectedRoot(entry))

  const confirmBatchDelete = async () => {
    setBatchBusy(true)
    let done = 0
    try {
      for (const item of batchTargets) {
        await deleteManagedScopePath(scope, item.path)
        done += 1
      }
      setBatchDeleteOpen(false)
      setMultiSelect(false)
      showToast(`已删除 ${done} 项${scope === 'phone' ? '（已移入手机回收站）' : ''}`)
      await reload()
    } catch (err) {
      showToast(`删除中断（已完成 ${done} 项）：${friendlyError(err)}`)
      await reload()
    } finally {
      setBatchBusy(false)
    }
  }

  const breadcrumbs = useMemo(() => (dir ? dir.split('/') : []), [dir])
  const visibleEntries = useMemo(() => {
    const query = filter.trim().toLowerCase()
    return query ? entries.filter((entry) => entry.name.toLowerCase().includes(query)) : entries
  }, [entries, filter])

  const [jsonLabels, setJsonLabels] = useState<Record<string, string>>({})
  useEffect(() => {
    const targets =
      scope === 'workspace'
        ? visibleEntries
            .filter(
              (entry) =>
                entry.type === 'file' && /\.json$/i.test(entry.name) && entry.size <= 512 * 1024
            )
            .slice(0, 30)
        : []
    if (!targets.length) {
      setJsonLabels({})
      return
    }
    let cancelled = false
    void Promise.all(
      targets.map(async (entry) => {
        try {
          const file = await AgentTools.readFile({ path: entry.path, maxBytes: 512 * 1024 })
          if (file.truncated) {
            return [entry.path, 'JSON 数据'] as const
          }
          const mod = detectKyJsonModule(JSON.parse(file.content) as unknown)
          return [
            entry.path,
            `${kyJsonModuleLabel(mod)} JSON`.replace(' JSON JSON', ' JSON'),
          ] as const
        } catch {
          return [entry.path, 'JSON（格式有误）'] as const
        }
      })
    ).then((pairs) => {
      if (!cancelled) {
        setJsonLabels(Object.fromEntries(pairs))
      }
    })
    return () => {
      cancelled = true
    }
  }, [scope, visibleEntries])

  return (
    <div className={styles.fmCard}>
      <nav className={styles.toolbar} aria-label="文件目录导航">
        <div className={styles.toolbarNavigation} style={{ flexWrap: 'wrap' }}>
          <div className={styles.segmented} role="tablist" aria-label="存储位置">
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'workspace'}
              className={`${styles.segment}${scope === 'workspace' ? ` ${styles.segmentOn}` : ''}`}
              onClick={() => openDir('workspace', '')}
            >
              工作区
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'phone'}
              className={`${styles.segment}${scope === 'phone' ? ` ${styles.segmentOn}` : ''}`}
              onClick={() => openDir('phone', '')}
            >
              手机目录
            </button>
          </div>
          <div className={styles.fmBreadcrumb}>
            <button type="button" className={styles.crumbButton} onClick={() => openDir(scope, '')}>
              <WorkspaceIcon name="home" size={14} />
            </button>
            {breadcrumbs.map((segment, index) => (
              <span key={`${segment}-${index}`}>
                <button
                  type="button"
                  className={styles.crumbButton}
                  onClick={() => openDir(scope, breadcrumbs.slice(0, index + 1).join('/'))}
                >
                  {segment}
                </button>
                {index < breadcrumbs.length - 1 ? '/' : ''}
              </span>
            ))}
          </div>
        </div>
        <div className={styles.toolbarActions} style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => void submitImportSaf()}
          >
            <WorkspaceIcon name="upload" size={15} />
            导入文件
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => setMkdirOpen(true)}
          >
            <WorkspaceIcon name="folder-plus" size={15} />
            新建文件夹
          </button>
          <button type="button" className={styles.secondaryButton} onClick={openNewFileModal}>
            <WorkspaceIcon name="file-plus" size={15} />
            新建文档
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => {
              setMultiSelect((prev) => !prev)
              setSelected(new Set())
            }}
          >
            <WorkspaceIcon name={multiSelect ? 'x' : 'check-circle'} size={15} />
            {multiSelect ? '退出多选' : '多选'}
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="刷新目录"
            onClick={() => void reload()}
          >
            <WorkspaceIcon
              name="refresh"
              size={16}
              className={loading ? styles.spinner : undefined}
            />
          </button>
        </div>
      </nav>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          className={styles.filterInput}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder={`在当前目录筛选文件名（共 ${entries.length} 项）…`}
        />
        {scope === 'workspace' ? (
          <span className={styles.metaLine} title="手机共享存储中的位置">
            {workspaceHint(scope, dir)}
          </span>
        ) : null}
      </div>

      {scope === 'phone' && (!phoneGranted || error.includes('所有文件访问')) ? (
        <div className={styles.infoCard}>
          <WorkspaceIcon name="info" size={18} />
          <p style={{ flex: 1 }}>
            浏览手机共享存储需要授予「所有文件访问权限」（在系统设置中开启）。
          </p>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() =>
              void requestAllFilesAccess()
                .then((ok) => {
                  setPhoneGranted(ok)
                  void reload()
                })
                .catch((err: unknown) => showToast(friendlyError(err)))
            }
          >
            去系统授权
          </button>
        </div>
      ) : null}

      {error ? (
        <div className={styles.errorCard} role="alert">
          <span className={styles.stateIcon}>
            <WorkspaceIcon name="warning" size={22} />
          </span>
          <div>
            <strong>无法读取目录</strong>
            <p>{error}</p>
          </div>
          <button type="button" className={styles.secondaryButton} onClick={() => void reload()}>
            重试
          </button>
        </div>
      ) : loading ? (
        <div className={styles.loadingCard} role="status">
          <WorkspaceIcon name="loader" size={22} className={styles.spinner} />
          正在读取目录…
        </div>
      ) : visibleEntries.length === 0 ? (
        <div className={styles.emptyCard}>
          <span className={styles.emptyIcon}>
            <WorkspaceIcon name="folder" size={25} />
          </span>
          <h3>{filter ? '没有匹配的文件' : '当前目录为空'}</h3>
          <p>可点击「导入文件」从系统导入资料或压缩包，或让 Agent 帮你写入文件。</p>
        </div>
      ) : (
        <div className={styles.fileList}>
          {visibleEntries.map((entry) => {
            const archive = entry.type === 'file' && isArchiveName(entry.name)
            const isChecked = selected.has(entry.path)
            return (
              <div
                key={entry.path}
                className={`${styles.fileRow}${isChecked ? ` ${styles.selected}` : ''}`}
              >
                <button
                  type="button"
                  className={styles.fileMain}
                  onClick={() => (multiSelect ? toggleSelect(entry.path) : void openEntry(entry))}
                >
                  <span className={styles.fileIdentity}>
                    {multiSelect ? (
                      <input
                        type="checkbox"
                        checked={isChecked}
                        readOnly
                        onClick={(event) => event.stopPropagation()}
                      />
                    ) : null}
                    <span
                      className={`${styles.fileIcon}${archive ? ` ${styles.fileIconArchive}` : ''}`}
                    >
                      <WorkspaceIcon
                        name={entry.type === 'directory' ? 'folder' : archive ? 'archive' : 'file'}
                        size={18}
                      />
                    </span>
                    <span className={styles.fileDetails}>
                      <span className={styles.fileName}>{entry.name}</span>
                      <small>
                        {entry.type === 'directory'
                          ? isProtectedRoot(entry)
                            ? '系统授权目录（特殊保护）'
                            : '文件夹'
                          : `${formatFileSize(entry.size)}${archive ? ' · 点击透视包内目录' : ''}`}
                      </small>
                    </span>
                    {archive ? (
                      <span className={styles.archiveBadge}>{formatBadgeLabel(entry.name)}</span>
                    ) : entry.type === 'file' && /\.json$/i.test(entry.name) ? (
                      <span className={styles.archiveBadge}>
                        {jsonLabels[entry.path] || 'JSON'}
                      </span>
                    ) : null}
                  </span>
                </button>
                <div className={styles.fileActions}>
                  {archive ? (
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => void startQuickUnzip(entry)}
                    >
                      解压
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={`更多操作 ${entry.name}`}
                    title="更多操作"
                    onClick={() => setMenuEntry(entry)}
                  >
                    <WorkspaceIcon name="more" size={17} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {tasks.length > 0 ? (
        <div className={styles.taskBar} role="status" aria-label="后台任务进度">
          {tasks.map((task) => (
            <div key={task.opId} className={styles.taskRow}>
              <span style={{ minWidth: 72 }}>{task.label}</span>
              <div className={styles.progressTrack}>
                <div className={styles.progressFill} style={{ width: `${task.percent}%` }} />
              </div>
              <span style={{ minWidth: 36, textAlign: 'right' }}>{task.percent}%</span>
              <span
                className={styles.metaLine}
                title={task.entry}
                style={{
                  maxWidth: 180,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {task.entry.split('/').at(-1) || ''}
              </span>
              <button
                type="button"
                className={styles.dangerGhostButton}
                onClick={() => void cancelArchiveOp(task.opId)}
              >
                取消
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {multiSelect && selected.size > 0 ? (
        <div className={styles.batchBar}>
          <strong>已选 {selected.size} 项</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() =>
                setZipDialog({
                  sources: selectedEntries,
                  fileName: `${selectedEntries[0].name.replace(/\.[^.]+$/, '') || 'pack'}-${selectedEntries.length}项.zip`,
                  password: '',
                  exportMode: 'none',
                })
              }
            >
              <WorkspaceIcon name="archive" size={15} />
              打包为 ZIP
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() =>
                setTransferDialog({
                  items: selectedEntries,
                  mode: 'move',
                  destScope: scope,
                  destDir: dir,
                })
              }
            >
              移动/复制
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={selectedEntries.length !== 1}
              onClick={() =>
                void shareScopeFile(scope, selectedEntries[0].path).catch((err: unknown) =>
                  showToast(friendlyError(err))
                )
              }
            >
              分享
            </button>
            <button
              type="button"
              className={styles.dangerGhostButton}
              onClick={() => {
                if (batchTargets.length === 0) {
                  showToast('私有授权目录或手机导入根目录不能批量删除，请单项操作')
                  return
                }
                setBatchDeleteOpen(true)
              }}
            >
              删除
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => {
                setMultiSelect(false)
                setSelected(new Set())
              }}
            >
              取消
            </button>
          </div>
        </div>
      ) : null}

      {archiveTarget ? (
        <ArchiveInspectorModal
          scope={scope}
          archivePath={archiveTarget.path}
          archiveName={archiveTarget.name}
          targetDirHint={dir}
          onClose={() => setArchiveTarget(null)}
          onExtract={async (opts) => {
            await runUnzip({
              archive: archiveTarget,
              archiveScope: scope,
              destDir:
                opts.destDir || uniqueFolder(dir, archiveBaseName(archiveTarget.name), entries),
              entries: opts.entries,
              password: opts.password,
              smartFolder: opts.smartFolder,
            })
            setArchiveTarget(null)
          }}
          onOpenEntry={openInspectorEntry}
        />
      ) : null}

      {preview ? (
        <Modal title={preview.path} closable onClose={() => setPreview(null)}>
          <section className={styles.preview}>
            {preview.fromWorkspace && KY_DELIVERABLE_EXT_RE.test(preview.path) ? (
              <div className={styles.previewActions} style={{ marginBottom: 8 }}>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => {
                    const targetPath = preview.path
                    setPreview(null)
                    void openInKy(targetPath)
                  }}
                >
                  在 KY 中查看
                </button>
              </div>
            ) : null}
            <pre>{preview.content}</pre>
          </section>
        </Modal>
      ) : null}

      {batchDeleteOpen ? (
        <Modal
          title="批量删除文件"
          closable
          onClose={() => !batchBusy && setBatchDeleteOpen(false)}
          className={styles.newFileModal}
        >
          <div className={styles.modalForm}>
            <p>
              确定删除选中的 {batchTargets.length} 项吗？
              {scope === 'phone'
                ? '手机文件会移入应用回收站，可在手机存储管理中恢复。'
                : '工作区文件删除后无法恢复。'}
            </p>
            {batchTargets.length < selectedEntries.length ? (
              <p className={styles.metaLine}>
                私有授权目录或手机导入根目录已自动排除，不会被批量删除。
              </p>
            ) : null}
            <div className={styles.modalActions}>
              <Button
                variant="outlined"
                disabled={batchBusy}
                onClick={() => setBatchDeleteOpen(false)}
              >
                取消
              </Button>
              <Button
                className={styles.primaryButton}
                disabled={batchBusy}
                onClick={() => void confirmBatchDelete()}
              >
                {batchBusy ? '删除中…' : '确认删除'}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {menuEntry ? (
        <Modal
          title={menuEntry.name}
          closable
          onClose={() => setMenuEntry(null)}
          className={styles.newFileModal}
        >
          <div className={styles.actionGrid}>
            <Button
              variant="outlined"
              onClick={() => {
                const target = menuEntry
                setMenuEntry(null)
                void openEntry(target)
              }}
            >
              {menuEntry.type === 'directory'
                ? '打开目录'
                : isArchiveName(menuEntry.name)
                  ? '透视压缩包'
                  : '预览/打开'}
            </Button>
            {menuEntry.type === 'file' && KY_DELIVERABLE_EXT_RE.test(menuEntry.name) ? (
              <Button
                variant="outlined"
                onClick={() => {
                  const target = menuEntry
                  setMenuEntry(null)
                  if (scope === 'workspace') {
                    void openInKy(target.path)
                  } else {
                    showToast('请先将手机文件复制到工作区后再发给 KY，或在压缩包透视中提取直发 KY')
                  }
                }}
              >
                发给 KY
              </Button>
            ) : null}
            {menuEntry.type === 'file' ? (
              <Button
                variant="outlined"
                onClick={() => {
                  const target = menuEntry
                  setMenuEntry(null)
                  if (scope === 'workspace') {
                    void AgentTools.openFile({ path: target.path }).catch((err: unknown) =>
                      showToast(friendlyError(err))
                    )
                  } else {
                    void shareScopeFile('phone', target.path).catch((err: unknown) =>
                      showToast(friendlyError(err))
                    )
                  }
                }}
              >
                {scope === 'workspace' ? '系统打开' : '用其他应用打开/分享'}
              </Button>
            ) : null}
            <Button
              variant="outlined"
              disabled={isProtectedRoot(menuEntry)}
              onClick={() => {
                setRenameDialog({ entry: menuEntry, value: menuEntry.name })
                setMenuEntry(null)
              }}
            >
              重命名
            </Button>
            <Button
              variant="outlined"
              disabled={isProtectedRoot(menuEntry)}
              onClick={() => {
                setTransferDialog({
                  items: [menuEntry],
                  mode: 'copy',
                  destScope: scope === 'workspace' ? 'phone' : 'workspace',
                  destDir: scope === 'workspace' ? 'Download' : 'imports',
                })
                setMenuEntry(null)
              }}
            >
              移动 / 复制
            </Button>
            <Button
              variant="outlined"
              onClick={() => {
                setZipDialog({
                  sources: [menuEntry],
                  fileName: `${archiveBaseName(menuEntry.name)}.zip`,
                  password: '',
                  exportMode: 'none',
                })
                setMenuEntry(null)
              }}
            >
              打包此项为 ZIP
            </Button>
            <Button
              variant="outlined"
              onClick={() => {
                const target = menuEntry
                setMenuEntry(null)
                void shareScopeFile(scope, target.path).catch((err: unknown) =>
                  showToast(friendlyError(err))
                )
              }}
            >
              导出并分享
            </Button>
            {menuEntry.type === 'file' ? (
              <Button
                variant="outlined"
                onClick={() => {
                  const target = menuEntry
                  setMenuEntry(null)
                  void exportItemsToDownload(scope, [target]).catch((err: unknown) =>
                    showToast(friendlyError(err))
                  )
                }}
              >
                导出到 Download
              </Button>
            ) : null}
            <Button
              variant="outlined"
              onClick={() => {
                const target = menuEntry
                setMenuEntry(null)
                onDeleteOne({
                  kind: 'file',
                  path: target.path,
                  name: target.name,
                  type: target.type,
                  scope,
                })
              }}
            >
              删除
            </Button>
          </div>
        </Modal>
      ) : null}

      {zipDialog ? (
        <Modal
          title="打包为 ZIP"
          closable
          onClose={() => !zipBusy && setZipDialog(null)}
          className={styles.newFileModal}
        >
          <div className={styles.modalForm}>
            <label className={styles.field}>
              <span>压缩包文件名</span>
              <input
                value={zipDialog.fileName}
                onChange={(event) => setZipDialog({ ...zipDialog, fileName: event.target.value })}
              />
            </label>
            <label className={styles.field}>
              <span>设置密码（可选，留空不加密）</span>
              <input
                type="password"
                autoComplete="off"
                value={zipDialog.password}
                onChange={(event) => setZipDialog({ ...zipDialog, password: event.target.value })}
                placeholder="开启后使用 AES-256 加密"
              />
            </label>
            <label className={styles.field}>
              <span>打包完成后</span>
              <select
                value={zipDialog.exportMode}
                onChange={(event) =>
                  setZipDialog({
                    ...zipDialog,
                    exportMode: event.target.value as ZipDialogState['exportMode'],
                  })
                }
              >
                <option value="none">仅保存在当前目录</option>
                <option value="share">调起系统分享面板</option>
                <option value="download">导出一份到手机 Download</option>
              </select>
            </label>
            <div className={styles.modalActions}>
              <Button variant="outlined" disabled={zipBusy} onClick={() => setZipDialog(null)}>
                取消
              </Button>
              <Button
                className={styles.primaryButton}
                disabled={zipBusy || !zipDialog.fileName.trim()}
                onClick={() => void doZip(zipDialog, scope, dir)}
              >
                {zipBusy ? '打包中…' : '开始打包'}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {transferDialog ? (
        <Modal
          title={transferDialog.mode === 'move' ? '移动所选项目' : '复制所选项目'}
          closable
          onClose={() => setTransferDialog(null)}
          className={styles.newFileModal}
        >
          <div className={styles.modalForm}>
            <label className={styles.field}>
              <span>目标存储位置</span>
              <select
                value={transferDialog.destScope}
                onChange={(event) => {
                  const nextScope = event.target.value as FileScope
                  setTransferDialog({
                    ...transferDialog,
                    destScope: nextScope,
                    destDir:
                      nextScope === transferDialog.destScope
                        ? transferDialog.destDir
                        : nextScope === 'phone'
                          ? 'Download'
                          : '',
                  })
                }}
              >
                <option value="workspace">工作区（应用知识库）</option>
                <option value="phone">手机共享存储</option>
              </select>
            </label>
            <label className={styles.field}>
              <span>目标目录路径（相对所选位置根目录）</span>
              <input
                value={transferDialog.destDir}
                onChange={(event) =>
                  setTransferDialog({ ...transferDialog, destDir: event.target.value })
                }
                placeholder={
                  transferDialog.destScope === 'phone'
                    ? '例如 Download 或 Download/notes'
                    : '例如 imports 或留空放根目录'
                }
              />
            </label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button
                variant="outlined"
                onClick={() => setTransferDialog({ ...transferDialog, mode: 'copy' })}
              >
                复制（保留源文件）
              </Button>
              <Button
                variant="outlined"
                onClick={() => setTransferDialog({ ...transferDialog, mode: 'move' })}
              >
                移动（移走源文件）
              </Button>
            </div>
            <div className={styles.modalActions}>
              <Button variant="outlined" onClick={() => setTransferDialog(null)}>
                取消
              </Button>
              <Button className={styles.primaryButton} onClick={() => void submitTransfer()}>
                确认{transferDialog.mode === 'move' ? '移动' : '复制'}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {renameDialog ? (
        <Modal
          title={`重命名 ${renameDialog.entry.name}`}
          closable
          onClose={() => setRenameDialog(null)}
          className={styles.newFileModal}
        >
          <div className={styles.modalForm}>
            <label className={styles.field}>
              <span>新名称</span>
              <input
                autoFocus
                value={renameDialog.value}
                onChange={(event) =>
                  setRenameDialog({ ...renameDialog, value: event.target.value })
                }
              />
            </label>
            <div className={styles.modalActions}>
              <Button variant="outlined" onClick={() => setRenameDialog(null)}>
                取消
              </Button>
              <Button className={styles.primaryButton} onClick={() => void submitRename()}>
                保存
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {mkdirOpen ? (
        <Modal
          title="新建文件夹"
          closable
          onClose={() => setMkdirOpen(false)}
          className={styles.newFileModal}
        >
          <div className={styles.modalForm}>
            <label className={styles.field}>
              <span>文件夹名称</span>
              <input
                autoFocus
                value={mkdirName}
                onChange={(event) => setMkdirName(event.target.value)}
              />
            </label>
            <div className={styles.modalActions}>
              <Button variant="outlined" onClick={() => setMkdirOpen(false)}>
                取消
              </Button>
              <Button className={styles.primaryButton} onClick={() => void submitMkdir()}>
                创建
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {passwordRetry ? (
        <Modal
          title="输入压缩包密码"
          closable
          onClose={() => setPasswordRetry(null)}
          className={styles.newFileModal}
        >
          <form
            className={styles.modalForm}
            onSubmit={(event) => {
              event.preventDefault()
              const value = passwordRetry.value
              const retry = passwordRetry.retry
              setPasswordRetry(null)
              void retry(value).catch((err: unknown) => showToast(friendlyError(err)))
            }}
          >
            <p className={styles.metaLine}>{passwordRetry.message}（密码不会写入日志或聊天记录）</p>
            <label className={styles.field}>
              <span>密码</span>
              <input
                type="password"
                autoFocus
                autoComplete="off"
                value={passwordRetry.value}
                onChange={(event) =>
                  setPasswordRetry({ ...passwordRetry, value: event.target.value })
                }
              />
            </label>
            <div className={styles.modalActions}>
              <Button type="button" variant="outlined" onClick={() => setPasswordRetry(null)}>
                取消
              </Button>
              <Button type="submit" className={styles.primaryButton}>
                继续解压
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  )
}

const workspaceHint = (scope: FileScope, dir: string) =>
  scope === 'workspace' ? `/${dir || ''}` : dir
