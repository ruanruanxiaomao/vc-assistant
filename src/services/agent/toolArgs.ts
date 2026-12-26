/**
 * Agent 工具参数的轻量校验层。
 *
 * 借鉴 Vercel AI SDK 的做法：同一份约束既给模型看（tools.ts 的 JSON Schema），
 * 也在执行前校验。模型省略/写错参数时返回可读的中文错误，让它在下一轮自行改正，
 * 而不是把底层 TypeError 塞回对话里反复重试。
 */

type NumberRule = { min?: number; max?: number; fallback?: number }

const REQUIRED: Record<string, string[]> = {
  read_file: ['path'],
  write_file: ['path', 'content'],
  delete_file: ['path'],
  append_to_file: ['path', 'content'],
  copy_file: ['from', 'to'],
  move_file: ['from', 'to'],
  mkdir: ['path'],
  list_archive: ['path'],
  zip_files: ['sources', 'destZip'],
  unzip_file: ['srcArchive'],
  transfer_file: ['fromScope', 'fromPath', 'toScope', 'toPath', 'mode'],
  phone_list_archive: ['path'],
  generate_pdf: ['path', 'title', 'content'],
  generate_document: ['format', 'path', 'title'],
  read_authorized_file: ['id'],
  read_phone_document: ['path'],
  phone_read_file: ['path'],
  phone_write_file: ['path', 'content'],
  phone_move_path: ['from', 'to'],
  phone_copy_path: ['from', 'to'],
  phone_zip_path: ['to'],
  phone_unzip_path: ['from', 'to'],
  phone_delete_path: ['path'],
  run_shell_command: ['command'],
  tap_ui_node: ['index'],
  tap_ui_text: ['text'],
  tap_screen: ['x', 'y'],
  swipe_screen: ['x1', 'y1', 'x2', 'y2'],
  type_text: ['text'],
  input_ui_text: ['index', 'text'],
  scroll_ui_node: ['index'],
  press_key: ['key'],
  launch_app: ['packageName'],
  phone_mkdir: ['path'],
  read_skill: ['name'],
  create_skill: ['name', 'description', 'instructions'],
  import_workspace_skill: ['path'],
  delete_skill: ['name'],
  search_memory: ['query'],
  remember_memory: ['text', 'type'],
  update_memory: ['id', 'text', 'type'],
  forget_memory: ['id'],
  search_web_images: ['query'],
  download_web_resource: ['url', 'filename'],
  save_web_article: ['url', 'filename'],
  search_study_notes: ['query'],
  search_chat_history: ['query'],
  ask_user: ['question'],
  read_url: ['url'],
  browser_open: ['url'],
  browser_navigate: ['url'],
  browser_act: ['action'],
  preview_workspace_html: ['path'],
  browser_eval: ['script'],
  run_js: ['code'],
  search_mcp_servers: ['query'],
  add_mcp_server: ['name', 'url'],
  save_reading: ['title', 'content'],
  publish_ky_reader: ['headline', 'paragraphs'],
  match_ky_vocab: ['text'],
  publish_ky_json: ['title', 'json'],
  web_search: ['query'],
  academic_search: ['query'],
  cancel_scheduled_task: ['id'],
}

const NUMBERS: Record<string, Record<string, NumberRule>> = {
  read_file: { offset: { min: 0, fallback: 0 } },
  read_authorized_file: {
    maxChars: { min: 1000, max: 20_000, fallback: 12_000 },
    offset: { min: 0, fallback: 0 },
  },
  read_phone_document: {
    maxChars: { min: 1000, max: 20_000, fallback: 12_000 },
    offset: { min: 0, fallback: 0 },
  },
  list_authorized_files: { limit: { min: 1, max: 200, fallback: 50 } },
  phone_read_file: { offset: { min: 0, fallback: 0 } },
  list_archive: { maxEntries: { min: 1, max: 20_000, fallback: 2000 } },
  phone_list_archive: { maxEntries: { min: 1, max: 20_000, fallback: 2000 } },
  zip_files: { level: { min: 0, max: 9 } },
  phone_zip_path: { level: { min: 0, max: 9 } },
  run_shell_command: { timeoutMs: { min: 1000, max: 60_000, fallback: 15_000 } },
  search_web_images: { limit: { min: 1, max: 20, fallback: 5 } },
  academic_search: { limit: { min: 1, max: 20, fallback: 10 } },
  match_ky_vocab: { maxWords: { min: 0, max: 500, fallback: 120 } },
  search_chat_history: { limit: { min: 1, max: 10, fallback: 5 } },
  list_installed_apps: { limit: { min: 1, max: 50, fallback: 20 } },
  download_web_resource: {
    maxBytes: { min: 1_048_576, max: 52_428_800, fallback: 25 * 1024 * 1024 },
  },
  browser_snapshot: { maxChars: { min: 1000, max: 20_000, fallback: 12_000 } },
  browser_act: { amount: { min: -5000, max: 5000, fallback: 600 } },
  tap_ui_node: { index: { min: 0, fallback: 0 } },
  tap_screen: {
    x: { min: 0, max: 1000, fallback: 500 },
    y: { min: 0, max: 1000, fallback: 500 },
  },
  swipe_screen: {
    x1: { min: 0, max: 1000, fallback: 500 },
    y1: { min: 0, max: 1000, fallback: 700 },
    x2: { min: 0, max: 1000, fallback: 500 },
    y2: { min: 0, max: 1000, fallback: 300 },
  },
  input_ui_text: { index: { min: 0, fallback: 0 } },
  scroll_ui_node: { index: { min: 0, fallback: 0 } },
}

