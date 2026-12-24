# vc-assistant 全面演进计划书与工程设计总纲

> **定位**：面向个人**考研备考、学术论文写作、日常学习生活管理、以及小软件/小项目原型开发**的跨端 AI 工作台（React 18 + Rspack + Zustand + Capacitor 8 + Android 原生插件）。
> **对标参考**：[Operit 2](https://github.com/AAswordman/Operit2)（Rust Core + Flutter + CoreNode/Space 跨设备架构）与 Operit 1（Android 高权限 Agent 基座）。
> **文档作用**：本文档既是 12 周分期路线图，也是前后端架构、UI/UX 设计、原生桥接契约、安全红线与 AI 协作开发的统一指导手册。

---

## 一、产品定位与战略边界（对标 Operit 2 的“三学三不学”）

`vc-assistant` 的目标不是做一个面向公众拼 Star 的大而全通用操作系统级 Agent，而是把你现有的 30 个 Android 原生插件与学习/写作/预览套件拧成**高频、稳定、低摩擦的个人旗舰工作台**。

| 维度 | 坚决吸收 Operit 2 的精华 | 坚决不盲目照搬的包袱 |
| :--- | :--- | :--- |
| **核心架构** | 任务检查点持久化、一键全量快照备份恢复、**手机发起 + 电脑执行重活**的跨设备协同理念 | 不推倒重写为 Rust + Flutter，完整保留现有 React 18 + Capacitor 8 + 30 个 Java 插件资产 |
| **安全与权限** | 清晰的三档能力模式（只读 / 工作区 / 全权限）+ 单工具策略（自动 / 询问 / 禁止） | 不做复杂的多节点 P2P 路由、不暴露公网监听服务 |
| **扩展与执行** | 记忆分空间 + 语义混合检索、全局悬浮窗快捷唤起、电脑伴侣端跑真实终端与本地 stdio MCP | 不在手机里硬塞 Ubuntu 24.04 PRoot 镜像，不自建插件市场与 Wasm UI DSL |

---

## 二、现状全盘体检：必须优先排除的 6 颗代码暗雷

在开发任何新功能前，以下已定位的问题会直接影响启动速度、交互观感与数据安全：

1. **首屏包体暗雷**：`src/services/skills/builtinKaoyan.ts`（约 1.18 MB）直接打入主 JS 包，Android WebView 冷启动时强制同步解析，拖慢所有场景首屏速度。
2. **浏览器登录态误杀（P0 Bug）**：`src/services/web/browserPane.ts`（L222–237）在用户取消勾选“记住本站登录”并点击“登录完成，继续”时，**立即**调用 `clearSiteCookies` 并清空 `localStorage`，导致 AI 下一步 `browser_snapshot` 还没跑就把用户踢下线。
3. **Android 原生 WebView 物理遮挡所有弹窗（P0 Bug）**：`BrowserPanePlugin.java`（L88–89、L318）将原生浏览器 `FrameLayout` 置于 Capacitor WebView 之上；而 `Modal.tsx`（含 `AskUserDialog`、`SideChatPanel`、`ProjectDialog`、`WorkspacePreviewDialog`）、`MobileSider`、`SearchPanel` 打开时未通知隐藏原生浮层，AI 提问或请求确认时弹窗会被死死挡住。
4. **原生浮层状态失步与定位漂移（P0 Bug）**：
   - `BrowserPane.tsx`（L185）挂载时无条件调用 `revealBrowserPane()`，未校验 `ui.open`、`ui.collapsed` 和 `ownerSessionId`，从设置页返回聊天页会把已收起的浏览器强行弹回屏幕。
   - `ResizeObserver` 仅监听尺寸变化，监听不到左侧边栏折叠或顶部横幅引起的纯位移（`left/top` 变化）；`navigateBrowserPane` 丢弃了 `waitForBrowserPaneBounds()` 返回值；`closeBrowserPane` 未清空 `lastBounds`；`showInternal()` 无条件 `webView.requestFocus()` 抢走聊天输入框焦点。
5. **状态与存储脆弱**：`src/services/agent/agent.ts`（L82）的 `agentCheckpoints` 仅存内存 `Map`，切后台被杀进程即丢进度；IndexedDB / `localStorage` 缺乏全量快照导出与恢复机制。
6. **多处耦合与视觉债务**：
   - `webSearch.ts` 硬编码绑定 DeepSeek `deepseek-flash` 单一 Key；`SearchPanel` 与 `BrowserPane` 不互斥且搜索卡片无法直开侧栏；非 Android 端未在 `toolCatalog.ts` 过滤 `browser_*` 工具。
   - `BrowserPane.module.css` 混用新暖色语义变量与旧版 `--dsw-alias-*` 遗留变量；浏览器底部常驻两行含 `@eN`/`Cookie` 的工程说明；`SessionView.tsx` 桌面端顶栏堆砌 7 个平级控件。

---

## 三、四大核心场景端到端闭环蓝图

### 1. 考研备考闭环（打通现有 KY 套件）
- **核心链路**：`拍照/读讲义` → `OcrPlugin / 视觉识图（规范 LaTeX）` → `错题归因与知识点拆解` → `写入 studyNotes + 自动生成 1–2 张 flashcards` → `FSRS 间隔重复复习` → `与 KY 学习台（ky-next）双向增量同步`。
- **关键升级**：
  - 将 `src/services/flashcards/scheduler.ts` 升级为轻量 **FSRS 调度算法**（重来 / 困难 / 良好 / 简单四档），首页顶部给出“今日待复习闪卡”轻入口。
  - 在 `planner` 增加考研倒计时、科目配比与睡前 3 分钟 AI 自动复盘（动态顺延未完任务，避免计划崩盘）。
  - 升级 `kyTools.ts`：基于本机回环接口与 KY 学习台做双向增量去重同步，替代手工 JSON 导入导出。

### 2. 论文写作与科研文献闭环（防幻觉 + 证据链）
- **核心链路**：`多源学术/网页检索` → `PDF/网页精读建库` → `大纲与论证推演` → `带可点击证据编号的正文起草` → `规范 Word (.docx) / LaTeX (.tex) / Markdown 导出`。
- **关键升级**：
  - 在 `projects` 中为论文项目增加**结构化文献表**（标题、作者、年份、DOI/URL、研究方法、核心结论、局限性、本地路径）。
  - 接入免费公开学术数据源（OpenAlex / Semantic Scholar / Crossref / arXiv），确保模型拿到真实元信息与 DOI，杜绝编造参考文献。
  - 扩展 `expertMode.ts`：正文论断强制绑定 `[来源编号]`，点击编号可在侧边栏直接定位原文段落。
  - 增强 `documents/generate.ts`：内置标准中英文学术论文 Word 样式（多级标题、三线表、图注表注、参考文献对齐）与干净 `.tex` 模板。

### 3. 小软件 / 小项目开发闭环（手机构思 + 电脑干重活）
- **核心链路**：`手机/平板构思与轻量原型`（工作区 + `WorkspacePreviewServer` + `BrowserPane` PixelCopy/Console/Eval 视觉自检）⇄ `轻量桌面伴侣 Daemon（vc-companion）`（电脑端真实文件读写 + 终端构建/Python/LaTeX + 本地 stdio MCP 桥接）。
- **关键升级**：
  - 手机端继续打磨纯前端/可视化原型（HTML/Canvas/Three.js）的“生成 → 预览 → 报错自检 → 视觉验收”闭环。
  - 重型任务（Node 构建、Python 跑实验、LaTeX 编译、Git 提交、Blender 脚本、`uvx`/`npx` 本地 MCP）统一交给电脑端 `vc-companion` 执行，结果流式回传手机。

### 4. 日常学习生活管家闭环
- **核心链路**：`全局悬浮球 / 系统分享随手摘录` → `自动分流（学习笔记 / 闪卡 / 论文素材 / 待办）` → `早晚双定时工作流推送`。
- **关键升级**：
  - 基于 `AgentAccessibilityService` 悬浮层扩展边缘可收起悬浮球（语音速记 / 圈屏搜题 / 一键收藏当前页）。
  - 强化 `ShareIntentPlugin` 接收菜单，支持一步选择目标归宿。
  - 基于 `TaskSchedulerPlugin` 跑早间简报（待复习闪卡 + 今日计划 + RSS 精选）与晚间复盘。

---

## 四、前端架构与 UI/UX 设计指导规范

> 以下规范作为后续所有前端改动的硬性准绳，防止界面再次滑向“工程调试风”或“样式割裂”。

### 1. 设计系统与视觉铁律
- **单一语义 Token 体系**：彻底清理全项目残留的 `--dsw-alias-*` 变量，所有新旧组件统一使用语义化变量：
  - 表面层级：`--bg-app`（底板）、`--bg-surface`（主内容区）、`--bg-elevated`（卡片/浮层）、`--bg-subtle`（次级底色/胶囊）。
  - 边界与阴影：`--border-hairline`（1px 细分割）、`--border-strong`（聚焦/激活）、`--shadow-float`（浮层阴影）。
  - 文本与状态：`--text-primary`、`--text-secondary`、`--text-muted`、`--accent`、`--status-success`、`--status-warn`、`--status-danger`。
- **零工程术语暴露原则**：日常界面（顶栏、底栏、占位提示、按钮）严禁出现 `@eN`、`Cookie`、`read_url`、`卸载`、`WebView` 等内部实现词；技术细节仅允许出现在“设置 → 开发者/高级诊断”中。
- **顶栏信息减负原则**：`SessionView.tsx` 桌面端顶栏右侧最多保留 **3–4 个高频主控项**（模型选择、侧边工作区/浏览器切换、语音通话、更多配置菜单），将朗读开关、Skill 列表、MCP 状态等低频项收纳进轻量 Popover。

### 2. 响应式布局与右侧栏互斥矩阵

| 视口宽度 | 左侧 `Sider` | 主对话区 | 右侧栏（`BrowserPane` / `SearchPanel`） | 交互规则 |
| :--- | :--- | :--- | :--- | :--- |
| **桌面/横屏平板（`>= 1024px`）** | 可折叠（260px / 56px） | 自适应剩余宽度（`min-width: 380px`） | **严格互斥**，默认 `460px`，左边缘提供 `4px` 可拖拽 `resizer`（范围 `340px–60vw`，持久化到 `localStorage`） | 打开搜索结果自动收起浏览器，反之亦然；绝不同时并排压扁对话区 |
| **竖屏平板（`768px–1023px`）** | 抽屉覆层 | 占满主屏 | 浮层侧抽屉（`width: 65vw`）或底部抽屉 | 打开时背景轻遮罩；AI 操作时顶部保留迷你进度条 |
| **手机窄屏（`< 768px`）** | `MobileSider` 抽屉 | 占满主屏 | 浏览器占满主视口但**顶部常驻 32px 迷你 AI 状态条**（显示当前步骤 + “返回对话”）；收起态停靠右下角/顶栏圆角胶囊 | 不再用悬浮在屏幕正中右侧（`top: 45%`）的竖排遮挡条 |

### 3. 侧边栏浏览器（`BrowserPane`）重构设计稿
将现有的三层结构（52px 标题栏 + 44px 地址栏 + 两行底部说明条）压缩为**单行紧凑胶囊顶栏 + 纯净网页视口**：
- **顶部工具栏（固定高度 44px）**：
  - 左区：后退 `‹`、前进 `›`、刷新/停止 `↻`（轻量图标按钮，无边框）。
  - 中区：一体化地址胶囊（失焦显示站点 Favicon/标题或精简域名；点击聚焦展开完整 URL 编辑与回车跳转；地址栏底部紧贴 **2px 高的平滑加载进度条**，取消挤压输入框的“加载中…”文字）。
  - 右区：AI 忙碌态呼吸点/轻胶囊（仅 AI 操作时出现）、更多菜单（复制链接 / 外部浏览器打开 / 清除本站登录态）、收起、关闭。
- **多标签轻支持（Phase 2/3 可选增强）**：当打开 `>= 2` 个页面时才在顶栏下方展开 28px 轻标签条（上限 5 个 Tab），单页时不占垂直空间。
- **登录横幅**：仅在 `browser_login` 挂起时滑出，文案自然清晰（例如：“请在此页面完成登录，完成后点击继续。若取消勾选‘保持登录’，关闭浏览器时会自动清除本次登录痕迹。”）。
- **非 Android 端降级策略**：Web 预览环境下直接隐藏 `BrowserPaneToggle` 按钮，并在 `toolCatalog.ts` 中通过 `isBrowserPaneAvailable()` 屏蔽 `browser_*` 工具，不让用户点出“大号残疾面板”。

### 4. 前端性能与渲染治理
- **大资产拆包**：将 `builtinKaoyan.ts`（1.18 MB）改为独立静态 JSON/分段文件，通过动态 `import()` 或 `fetch` 在首次启用考研技能时按需加载。
- **状态订阅细粒度化**：Zustand Store 读取统一使用原子 selector，避免在 `App.tsx` 或 `MessageList.tsx` 中解构整个 store 导致流式输出时整棵 DOM 树高频重渲染。
- **重型渲染按需加载**：代码高亮、LaTeX 公式（KaTeX）、PDF/EPUB 解析、文档导出库（docx/xlsx/pptx）统一走动态 `import()`，保持首屏 bundle 轻快。

---

## 五、后端、Android 原生与跨端协同架构指导

### 1. 原生浮层遮挡调度器（`src/services/web/nativeOverlayManager.ts`）
彻底根治 Android 原生 `WebView` 盖住 React 弹窗的问题，建立统一的引用计数遮挡锁：

```ts
// 设计契约：任何覆盖主界面的 React 浮层（Modal / MobileSider / SearchPanel / ActionSheet）
// 挂载时调用 acquireOverlayPause(id)，卸载时调用 releaseOverlayPause(id)。
const activePauses = new Set<string>()

export const acquireOverlayPause = (id: string) => {
  const wasEmpty = activePauses.size === 0
  activePauses.add(id)
  if (wasEmpty) {
    void hideBrowserPane()
  }
}

export const releaseOverlayPause = (id: string) => {
  activePauses.delete(id)
  if (activePauses.size === 0) {
    void revealBrowserPaneIfVisible() // 严格校验 ui.open && !ui.collapsed && 归属当前会话
  }
}
```

- 在 `src/components/base/Modal.tsx` 的 `useEffect` 中统一接入，一处改动自动保护 `AskUserDialog`、`SideChatPanel`、`ProjectDialog`、`WorkspacePreviewDialog` 等所有弹窗。
- 在 `BrowserPane.tsx` 中同步监听父布局变化（左侧 `Sider` 折叠态、顶部横幅显隐、窗口 resize）并用 `requestAnimationFrame` 合帧更新 `setBounds`。

### 2. `BrowserPanePlugin.java` 与 `browserPane.ts` 修复清单
- **延迟清 Cookie**：`browserPane.ts` 维护 `ephemeralCookieUrls: Set<string>`；用户取消“记住登录”点继续时仅记录该 URL，**不立即清理**，直到 `closeBrowserPane()`（或用户手动点“清除本站登录态”）时再统一调用 `clearSiteCookies`。
- **坐标同步闭环**：`closeBrowserPane()` 必须重置 `lastBounds = null`；`navigateBrowserPane()` 将 `waitForBrowserPaneBounds()` 获得的坐标一并传给原生 `navigate`，原生端同步调用 `applyBounds`。
- **禁止抢焦点**：删除 `BrowserPanePlugin.java` L319 `showInternal()` 中的 `webView.requestFocus()`，仅在用户真实触摸 WebView 时才获取焦点。
- **条件恢复**：`revealBrowserPane()` 必须先检查 `ui.open && !ui.collapsed && activePauses.size === 0 && (!ui.ownerSessionId || ui.ownerSessionId === activeSessionId)`。

### 3. 三档统一权限与能力模型
将 `settings.ts` 中零散的十几个布尔开关收敛为清晰的两层决策（参考 Operit 2）：
1. **全局能力档位（`capabilityProfile`）**：
   - `readonly`（只读学习）：仅允许搜索、读网页、读工作区/挂载文件、检索记忆与笔记、生成闪卡；禁止任何写入、删除、Shell 与设备自动化。
   - `workspace`（工作区创作，默认）：在 `readonly` 基础上开放应用内工作区读写、文档生成、侧边栏浏览器与本地预览；写入/删除走 Diff 确认。
   - `full`（全权限协作）：开放手机文件管理、无障碍 UI 自动化、Shizuku 白名单命令与电脑伴侣端执行。
2. **单工具覆盖策略（`toolPolicyOverrides`）**：每个敏感工具支持 `auto`（自动放行）/ `ask`（每次确认）/ `deny`（硬禁止），且原生层安全红线（资金动作拦截、Shizuku 二进制白名单、`LocalAiServer` 回环校验）**永远不可被前端配置绕过**。

### 4. 数据持久化、检查点与全量快照备份
- **Agent 检查点落盘**：在 IndexedDB 中新增 `agent_checkpoints` 表，存储 `{ sessionId, messageId, messages, nextIndex, updatedAt }`（自动清理超过 7 天的过期记录）。App 重启进入对应会话时，若存在未完成检查点，在输入框上方展示“恢复上次中断任务”横条。
- **全量快照格式（`vc-backup-v1.json`）**：
  - 结构：`{ schemaVersion: 1, exportedAt, appVersion, payload: { settingsWithoutSecrets, projects, sessions, memories, flashcards, planner, customSkills } }`。
  - 默认剥离 API Key 与 Token（勾选“包含密钥”时要求输入口令并用 Web Crypto AES-GCM 加密）。
  - 恢复前强制做 Schema 校验与本地自动预备份，防止坏文件覆盖现存数据。

### 5. 记忆系统升级架构（分空间 + 混合检索）
- **数据结构扩展**：给 `MemoryEntry` 增加 `spaceId: string`（`'global'` 或对应 `projectId`）与可选 `embedding?: number[]`（以及 `embeddingModel?: string`）。
- **检索管线**：
  1. **空间过滤**：当前会话若绑定了项目（如“考研”或“毕业论文”），优先召回 `spaceId === projectId` 与 `spaceId === 'global'` 的高优先级记忆，隔离其他无关项目记忆。
  2. **混合打分**：`finalScore = 0.6 * cosineSim(queryEmb, itemEmb) + 0.3 * bm25KeywordScore + 0.1 * recencyBoost`（未配置 Embedding 时自动降级为 `0.85 * bm25KeywordScore + 0.15 * recencyBoost`）。
  3. **保留硬安全过滤**：继续强制经过 `isSensitiveMemoryText` 拦截凭据与敏感证件。

### 6. 多源联网搜索路由（`src/services/api/searchRouter.ts`）
统一定义 `SearchProvider` 接口：`search(query, options) => Promise<{ summary?: string; results: SearchItem[] }>`。
- **通用源链**：支持按优先级配置 `DeepSeek Search` → `Tavily` → `Brave` → `SearXNG` → `内置浏览器搜索抓取兜底`。
- **学术专链（论文场景自动优先）**：封装 `OpenAlex` + `Semantic Scholar` + `Crossref` + `arXiv` 免 Key/低门槛接口，返回规范化 `title / authors / year / venue / doi / abstract / url`，写入统一 `Source` 卡片与引用编号。

### 7. 轻量桌面伴侣端（`vc-companion`）协议设计
放在仓库同级或 `companion/` 子目录，用 Node.js（TypeScript）实现，零侵入复用现有前端：
- **网络与鉴权**：默认仅监听局域网或 Tailscale IP，强随机 Bearer Token（首次启动生成配对二维码供手机扫码绑定），所有写/删/执行请求强制校验工作区根目录白名单（只允许访问用户明确注册的项目文件夹，如 `Desktop/小东西`、`Desktop/论文`）。
- **核心端点**：
  - `GET /v1/health`：返回主机名、系统、已注册项目列表、可用工具（`node`/`python`/`git`/`pdflatex`）。
  - `POST /v1/fs/list | read | diff-write`：文件浏览、读取与带 Diff 确认的写入。
  - `POST /v1/exec/stream`（SSE）：在指定项目目录下执行受控命令，实时流式输出 stdout/stderr，支持 `POST /v1/exec/cancel` 中断。
  - `POST /v1/mcp/:serverId`：将电脑本地运行的 stdio MCP（`uvx`/`npx`）桥接为 Streamable HTTP，手机端 `src/services/mcp/client.ts` 直接接入无需重写协议。

---

## 六、五阶段分期实施路线图（共 12 周）

按考研/论文期间每周投入 **4–6 小时** 的节奏编排，每阶段结束均产出可日常使用的稳定版本：

### Phase 1：止血与固本（第 1–2 周）
- **核心任务**：
  1. 修复 `browserPane.ts` 中 `clearSiteCookies` 提前清理 Bug，改为关闭时清理。
  2. 实现 `nativeOverlayManager.ts` 并在 `Modal.tsx`、`MobileSider`、`SearchPanel` 接入，彻底消除原生 WebView 遮挡。
  3. 修复 `revealBrowserPane` 条件判断、`navigateBrowserPane` bounds 同步、`closeBrowserPane` 清空 `lastBounds`、移除 `showInternal()` 抢焦点、`syncBounds()` 父布局监听。
  4. `toolCatalog.ts` 加入 `isBrowserPaneAvailable()` 过滤；Web 端隐藏无效浏览器入口。
  5. 拆离 `builtinKaoyan.ts`（1.18 MB）为按需懒加载资产。
  6. 实现 `agentCheckpoints` IndexedDB 落盘与 `vc-backup-v1.json` 一键导出/恢复。
- **验收标准（DoD）**：真机测试“登录不记住 → AI 继续操作 → 关闭清态”闭环通过；弹窗/抽屉打开时原生 WebView 零遮挡；主 JS bundle 体积减少 ≥ 1 MB；导出备份后清空数据可 100% 恢复。

### Phase 2：前端脱胎换骨与权限收敛（第 3–4 周）
- **核心任务**：
  1. 重构 `BrowserPane.tsx` & `BrowserPane.module.css`：合并为 44px 单行胶囊顶栏 + 2px 顶部进度条 + 去掉底部工程文案 + 桌面端拖拽调宽 + 窄屏顶部 32px 迷你 AI 状态条。
  2. 实现 `BrowserPane` 与 `SearchPanel` 互斥，Android 端 `SourceCard` 支持一键在侧边栏打开。
  3. 全局清查替换 `--dsw-alias-*` 遗留 Token；精简 `SessionView.tsx` 顶栏至 3–4 个主控项。
  4. 上线三档能力模式（`readonly` / `workspace` / `full`）与单工具策略覆盖。
- **验收标准（DoD）**：明暗主题下无样式割裂；手机/平板/桌面三个断点布局无遮挡挤压；权限切换即时生效且不可绕过原生白名单。

### Phase 3：考研与论文两大主战场闭环（第 5–6 周）
- **核心任务**：
  1. 升级 `flashcards/scheduler.ts` 为轻量 FSRS；打通“拍照 OCR 错题 → 考点笔记 → 自动生卡”一键工作流。
  2. 升级 `kyTools.ts` 支持与 KY 学习台增量去重同步；完善 `planner` 考研倒计时与睡前 3 分钟复盘。
  3. 实现 `searchRouter.ts` 多源搜索（含 OpenAlex / Semantic Scholar / Crossref 学术源）。
  4. 升级 `memory.ts` 支持按项目 `spaceId` 隔离 + BM25/Embedding 混合检索。
  5. 增强 `expertMode.ts` 论文证据溯源点击定位与 `documents/generate.ts` 学术 Word/LaTeX 导出模板。
- **验收标准（DoD）**：不填 DeepSeek Key 也能通过备用源/学术源正常检索；用真实论文题目跑通“文献检索 → 建库 → 带真实 DOI 引用写综述 → 导出排版规范 `.docx`”；不同项目记忆不串台。

### Phase 4：小项目开发与电脑伴侣端（第 7–9 周）
- **核心任务**：
  1. 在 `companion/` 构建轻量 Node.js 桌面伴侣服务（Token 配对 + 目录白名单 + 文件 Diff 读写 + SSE 终端流）。
  2. 手机端新增“连接电脑伴侣”设置页（扫码配对 + 健康检查）及对应 Agent 工具（`pc_list_dir` / `pc_read_file` / `pc_write_file` / `pc_run_cmd`）。
  3. 在 `companion/` 增加本地 stdio MCP → Streamable HTTP 桥接器，接入手机端 `mcp/client.ts`。
- **验收标准（DoD）**：手机连上同局域网/Tailscale 电脑后，能远程查看并修改电脑项目文件（经 Diff 确认）、触发 `npm run build` 或 `python` 脚本并实时查看终端输出，且能调用电脑端至少 1 个本地 stdio MCP 服务。

### Phase 5：主动式助手与自动化打磨（第 10–12 周）
- **核心任务**：
  1. 基于 `AgentAccessibilityService` 扩展边缘可收起悬浮球（语音速记 / 圈屏提问 / 收藏当前页）。
  2. 强化 `ShareIntentPlugin` 接收分流卡片（一键存笔记 / 生闪卡 / 入文献库）。
  3. 基于 `TaskSchedulerPlugin` 落地早晚双定时自动化工作流（早间待复习+计划简报 / 晚间复盘）。
  4. 全面真机回归与稳定性压测。
- **验收标准（DoD）**：悬浮球在微信、浏览器、PDF 阅读器中唤起稳定不闪退；定时复盘连续稳定运行 7 天无异常；打稳定 Release APK 冻结日常使用。

---

## 七、工程协作与质量保障规范（含 AI 编程协作指南）

### 1. 给 AI 编程助手的强制协作规则
每次让 AI（Gemini / Claude / OpenCode / Cursor）参与改代码时，遵循以下 5 条约束：
1. **单次只做一个原子子任务**：不要一次让 AI 同时改“前端样式 + Java 原生 + Agent 主循环”，严格按 Phase 里的单项拆分。
2. **禁止引入历史样式债务**：任何新建或修改的 `.module.css` 文件严禁使用 `--dsw-alias-*` 变量。
3. **跨层改动必须同步改契约**：凡是修改 `BrowserPanePlugin.java` 或 `AgentToolsPlugin.java` 的方法签名，必须同一提交更新对应的 TypeScript bridge 类型定义。
4. **改完必跑静态检查与单测**：提交前执行类型检查（`tsc --noEmit`）、Lint（`oxlint`）与 `tests/` 中受影响的单元测试；涉及 Android Java 改动必须确认 Gradle 编译通过。
5. **不降级安全护栏**：严禁为了“图方便”放宽 `ShellAccessPlugin` 二进制白名单、`AgentAccessibilityService` 资金拦截或 `LocalAiServer` 回环校验。

### 2. Android 真机发版前必测 Checklist
- [ ] 打开侧边栏浏览器 → 触发 `AskUserDialog` / `SideChatPanel` / `MobileSider` → 原生 WebView 自动隐藏且关闭后正确恢复。
- [ ] 浏览器内登录并取消勾选“记住登录” → 点击继续 → AI 能正常读取登录后页面 → 关闭浏览器后再次打开已退出登录。
- [ ] 收起浏览器 → 进入设置页 → 返回聊天页 → 原生 WebView 不会自动弹出。
- [ ] 横竖屏旋转 & 折叠左侧栏 → 原生 WebView 坐标紧贴占位区无偏移。
- [ ] 聊天中途切后台 5 分钟返回 → 检查点可恢复、数据无丢失。

### 3. 考研与论文期间的 4 条防失控红线
1. **开发严格限流**：每周仅在固定 1–2 个晚上的“工程放松时段”改代码；复习和写论文期间遇到 Bug 只记进待办清单，**绝不中途切出来修代码**。
2. **先用真场景验证，再写新特性**：写完一节真实论文、刷完一周真实考研题后，只优先修最卡手的那一步。
3. **稳定版冻结机制**：日常主力机永远装上个 Phase 打好的 Release APK，实验性改动只在开发分支验证稳定后再合入。
4. **价值一票否决**：任何新特性必须明确回答“它能否让我少切一次 App / 少复制粘贴一次 / 少查一次重复资料？”——不能直接提效的炫技功能一律排到考完研之后。
