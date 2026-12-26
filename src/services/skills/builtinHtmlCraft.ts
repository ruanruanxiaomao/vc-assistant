// html-design-craft 内置技能正文与按需参考手册；由 builtinSkills.ts 动态 import 懒加载，避免撑大首屏主包。
import { VOCAB_READER_REFERENCE } from './builtinVocabReader.js'

export const BUILTIN_HTML_CRAFT_INSTRUCTIONS = `# 单文件 HTML 设计工坊（html-design-craft）

## 0. 使用边界
仅在用户明确要求生成 HTML / 网页 / 交互页面 / 可视化看板 / 单页报告 / 落地页，或 Markdown 明显不足以表达空间布局与交互时使用；普通说明、短摘要、纯笔记继续用 Markdown。已有前端项目的常规功能修改沿用原技术栈，不强行套用本技能。

## 1. 生成前必做：4 步 Design Brief（内部决策，不向用户长篇复述）
1. **定原型**：按内容功能从下方 A1–A6 六种视觉原型中择一，禁止所有题材都套「居中标题 + 三张等宽卡片」。
2. **定色板与 60-30-10**：读取 \`references/palettes.md\`，从 8 套校验色板中选主色板，按 60% 底色 + 30% 表面与文字 + 10% 强调色分配；强调色只给主按钮、激活态与核心指标，绝不铺满全屏。用户明确给定的品牌色、风格或参考图是硬约束，优先执行。
3. **定排版与对齐**：确定标题字体角色（衬线杂志 / 无衬线现代 / 等宽工程）、字号跨度（主标题 \`clamp(26px, 4.2vw, 44px)\` 与正文 \`15–16px\` 拉开层级）、对齐方式（长文坚持左对齐，绝不整段居中）。
4. **定记忆点锚点**：每页只打磨 1–2 个高完成度细节（顶部阅读进度条、主题切换、实时 SVG 图解、3D 按压按钮、滑动胶囊 Tab 等），其余保持克制安静。

## 2. 六种视觉原型路由（按题材选型，不得默认暖纸）
| 编号 | 视觉原型 | 适用题材 | 结构与材质公式（零 \`backdrop-filter\`） | 排版、强调与记忆点 |
| :--- | :--- | :--- | :--- | :--- |
| **A1** | **暖纸报刊 Editorial Paper** | 深度报告、读书笔记、人文科普、长文复盘 | 单栏阅读流（\`max-width: 760px\`）+ 边注 + 细分割线 + 宽留白；禁止强行三列均分卡片 | 衬线大标题、1.8 行距、左竖线引言、下划线滑入链接 |
| **A2** | **瑞士 Bento Swiss Bento** | 对比分析、学习统计、KPI 看板、功能总览 | 12 列非等宽 Bento（\`span 7\` 主卡 + \`span 5\` 副卡 + 紧凑数据格）、1px 细线、8px 基准间距 | 无衬线紧凑标题、\`tabular-nums\` 等宽数字、滑动胶囊 Tab |
| **A3** | **暗黑工坊 Obsidian Studio** | 代码/效率工具、音频/媒体面板、夜间沉浸展示 | 暖炭/深石墨底（禁用 \`#000\`），底→表面→浮层亮度递进 + 1px 顶部微亮描边 | 柔白正文、琥珀/冰青高对比点缀、按钮微光扫过 |
| **A4** | **精密蓝图 Technical Blueprint** | 数学推导、参数计算器、算法/物理/系统模拟器 | 纯 CSS 坐标点阵底纹 + 紧凑参数控制台 + 实时 SVG/Canvas 画布 | 等宽参数读数、自定义 Range 滑块、实时状态灯 |
| **A5** | **轻新粗野 Soft Neo-Brutalism** | 交互测验、抽奖/决策小工具、趣味清单、创意脑暴 | 低噪奶油/浅彩底 + \`2px solid var(--ink)\` 描边 + 硬偏移阴影 \`4px 4px 0 var(--ink)\` | 粗体无衬线、3D 积木机械按压按钮 |
| **A6** | **静谧自然 Botanical Calm** | 护眼长时学习页、日程/习惯追踪、舒缓清单 | 低蓝光鼠尾草/燕麦纸底 + 轻柔双氛围光 + 20px 温润圆角 + 极轻暖色弥散阴影 | 柔和节奏、轻柔弹簧浮起、低刺激层级 |

## 3. 五条不可妥协的硬约束
1. **单文件零外链**：CSS、JS、SVG 图标、图表全部内联；零 CDN、零外链字体、零外链图片，断网与本地双击秒开。
2. **体积与沙箱安全**：目标 \`< 300KB\`；页面可能在 KY 独立源 iframe 中渲染，**禁止访问 \`window.parent\` / \`top\`**；刷新后能从默认状态恢复，不把 \`localStorage\` 当持久化主库，使用 \`localStorage\` 必须包 \`try/catch\`。
3. **无模糊层级铁律**：**严禁依赖 \`backdrop-filter: blur(...)\` 表达层次**；层次只用色阶差、1px 边框、顶部内高光、纯 CSS 底纹与阴影构建。
4. **移动与平板优先**：含 \`viewport\` meta；窄屏零横向溢出（表格包 \`overflow-x: auto\`，图片/SVG/Canvas \`max-width: 100%\`）；可点击控件热区 \`>= 44×44px\`；所有控件有 \`:focus-visible\` 焦点环。
5. **无障碍与克制动效**：正文对比度 \`>= 4.5:1\`（大字/图标 \`>= 3:1\`），不只靠颜色传达状态；动效只用 \`transform\` / \`opacity\` 等合成属性，支持 \`@media (prefers-reduced-motion: reduce)\`；严禁 \`alert() / confirm() / prompt()\`。

## 4. 按需读取参考手册（生成前用 \`read_file\` 读取，路径相对工作区根）
- \`skills/html-design-craft/references/palettes.md\`：8 套 WCAG 校验色板（6 浅 + 2 深）完整 CSS Token、60-30-10、4 种零外链纯 CSS 背景底纹、深色与色盲友好规则。**生成完整页面前必读。**
- \`skills/html-design-craft/references/layouts.md\`：4 套差异化版式（非对称社论流 / 非等宽 Bento / 双栏交互工作台 / 叙事时间轴）、响应式折叠、字体与间距系统、零外链图表审美。**复杂版式或数据页必读。**
- \`skills/html-design-craft/references/motion-and-controls.md\`：4 套按钮物理手感、\`linear()\` 弹簧降级、滑动胶囊 Tab、按钮状态闭环、Toast、滚动进度条、输入/滑块精细态。**含交互控件时必读。**
- \`skills/html-design-craft/references/vocab-reader.md\`：英语文章精读 HTML 的 KY 词库标注模板（\`#ky-vocab-data\` 注入、TreeWalker 高亮器、筛选胶囊、词卡浮层与词汇总览表）。**英语文章精读/词库标注 HTML 必读。**

## 5. 交互与图表底线
- 页面里的每一个按钮、Tab、搜索框、滑块必须接通原生 JS 状态更新，不留空壳；按钮写具体动作（「测算复利」「复制清单」），禁止「提交」「主操作」。
- 按钮必须有 \`:hover\`（仅 \`@media (hover: hover)\` 下）、\`:active\` 物理反馈、\`:focus-visible\` 焦点环；点击后原地给出状态反馈（如「已复制 ✓」）与轻量 Toast。
- 图表用原生 SVG/CSS/Canvas：网格线透明度约 0.12，去冗余外框与图例，数据少于 8 项直接标值；KPI/表格数值加 \`font-variant-numeric: tabular-nums\`；提供 hover 高亮与轻量 Tooltip，并至少 1 个筛选或排序交互；双系列用蓝 + 橙/铜，不只红绿区分。

## 6. 反「AI 模板味」10 条红线（交付前自检）
1. 禁止万能三卡阵：不把一切需求做成「居中标题 + 三张等宽卡片 + 底部主按钮」。
2. 禁止滥用全大写小标与无意义胶囊标签：不需要分类时，不给每个标题上方硬塞 \`.eyebrow\`，不给每张卡左上角贴彩色 tag。
3. 禁止卡片套卡片：容器嵌套不超过两层，优先用留白、字号差与 1px 细线建立层级。
4. 禁止标题单字炫技：不要把标题里某一个词强行斜体、加粗或标色来假装设计感。
5. 禁止死按钮：可点击元素必须有 hover / active / focus-visible 与真实行为。
6. 禁止 AI 蓝紫渐变套壳：默认禁止白底或黑底配紫蓝渐变、霓虹紫按钮。
7. 禁止强调色泛滥：同一屏主强调色面积不超过 10%，每屏最多 1 个主 CTA。
8. 禁止空泛文案与套话：按钮写具体动作，页面底部不写「本页面由 AI 生成」或无意义免责声明。
9. 禁止死白与纯黑：深色不用 \`#000\` / \`#fff\`，浅色不用大片刺眼纯白配低对比浅灰字。
10. 禁止假交互与编造数据：所有控件必须生效；未提供的数据明确标注「示例」，不伪造来源与统计结论。

## 7. 交付与验证流程
0. 若用户要求英语文章精读/词库标注 HTML：必须先调用 \`match_ky_vocab\` 获取权威命中词表，再按 \`references/vocab-reader.md\` 模板注入 \`#ky-vocab-data\` 并内置 TreeWalker 高亮器；若返回 \`available: false\`，引导用户先在 KY 同步词库，不要硬造标注。
1. 先读上述对应参考文件，再写完整 HTML（含 \`<!doctype html>\`、\`lang\`、\`viewport\`、完整样式与脚本）。
2. 用 \`generate_document({ format: 'html', path, content })\` 写入工作区（如 \`pages/xxx.html\`），不要只在聊天里贴代码片段。
3. 若工具清单有 \`preview_workspace_html\`、\`browser_console\`、\`browser_screenshot\`：先打开预览 → 查控制台无报错 → 看截图确认无白屏/错位/横向溢出 → 必要时用 \`browser_eval\` 点击验证核心交互，再交付；否则如实说明未做浏览器实测。
4. 用户要在 KY 查看时调用 \`send_file_to_ky({ path })\`。
5. 最终回复只给：产物路径、所选原型/色板/记忆点一句话、如何交互；不要复述整段代码。
`

