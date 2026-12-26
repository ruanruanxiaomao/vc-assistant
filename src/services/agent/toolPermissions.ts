import type { CapabilityProfile, ToolPolicyOverrides } from '../settings.js'

/**
 * 工具执行边界（参考 Operit2 的 AI Capability Limit + User Tool Approval 分层）：
 * 1. 能力档位是硬上限，低档位禁止的工具即使配置了单工具 auto 也不能执行；
 * 2. 单工具策略只调整确认方式，deny 始终优先；
 * 3. 原生层白名单、敏感界面拦截与审计日志不受前端策略影响。
 */
const PROFILE_RANK: Record<CapabilityProfile, number> = {
  readonly: 0,
  workspace: 1,
  full: 2,
}

const PROFILE_LABELS: Record<CapabilityProfile, string> = {
  readonly: '只读学习',
  workspace: '工作区创作',
  full: '完整权限',
}

const READONLY_TOOLS = new Set([
  'list_files',
  'update_todo',
  'read_file',
  'stat_file',
  'list_scheduled_tasks',
  'search_memory',
  'list_skills',
  'read_skill',
  'search_web_images',
  'search_study_notes',
  'search_chat_history',
  'ask_user',
  'get_current_time',
  'run_js',
  'search_mcp_servers',
  'read_url',
  'academic_search',
  'web_search',
  'import_ky_bundle',
  'match_ky_vocab',
  'list_archive',
])

const WORKSPACE_TOOLS = new Set([
  'write_file',
  'append_to_file',
  'delete_file',
  'copy_file',
  'move_file',
  'mkdir',
  'zip_files',
  'unzip_file',
  'generate_pdf',
  'generate_document',
  'create_scheduled_task',
  'cancel_scheduled_task',
  'remember_memory',
  'update_memory',
  'forget_memory',
  'create_skill',
  'import_workspace_skill',
  'delete_skill',
  'download_web_resource',
  'save_web_article',
  'add_mcp_server',
  'send_file_to_ky',
  'publish_ky_reader',
  'publish_ky_json',
  'save_reading',
  'browser_open',
  'browser_login',
  'browser_navigate',
  'browser_snapshot',
  'browser_act',
  'browser_close',
  'preview_workspace_html',
  'browser_console',
  'browser_screenshot',
  'browser_eval',
])

export const requiredCapabilityForTool = (name: string): CapabilityProfile => {
  if (name.startsWith('mcp_')) {
    return 'workspace'
  }
  if (READONLY_TOOLS.has(name)) {
    return 'readonly'
  }
  if (WORKSPACE_TOOLS.has(name)) {
    return 'workspace'
  }
  // 未知/新增工具默认按完整权限处理，避免新能力被低档位静默放行。
  return 'full'
}

export const isToolAllowedByCapability = (name: string, profile: CapabilityProfile): boolean =>
  PROFILE_RANK[profile] >= PROFILE_RANK[requiredCapabilityForTool(name)]

export const isToolDeniedByPolicy = (name: string, overrides: ToolPolicyOverrides): boolean =>
  overrides[name] === 'deny'

export const isToolAvailableUnderPermissions = (
  name: string,
  profile: CapabilityProfile,
  overrides: ToolPolicyOverrides
): boolean => isToolAllowedByCapability(name, profile) && !isToolDeniedByPolicy(name, overrides)

export const capabilityDeniedMessage = (name: string, profile: CapabilityProfile): string => {
  const required = requiredCapabilityForTool(name)
  return `工具「${name}」需要「${PROFILE_LABELS[required]}」能力档位，当前为「${PROFILE_LABELS[profile]}」；请到设置 → 设备与权限调整能力模式`
}
