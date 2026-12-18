import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { useSettings } from '../../services/settings.js'
import {
  choosePhoneFolder,
  clearImportedPhoneFiles,
  getAllFilesStatus,
  getPhoneFolderStatus,
  importPhoneFile,
  phoneFilesAvailable,
  requestAllFilesAccess,
  revokePhoneFolder,
  scanPhoneFiles,
} from '../../services/systemAccess/phoneFiles.js'
import {
  listPhoneOps,
  purgePhoneOp,
  undoLastPhoneOp,
  type PhoneOpKind,
  type PhoneOpRecord,
} from '../../services/systemAccess/phoneOpLog.js'
import type {
  ImportedPhoneFile,
  PhoneFileEntry,
  PhoneFolder,
  PhoneScanResult,
} from '../../services/systemAccess/types.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import shared from '../base/panelShared.module.css'
import styles from './PhoneFilesPanel.module.css'

const OP_LABELS: Record<PhoneOpKind, string> = {
  write: '新建写入',
  overwrite: '覆盖写入（已备份）',
  delete: '删除到回收站',
  move: '移动',
  mkdir: '新建目录',
  copy: '复制',
  zip: '打包',
  unzip: '解压',
}

const formatBytes = (bytes: number) => {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  return `${Math.max(0, Math.round(bytes / 1024))} KB`
}

