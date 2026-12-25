import { useState } from 'react'
import {
  clearMcpModelForServer,
  setMcpEnabled,
  setMcpModel,
  setMcpServers,
  useSettings,
  type McpServerConfig,
} from '../../services/settings.js'
import { getCachedServerTools, refreshMcpTools, testMcpServer } from '../../services/mcp/client.js'
import {
  listServerModels,
  resolveMcpModelAvailability,
  type McpModelInfo,
} from '../../services/mcp/model.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import styles from './SettingsShared.module.css'

const LOCAL_DESKTOP_MODEL_MCP_URL = 'http://127.0.0.1:18766/mcp'
const LOCAL_DESKTOP_MODEL_SERVER_NAME = '电脑端模型（USB）'

type ModelListState = { loading?: boolean; models?: McpModelInfo[]; error?: string }

/** MCP 外部工具设置：服务器配置、总开关、连接测试与单工具启用（会话内的快捷开关在输入区 MCP 按钮）。 */
export const McpSettings = () => {
  const mcpServers = useSettings((state) => state.mcpServers)
  const mcpEnabled = useSettings((state) => state.mcpEnabled)
  const mcpModel = useSettings((state) => state.mcpModel)
  const [mcpName, setMcpName] = useState('')
  const [mcpUrl, setMcpUrl] = useState('')
  const [mcpToken, setMcpToken] = useState('')
  const [mcpBusy, setMcpBusy] = useState(false)
  const [toolsOpenId, setToolsOpenId] = useState<string | null>(null)
  const [modelLists, setModelLists] = useState<Record<string, ModelListState>>({})
  const [, setTick] = useState(0)

  const loadModels = async (server: McpServerConfig) => {
    setModelLists((prev) => ({ ...prev, [server.id]: { loading: true } }))
    try {
      const models = await listServerModels(server)
      setModelLists((prev) => ({ ...prev, [server.id]: { models } }))
      showToast(`「${server.name}」提供 ${models.length} 个模型`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setModelLists((prev) => ({ ...prev, [server.id]: { error: message } }))
      showToast(message)
    }
  }

  const addDesktopModelServer = async () => {
    const existing = mcpServers.find(
      (item) => item.url.replace(/\/+$/, '') === LOCAL_DESKTOP_MODEL_MCP_URL
    )
    const server: McpServerConfig = existing
      ? { ...existing, enabled: true, ...(mcpToken.trim() ? { token: mcpToken.trim() } : {}) }
      : {
          id: crypto.randomUUID(),
          name: LOCAL_DESKTOP_MODEL_SERVER_NAME,
          url: LOCAL_DESKTOP_MODEL_MCP_URL,
          enabled: true,
          ...(mcpToken.trim() ? { token: mcpToken.trim() } : {}),
        }
    if (existing) {
      setMcpServers(mcpServers.map((item) => (item.id === server.id ? server : item)))
    } else {
      setMcpServers([...mcpServers, server])
    }
    if (!mcpEnabled) {
      setMcpEnabled(true)
    }
    setMcpBusy(true)
    try {
      const models = await listServerModels(server)
      setModelLists((prev) => ({ ...prev, [server.id]: { models } }))
      void refreshMcpTools().catch(() => undefined)
      showToast(
        `已连接电脑端模型：${models.length} 个模型（${models.map((item) => item.name).join('、')}），点选即可设为对话模型`
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setModelLists((prev) => ({ ...prev, [server.id]: { error: message } }))
      showToast(
        `已添加服务器，但读取模型失败：${message}${
          message.includes('401')
            ? '（请先在下方“Authorization Token”栏填入电脑端 MCP 脚本启动日志中的接口令牌，再点添加）'
            : ''
        }`
      )
    } finally {
      setMcpBusy(false)
    }
  }

  const mcpAvailability = mcpModel
    ? resolveMcpModelAvailability(mcpModel, mcpEnabled, mcpServers)
    : null
  const currentMcpServer = mcpAvailability?.server
  const mcpAvailabilityText = !mcpAvailability
    ? ''
    : mcpAvailability.status === 'active'
      ? ' · 可用'
      : mcpAvailability.kind === 'switch-off'
        ? ' · MCP 总开关已关闭（不可用）'
        : ' · 服务器未启用（不可用）'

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
                      clearMcpModelForServer(server.id)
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
            <h3>对话模型（MCP）</h3>
            <p>
              从 MCP 服务器读取模型（需提供 list_models 与 chat
              工具）。选中后，聊天由该服务器的模型直接回复； 关闭 MCP
              总开关或停用对应服务器后即无法调用，不会悄悄回退到普通模型。
            </p>
          </div>
        </div>
        {mcpModel ? (
          <div className={styles.file}>
            <div>
              <strong>当前对话模型：{mcpModel.modelName}</strong>
              <span>
                来源：{currentMcpServer?.name ?? '已删除的服务器'}
                {mcpAvailabilityText}
              </span>
            </div>
            <Button
              variant="outlined"
              size="s"
              onClick={() => {
                setMcpModel(null)
                showToast('已切回普通文本模型')
              }}
            >
              切回普通模型
            </Button>
          </div>
        ) : (
          <div className={styles.empty}>
            当前使用「API 设置」里的普通文本模型；读取并点选下面的 MCP 模型即可切换。
          </div>
        )}
        {mcpServers.map((server) => {
          const entry = modelLists[server.id]
          return (
            <div key={`mcp-model-${server.id}`}>
              <div className={styles.file}>
                <div>
                  <strong>{server.name}</strong>
                  <span>{server.url}</span>
                </div>
                <Button
                  variant="outlined"
                  size="s"
                  disabled={mcpBusy}
                  onClick={() => void loadModels(server)}
                >
                  {entry?.loading ? '读取中…' : '读取模型'}
                </Button>
              </div>
              {!mcpEnabled ? (
                <div className={styles.empty}>MCP 总开关已关闭：打开后才能读取并调用模型。</div>
              ) : null}
              {entry?.error ? <div className={styles.empty}>读取失败：{entry.error}</div> : null}
              {entry?.models && entry.models.length > 0 ? (
                <div className={styles.block}>
                  {entry.models.map((model) => {
                    const selected =
                      mcpModel?.serverId === server.id && mcpModel?.modelId === model.id
                    return (
                      <label className={styles.switch} key={model.id}>
                        <input
                          type="radio"
                          name="mcp-chat-model"
                          checked={selected}
                          onChange={() => {
                            setMcpModel({
                              serverId: server.id,
                              modelId: model.id,
                              modelName: model.name,
                            })
                            showToast(`已切换对话模型：${model.name}`)
                          }}
                        />
                        <span>
                          <strong>{model.name}</strong>
                          {model.id !== model.name ? `（${model.id}）` : ''}
                          {model.description
                            ? ` — ${model.description.replace(/\s+/g, ' ').slice(0, 90)}`
                            : ''}
                        </span>
                      </label>
                    )
                  })}
                </div>
              ) : null}
            </div>
          )
        })}
        <div>
          <Button
            variant="outlined"
            size="s"
            disabled={mcpBusy}
            onClick={() => void addDesktopModelServer()}
          >
            添加本机电脑端模型服务器（USB）
          </Button>
        </div>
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
