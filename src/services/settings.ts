import { create } from 'zustand'
import { normalizeLocation, type UserLocation } from './location.js'
import type { MemoryMode } from './memory/types.js'
import {
  createNativeSecretBridge,
  createSecretVault,
  isSecretVaultAvailable,
  stripMcpServerTokens,
  stripModelProfileSecrets,
  type VaultData,
} from './security/secretVault.js'

export type Locale = 'zh-CN' | 'en-US'

/** 主题偏好；默认跟随系统 */
export type ThemePreference = 'light' | 'dark' | 'system'

export type FontSize = 'small' | 'medium' | 'large' | 'xlarge'
export type ThinkingLevel = 'off' | 'low' | 'medium' | 'high'
export type ReasoningMode = 'auto' | 'none' | 'effort' | 'budget'
export type UserRole =
  | ''
  | 'student'
  | 'developer'
  | 'researcher'
  | 'designer'
  | 'product'
  | 'creator'
  | 'business'
  | 'other'
export type AnswerStyle = 'concise' | 'balanced' | 'detailed'

export type UserProfile = {
  enabled: boolean
  displayName: string
  role: UserRole
  roleDetail: string
  interests: string
  goals: string
  answerStyle: AnswerStyle
  notes: string
}

/** 文本模型协议。openai 兼容几乎所有第三方文本 API；deepseek 保留官方扩展能力。 */
export type ApiProtocol = 'openai' | 'deepseek'

/** 模型适合的任务类型，用于切换器中的灰色提示。 */
export type ModelDifficulty = 'easy' | 'hard'

/** 用户配置的文本模型档案；切换时使用对应 Base URL、Key 和模型 ID。 */
export type ModelProfile = {
  id: string
  name: string
  model: string
  baseUrl: string
  apiKey: string
  difficulty: ModelDifficulty
  /** 思考参数兼容模式；auto 按模型目录能力选择，未知兼容端点默认不发推理参数。 */
  reasoningMode?: ReasoningMode
}

/** 语音 Provider。local 为本地开源引擎预留接口，接入前会给出明确提示。 */
export type SpeechProviderId = 'deepseek' | 'openai-compatible' | 'local'

/** AI 能力档位：硬上限，低档位禁止的工具不能被单工具策略放开。 */
export type CapabilityProfile = 'readonly' | 'workspace' | 'full'

/** 单工具策略：未配置时沿用原有确认行为；deny 始终优先于档位。 */
export type ToolPolicy = 'auto' | 'ask' | 'deny'
export type ToolPolicyOverrides = Record<string, ToolPolicy>

/** 一个 MCP（Model Context Protocol）外部工具服务器配置：Streamable HTTP 端点。 */
export type McpServerConfig = {
  id: string
  name: string
  url: string
  enabled: boolean
  /** 可选 Bearer Token（远程服务器鉴权，如 GitHub MCP 的 PAT）；仅保存在本机。 */
  token?: string
  /** 可选：被停用的工具名（opt-out，默认全部启用；新工具默认启用）。 */
  disabledTools?: string[]
}

/** 选作当前对话模型的 MCP 服务器模型（通过服务器的 list_models 工具发现）。 */
export type McpModelSelection = {
  serverId: string
  modelId: string
  modelName: string
}

/** 本机设置，存 localStorage：模型、语音、API Key、语言、主题、位置与界面偏好。 */
export type Settings = {
  modelProfiles: ModelProfile[]
  activeModelId: string
  apiKey: string | null
  apiBaseUrl: string
  apiModel: string
  apiProtocol: ApiProtocol
  systemPrompt: string
  voiceSystemPrompt: string
  showThinking: boolean
  contextLimit: number
  contextStrategy: 'compress' | 'truncate'
  contextCompactionThreshold: number
  contextRecentTurns: number
  voiceApiKey: string | null
  searchApiKey: string | null
  tavilyApiKey: string | null
  braveSearchApiKey: string | null
  searxngUrl: string
  agentMode: boolean
  capabilityProfile: CapabilityProfile
  toolPolicyOverrides: ToolPolicyOverrides
  agentMaxRounds: number
  confirmAgentWrites: boolean
  confirmAgentGenerate: boolean
  asrProvider: SpeechProviderId
  asrBaseUrl: string
  asrModel: string
  ttsProvider: SpeechProviderId
  ttsBaseUrl: string
  ttsModel: string
  ttsVoice: string
  ttsSpeed: number
  autoReadAloud: boolean
  locale: Locale
  themePreference: ThemePreference
  fontSize: FontSize
  userProfile: UserProfile
  memoryMode: MemoryMode
  skillsEnabled: boolean
  systemAccessEnabled: boolean
  systemAppsEnabled: boolean
  systemFilesEnabled: boolean
  systemPhoneFilesEnabled: boolean
  systemShellEnabled: boolean
  systemAutomationEnabled: boolean
  screenVisionEnabled: boolean
  screenVisionProfileId: string
  webDownloadsEnabled: boolean
  browserControlEnabled: boolean
  location: UserLocation | null
  thinkingLevel: ThinkingLevel
  search: boolean
  expertMode: boolean
  siderCollapsed: boolean
  mcpServers: McpServerConfig[]
  /** MCP 总开关：关闭后不发现也不注入任何 MCP 工具（省上下文）。 */
  mcpEnabled: boolean
  /** 当前选作对话模型的 MCP 模型；为空时使用普通文本模型配置。 */
  mcpModel: McpModelSelection | null
}

