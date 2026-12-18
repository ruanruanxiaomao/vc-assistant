# 本地 OCR 模块

离线 Tesseract OCR 的独立 Android/Capacitor 模块。模块不申请相机或存储权限，不缓存、复制或上传原图，也不触发记账或其他 Agent 工具。

## Android 集成

在 `android/build.gradle` 现有的 `allprojects.repositories` 中加入 JitPack：

```gradle
maven { url = uri("https://jitpack.io") }
```

在 `android/app/build.gradle` 的 `dependencies` 中加入当前稳定版（单线程标准变体）。使用模块坐标可避免 JitPack 聚合 POM 同时拉入 OpenMP 变体：

```gradle
implementation 'cz.adaptech.tesseract4android:tesseract4android:4.9.0'
```

在 `MainActivity.onCreate()` 中、`super.onCreate()` 之前注册：

```java
registerPlugin(OcrPlugin.class);
```

### 语言数据

下载 Tesseract 4.0.0 traineddata（不要使用旧版 tessdata 的精简命名文件）：

- `eng.traineddata`: https://github.com/tesseract-ocr/tessdata/raw/4.0.0/eng.traineddata
- `chi_sim.traineddata`: https://github.com/tesseract-ocr/tessdata/raw/4.0.0/chi_sim.traineddata

按下表放置，文件名必须与语言代码完全一致：

```text
android/app/src/main/assets/tessdata/eng.traineddata
android/app/src/main/assets/tessdata/chi_sim.traineddata
```

首次识别时插件只把语言模型复制到应用私有目录
`files/tesseract/tessdata/`。后续识别复用已复制的模型；更新 APK 中的语言文件后，可清理应用数据以强制重新复制。原图始终只在内存中解码。

## 使用

在现有页面中引入独立面板：

```tsx
import { OcrPanel } from './components/ocr/index.js'

const ocrPanel = <OcrPanel />
```

面板通过隐藏的 `<input type="file" accept="image/*">` 调起系统图片选择器，显示 0–100% 进度、错误和可编辑识别文本。点击保存后写入：

```text
AgentTools 工作区/documents/YYYY/MM/<title>.md
```

同月同名文件会自动追加 ` (2)`、` (3)`，不会覆盖已有文档。保存内容只包含 Markdown 标题和用户编辑后的 OCR 文本。

## 服务 API

```ts
recognizeImage({ base64 } /* 或 { path } */, ['eng', 'chi_sim'], { onProgress, onError })
```

- `path` 支持绝对文件路径、`file://` 和带临时读取授权的 `content://` URI。
- 默认语言为 `eng+chi_sim`，一次最多 5 种。
- 图片解码后限制为最长边 4096px、最多 1200 万像素，以控制内存。
- Capacitor 事件为 `ocrProgress` 和 `ocrError`，均含 `callId`；Promise 成功时返回 `text`、`confidence`、尺寸、语言、引擎版本和耗时。
- Web 环境会明确返回 `UNAVAILABLE`，不会伪装成已识别。
