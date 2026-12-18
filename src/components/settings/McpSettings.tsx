import { useState } from 'react'
import {
  setMcpEnabled,
  setMcpServers,
  useSettings,
  type McpServerConfig,
} from '../../services/settings.js'
import { getCachedServerTools, refreshMcpTools, testMcpServer } from '../../services/mcp/client.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import styles from './SettingsShared.module.css'

/** MCP 外部工具设置：服务器配置、总开关、连接测试与单工具启用（会话内的快捷开关在输入区 MCP 按钮）。 */
export const McpSettings = () => {
  const mcpServers = useSettings((state) => state.mcpServers)
  const mcpEnabled = useSettings((state) => state.mcpEnabled)
  const [mcpName, setMcpName] = useState('')
  const [mcpUrl, setMcpUrl] = useState('')
  const [mcpToken, setMcpToken] = useState('')
  const [mcpBusy, setMcpBusy] = useState(false)
  const [toolsOpenId, setToolsOpenId] = useState<string | null>(null)
  const [, setTick] = useState(0)

  const toggleTool = (server: McpServerConfig, toolName: string) => {
    const disabled = new Set(server.disabledTools ?? [])
    if (disabled.has(toolName)) {
      disabled.delete(toolName)
    } else {
      disabled.add(toolName)
    }
    const next = [...disabled]
    setMcpServers(
      mcpServers.map((item) =>
        item.id === server.id ? { ...item, disabledTools: next.length ? next : undefined } : item
      )
    )
  }

  const openTools = async (server: McpServerConfig) => {
    if (toolsOpenId === server.id) {
      setToolsOpenId(null)
      return
    }
    setToolsOpenId(server.id)
    if (getCachedServerTools(server.id).length === 0) {
      setMcpBusy(true)
      try {
        await testMcpServer(server)
      } catch (error) {
        showToast(error instanceof Error ? error.message : String(error))
      } finally {
        setMcpBusy(false)
        setTick((value) => value + 1)
      }
    }
  }

  return (
    <section className={styles.card} aria-labelledby="mcp-settings-title">
      <header className={styles.header}>
        <div>
          <h2 id="mcp-settings-title">MCP 外部工具</h2>
          <p>连接兼容 MCP（Streamable HTTP）的工具服务器，其工具会出现在 AI 的工具清单里。</p>
        </div>
        <label className={styles.switch}>
          <input
            type="checkbox"
            checked={mcpEnabled}
            onChange={(event) => {
              setMcpEnabled(event.target.checked)
              if (event.target.checked) {
                void refreshMcpTools().catch(() => undefined)
              }
            }}
          />
          总开关
        </label>
      </header>

      <div className={styles.notice}>
        标注为非只读的工具每次调用都会先请你确认。Android 端走原生通道，回环地址与 https
        可达，局域网明文 http 可能被系统拦截。
      </div>

      {!mcpEnabled ? (
        <div className={styles.empty}>
          MCP 已关闭：不连接服务器、不向对话注入 MCP 工具定义（节省每轮上下文）。
        </div>
      ) : null}

      <div className={styles.block}>
        <div className={styles.blockHeading}>
          <div>
            <h3>服务器</h3>
            <p>启用的服务器工具会自动进入 AI 的可用工具清单。</p>
          </div>
        </div>
        {mcpServers.length === 0 ? (
          <div className={styles.empty}>尚未添加 MCP 服务器。</div>
        ) : (
          mcpServers.map((server) => {
            const serverTools = getCachedServerTools(server.id)
            const disabledCount = server.disabledTools?.length ?? 0
            return (
              <div key={server.id}>
                <div className={styles.file}>
                  <div>
                    <strong>{server.name}</strong>
                    <span>
                      {server.url}
                      {serverTools.length > 0
                        ? ` · ${serverTools.length - disabledCount}/${serverTools.length} 个工具启用`
                        : ''}
                    </span>
                  </div>
                  <label className={styles.switch}>
                    <input
                      type="checkbox"
                      checked={server.enabled}
                      onChange={(event) => {
                        setMcpServers(
                          mcpServers.map((item) =>
                            item.id === server.id
                              ? { ...item, enabled: event.target.checked }
                              : item
                          )
                        )
                        void refreshMcpTools().catch(() => undefined)
                      }}
                    />
                    启用
                  </label>
                  <Button
                    variant="outlined"
                    size="s"
                    disabled={mcpBusy}
                    onClick={() => void openTools(server)}
                  >
                    {toolsOpenId === server.id ? '收起工具' : '工具'}
                  </Button>
                  <Button
                    variant="outlined"
                    size="s"
                    disabled={mcpBusy}
                    onClick={async () => {
                      setMcpBusy(true)
                      try {
                        const count = await testMcpServer(server)
                        showToast(`「${server.name}」连接成功，发现 ${count} 个工具`)
                      } catch (error) {
                        showToast(error instanceof Error ? error.message : String(error))
                      } finally {
                        setMcpBusy(false)
                        setTick((value) => value + 1)
                      }
                    }}
                  >
                    测试
                  </Button>
                  <Button
                    variant="outlined"
                    size="s"
                    onClick={() => {
                      setMcpServers(mcpServers.filter((item) => item.id !== server.id))
                      showToast(`已移除 MCP 服务器「${server.name}」`)
                    }}
                  >
                    删除
                  </Button>
                </div>
                {toolsOpenId === server.id ? (
                  serverTools.length === 0 ? (
                    <div className={styles.empty}>
                      尚未取得工具列表：请检查服务器是否启用并点「测试」连接。
                    </div>
                  ) : (
                    <div className={styles.block}>
                      {serverTools.map((ref) => {
                        const enabled = !(server.disabledTools ?? []).includes(ref.tool.name)
                        return (
                          <label className={styles.switch} key={ref.agentName}>
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={() => toggleTool(server, ref.tool.name)}
                            />
                            <span>
                              <strong>{ref.tool.name}</strong>
                              {ref.tool.description
                                ? ` — ${ref.tool.description.replace(/\s+/g, ' ').slice(0, 90)}`
                                : ''}
                            </span>
                          </label>
                        )
                      })}
                    </div>
                  )
                ) : null}
              </div>
            )
          })
        )}
      </div>

      <div className={styles.block}>
        <div className={styles.blockHeading}>
          <div>
            <h3>添加服务器</h3>
            <p>填名称与端点地址；需要鉴权的远程服务器再填 Token。</p>
          </div>
        </div>
        <input
          className={styles.textInput}
          value={mcpName}
          placeholder="服务器名称（如 ky）"
          onChange={(event) => setMcpName(event.target.value)}
        />
        <input
          className={styles.textInput}
          value={mcpUrl}
          placeholder="端点地址（如 http://127.0.0.1:8080/mcp）"
          onChange={(event) => setMcpUrl(event.target.value)}
        />
        <input
          className={styles.textInput}
          value={mcpToken}
          placeholder="Authorization Token（可选，如 GitHub PAT）"
          onChange={(event) => setMcpToken(event.target.value)}
        />
        <div>
          <Button
            variant="outlined"
            size="s"
            disabled={mcpBusy || !mcpName.trim() || !mcpUrl.trim()}
            onClick={async () => {
              const name = mcpName.trim()
              const url = mcpUrl.trim()
              if (!/^https?:\/\//i.test(url)) {
                showToast('端点地址必须以 http:// 或 https:// 开头')
                return
              }
              const server: McpServerConfig = {
                id: crypto.randomUUID(),
                name,
                url,
                enabled: true,
                ...(mcpToken.trim() ? { token: mcpToken.trim() } : {}),
              }
              setMcpServers([...mcpServers, server])
              setMcpName('')
              setMcpUrl('')
              setMcpToken('')
              setMcpBusy(true)
              try {
                const count = await testMcpServer(server)
                showToast(`已添加「${name}」，发现 ${count} 个工具`)
              } catch (error) {
                showToast(
                  `已添加「${name}」，但连接失败：${error instanceof Error ? error.message : String(error)}`
                )
              } finally {
                setMcpBusy(false)
              }
            }}
          >
            添加服务器
          </Button>
        </div>
      </div>
    </section>
  )
}