const KEYS = {
  apiKey: 'vc-assistant:api-key',
  apiBaseUrl: 'vc-assistant:api-base-url',
  apiModel: 'vc-assistant:api-model',
  modelProfiles: 'vc-assistant:model-profiles',
  activeModelId: 'vc-assistant:active-model-id',
  apiProtocol: 'vc-assistant:api-protocol',
  systemPrompt: 'vc-assistant:system-prompt',
  voiceSystemPrompt: 'vc-assistant:voice-system-prompt',
  showThinking: 'vc-assistant:show-thinking',
  contextLimit: 'vc-assistant:context-limit',
  contextStrategy: 'vc-assistant:context-strategy',
  contextCompactionThreshold: 'vc-assistant:context-compaction-threshold',
  contextRecentTurns: 'vc-assistant:context-recent-turns',
  voiceApiKey: 'vc-assistant:voice-api-key',
  searchApiKey: 'vc-assistant:search-api-key',
  tavilyApiKey: 'vc-assistant:tavily-api-key',
  braveSearchApiKey: 'vc-assistant:brave-search-api-key',
  searxngUrl: 'vc-assistant:searxng-url',
  agentMode: 'vc-assistant:agent-mode',
  capabilityProfile: 'vc-assistant:capability-profile',
  toolPolicyOverrides: 'vc-assistant:tool-policy-overrides',
  agentMaxRounds: 'vc-assistant:agent-max-rounds',
  confirmAgentWrites: 'vc-assistant:confirm-agent-writes',
  confirmAgentGenerate: 'vc-assistant:confirm-agent-generate',
  asrProvider: 'vc-assistant:asr-provider',
  asrBaseUrl: 'vc-assistant:asr-base-url',
  asrModel: 'vc-assistant:asr-model',
  ttsProvider: 'vc-assistant:tts-provider',
  ttsBaseUrl: 'vc-assistant:tts-base-url',
  ttsModel: 'vc-assistant:tts-model',
  ttsVoice: 'vc-assistant:tts-voice',
  ttsSpeed: 'vc-assistant:tts-speed',
  autoReadAloud: 'vc-assistant:auto-read-aloud',
  locale: 'vc-assistant:locale',
  location: 'vc-assistant:location',
  themePreference: 'vc-assistant:theme-preference',
  fontSize: 'vc-assistant:font-size',
  userProfile: 'vc-assistant:user-profile',
  memoryMode: 'vc-assistant:memory-mode',
  skillsEnabled: 'vc-assistant:skills-enabled',
  systemAccessEnabled: 'vc-assistant:system-access-enabled',
  systemAppsEnabled: 'vc-assistant:system-apps-enabled',
  systemFilesEnabled: 'vc-assistant:system-files-enabled',
  systemPhoneFilesEnabled: 'vc-assistant:system-phone-files-enabled',
  systemShellEnabled: 'vc-assistant:system-shell-enabled',
  systemAutomationEnabled: 'vc-assistant:system-automation-enabled',
  screenVisionEnabled: 'vc-assistant:screen-vision-enabled',
  screenVisionProfileId: 'vc-assistant:screen-vision-profile-id',
  webDownloadsEnabled: 'vc-assistant:web-downloads-enabled',
  browserControlEnabled: 'vc-assistant:browser-control-enabled',
  thinking: 'vc-assistant:thinking',
  search: 'vc-assistant:search',
  expertMode: 'vc-assistant:expert-mode',
  siderCollapsed: 'vc-assistant:sider-collapsed',
  mcpServers: 'vc-assistant:mcp-servers',
  mcpEnabled: 'vc-assistant:mcp-enabled',
  mcpModel: 'vc-assistant:mcp-model',
} as const

const DEFAULT_API_BASE_URL = 'https://api.deepseek.com/v1'
const DEFAULT_API_MODEL = 'deepseek-flash'
const DEFAULT_VOICE_BASE_URL = 'https://api.deepseek.com'
const DEFAULT_SYSTEM_PROMPT = '你是一个友好、可靠的中文 AI 助手。请准确、清晰地回答用户的问题。'
const DEFAULT_VOICE_SYSTEM_PROMPT =
  '你正在通过语音与用户通话。请使用简短、自然的口语，每次回答控制在 1～3 句。不要使用 Markdown、表格、代码块、公式或项目符号。复杂内容先给出口头摘要，再询问是否需要文字详情。'

export const createDefaultUserProfile = (): UserProfile => ({
  enabled: true,
  displayName: '',
  role: '',
  roleDetail: '',
  interests: '',
  goals: '',
  answerStyle: 'balanced',
  notes: '',
})

const USER_ROLE_LABELS: Record<Exclude<UserRole, ''>, Record<Locale, string>> = {
  student: { 'zh-CN': '学生', 'en-US': 'Student' },
  developer: { 'zh-CN': '开发者 / 工程师', 'en-US': 'Developer / Engineer' },
  researcher: { 'zh-CN': '研究人员', 'en-US': 'Researcher' },
  designer: { 'zh-CN': '设计师', 'en-US': 'Designer' },
  product: { 'zh-CN': '产品 / 项目负责人', 'en-US': 'Product / Project Lead' },
  creator: { 'zh-CN': '内容创作者', 'en-US': 'Content Creator' },
  business: { 'zh-CN': '商务 / 运营', 'en-US': 'Business / Operations' },
  other: { 'zh-CN': '其他身份', 'en-US': 'Other' },
}

const ANSWER_STYLE_LABELS: Record<AnswerStyle, Record<Locale, string>> = {
  concise: { 'zh-CN': '简洁直接', 'en-US': 'Concise and direct' },
  balanced: { 'zh-CN': '均衡详细', 'en-US': 'Balanced' },
  detailed: { 'zh-CN': '深入教学', 'en-US': 'Detailed and educational' },
}

export const userRoleLabel = (role: UserProfile['role'], locale: Locale) =>
  role ? USER_ROLE_LABELS[role][locale] : locale === 'zh-CN' ? '请选择' : 'Select'

export const answerStyleLabel = (style: AnswerStyle, locale: Locale) =>
  ANSWER_STYLE_LABELS[style][locale]

const LEGACY_KEYS: Partial<Record<keyof typeof KEYS, string>> = {
  apiKey: 'chat-demo:api-key',
  locale: 'chat-demo:locale',
  location: 'chat-demo:location',
  themePreference: 'chat-demo:theme-preference',
  ttsVoice: 'chat-demo:tts-voice',
  thinking: 'chat-demo:thinking',
  search: 'chat-demo:search',
  siderCollapsed: 'chat-demo:sider-collapsed',
}

const read = (key: string) => {
  try {
    const legacy = LEGACY_KEYS[key as keyof typeof KEYS]
    return localStorage.getItem(key) ?? (legacy ? localStorage.getItem(legacy) : null)
  } catch {
    return null
  }
}

export const SETTINGS_WRITE_ERROR_EVENT = 'vc-assistant:settings-write-error'

