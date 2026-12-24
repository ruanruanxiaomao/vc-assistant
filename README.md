# VC-assistant

面向考研与学习场景的 **AI 工作台与原生能力引擎**（Android 优先，基于 Capacitor），与姊妹项目 [ky-next](https://github.com/ruanruanxiaomao/ky-next)（KY 考研学习台）通过同机回环 MCP 双向协同：VC 负责 AI 推理、工具执行与本地采集（语音、拍题、文件），KY 负责词汇、错题、文档批注与课表等结构化学习数据。

本项目衍生自 DeepSeek 开源的 [`chat-demo`](https://github.com/deepseek-ai/chat-demo)，在此之上做了大量面向学习与多工具协同的扩展。

## 核心能力

- **多模型 AI 对话与语音通话**：支持任意 OpenAI 兼容文本接口（自定义 Base URL / API Key / 模型），支持流式回复、思考链、全屏语音通话与打断、朗读。
- **本地离线语音与 OCR 引擎**：内置 SenseVoice / 流式 ASR、Piper 本地语音合成与 Tesseract 离线文字识别（图片拍题转文字），录音默认不离开设备。
- **Agent 工作区与工具生态**：内置文件读写、网页搜索与抓取、浏览器窗格、定时任务、MCP 客户端（多服务器注册与工具发现），支持 Agent 工具权限分级、单次/会话级授权、长任务检查点恢复、专家模式与子智能体并行。
- **考研与学术工具**：多源学术检索（OpenAlex / Crossref / arXiv / Semantic Scholar 等）与本地**论文文献库**（GB/T 7714 引用格式化）、PDF/EPUB/Word/LaTeX 文档解析生成、内置考研知识与学习技能。
- **本地速记与效率模块**：语音速记（可推送 KY 查看器）、图片 OCR（可一键推送到 KY 错题本）、会议纪要、RSS 早报、提醒预览。
- **与 KY 的双向桥接（本机 MCP Server）**：
  - 端点 `http://127.0.0.1:18343/mcp`（仅回环监听），提供 `ky_import_bundle`、`ky_quote`、`inbox_push`、`inbox_list`、`inbox_ack`、`inbox_clear` 工具。
  - **可靠投递**：收件箱、待消费导入队列与文件下载令牌统一原子落盘（`ky_bridge_store.json`），进程被杀后数据不丢，损坏自动备份自愈。
  - **按条确认（ACK）**：KY 成功落库哪条就确认哪条，文件链接 24 小时可重复下载，ACK 后独占令牌自动回收。
  - **上下文回跳**：VC 发送到 KY 的内容可携带来源会话 `conversationId` / `sessionTitle`，在 KY 划词「引用到 AI」可精准回到原 VC 会话输入框。

## 技术栈

React 18 · TypeScript · Rspack · Zustand · Capacitor 8（Android Java 原生插件）· Vitest/tsx 单元测试 · oxlint / oxfmt

## 快速开始

环境要求：Node.js 22+、pnpm、JDK 21、Android SDK（打包 Android 时）。

```bash
pnpm install
pnpm dev          # 本地 Web 开发（http://localhost:8090）
pnpm mock:api     # 可选：本地模拟模型接口（端口 8091）
```

质量检查：

```bash
pnpm run type     # tsc 类型检查
pnpm run lint     # oxlint
pnpm run test     # 单元测试
pnpm run build    # Rspack 生产构建
```

Android 打包（APK）：

```bash
pnpm run build
npx cap sync android
cd android
./gradlew assembleDebug
# 输出：android/app/build/outputs/apk/debug/app-debug.apk
```

> 说明：仓库不含离线语音/OCR 模型权重文件（`.gitignore` 已忽略 `android/app/src/main/assets` 下的 `sensevoice/`、`streaming/`、`piper/`、`tessdata/`）。需要本地离线语音/OCR 功能的自编译用户需自行放入对应模型资源；GitHub Releases 提供的安装包已内置全部离线模型，体积较大属于正常现象。

## 与 KY-next 联机使用

1. 先打开 **VC-assistant** 并保持其在前台（或允许前台服务常驻），本机 `18343` 端口连接器启动。
2. 在 **KY-next** 中打开应用或切回前台，会自动握手 `http://127.0.0.1:18343/mcp` 并完成收件箱拉取与逐条 ACK。
3. 在 VC 的「设置」中配置文本模型 API，KY 的 AI 功能即可通过本机连接器共享 VC 的模型配置。

## 隐私与安全

- API Key、Token 等敏感配置只保存在本机应用设置中；`.env`、本地配置与签名文件不会提交到本仓库。
- 本机 MCP 服务仅绑定回环地址并校验回环 Host / 白名单 Origin，不对局域网暴露。
- 工具调用分级管控（只读 / 工作区写入 / 完整能力），高风险操作需用户确认。

## License

MIT。衍生自 DeepSeek `chat-demo`（MIT），第三方依赖各自遵循其原始许可证。
