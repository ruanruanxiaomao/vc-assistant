import { useCallback, useEffect, useMemo, useState } from 'react'
import { Modal } from '../base/Modal.js'
import { Button } from '../base/Button.js'
import type { ArchiveEntry, ArchiveListResult } from '../../services/agent/agentToolsPlugin.js'
import {
  archiveErrorCode,
  archiveBaseName,
  listScopeArchive,
  type ArchiveCharset,
  type FileScope,
} from '../../services/files/fileOps.js'
import { formatFileSize } from './workspaceDialogUtils.js'
import { WorkspaceIcon } from './WorkspaceIcons.js'
import styles from './WorkspaceDialog.module.css'

type TreeNode = {
  name: string
  fullPath: string
  entry: ArchiveEntry | null
  isDirectory: boolean
  children: TreeNode[]
}

const normPath = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '')

const buildTree = (entries: ArchiveEntry[]): TreeNode[] => {
  const map = new Map<string, TreeNode>()
  const ensure = (fullPath: string): TreeNode => {
    const existing = map.get(fullPath)
    if (existing) {
      return existing
    }
    const node: TreeNode = {
      name: fullPath.split('/').at(-1) || fullPath,
      fullPath,
      entry: null,
      isDirectory: true,
      children: [],
    }
    map.set(fullPath, node)
    return node
  }
  for (const entry of entries) {
    const key = normPath(entry.path)
    if (!key) {
      continue
    }
    const node = ensure(key)
    node.entry = entry
    node.isDirectory = entry.isDirectory
    node.name = key.split('/').at(-1) || key
  }
  const roots: TreeNode[] = []
  for (const node of map.values()) {
    const slash = node.fullPath.lastIndexOf('/')
    if (slash > 0) {
      ensure(node.fullPath.slice(0, slash)).children.push(node)
    } else {
      roots.push(node)
    }
  }
  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) =>
      a.isDirectory === b.isDirectory
        ? a.name.localeCompare(b.name, 'zh-CN')
        : a.isDirectory
          ? -1
          : 1
    )
    for (const node of nodes) {
      sortNodes(node.children)
    }
  }
  sortNodes(roots)
  return roots
}

const collectPaths = (node: TreeNode): string[] => {
  const result: string[] = []
  if (node.entry) {
    result.push(node.entry.path)
  }
  for (const child of node.children) {
    result.push(...collectPaths(child))
  }
  return result
}

const flattenExpanded = (nodes: TreeNode[], expanded: Set<string>, depth = 0): Array<[TreeNode, number]> => {
  const rows: Array<[TreeNode, number]> = []
  for (const node of nodes) {
    rows.push([node, depth])
    if (node.isDirectory && expanded.has(node.fullPath)) {
      rows.push(...flattenExpanded(node.children, expanded, depth + 1))
    }
  }
  return rows
}