const notifySettingsWriteError = () => {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(SETTINGS_WRITE_ERROR_EVENT))
    }
  } catch {
    // 事件分发失败不应掩盖原设置写入失败。
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    // 存储不可用时只在内存中生效，同时通知界面提示用户保存未持久化。
    notifySettingsWriteError()
  }
}

const pendingWrites = new Map<string, string | null>()
let flushTimer: ReturnType<typeof setTimeout> | null = null

/** 立即落盘排队中的高频偏好写入；页面隐藏或恢复快照前调用，避免丢失或覆盖。 */
const flushPendingWrites = () => {
  if (flushTimer !== null) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (pendingWrites.size === 0) {
    return
  }
  for (const [key, value] of pendingWrites) {
    write(key, value)
  }
  pendingWrites.clear()
}

/** 高频开关先更新内存态并合并写盘，让按钮点击的首帧不被同步序列化阻塞。 */
const queueWrite = (key: string, value: string | null) => {
  pendingWrites.set(key, value)
  if (flushTimer !== null) {
    return
  }
  flushTimer = setTimeout(() => {
    flushTimer = null
    flushPendingWrites()
  }, 80)
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPendingWrites)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushPendingWrites()
    }
  })
}

/** 位置选择模式跟随浏览器语言，与应用内选择的界面语言无关。 */
export const isChineseBrowser = (): boolean =>
  (typeof navigator === 'undefined' ? 'zh' : navigator.language).toLowerCase().startsWith('zh')

const initialLocale = (): Locale => {
  const saved = read(KEYS.locale)
  if (saved === 'zh-CN' || saved === 'en-US') {
    return saved
  }
  return isChineseBrowser() ? 'zh-CN' : 'en-US'
}

const initialLocation = (): UserLocation | null => {
  try {
    const location = normalizeLocation(JSON.parse(read(KEYS.location) ?? 'null'))
    if (!location) {
      return null
    }
    return isChineseBrowser()
      ? location.region === 'CN' && location.province
        ? location
        : null
      : { region: location.region }
  } catch {
    return null
  }
}

/** 未保存过时跟随系统 */
const initialThemePreference = (): ThemePreference => {
  const saved = read(KEYS.themePreference)
  if (saved === 'dark' || saved === 'system') {
    return saved
  }
  // 旧版鲸蓝主题统一迁移到 Claude 暖米色日间主题。
  return 'light'
}

const initialFontSize = (): FontSize => {
  const saved = read(KEYS.fontSize)
  return saved === 'small' || saved === 'large' || saved === 'xlarge' ? saved : 'medium'
}

const initialMemoryMode = (): MemoryMode => {
  const saved = read(KEYS.memoryMode)
  return saved === 'off' || saved === 'manual' ? saved : 'auto'
}

const initialThinkingLevel = (): ThinkingLevel => {
  const saved = read(KEYS.thinking)
  if (saved === 'off' || saved === 'low' || saved === 'medium' || saved === 'high') {
    return saved
  }
  // 兼容旧版布尔开关：关闭 → 不思考，开启 → 中思考。
  return saved === 'false' ? 'off' : 'medium'
}

export const AGENT_MAX_ROUND_OPTIONS = [6, 12, 24, 36, 0] as const

/** 0 表示不限制；旧版本保存的 2–12 轮会归一到最接近的新档位。 */
export const normalizeAgentMaxRounds = (value: number) => {
  if (!Number.isFinite(value)) {
    return 6
  }
  const rounded = Math.max(0, Math.round(value))
  if (rounded === 0) {
    return 0
  }
  if (rounded <= 6) {
    return 6
  }
  if (rounded <= 12) {
    return 12
  }
  if (rounded <= 24) {
    return 24
  }
  return 36
}

const initialAgentMaxRounds = () => normalizeAgentMaxRounds(Number(read(KEYS.agentMaxRounds) ?? 6))

const initialCapabilityProfile = (): CapabilityProfile => {
  const saved = read(KEYS.capabilityProfile)
  if (saved === 'readonly' || saved === 'workspace' || saved === 'full') {
    return saved
  }
  // 旧版本没有档位：已有系统/Shizuku/无障碍权限的升级用户保留完整能力，其余留在工作区创作。
  return ['systemAccessEnabled', 'systemShellEnabled', 'systemAutomationEnabled'].some(
    (key) => read(KEYS[key as keyof typeof KEYS]) === 'true'
  )
    ? 'full'
    : 'workspace'
}

const initialToolPolicyOverrides = (): ToolPolicyOverrides => {
  try {
    const parsed: unknown = JSON.parse(read(KEYS.toolPolicyOverrides) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    const overrides: ToolPolicyOverrides = {}
    for (const [name, policy] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        name &&
        name.length <= 100 &&
        (policy === 'auto' || policy === 'ask' || policy === 'deny')
      ) {
        overrides[name] = policy
      }
    }
    return overrides
  } catch {
    return {}
  }
}

export const normalizeCompactionThreshold = (value: number) =>
  Number.isFinite(value) ? Math.min(90, Math.max(50, Math.round(value))) : 75

const initialCompactionThreshold = () =>
  normalizeCompactionThreshold(Number(read(KEYS.contextCompactionThreshold) ?? 75))

export const normalizeRecentTurns = (value: number) =>
  Number.isFinite(value) ? Math.min(12, Math.max(2, Math.round(value))) : 6

const initialRecentTurns = () => normalizeRecentTurns(Number(read(KEYS.contextRecentTurns) ?? 6))

const isUserRole = (value: unknown): value is UserRole =>
  value === '' ||
  value === 'student' ||
  value === 'developer' ||
  value === 'researcher' ||
  value === 'designer' ||
  value === 'product' ||
  value === 'creator' ||
  value === 'business' ||
  value === 'other'

const initialUserProfile = (): UserProfile => {
  const defaults = createDefaultUserProfile()
  try {
    const parsed = JSON.parse(read(KEYS.userProfile) ?? 'null') as Partial<UserProfile> | null
    if (!parsed || typeof parsed !== 'object') {
      return defaults
    }
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : defaults.enabled,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName.slice(0, 40) : '',
      role: isUserRole(parsed.role) ? parsed.role : '',
      roleDetail: typeof parsed.roleDetail === 'string' ? parsed.roleDetail.slice(0, 80) : '',
      interests: typeof parsed.interests === 'string' ? parsed.interests.slice(0, 200) : '',
      goals: typeof parsed.goals === 'string' ? parsed.goals.slice(0, 500) : '',
      answerStyle:
        parsed.answerStyle === 'concise' || parsed.answerStyle === 'detailed'
          ? parsed.answerStyle
          : 'balanced',
      notes: typeof parsed.notes === 'string' ? parsed.notes.slice(0, 500) : '',
    }
  } catch {
    return defaults
  }
}