export const BUILTIN_HTML_CRAFT_FILES: Record<string, string> = {
  'references/palettes.md': `# 配色与底纹手册（references/palettes.md）

## 1. 选色规则

- **按题材主动切换**：除非用户明确要求与 KY/VC 同款暖纸风，否则不要默认暖纸铜红；同一用户连续生成不同页面时，主动轮换色板与明暗主题。
- **用户约束优先**：用户明确给出的品牌色、参考配色或既有设计系统是硬约束，只在其缺失的维度上补全，不覆盖。
- **60-30-10 比例**：约 60% 底色/背景（\`--bg\`）+ 30% 表面与文字（\`--surface\` / \`--surface-2\` / \`--ink\`）+ 10% 强调色（\`--accent\` / \`--accent-ink\`）。强调色只给主按钮、当前激活态、核心指标与关键状态，单屏面积不超过 10%，一屏最多 1 个主 CTA。
- **对比度底线**：正文与底色对比度 \`>= 4.5:1\`，大字/图标/边框 \`>= 3:1\`。下方 8 套色板的全部文字组合均已按 \`--bg\` 与 \`--surface\` 双背景校验 \`>= 4.5:1\`。

## 2. 八套完整 CSS Token（6 浅 + 2 深）

将对应块复制到 \`:root\` 或 \`:root[data-palette="..."]\`；\`--ambient-1/2\` 供双氛围光底纹使用，可替换为近似色。

\`\`\`css
/* 1) 暖纸铜红 · Editorial Paper（与 KY/VC 同源，仅在合适题材或用户指定时使用） */
:root[data-palette="warm-paper"] {
  --bg: #f4f0e7; --surface: #fffdf8; --surface-2: #ebe4d6;
  --ink: #26221c; --ink-soft: #4d463b; --muted: #6b6254;
  --line: rgba(110, 88, 62, 0.16);
  --accent: #a8503f; --accent-ink: #8a3f31; --accent-soft: rgba(168, 80, 63, 0.10); --on-accent: #fffdf8;
  --ok: #2a7950; --warn: #a3580d; --danger: #b5483a;
  --ambient-1: rgba(214, 178, 148, 0.38); --ambient-2: rgba(186, 196, 182, 0.32);
}

/* 2) 雾蓝石灰 · Swiss Bento / 冷静数据报告 */
:root[data-palette="mist-slate"] {
  --bg: #eef2f6; --surface: #fbfcfd; --surface-2: #e2e8f0;
  --ink: #1b2430; --ink-soft: #3c4858; --muted: #5a6778;
  --line: rgba(71, 85, 105, 0.16);
  --accent: #2f648a; --accent-ink: #224d6c; --accent-soft: rgba(47, 100, 138, 0.10); --on-accent: #ffffff;
  --ok: #1f7a5c; --warn: #a25a07; --danger: #c03e3e;
  --ambient-1: rgba(160, 188, 214, 0.35); --ambient-2: rgba(196, 206, 220, 0.32);
}

/* 3) 燕麦焦糖 · 温润手账 / 复盘计划 */
:root[data-palette="oat-caramel"] {
  --bg: #f6f1e6; --surface: #fffdf6; --surface-2: #ece3d0;
  --ink: #2b2419; --ink-soft: #504535; --muted: #6e6250;
  --line: rgba(130, 106, 74, 0.18);
  --accent: #8a5a2b; --accent-ink: #6d451e; --accent-soft: rgba(138, 90, 43, 0.11); --on-accent: #fffdf6;
  --ok: #35794f; --warn: #9e5c0a; --danger: #b8443a;
  --ambient-1: rgba(222, 190, 146, 0.36); --ambient-2: rgba(206, 190, 166, 0.30);
}

/* 4) 护眼鼠尾草 · Botanical Calm / 长时学习护眼 */
:root[data-palette="sage-calm"] {
  --bg: #e8efe2; --surface: #f7fbf3; --surface-2: #dae5d2;
  --ink: #212e23; --ink-soft: #3d4f40; --muted: #596c5c;
  --line: rgba(68, 98, 74, 0.18);
  --accent: #3d6e4c; --accent-ink: #2c5539; --accent-soft: rgba(61, 110, 76, 0.11); --on-accent: #f7fbf3;
  --ok: #2e7648; --warn: #975b0e; --danger: #b5473c;
  --ambient-1: rgba(166, 196, 158, 0.36); --ambient-2: rgba(198, 214, 180, 0.32);
}

/* 5) 报刊黑白 + 朱砂红 · 极简瑞士社论 */
:root[data-palette="swiss-press"] {
  --bg: #f6f5f2; --surface: #ffffff; --surface-2: #eae8e3;
  --ink: #141413; --ink-soft: #3a3936; --muted: #62605b;
  --line: rgba(20, 20, 19, 0.14);
  --accent: #c83226; --accent-ink: #9f2319; --accent-soft: rgba(200, 50, 38, 0.09); --on-accent: #ffffff;
  --ok: #1f7349; --warn: #a25e0e; --danger: #b8291e;
  --ambient-1: rgba(214, 210, 200, 0.30); --ambient-2: rgba(226, 224, 218, 0.25);
}

/* 6) 奶油杏 + 钴蓝 · Soft Neo-Brutalism / 趣味交互与测验 */
:root[data-palette="cream-cobalt"] {
  --bg: #faf6eb; --surface: #fffef9; --surface-2: #f1e9d2;
  --ink: #181a20; --ink-soft: #383d4a; --muted: #5b6172;
  --line: #181a20;
  --accent: #2451c7; --accent-ink: #1a3d9c; --accent-soft: rgba(36, 81, 199, 0.11); --on-accent: #ffffff;
  --ok: #1d7a4c; --warn: #af5700; --danger: #c43131;
  --ambient-1: rgba(244, 220, 160, 0.40); --ambient-2: rgba(176, 198, 236, 0.30);
}

/* 7) 暖炭琥珀 · Obsidian Studio（深色） */
:root[data-palette="obsidian-amber"] {
  --bg: #181614; --surface: #221f1c; --surface-2: #2c2824;
  --ink: #efeae1; --ink-soft: #c4bbb0; --muted: #9a9084;
  --line: rgba(239, 234, 225, 0.12);
  --accent: #e59b4c; --accent-ink: #f0b672; --accent-soft: rgba(229, 155, 76, 0.15); --on-accent: #181614;
  --ok: #68b885; --warn: #e5a94e; --danger: #e26d63;
  --ambient-1: rgba(229, 155, 76, 0.16); --ambient-2: rgba(120, 104, 86, 0.18);
}

/* 8) 深石板青 · Obsidian Studio / Technical Blueprint（深色） */
:root[data-palette="midnight-cyan"] {
  --bg: #11161d; --surface: #18202b; --surface-2: #212c3b;
  --ink: #e8eef5; --ink-soft: #b6c2d1; --muted: #8896a8;
  --line: rgba(232, 238, 245, 0.12);
  --accent: #4fb3c8; --accent-ink: #7bcbe0; --accent-soft: rgba(79, 179, 200, 0.15); --on-accent: #0f151c;
  --ok: #59be8c; --warn: #e4ad52; --danger: #e4726b;
  --ambient-1: rgba(79, 179, 200, 0.16); --ambient-2: rgba(42, 74, 110, 0.24);
}
\`\`\`

### 原型 → 推荐色板路由
| 视觉原型 | 首选色板 | 备选 / 变化 |
| :--- | :--- | :--- |
| A1 暖纸报刊 | \`warm-paper\` / \`oat-caramel\` | \`swiss-press\`（更冷静的报刊感） |
| A2 瑞士 Bento | \`mist-slate\` | \`swiss-press\`、\`midnight-cyan\`（深色数据看板） |
| A3 暗黑工坊 | \`obsidian-amber\` | \`midnight-cyan\` |
| A4 精密蓝图 | \`midnight-cyan\` | \`mist-slate\`、\`swiss-press\` |
| A5 轻新粗野 | \`cream-cobalt\` | \`warm-paper\` 作低噪底，仍用粗描边与硬阴影 |
| A6 静谧自然 | \`sage-calm\` | \`oat-caramel\` |

同一用户连续生成多个页面时，优先换一套色板与明暗气质，避免每页都是米黄底 + 铜红按钮。

## 3. 深色模式与可访问性规则

- **禁用纯黑纯白**：深色背景不用 \`#000000\`，正文不用刺眼的 \`#ffffff\`（用 \`--ink\` 柔白）；浅色不要大片纯白配 \`#999\` 以下低对比灰字。
- **用表面亮度表达层级**：深色下浮起元素用更亮的 \`--surface-2\` / 更高亮度背景和 1px 浅描边（\`inset 0 1px 0 rgba(255,255,255,.06)\`），不要用更黑的投影假装层级。
- **降低饱和度**：深色下的强调色比浅色版本更柔，避免高饱和霓虹；\`--on-accent\` 用深色文字（如 \`#181614\`）配亮强调色。
- **\`color-scheme\` 对齐**：浅色块设置 \`color-scheme: light\`，深色块设置 \`color-scheme: dark\`，避免原生控件/滚动条配色冲突。
- **状态不只靠颜色**：成功/警告/错误必须同时给图标或文字（\`✓\` / \`!\` / \`×\`），并保证图标与文字对比度。
- **色盲友好图表**：双系列优先「蓝 + 橙/铜」（浅色如 \`#2f648a\` + \`#a25a07\`，深色如 \`#4fb3c8\` + \`#e5a94e\`），不要只用红/绿区分。
- **可选主题切换**：如页面提供明暗切换，用 \`data-palette\` 在对应色板间切换，按钮文案明确写「切换深色 / 切换浅色」，并用 \`aria-pressed\` 同步状态；\`localStorage\` 读取/写入必须包 \`try/catch\`，失败时回退默认值。

## 4. 四种零外链纯 CSS 背景底纹（按原型选配一种，不要全部叠加）

\`\`\`css
/* ① 柔和双氛围光晕（A1 暖纸 / A6 鼠尾草 / 燕麦手账） */
body { background: var(--bg); }
body::before {
  content: ""; position: fixed; inset: 0; z-index: -1; pointer-events: none;
  background:
    radial-gradient(52rem 34rem at 8% -12%, var(--ambient-1), transparent 62%),
    radial-gradient(44rem 30rem at 96% 4%, var(--ambient-2), transparent 60%);
}

/* ② 精密坐标点阵（A4 蓝图 / 工程工具） */
body::before {
  content: ""; position: fixed; inset: 0; z-index: -1; pointer-events: none;
  background-image: radial-gradient(var(--line) 1px, transparent 1px);
  background-size: 20px 20px; opacity: 0.75;
}

/* ③ 建筑细网格（A2 瑞士 Bento / 报刊数据页，极低透明度） */
body::before {
  content: ""; position: fixed; inset: 0; z-index: -1; pointer-events: none;
  background-image:
    linear-gradient(to right, var(--line) 1px, transparent 1px),
    linear-gradient(to bottom, var(--line) 1px, transparent 1px);
  background-size: 32px 32px; opacity: 0.4;
}

/* ④ 极轻纸纹噪点（A1 报刊 / A6 手账，内联 SVG 不足 300 字节） */
body::after {
  content: ""; position: fixed; inset: 0; z-index: -1; pointer-events: none;
  opacity: 0.035; background-size: 160px 160px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
}
\`\`\`

选择建议：
- A1 暖纸报刊：① 或 ① + ④（二选一为主，噪点只做极轻叠加）；不要加网格。
- A2 瑞士 Bento：③ 建筑细网格，或纯 \`--bg\` 保持冷静。
- A3 暗黑工坊：纯 \`--bg\` + 顶部微亮描边 + 1px 线条，不加噪点。
- A4 精密蓝图：② 坐标点阵（最匹配）。
- A5 轻新粗野：纯低噪奶油底 + 粗描边硬阴影，不加底纹。
- A6 静谧自然：① 双氛围光，避免深色重阴影。

## 5. 材质与阴影参考

\`\`\`css
/* 浅色纸感表面：顶部内高光 + 轻暖阴影 */
.surface {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 18px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.7), 0 6px 22px -12px rgba(62, 48, 28, 0.18);
}

/* 深色表面：用亮度递进 + 顶边微亮表达层级 */
[data-palette="obsidian-amber"] .surface,
[data-palette="midnight-cyan"] .surface {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 14px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 14px 32px -18px rgba(0, 0, 0, 0.55);
}
\`\`\`

- 边界只用 \`1px\`（轻粗野用 \`2px solid var(--ink)\`），不要同一页面混用 3 种以上圆角；控件、卡片、胶囊各司其职。
- 强调色用于按钮背景时，文字必须用 \`--on-accent\`；用于浅底标签时用 \`--accent-ink\` + \`--accent-soft\`。
- 不要用大段渐变文字、彩虹描边或玻璃拟态装饰；颜色服务于层级、状态与可读性。
`,
  'references/layouts.md': `# 版式、排版与图表手册（references/layouts.md）

> 本手册只提供**结构原型与约束**，不提供写死 DOM 的整页模板。先按内容选择 1 种版式，再根据真实信息组织内容；不要把下面任何骨架原样填成「标题 + 三卡 + 按钮」。

## 1. 非对称社论流（Editorial Flow）

**适合**：长篇指南、读书精读、复盘分析、人文科普、深度报告。  
**核心**：左对齐阅读流 + 右侧吸顶边注；用留白、字号差、细分割线建立节奏，禁止强行切成三列均分卡片。

\`\`\`text
┌──────────────────────────────────────────────────────────────┐
│  栏目/日期（只有真实需要时才出现）                              │
│  大标题（左对齐，2 行以内最佳）                                 │
│  一句导语（≤ 2 行，宽度 ≤ 62ch）                               │
├──────────────────────────────────────────┬───────────────────┤
│  正文 8fr，单行 ≤ 72ch                    │  边注 4fr          │
│  § 小节标题 / 段落 / 引文 / 图表          │  position: sticky  │
│  左竖线引文块 / 内联注脚                  │  目录 / 关键结论    │
│                                          │  来源或下一步       │
└──────────────────────────────────────────┴───────────────────┘
\`\`\`

\`\`\`css
.page { width: min(1120px, 100%); margin-inline: auto; padding: clamp(20px, 4vw, 48px) clamp(16px, 4vw, 32px) 64px; }
.editorial { display: grid; grid-template-columns: minmax(0, 8fr) minmax(230px, 4fr); gap: clamp(24px, 4vw, 56px); align-items: start; }
.prose { max-width: 72ch; }
.prose p { line-height: 1.8; }
.aside { position: sticky; top: 24px; display: grid; gap: 16px; }
@media (max-width: 860px) {
  .editorial { grid-template-columns: 1fr; }
  .aside { position: static; order: -1; }
}
\`\`\`

细节配方：
- 标题用衬线字体族（见第 5 节），字重 600–700，行长控制在 18–24 字；正文 15.5–16px，行高 1.75–1.85。
- 引文块：\`border-left: 3px solid var(--accent); padding: 4px 0 4px 18px; color: var(--ink-soft);\`，不要做成圆角卡片。
- 链接用下方第 6 节 \`motion-and-controls.md\` 的「社论下划线滑入」样式。
- 分割线用 \`1px solid var(--line)\`，只在小节间使用；不要每段都加线。
- 边注在移动端折叠到正文上方或末尾，不能横向溢出。

## 2. 非等宽 Bento 看板（Asymmetric Bento）

**适合**：多方案对比、学习统计、KPI 看板、产品功能总览。  
**核心**：不同重要性的内容占不同面积；主卡 \`span 7\` + 副卡 \`span 5\` + 小数据格，不要所有格子一样大。

\`\`\`text
┌──────────────────────────────────────────────────────────────┐
│  标题（紧凑）                         [ 滑动胶囊 Tab / 筛选 ]   │
├───────────────────────────────────┬──────────────────────────┤
│  核心洞察 span 7                   │  关键指标 span 5          │
│  一句话结论 + 一个小图表            │  等宽大数字 + 变化说明     │
├───────────────┬───────────────────┼──────────────────────────┤
│ 数据格 span 4  │ 数据格 span 4      │ 数据格 span 4             │
└───────────────┴───────────────────┴──────────────────────────┘
\`\`\`

\`\`\`css
.bento { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 12px; }
.bento > * { min-width: 0; }
.bento .hero { grid-column: span 7; }
.bento .side { grid-column: span 5; }
.bento .cell { grid-column: span 4; }
.bento .cell-wide { grid-column: span 6; }
@media (max-width: 760px) {
  .bento { grid-template-columns: 1fr; }
  .bento > * { grid-column: 1 / -1 !important; }
}
\`\`\`

细节配方：
- 间距以 8px 为基准（4 / 8 / 12 / 16 / 24 / 32 / 48 / 64），卡片内边距 18–24px，不要挤出多余空白。
- 每张卡只承担一个信息任务：一个结论、一个指标、一张图或一个操作；卡内不要套第二层卡。
- 数字统一 \`font-variant-numeric: tabular-nums;\`，大数字 28–40px / 紧凑标题 20–24px；正文 13.5–15px。
- 图标用内联 SVG，同一套线宽（1.5–2px）；不要彩色 emoji 满屏。
- 多视图切换用 \`motion-and-controls.md\` 的「滑动胶囊 Tab」，并同步 \`aria-selected\`。

## 3. 双栏交互工作台（Split Interactive Workbench）

**适合**：计算器、公式/算法演示、交互模拟器、配色或排版实验台、参数调节工具。  
**核心**：左侧紧凑控制台 + 右侧实时主舞台；移动端改为「上舞台 + 下控制」。

\`\`\`text
┌───────────────────┬──────────────────────────────────────────┐
│ 参数控制台         │  实时主舞台                               │
│ 滑块 + 数值读数    │  SVG / Canvas 图解、结果摘要、导出按钮     │
│ 开关 / 预设按钮    │  状态指示（纯 CSS 圆点 + 文字）            │
│ 重置               │                                          │
└───────────────────┴──────────────────────────────────────────┘
\`\`\`

\`\`\`css
.workbench { display: grid; grid-template-columns: minmax(260px, 320px) minmax(0, 1fr); gap: 20px; align-items: start; }
.controls { position: sticky; top: 20px; display: grid; gap: 16px; }
.stage { min-width: 0; }
@media (max-width: 820px) {
  .workbench { grid-template-columns: 1fr; }
  .controls { position: static; order: 2; }
  .stage { order: 1; }
}
\`\`\`

细节配方：
- 每个滑块必须可视化：\`<label for="...">\` + \`<input type="range">\` + 等宽数字 \`<output>\` 同步更新；控件热区至少 44px。
- 公式/状态灯用文字同步说明，不只靠颜色；Canvas 需处理 \`devicePixelRatio\` 且设置 \`aria-label\` 或旁边给出文字结论。
- 预设按钮（如「保守 / 平衡 / 激进」）可直接改变参数并同步重绘；导出/复制按钮做成 \`motion-and-controls.md\` 的状态闭环。
- 主舞台不要塞满控件；让图形与一个核心结果成为视觉中心。

## 4. 叙事时间轴 / 分步向导（Guided Steps / Timeline）

**适合**：操作手册、备考路线图、事件复盘、交互式清单。  
**核心**：只有内容真的是「顺序步骤」时才编号；左侧连接线 + 节点 + 可勾选/展开步骤，顶部实时完成度。

\`\`\`css
.steps { list-style: none; margin: 0; padding: 0; position: relative; }
.steps::before { content: ""; position: absolute; left: 17px; top: 10px; bottom: 10px; width: 2px; background: var(--line); }
.step { position: relative; padding: 0 0 28px 52px; }
.step::before {
  content: attr(data-step); position: absolute; left: 0; top: 0;
  width: 36px; height: 36px; border-radius: 999px;
  display: grid; place-items: center;
  background: var(--surface); border: 1px solid var(--line);
  font: 600 13px/1 var(--font-mono); font-variant-numeric: tabular-nums;
  transition: background 0.2s ease, color 0.2s ease, border-color 0.2s ease;
}
.step.is-done::before { background: var(--accent); color: var(--on-accent); border-color: transparent; }
.step-head { display: flex; align-items: center; gap: 10px; min-height: 44px; }
.step-body { display: grid; gap: 8px; padding-top: 6px; }
.step-body[hidden] { display: none; }
\`\`\`

\`\`\`html
<ol class="steps">
  <li class="step" data-step="1">
    <div class="step-head">
      <h3>确认真题年份与题型</h3>
      <button class="step-toggle" type="button" aria-expanded="true" aria-controls="step-1-body">收起</button>
    </div>
    <div class="step-body" id="step-1-body">……</div>
  </li>
</ol>
\`\`\`

细节配方：
- 顶部完成度条用真实已完成步骤数计算 \`width\` / \`aria-valuenow\`，并同步文字「2 / 5 已完成」。
- 勾选/展开按钮必须可键盘操作、有 \`aria-expanded\` / \`aria-pressed\`，状态改变时更新顶部进度。
- 若内容不是顺序（只是并列要点），改回普通列表或表格，不要用 01 / 02 / 03 装饰。
- 时间轴/步骤描述保持短句，长解释可以放在可展开区域，默认展开首项即可。

## 5. 字体、字号与间距系统

### 系统字体栈（零外链，不用 Google Fonts / \`@import\` / \`<link>\`）
\`\`\`css
:root {
  --font-serif: "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "STSong", Georgia, "Times New Roman", serif;
  --font-sans: "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif;
  --font-mono: ui-monospace, "SFMono-Regular", "Cascadia Mono", "JetBrains Mono", Consolas, monospace;
}
\`\`\`

### 角色搭配与层级
| 字体角色 | 适用原型 | 用法要点 |
| :--- | :--- | :--- |
| 衬线杂志感 | A1 暖纸报刊、A2 报刊黑白 | 用于大标题与引言；正文可用无衬线保证屏幕清晰度；行高略宽（1.8） |
| 无衬线现代 | A2 瑞士 Bento、A3 暗黑工坊、A4 蓝图 | 紧凑标题 + 清晰正文；靠字重（400/600/700）、字号与间距制造层级 |
| 等宽工程感 | A3 代码工具、A4 参数读数 | 只用于数字、参数、代码、小标签，不要整页正文用等宽 |
| 温润无衬线 | A5 轻新粗野、A6 静谧自然 | 粗体标题 + 舒展正文；A6 减少强对比与高饱和色 |

### 字号与间距起点（按内容微调，不必逐项照抄）
\`\`\`css
:root {
  --text-display: clamp(28px, 4.4vw, 46px);
  --text-h2: clamp(20px, 2.6vw, 28px);
  --text-h3: 17px;
  --text-body: 15.5px;
  --text-small: 13px;
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px;
  --space-5: 24px; --space-6: 32px; --space-7: 48px; --space-8: 64px;
  --radius-control: 11px; --radius-card: 18px; --radius-pill: 999px;
}
body {
  margin: 0; font-family: var(--font-sans); font-size: var(--text-body); line-height: 1.7;
  color: var(--ink); background: var(--bg); -webkit-font-smoothing: antialiased;
}
\`\`\`

硬规则：
- 主标题 \`clamp(26px, 4.2vw, 44px)\` 左右，正文 15–16px，二者至少拉开 1.8 倍层级；不要整页 16px 平铺。
- 正文单行 60–75ch（约 \`< 80ch\`），中文长文左对齐；只有短标题/数字卡片可居中，绝不整段居中。
- 不使用「标题里单独一个词斜体/变色」、无意义全大写小标、装饰性编号（01/02/03 仅在真实顺序中使用）。
- \`font-variant-numeric: tabular-nums\` 用于 KPI、表格、坐标刻度、时间与参数读数。
- 响应式防溢出基线：
\`\`\`css
*, *::before, *::after { box-sizing: border-box; }
img, svg, canvas { max-width: 100%; display: block; }
img { height: auto; }
.table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.grid > *, .bento > *, .workbench > * { min-width: 0; }
\`\`\`

## 6. 零外链数据可视化与图表审美

- **只用原生能力**：SVG、CSS、Canvas 全部内联，零图表库、零外链脚本；图为信息服务，不加 3D、倒影、彩虹色。
- **去噪**：网格线透明度约 \`0.12\`，去掉多余外框、背景块与冗余图例；数据点少于 8 项时直接把数值标在柱顶/点旁。
- **数字对齐**：KPI、表格数值、坐标刻度统一 \`font-variant-numeric: tabular-nums\`；单位与小数位保持一致。
- **交互增强**：SVG 柱/折线元素加 \`:hover\` 高亮与轻量 Tooltip（可用 \`<title>\` + 自绘提示框），并提供至少 1 个筛选、排序或切换让图表「活起来」；Tab 切换同步 \`aria-selected\` 并更新图表数据。
- **可访问性**：图表容器加 \`role="img"\` 与完整 \`aria-label\`（写清指标、单位、结论），下面可折叠放置数据表 \`<details>\` 作为等价文本；颜色不只靠红绿，双系列用蓝 + 橙/铜。
- **零依赖 CSS 条形图起点**：

\`\`\`html
<div class="bar-row">
  <span class="bar-label">手写延迟</span>
  <div class="bar-track" role="img" aria-label="手写延迟 22 毫秒，越低越好">
    <div class="bar-fill" style="--v: 0.34"></div>
  </div>
  <span class="bar-val">22 ms</span>
</div>
\`\`\`

\`\`\`css
.bar-row { display: grid; grid-template-columns: 8.5rem minmax(0, 1fr) 4rem; align-items: center; gap: 12px; }
.bar-label { font-size: 13px; color: var(--ink-soft); }
.bar-track { height: 10px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
.bar-fill { height: 100%; width: 100%; border-radius: inherit; background: var(--accent); transform: scaleX(var(--v)); transform-origin: left; transition: transform 0.35s var(--ease-out); }
.bar-val { text-align: right; font-size: 13px; font-variant-numeric: tabular-nums; color: var(--ink); }
@media (prefers-reduced-motion: reduce) { .bar-fill { transition: none; } }
\`\`\`

- 图表刷新时同步更新 \`aria-label\` 与数值文本；无真实数据时明确写「示例数据」，不要编造统计来源。
- **交付前版式自检**：360px 宽度下无横向滚动；可点击控件不小于 44×44px；无文字被固定高度裁切；层级不超过两层卡片；手机端先看到核心结论或主舞台。
`,
  'references/motion-and-controls.md': `# 动效与控件手感手册（references/motion-and-controls.md）

> 目标：让页面从「静态排版」升级为「有手感的交互作品」。所有方案只用原生 CSS + 少量原生 JS，零依赖、零外链。**动效必须有理由**（反馈 / 状态指示 / 空间一致性 / 解释变化），高频操作与键盘触发动作直接瞬时响应，不加动画。

## 1. 动效基线

- **只动画合成属性**：优先 \`transform\` / \`opacity\`（辅以 \`box-shadow\` / \`border-color\` / \`background-color\`），不要动画 \`width\` / \`height\` / \`margin\` / \`top\` / \`left\`。
- **时长参考**：按钮按压反馈 100–160ms；hover / 小浮层 150–200ms；下拉与切换 150–250ms；模态 / 抽屉 200–500ms；首屏错峰入场总时长 ≤ 450ms。UI 动效尽量 \`< 300ms\`。
- **缓动方向**：进入 / 退出用 \`ease-out\`（快出慢停，更跟手）；屏内位移用 \`ease-in-out\`；颜色 / hover 用 \`ease\`；匀速循环才用 \`linear\`；**不要给 UI 用 \`ease-in\`**（起步慢，显得迟钝）。
- **频繁触发用 transition**：按钮、开关、Toast 等可能被快速重复点击的元素用 \`transition\`（可从当前值平滑重定向），不要用每次从头播放的 \`@keyframes\`。
- **悬停隔离**：所有 \`:hover\` 样式包在 \`@media (hover: hover) and (pointer: fine)\` 内，避免触屏粘滞。
- **减弱动效**：必须提供 \`@media (prefers-reduced-motion: reduce)\` 兜底（见第 6 节），保留即时颜色/文字状态反馈，去掉位移与循环动画。

### 缓动 Token 与 \`linear()\` 弹簧降级

\`\`\`css
:root {
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);           /* 编辑级顺滑减速 */
  --ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);    /* 全浏览器兼容的弹性过冲 */
  /* 现代浏览器采样弹簧；旧内核自动回退到 --ease-spring */
  --ease-bounce: linear(0, 0.009, 0.035 2.1%, 0.141, 0.281 6.7%, 0.723 12.9%, 0.938 16.7%, 1.017, 1.077, 1.121, 1.149 24.3%, 1.159, 1.163, 1.161, 1.154 29.9%, 1.129 32.8%, 1.051 39.6%, 1.017 43.1%, 0.991, 0.977 51%, 0.974 53.8%, 0.975 57.1%, 0.997 69.8%, 1.003 76.9%, 1.004 83.8%, 1);
}

/* 用法：先写兼容回退，再用 @supports 渐进增强 */
.spring { transition: transform 0.32s var(--ease-spring); }
@supports (transition-timing-function: linear(0, 1)) {
  .spring { transition-timing-function: var(--ease-bounce); }
}
\`\`\`

### 全局焦点与触摸热区

\`\`\`css
:where(button, a[href], input, select, textarea, summary, [tabindex]):focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
  border-radius: 6px;
}
button, [role="button"], a[href], input, select, textarea { min-height: 44px; }
button, [role="button"] { font: inherit; cursor: pointer; }
button:disabled { opacity: 0.5; cursor: not-allowed; transform: none !important; box-shadow: none !important; }
\`\`\`

## 2. 四套差异化按钮手感（按视觉原型匹配，严禁静态死按钮）

### 样式 1：物理轻抬 + 弹性按压（Tactile Press · A1 暖纸 / A2 Bento / A6 自然）
\`\`\`css
.btn-tactile {
  min-height: 44px; padding: 0 18px; border-radius: 11px; cursor: pointer;
  border: 1px solid var(--line); background: var(--surface); color: var(--ink);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06), 0 4px 10px -4px rgba(0, 0, 0, 0.10);
  transition: transform 0.2s var(--ease-spring), box-shadow 0.2s var(--ease-out), border-color 0.18s ease;
}
@media (hover: hover) and (pointer: fine) {
  .btn-tactile:hover { transform: translateY(-2px); border-color: var(--accent); box-shadow: 0 8px 18px -6px rgba(0, 0, 0, 0.16); }
}
.btn-tactile:active { transform: translateY(1px) scale(0.97); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12); transition-duration: 0.08s; }
\`\`\`

### 样式 2：3D 积木实体机械按压（Hard-Shadow Push · A5 轻新粗野 / 趣味工具）
\`\`\`css
.btn-brutal {
  min-height: 44px; padding: 0 20px; border-radius: 10px; font-weight: 700; cursor: pointer;
  border: 2px solid var(--ink); background: var(--accent); color: var(--on-accent);
  box-shadow: 0 4px 0 var(--ink);
  transition: transform 0.12s var(--ease-out), box-shadow 0.12s var(--ease-out);
}
@media (hover: hover) and (pointer: fine) {
  .btn-brutal:hover { transform: translateY(-1px); box-shadow: 0 5px 0 var(--ink); }
}
.btn-brutal:active { transform: translateY(3px); box-shadow: 0 1px 0 var(--ink); }
\`\`\`

### 样式 3：暗黑微光扫过（Obsidian Shimmer · A3 暗黑工坊 / 科技展示）
\`\`\`css
.btn-glow {
  position: relative; overflow: hidden; min-height: 44px; padding: 0 20px; border-radius: 11px;
  border: 1px solid var(--accent-ink); background: var(--accent); color: var(--on-accent);
  font-weight: 600; cursor: pointer;
  transition: transform 0.18s var(--ease-spring), box-shadow 0.2s ease;
}
.btn-glow::after {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  transform: translateX(-120%) skewX(-20deg);
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.28), transparent);
  transition: transform 0.55s var(--ease-out);
}
@media (hover: hover) and (pointer: fine) {
  .btn-glow:hover { transform: translateY(-1.5px); box-shadow: 0 0 0 3px var(--accent-soft), 0 10px 22px -8px rgba(0, 0, 0, 0.5); }
  .btn-glow:hover::after { transform: translateX(120%) skewX(-20deg); }
}
.btn-glow:active { transform: scale(0.97); }
\`\`\`

### 样式 4：报刊下划线滑入（Editorial Link Button · A1 社论次操作）
\`\`\`css
.btn-editorial {
  display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 2px;
  position: relative; border: 0; background: transparent; color: var(--accent-ink);
  font-weight: 600; cursor: pointer; text-decoration: none;
}
.btn-editorial::after {
  content: ""; position: absolute; left: 0; right: 0; bottom: 8px; height: 2px;
  background: var(--accent); transform: scaleX(0); transform-origin: left;
  transition: transform 0.28s var(--ease-out);
}
@media (hover: hover) and (pointer: fine) {
  .btn-editorial:hover::after { transform: scaleX(1); }
}
.btn-editorial:active { transform: translateY(1px); }
\`\`\`

## 3. 按钮原地状态闭环 + 轻量 Toast（复制 / 重置 / 导出）

要求：点击后按钮原地切换为「已复制 ✓」（配合 \`--ok\` 描边或文字，不只变颜色），约 1.6s 后恢复；同时底部弹出自动消失的 Toast。**严禁 \`alert()\` / \`confirm()\` / \`prompt()\`**。

\`\`\`css
.btn.is-done { border-color: var(--ok); color: var(--ok); box-shadow: 0 0 0 3px var(--accent-soft); }
.toast {
  position: fixed; left: 50%; bottom: 24px; z-index: 60; pointer-events: none;
  transform: translate(-50%, 8px); opacity: 0;
  padding: 10px 16px; border-radius: 999px;
  background: var(--ink); color: var(--bg); font-size: 13px;
  box-shadow: 0 10px 26px -10px rgba(0, 0, 0, 0.4);
  transition: opacity 0.2s ease, transform 0.24s var(--ease-out);
}
.toast.is-show { opacity: 1; transform: translate(-50%, 0); }
\`\`\`

\`\`\`html
<button class="btn btn-tactile" type="button" data-done-label="已复制 ✓" data-copy="清单内容">复制清单</button>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
\`\`\`

\`\`\`js
const toast = document.getElementById('toast');
let toastTimer;
const showToast = (message) => {
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('is-show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-show'), 1800);
};
document.querySelectorAll('[data-done-label]').forEach((button) => {
  const idleLabel = button.textContent;
  let resetTimer;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy || '');
    } catch {
      showToast('当前环境不支持自动复制');
      return;
    }
    button.textContent = button.dataset.doneLabel;
    button.classList.add('is-done');
    showToast('已复制到剪贴板');
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      button.textContent = idleLabel;
      button.classList.remove('is-done');
    }, 1600);
  });
});
\`\`\`

> \`navigator.clipboard\` 在非安全上下文或部分 WebView 中可能不可用；\`try/catch\` 捕获后给明确提示，不要让按钮无反应。导出/重置按钮同理：用具体完成文案（「已重置」「已导出」）+ Toast，1.6s 后恢复。

## 4. 滑动胶囊分段器（Sliding Pill Tabs）

用于多视图 / 多模式切换：绝对定位胶囊承接激活态，同步 \`aria-selected\`、\`tabindex\` 与面板 \`hidden\`，支持左右方向键。

\`\`\`html
<div class="segmented" role="tablist" aria-label="视图切换">
  <span class="pill" aria-hidden="true"></span>
  <button role="tab" id="tab-a" aria-controls="panel-a" aria-selected="true" type="button">总览</button>
  <button role="tab" id="tab-b" aria-controls="panel-b" aria-selected="false" tabindex="-1" type="button">明细</button>
</div>
<section id="panel-a" role="tabpanel" aria-labelledby="tab-a">…</section>
<section id="panel-b" role="tabpanel" aria-labelledby="tab-b" hidden>…</section>
\`\`\`

\`\`\`css
.segmented {
  --segment-pad: 4px;
  --segment-gap: 2px;
  position: relative; display: inline-grid; grid-auto-flow: column; grid-auto-columns: 1fr;
  gap: var(--segment-gap); padding: var(--segment-pad);
  border-radius: 999px; background: var(--surface-2); border: 1px solid var(--line);
}
.segmented button {
  position: relative; z-index: 1; min-height: 44px; padding: 0 16px; border: 0; border-radius: 999px;
  background: transparent; color: var(--muted); font: inherit; cursor: pointer;
  transition: color 0.18s ease;
}
.segmented button[aria-selected="true"] { color: var(--ink); font-weight: 600; }
.segmented .pill {
  position: absolute; z-index: 0; top: var(--segment-pad); bottom: var(--segment-pad); left: var(--segment-pad);
  width: calc((100% - 2 * var(--segment-pad) - (var(--n, 2) - 1) * var(--segment-gap)) / var(--n, 2));
  border-radius: 999px;
  background: var(--surface); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), 0 4px 10px -4px rgba(0, 0, 0, 0.12);
  transform: translateX(calc(var(--i, 0) * (100% + var(--segment-gap))));
  transition: transform 0.24s var(--ease-spring);
}
\`\`\`

\`\`\`js
const segmented = document.querySelector('.segmented');
const tabList = segmented ? [...segmented.querySelectorAll('[role="tab"]')] : [];
if (segmented && tabList.length) {
  const tabs = tabList;
  segmented.style.setProperty('--n', String(tabs.length));
  const activate = (tab) => {
    segmented.style.setProperty('--i', String(Math.max(tabs.indexOf(tab), 0)));
    tabs.forEach((item) => {
      const selected = item === tab;
      item.setAttribute('aria-selected', String(selected));
      item.tabIndex = selected ? 0 : -1;
    });
    document.querySelectorAll('[role="tabpanel"]').forEach((panel) => {
      panel.hidden = panel.id !== tab.getAttribute('aria-controls');
    });
  };
  tabs.forEach((tab) => tab.addEventListener('click', () => activate(tab)));
  segmented.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const index = tabs.indexOf(document.activeElement);
    const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    next.focus();
    activate(next);
  });
  const initial = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
  if (initial) activate(initial);
}
\`\`\`

## 5. 入场、滚动动效与输入控件精细态

### 错峰入场（Staggered Reveal）
\`\`\`css
@keyframes rise-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
.stagger > * { animation: rise-in 0.26s var(--ease-out) both; animation-delay: calc(var(--i, 0) * 42ms); }
@media (prefers-reduced-motion: reduce) { .stagger > * { animation: none; } }
\`\`\`
- 只给首屏核心块用，最多 5–6 项（\`style="--i:0"\`…，总时长 ≤ 450ms）；不要每个 section 都 fade-up，也不给键盘高频操作加动画。

### 渐进增强滚动进度条与区块揭示（零 JS 成本）
\`\`\`css
.progress {
  position: fixed; inset: 0 0 auto 0; height: 3px; z-index: 60; pointer-events: none;
  background: var(--accent); transform: scaleX(0); transform-origin: 0 50%;
}
@supports (animation-timeline: scroll()) {
  .progress { animation: progress-grow linear both; animation-timeline: scroll(root block); }
  @keyframes progress-grow { from { transform: scaleX(0); } to { transform: scaleX(1); } }
}
@supports (animation-timeline: view()) {
  .reveal { animation: rise-in linear both; animation-timeline: view(); animation-range: entry 10% cover 30%; }
}
@media (prefers-reduced-motion: reduce) {
  .progress { animation: none; }
  .reveal { animation: none; }
}
\`\`\`
- 不支持的浏览器中进度条保持 \`scaleX(0)\` 隐藏、\`.reveal\` 正常显示；不要用 JS 滚动监听硬做。

### 输入框与 Range 滑块
\`\`\`css
.field {
  min-height: 44px; padding: 0 14px; border-radius: 11px; border: 1px solid var(--line);
  background: var(--surface); color: var(--ink); font: inherit;
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
}
.field:focus-visible { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
input[type="range"] { min-height: 44px; accent-color: var(--accent); cursor: pointer; }
output, .num { font-variant-numeric: tabular-nums; }
\`\`\`
\`\`\`js
const range = document.querySelector('input[type="range"]');
const readout = document.getElementById('readout');
if (range && readout) {
  const sync = () => { readout.value = \`\${range.value}\${range.dataset.unit || ''}\`; };
  range.addEventListener('input', sync);
  sync();
}
\`\`\`
- 每个 \`range\` 都要有可见 \`<label>\` 和等宽实时读数；键盘可调、焦点环清晰；\`input\` 事件实时更新预览与 \`aria-label\`。

## 6. 减弱动效与触屏兜底（必须随页面一起交付）

\`\`\`css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
  .btn-tactile:hover, .btn-brutal:hover, .btn-glow:hover { transform: none; }
}
\`\`\`
- 触屏端不要依赖 hover 才能发现功能；\`@media (hover: none)\` 下确保按钮默认态就清晰可辨。
- 页面所有状态变化（Tab、筛选、复制、重置、展开）都要有文字或 \`aria-*\` 同步，确保视觉与辅助技术都能感知。
- 交付前逐项点按每个控件：无死按钮、无原生弹窗、无控制台错误、无点击后无反馈的空壳。
`,
  'references/vocab-reader.md': VOCAB_READER_REFERENCE,
}
