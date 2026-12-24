import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { setMcpEnabled, setMcpServers, useSettings } from '../../services/settings.js'
import { getCachedMcpTools, refreshMcpTools } from '../../services/mcp/client.js'
import { IconLinkOutline16 } from '../base/icons.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import styles from './ToolPicker.module.css'

/**
 * 输入区 MCP 快捷入口：看连接状态、拨总开关与单服务器开关、直达设置。
 * 桌面端与「技能」并排（页眉）；移动端页眉已挤，改放输入区左侧纵向栏（compact）。
 */
export const McpButton = ({ compact = false }: { compact?: boolean }) => {
  const t = useTranslate()
  const mcpEnabled = useSettings((state) => state.mcpEnabled)
  const mcpServers = useSettings((state) => state.mcpServers)
  const [open, setOpen] = useState(false)
  const [tick, setTick] = useState(0)

  const toolCountByServer = useMemo(() => {
    void tick
    const counts = new Map<string, number>()
    for (const ref of getCachedMcpTools()) {
      counts.set(ref.server.id, (counts.get(ref.server.id) ?? 0) + 1)
    }
    return counts
  }, [tick])

  const enabledServerCount = mcpEnabled ? mcpServers.filter((server) => server.enabled).length : 0

  useEffect(() => {
    if (!open) {
      return
    }
    void refreshMcpTools()
      .catch(() => undefined)
      .finally(() => setTick((value) => value + 1))
  }, [open])

  return (
    <>
      <button
        type="button"
        className={clsx(
          styles.button,
          compact && styles.compact,
          enabledServerCount > 0 && styles.active
        )}
        aria-label="MCP 外部工具"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="MCP 外部工具"
        onClick={() => setOpen(true)}
      >
        <IconLinkOutline16 />
        {!compact ? <span>MCP</span> : null}
        {enabledServerCount > 0 ? <span className={styles.badge}>{enabledServerCount}</span> : null}
      </button>

      {open ? (
        <Modal
          title="MCP 外部工具"
          closable
          className={styles.dialog}
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button
                variant="outlined"
                onClick={async () => {
                  try {
                    const count = await refreshMcpTools()
                    showToast(
                      mcpEnabled ? `已刷新，发现 ${count} 个 MCP 工具` : 'MCP 已关闭，未连接服务器'
                    )
                  } catch (error) {
                    showToast(error instanceof Error ? error.message : String(error))
                  } finally {
                    setTick((value) => value + 1)
                  }
                }}
              >
                刷新连接
              </Button>
              <Button
                variant="outlined"
                onClick={() => {
                  setOpen(false)
                  openSettings('mcp')
                }}
              >
                MCP 设置
              </Button>
              <Button onClick={() => setOpen(false)}>{t('confirm')}</Button>
            </>
          }
        >
          <div className={styles.explanation}>
            启用的服务器工具会自动进入 AI
            清单；关闭总开关或单个服务器后，工具定义不再注入对话（省上下文）。
          </div>

          <label className={styles.item}>
            <div className={styles.itemText}>
              <div className={styles.itemTitle}>
                <strong>MCP 总开关</strong>
              </div>
              <p>{mcpEnabled ? '已开启：按下方服务器逐个启用' : '已关闭：不连接任何 MCP 服务器'}</p>
            </div>
            <span className={styles.reference}>
              <input
                type="checkbox"
                checked={mcpEnabled}
                onChange={(event) => {
                  setMcpEnabled(event.target.checked)
                  void refreshMcpTools()
                    .catch(() => undefined)
                    .finally(() => setTick((value) => value + 1))
                }}
              />
              启用
            </span>
          </label>

          {mcpServers.length === 0 ? (
            <div className={styles.empty}>
              还没有 MCP 服务器，可在「MCP 设置」里添加（如 GitHub、Context7 或本机服务）。
            </div>
          ) : (
            <div className={styles.list}>
              {mcpServers.map((server) => {
                const count = toolCountByServer.get(server.id) ?? 0
                return (
                  <label
                    key={server.id}
                    className={clsx(
                      styles.item,
                      (!mcpEnabled || !server.enabled) && styles.disabled
                    )}
                  >
                    <div className={styles.itemText}>
                      <div className={styles.itemTitle}>
                        <strong>{server.name}</strong>
                        <span>
                          {!mcpEnabled
                            ? '总开关关闭'
                            : !server.enabled
                              ? '已停用'
                              : count > 0
                                ? `${count} 个工具`
                                : '未连接'}
                        </span>
                      </div>
                      <p>{server.url}</p>
                    </div>
                    <span className={styles.reference}>
                      <input
                        type="checkbox"
                        checked={mcpEnabled && server.enabled}
                        disabled={!mcpEnabled}
                        onChange={(event) => {
                          setMcpServers(
                            mcpServers.map((item) =>
                              item.id === server.id
                                ? { ...item, enabled: event.target.checked }
                                : item
                            )
                          )
                          void refreshMcpTools()
                            .catch(() => undefined)
                            .finally(() => setTick((value) => value + 1))
                        }}
                      />
                      启用
                    </span>
                  </label>
                )
              })}
            </div>
          )}
        </Modal>
      ) : null}
    </>
  )
}