const initialProtocol = (): ApiProtocol =>
  read(KEYS.apiProtocol) === 'deepseek' ? 'deepseek' : 'openai'

const initialSpeechProvider = (key: string): SpeechProviderId => {
  const saved = read(key)
  return saved === 'openai-compatible' || saved === 'local' ? saved : 'deepseek'
}

const LOCAL_TTS_VOICES = new Set(['en_US-hfc_female', 'en_US-hfc_male', 'en_US-joe'])

const initialTtsVoice = (): string => {
  const saved = read(KEYS.ttsVoice)
  if (read(KEYS.ttsProvider) === 'local') {
    return saved && LOCAL_TTS_VOICES.has(saved) ? saved : 'en_US-hfc_female'
  }
  return saved || 'tide'
}

const initialTtsSpeed = (): number => {
  const value = Number(read(KEYS.ttsSpeed) ?? 1.0)
  return Number.isFinite(value) ? Math.min(2.0, Math.max(0.5, value)) : 1.0
}

const isModelProfile = (
  value: unknown
): value is Omit<ModelProfile, 'apiKey'> & { apiKey?: string } =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value &&
  'name' in value &&
  'model' in value &&
  'baseUrl' in value &&
  (!('apiKey' in value) || typeof value.apiKey === 'string') &&
  'difficulty' in value &&
  typeof value.id === 'string' &&
  typeof value.name === 'string' &&
  typeof value.model === 'string' &&
  typeof value.baseUrl === 'string' &&
  (value.difficulty === 'easy' || value.difficulty === 'hard') &&
  (!('reasoningMode' in value) ||
    value.reasoningMode === undefined ||
    value.reasoningMode === 'auto' ||
    value.reasoningMode === 'none' ||
    value.reasoningMode === 'effort' ||
    value.reasoningMode === 'budget')

const initialModelProfiles = (): ModelProfile[] => {
  try {
    const parsed: unknown = JSON.parse(read(KEYS.modelProfiles) ?? '[]')
    if (Array.isArray(parsed)) {
      const profiles = parsed.filter(isModelProfile).map((profile) => ({
        ...profile,
        apiKey: profile.apiKey ?? '',
      }))
      if (profiles.length > 0) {
        return profiles
      }
    }
  } catch {
    // 配置损坏时回退到当前单模型设置
  }
  const model = read(KEYS.apiModel) || DEFAULT_API_MODEL
  return [
    {
      id: 'default',
      name: model === 'deepseek-flash' ? 'DeepSeek Flash' : model,
      model,
      baseUrl: read(KEYS.apiBaseUrl) || DEFAULT_API_BASE_URL,
      apiKey: read(KEYS.apiKey) || '',
      difficulty: 'easy',
    },
  ]
}

const isMcpServerConfig = (value: unknown): value is McpServerConfig =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as McpServerConfig).id === 'string' &&
  typeof (value as McpServerConfig).name === 'string' &&
  typeof (value as McpServerConfig).url === 'string' &&
  (value as McpServerConfig).url.startsWith('http')

const initialMcpServers = (): McpServerConfig[] => {
  try {
    const parsed: unknown = JSON.parse(read(KEYS.mcpServers) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isMcpServerConfig) : []
  } catch {
    return []
  }
}

const initialMcpModel = (): McpModelSelection | null => {
  try {
    const parsed: unknown = JSON.parse(read(KEYS.mcpModel) ?? 'null')
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as McpModelSelection).serverId === 'string' &&
      typeof (parsed as McpModelSelection).modelId === 'string' &&
      typeof (parsed as McpModelSelection).modelName === 'string'
    ) {
      return parsed as McpModelSelection
    }
  } catch {
    // 配置损坏时按未选择处理
  }
  return null
}

const initialActiveModelId = (profiles: ModelProfile[]) => {
  const saved = read(KEYS.activeModelId)
  return saved && profiles.some((profile) => profile.id === saved) ? saved : profiles[0].id
}

export const createModelProfile = (): ModelProfile => ({
  id: crypto.randomUUID(),
  name: '新模型',
  model: DEFAULT_API_MODEL,
  baseUrl: DEFAULT_API_BASE_URL,
  apiKey: '',
  difficulty: 'easy',
})

export const profileDifficultyLabel = (difficulty: ModelDifficulty) =>
  difficulty === 'hard' ? '适合艰难任务' : '适合简单任务'

