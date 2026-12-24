import { useEffect, useId, useRef, useState } from 'react'
import {
  DEFAULT_OCR_LANGUAGES,
  describeOcrError,
  ocrAvailable,
  readImageAsBase64,
  recognizeImage,
  saveOcrDocument,
  suggestOcrTitle,
  type OcrPhase,
} from '../../services/ocr/index.js'
import { saveFlashcard, type FlashcardInput } from '../../services/flashcards/index.js'
import { FlashcardFormModal } from '../flashcards/FlashcardFormModal.js'
import { OcrWrongbookModal } from './OcrWrongbookModal.js'
import { Button } from '../base/Button.js'
import shared from '../base/panelShared.module.css'
import styles from './OcrPanel.module.css'

const MAX_CARD_BACK_CHARS = 4000

type BusyPhase = 'idle' | 'reading' | 'recognizing' | 'saving'

const phaseLabels: Record<OcrPhase, string> = {
  validating: '正在检查图片',
  decoding: '正在解码图片',
  preparing: '正在准备本地语言数据',
  loading: '正在加载 Tesseract',
  recognizing: '正在本地识别文字',
  finalizing: '正在整理识别结果',
  done: '识别完成',
}

const imageExtensions = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'bmp',
  'tif',
  'tiff',
  'heic',
  'heif',
])

const isSupportedImage = (file: File) => {
  const extension = file.name.includes('.') ? (file.name.split('.').pop()?.toLowerCase() ?? '') : ''
  if (imageExtensions.has(extension)) {
    return true
  }
  return file.type.startsWith('image/') && file.type !== 'image/svg+xml'
}

