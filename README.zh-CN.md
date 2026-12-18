# VC-assistant

基于 DeepSeek 官方开源 [`chat-demo`](https://github.com/deepseek-ai/chat-demo) 改造的跨端 AI 语音对话应用。

核心目标：

- 文本模型走**任意 OpenAI 兼容 API**，自己填写 Base URL、API Key 和模型名称。
- 语音识别与语音合成独立配置，默认使用 DeepSeek ASR / TTS。
- 预留本地开源 ASR / TTS Provider 接口。
- 手机端提供全屏语音通话、自动断句、实时字幕、打断和挂断。
- 使用 Capacitor 打包安卓 App。

> 当前语音链路是「说完 → 识别 → 文本模型 → 播放」的半双工模式，不是原生全双工音频模型。

## 功能

- 多会话、流式回答、停止生成、编辑提问、重新生成。
- OpenAI 兼容文本 API；DeepSeek 官方扩展协议可选。
- DeepSeek ASR / TTS 默认配置。
- OpenAI 兼容 `/audio/transcriptions` 与 `/audio/speech`。
- 语音通话自动停顿检测、自动发送、字幕、自动朗读、打断。
- Canvas 2D 多谐波流体语音球：聆听冷蓝、思考靛紫、输出暖金珊瑚，并随麦克风音量起伏。
- 极光流光输入舱、发送回弹、声呐思考涟漪、液态流式光标与消息弹簧入场。
- 自动剥离麦克风录到的 AI 朗读回声，避免 AI 原句进入用户消息。
- 日间、深色、鲸蓝护眼三态主题；思考链默认可见，可在设置中关闭。
- 本地 Provider 插槽，已接入 sherpa-onnx、Piper、SenseVoice 等。
- 安卓麦克风权限、屏幕常亮与安全 HTTPS WebView。
- 安卓端语音上传/下载走 Capacitor 原生 HTTP，避免 WebView 的 CORS 限制；文本流式请求仍使用浏览器 fetch。

## 运行网页版

需要 Node.js 22.12+ 和 pnpm。

```sh
pnpm install
pnpm dev
```

打开 <http://localhost:8090>。

首次打开进入「模型与语音」设置：

1. 接口协议选择 `OpenAI 兼容（推荐）`。
2. 填写文本 API Base URL，通常到 `/v1`。
3. 填写模型名称和 API Key。
4. 语音 Provider 默认 `DeepSeek 语音 API`；语音 Key 留空时复用文本 Key。
5. 返回首页，点击右上角电话图标或「开始语音通话」。

示例：

```text
文本 API：https://api.deepseek.com/v1
文本模型：deepseek-flash
语音 API：https://api.deepseek.com
ASR：DeepSeek
TTS：DeepSeek
音色：stella / tide
```

如果文本模型不是 DeepSeek，但语音仍使用 DeepSeek，请单独填写「语音 API Key」。

### OpenCode Go

```text
Base URL：https://opencode.ai/inference/go/openai/v1
模型 ID：使用 Go 模型列表中的 ID，例如 kimi-k3、glm-5.2、deepseek-v4.1-flash
```

模型列表：

```sh
curl https://opencode.ai/inference/go/v1/models
```

安卓端会为 OpenCode Go 自动加 `x-opencode-session` 并走原生 HTTP 请求；由于 Go 的浏览器 CORS 预检不允放该头，网页端直连可能失败，需要代理。

## 本地 Mock 测试

不需要真实 Key 即可测试完整文字与语音链路：

```sh
pnpm mock:api
```

另开终端：

```sh
pnpm dev
```

然后在设置中填写：

```text
文本 API：http://localhost:8091/v1
文本模型：mock-text
语音服务地址：http://localhost:8091
```

Mock 会固定返回识别文本、流式回复和一段测试音。

## 构建

```sh
pnpm type
pnpm lint
pnpm build
```

静态产物位于 `dist/`。

## 安卓 App

项目已包含 Capacitor 安卓工程。

### 环境要求

- Node.js 22+
- JDK 21（推荐）
- Android SDK Platform 36
- Android Build Tools 35.0.0 或 AGP 自动选择的版本
- Android Studio 2025.2.1+ 或命令行 SDK

### 同步并运行

```sh
pnpm cap:sync
pnpm cap:open
```

或在设备/模拟器上运行：

```sh
pnpm cap:run
```

命令行构建 APK（Windows PowerShell，先将 `JAVA_HOME` 指向 JDK 21）：

```powershell
$env:JAVA_HOME = 'C:\你的 JDK21 路径'
cd android
.\gradlew.bat assembleDebug
```

Debug APK 位于：

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

### 权限

安卓工程已声明：

- `INTERNET`
- `RECORD_AUDIO`
- `MODIFY_AUDIO_SETTINGS`
- `WAKE_LOCK`

当前通话以前台 WebView + Screen Wake Lock 实现，锁屏后不能保证持续通话。真正的后台通话需要额外开发前台麦克风服务、AudioFocus 和媒体通知。

## 语音 Provider 接口

实现位于：

```text
src/services/speech/providers.ts
```

接口定义：

```ts
type AsrProvider = {
  id: 'deepseek' | 'openai-compatible' | 'local'
  transcribe(audio: Blob, signal: AbortSignal): Promise<string>
}

type TtsProvider = {
  id: 'deepseek' | 'openai-compatible' | 'local'
  synthesize(
    text: string,
    signal: AbortSignal
  ): Promise<{
    stream: ReadableStream<Uint8Array>
    format: 'pcm' | 'wav' | 'mp3' | 'opus'
    sampleRate: number
  }>
}
```

`local` 目前是明确的占位 Provider。接入本地模型时：

1. 在 `providers.ts` 注册新的 `AsrProvider` / `TtsProvider`。
2. 让其读取 `useSettings` 中的模型路径、音色和参数。
3. 返回统一音频描述；播放器已支持 PCM 流式播放与 WAV/MP3 解码播放。
4. 在设置中启用对应选项。

## 注意事项

- API Key 只保存在本机 localStorage / WebView 存储，不会写入聊天记录。
- 不要在公开网页中嵌入共享 Key；多用户产品应增加后端代理、鉴权和限额。
- 浏览器和安卓 WebView 都受 CORS 限制，第三方 API 必须允许应用来源。
- 本地 HTTP 服务默认可能被安卓 cleartext 策略拦截；生产环境建议使用 HTTPS。
- OpenAI 兼容模式暂不支持 DeepSeek Files 附件、官方搜索和标题扩展。
- 更换文本 API 后，历史会话可以继续查看，但续写会使用当前协议与模型设置。

## 许可证

原项目 MIT，见 [LICENSE](LICENSE)。第三方依赖遵循各自许可证。