export const useSettings = create<Settings>(() => {
  const modelProfiles = initialModelProfiles()
  const activeModelId = initialActiveModelId(modelProfiles)
  const active = modelProfiles.find((profile) => profile.id === activeModelId) ?? modelProfiles[0]
  return {
    modelProfiles,
    activeModelId,
    apiKey: active.apiKey || read(KEYS.apiKey),
    apiBaseUrl: active.baseUrl || read(KEYS.apiBaseUrl) || DEFAULT_API_BASE_URL,
    apiModel: active.model || read(KEYS.apiModel) || DEFAULT_API_MODEL,
    apiProtocol: initialProtocol(),
    systemPrompt: read(KEYS.systemPrompt) || DEFAULT_SYSTEM_PROMPT,
    voiceSystemPrompt: read(KEYS.voiceSystemPrompt) || DEFAULT_VOICE_SYSTEM_PROMPT,
    showThinking: read(KEYS.showThinking) === null ? true : read(KEYS.showThinking) === 'true',
    contextLimit: Number(read(KEYS.contextLimit) ?? 128000) || 128000,
    contextStrategy: read(KEYS.contextStrategy) === 'truncate' ? 'truncate' : 'compress',
    contextCompactionThreshold: initialCompactionThreshold(),
    contextRecentTurns: initialRecentTurns(),
    voiceApiKey: read(KEYS.voiceApiKey),
    searchApiKey: read(KEYS.searchApiKey),
    tavilyApiKey: read(KEYS.tavilyApiKey),
    braveSearchApiKey: read(KEYS.braveSearchApiKey),
    searxngUrl: read(KEYS.searxngUrl) ?? '',
    agentMode: read(KEYS.agentMode) !== 'false',
    capabilityProfile: initialCapabilityProfile(),
    toolPolicyOverrides: initialToolPolicyOverrides(),
    agentMaxRounds: initialAgentMaxRounds(),
    confirmAgentWrites: read(KEYS.confirmAgentWrites) !== 'false',
    confirmAgentGenerate: read(KEYS.confirmAgentGenerate) === 'true',
    asrProvider: initialSpeechProvider(KEYS.asrProvider),
    asrBaseUrl: read(KEYS.asrBaseUrl) || DEFAULT_VOICE_BASE_URL,
    asrModel: read(KEYS.asrModel) || '',
    ttsProvider: initialSpeechProvider(KEYS.ttsProvider),
    ttsBaseUrl: read(KEYS.ttsBaseUrl) || DEFAULT_VOICE_BASE_URL,
    ttsModel: read(KEYS.ttsModel) || '',
    ttsVoice: initialTtsVoice(),
    ttsSpeed: initialTtsSpeed(),
    autoReadAloud: read(KEYS.autoReadAloud) === 'true',
    locale: initialLocale(),
    location: initialLocation(),
    themePreference: initialThemePreference(),
    fontSize: initialFontSize(),
    userProfile: initialUserProfile(),
    memoryMode: initialMemoryMode(),
    skillsEnabled: read(KEYS.skillsEnabled) !== 'false',
    systemAccessEnabled: read(KEYS.systemAccessEnabled) === 'true',
    systemAppsEnabled: read(KEYS.systemAppsEnabled) === 'true',
    systemFilesEnabled: read(KEYS.systemFilesEnabled) === 'true',
    systemPhoneFilesEnabled: read(KEYS.systemPhoneFilesEnabled) === 'true',
    systemShellEnabled: read(KEYS.systemShellEnabled) === 'true',
    systemAutomationEnabled: read(KEYS.systemAutomationEnabled) === 'true',
    screenVisionEnabled: read(KEYS.screenVisionEnabled) !== 'false',
    screenVisionProfileId: read(KEYS.screenVisionProfileId) || '',
    webDownloadsEnabled: read(KEYS.webDownloadsEnabled) !== 'false',
    browserControlEnabled: read(KEYS.browserControlEnabled) === 'true',
    thinkingLevel: initialThinkingLevel(),
    search: read(KEYS.search) === 'true',
    // 兼容旧版“深度研究”开关，升级后自动视为专家模式。
    expertMode: (read(KEYS.expertMode) ?? read('vc-assistant:deep-research')) === 'true',
    siderCollapsed: read(KEYS.siderCollapsed) === 'true',
    mcpServers: initialMcpServers(),
    mcpEnabled: read(KEYS.mcpEnabled) !== 'false',
    mcpModel: initialMcpModel(),
  }
})

/**
 * Android 端启用 Keystore 保险柜后：内存仍同步持有明文供所有调用方读取，
 * localStorage 只存密文与剥离密钥后的配置 JSON；Web 端无 Keystore，维持原有 localStorage 行为。
 */
const isVaultActive = isSecretVaultAvailable()

const serializeProfiles = (profiles: ModelProfile[]): string =>
  JSON.stringify(isVaultActive ? stripModelProfileSecrets(profiles) : profiles)

const serializeMcpServers = (servers: McpServerConfig[]): string =>
  JSON.stringify(isVaultActive ? stripMcpServerTokens(servers) : servers)

const secretVault = createSecretVault({
  storage: {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
    removeItem: (key) => localStorage.removeItem(key),
  },
  bridge: createNativeSecretBridge(),
  getSource: () => useSettings.getState(),
  applySecrets: (data: VaultData) => {
    const state = useSettings.getState()
    const modelProfiles = state.modelProfiles.map((profile) => ({
      ...profile,
      apiKey: data.profileKeys[profile.id] ?? '',
    }))
    const mcpServers = state.mcpServers.map((server) => ({
      ...server,
      token: data.mcpTokens[server.id],
    }))
    const active =
      modelProfiles.find((profile) => profile.id === state.activeModelId) ?? modelProfiles[0]
    useSettings.setState({
      modelProfiles,
      mcpServers,
      apiKey: active?.apiKey || null,
      voiceApiKey: data.keys.voiceApiKey ?? null,
      searchApiKey: data.keys.searchApiKey ?? null,
      tavilyApiKey: data.keys.tavilyApiKey ?? null,
      braveSearchApiKey: data.keys.braveSearchApiKey ?? null,
    })
  },
  onPersistError: notifySettingsWriteError,
})

const persistSecretsIfNeeded = () => {
  if (isVaultActive) {
    secretVault.persist()
  }
}

/** 启动渲染前调用：解密 Keystore 密文水合进内存，并完成旧明文迁移清理。失败时抛出由入口提示。 */
export const hydrateSecrets = async (): Promise<void> => {
  if (isVaultActive) {
    await secretVault.hydrate()
  }
}

/** 简单 setter 的统一实现：写入 localStorage 后更新内存状态（与原逐个 setter 行为一致）。 */
const makeSetter =
  <K extends keyof Settings>(
    storageKey: string,
    field: K,
    serialize: (value: Settings[K]) => string | null = (value) => String(value)
  ) =>
  (value: Settings[K]) => {
    write(storageKey, serialize(value))
    useSettings.setState({ [field]: value } as unknown as Partial<Settings>)
  }

/** 高频切换类偏好：先同步更新内存态，写盘合并到短防抖窗口内。 */
const makeDeferredSetter =
  <K extends keyof Settings>(storageKey: string, field: K) =>
  (value: Settings[K]) => {
    queueWrite(storageKey, String(value))
    useSettings.setState({ [field]: value } as unknown as Partial<Settings>)
  }

export const setLocale = makeSetter(KEYS.locale, 'locale')

export const setLocation = (value: UserLocation | null) => {
  const location = normalizeLocation(value)
  write(KEYS.location, location ? JSON.stringify(location) : null)
  useSettings.setState({ location })
}

export const setThemePreference = makeSetter(KEYS.themePreference, 'themePreference')

export const setMemoryMode = makeSetter(KEYS.memoryMode, 'memoryMode')

