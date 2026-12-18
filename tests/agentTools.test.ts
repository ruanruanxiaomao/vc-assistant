import assert from 'node:assert/strict'
import { test } from 'node:test'

// tools 模块链会间接导入 API client，依赖构建期注入的全局常量。
;(globalThis as Record<string, unknown>).__API_ORIGIN__ = 'https://api.deepseek.com'
const { getAgentTools } = await import('../src/services/agent/tools.js')
const { useSettings } = await import('../src/services/settings.js')

const toolNames = (...args: Parameters<typeof getAgentTools>) =>
  getAgentTools(...args).map((tool) => tool.function.name)

test('full agent catalog preserves tool visibility and order', () => {
  const previous = useSettings.getState()
  useSettings.setState({
    systemAccessEnabled: true,
    systemPhoneFilesEnabled: true,
    systemShellEnabled: true,
    systemAutomationEnabled: true,
    systemAppsEnabled: true,
    systemFilesEnabled: true,
    webDownloadsEnabled: true,
    browserControlEnabled: true,
  })
  try {
    assert.deepEqual(toolNames(true, true, true, true), [
      'list_files',
      'update_todo',
      'read_file',
      'write_file',
      'delete_file',
      'stat_file',
      'append_to_file',
      'copy_file',
      'generate_pdf',
      'generate_document',
      'create_scheduled_task',
      'list_scheduled_tasks',
      'cancel_scheduled_task',
      'remember_memory',
      'search_memory',
      'update_memory',
      'forget_memory',
      'list_skills',
      'read_skill',
      'create_skill',
      'import_workspace_skill',
      'delete_skill',
      'search_web_images',
      'download_web_resource',
      'save_web_article',
      'search_study_notes',
      'search_chat_history',
      'ask_user',
      'get_device_status',
      'get_current_time',
      'run_js',
      'search_mcp_servers',
      'add_mcp_server',
      'list_installed_apps',
      'list_authorized_files',
      'read_authorized_file',
      'scan_phone_files',
      'import_phone_file',
      'read_phone_document',
      'phone_list_dir',
      'phone_read_file',
      'phone_search',
      'phone_import_file',
      'phone_write_file',
      'phone_move_path',
      'phone_copy_path',
      'phone_zip_path',
      'phone_unzip_path',
      'run_shell_command',
      'get_screen_snapshot',
      'tap_ui_node',
      'tap_ui_text',
      'input_ui_text',
      'scroll_ui_node',
      'tap_screen',
      'swipe_screen',
      'type_text',
      'press_key',
      'launch_app',
      'see_screen',
      'phone_delete_path',
      'phone_mkdir',
      'phone_undo_last',
      'import_ky_bundle',
      'send_file_to_ky',
      'save_reading',
      'read_url',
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
      'web_search',
    ])
  } finally {
    useSettings.setState(previous)
  }
})

test('non-full agent exposes only skill support tools in fixed order', () => {
  assert.deepEqual(toolNames(false, false, true, false), [
    'list_files',
    'read_file',
    'list_skills',
    'read_skill',
  ])
})
