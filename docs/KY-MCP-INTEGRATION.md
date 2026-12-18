# KY 接入 VC MCP 改造指令

把 KY 与 VC-assistant 之间的连接从「Intent + 文件导出包 + 收件箱 HTTP」切换到 MCP（Model Context Protocol，Streamable HTTP）。VC 侧已实现并真机验证；KY 侧按本文实现 MCP 客户端即可，旧通道在 KY 切换完成后再删除。

## 连接信息

- 端点：`http://127.0.0.1:18343/mcp`（仅回环，同设备其它进程可达；无 token 鉴权，与现有 `/v1/chat/completions`、`/ky/inbox` 同级信任；服务端会校验回环 Host、拒绝非白名单 Origin，并要求 POST 使用 `application/json`）
- 传输：Streamable HTTP，无状态。每次请求一个 JSON-RPC 2.0 POST；响应可为普通 JSON 或 SSE（KY 客户端两种都要能解析；VC 服务端返回普通 JSON）
- 协议版本：`2025-03-26`（initialize 时回显客户端请求版本）
- 会话：服务端无状态，不下发 `Mcp-Session-Id`；客户端发不发会话头都可以
- 头部：POST 必须使用 `Content-Type: application/json; charset=utf-8`（可省略 charset，服务端按 UTF-8 解码；`text/plain` 等非 JSON 类型会被拒绝），`Accept: application/json, text/event-stream`；跨域请求只放行回环来源（`localhost` / `127.0.0.1` / `::1` 的任意端口，排除预览端口 18346）并回显该 Origin，非白名单 Origin 直接返回 403；Host 头必须是回环地址；无 Origin 的原生客户端不受影响。收件箱文件下载链接为一次性链接，30 分钟过期，清空收件箱会同步失效。

## 握手流程（KY 客户端必须按序）

1. `initialize`，params：`{protocolVersion, capabilities:{}, clientInfo:{name:"ky", version}}` → 读 `result.serverInfo`
2. `notifications/initialized`（无 id）
3. `tools/list`（支持 `cursor` 分页字段，当前无分页）
4. `tools/call`，params：`{name, arguments}`

通知类方法（无 id）服务端返回 HTTP 202 空体；未知方法返回 JSON-RPC 错误码 `-32601`。

## 工具清单（VC 服务端提供）

| 工具 | 参数 | 语义 |
|---|---|---|
| `ky_import_bundle` | `json`（必填，string） | KY 连接器 bundle 或单模块导出 JSON 原文。服务端仅入队并立即确认；VC 在下次打开/切前台（或前台时定时排空）时完成导入（闪卡+学习资料）。进程被杀时队列丢失，KY 重试即可 |
| `ky_quote` | `markdown`（必填）、`title`、`fullText`、`conversationId` | 把选中内容引用填进 VC 对应会话输入框；会话不存在时退化为新对话并附全文。待处理槽单份，后到覆盖先到，KY 应串行发送 |
| `inbox_push` | `title`、`content`；`type` 可选（默认 note） | 写入 KY 收件箱（VC 生成内容投递到 KY 的通道） |
| （收件箱文件条目，无独立工具） | `inbox_list` 返回项中 `type:"file"`，`content` 为下载 URL，另有 `ext`、`size` | VC 投递 PDF/EPUB/HTML 时用：条目里的 URL 是回环一次性链接（30 分钟过期），KY 拉取收件箱时对 file 条目按 `content` 的 URL 下载文件并用对应阅读器打开，落盘后连同条目一起清理 |
| `inbox_list` | 无 | 返回收件箱 JSON（含 items 数组） |
| `inbox_clear` | 无 | 清空收件箱 |

`tools/call` 结果格式：`{content:[{type:"text",text:"..."}]}`；工具级错误用 `isError:true` + text 说明，不要用 JSON-RPC error（协议错误才用 error）。

## 旧通道映射（KY 侧改造对照）

| 旧通道 | 新通道 |
|---|---|
| 「导出给 VC」文件 / 分享 JSON | `ky_import_bundle(json=全文)` |
| 「引用到 AI」Intent | `ky_quote(markdown, title, fullText, conversationId)` |
| 拉取 VC 收件箱 `/ky/inbox` GET/DELETE | `inbox_list` / `inbox_clear` 工具 |
| VC→KY 发 PDF/EPUB/HTML 文件 | 收件箱 file 条目（content=一次性下载 URL），KY 按 URL 拉取落盘打开 |
| 模型代理 `/v1/chat/completions` | 保留不动（OpenAI 兼容接口，不是 MCP） |

## 验收清单（KY 改造完成后逐条验）

1. initialize → serverInfo.name == `vc-assistant`
2. tools/list → 上表 5 个工具齐全，`ky_import_bundle` 的 inputSchema.required 含 `json`
3. 调 `ky_import_bundle` 发一个最小 vocab 包 → 切回 VC 前台后闪卡库出现对应词条
4. 调 `ky_quote` → VC 打开对应会话且输入框预填引用文字（不自动发送）
5. 调 `inbox_push` 后 `inbox_list` 能读回条目，`inbox_clear` 后列表为空
6. 断开重连（重启 KY 进程）后握手可重新完成（服务端无状态）

## 注意事项

- 服务端在 VC 进程存活期间可用；VC 未启动时连接被拒绝，客户端应提示先打开 VC，而不是无限重试。
- `ky_import_bundle` 的 json 可能达 MB 级；服务端已按 NanoHTTPD 收 body，客户端不要分片发送、一次 POST 完成。
- 旧 Intent/文件通道在 KY 新版本全量切换前不要删 VC 侧——VC 侧的 `KyShare`/`KyQuote` 插件与 bundle 解析在 KY 切换完成后统一删除。
