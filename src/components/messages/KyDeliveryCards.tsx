import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import {
  deliverWorkspaceFileToKy,
  openKyApp,
  type KyDeliveryMeta,
} from '../../services/bridge/localAiServer.js'
import {
  kyFileKindLabel,
  kyHashForModule,
  kyJsonModuleLabel,
  detectKyJsonModule,
  KY_DELIVERABLE_EXT_RE,
  normalizeKyRoute,
  type KyDeliveryReceipt,
} from '../../services/bridge/kyDeliveryProtocol.js'
import {
  refreshKyOnline,
  startKyDeliveryMonitor,
  useKyDeliveryStore,
} from '../../services/bridge/kyDeliveryStore.js'
import { AgentTools } from '../../services/agent/agentToolsPlugin.js'
import { openWorkspaceFile } from '../../services/agent/tools.js'
import { revertAgentFileChange, sendMessage } from '../../services/chat/store.js'
import { setDraftText } from '../../services/chat/drafts.js'
import type { AssistantMessage } from '../../services/chat/types.js'
import type { AgentFileChange as FileChange } from '../../services/agent/changes.js'
import { isWorkspacePreviewable, openWorkspacePreview } from '../workspace/workspacePreviewState.js'
import { extractWorkspacePaths } from './workspacePaths.js'
import styles from './KyDeliveryCards.module.css'

const errText = (error: unknown) => (error instanceof Error ? error.message : String(error))

export const collectKyDeliverablePaths = (
  text: string,
  fileChanges: FileChange[] | undefined,
  excludePaths?: string[]
): string[] => {
  const excluded = new Set(excludePaths ?? [])
  const candidates = [
    ...(fileChanges ?? [])
      .filter((change) => change.kind !== 'delete' && !change.reverted)
      .map((change) => change.path),
    ...extractWorkspacePaths(text),
  ]
  return Array.from(new Set(candidates))
    .filter((path) => !excluded.has(path) && KY_DELIVERABLE_EXT_RE.test(path))
    .slice(0, 6)
}

const statusView = (
  sending: boolean,
  sendError: string,
  sent: boolean,
  receipt: KyDeliveryReceipt | undefined
): { state: string; text: string } => {
  if (sending) {
    return { state: 'queued', text: '投递中…' }
  }
  if (receipt?.status === 'imported') {
    if (receipt.targetModule === 'math') {
      return {
        state: 'imported',
        text: '已送入 KY 数学题库（点击在 KY 中直接开做本套题）',
      }
    }
    return {
      state: 'imported',
      text: receipt.targetModule === 'reader' ? '✓ 已在 KY 精读打开' : '✓ 已在 KY 打开',
    }
  }
  if (receipt?.status === 'rejected') {
    return { state: 'rejected', text: `已拒收：${receipt.error || '格式不支持'}` }
  }
  if (sendError) {
    return { state: 'error', text: sendError }
  }
  if (sent) {
    return { state: 'queued', text: '已入队列（等待 KY）' }
  }
  return { state: 'idle', text: '已生成' }
}

const CardMenu = ({
  canDiff,
  canUndo,
  busy,
  showDiff,
  onResend,
  onToggleDiff,
  onUndo,
  onSystemOpen,
}: {
  canDiff: boolean
  canUndo: boolean
  busy: boolean
  showDiff: boolean
  onResend: () => void
  onToggleDiff: () => void
  onUndo: () => void
  onSystemOpen: () => void
}) => {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapRef.current?.contains(event.target)) {
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  const run = (action: () => void) => {
    setOpen(false)
    action()
  }

  return (
    <div className={styles.moreWrap} ref={wrapRef}>
      <Button
        variant="outlined"
        size="s"
        className={styles.moreBtn}
        aria-label="更多产物操作"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        ···
      </Button>
      {open ? (
        <div className={styles.menu} role="menu">
          <button type="button" role="menuitem" disabled={busy} onClick={() => run(onResend)}>
            重新同步
          </button>
          {canDiff ? (
            <button type="button" role="menuitem" onClick={() => run(onToggleDiff)}>
              {showDiff ? '收起 diff' : '查看 diff'}
            </button>
          ) : null}
          {canUndo ? (
            <button type="button" role="menuitem" disabled={busy} onClick={() => run(onUndo)}>
              撤销改动
            </button>
          ) : null}
          <button type="button" role="menuitem" onClick={() => run(onSystemOpen)}>
            系统打开
          </button>
        </div>
      ) : null}
    </div>
  )
}

