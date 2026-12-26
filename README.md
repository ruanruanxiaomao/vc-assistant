<div align="center">

# VC-assistant

**告别千篇一律的冷灰与蓝紫渐变，让 AI 住进一张温润的暖纸书桌。**

*A warm-paper AI voice & chat workbench with a 30-frame hand-drawn kitten mascot and fluid Canvas orb.*

[![License](https://img.shields.io/badge/license-MIT-a8503f?style=flat-square&labelColor=f4f0e7)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Android%20%7C%20Web-a8503f?style=flat-square&labelColor=f4f0e7)](https://github.com/ruanruanxiaomao/vc-assistant)
[![Capacitor](https://img.shields.io/badge/Capacitor-8-a8503f?style=flat-square&labelColor=f4f0e7)](https://capacitorjs.com/)
![Paper](https://img.shields.io/badge/paper-%23f4f0e7-f4f0e7?style=flat-square&labelColor=e5dfd3)
![Copper](https://img.shields.io/badge/copper-%23a8503f-a8503f?style=flat-square)
![Charcoal](https://img.shields.io/badge/charcoal-%23e08262-1c1b19?style=flat-square)

> **姊妹套件 · 同一张书桌上的两个应用**
> **VC-assistant**（AI 语音与 Agent 工作台 / 后厂） × [**KY-next**](https://github.com/ruanruanxiaomao/ky-next)（纸感平板学习台 / 前店）
> 通过同机回环 MCP 双向协同，共享同一套暖纸色板、衬线标题与留白语言。

</div>

<!-- 主视觉位：建议在此插入「暖纸 / 暖炭」左右对比大图或 ≤5s 循环 MP4（例如 docs/assets/hero-paper-charcoal.png），GitHub 支持直接拖入 .mp4 自动静音循环 -->

<div align="center">
  <img src="src/assets/mascot/strip6_idle.png" alt="草帽小猫 · 待命精灵条（6 帧）" width="720" />
  <br/>
  <sub>原创手绘「草帽小猫」· 待命状态 6 帧透明精灵条实拍</sub>
</div>

## 设计语言 / Design Philosophy

暖纸书桌美学 × 30 帧手绘草帽小猫 × 流体语音球——先在视觉上安静，再在功能上可靠。

- **暖纸与暖炭双极质感**：日间采用柔和的纸墨基底（`#f4f0e7`）与铜红点缀（`#a8503f`），夜间切入暖炭黑（`#1c1b19`）与珊瑚铜（`#e08262`），支持跟随系统自动切换；搭配衬线标题、半透明毛玻璃输入舱与悬停才浮现的极细暖色滚动条，久看无视觉噪点。
- **30 帧原创手绘「草帽小猫」**：拒绝生硬的静态图标或整图平移。5 种 AI 状态（待命 `idle` / 思考 `thinking` / 执笔 `writing` / 朗读 `speaking` / 庆祝 `celebrating`）各含 6 帧独立手绘透明精灵图（共 30 帧），用纯 CSS `steps(6)` 与 `step-end` 自定义关键帧复刻 2D 原画的**不等长节奏曲线**——蓄力与滞空多留一拍，眨眼与翻页干脆利落。
- **会呼吸的语音交互**：全屏语音通话内置 Canvas 2D 多谐波流体球，随麦克风音量实时起伏，在聆听冷蓝、思考靛紫、输出暖金珊瑚之间自然流转。

<div align="center">
  <img src="src/assets/mascot/strip6_celebrating.png" alt="草帽小猫 · 庆祝 6 帧精灵条（不等长关键帧）" width="720" />
  <br/>
  <sub>庆祝状态精灵条：0% → 22% → 33% → 44% → 68% → 82% 的非均匀时间轴</sub>
</div>

## 核心能力

- **多模型 AI 对话与全屏语音通话**：支持任意 OpenAI 兼容文本接口（自定义 Base URL / API Key / 模型）与 DeepSeek 官方扩展协议；流式回复、思考链展示、停止生成、编辑提问、重新生成、多会话管理；全屏语音通话支持自动停顿检测、实时字幕、打断与挂断，并自动剥离麦克风录到的 AI 朗读回声。
- **本地离线语音与 OCR 引擎**：内置 SenseVoice / sherpa-onnx 本地语音识别、Piper 本地语音合成与 Tesseract 离线文字识别（图片拍题转文字），录音默认不离开设备；也可切换 DeepSeek ASR/TTS 或 OpenAI 兼容 `/audio/transcriptions`、`/audio/speech`。
- **细腻的原生交互反馈**：极光流光输入舱、发送回弹、声呐思考涟漪、液态流式光标与消息弹簧入场。
- **Agent 工作区与工具生态**：内置文件读写、网页搜索与抓取、浏览器窗格、定时任务、MCP 客户端（多服务器注册与工具发现）；支持工具权限分级（只读 / 工作区写入 / 完整能力）、单次或会话级授权、长任务检查点恢复、专家模式与子智能体并行。
- **考研与学术工具**：多源学术检索（OpenAlex / Crossref / arXiv / Semantic Scholar 等）与本地**论文文献库**（GB/T 7714 引用格式化）、PDF/EPUB/Word/LaTeX 文档解析生成；内置按需懒加载的 `kaoyan-study-engine`（2027 整改版，66 篇参考文件、`builtinRevision: 4`：数学一/二/三 22 题结构、英语一/二题型与写作批改、2027 考情观察）。
- **KY 词库同源匹配**：接收 KY 通过 `ky_sync_vocab` 推送的完整词库快照，提供 `match_ky_vocab` 确定性词形 / 派生 / 短语匹配，与 KY 端保持同一套匹配口径。
- **本地速记与效率模块**：语音速记（可推送 KY 查看器）、图片 OCR（可一键推送到 KY 错题本）、会议纪要、RSS 早报与提醒预览。

## 技术栈

React 18 · TypeScript · Rspack · Zustand · Capacitor 8（Android Java 原生插件，含 Keystore 保险柜 SecretVault 与本机 MCP 服务）· Vitest/tsx 单元测试 · oxlint / oxfmt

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
pnpm run test     # 单元测试
pnpm run build    # Rspack 生产构建，产物在 dist/
```

## 安卓 App 打包与权限

已内置 Capacitor 安卓工程（Android Platform 36，JDK 21）：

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
- **原生网络请求**：安卓端语音上传/下载走 Capacitor 原生 HTTP，避免 WebView CORS 限制；文本流式请求使用浏览器 fetch。
- **离线模型权重**：仓库不包含 `android/app/src/main/assets` 下的 `sensevoice/`、`streaming/`、`piper/`、`tessdata/` 权重（已 gitignore）。自编译开启本地离线语音/OCR 需自行放入模型资源；GitHub Releases 安装包已内置全部离线模型，体积较大属正常现象。

## 与姊妹项目 KY-next 协同

VC 内置本机回环 MCP Server（`http://127.0.0.1:18343/mcp`，仅监听回环地址），提供 `ky_import_bundle`、`ky_quote`、`inbox_push`、`inbox_list`、`inbox_ack`、`inbox_clear` 工具，让 VC 负责 AI 推理与多模态采集，[KY-next](https://github.com/ruanruanxiaomao/ky-next) 负责词汇、错题、精读批注与课表等结构化学习数据：

1. 先打开 **VC-assistant** 并保持在前台（或允许前台常驻），本机 `18343` 端口连接器启动。
2. 在 **KY-next** 中切回前台，自动握手并完成收件箱拉取与逐条确认（ACK）。导入队列与文件下载令牌原子落盘（`ky_bridge_store.json`），进程被杀不丢数据；文件链接 24 小时内可重复下载。
3. **上下文无缝回跳**：VC 推送到 KY 的内容携带来源会话 `conversationId`；在 KY 查看器中选中文字点「引用到 AI」，VC 自动切回原会话并把引用填入输入框（原会话已删时降级为新对话附全文）。
4. 在 VC「设置」中配置文本模型 API，KY 的 AI 请求即可通过本机连接器共享模型配置。
5. **词库同源匹配**：KY 通过 `ky_sync_vocab` 推送 `vocab_dict / vocab_state / vocab_meta` 原子快照；VC 的 `match_ky_vocab` 与 KY 端使用同一套词形变化、派生、短语与停用词口径。

## 隐私与安全

- **密钥加密存储**：Android 端 API Key 与 GitHub Token 经原生 `SecretVault` 插件使用 Android Keystore（AES-256-GCM）加密落盘，不落明文、不进聊天记录；Web 端保存在本机浏览器存储中，请勿在公开网页部署时嵌入共享 Key。
- **最小暴露面**：本机 MCP 服务仅绑定回环地址并校验回环 Host / 白名单 Origin，不对局域网暴露；工具调用分级管控，高风险操作需用户确认。
- `.env`、本地签名文件与模型权重均不会提交进仓库。

## License

MIT。衍生自 DeepSeek 开源的 [`chat-demo`](https://github.com/deepseek-ai/chat-demo)（MIT），并做了大量面向学习场景、语音交互与双端协同的扩展。第三方依赖遵循各自许可证，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [LICENSE](LICENSE)。

<details>
<summary>English Overview</summary>

**VC-assistant** is an AI voice & chat workbench for Android and Web that replaces cold gray and blue-purple gradients with a warm paper desk (`#f4f0e7` / copper `#a8503f` by day, warm charcoal `#1c1b19` / coral `#e08262` at night).

- **Original 30-frame straw-hat kitten mascot**: 5 AI states (idle, thinking, writing, speaking, celebrating) × 6 hand-drawn transparent sprite frames each, driven by pure CSS `steps(6)` and custom `step-end` keyframes for non-uniform 2D timing.
- **Breathing voice orb**: Canvas 2D multi-harmonic fluid orb reacting to mic volume (cool blue listening → indigo thinking → warm gold/coral speaking).
- **Models & offline speech**: Any OpenAI-compatible API or DeepSeek; local offline ASR/TTS (SenseVoice, sherpa-onnx, Piper) and Tesseract OCR on Android.
- **Agent & study tools**: File/shell/web tools, MCP client, tool permission levels, checkpoints, expert sub-agents, academic search with GB/T 7714 citations, local notes, a lazily loaded 2027-rectified `kaoyan-study-engine` skill pack (66 reference files), and deterministic `match_ky_vocab` matching over KY-synced vocab snapshots.
- **Sister project**: Pairs with [ky-next](https://github.com/ruanruanxiaomao/ky-next) over loopback MCP (`127.0.0.1:18343`) for inbox delivery with per-item ACK and conversation context jump-back.

Quick start: Node.js 22+ & pnpm → `pnpm install` → `pnpm dev` (http://localhost:8090), `pnpm mock:api` for a local mock API. Build Android APK with `pnpm build`, `npx cap sync android`, then `gradlew assembleDebug` in `android/` (JDK 21).
</details>
