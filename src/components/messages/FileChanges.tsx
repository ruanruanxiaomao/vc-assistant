import { useState } from 'react'
import { IconCode16, IconRefreshOutline16 } from '../base/icons.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import {
  revertAgentFileChange,
  setSessionAutoApproveWrites,
  useChatStore,
} from '../../services/chat/store.js'
import type { AssistantMessage } from '../../services/chat/types.js'
import styles from './FileChanges.module.css'

const KIND_LABEL = { create: '新建', update: '修改', delete: '删除' } as const

/** 本轮 Agent 写入/删除的工作区文件：查看 diff，或撤销到修改前。 */
export const FileChanges = ({
  sessionId,
  message,
}: {
  sessionId: string
  message: AssistantMessage
}) => {
  const changes = message.fileChanges ?? []
  const autoApprove = useChatStore((state) => state.sessionCache[sessionId]?.autoApproveWrites)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  if (changes.length === 0) {
    return null
  }
  const undo = async (changeId: string) => {
    setBusy(changeId)
    try {
      await revertAgentFileChange(sessionId, message.id, changeId)
      showToast('已撤销这次文件改动')
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(null)
    }
  }
  return (
    <>
      <button
        type="button"
        className={styles.summaryBar}
        aria-expanded={panelOpen}
        onClick={() => setPanelOpen((open) => !open)}
      >
        <IconCode16 />
        {panelOpen ? '收起文件改动' : `查看全部改动（${changes.length}）`}
      </button>
      {panelOpen ? (
        <section className={styles.panel} aria-label="工作区文件改动">
          <div className={styles.header}>
            <IconCode16 />
            工作区改动 {changes.length} 个文件
            {autoApprove ? (
              <button
                type="button"
                className={styles.autoApprove}
                onClick={() => setSessionAutoApproveWrites(sessionId, false)}
              >
                本会话已自动允许写入 · 恢复逐次确认
              </button>
            ) : null}
          </div>
          <div className={styles.list}>
            {changes.map((change) => (
              <div key={change.id} className={styles.change}>
                <div className={styles.row}>
                  <span className={styles.kind} data-kind={change.kind}>
                    {KIND_LABEL[change.kind]}
                  </span>
                  <code className={styles.path} title={change.path}>
                    {change.path}
                  </code>
                  {change.reverted ? (
                    <span className={styles.reverted}>已撤销</span>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={styles.link}
                        onClick={() => setExpanded(expanded === change.id ? null : change.id)}
                      >
                        {expanded === change.id ? '收起' : '查看 diff'}
                      </button>
                      {change.undoable ? (
                        <Button
                          variant="outlined"
                          size="s"
                          disabled={busy !== null}
                          onClick={() => void undo(change.id)}
                        >
                          <IconRefreshOutline16 />
                          {busy === change.id ? '撤销中…' : '撤销'}
                        </Button>
                      ) : (
                        <span className={styles.noUndo} title="文件过大或为目录，未保存可撤销快照">
                          不可撤销
                        </span>
                      )}
                    </>
                  )}
                </div>
                {expanded === change.id && !change.reverted ? (
                  <pre className={styles.diff}>{change.diff}</pre>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </>
  )
}
