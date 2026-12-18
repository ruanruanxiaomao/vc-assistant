import { searchWebWithDeepSeek } from '../../api/webSearch.js'
import { useSettings, setMcpServers } from '../../settings.js'
import { runJavaScript } from '../jsSandbox.js'
import { testMcpServer } from '../../mcp/client.js'
import { searchMcpRegistry } from '../../mcp/registry.js'
import { getCurrentTimeInfo, getDeviceStatus, listInstalledApps } from '../../systemAccess/device.js'
import { listAuthorizedFiles, readAuthorizedFile } from '../../systemAccess/files.js'
import type { ToolExecution } from '../toolRuntime.js'

export const runDeviceTools = async (
  execution: ToolExecution
): Promise<string | undefined> => {
  const { name, args, rawArgs, context, signal } = execution
  switch (name) {
    case 'ask_user': {
      if (!context.askUser || !context.sessionId || !context.messageId) {
        throw new Error('当前模式不支持向用户提问')
      }
      const options = Array.isArray(rawArgs.options)
        ? rawArgs.options.filter((item): item is string => typeof item === 'string')
        : []
      return context.askUser(args.question, options, signal)
    }
    case 'web_search': {
      if (!context.searchApiKey) {
        throw new Error('未配置 DeepSeek 搜索 API Key，请在设置 → 联网搜索中填写。')
      }
      return searchWebWithDeepSeek(args.query, context.searchApiKey, signal)
    }
    case 'get_device_status': {
      if (!useSettings.getState().systemAccessEnabled) {
        throw new Error('用户尚未授权访问设备状态')
      }
      return JSON.stringify(await getDeviceStatus())
    }
    case 'get_current_time': {
      return JSON.stringify(getCurrentTimeInfo())
    }
    case 'run_js': {
      const result = await runJavaScript(args.code, signal)
      return JSON.stringify(result)
    }
    case 'search_mcp_servers': {
      const candidates = await searchMcpRegistry(args.query.trim(), 5)
      return JSON.stringify({
        query: args.query.trim(),
        count: candidates.length,
        candidates,
        hint:
          candidates.length === 0
            ? '没有找到可直连的远程 MCP。可以换关键词再搜，或如实告诉用户注册表里只有本机 stdio 类实现、安卓端无法运行。'
            : '从候选中选最匹配的一条，调用 add_mcp_server 由用户确认后添加。requiresAuth=true 的服务器需要用户提供 Token，不要自己编造。',
      })
    }
    case 'add_mcp_server': {
      const settings = useSettings.getState()
      if (!settings.mcpEnabled) {
        throw new Error('MCP 总开关已关闭，无法添加服务器。请在设置 → MCP 工具中开启后再试。')
      }
      const name = args.name.trim().replace(/\s+/g, ' ')
      const url = args.url.trim()
      const token = args.token?.trim() ?? ''
      if (name.length < 2 || name.length > 24) {
        throw new Error('服务器名称需为 2-24 个字符')
      }
      if (!/^https:\/\//i.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(url)) {
        throw new Error(
          'MCP 端点必须是 https 地址，或本机回环地址（http://127.0.0.1:端口/...）；局域网明文 http 会被系统拦截'
        )
      }
      if (
        settings.mcpServers.some(
          (server) => server.url === url || server.name.toLowerCase() === name.toLowerCase()
        )
      ) {
        throw new Error(`已存在同名或同地址的 MCP 服务器（${name} / ${url}），不要重复添加`)
      }
      if (context.approveChange) {
        const approved = await context.approveChange({
          path: `MCP 服务器「${name}」`,
          kind: 'create',
          diff: `将添加并启用 MCP 服务器：\n名称：${name}\n端点：${url}\n鉴权：${token ? '携带用户提供的 Bearer Token' : '无'}\n其工具会出现在你的工具清单里（非只读工具调用仍需用户确认）。`,
        })
        if (!approved) {
          throw new Error('用户拒绝添加该 MCP 服务器')
        }
      }
      const server = {
        id: crypto.randomUUID(),
        name,
        url,
        enabled: true,
        ...(token ? { token } : {}),
      }
      setMcpServers([...useSettings.getState().mcpServers, server])
      try {
        const count = await testMcpServer(server)
        return JSON.stringify({
          added: true,
          name,
          url,
          tools: count,
          note: `已添加并连接成功，发现 ${count} 个工具；工具从用户的下一轮消息起出现在你的工具清单里。`,
        })
      } catch (error) {
        return JSON.stringify({
          added: true,
          name,
          url,
          connected: false,
          error: error instanceof Error ? error.message : String(error),
          note: '服务器已保存到设置，但连接测试失败：如实告诉用户失败原因，可让用户在设置里检查地址或补充 Token，不要假装已可用。',
        })
      }
    }
    case 'list_installed_apps': {
      const settings = useSettings.getState()
      if (!settings.systemAccessEnabled || !settings.systemAppsEnabled) {
        throw new Error('用户尚未授权查看已安装应用')
      }
      const query = args.query.trim().toLocaleLowerCase()
      const requestedLimit = Number(args.limit)
      const limit = Number.isFinite(requestedLimit)
        ? Math.min(50, Math.max(1, Math.round(requestedLimit)))
        : 20
      const all = (await listInstalledApps())
        .filter(
          (app) =>
            !query ||
            app.label.toLocaleLowerCase().includes(query) ||
            app.packageName.toLocaleLowerCase().includes(query)
        )
        .sort((a, b) => a.label.localeCompare(b.label))
      return JSON.stringify({ apps: all.slice(0, limit), total: all.length })
    }
    case 'list_authorized_files': {
      const settings = useSettings.getState()
      if (!settings.systemAccessEnabled || !settings.systemFilesEnabled) {
        throw new Error('用户尚未授权读取文件')
      }
      return JSON.stringify(
        listAuthorizedFiles().map((file) => ({
          id: file.id,
          name: file.name,
          size: file.size,
          mimeType: file.mimeType,
          importedAt: file.importedAt,
          characters: file.characters,
          kind: file.kind ?? 'text',
          pages: file.pages,
          slides: file.slides,
          sheets: file.sheets,
          chapters: file.chapters,
          textSize: file.textSize,
        }))
      )
    }
    case 'read_authorized_file': {
      const settings = useSettings.getState()
      if (!settings.systemAccessEnabled || !settings.systemFilesEnabled) {
        throw new Error('用户尚未授权读取文件')
      }
      const requestedLimit = args.maxChars.trim() === '' ? Number.NaN : Number(args.maxChars)
      const maxChars = Number.isFinite(requestedLimit)
        ? Math.min(20_000, Math.max(1000, Math.round(requestedLimit)))
        : 12_000
      const requestedOffset = args.offset.trim() === '' ? 0 : Number(args.offset)
      const offset = Number.isFinite(requestedOffset) ? Math.max(0, Math.round(requestedOffset)) : 0
      const result = await readAuthorizedFile(args.id.trim())
      const content = result.content.slice(offset, offset + maxChars)
      const nextOffset = offset + content.length
      return JSON.stringify({
        id: result.file.id,
        name: result.file.name,
        size: result.file.size,
        mimeType: result.file.mimeType,
        importedAt: result.file.importedAt,
        characters: result.file.characters,
        kind: result.file.kind ?? 'text',
        pages: result.file.pages,
        slides: result.file.slides,
        sheets: result.file.sheets,
        chapters: result.file.chapters,
        offset,
        content,
        nextOffset,
        hasMore: nextOffset < result.content.length,
        truncated: nextOffset < result.content.length,
      })
    }
    default:
      return undefined
  }
}
