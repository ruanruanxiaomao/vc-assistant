<div align="center">

# VC-assistant

**把 AI 请进一张温润的暖纸书桌——能听、能看、能动手，断网也不失忆。**

*Where a warm-paper AI voice & Agent workbench meets a 30-frame hand-drawn kitten, a breathing Canvas orb, and resilient long-running tasks.*

[![Latest Release](https://img.shields.io/github/v/release/ruanruanxiaomao/vc-assistant?style=flat-square&label=release&color=a8503f&labelColor=f4f0e7)](https://github.com/ruanruanxiaomao/vc-assistant/releases/latest)
[![Download APK](https://img.shields.io/badge/download-Android%20APK%20%C2%B7%20arm64-a8503f?style=flat-square&labelColor=f4f0e7)](https://github.com/ruanruanxiaomao/vc-assistant/releases/latest)
[![License](https://img.shields.io/badge/license-MIT-a8503f?style=flat-square&labelColor=f4f0e7)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Android%207%2B%20%7C%20Web-a8503f?style=flat-square&labelColor=f4f0e7)](https://github.com/ruanruanxiaomao/vc-assistant)
[![Capacitor](https://img.shields.io/badge/Capacitor-8-a8503f?style=flat-square&labelColor=f4f0e7)](https://capacitorjs.com/)
![Paper](https://img.shields.io/badge/paper-%23f4f0e7-f4f0e7?style=flat-square&labelColor=e5dfd3)
![Copper](https://img.shields.io/badge/copper-%23a8503f-a8503f?style=flat-square&labelColor=e5dfd3)
![Charcoal](https://img.shields.io/badge/charcoal-%23e08262-1c1b19?style=flat-square&labelColor=1c1b19)

> **姊妹套件 · 同一张书桌上的两个应用**
> **VC-assistant**（暖纸 AI 语音与 Agent 工作台 / 后厂） × [**KY-next**](https://github.com/ruanruanxiaomao/ky-next)（纸感平板学习台 / 前店）
> 通过同机回环 MCP 双向协同，共享同一套暖纸色板、衬线标题与留白语言。

</div>

## 立即下载 · Android

<div align="center">

### [⬇ 下载最新 VC-assistant APK](https://github.com/ruanruanxiaomao/vc-assistant/releases/latest)

**Android 7.0+（API 24+）· arm64-v8a · 单安装包内置离线语音与 OCR 模型**

</div>

> 安装包内含 SenseVoice / sherpa-onnx 流式语音识别、Piper 离线声库与 Tesseract OCR 权重，因此体积约 560 MB，安装后无需再下载模型即可离线使用语音转写、语音对话与拍照识题。源码仓库不提交这些大模型权重；从源码构建时可按下方说明自行放置。

<div align="center">
  <img src="src/assets/mascot/strip6_idle.png" alt="草帽小猫 · 待命精灵条（6 帧）" width="720" />
  <br/>
  <sub>原创手绘「草帽小猫」· 待命状态 6 帧透明精灵条</sub>
</div>

## 为什么是 VC-assistant？

暖纸书桌美学 × 30 帧手绘草帽小猫 × 流体语音球 × 真正能扛住断网的长任务 Agent——先在视觉上安静，再把可靠性做满。

- **暖纸与暖炭双极质感**：日间采用柔和的纸墨基底（`#f4f0e7`）与铜红点缀（`#a8503f`），夜间切入暖炭黑（`#1c1b19`）与珊瑚铜（`#e08262`），支持跟随系统自动切换；搭配衬线标题、半透明毛玻璃输入舱与悬停才浮现的极细暖色滚动条，久看无视觉噪点。
- **30 帧原创手绘「草帽小猫」**：拒绝生硬的静态图标或整图平移。5 种 AI 状态（待命 `idle` / 思考 `thinking` / 执笔 `writing` / 朗读 `speaking` / 庆祝 `celebrating`）各含 6 帧独立手绘透明精灵图（共 30 帧），用纯 CSS `steps(6)` 与 `step-end` 自定义关键帧复刻 2D 原画的**不等长节奏曲线**——蓄力与滞空多留一拍，眨眼与翻页干脆利落。
- **会呼吸的语音交互**：全屏语音通话内置 Canvas 2D 多谐波流体球，随麦克风音量实时起伏，在聆听冷蓝、思考靛紫、输出暖金珊瑚之间自然流转。
- **为真实网络而设计**：不是「断网就报错重来」的玩具演示，而是会等待、会自动续连、会在每一步工具执行前后留下可恢复断点的长任务工作台。

<div align="center">
  <img src="src/assets/mascot/strip6_celebrating.png" alt="草帽小猫 · 庆祝 6 帧精灵条（不等长关键帧）" width="720" />
  <br/>
  <sub>庆祝状态精灵条：0% → 22% → 33% → 44% → 68% → 82% 的非均匀时间轴</sub>
</div>

## 核心能力

- **多模型 AI 对话与全屏语音通话**：支持任意 OpenAI 兼容文本接口（自定义 Base URL / API Key / 模型）与 DeepSeek 官方扩展协议；流式回复、思考链展示、停止生成、编辑提问、重新生成、多会话管理；全屏语音通话支持自动停顿检测、实时字幕、打断与挂断，并自动剥离麦克风录到的 AI 朗读回声。
- **断网续连与断点自愈（长任务不怕网差）**：
  - **流式与原生通道统一韧性**：SSE 默认 45 秒空闲看门狗识别 TCP 半开假死；断网时挂起等待网络恢复（最长 120 秒），在线后按 `1s → 2s → 4s → 8s` 加抖动自动退避重连；收到一半正文时以上下文前缀续接，绝不重复拼接半截回答。
  - **每步写前检查点**：Agent 在工具调用前记录在途工具、每完成一个工具立即落盘 `agentCheckpoints`；孤立 `tool_call_id` 自动补齐配对并按「只读可重试 / 写操作先核查」分级提示，既有 IndexedDB 检查点零迁移兼容。
  - **点按钮或打字都能继续**：中断后的工具轨迹与文件改动进入上下文并附带续接锚点；点击「从断点继续」或直接发送「继续」，都会继承原检查点、修复缺失的工具配对并完整保留前轮 24,000 字级工具结果。
  - **止损保护**：排队消息在回复中断时暂停而非连环报废；连续 3 轮相同工具与参数的 Doom-Loop 自动熔断并注入纠偏提示；流式期间 3 秒节流落盘、单会话串行写队列，异常路径立刻收起安卓悬浮条。
- **本地离线语音与 OCR 引擎**：内置 SenseVoice / sherpa-onnx 本地语音识别、Piper 本地语音合成与 Tesseract 离线文字识别（拍照识题转文字），录音默认不离开设备；也可切换 DeepSeek ASR/TTS 或 OpenAI 兼容 `/audio/transcriptions`、`/audio/speech`。
- **录音与转写工作台**：同一个入口整合「快速速记」与「讲座 / 会议纪要」双模式；会议纪要支持自动断句转写、LLM 上下文纠错、翻译与一键「保存到知识库」（写入 `notes/meetings/` 并可被 AI 检索）；OCR 拍题结果可直接推送到 KY 错题本。
- **Agent 工作区与工具生态**：文件读写、网页搜索与抓取、内置浏览器窗格、定时任务、MCP 客户端（多服务器注册与工具发现）、专家模式与子智能体；工具权限分为只读 / 工作区写入 / 完整能力，支持单次或会话级授权与高风险确认。
- **考研与学术工具**：多源学术检索（OpenAlex / Crossref / arXiv / Semantic Scholar 等）与本地**论文文献库**（GB/T 7714 引用格式化）、PDF/EPUB/Word/LaTeX 文档解析生成；内置按需懒加载的 `kaoyan-study-engine`（2027 整改版，66 篇参考文件：数学一/二/三 22 题结构、英语一/二题型与写作批改、2027 考情观察、数学套卷校验与直达 KY 闭环）。
- **KY 词库同源匹配与无缝投递**：接收 KY 通过 `ky_sync_vocab` 推送的完整词库快照，提供 `match_ky_vocab` 确定性词形 / 派生 / 短语匹配，与 KY 端保持同一套匹配口径；支持 KY 外刊精读、数学套卷、错题与笔记直达投递，并带批次回执。

## 技术栈

React 18 · TypeScript · Rspack · Zustand · Capacitor 8（Android Java 原生插件，含 Keystore 保险柜 SecretVault、原生流式 HTTP 与本机 MCP 服务）· tsx 单元测试 · oxlint / oxfmt

## 快速开始

环境要求：Node.js 22+、pnpm、JDK 21 与 Android SDK（打包 Android 时）。

```bash
pnpm install
pnpm dev          # 本地 Web 开发（http://localhost:8090）
pnpm mock:api     # 可选：本地模拟模型接口（端口 8091），无需真实 Key
```

首次打开进入「模型与语音」设置：协议选 `OpenAI 兼容（推荐）`，填写文本 API Base URL（通常到 `/v1`）、模型名称与 API Key；语音 Provider 默认 DeepSeek 语音 API，Key 留空时复用文本 Key。若使用非 DeepSeek 文本模型，请单独填写「语音 API Key」。

<details>
<summary>OpenCode Go 接口示例</summary>

```text
Base URL：https://opencode.ai/inference/go/openai/v1
模型 ID：使用 Go 模型列表中的 ID，例如 kimi-k3、glm-5.2、deepseek-v4.1-flash
```

安卓端会为 OpenCode Go 自动附加 `x-opencode-session` 并走原生 HTTP 请求；浏览器直连受其 CORS 预检限制，需通过代理访问。
</details>

<details>
<summary>本地 Mock 测试链路（无需真实 Key）</summary>

先运行 `pnpm mock:api`，另开终端运行 `pnpm dev`，然后在设置中填写：

```text
文本 API：http://localhost:8091/v1
文本模型：mock-text
语音服务地址：http://localhost:8091
```

Mock 服务会固定返回识别文本、流式回复和测试音频。
</details>

质量检查：

```bash
pnpm run type     # tsc 类型检查
pnpm run lint     # oxlint
pnpm run test     # 单元测试（133 项）
pnpm run build    # Rspack 生产构建，产物在 dist/
```

## 安卓 App 打包与权限

已内置 Capacitor 安卓工程（Android Platform 36，JDK 21，`minSdk 24`）：

```bash
pnpm run build
npx cap sync android
cd android
# Windows PowerShell 先将 JAVA_HOME 指向 JDK 21：$env:JAVA_HOME = 'C:\你的 JDK21 路径'
.\gradlew.bat assembleDebug
# 输出：android/app/build/outputs/apk/debug/app-debug.apk
```

也可以使用封装命令：`pnpm cap:sync`、`pnpm cap:run`、`pnpm cap:open`。

- **声明权限**：`INTERNET`、`RECORD_AUDIO`、`MODIFY_AUDIO_SETTINGS`、`WAKE_LOCK`。当前通话由前台 WebView + Screen Wake Lock 支撑，锁屏持续通话需额外前台麦克风服务。
- **原生网络请求**：安卓端语音上传/下载与 OpenCode Go 原生流式请求走 Capacitor / 原生 HTTP，避免 WebView CORS 限制；其余文本请求使用浏览器 fetch 并自带断线空闲超时与退避重连。
- **离线模型权重**：仓库不包含 `android/app/src/main/assets` 下的 `sensevoice/`、`streaming/`、`piper/`、`tessdata/` 权重（已 gitignore）。自编译开启本地离线语音/OCR 需自行放入模型资源；[GitHub Releases 安装包](https://github.com/ruanruanxiaomao/vc-assistant/releases/latest)已内置全部离线模型，体积较大属正常现象。

## 与姊妹项目 KY-next 协同

VC 内置本机回环 MCP Server（`http://127.0.0.1:18343/mcp`，仅监听回环地址），提供 `ky_import_bundle`、`ky_quote`、`inbox_push`、`inbox_list`、`inbox_ack`、`inbox_clear` 工具，让 VC 负责 AI 推理与多模态采集，[KY-next](https://github.com/ruanruanxiaomao/ky-next) 负责词汇、错题、精读批注、数学套卷与课表等结构化学习数据：

1. 先打开 **VC-assistant** 并保持在前台（或允许前台常驻），本机 `18343` 端口连接器启动。
2. 在 **KY-next** 中切回前台，自动握手并完成收件箱拉取与逐条确认（ACK）。导入队列与文件下载令牌原子落盘（`ky_bridge_store.json`），进程被杀不丢数据；文件链接 24 小时内可重复下载。
3. **上下文无缝回跳**：VC 推送到 KY 的内容携带来源会话 `conversationId`；在 KY 查看器中选中文字点「引用到 AI」，VC 自动切回原会话并把引用填入输入框（原会话已删时降级为新对话附全文）。
4. **套卷直达与回执**：VC 生成的数学套卷经 `publish_ky_json` 推送到 KY 自动打开并定位首题，KY 可把套卷错题发回 VC 精讲；投递链路带批次标识与回执，便于两端确认。
5. **词库同源匹配**：KY 通过 `ky_sync_vocab` 推送 `vocab_dict / vocab_state / vocab_meta` 原子快照；VC 的 `match_ky_vocab` 与 KY 端使用同一套词形变化、派生、短语与停用词口径。

## 隐私与安全

- **密钥加密存储**：Android 端 API Key 与 GitHub Token 经原生 `SecretVault` 插件使用 Android Keystore（AES-256-GCM）加密落盘，不落明文、不进聊天记录；Web 端保存在本机浏览器存储中，请勿在公开网页部署时嵌入共享 Key。
- **最小暴露面**：本机 MCP 服务仅绑定回环地址并校验回环 Host / 白名单 Origin，不对局域网暴露；工具调用分级管控，高风险操作需用户确认。
- `.env`、本地签名文件与模型权重均不会提交进仓库。

## License

MIT。衍生自 DeepSeek 开源的 [`chat-demo`](https://github.com/deepseek-ai/chat-demo)（MIT），并做了大量面向学习场景、语音交互、长任务可靠性与双端协同的扩展。第三方依赖遵循各自许可证，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [LICENSE](LICENSE)。

<details>
<summary>English Overview</summary>

**VC-assistant** is a warm-paper AI voice & Agent workbench for Android and Web—built to feel calm like a well-made notebook while staying reliable on real, flaky networks.

- **Warm paper by day, warm charcoal by night**: `#f4f0e7` / copper `#a8503f` by day and `#1c1b19` / coral `#e08262` at night, paired with serif headings, paper-glass composer and an original 30-frame hand-drawn straw-hat kitten mascot (5 states × 6 frames, pure CSS `steps(6)` timing).
- **Breathing voice orb**: Canvas 2D multi-harmonic fluid orb reacting to mic volume (cool blue listening → indigo thinking → warm gold/coral speaking).
- **Resilient sessions**: 45s SSE idle watchdog, offline suspension up to 120s with jittered exponential reconnect, per-tool write-ahead checkpoints in the existing `agentCheckpoints` store, automatic repair of orphaned `tool_call_id`s with readonly/side-effect guidance, continue via button or simply typing “继续” while preserving 24k-char tool results, paused queues on failure, and a 3-repeat tool Doom-Loop fuse.
- **Local & private**: offline SenseVoice / sherpa-onnx ASR, Piper TTS and Tesseract OCR on Android (bundled in the release APK), Android Keystore-backed SecretVault, loopback-only MCP bridge.
- **Agent & study tools**: file/shell/web/browser tools, MCP client, tool permission tiers, expert sub-agents, academic search with GB/T 7714 citations, 2027-rectified `kaoyan-study-engine` skill pack, and deterministic `match_ky_vocab` matching over KY-synced vocab snapshots.
- **Sister project**: Pairs with [KY-next](https://github.com/ruanruanxiaomao/ky-next) over loopback MCP (`127.0.0.1:18343`) for ACK-confirmed inbox delivery, conversation quote jump-back, and direct math-paper delivery with receipts.

**Download**: grab the latest arm64 Android APK from [GitHub Releases](https://github.com/ruanruanxiaomao/vc-assistant/releases/latest) (Android 7.0+, offline speech/OCR models bundled).

Quick start: Node.js 22+ & pnpm → `pnpm install` → `pnpm dev` (http://localhost:8090), `pnpm mock:api` for a local mock API. Build Android APK with `pnpm build`, `npx cap sync android`, then `gradlew assembleDebug` in `android/` (JDK 21, Android SDK 36, minSdk 24).
</details>