export const setSkillsEnabled = makeSetter(KEYS.skillsEnabled, 'skillsEnabled')

export const setSystemAccessEnabled = makeSetter(KEYS.systemAccessEnabled, 'systemAccessEnabled')

export const setSystemAppsEnabled = makeSetter(KEYS.systemAppsEnabled, 'systemAppsEnabled')

export const setSystemFilesEnabled = makeSetter(KEYS.systemFilesEnabled, 'systemFilesEnabled')

export const setSystemPhoneFilesEnabled = makeSetter(
  KEYS.systemPhoneFilesEnabled,
  'systemPhoneFilesEnabled'
)

export const setSystemShellEnabled = makeSetter(KEYS.systemShellEnabled, 'systemShellEnabled')

export const setSystemAutomationEnabled = makeSetter(
  KEYS.systemAutomationEnabled,
  'systemAutomationEnabled'
)

export const setScreenVisionEnabled = makeSetter(KEYS.screenVisionEnabled, 'screenVisionEnabled')

export const setScreenVisionProfileId = makeSetter(
  KEYS.screenVisionProfileId,
  'screenVisionProfileId'
)

export const setWebDownloadsEnabled = makeSetter(KEYS.webDownloadsEnabled, 'webDownloadsEnabled')

export const setBrowserControlEnabled = makeSetter(
  KEYS.browserControlEnabled,
  'browserControlEnabled'
)

export const setFontSize = makeSetter(KEYS.fontSize, 'fontSize')

const normalizeUserProfile = (profile: UserProfile): UserProfile => ({
  enabled: profile.enabled,
  displayName: profile.displayName.trim().slice(0, 40),
  role: profile.role,
  roleDetail: profile.roleDetail.trim().slice(0, 80),
  interests: profile.interests.trim().slice(0, 200),
  goals: profile.goals.trim().slice(0, 500),
  answerStyle: profile.answerStyle,
  notes: profile.notes.trim().slice(0, 500),
})

export const setUserProfile = (profile: UserProfile) => {
  const next = normalizeUserProfile(profile)
  write(KEYS.userProfile, JSON.stringify(next))
  useSettings.setState({ userProfile: next })
}

export const updateUserProfile = (patch: Partial<UserProfile>) => {
  setUserProfile({ ...useSettings.getState().userProfile, ...patch })
}

export const clearUserProfile = () => {
  setUserProfile(createDefaultUserProfile())
}

export const personalizeSystemPrompt = (
  basePrompt: string,
  profile: UserProfile,
  locale: Locale,
  voice = false
) => {
  if (!profile.enabled) {
    return basePrompt
  }
  const details: string[] = []
  if (profile.displayName) {
    details.push(
      locale === 'zh-CN' ? `称呼：${profile.displayName}` : `Preferred name: ${profile.displayName}`
    )
  }
  if (profile.role || profile.roleDetail) {
    const role = userRoleLabel(profile.role, locale)
    const detail = profile.roleDetail
    details.push(
      locale === 'zh-CN'
        ? `身份/职业：${[role === '请选择' ? '' : role, detail].filter(Boolean).join('；')}`
        : `Role/background: ${[role === 'Select' ? '' : role, detail].filter(Boolean).join('; ')}`
    )
  }
  if (profile.interests) {
    details.push(
      locale === 'zh-CN'
        ? `兴趣/领域：${profile.interests}`
        : `Interests/domains: ${profile.interests}`
    )
  }
  if (profile.goals) {
    details.push(
      locale === 'zh-CN' ? `当前目标：${profile.goals}` : `Current goals: ${profile.goals}`
    )
  }
  if (!voice) {
    const style =
      locale === 'zh-CN'
        ? {
            concise: '回答偏好：简洁直接，先给结论，必要时补充细节。',
            balanced: '回答偏好：结论与解释均衡，结构清晰。',
            detailed: '回答偏好：深入教学，解释原理、步骤和示例。',
          }[profile.answerStyle]
        : {
            concise: 'Answer preference: concise and direct; lead with the conclusion.',
            balanced:
              'Answer preference: balanced conclusions and explanations with clear structure.',
            detailed: 'Answer preference: detailed teaching with principles, steps, and examples.',
          }[profile.answerStyle]
    details.push(style)
  }
  if (profile.notes) {
    details.push(
      locale === 'zh-CN' ? `补充偏好：${profile.notes}` : `Additional preferences: ${profile.notes}`
    )
  }
  if (details.length === 0) {
    return basePrompt
  }
  const heading =
    locale === 'zh-CN'
      ? '用户自愿提供的个性化资料（仅用于改善回答，不要主动索取更多敏感信息）：'
      : 'Voluntary user profile for better answers (do not ask for more sensitive information):'
  return `${basePrompt}\n\n${heading}\n${details.map((item) => `- ${item}`).join('\n')}`
}

export const setTtsVoice = makeSetter(KEYS.ttsVoice, 'ttsVoice')

export const setTtsSpeed = (ttsSpeed: number) => {
  const speed = Number.isFinite(ttsSpeed) ? Math.min(2.0, Math.max(0.5, ttsSpeed)) : 1.0
  write(KEYS.ttsSpeed, String(speed))
  useSettings.setState({ ttsSpeed: speed })
}

export const setAutoReadAloud = makeDeferredSetter(KEYS.autoReadAloud, 'autoReadAloud')

const saveProfiles = (modelProfiles: ModelProfile[]) =>
  write(KEYS.modelProfiles, serializeProfiles(modelProfiles))

const activeFields = (profile: ModelProfile) => ({
  apiKey: profile.apiKey || null,
  apiBaseUrl: profile.baseUrl,
  apiModel: profile.model,
})

const writeLegacyActiveApiKey = (apiKey: string | null) => {
  write(KEYS.apiKey, isVaultActive ? null : apiKey)
}

export const setActiveModel = (id: string) => {
  const profile = useSettings.getState().modelProfiles.find((item) => item.id === id)
  if (!profile) {
    return
  }
  write(KEYS.activeModelId, id)
  writeLegacyActiveApiKey(profile.apiKey || null)
  write(KEYS.apiBaseUrl, profile.baseUrl)
  write(KEYS.apiModel, profile.model)
  useSettings.setState({ activeModelId: id, ...activeFields(profile) })
  persistSecretsIfNeeded()
}

