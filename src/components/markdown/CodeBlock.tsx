import { useTranslate } from '../../i18n/index.js'
import { memo, useEffect, useMemo, useReducer, useState } from 'react'
import { createPortal } from 'react-dom'
import Prism from 'prismjs'
import {
  getHighlightLang,
  isHighlightLoaded,
  loadHighlight,
} from '../../services/markdown/highlight.js'
import { IconCheckOutline16, IconCopyOutline16 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { copyText } from '../../utils/clipboard.js'
import { ChartBlock } from './ChartBlock.js'
import { MermaidDiagram } from './MermaidDiagram.js'
import styles from './CodeBlock.module.css'

/** 预览沙箱 CSP：允许内联样式/脚本与 data:/blob: 资源，禁止外连与表单外发（Open WebUI 做法） */
const PREVIEW_CSP =
  "default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'; connect-src 'none'; form-action 'none'; base-uri 'none'"

/** CSP meta 必须尽早出现（Open WebUI 的做法：放在文档最前，首个策略生效） */
const withPreviewCsp = (document: string) =>
  `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">${document}`

/**
 * 把 SVG 源码包进全屏 HTML 壳（LibreChat 的 getSvgFiles 思路）：
 * 仅 viewBox 没有宽高的 SVG 需要靠壳里的样式撑满预览区，否则会按默认尺寸缩在角落。
 */
const svgShellDocument = (source: string) => {
  const svg = source.trim().replace(/^\uFEFF?\s*<\?xml\b[^?]*\?>\s*/i, '')
  return withPreviewCsp(
    `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<style>html,body{margin:0;height:100%;background:transparent;display:flex;align-items:center;justify-content:center}` +
      `body>svg{max-width:100%;max-height:100%;width:auto;height:auto}</style></head><body>${svg}</body></html>`
  )
}

/** 代码块标题栏：左侧 预览/代码 切换或语言名，右侧 编辑/还原/全屏/复制 */
const CodeInfoRow = ({
  code,
  infostring,
  showDiagram,
  onToggleDiagram,
  showPreview,
  onTogglePreview,
  previewLabel,
  onFullscreen,
  canEdit,
  editingCode,
  onToggleEdit,
  edited,
  onReset,
}: {
  code: string
  infostring: string
  showDiagram: boolean
  onToggleDiagram?: () => void
  showPreview?: boolean
  onTogglePreview?: () => void
  previewLabel?: string
  onFullscreen?: () => void
  canEdit?: boolean
  editingCode?: boolean
  onToggleEdit?: () => void
  edited?: boolean
  onReset?: () => void
}) => {
  const t = useTranslate()
  const [copied, setCopied] = useState(false)
  return (
    <div className={styles.container}>
      {onTogglePreview ? (
        <div className="md-code-block-switch" aria-label={previewLabel}>
          <button
            type="button"
            className={styles.button}
            aria-pressed={showPreview}
            onClick={() => !showPreview && onTogglePreview()}
          >
            {t('htmlPreview')}
          </button>
          <button
            type="button"
            className={styles.button}
            aria-pressed={!showPreview}
            onClick={() => showPreview && onTogglePreview()}
          >
            {t('htmlCode')}
          </button>
        </div>
      ) : onToggleDiagram ? (
        <div className="md-code-block-switch" aria-label={t('mermaidSwitchLabel')}>
          <button
            type="button"
            className={styles.button}
            aria-pressed={showDiagram}
            onClick={() => !showDiagram && onToggleDiagram()}
          >
            {t('mermaidDiagram')}
          </button>
          <button
            type="button"
            className={styles.button}
            aria-pressed={!showDiagram}
            onClick={() => showDiagram && onToggleDiagram()}
          >
            {t('mermaidCode')}
          </button>
        </div>
      ) : (
        <span className={styles.name}>{infostring}</span>
      )}
      {canEdit && !showPreview && onToggleEdit ? (
        <button type="button" className={styles.button} onClick={onToggleEdit}>
          {t(editingCode ? 'codeEditDone' : 'codeEdit')}
        </button>
      ) : null}
      {edited && onReset ? (
        <button type="button" className={styles.button} onClick={onReset}>
          {t('codeReset')}
        </button>
      ) : null}
      {onFullscreen ? (
        <button type="button" className={styles.button} onClick={onFullscreen}>
          {t('htmlPreviewFullscreen')}
        </button>
      ) : null}
      <button
        type="button"
        className={styles.button}
        onClick={async () => {
          if (!(await copyText(code))) {
            showToast({ key: 'copyFailed' })
            return
          }
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? <IconCheckOutline16 /> : <IconCopyOutline16 />}
        <span>{t(copied ? 'copied' : 'copy')}</span>
      </button>
    </div>
  )
}

/** 代码块：语言包按需加载；html/svg/chart 围栏可预览、可切到代码直接编辑并即时重渲染 */
export const CodeBlock = memo(function CodeBlock({
  code,
  infostring,
  loading = false,
}: {
  code: string
  infostring: string
  loading?: boolean
}) {
  const t = useTranslate()
  const lower = infostring.toLowerCase()
  const isMermaid = lower === 'mermaid'
  const isHtml = lower === 'html' || lower === 'htm'
  const isSvg = lower === 'svg' || (lower === 'xml' && /<svg[\s>]/i.test(code))
  const isChart = lower === 'chart' || lower === 'echarts'
  const hasPreview = isHtml || isSvg || isChart
  const [showDiagram, setShowDiagram] = useState(true)
  const [showPreview, setShowPreview] = useState(true)
  const [fullscreen, setFullscreen] = useState(false)
  // 局部编辑（Artifacts 式）：只改本条消息的渲染源，不写回消息原文；新回复/流式更新时重置。
  const [editedCode, setEditedCode] = useState<string | null>(null)
  const [editingCode, setEditingCode] = useState(false)
  useEffect(() => {
    setEditedCode(null)
    setEditingCode(false)
  }, [code])
  const source = editedCode ?? code
  const edited = editedCode !== null && editedCode !== code
  const htmlDocument = useMemo(() => {
    const trimmed = source.trim()
    if (/^(?:<!doctype\s+html|<html[\s>])/i.test(trimmed)) {
      return withPreviewCsp(trimmed)
    }
    return withPreviewCsp(
      `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${trimmed}</body></html>`
    )
  }, [source])
  const svgDocument = useMemo(() => (isSvg ? svgShellDocument(source) : ''), [source, isSvg])
  // 语言包注册在全局 Prism 上，每次渲染直接判断；加载完成后触发一次重渲染
  const rerender = useReducer((n: number) => n + 1, 0)[1]
  const lang = getHighlightLang(infostring)
  const loaded = lang !== null && isHighlightLoaded(lang)
  useEffect(() => {
    if (lang === null || loaded) {
      return
    }
    let unmounted = false
    loadHighlight(lang).then(() => {
      if (!unmounted) {
        rerender()
      }
    })
    return () => {
      unmounted = true
    }
  }, [lang, loaded, rerender])
  useEffect(() => {
    if (!fullscreen) {
      return
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFullscreen(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [fullscreen])

  const renderedHtml = useMemo(() => {
    const name = lang !== null && loaded ? lang : 'plaintext'
    return Prism.highlight(source, Prism.languages[name], name)
  }, [source, lang, loaded])

  const showPreviewNow = showPreview && !loading
  return (
    <>
      <div className="md-code-block">
        <div className="md-code-block-banner">
          <CodeInfoRow
            code={source}
            infostring={infostring}
            showDiagram={showDiagram}
            onToggleDiagram={isMermaid ? () => setShowDiagram((show) => !show) : undefined}
            showPreview={hasPreview && showPreviewNow}
            onTogglePreview={hasPreview ? () => setShowPreview((show) => !show) : undefined}
            previewLabel={
              isChart
                ? t('chartPreviewLabel')
                : isSvg
                  ? t('svgPreviewLabel')
                  : t('htmlPreviewLabel')
            }
            onFullscreen={
              hasPreview && showPreviewNow && !isChart ? () => setFullscreen(true) : undefined
            }
            canEdit={hasPreview && !loading}
            editingCode={editingCode}
            onToggleEdit={() => setEditingCode((value) => !value)}
            edited={edited}
            onReset={() => setEditedCode(null)}
          />
        </div>
        {isMermaid && showDiagram ? (
          <MermaidDiagram code={source} loading={loading} />
        ) : hasPreview && showPreviewNow ? (
          isChart ? (
            <ChartBlock code={source} />
          ) : isSvg ? (
            <div className={styles.previewShell}>
              <iframe
                className={styles.previewFrame}
                title="SVG 预览"
                sandbox=""
                referrerPolicy="no-referrer"
                srcDoc={svgDocument}
              />
            </div>
          ) : (
            <div className={styles.previewShell}>
              <iframe
                className={styles.previewFrame}
                title="HTML 预览"
                sandbox="allow-scripts allow-forms allow-modals allow-popups"
                referrerPolicy="no-referrer"
                srcDoc={htmlDocument}
              />
            </div>
          )
        ) : hasPreview && editingCode && !loading ? (
          <textarea
            className={styles.editor}
            aria-label={t('codeEdit')}
            spellCheck={false}
            value={source}
            onChange={(event) => setEditedCode(event.target.value)}
          />
        ) : (
          <pre dangerouslySetInnerHTML={{ __html: renderedHtml }}></pre>
        )}
      </div>
      {fullscreen
        ? createPortal(
            <div className={styles.fullscreenOverlay} role="dialog" aria-modal="true">
              <div className={styles.fullscreenBar}>
                <span className={styles.fullscreenTitle}>
                  {t('htmlPreview')}
                  <span className={styles.sandboxBadge}>sandbox iframe</span>
                </span>
                <button type="button" onClick={() => setFullscreen(false)}>
                  {t('htmlPreviewCloseFullscreen')}
                </button>
              </div>
              {isSvg ? (
                <iframe
                  className={styles.fullscreenFrame}
                  title="SVG 全屏预览"
                  sandbox=""
                  referrerPolicy="no-referrer"
                  srcDoc={svgDocument}
                />
              ) : (
                <iframe
                  className={styles.fullscreenFrame}
                  title="HTML 全屏预览"
                  sandbox="allow-scripts allow-forms allow-modals allow-popups"
                  referrerPolicy="no-referrer"
                  srcDoc={htmlDocument}
                />
              )}
            </div>,
            document.body
          )
        : null}
    </>
  )
})
