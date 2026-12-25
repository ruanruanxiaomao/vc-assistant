import { getCachedMcpTools } from '../mcp/client.js'
import { useSettings } from '../settings.js'
import { isBrowserPaneAvailable } from '../web/browserPane.js'
import { isToolAvailableUnderPermissions } from './toolPermissions.js'
import { defineTool, type AgentToolDefinition } from './toolDefinitions.js'
import { workspaceTools } from './toolSchemas/workspaceTools.js'
import { assistantTools } from './toolSchemas/assistantTools.js'
import { deviceTools } from './toolSchemas/deviceTools.js'
import { phoneTools } from './toolSchemas/phoneTools.js'
import { knowledgeTools } from './toolSchemas/knowledgeTools.js'
import { browserTools } from './toolSchemas/browserTools.js'

export const getAgentTools = (
  searchEnabled: boolean,
  memoryEnabled = false,
  skillsEnabled = false,
  fullAgent = true
) => {
  const tools: AgentToolDefinition[] = [
    ...workspaceTools,
    ...assistantTools,
    ...deviceTools,
    ...phoneTools,
    ...knowledgeTools,
    ...browserTools,
  ]
  if (searchEnabled) {
    tools.push(
      defineTool(
        'web_search',
        'Search the web for current information. Returns a concise answer plus source URLs. When no general web search key is configured, it automatically falls back to keyless academic paper search (suitable for papers and literature, not weather or breaking news). Call again with refined queries when results are insufficient.',
        {
          query: { type: 'string', description: 'Search query in the user language' },
        },
        ['query']
      )
    )
  }
  const memoryTools = new Set([
    'remember_memory',
    'search_memory',
    'update_memory',
    'forget_memory',
  ])
  const skillTools = new Set([
    'list_skills',
    'read_skill',
    'create_skill',
    'import_workspace_skill',
    'delete_skill',
  ])
  const skillSupportTools = new Set(['list_files', 'read_file', 'list_skills', 'read_skill'])
  const systemSettings = useSettings.getState()
  const phoneFilesToolAccess =
    systemSettings.systemAccessEnabled && systemSettings.systemPhoneFilesEnabled
  const shellToolAccess = systemSettings.systemAccessEnabled && systemSettings.systemShellEnabled
  const automationToolAccess =
    systemSettings.systemAccessEnabled && systemSettings.systemAutomationEnabled
  const systemToolAccess: Record<string, boolean> = {
    get_device_status: systemSettings.systemAccessEnabled,
    list_installed_apps: systemSettings.systemAccessEnabled && systemSettings.systemAppsEnabled,
    list_authorized_files: systemSettings.systemAccessEnabled && systemSettings.systemFilesEnabled,
    read_authorized_file: systemSettings.systemAccessEnabled && systemSettings.systemFilesEnabled,
    read_phone_document: phoneFilesToolAccess,
    phone_list_dir: phoneFilesToolAccess,
    phone_read_file: phoneFilesToolAccess,
    phone_search: phoneFilesToolAccess,
    phone_import_file: phoneFilesToolAccess,
    phone_write_file: phoneFilesToolAccess,
    phone_move_path: phoneFilesToolAccess,
    phone_copy_path: phoneFilesToolAccess,
    phone_zip_path: phoneFilesToolAccess,
    phone_unzip_path: phoneFilesToolAccess,
    phone_list_archive: phoneFilesToolAccess,
    transfer_file: phoneFilesToolAccess,
    phone_delete_path: phoneFilesToolAccess,
    phone_mkdir: phoneFilesToolAccess,
    phone_undo_last: phoneFilesToolAccess,
    run_shell_command: shellToolAccess,
    get_screen_snapshot: automationToolAccess,
    tap_ui_node: automationToolAccess,
    tap_ui_text: automationToolAccess,
    input_ui_text: automationToolAccess,
    tap_screen: automationToolAccess,
    swipe_screen: automationToolAccess,
    type_text: automationToolAccess,
    scroll_ui_node: automationToolAccess,
    press_key: automationToolAccess,
    launch_app: automationToolAccess,
    see_screen: automationToolAccess,
  }
  const webToolAccess: Record<string, boolean> = {
    search_web_images: systemSettings.webDownloadsEnabled,
    download_web_resource: systemSettings.webDownloadsEnabled,
    save_web_article: systemSettings.webDownloadsEnabled,
  }
  // 非 Android/未注入 BrowserPane 插件时不向模型暴露浏览器工具，避免白耗一轮调用。
  const browserAvailable = systemSettings.browserControlEnabled && isBrowserPaneAvailable()
  const browserToolAccess: Record<string, boolean> = {
    browser_open: browserAvailable,
    browser_login: browserAvailable,
    browser_navigate: browserAvailable,
    browser_snapshot: browserAvailable,
    browser_act: browserAvailable,
    browser_close: browserAvailable,
    preview_workspace_html: browserAvailable,
    browser_console: browserAvailable,
    browser_screenshot: browserAvailable,
    browser_eval: browserAvailable,
  }
  const filtered = tools.filter((tool) => {
    const name = tool.function.name
    if (
      !isToolAvailableUnderPermissions(
        name,
        systemSettings.capabilityProfile,
        systemSettings.toolPolicyOverrides
      )
    ) {
      return false
    }
    if (memoryTools.has(name) && !memoryEnabled) {
      return false
    }
    if (skillTools.has(name) && !skillsEnabled) {
      return false
    }
    if (name in systemToolAccess && !systemToolAccess[name]) {
      return false
    }
    if (name in webToolAccess && (!fullAgent || !webToolAccess[name])) {
      return false
    }
    if (name in browserToolAccess && (!fullAgent || !browserToolAccess[name])) {
      return false
    }
    if (!fullAgent && !skillSupportTools.has(name)) {
      return false
    }
    return true
  })
  // MCP 外部工具：服务器启用后动态挂载；清单来自客户端缓存（过期时后台刷新）。
  if (fullAgent) {
    for (const ref of getCachedMcpTools()) {
      if (
        !isToolAvailableUnderPermissions(
          ref.agentName,
          systemSettings.capabilityProfile,
          systemSettings.toolPolicyOverrides
        )
      ) {
        continue
      }
      const schema = ref.tool.inputSchema
      filtered.push(
        defineTool(
          ref.agentName,
          `[MCP · ${ref.server.name}] ${ref.tool.description || ref.tool.title || ref.tool.name}`,
          (schema?.properties ?? {}) as Record<string, unknown>,
          schema?.required
        )
      )
    }
  }
  return filtered
}