export const updateModelProfile = (id: string, patch: Partial<Omit<ModelProfile, 'id'>>) => {
  const state = useSettings.getState()
  const modelProfiles = state.modelProfiles.map((profile) =>
    profile.id === id ? { ...profile, ...patch } : profile
  )
  saveProfiles(modelProfiles)
  const active = modelProfiles.find((profile) => profile.id === state.activeModelId)
  if (active) {
    writeLegacyActiveApiKey(active.apiKey || null)
    write(KEYS.apiBaseUrl, active.baseUrl)
    write(KEYS.apiModel, active.model)
  }
  useSettings.setState({
    modelProfiles,
    ...(active ? activeFields(active) : {}),
  })
  persistSecretsIfNeeded()
}

export const addModelProfile = (profile: ModelProfile) => {
  const modelProfiles = [...useSettings.getState().modelProfiles, profile]
  saveProfiles(modelProfiles)
  write(KEYS.activeModelId, profile.id)
  writeLegacyActiveApiKey(profile.apiKey || null)
  write(KEYS.apiBaseUrl, profile.baseUrl)
  write(KEYS.apiModel, profile.model)
  useSettings.setState({
    modelProfiles,
    activeModelId: profile.id,
    ...activeFields(profile),
  })
  persistSecretsIfNeeded()
}

export const removeModelProfile = (id: string) => {
  const state = useSettings.getState()
  if (state.modelProfiles.length <= 1) {
    return
  }
  const modelProfiles = state.modelProfiles.filter((profile) => profile.id !== id)
  saveProfiles(modelProfiles)
  if (state.activeModelId === id) {
    setActiveModel(modelProfiles[0].id)
  } else {
    useSettings.setState({ modelProfiles })
    persistSecretsIfNeeded()
  }
}

export const setApiKey = (apiKey: string | null) => {
  writeLegacyActiveApiKey(apiKey)
  const state = useSettings.getState()
  const modelProfiles = state.modelProfiles.map((profile) =>
    profile.id === state.activeModelId ? { ...profile, apiKey: apiKey ?? '' } : profile
  )
  saveProfiles(modelProfiles)
  useSettings.setState({ apiKey, modelProfiles })
  persistSecretsIfNeeded()
}

export const setApiProtocol = makeSetter(KEYS.apiProtocol, 'apiProtocol')

export const setSystemPrompt = makeSetter(KEYS.systemPrompt, 'systemPrompt')

export const setVoiceSystemPrompt = makeSetter(KEYS.voiceSystemPrompt, 'voiceSystemPrompt')

export const setShowThinking = makeSetter(KEYS.showThinking, 'showThinking')

export const setContextLimit = makeSetter(KEYS.contextLimit, 'contextLimit')

export const setContextStrategy = makeSetter(KEYS.contextStrategy, 'contextStrategy')

export const setContextCompactionThreshold = (value: number) => {
  const contextCompactionThreshold = normalizeCompactionThreshold(value)
  write(KEYS.contextCompactionThreshold, String(contextCompactionThreshold))
  useSettings.setState({ contextCompactionThreshold })
}

export const setContextRecentTurns = (value: number) => {
  const contextRecentTurns = normalizeRecentTurns(value)
  write(KEYS.contextRecentTurns, String(contextRecentTurns))
  useSettings.setState({ contextRecentTurns })
}

const makeSecretSetter =
  (
    storageKey: string,
    field: 'voiceApiKey' | 'searchApiKey' | 'tavilyApiKey' | 'braveSearchApiKey'
  ) =>
  (value: string | null) => {
    write(storageKey, isVaultActive ? null : value)
    useSettings.setState({ [field]: value } as Pick<Settings, typeof field>)
    persistSecretsIfNeeded()
  }

export const setVoiceApiKey = makeSecretSetter(KEYS.voiceApiKey, 'voiceApiKey')

export const setSearchApiKey = makeSecretSetter(KEYS.searchApiKey, 'searchApiKey')

export const setTavilyApiKey = makeSecretSetter(KEYS.tavilyApiKey, 'tavilyApiKey')

export const setBraveSearchApiKey = makeSecretSetter(KEYS.braveSearchApiKey, 'braveSearchApiKey')

export const setSearxngUrl = makeSetter(KEYS.searxngUrl, 'searxngUrl')

export const setAgentMode = makeSetter(KEYS.agentMode, 'agentMode')

export const setCapabilityProfile = makeSetter(
  KEYS.capabilityProfile,
  'capabilityProfile'
)

export const setToolPolicyOverrides = makeSetter(
  KEYS.toolPolicyOverrides,
  'toolPolicyOverrides',
  (value) => JSON.stringify(value)
)

export const setConfirmAgentWrites = makeSetter(KEYS.confirmAgentWrites, 'confirmAgentWrites')

export const setConfirmAgentGenerate = makeSetter(KEYS.confirmAgentGenerate, 'confirmAgentGenerate')

export const setAgentMaxRounds = (agentMaxRounds: number) => {
  const normalized = normalizeAgentMaxRounds(agentMaxRounds)
  write(KEYS.agentMaxRounds, String(normalized))
  useSettings.setState({ agentMaxRounds: normalized })
}

export const setAsrProvider = makeSetter(KEYS.asrProvider, 'asrProvider')

export const setAsrBaseUrl = makeSetter(KEYS.asrBaseUrl, 'asrBaseUrl')

export const setAsrModel = makeSetter(KEYS.asrModel, 'asrModel')

export const setTtsProvider = makeSetter(KEYS.ttsProvider, 'ttsProvider')

export const setTtsBaseUrl = makeSetter(KEYS.ttsBaseUrl, 'ttsBaseUrl')

export const setTtsModel = makeSetter(KEYS.ttsModel, 'ttsModel')

export const setThinkingLevel = makeDeferredSetter(KEYS.thinking, 'thinkingLevel')

export const thinkingLevelPrompt = (level: ThinkingLevel) => {
  switch (level) {
    case 'off':
      return '思考强度：不思考。直接给出答案，不要输出思考过程；若模型强制思考，请保持简短。'
    case 'low':
      return '思考强度：低。做快速的内在检查，不要输出冗长推理。'
    case 'medium':
      return '思考强度：中。进行适度推理，检查关键假设和明显错误。'
    case 'high':
      return '思考强度：高。进行深入推理，分解复杂问题，并从多个角度验证结论。'
  }
}