export const ArchiveInspectorModal = ({
  scope,
  archivePath,
  archiveName,
  targetDirHint,
  onClose,
  onExtract,
  onOpenEntry,
}: {
  scope: FileScope
  archivePath: string
  archiveName: string
  targetDirHint: string
  onClose: () => void
  onExtract: (options: {
    entries?: string[]
    destDir: string
    smartFolder: boolean
    password: string
  }) => Promise<void>
  onOpenEntry: (entryPath: string, password: string, toKy: boolean) => Promise<void>
}) => {
  const [charset, setCharset] = useState<ArchiveCharset>('auto')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [data, setData] = useState<ArchiveListResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [busyAction, setBusyAction] = useState(false)
  const [error, setError] = useState('')
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')
  const baseName = archiveBaseName(archiveName)
  const [destDir, setDestDir] = useState(
    targetDirHint ? `${targetDirHint}/${baseName}` : baseName
  )
  const [smartFolder, setSmartFolder] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    setErrorCode(null)
    try {
      const listed = await listScopeArchive(scope, archivePath, {
        charset,
        password: password || undefined,
        maxEntries: 20000,
      })
      setData(listed)
      setShowPassword((prev) => prev || listed.encrypted)
      const topDirs = listed.entries
        .filter((entry) => entry.isDirectory && !normPath(entry.path).includes('/'))
        .map((entry) => normPath(entry.path))
      setExpanded(new Set(topDirs))
    } catch (err) {
      const code = archiveErrorCode(err)
      setErrorCode(code)
      setError(err instanceof Error ? err.message : String(err))
      if (code === 'NEED_PASSWORD' || code === 'WRONG_PASSWORD') {
        setShowPassword(true)
      }
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [archivePath, charset, scope])

  useEffect(() => {
    void load()
  }, [load])

  const tree = useMemo(() => buildTree(data?.entries ?? []), [data])
  const visibleRows = useMemo(() => {
    const query = filter.trim().toLowerCase()
    if (!query) {
      return flattenExpanded(tree, expanded)
    }
    return (data?.entries ?? [])
      .filter((entry) => entry.path.toLowerCase().includes(query))
      .map((entry): [TreeNode, number] => [
        {
          name: entry.path,
          fullPath: entry.path,
          entry,
          isDirectory: entry.isDirectory,
          children: [],
        },
        0,
      ])
  }, [data, expanded, filter, tree])

  const selectedCount = useMemo(() => {
    const files = (data?.entries ?? []).filter((entry) => !entry.isDirectory && selected.has(entry.path))
    return files.length || selected.size
  }, [data, selected])

  const toggleNode = (node: TreeNode) => {
    const paths = collectPaths(node)
    if (!paths.length) {
      return
    }
    setSelected((prev) => {
      const next = new Set(prev)
      const allSelected = paths.every((p) => next.has(p))
      for (const p of paths) {
        if (allSelected) {
          next.delete(p)
        } else {
          next.add(p)
        }
      }
      return next
    })
  }

  const runAction = async (fn: () => Promise<void>) => {
    setBusyAction(true)
    setError('')
    setErrorCode(null)
    try {
      await fn()
    } catch (err) {
      const code = archiveErrorCode(err)
      setErrorCode(code)
      setError(err instanceof Error ? err.message : String(err))
      if (code === 'NEED_PASSWORD' || code === 'WRONG_PASSWORD') {
        setShowPassword(true)
      }
    } finally {
      setBusyAction(false)
    }
  }

  const submitExtract = (onlySelected: boolean) => {
    const entryList = onlySelected ? [...selected] : undefined
    if (onlySelected && !selected.size) {
      setError('请先勾选要解压的包内条目')
      return
    }
    void runAction(async () => {
      await onExtract({
        entries: entryList,
        destDir: destDir.trim(),
        smartFolder: smartFolder && !onlySelected,
        password,
      })
    })
  }

  const canKyEntry = (path: string) => /\.(md|markdown|txt|pdf|epub|html?|htm)$/i.test(path)

  const renderRow = ([node, depth]: [TreeNode, number]) => {
    const paths = collectPaths(node)
    const checked = paths.length > 0 && paths.every((p) => selected.has(p))
    const isOpen = expanded.has(node.fullPath)
    return (
      <div
        key={node.fullPath}
        className={styles.archiveNode}
        style={{ paddingLeft: `${depth * 18 + 4}px` }}
      >
        <input
          type="checkbox"
          checked={checked}
          disabled={!paths.length}
          aria-label={`选择 ${node.name}`}
          onChange={() => toggleNode(node)}
        />
        {node.isDirectory ? (
          <button
            type="button"
            className={styles.treeToggle}
            aria-label={isOpen ? '折叠目录' : '展开目录'}
            onClick={() =>
              setExpanded((prev) => {
                const next = new Set(prev)
                if (next.has(node.fullPath)) {
                  next.delete(node.fullPath)
                } else {
                  next.add(node.fullPath)
                }
                return next
              })
            }
          >
            <WorkspaceIcon name={isOpen ? 'chevron-down' : 'chevron-right'} size={15} />
          </button>
        ) : (
          <span className={styles.treeToggle}>
            <WorkspaceIcon name={node.entry?.encrypted ? 'lock' : 'file'} size={15} />
          </span>
        )}
        <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }} title={node.fullPath}>
          <div style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{node.name}</div>
          {node.entry && !node.isDirectory ? (
            <small className={styles.metaLine}>
              {formatFileSize(node.entry.size)}
              {node.entry.encrypted ? ' · 加密' : ''}
            </small>
          ) : null}
        </div>
        {node.entry && !node.isDirectory
          ? (() => {
              const entry = node.entry as ArchiveEntry
              return (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    disabled={busyAction}
                    onClick={() =>
                      void runAction(() => onOpenEntry(entry.path, password, false))
                    }
                  >
                    提取预览
                  </button>
                  {canKyEntry(entry.path) ? (
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      disabled={busyAction}
                      onClick={() =>
                        void runAction(() => onOpenEntry(entry.path, password, true))
                      }
                    >
                      发 KY
                    </button>
                  ) : null}
                </div>
              )
            })()
          : null}
      </div>
    )
  }

  return (
    <Modal
      title={`压缩包透视 · ${archiveName}`}
      closable
      onClose={onClose}
      className={`${styles.newFileModal} ${styles.archiveInspectorModal}`}
      mainClassName={styles.newFileMain}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <span className={styles.archiveBadge}>
            <WorkspaceIcon name="archive" size={13} />
            {archiveName.split('.').pop()?.toUpperCase()}
          </span>
          {data ? (
            <span className={styles.metaLine}>
              {data.totalEntries} 项 · 压缩包 {formatFileSize(data.archiveBytes)} / 原始{' '}
              {formatFileSize(data.uncompressedBytes)}
            </span>
          ) : null}
          {data?.encrypted ? (
            <span className={styles.archiveBadge}>
              <WorkspaceIcon name="lock" size={12} />
              已加密
            </span>
          ) : null}
          <select
            value={charset}
            aria-label="文件名编码"
            onChange={(event) => setCharset(event.target.value as ArchiveCharset)}
            style={{ marginLeft: 'auto' }}
          >
            <option value="auto">编码：自动</option>
            <option value="utf-8">编码：UTF-8</option>
            <option value="gb18030">编码：GB18030</option>
          </select>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => setShowPassword((prev) => !prev)}
          >
            <WorkspaceIcon name="lock" size={14} />
            密码
          </button>
        </div>

        {showPassword ? (
          <label className={styles.field}>
            <span>解压密码（仅本次内存使用，不会写入日志或聊天记录）</span>
            <input
              type="password"
              autoComplete="off"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="输入密码后可重新读取或解压"
            />
            {errorCode === 'NEED_PASSWORD' || errorCode === 'WRONG_PASSWORD' ? (
              <Button variant="outlined" disabled={loading} onClick={() => void load()}>
                用该密码重试读取目录
              </Button>
            ) : null}
          </label>
        ) : null}

        {error ? (
          <div className={styles.errorCard} role="alert">
            <span className={styles.stateIcon}>
              <WorkspaceIcon name="warning" size={22} />
            </span>
            <div>
              <strong>
                {errorCode === 'NEED_PASSWORD'
                  ? '需要解压密码'
                  : errorCode === 'WRONG_PASSWORD'
                    ? '密码不正确'
                    : '压缩包读取失败'}
              </strong>
              <p>{error}</p>
            </div>
            <Button variant="outlined" disabled={loading} onClick={() => void load()}>
              重试
            </Button>
          </div>
        ) : null}

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            className={styles.filterInput}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="按文件名筛选包内条目…"
          />
          {selectedCount > 0 ? (
            <span className={styles.metaLine}>已选 {selectedCount} 项</span>
          ) : null}
        </div>

        {loading ? (
          <div className={styles.loadingCard} role="status">
            <WorkspaceIcon name="loader" size={20} className={styles.spinner} />
            正在读取压缩包目录…
          </div>
        ) : (
          <div className={styles.archiveTree}>
            {visibleRows.length ? (
              visibleRows.map(renderRow)
            ) : (
              <p className={styles.metaLine} style={{ padding: 12 }}>
                {data?.truncated ? '目录过大已截断，请用筛选查找。' : '没有匹配的条目。'}
              </p>
            )}
          </div>
        )}
        {data?.truncated ? (
          <p className={styles.metaLine}>条目超过返回上限，仅显示前 {data.returnedEntries} 项。</p>
        ) : null}

        <label className={styles.field}>
          <span>解压目标目录（当前作用域内相对路径，必须为空目录或不存在）</span>
          <input value={destDir} onChange={(event) => setDestDir(event.target.value)} />
        </label>
        <label className={styles.checkboxLabel}>
          <input
            type="checkbox"
            checked={smartFolder}
            onChange={(event) => setSmartFolder(event.target.checked)}
          />
          智能单层目录（避免资料/资料/ 套娃）
        </label>
        <div className={styles.modalActions}>
          <Button variant="outlined" disabled={busyAction || loading} onClick={() => submitExtract(true)}>
            <WorkspaceIcon name="check" size={15} />
            仅解压选中（{selectedCount}）
          </Button>
          <Button
            type="button"
            className={styles.primaryButton}
            disabled={busyAction || loading || !destDir.trim()}
            onClick={() => submitExtract(false)}
          >
            <WorkspaceIcon name="archive" size={15} />
            {busyAction ? '处理中…' : '全部解压'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