const formatBytes = (bytes: number) => {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export const OcrPanel = () => {
  const titleId = useId()
  const fileInputId = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const requestRef = useRef(0)
  const supported = ocrAvailable()
  const [phase, setPhase] = useState<BusyPhase>('idle')
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [progress, setProgress] = useState({ value: 0, label: '' })
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [savedPath, setSavedPath] = useState('')
  const [cardOpen, setCardOpen] = useState(false)
  const [kyWrongbookOpen, setKyWrongbookOpen] = useState(false)
  const busy = phase !== 'idle'

  useEffect(() => {
    const requests = requestRef
    return () => {
      requests.current += 1
    }
  }, [])

  const recognizeFile = async (selected: File) => {
    const request = ++requestRef.current
    setFile(selected)
    setTitle(suggestOcrTitle(selected.name))
    setText('')
    setError('')
    setStatus('')
    setSavedPath('')
    setCardOpen(false)
    setKyWrongbookOpen(false)
    setProgress({ value: 2, label: '正在读取所选图片' })
    setPhase('reading')

    try {
      const base64 = await readImageAsBase64(selected)
      if (request !== requestRef.current) {
        return
      }
      setPhase('recognizing')
      const result = await recognizeImage({ base64 }, DEFAULT_OCR_LANGUAGES, {
        onProgress: (event) => {
          if (request === requestRef.current) {
            setProgress({ value: event.progress, label: phaseLabels[event.phase] })
          }
        },
        onError: (ocrError) => {
          if (request === requestRef.current) {
            setError(describeOcrError(ocrError))
          }
        },
      })
      if (request !== requestRef.current) {
        return
      }
      setText(result.text)
      setProgress({ value: 100, label: '识别完成' })
      setStatus(
        result.text.trim()
          ? `识别完成 · 平均置信度 ${Math.max(0, result.confidence)}% · ${(result.durationMs / 1000).toFixed(1)} 秒`
          : '未识别到文字，请更换更清晰的图片重试。'
      )
    } catch (ocrError) {
      if (request === requestRef.current) {
        setError(describeOcrError(ocrError))
        setStatus('')
      }
    } finally {
      if (request === requestRef.current) {
        setPhase('idle')
      }
    }
  }

  const saveDocument = async () => {
    if (!title.trim() || !text.trim()) {
      return
    }
    const request = ++requestRef.current
    setPhase('saving')
    setError('')
    setSavedPath('')
    try {
      const saved = await saveOcrDocument(title, text)
      if (request === requestRef.current) {
        setSavedPath(saved.path)
        setStatus(`已保存到 AgentTools 工作区：${saved.path}`)
      }
    } catch (saveError) {
      if (request === requestRef.current) {
        setError(saveError instanceof Error ? saveError.message : String(saveError))
      }
    } finally {
      if (request === requestRef.current) {
        setPhase('idle')
      }
    }
  }

  const saveGeneratedCard = async (input: FlashcardInput) => {
    await saveFlashcard(input)
    setCardOpen(false)
    setError('')
    setStatus('已加入闪卡，可在闪卡复习的今日待复习里查看。')
  }

  const cardBack = () => {
    const value = text.trim()
    if (value.length <= MAX_CARD_BACK_CHARS) {
      return value
    }
    return `${value.slice(0, MAX_CARD_BACK_CHARS)}\n…（仅预填前 ${MAX_CARD_BACK_CHARS} 字，请按需精简）`
  }

  return (
    <section className={styles.card} aria-labelledby={titleId} aria-busy={busy}>
      <header className={shared.header}>
        <div>
          <h2 id={titleId}>图片转文字</h2>
          <p>使用设备上的 Tesseract 离线识别，默认识别英文和简体中文。</p>
        </div>
        <span className={shared.badge}>本地 OCR</span>
      </header>

      <div className={styles.notice}>
        图片仅在本机解码和识别，不会上传，也不会复制原图。只有点击保存后，识别文本才会写入工作区。
      </div>

      {!supported ? (
        <div className={styles.error} role="alert">
          本地 OCR 仅在 Android App 中可用。请添加 Tesseract 依赖并在 MainActivity 注册 OcrPlugin。
        </div>
      ) : null}

      <div className={styles.actions}>
        <Button
          disabled={busy || !supported}
          onClick={() => {
            setError('')
            fileInputRef.current?.click()
          }}
        >
          选择图片
        </Button>
        <Button
          variant="outlined"
          disabled={busy || !supported || !file}
          onClick={() => {
            if (file) {
              void recognizeFile(file)
            }
          }}
        >
          重新识别
        </Button>
        <input
          ref={fileInputRef}
          id={fileInputId}
          hidden
          type="file"
          accept="image/png,image/jpeg,image/webp,image/bmp,image/tiff,image/heic,image/heif"
          disabled={busy || !supported}
          onChange={(event) => {
            const selected = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (!selected) {
              return
            }
            if (!isSupportedImage(selected)) {
              setError('请选择 PNG、JPEG、WebP、BMP、TIFF 或 HEIC 图片。')
              return
            }
            void recognizeFile(selected)
          }}
        />
        {file ? (
          <span className={styles.fileMeta}>
            {file.name} · {formatBytes(file.size)}
          </span>
        ) : null}
      </div>

      {busy && phase !== 'saving' ? (
        <div className={styles.progressBlock}>
          <div className={styles.progressLabel}>
            <span>{progress.label}</span>
            <span>{Math.round(progress.value)}%</span>
          </div>
          <progress max={100} value={progress.value} aria-label="OCR 识别进度" />
        </div>
      ) : null}

      {error ? (
        <div className={styles.error} role="alert">
          {error}
        </div>
      ) : null}

      <label className={styles.field}>
        <span>文档标题</span>
        <input
          value={title}
          maxLength={80}
          disabled={busy}
          placeholder="例如：会议笔记"
          onChange={(event) => {
            setTitle(event.target.value)
            setSavedPath('')
            setStatus('')
          }}
        />
      </label>

      <label className={styles.field}>
        <span>识别文本（可编辑）</span>
        <textarea
          value={text}
          disabled={busy}
          spellCheck
          placeholder="选择图片后，识别结果会显示在这里。"
          onChange={(event) => {
            setText(event.target.value)
            setSavedPath('')
            setStatus('')
          }}
        />
      </label>

      <div className={styles.footer}>
        <p>可推送到 KY 错题本、保存为 Markdown 或存为 FSRS 闪卡，不会自动触发其他 Agent 操作。</p>
        <div className={styles.footerActions}>
          <Button
            variant="outlined"
            disabled={busy || !text.trim()}
            onClick={() => {
              setError('')
              setStatus('')
              setKyWrongbookOpen(true)
            }}
          >
            发送到 KY 错题本
          </Button>
          <Button
            variant="outlined"
            disabled={busy || !text.trim()}
            onClick={() => {
              setError('')
              setStatus('')
              setSavedPath('')
              setCardOpen(true)
            }}
          >
            存为闪卡
          </Button>
          <Button
            disabled={busy || !supported || !title.trim() || !text.trim()}
            onClick={() => void saveDocument()}
          >
            {phase === 'saving' ? '保存中…' : '保存到工作区'}
          </Button>
        </div>
      </div>

      {status ? (
        <div className={shared.status} aria-live="polite">
          {status}
        </div>
      ) : null}
      {savedPath ? <code className={styles.savedPath}>{savedPath}</code> : null}

      {cardOpen ? (
        <FlashcardFormModal
          title="从 OCR 文本新建闪卡"
          initialValue={{
            front: title.trim() || 'OCR 摘录',
            back: cardBack(),
            tagsText: 'OCR',
          }}
          onClose={() => setCardOpen(false)}
          onSave={saveGeneratedCard}
        />
      ) : null}
      {kyWrongbookOpen ? (
        <OcrWrongbookModal
          stem={text.trim()}
          sourceTitle={title.trim() || 'VC 拍题'}
          onClose={() => setKyWrongbookOpen(false)}
          onSent={() => {
            setKyWrongbookOpen(false)
            setError('')
            setStatus('已推送到 KY 错题本，KY 打开或切回前台时会自动拉取入库。')
          }}
        />
      ) : null}
    </section>
  )
}