export const setSearch = makeDeferredSetter(KEYS.search, 'search')

export const setExpertMode = makeSetter(KEYS.expertMode, 'expertMode')

export const setSiderCollapsed = makeDeferredSetter(KEYS.siderCollapsed, 'siderCollapsed')
export const setMcpServers = (value: McpServerConfig[]) => {
  write(KEYS.mcpServers, serializeMcpServers(value))
  useSettings.setState({ mcpServers: value })
  persistSecretsIfNeeded()
}
export const setMcpEnabled = makeSetter(KEYS.mcpEnabled, 'mcpEnabled')
export const setMcpModel = makeSetter(KEYS.mcpModel, 'mcpModel', (value) =>
  value ? JSON.stringify(value) : null
)

/**
 * 全量快照恢复：写入非敏感设置到 localStorage 并更新内存状态。
 * 调用方必须先用当前设置合并好 apiKey / voiceApiKey / searchApiKey / tavilyApiKey / braveSearchApiKey /
 * modelProfiles[].apiKey / mcpServers[].token；密钥在启用 Keystore 保险柜时仅入加密保险柜，
 * 否则（Web 端）沿用原 localStorage 明文写入。
 * localStorage 写入失败时回滚已写项并抛错，避免只恢复一半设置。
 */
export const saveRestoredSettings = (next: Settings): void => {
  flushPendingWrites()
  const entries: Array<[string, string | null]> = [
    [KEYS.modelProfiles, serializeProfiles(next.modelProfiles)],
    [KEYS.activeModelId, next.activeModelId],
    [KEYS.apiKey, isVaultActive ? null : next.apiKey],
    [KEYS.apiBaseUrl, next.apiBaseUrl],
    [KEYS.apiModel, next.apiModel],
    [KEYS.apiProtocol, next.apiProtocol],
    [KEYS.systemPrompt, next.systemPrompt],
    [KEYS.voiceSystemPrompt, next.voiceSystemPrompt],
    [KEYS.showThinking, String(next.showThinking)],
    [KEYS.contextLimit, String(next.contextLimit)],
    [KEYS.contextStrategy, next.contextStrategy],
    [KEYS.contextCompactionThreshold, String(next.contextCompactionThreshold)],
    [KEYS.contextRecentTurns, String(next.contextRecentTurns)],
    [KEYS.searxngUrl, next.searxngUrl],
    [KEYS.agentMode, String(next.agentMode)],
    [KEYS.capabilityProfile, next.capabilityProfile],
    [KEYS.toolPolicyOverrides, JSON.stringify(next.toolPolicyOverrides)],
    [KEYS.agentMaxRounds, String(next.agentMaxRounds)],
    [KEYS.confirmAgentWrites, String(next.confirmAgentWrites)],
    [KEYS.confirmAgentGenerate, String(next.confirmAgentGenerate)],
    [KEYS.asrProvider, next.asrProvider],
    [KEYS.asrBaseUrl, next.asrBaseUrl],
    [KEYS.asrModel, next.asrModel],
    [KEYS.ttsProvider, next.ttsProvider],
    [KEYS.ttsBaseUrl, next.ttsBaseUrl],
    [KEYS.ttsModel, next.ttsModel],
    [KEYS.ttsVoice, next.ttsVoice],
    [KEYS.ttsSpeed, String(next.ttsSpeed)],
    [KEYS.autoReadAloud, String(next.autoReadAloud)],
    [KEYS.locale, next.locale],
    [KEYS.location, next.location ? JSON.stringify(next.location) : null],
    [KEYS.themePreference, next.themePreference],
    [KEYS.fontSize, next.fontSize],
    [KEYS.userProfile, JSON.stringify(next.userProfile)],
    [KEYS.memoryMode, next.memoryMode],
    [KEYS.skillsEnabled, String(next.skillsEnabled)],
    [KEYS.systemAccessEnabled, String(next.systemAccessEnabled)],
    [KEYS.systemAppsEnabled, String(next.systemAppsEnabled)],
    [KEYS.systemFilesEnabled, String(next.systemFilesEnabled)],
    [KEYS.systemPhoneFilesEnabled, String(next.systemPhoneFilesEnabled)],
    [KEYS.systemShellEnabled, String(next.systemShellEnabled)],
    [KEYS.systemAutomationEnabled, String(next.systemAutomationEnabled)],
    [KEYS.screenVisionEnabled, String(next.screenVisionEnabled)],
    [KEYS.screenVisionProfileId, next.screenVisionProfileId],
    [KEYS.webDownloadsEnabled, String(next.webDownloadsEnabled)],
    [KEYS.browserControlEnabled, String(next.browserControlEnabled)],
    [KEYS.thinking, next.thinkingLevel],
    [KEYS.search, String(next.search)],
    [KEYS.expertMode, String(next.expertMode)],
    [KEYS.siderCollapsed, String(next.siderCollapsed)],
    [KEYS.mcpServers, serializeMcpServers(next.mcpServers)],
    [KEYS.mcpEnabled, String(next.mcpEnabled)],
    [KEYS.mcpModel, next.mcpModel ? JSON.stringify(next.mcpModel) : null],
  ]
  const previous = new Map<string, string | null>()
  try {
    for (const [key] of entries) {
      previous.set(key, localStorage.getItem(key))
    }
    for (const [key, value] of entries) {
      if (value === null) {
        localStorage.removeItem(key)
      } else {
        localStorage.setItem(key, value)
      }
    }
  } catch (error) {
    for (const [key, value] of previous) {
      try {
        if (value === null) {
          localStorage.removeItem(key)
        } else {
          localStorage.setItem(key, value)
        }
      } catch {
        // 回滚已写字段尽力而为，原始写入错误继续抛出。
      }
    }
    throw new Error('恢复设置写入本地存储失败，已撤销本次写入', { cause: error })
  }
  useSettings.setState(next)
  persistSecretsIfNeeded()
}

/** 移除某个 MCP 服务器时，顺带清掉指向它的模型选择。 */
export const clearMcpModelForServer = (serverId: string) => {
  const current = useSettings.getState().mcpModel
  if (current && current.serverId === serverId) {
    setMcpModel(null)
  }
}
