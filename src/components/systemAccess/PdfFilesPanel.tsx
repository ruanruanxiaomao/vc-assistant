import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useSettings } from '../../services/settings.js'
import {
  clearAuthorizedFiles,
  deleteAuthorizedFile,
  importAuthorizedFiles,
  listAuthorizedFiles,
  MAX_AUTHORIZED_DOCUMENT_BYTES,
} from '../../services/systemAccess/files.js'
import type { AuthorizedFile } from '../../services/systemAccess/types.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import shared from '../base/panelShared.module.css'
import styles from './PdfFilesPanel.module.css'

const formatBytes = (bytes: number) => {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`
  }
  return `${Math.max(0, bytes)} B`
}

const documentLabel = (file: AuthorizedFile) => {
  if (file.kind === 'pdf') {
    return `${file.pages ?? 0} 页`
  }
  if (file.kind === 'pptx') {
    return `${file.slides ?? 0} 页幻灯片`
  }
  if (file.kind === 'xlsx' || file.kind === 'xls') {
    return `${file.sheets ?? 0} 个工作表`
  }
  if (file.kind === 'epub') {
    return `${file.chapters ?? 0} 章`
  }
  return '文档'
}

const isImportedDocument = (file: AuthorizedFile) => file.kind !== undefined && file.kind !== 'text'

export const DocumentFilesPanel = () => {
  const titleId = useId()
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const accessEnabled = useSettings((state) => state.systemAccessEnabled)
  const filesEnabled = useSettings((state) => state.systemFilesEnabled)
  const enabled = accessEnabled && filesEnabled
  const [files, setFiles] = useState<AuthorizedFile[]>(() =>
    listAuthorizedFiles().filter(isImportedDocument)
  )
  const [authorizedTotal, setAuthorizedTotal] = useState(() => listAuthorizedFiles().length)
  const [busy, setBusy] = useState<'importing' | 'deleting' | null>(null)
  const [deleting, setDeleting] = useState<AuthorizedFile | null>(null)
  const [clearPrompt, setClearPrompt] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  const refresh = useCallback(() => {
    const all = listAuthorizedFiles()
    setFiles(all.filter(isImportedDocument))
    setAuthorizedTotal(all.length)
  }, [])

  useEffect(() => {
    refresh()
    window.addEventListener('system-files-updated', refresh)
    return () => window.removeEventListener('system-files-updated', refresh)
  }, [refresh])

  const importPdfs = async (selected: File[]) => {
    if (selected.length === 0) {
      return
    }
    setBusy('importing')
    setError('')
    setStatus('')
    try {
      const result = await importAuthorizedFiles(selected)
      refresh()
      setStatus(`已导入 ${result.imported.length} 个文档，并在设备本地完成文字提取。`)
      if (result.skipped.length > 0) {
        setError(`跳过：${result.skipped.join('；')}`)
      }
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : String(importError))
    } finally {
      setBusy(null)
    }
  }

  const remove = async () => {
    if (!deleting) {
      return
    }
    setBusy('deleting')
    setError('')
    try {
      await deleteAuthorizedFile(deleting.id)
      refresh()
      setDeleting(null)
      setStatus('文档授权、原始文件和提取文本已从应用私有工作区移除。')
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : String(deleteError))
    } finally {
      setBusy(null)
    }
  }

  const clearAll = async () => {
    setBusy('deleting')
    setError('')
    try {
      await clearAuthorizedFiles()
      refresh()
      setClearPrompt(false)
      setStatus('全部授权文件、提取文本和授权记录已移除。')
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
          <h2 id={titleId}>文档导入</h2>
          <p>
            PDF、Word、Excel、PowerPoint、EPUB 在本机解析，原始文件不上传；AI 读取时只发送提取文本。
          </p>
        </div>
        <span className={shared.badge}>本地解析</span>
      </header>

      <div className={shared.notice}>
        单个文档最大 {formatBytes(MAX_AUTHORIZED_DOCUMENT_BYTES)}，提取文本最多 2MB。支持
        PDF、DOCX、XLSX/XLS、PPTX、EPUB、CSV/TSV；旧版 DOC/PPT 请先另存为新格式。PDF
        仅提取可选文字，扫描图片 PDF 请先转图片后用 OCR。AI 只能通过 read_authorized_file
        读取提取文本，通用工作区工具不能进入 system-files/。
      </div>

      {!enabled ? (
        <div className={shared.error} role="alert">
          请先开启“允许设备访问”和“允许读取授权文件”。默认关闭，AI 看不到已导入 PDF。
        </div>
      ) : null}

      <div className={styles.actions}>
        <Button
          disabled={!enabled || busy !== null}
          onClick={() => {
            setError('')
            inputRef.current?.click()
          }}
        >
          {busy === 'importing' ? '正在本地解析…' : '选择并导入文档'}
        </Button>
        {authorizedTotal > 0 ? (
          <Button
            variant="dangerOutlined"
            disabled={busy !== null}
            onClick={() => setClearPrompt(true)}
          >
            清空全部授权文件
          </Button>
        ) : null}
        <input
          ref={inputRef}
          id={inputId}
          hidden
          type="file"
          accept=".pdf,.docx,.xlsx,.xls,.pptx,.epub,.csv,.tsv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/epub+zip,text/csv"
          multiple
          disabled={!enabled || busy !== null}
          onChange={(event) => {
            const selected = Array.from(event.currentTarget.files ?? [])
            event.currentTarget.value = ''
            void importPdfs(selected)
          }}
        />
      </div>

      <div className={styles.fileList}>
        {files.length === 0 ? (
          <div className={shared.empty}>还没有授权文档。</div>
        ) : (
          files.map((file) => (
            <div className={styles.file} key={file.id}>
              <div className={styles.fileInfo}>
                <strong title={file.name}>{file.name}</strong>
                <span>
                  {formatBytes(file.size)} · {documentLabel(file)} ·{' '}
                  {file.characters.toLocaleString()} 字符 · 提取文本{' '}
                  {formatBytes(file.textSize ?? 0)}
                </span>
              </div>
              <Button
                variant="dangerOutlined"
                size="s"
                disabled={busy !== null}
                onClick={() => setDeleting(file)}
              >
                移除
              </Button>
            </div>
          ))
        )}
      </div>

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

      {deleting ? (
        <Modal
          title="移除文档授权"
          onClose={() => {
            if (busy === null) {
              setDeleting(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={busy !== null} onClick={() => setDeleting(null)}>
                取消
              </Button>
              <Button variant="danger" disabled={busy !== null} onClick={() => void remove()}>
                确认移除
              </Button>
            </>
          }
        >
          将删除“{deleting.name}”的原始文件、本地提取文本和授权记录，AI 将无法再读取。
        </Modal>
      ) : null}

      {clearPrompt ? (
        <Modal
          title="清空全部授权文件"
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
              <Button variant="danger" disabled={busy !== null} onClick={() => void clearAll()}>
                确认清空
              </Button>
            </>
          }
        >
          将删除所有已授权文件（包括上方文档和“文本与资料文件”）在应用内的副本、提取文本和授权记录，AI
          将无法再读取它们。手机和工作区中的个人原文件不受影响。
        </Modal>
      ) : null}
    </section>
  )
}
