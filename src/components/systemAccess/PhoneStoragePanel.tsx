import { useCallback, useEffect, useId, useState } from 'react'
import { useSettings } from '../../services/settings.js'
import {
  analyzePhoneStorage,
  deletePhonePath,
  getAllFilesStatus,
  inspectPhonePath,
  listPhonePath,
  phoneFilesAvailable,
  requestAllFilesAccess,
  searchPhonePath,
  type PhoneInspectResult,
  type PhoneListResult,
  type PhoneSearchResult,
  type PhoneStorageOverview,
} from '../../services/systemAccess/phoneFiles.js'
import {
  clearFinishedPhoneOps,
  listPhoneOps,
  purgePhoneOp,
  recordPhoneOp,
  undoLastPhoneOp,
  type PhoneOpKind,
  type PhoneOpRecord,
} from '../../services/systemAccess/phoneOpLog.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import shared from '../base/panelShared.module.css'
import styles from './PhoneStoragePanel.module.css'

const OP_LABELS: Record<PhoneOpKind, string> = {
  write: '新建写入',
  overwrite: '覆盖写入（已备份）',
  delete: '移入回收站',
  move: '移动',
  mkdir: '新建目录',
  copy: '复制',
  zip: '压缩',
  unzip: '解压',
}

const formatBytes = (bytes: number) => {
  if (bytes >= 1024 ** 3) {
    return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  }
  if (bytes >= 1024 ** 2) {
    return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`
  }
  return `${Math.max(0, Math.round(bytes))} B`
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

const parentPath = (path: string) => {
  const normalized = path.replace(/\/+$/, '')
  const slash = normalized.lastIndexOf('/')
  return slash < 0 ? '' : normalized.slice(0, slash)
}

type DeletePreview = {
  paths: string[]
  items: PhoneInspectResult[]
  fileCount: number
  totalBytes: number
  sensitiveCount: number
  sensitiveFiles: string[]
}

export const PhoneStoragePanel = () => {
  const titleId = useId()
  const searchId = useId()
  const accessEnabled = useSettings((state) => state.systemAccessEnabled)
  const phoneFilesEnabled = useSettings((state) => state.systemPhoneFilesEnabled)
  const enabled = accessEnabled && phoneFilesEnabled
  const [granted, setGranted] = useState<boolean | null>(null)
  const [busy, setBusy] = useState<
    'request' | 'list' | 'search' | 'analyze' | 'delete' | 'undo' | 'purge' | null
  >(null)
  const [path, setPath] = useState('')
  const [listing, setListing] = useState<PhoneListResult | null>(null)
  const [rootRequested, setRootRequested] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState<PhoneSearchResult | null>(null)
  const [overview, setOverview] = useState<PhoneStorageOverview | null>(null)
  const [deletePreview, setDeletePreview] = useState<DeletePreview | null>(null)
  const [purgeTarget, setPurgeTarget] = useState<PhoneOpRecord | null>(null)
  const [purgeAllPrompt, setPurgeAllPrompt] = useState(false)
  const [ops, setOps] = useState<PhoneOpRecord[]>(() => listPhoneOps())
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  const refreshAccess = useCallback(async () => {
    if (!phoneFilesAvailable()) {
      setGranted(false)
      return
    }
    try {
      setGranted(await getAllFilesStatus())
    } catch {
      setGranted(false)
    }
  }, [])

  useEffect(() => {
    void refreshAccess()
  }, [refreshAccess, accessEnabled, phoneFilesEnabled])

  const load = useCallback(async (nextPath: string, showStatus = false) => {
    if (!phoneFilesAvailable()) {
      return
    }
    setBusy('list')
    setError('')
    try {
      const result = await listPhonePath(nextPath)
      setPath(result.path)
      setListing(result)
      setSelected(new Set())
      setSearch(null)
      if (showStatus) {
        setStatus(`已读取：${result.path ? `/${result.path}` : '共享存储根目录'}`)
      }
    } catch (loadError) {
      setError(errorText(loadError))
    } finally {
      setBusy(null)
    }
  }, [])

  useEffect(() => {
    if (!enabled) {
      setGranted(null)
      setListing(null)
      setRootRequested(false)
      setOverview(null)
      setSearch(null)
      setSelected(new Set())
      setError('')
      setStatus('')
      return
    }
    if (granted && !rootRequested) {
      setRootRequested(true)
      void load('')
    }
  }, [enabled, granted, rootRequested, load])

  const requestAccess = async () => {
    setBusy('request')
    setError('')
    setStatus('')
    try {
      const result = await requestAllFilesAccess()
      setGranted(result)
      setStatus(
        result
          ? '已获得所有文件访问权限，可以浏览共享存储并清理文件。'
          : '尚未授予所有文件访问权限。也可以继续在项目中按文件夹只读挂载。'
      )
    } catch (requestError) {
      setError(errorText(requestError))
    } finally {
      setBusy(null)
    }
  }

  const visibleEntries = listing?.entries ?? []

  const toggleSelected = (targetPath: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(targetPath)) {
        next.delete(targetPath)
      } else {
        next.add(targetPath)
      }
      return next
    })
  }

  const openEntry = (entryPath: string, isDirectory: boolean) => {
    if (isDirectory) {
      void load(entryPath)
    } else {
      setStatus(`文件：${entryPath}`)
    }
  }

  const runSearch = async () => {
    const trimmed = query.trim()
    if (!trimmed) {
      return
    }
    setBusy('search')
    setError('')
    try {
      const result = await searchPhonePath(path, trimmed, false)
      setSearch(result)
      setSelected(new Set())
      setStatus(
        result.truncated
          ? `搜索达到访问上限，显示 ${result.results.length} 条结果`
          : `找到 ${result.results.length} 个匹配项`
      )
    } catch (searchError) {
      setError(errorText(searchError))
    } finally {
      setBusy(null)
    }
  }

  const leaveSearch = () => {
    setSearch(null)
    setSelected(new Set())
  }

  const runAnalyze = async () => {
    setBusy('analyze')
    setError('')
    try {
      const result = await analyzePhoneStorage()
      setOverview(result)
      setStatus(
        result.truncated
          ? '分析达到数量或时间上限，结果可能不完整。'
          : `分析完成，共发现 ${result.fileCount} 个文件。`
      )
    } catch (analyzeError) {
      setError(errorText(analyzeError))
    } finally {
      setBusy(null)
    }
  }

  const requestDelete = async (paths: string[]) => {
    const targets = paths.map((item) => item.trim()).filter(Boolean)
    if (targets.length === 0) {
      return
    }
    setBusy('delete')
    setError('')
    try {
      const items = await Promise.all(
        targets.map(async (target) => {
          try {
            return await inspectPhonePath(target)
          } catch {
            return {
              path: target,
              isDirectory: false,
              fileCount: 1,
              totalBytes: 0,
              sensitiveCount: 0,
              sensitiveFiles: [],
              truncated: true,
            } satisfies PhoneInspectResult
          }
        })
      )
      setDeletePreview({
        paths: targets,
        items,
        fileCount: items.reduce((sum, item) => sum + item.fileCount, 0),
        totalBytes: items.reduce((sum, item) => sum + item.totalBytes, 0),
        sensitiveCount: items.reduce((sum, item) => sum + item.sensitiveCount, 0),
        sensitiveFiles: items.flatMap((item) => item.sensitiveFiles).slice(0, 8),
      })
    } finally {
      setBusy(null)
    }
  }

  const confirmDelete = async () => {
    if (!deletePreview) {
      return
    }
    setBusy('delete')
    setError('')
    const failures: string[] = []
    let deleted = 0
    for (const target of deletePreview.paths) {
      try {
        const result = await deletePhonePath(target)
        recordPhoneOp({ op: 'delete', path: target, trashPath: result.trashPath })
        deleted += 1
      } catch (deleteError) {
        failures.push(`${target}：${errorText(deleteError)}`)
      }
    }
    setDeletePreview(null)
    setOverview(null)
    setOps(listPhoneOps())
    if (failures.length > 0) {
      setError(`部分删除失败：${failures.join('；')}`)
    }
    setStatus(
      `已移入回收站 ${deleted} 项${failures.length ? `，${failures.length} 项失败` : ''}。原位置已移除，但空间尚未释放；请在下方“回收站与最近操作”点“彻底删除”永久清理。`
    )
    await load(path)
  }

  const undoLast = async () => {
    setBusy('undo')
    setError('')
    setStatus('')
    try {
      const op = await undoLastPhoneOp()
      setOverview(null)
      setOps(listPhoneOps())
      setStatus(`已撤销：${OP_LABELS[op.op]} ${op.path}`)
      await load(path)
    } catch (undoError) {
      setError(errorText(undoError))
    } finally {
      setBusy(null)
    }
  }

  const confirmPurge = async () => {
    if (!purgeTarget) {
      return
    }
    setBusy('purge')
    setError('')
    try {
      await purgePhoneOp(purgeTarget)
      setOps(listPhoneOps())
      setStatus(`已彻底删除并释放空间：${purgeTarget.path}`)
      setPurgeTarget(null)
    } catch (purgeError) {
      setError(errorText(purgeError))
    } finally {
      setBusy(null)
    }
  }

  const purgeableOps = ops.filter(
    (op) => op.status === 'done' && (op.trashPath || op.backupPath)
  )

  const confirmPurgeAll = async () => {
    const targets = purgeableOps
    if (targets.length === 0) {
      setPurgeAllPrompt(false)
      return
    }
    setBusy('purge')
    setError('')
    try {
      for (const op of targets) {
        await purgePhoneOp(op)
      }
      setOps(listPhoneOps())
      setStatus(`已彻底删除 ${targets.length} 项回收站/备份副本，空间已释放。`)
      setPurgeAllPrompt(false)
    } catch (purgeError) {
      setError(errorText(purgeError))
    } finally {
      setBusy(null)
    }
  }

  const hasFinishedOps = ops.some((op) => op.status !== 'done')
  const clearFinished = () => {
    setOps(clearFinishedPhoneOps())
    setStatus('已清除已完成/已撤销的历史记录（不影响手机文件）。')
  }

  const busyBlocked = busy !== null

  return (
    <section className={shared.card} aria-labelledby={titleId} aria-busy={busyBlocked}>
      <header className={shared.header}>
        <div>
          <h2 id={titleId}>手机存储</h2>
          <p>授权所有文件访问后可浏览共享存储、分析占用并清理文件。</p>
        </div>
        <span className={shared.badge}>全盘 · 本机</span>
      </header>

      <div className={shared.notice}>
        清理分两步，避免误删：① 移到应用回收站——文件从原位置消失，但保留副本，可撤销，空间尚未释放；② 彻底删除——永久移除回收站/备份副本，空间才真正释放，不能恢复。
        Android/data、Android/obb、Android/media 等系统保护目录不能写入或清理。仅需只读查看个别文件夹时，优先在项目设置中按文件夹绑定。
      </div>

      {!phoneFilesAvailable() ? (
        <div className={shared.error} role="alert">
          手机存储管理仅在 Android App 中可用。
        </div>
      ) : null}
      {!enabled ? (
        <div className={shared.error} role="alert">
          请先开启“允许设备访问”和“允许读写手机存储”。默认关闭，AI 不会获得手机存储工具。
        </div>
      ) : null}

      <div className={styles.folder}>
        <span>所有文件访问权限（Android 11+ 需在系统设置中手动开启）</span>
        <strong>
          {granted === null
            ? '检查中…'
            : granted
              ? '已授权 · 可浏览共享存储'
              : '未授权 · 可授权后手动浏览，或在项目中只读挂载文件夹'}
        </strong>
        <Button
          variant="outlined"
          size="s"
          disabled={!phoneFilesAvailable() || busyBlocked}
          onClick={() => void requestAccess()}
        >
          {busy === 'request' ? '正在等待系统设置…' : '授权所有文件访问'}
        </Button>
      </div>

      {granted ? (
        <>
          <div className={styles.actions}>
            <Button
              variant="outlined"
              disabled={busyBlocked}
              onClick={() => void load(path)}
            >
              {busy === 'list' ? '正在读取…' : '刷新目录'}
            </Button>
            <Button
              variant="outlined"
              disabled={busyBlocked}
              onClick={() => void load('')}
            >
              回到根目录
            </Button>
            <Button
              className={styles.primaryButton}
              disabled={busyBlocked}
              onClick={() => void runAnalyze()}
            >
              {busy === 'analyze' ? '正在分析存储…' : '分析存储占用'}
            </Button>
          </div>

          {overview ? (
            <section className={styles.overview} aria-label="存储分析结果">
              <header className={styles.sectionHeader}>
                <div>
                  <strong>存储占用概览</strong>
                  <span>
                    {overview.fileCount} 个文件 · 已用 {formatBytes(overview.totalBytes)}
                    {overview.truncated ? ' · 已达扫描上限，结果可能不完整' : ''}
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => setOverview(null)}
                >
                  收起
                </button>
              </header>
              {overview.sensitiveCount > 0 ? (
                <p className={styles.warningText}>
                  发现 {overview.sensitiveCount} 个可能敏感文件名，请确认后再清理。
                </p>
              ) : null}
              <div className={styles.columns}>
                <div>
                  <span className={styles.subTitle}>顶层目录占用</span>
                  <div className={styles.simpleList}>
                    {overview.topFolders.length === 0 ? (
                      <div className={shared.empty}>没有可统计的目录</div>
                    ) : (
                      overview.topFolders.map((folder) => (
                        <div className={styles.simpleRow} key={`${folder.path}:${folder.name}`}>
                          <button
                            type="button"
                            className={styles.linkButton}
                            disabled={!folder.path}
                            onClick={() => {
                              if (folder.path) {
                                void load(folder.path)
                              }
                            }}
                          >
                            {folder.path ? folder.name : '根目录文件'}
                          </button>
                          <span>
                            {formatBytes(folder.totalBytes)} · {folder.fileCount} 个文件
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                <div>
                  <span className={styles.subTitle}>大文件</span>
                  <div className={styles.simpleList}>
                    {overview.largeFiles.length === 0 ? (
                      <div className={shared.empty}>没有大文件</div>
                    ) : (
                      overview.largeFiles.slice(0, 10).map((file) => (
                        <div className={styles.simpleRow} key={file.path}>
                          <div className={styles.rowText}>
                            <strong title={file.name}>{file.name}</strong>
                            <span title={file.path}>{file.path}</span>
                          </div>
                          <span className={styles.rowSize}>{formatBytes(file.size)}</span>
                          <Button
                            variant="dangerOutlined"
                            size="s"
                            disabled={busyBlocked}
                            onClick={() => void requestDelete([file.path])}
                          >
                            删除
                          </Button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          <div className={styles.toolbar}>
            <div className={styles.pathBar}>
              <strong title={path ? `/${path}` : '共享存储根目录'}>
                {path ? `/${path}` : '共享存储根目录'}
              </strong>
              <Button
                variant="outlined"
                size="s"
                disabled={!path || busyBlocked}
                onClick={() => void load(parentPath(path))}
              >
                上一级
              </Button>
            </div>
            <div className={styles.searchRow}>
              <label className={styles.search} htmlFor={searchId}>
                <span>搜索当前位置</span>
                <input
                  id={searchId}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      void runSearch()
                    }
                  }}
                  placeholder="文件名或扩展名"
                />
              </label>
              <Button
                variant="outlined"
                size="s"
                disabled={!query.trim() || busyBlocked}
                onClick={() => void runSearch()}
              >
                {busy === 'search' ? '搜索中…' : '搜索'}
              </Button>
              {search ? (
                <Button variant="outlined" size="s" onClick={leaveSearch}>
                  退出搜索
                </Button>
              ) : null}
            </div>
          </div>

          <div className={styles.listMeta}>
            <span>
              {search
                ? `搜索结果 ${search.results.length} 项${search.truncated ? '（已截断）' : ''}`
                : `显示 ${visibleEntries.length} 项${listing?.truncated ? '（目录项过多，已截断）' : ''}`}
            </span>
            <span>已选 {selected.size} 项</span>
          </div>

          <div className={styles.actions}>
            <Button
              variant="dangerOutlined"
              size="s"
              disabled={selected.size === 0 || busyBlocked}
              onClick={() => void requestDelete([...selected])}
            >
              移到回收站（所选 {selected.size} 项）
            </Button>
            {selected.size > 0 ? (
              <Button variant="outlined" size="s" onClick={() => setSelected(new Set())}>
                取消选择
              </Button>
            ) : null}
          </div>

          <div className={styles.fileList}>
            {search ? (
              search.results.length === 0 ? (
                <div className={shared.empty}>没有匹配项</div>
              ) : (
                search.results.map((item) => {
                  const checked = selected.has(item.path)
                  return (
                    <div className={styles.file} key={item.path}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={busyBlocked}
                        aria-label={`选择 ${item.name}`}
                        onChange={() => toggleSelected(item.path)}
                      />
                      <button
                        type="button"
                        className={styles.entryButton}
                        onClick={() => openEntry(item.path, item.isDirectory)}
                      >
                        <span className={styles.fileInfo}>
                          <strong title={item.name}>{item.name}</strong>
                          <span title={item.path}>{item.path}</span>
                          <small>
                            {item.isDirectory ? '目录' : formatBytes(item.size)}
                          </small>
                        </span>
                      </button>
                    </div>
                  )
                })
              )
            ) : visibleEntries.length === 0 ? (
              <div className={shared.empty}>这个目录是空的</div>
            ) : (
              visibleEntries.map((entry) => {
                const checked = selected.has(entry.relativePath)
                return (
                  <div className={styles.file} key={entry.relativePath}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busyBlocked}
                      aria-label={`选择 ${entry.name}`}
                      onChange={() => toggleSelected(entry.relativePath)}
                    />
                    <button
                      type="button"
                      className={styles.entryButton}
                      onClick={() => openEntry(entry.relativePath, entry.isDirectory)}
                    >
                      <span className={styles.fileInfo}>
                        <strong title={entry.name}>{entry.name}</strong>
                        <span title={entry.relativePath}>{entry.relativePath}</span>
                        <small>
                          {entry.isDirectory ? '目录' : formatBytes(entry.size)}
                          {entry.isDirectory ? '' : ` · ${entry.mimeType}`}
                        </small>
                      </span>
                    </button>
                  </div>
                )
              })
            )}
          </div>
        </>
      ) : null}

      {error ? (
        <div className={shared.error} role="alert">
          {error}
        </div>
      ) : null}
      {status ? (
        <div className={shared.status} aria-live="polite">
          {status}
        </div>
      ) : null}

      <div className={styles.folder}>
        <span>回收站与最近操作（未彻底删除前可撤销）</span>
        {ops.length === 0 ? (
          <strong>暂无记录。移到回收站的文件会出现在这里，可撤销或彻底删除。</strong>
        ) : (
          ops.slice(0, 5).map((op) => (
            <strong key={op.id} className={styles.opRow}>
              <span>
                {OP_LABELS[op.op]} · {op.path}
                {op.status === 'undone'
                  ? '（已撤销）'
                  : op.status === 'purged'
                    ? '（已彻底删除，不可恢复）'
                    : ''}
              </span>
              {(op.trashPath || op.backupPath) && op.status === 'done' ? (
                <Button
                  variant="dangerOutlined"
                  size="s"
                  disabled={busyBlocked}
                  title="永久删除该回收站/备份副本并释放空间，不可恢复"
                  onClick={() => setPurgeTarget(op)}
                >
                  彻底删除（释放空间）
                </Button>
              ) : null}
            </strong>
          ))
        )}
        <div className={styles.actions}>
          <Button
            variant="outlined"
            size="s"
            disabled={busyBlocked || !ops.some((op) => op.status === 'done')}
            onClick={() => void undoLast()}
          >
            {busy === 'undo' ? '正在撤销…' : '撤销最近一次'}
          </Button>
          {purgeableOps.length > 1 ? (
            <Button
              variant="dangerOutlined"
              size="s"
              disabled={busyBlocked}
              onClick={() => setPurgeAllPrompt(true)}
            >
              彻底删除全部回收站/备份
            </Button>
          ) : null}
          {hasFinishedOps ? (
            <Button variant="outlined" size="s" disabled={busyBlocked} onClick={clearFinished}>
              清除已结束记录
            </Button>
          ) : null}
        </div>
      </div>

      {deletePreview ? (
        <Modal
          title={deletePreview.paths.length === 1 ? '移到回收站（第一步）' : `移到回收站（${deletePreview.paths.length} 项）`}
          onClose={() => {
            if (!busyBlocked) {
              setDeletePreview(null)
            }
          }}
          footer={
            <>
              <Button
                variant="outlined"
                disabled={busyBlocked}
                onClick={() => setDeletePreview(null)}
              >
                取消
              </Button>
              <Button
                variant="danger"
                disabled={busyBlocked}
                onClick={() => void confirmDelete()}
              >
                {busy === 'delete' ? '正在移动…' : '确认移到回收站'}
              </Button>
            </>
          }
        >
          <p>
            将把 {deletePreview.fileCount} 个文件（约 {formatBytes(deletePreview.totalBytes)}）从原位置移到应用回收站。
            <strong>这一步尚未释放手机空间，只是改为可撤销状态。</strong>
            之后在“回收站与最近操作”中点击“彻底删除”才会永久删除并释放空间。
          </p>
          {deletePreview.sensitiveCount > 0 ? (
            <p className={styles.warningText}>
              包含 {deletePreview.sensitiveCount} 个可能敏感的文件名：
              {deletePreview.sensitiveFiles.join('、')}
            </p>
          ) : null}
          <p className={styles.mutedText}>
            操作路径：{deletePreview.paths.slice(0, 5).join('、')}
            {deletePreview.paths.length > 5 ? ` 等 ${deletePreview.paths.length} 项` : ''}
          </p>
        </Modal>
      ) : null}

      {purgeTarget ? (
        <Modal
          title="彻底删除（第二步，不可恢复）"
          onClose={() => {
            if (!busyBlocked) {
              setPurgeTarget(null)
            }
          }}
          footer={
            <>
              <Button
                variant="outlined"
                disabled={busyBlocked}
                onClick={() => setPurgeTarget(null)}
              >
                取消
              </Button>
              <Button
                variant="danger"
                disabled={busyBlocked}
                onClick={() => void confirmPurge()}
              >
                {busy === 'purge' ? '正在删除…' : '确认彻底删除'}
              </Button>
            </>
          }
        >
          确认永久删除 {purgeTarget.path} 的回收站/备份副本并释放手机空间？这是刚才移到回收站或覆盖写入前备份的那份副本，彻底删除后无法撤销、无法恢复。
        </Modal>
      ) : null}

      {purgeAllPrompt ? (
        <Modal
          title="彻底删除全部回收站与备份"
          onClose={() => {
            if (!busyBlocked) {
              setPurgeAllPrompt(false)
            }
          }}
          footer={
            <>
              <Button
                variant="outlined"
                disabled={busyBlocked}
                onClick={() => setPurgeAllPrompt(false)}
              >
                取消
              </Button>
              <Button
                variant="danger"
                disabled={busyBlocked}
                onClick={() => void confirmPurgeAll()}
              >
                {busy === 'purge' ? '正在删除…' : '确认全部彻底删除'}
              </Button>
            </>
          }
        >
          将永久删除 {purgeableOps.length} 项回收站/备份副本并释放空间，所有已删除文件将无法撤销、无法恢复。
        </Modal>
      ) : null}
    </section>
  )
}