const PlainArtifactCard = ({ path, change }: { path: string; change?: FileChange }) => {
  const name = path.split('/').at(-1) ?? path
  const ext = path.split('.').at(-1)?.toLowerCase() || 'file'
  const badge =
    ext === 'md' || ext === 'markdown'
      ? 'Markdown'
      : ext === 'html' || ext === 'htm'
        ? 'HTML'
        : ext.toUpperCase()
  const openPreview = () => {
    if (isWorkspacePreviewable(path)) {
      void openWorkspacePreview(path)
    } else {
      void openWorkspaceFile(path).catch((error: unknown) => showToast(errText(error)))
    }
  }
  return (
    <div className={styles.card} data-testid="plain-artifact-card">
      <div className={styles.row}>
        <span className={styles.badge}>{badge}</span>
        <button type="button" className={styles.nameBtn} title={path} onClick={openPreview}>
          {name}
        </button>
      </div>
      <div className={styles.meta}>
        <span className={styles.status} data-state="idle">
          {change?.reverted ? '已撤销改动' : '已生成'}
        </span>
        <Button variant="outlined" size="s" onClick={openPreview}>
          预览
        </Button>
      </div>
    </div>
  )
}

const KyDeliveryCardItem = ({
  path,
  sessionId,
  sessionTitle,
  ephemeral,
  messageId,
  change,
}: {
  path: string
  sessionId: string
  sessionTitle?: string
  ephemeral: boolean
  messageId: string
  change?: FileChange
}) => {
  const name = path.split('/').at(-1) ?? path
  const [badge, setBadge] = useState(() =>
    /\.(md|markdown)$/i.test(path)
      ? 'Markdown'
      : /\.(html?|htm)$/i.test(path)
        ? 'HTML'
        : kyFileKindLabel(path)
  )
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [undoing, setUndoing] = useState(false)
  const [showDiff, setShowDiff] = useState(false)
  const entry = useKyDeliveryStore((state) => state.deliveries[path])
  const receipts = useKyDeliveryStore((state) => state.receipts)

  useEffect(() => {
    if (!/\.json$/i.test(name)) {
      return
    }
    let cancelled = false
    void AgentTools.readFile({ path, maxBytes: 512 * 1024 })
      .then((file) => {
        if (cancelled || file.truncated) {
          return
        }
        try {
          const label = kyJsonModuleLabel(detectKyJsonModule(JSON.parse(file.content) as unknown))
          if (!cancelled) {
            setBadge(label)
          }
        } catch {
          if (!cancelled) {
            setBadge('JSON（格式待修）')
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBadge('JSON 数据')
        }
      })
    return () => {
      cancelled = true
    }
  }, [name, path])

  const receipt = (entry?.inboxId ? receipts[entry.inboxId] : undefined) ?? entry?.receipt
  const view = statusView(sending, sendError, Boolean(entry), receipt)
  const meta: KyDeliveryMeta = {
    openImmediately: true,
    ...(ephemeral ? {} : { conversationId: sessionId, ...(sessionTitle ? { sessionTitle } : {}) }),
  }

  const handleSend = async () => {
    setSending(true)
    setSendError('')
    try {
      const online = await refreshKyOnline()
      const result = await deliverWorkspaceFileToKy(path, meta)
      if (online) {
        showToast('已发往 KY，等待实时导入回执…')
      } else {
        try {
          const targetModule = result.targetModule || 'md'
          const fallbackModule =
            targetModule !== 'auto' ? targetModule : /\.(html?|htm)$/i.test(path) ? 'md' : 'doc'
          await openKyApp({ route: normalizeKyRoute(kyHashForModule(fallbackModule)) })
          showToast('已入队并拉起 KY，正在自动导入…')
        } catch (launchError) {
          showToast(`已入队，但拉起 KY 失败：${errText(launchError)}`)
        }
      }
    } catch (error) {
      setSendError(errText(error))
    } finally {
      setSending(false)
    }
  }

  const handleOpenInKy = async () => {
    try {
      const targetModule = receipt?.targetModule || entry?.targetModule || 'md'
      const batchSource =
        targetModule === 'math'
          ? receipt?.batchSource || (entry?.title ? entry.title.replace(/\.json$/i, '') : undefined)
          : undefined
      const hash = kyHashForModule(
        targetModule,
        targetModule === 'reader' || targetModule === 'math' ? receipt?.itemId : undefined,
        batchSource
      )
      await openKyApp({ route: normalizeKyRoute(hash) })
    } catch (error) {
      showToast(`打开 KY 失败：${errText(error)}`)
    }
  }

  const handleFixWithAi = () => {
    const reason = receipt?.error || sendError || '未知格式错误'
    const prompt = [
      `刚才投递到 KY 的文件「${path}」被 KY 拒收，失败原因：${reason}。`,
      '请先用 read_file 读取该文件检查结构，修复为 KY 兼容格式：',
      '- 双语精读请直接调用 publish_ky_reader（paragraphs 为句子对象数组，每句含非空 en 与 cn）；',
      '- 其它学习模块 JSON 调用 publish_ky_json 并指定正确 targetModule；',
      '- 普通笔记/网页/PDF 修复后用 send_file_to_ky 重新投递。',
      '修复并重新发送后简要说明改了什么。',
    ].join('\n')
    setDraftText(sessionId, prompt)
    const sent = sendMessage(sessionId)
    showToast(sent ? '已让 AI 修复格式并重新投递' : '会话正忙，修复指令已放入草稿，请稍后发送')
  }

  const handleUndo = async () => {
    if (!change) {
      return
    }
    setUndoing(true)
    try {
      await revertAgentFileChange(sessionId, messageId, change.id)
      showToast('已撤销这次文件改动')
    } catch (error) {
      showToast(errText(error))
    } finally {
      setUndoing(false)
    }
  }

  const sendLabel = badge.includes('精读')
    ? '发往 KY 精读'
    : `发往 KY ${badge === 'Markdown' || badge === 'HTML' ? '查看器' : ''}`.trim()
  const canUndo = Boolean(change?.undoable && !change.reverted)

  return (
    <div className={styles.card} data-testid="ky-delivery-card" data-path={path}>
      <div className={styles.row}>
        <span className={styles.badge}>{badge}</span>
        <button
          type="button"
          className={styles.nameBtn}
          title={`预览 ${path}`}
          onClick={() => void openWorkspacePreview(path)}
        >
          {name}
        </button>
      </div>
      <div className={styles.meta}>
        <span className={styles.status} data-state={view.state} title={view.text}>
          {view.text}
          {receipt?.status === 'imported' && receipt.summary ? `（${receipt.summary}）` : ''}
        </span>
        <div className={styles.actions}>
          {receipt?.status === 'rejected' ? (
            <Button variant="primary" size="s" onClick={handleFixWithAi}>
              让 AI 修复重发
            </Button>
          ) : view.state === 'imported' ? (
            <Button variant="outlined" size="s" onClick={() => void handleOpenInKy()}>
              在 KY 打开
            </Button>
          ) : (
            <Button variant="primary" size="s" disabled={sending} onClick={() => void handleSend()}>
              {sending ? '投递中…' : sendLabel}
            </Button>
          )}
          <CardMenu
            canDiff={Boolean(change && !change.reverted)}
            canUndo={canUndo}
            busy={sending || undoing}
            showDiff={showDiff}
            onResend={() => void handleSend()}
            onToggleDiff={() => setShowDiff((value) => !value)}
            onUndo={() => void handleUndo()}
            onSystemOpen={() =>
              void openWorkspaceFile(path).catch((error: unknown) => showToast(errText(error)))
            }
          />
        </div>
      </div>
      {showDiff && change && !change.reverted ? (
        <pre className={styles.diff}>{change.diff}</pre>
      ) : null}
    </div>
  )
}

/** 统一产物卡：一份文件一张卡（预览 + KY 投递状态 + 次级操作收口），替代三套卡片叠放。 */
export const KyDeliveryCards = ({
  sessionId,
  message,
  sessionTitle,
  ephemeral = false,
  text,
  excludePaths,
}: {
  sessionId: string
  message: AssistantMessage
  sessionTitle?: string
  ephemeral?: boolean
  text: string
  excludePaths?: string[]
}) => {
  useEffect(() => startKyDeliveryMonitor(), [])

  const kyPaths = useMemo(
    () => collectKyDeliverablePaths(text, message.fileChanges, excludePaths),
    [text, message.fileChanges, excludePaths]
  )
  const otherPaths = useMemo(() => {
    const excluded = new Set(excludePaths ?? [])
    const kySet = new Set(kyPaths)
    return extractWorkspacePaths(text)
      .filter(
        (path) => !excluded.has(path) && !kySet.has(path) && !KY_DELIVERABLE_EXT_RE.test(path)
      )
      .slice(0, 4)
  }, [text, excludePaths, kyPaths])

  if (!kyPaths.length && !otherPaths.length) {
    return null
  }
  return (
    <section className={styles.panel} aria-label="本回复生成的工作区产物">
      {kyPaths.map((path) => (
        <KyDeliveryCardItem
          key={path}
          path={path}
          sessionId={sessionId}
          {...(sessionTitle ? { sessionTitle } : {})}
          ephemeral={ephemeral}
          messageId={message.id}
          {...(message.fileChanges?.find((item) => item.path === path)
            ? { change: message.fileChanges.find((item) => item.path === path) }
            : {})}
        />
      ))}
      {otherPaths.map((path) => (
        <PlainArtifactCard
          key={path}
          path={path}
          {...(message.fileChanges?.find((item) => item.path === path)
            ? { change: message.fileChanges.find((item) => item.path === path) }
            : {})}
        />
      ))}
    </section>
  )
}