const ENUMS: Record<string, Record<string, string[]>> = {
  match_ky_vocab: { mode: ['smart', 'weak', 'unmastered', 'all'] },
  list_archive: { charset: ['auto', 'utf-8', 'gb18030'] },
  publish_ky_json: {
    targetModule: [
      'auto',
      'reader',
      'math',
      'wrongbook',
      'essay',
      'vocab',
      'schedule',
      'md',
      'doc',
    ],
  },
  unzip_file: { charset: ['auto', 'utf-8', 'gb18030'] },
  transfer_file: {
    fromScope: ['workspace', 'phone'],
    toScope: ['workspace', 'phone'],
    mode: ['copy', 'move'],
  },
  phone_unzip_path: { charset: ['auto', 'utf-8', 'gb18030'] },
  phone_list_archive: { charset: ['auto', 'utf-8', 'gb18030'] },
  generate_document: {
    format: ['docx', 'xlsx', 'pptx', 'epub', 'pdf', 'csv', 'txt', 'md', 'html', 'json', 'tex'],
    style: ['default', 'academic'],
  },
  browser_snapshot: { mode: ['interactive', 'text', 'full'] },
  browser_act: {
    action: ['click', 'fill', 'type', 'select', 'press', 'scroll', 'back', 'forward', 'reload'],
  },
  press_key: {
    key: ['back', 'home', 'recents', 'notifications'],
  },
}

const HINTS: Record<string, string> = {
  path: '工作区工具用相对路径（如 notes/a.html）；手机文件工具可用 /storage/emulated/0/... 绝对路径或相对存储根的路径（如 Download/a.txt）。',
  from: '请提供已存在的工作区相对路径。',
  to: '请提供新的工作区相对路径，不能覆盖已有文件。',
  id: '请使用 list_authorized_files / list_skills 返回的 id。',
  query: '请给出要搜索的关键词。',
  url: '请给出完整的 http:// 或 https:// 地址。',
  content: '请提供要写入或生成的正文内容。',
  format: '可选格式：docx、xlsx、pptx、epub、pdf、csv、txt、md、html、json、tex。',
}

const asString = (value: unknown) => {
  if (value === null || value === undefined) {
    return ''
  }
  if (typeof value === 'object') {
    return JSON.stringify(value)
  }
  return String(value)
}

/** 校验并归一化参数；返回的字符串映射可直接交给现有执行逻辑。 */
export const prepareToolArguments = (
  name: string,
  parsed: Record<string, unknown>
): Record<string, string> => {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(parsed)) {
    result[key] = asString(value)
  }

  for (const field of REQUIRED[name] ?? []) {
    if (!result[field]?.trim()) {
      throw new Error(`缺少必填参数 ${field}。${HINTS[field] ?? '请补全后重试。'}`)
    }
  }

  for (const [field, rule] of Object.entries(NUMBERS[name] ?? {})) {
    const raw = result[field]?.trim() ?? ''
    const value = raw === '' ? Number.NaN : Number(raw)
    if (!Number.isFinite(value)) {
      if (rule.fallback !== undefined) {
        result[field] = String(rule.fallback)
      }
      continue
    }
    const lower = rule.min ?? Number.NEGATIVE_INFINITY
    const upper = rule.max ?? Number.POSITIVE_INFINITY
    const clamped = Math.min(upper, Math.max(lower, Math.round(value)))
    result[field] = String(clamped)
  }

  for (const [field, allowed] of Object.entries(ENUMS[name] ?? {})) {
    const raw = result[field]?.trim().toLowerCase() ?? ''
    if (raw && !allowed.includes(raw)) {
      throw new Error(`参数 ${field} 的值无效：${result[field]}。${HINTS[field] ?? ''}`)
    }
    if (raw) {
      result[field] = raw
    }
  }

  return result
}
