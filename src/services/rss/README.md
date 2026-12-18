# RSS 早报模块

无账号、本地优先的 RSS/Atom 早报模块。订阅和纯文本缓存保存在 `localStorage` 的 `rss-morning-brief:v1` 中；模块不访问模型 API，也不包含定时任务。

## 独立 UI

在应用自己的页面或面板中挂载组件，并给容器明确高度：

```tsx
import { RssMorningBrief } from './components/rss/index.js'

export function BriefPanel() {
  return (
    <div style={{ height: '100%', minHeight: 0 }}>
      <RssMorningBrief />
    </div>
  )
}
```

本子任务没有修改 `App.tsx`、设置页或任何共享入口。组件支持：

- 添加并验证订阅、删除订阅、刷新全部订阅；
- 显示每个订阅的错误，刷新失败时保留其旧缓存；
- 纯文本早报预览和原文链接；
- 通过 `AgentTools.writeFile` 写入 `briefs/YYYY-MM-DD.md`；
- 通过 `AgentTools.openFile` 打开已写入的工作区文件。

工作区读写仅在 Android App 的 `AgentTools` 插件可用时生效；网页端仍可添加、刷新和预览。

## 服务 API

`src/services/rss/index.ts` 导出：

- `addRssSubscription(cache, url)`：验证 URL 和 Feed，成功后保存订阅；
- `refreshRssFeeds(cache)`：并发刷新，返回最新缓存和逐订阅错误；
- `removeRssSubscription(cache, feedId)`：删除订阅及其缓存；
- `loadRssCache()` / `saveRssCache(cache)`：读取和保存本地缓存；
- `parseFeed(xml, subscription, baseUrl)` / `dedupeFeedItems(items)`：解析与去重；
- `buildRssBrief(items, now, subscriptions)`：生成 Markdown；
- `writeRssBriefFile(content, date)` / `openRssBriefFile(date)`：工作区文件操作。

服务方法在成功写入 localStorage 后返回实际持久化的缓存。缓存超过 2 MB 预算时会优先淘汰较旧条目，UI 状态会同步使用淘汰后的结果。

## 安全与限制

- 最多 10 个订阅；每个 Feed 最多缓存 60 条，总计最多 300 条；
- Feed XML 最大 1 MB，单次请求总超时 12 秒；
- Android 使用 `CapacitorHttp`，其他环境使用 `fetch`；
- 仅允许无用户名/密码的 HTTP/HTTPS 地址，拒绝 XML `DOCTYPE`/`ENTITY` 声明；
- Feed HTML 不会渲染；脚本、样式等块被移除，正文转为纯文本；
- 标题最多 300 字符，正文摘要最多 800 字符；
- Markdown 中的 Feed 文本经过转义，原文链接仅允许 HTTP/HTTPS；
- 按 GUID 和 link 交叉去重；两者缺失时使用稳定内容键去重；
- 早报最多写入 80 条，UI 最多展开 40 条；
- AI 摘要固定关闭，模块不导入或调用模型服务。

## 解析器说明

项目安装的 `rome@12.1.3` 是 JS/TS 格式与 lint 工具，没有 XML/RSS 解析 API。为了不修改依赖，本模块使用浏览器原生 `DOMParser` 解析惰性 XML 文档，并立即提取纯文本。若后续引入专门的 XML 解析依赖，可只替换 `parser.ts`，其他服务无需改动。

## 集成建议

1. 将 `<RssMorningBrief />` 挂载到独立侧栏、页面或工作区 Tab；不要放入发送消息的 Agent 工具链。
2. 网页部署需让目标 Feed 允许 CORS；Android 使用原生 HTTP，不受浏览器 CORS 限制。
3. 若需要“每天自动早报”，由父模块显式调用刷新和写入服务，或接入现有任务调度器；不要在本模块内隐式启动后台任务。
4. 工作区文件按本地日期命名，同一天重复写入会覆盖当天早报。
5. 验证命令：`pnpm type`、`pnpm lint`，或直接调用 `node_modules/.bin/tsc.CMD` 与 `node_modules/.bin/oxlint.CMD`。