export const PhoneFilesPanel = () => {
  const titleId = useId()
  const searchId = useId()
  const accessEnabled = useSettings((state) => state.systemAccessEnabled)
  const phoneFilesEnabled = useSettings((state) => state.systemPhoneFilesEnabled)
  const enabled = accessEnabled && phoneFilesEnabled
  const [folder, setFolder] = useState<PhoneFolder | null>(null)
  const [scan, setScan] = useState<PhoneScanResult | null>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<
    | 'choosing'
    | 'scanning'
    | 'importing'
    | 'revoking'
    | 'clearing'
    | 'allfiles'
    | 'undoing'
    | 'purging'
    | null
  >(null)
  const [ops, setOps] = useState<PhoneOpRecord[]>(() => listPhoneOps())
  const [allFilesGranted, setAllFilesGranted] = useState<boolean | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [imported, setImported] = useState<ImportedPhoneFile[]>([])
  const [clearPrompt, setClearPrompt] = useState(false)
  const [purgeTarget, setPurgeTarget] = useState<PhoneOpRecord | null>(null)

  const refreshStatus = useCallback(async () => {
    if (!enabled) {
      return
    }
    try {
      const result = await getPhoneFolderStatus()
      setFolder(result.selected ? result.folder : null)
      if (!result.selected) {
        setScan(null)
        setSelected(new Set())
      }
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : String(statusError))
    }
  }, [enabled])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  useEffect(() => {
    if (!phoneFilesAvailable()) {
      return
    }
    void getAllFilesStatus()
      .then(setAllFilesGranted)
      .catch(() => setAllFilesGranted(false))
  }, [])

  const requestAllFiles = async () => {
    setBusy('allfiles')
    setError('')
    setStatus('')
    try {
      const granted = await requestAllFilesAccess()
      setAllFilesGranted(granted)
      setStatus(
        granted
          ? '所有文件访问已授予，AI 可直接列出、读取、写入、移动、删除共享存储内的文件（写操作会先请你确认）。'
          : '尚未授予所有文件访问，AI 只能使用下方 SAF 文件夹模式。'
      )
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : String(requestError))
    } finally {
      setBusy(null)
    }
  }

  useEffect(() => {
    if (!enabled) {
      setFolder(null)
      setScan(null)
      setSelected(new Set())
      setError('')
      setStatus('')
    }
  }, [enabled])

  const entries = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    if (!normalizedQuery) {
      return scan?.entries ?? []
    }
    return (scan?.entries ?? []).filter(
      (entry) =>
        entry.name.toLocaleLowerCase().includes(normalizedQuery) ||
        entry.relativePath.toLocaleLowerCase().includes(normalizedQuery) ||
        entry.mimeType.toLocaleLowerCase().includes(normalizedQuery)
    )
  }, [query, scan])

  const toggleSelected = (entry: PhoneFileEntry) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(entry.uri)) {
        next.delete(entry.uri)
      } else {
        next.add(entry.uri)
      }
      return next
    })
  }

  const chooseFolder = async () => {
    setBusy('choosing')
    setError('')
    setStatus('')
    try {
      const result = await choosePhoneFolder()
      if (!result.cancelled) {
        setFolder(result.folder)
        setScan(null)
        setSelected(new Set())
        setImported([])
        setStatus('文件夹已授权，点击“扫描文件夹”读取元数据。')
      }
    } catch (chooseError) {
      setError(chooseError instanceof Error ? chooseError.message : String(chooseError))
    } finally {
      setBusy(null)
    }
  }

  const scanFolder = async () => {
    setBusy('scanning')
    setError('')
    setStatus('')
    try {
      const result = await scanPhoneFiles()
      setFolder(result.folder)
      setScan(result)
      setSelected(new Set())
      setStatus(
        `扫描完成：${result.entries.length} 个文件，仅读取名称、类型、大小和路径，未读取内容。`
      )
    } catch (scanError) {
      setError(scanError instanceof Error ? scanError.message : String(scanError))
    } finally {
      setBusy(null)
    }
  }

  const importSelected = async () => {
    const chosen = (scan?.entries ?? []).filter((entry) => selected.has(entry.uri))
    if (chosen.length === 0) {
      return
    }
    setBusy('importing')
    setError('')
    setStatus('')
    const successes: ImportedPhoneFile[] = []
    const failures: string[] = []
    for (const entry of chosen) {
      try {
        successes.push(await importPhoneFile(entry.uri))
      } catch (importError) {
        failures.push(
          `${entry.name}：${importError instanceof Error ? importError.message : String(importError)}`
        )
      }
    }
    setImported(successes)
    setSelected(new Set())
    setStatus(
      `已导入 ${successes.length} 个文件到应用私有工作区，未上传或执行。${
        failures.length ? `失败：${failures.join('；')}` : ''
      }`
    )
    setBusy(null)
  }

  const revoke = async () => {
    setBusy('revoking')
    setError('')
    try {
      await revokePhoneFolder()
      setFolder(null)
      setScan(null)
      setSelected(new Set())
      setImported([])
      setStatus('文件夹授权已移除；已导入的工作区副本不会被自动删除。')
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : String(revokeError))
    } finally {
      setBusy(null)
    }
  }

  const clearImported = async () => {
    setBusy('clearing')
    setError('')
    setStatus('')
    try {
      await clearImportedPhoneFiles()
      setImported([])
      setClearPrompt(false)
      setStatus('已清空工作区 phone-files/ 中的全部应用内副本，手机原文件未受影响。')
    } catch (clearError) {
      setError(clearError instanceof Error ? clearError.message : String(clearError))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className={shared.card} aria-labelledby={titleId} aria-busy={busy !== null}>
      <header className={shared.header}>
        <div>
          <h2 id={titleId}>手机文件夹</h2>
          <p>由你选择一个文件夹，AI 只能扫描该目录的元数据或导入你允许的文件。</p>
        </div>
        <span className={shared.badge}>SAF · 本地</span>
      </header>

      <div className={shared.notice}>
        两种模式：SAF 只读模式扫描选定文件夹的元数据并导入副本（不读正文）；
        或在下方授予所有文件访问后，AI
        可直接列出、读取、写入、移动、删除共享存储内的文件（写/删/移会先弹窗确认）。 不申请
        Root，不访问其他应用私有目录。AI 调用工具时，文件元数据与你要求读取的正文会发送到当前模型
        API。
      </div>

      <div className={styles.folder}>
        <span>所有文件访问（可选）</span>
        <strong>
          {allFilesGranted === null
            ? '检测中…'
            : allFilesGranted
              ? '已授予 · AI 可直接读写共享存储文件'
              : '未授予 · 仅 SAF 文件夹模式可用'}
        </strong>
        <Button
          variant="outlined"
          size="s"
          disabled={!phoneFilesAvailable() || busy !== null}
          onClick={() => {
            void requestAllFiles()
          }}
        >
          {busy === 'allfiles' ? '正在打开系统设置…' : '授权所有文件访问'}
        </Button>
      </div>

      {!phoneFilesAvailable() ? (
        <div className={shared.error} role="alert">
          手机文件夹功能仅在 Android App 中可用。
        </div>
      ) : null}
      {!enabled ? (
        <div className={shared.error} role="alert">
          请先开启“允许设备访问”和“允许扫描手机文件夹”。默认关闭，AI 不会获得手机文件工具。
        </div>
      ) : null}

      <div className={styles.actions}>
        <Button
          disabled={!enabled || busy !== null}
          onClick={() => {
            void chooseFolder()
          }}
        >
          {busy === 'choosing' ? '正在选择…' : folder ? '重新选择文件夹' : '选择手机文件夹'}
        </Button>
        <Button
          variant="outlined"
          disabled={!enabled || !folder || busy !== null}
          onClick={() => {
            void scanFolder()
          }}
        >
          {busy === 'scanning' ? '正在扫描…' : '扫描文件夹'}
        </Button>
        {folder ? (
          <Button
            variant="dangerOutlined"
            size="s"
            disabled={busy !== null}
            onClick={() => {
              void revoke()
            }}
          >
            移除文件夹授权
          </Button>
        ) : null}
        <Button
          variant="dangerOutlined"
          size="s"
          disabled={!phoneFilesAvailable() || busy !== null}
          onClick={() => setClearPrompt(true)}
        >
          清空已导入文件
        </Button>
      </div>

      {folder ? (
        <div className={styles.folder}>
          <span>已授权文件夹</span>
          <strong title={folder.name}>{folder.name}</strong>
        </div>
      ) : (
        <div className={shared.empty}>尚未选择手机文件夹。</div>
      )}

      {scan ? (
        <>
          <label className={styles.search} htmlFor={searchId}>
            <span>搜索扫描结果</span>
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="文件名、相对路径或 MIME"
            />
          </label>
          <div className={styles.listMeta}>
            <span>
              显示 {entries.length} / {scan.entries.length} 个文件
            </span>
            <span>已选 {selected.size} 个</span>
          </div>
          {scan.truncated ? (
            <div className={`${shared.notice} ${styles.warning}`}>
              扫描已达到
              {scan.limitReason === 'depth'
                ? '深度'
                : scan.limitReason === 'entries'
                  ? '条目数'
                  : '时间'}
              限制，结果可能不完整。
            </div>
          ) : null}
          <div className={styles.fileList}>
            {entries.length === 0 ? (
              <div className={shared.empty}>没有匹配的文件。</div>
            ) : (
              entries.map((entry) => (
                <label className={styles.file} key={entry.uri}>
                  <input
                    type="checkbox"
                    checked={selected.has(entry.uri)}
                    disabled={busy !== null || entry.virtual}
                    onChange={() => toggleSelected(entry)}
                  />
                  <span className={styles.fileInfo}>
                    <strong title={entry.name}>{entry.name}</strong>
                    <span title={entry.relativePath}>{entry.relativePath}</span>
                    <small>
                      {formatBytes(entry.size)} · {entry.mimeType}
                      {entry.virtual ? ' · 虚拟文件，不可导入' : ''}
                    </small>
                  </span>
                </label>
              ))
            )}
          </div>
          <div className={styles.footer}>
            <p>
              扫描只列出文件，不会读取内容；勾选并导入后 AI 才能读取。每次导入上限
              25MB，使用随机子目录避免覆盖已有文件。支持
              HTML/HTM、TXT、Markdown、CSV、JSON、XML、PDF、DOCX、XLSX、PPTX、EPUB，导入后可让 AI
              读取该工作区路径（HTML 会提取正文文字）。
            </p>
            <Button
              disabled={!enabled || busy !== null || selected.size === 0}
              onClick={() => {
                void importSelected()
              }}
            >
              {busy === 'importing' ? '正在导入…' : `导入所选文件（${selected.size}）`}
            </Button>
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
      {imported.length > 0 ? (
        <div className={styles.imported}>
          <span>工作区路径</span>
          {imported.map((file) => (
            <code key={file.path}>{file.path}</code>
          ))}
        </div>
      ) : null}

      <div className={styles.folder}>
        <span>最近手机文件操作（本机日志）</span>
        {ops.length === 0 ? (
          <strong>暂无记录。AI 的写入、删除、移动会记在这里，可撤销最近一步。</strong>
        ) : (
          ops.slice(0, 5).map((op) => (
            <strong key={op.id}>
              {OP_LABELS[op.op]} · {op.path}
              {op.status === 'undone'
                ? '（已撤销）'
                : op.status === 'purged'
                  ? '（已永久清除）'
                  : ''}{' '}
              {(op.trashPath || op.backupPath) && op.status === 'done' ? (
                <Button
                  variant="outlined"
                  size="s"
                  disabled={busy !== null}
                  onClick={() => setPurgeTarget(op)}
                >
                  永久清除
                </Button>
              ) : null}
            </strong>
          ))
        )}
        <Button
          variant="outlined"
          size="s"
          disabled={busy !== null || !ops.some((o) => o.status === 'done')}
          onClick={() => {
            void (async () => {
              setBusy('undoing')
              setError('')
              setStatus('')
              try {
                const op = await undoLastPhoneOp()
                setOps(listPhoneOps())
                setStatus(`已撤销：${op.path}`)
              } catch (undoError) {
                setError(undoError instanceof Error ? undoError.message : String(undoError))
              } finally {
                setBusy(null)
              }
            })()
          }}
        >
          {busy === 'undoing' ? '正在撤销…' : '撤销上一步'}
        </Button>
      </div>

      {purgeTarget ? (
        <Modal
          title="永久清除回收站条目"
          onClose={() => {
            if (busy === null) {
              setPurgeTarget(null)
            }
          }}
          footer={
            <>
              <Button
                variant="outlined"
                disabled={busy !== null}
                onClick={() => setPurgeTarget(null)}
              >
                取消
              </Button>
              <Button
                variant="danger"
                disabled={busy !== null}
                onClick={() => {
                  void (async () => {
                    setBusy('purging')
                    setError('')
                    setStatus('')
                    try {
                      await purgePhoneOp(purgeTarget)
                      setOps(listPhoneOps())
                      setPurgeTarget(null)
                      setStatus(`已永久清除：${purgeTarget.path}`)
                    } catch (purgeError) {
                      setError(
                        purgeError instanceof Error ? purgeError.message : String(purgeError)
                      )
                    } finally {
                      setBusy(null)
                    }
                  })()
                }}
              >
                {busy === 'purging' ? '清除中…' : '永久清除'}
              </Button>
            </>
          }
        >
          {purgeTarget.op === 'delete'
            ? `将永久删除回收站中的 ${purgeTarget.path}，删除后无法恢复，这次删除也无法再撤销。`
            : `将永久删除 ${purgeTarget.path} 覆盖前的备份，删除后无法再撤销这次覆盖。`}
        </Modal>
      ) : null}

      {clearPrompt ? (
        <Modal
          title="清空手机导入文件"
          onClose={() => {
            if (busy === null) {
              setClearPrompt(false)
            }
          }}
          footer={
            <>
              <Button
                variant="outlined"
                disabled={busy !== null}
                onClick={() => setClearPrompt(false)}
              >
                取消
              </Button>
              <Button
                variant="danger"
                disabled={busy !== null}
                onClick={() => void clearImported()}
              >
                {busy === 'clearing' ? '清理中…' : '确认清空'}
              </Button>
            </>
          }
        >
          将删除工作区 phone-files/ 中的全部应用内副本，手机里的原文件和当前文件夹授权保持不变。
        </Modal>
      ) : null}
    </section>
  )
}
