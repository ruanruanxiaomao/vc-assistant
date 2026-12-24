import type { MemoryEntry, MemoryType } from '../memory/types.js'
import type { FileAttachment, Project, Session } from '../chat/types.js'
import type {
  Settings,
  ModelProfile,
  McpServerConfig,
  ToolPolicyOverrides,
} from '../settings.js'
import type { FlashcardsSnapshot } from '../flashcards/types.js'
import { parseFlashcardsSnapshot } from '../flashcards/store.js'
import type { PlannerSnapshot } from '../planner/types.js'
import { parsePlannerSnapshot } from '../planner/store.js'
import type { SkillSource } from '../skills/types.js'

export const FULL_SNAPSHOT_SCHEMA_VERSION = 1 as const
/** 导入快照文件体积上限（100 MB），防止误选超大文件卡死页面。 */
export const MAX_FULL_SNAPSHOT_BYTES = 100 * 1024 * 1024

export type CustomSkillSnapshot = {
  name: string
  description: string
  instructions: string
  source: Exclude<SkillSource, 'builtin'>
  enabled: boolean
}

export type FullSnapshotPayload = {
  settingsWithoutSecrets: Record<string, unknown>
  projects: Project[]
  sessions: Session[]
  memories: MemoryEntry[]
  flashcards: FlashcardsSnapshot
  planner: PlannerSnapshot
  customSkills: CustomSkillSnapshot[]
}

export type FullSnapshotFile = {
  schemaVersion: typeof FULL_SNAPSHOT_SCHEMA_VERSION
  exportedAt: string
  appVersion: string
  payload: FullSnapshotPayload
}

export type FullSnapshotSummary = {
  sessionCount: number
  messageCount: number
  memoryCount: number
  projectCount: number
  flashcardCount: number
  planCount: number
  customSkillCount: number
  exportedAt: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string')

const omitKeys = (
  source: Record<string, unknown>,
  keys: ReadonlySet<string>
): Record<string, unknown> =>
  Object.fromEntries(Object.entries(source).filter(([key]) => !keys.has(key)))

const TOP_SECRET_KEYS = new Set([
  'apiKey',
  'voiceApiKey',
  'searchApiKey',
  'tavilyApiKey',
  'braveSearchApiKey',
])
const PROFILE_SECRET_KEYS = new Set(['apiKey'])
const MCP_SECRET_KEYS = new Set(['token'])
const EPHEMERAL_KEYS = new Set(['ephemeral'])

/** 导出设置前剥离 API Key、Bearer Token 等凭据，输出可直接 JSON 序列化的纯对象。 */
export const stripSettingsSecrets = (settings: Settings): Record<string, unknown> => {
  const plain: Record<string, unknown> = omitKeys(
    JSON.parse(JSON.stringify(settings)) as Record<string, unknown>,
    TOP_SECRET_KEYS
  )
  plain.modelProfiles = settings.modelProfiles.map((profile) =>
    omitKeys({ ...profile } as unknown as Record<string, unknown>, PROFILE_SECRET_KEYS)
  )
  plain.mcpServers = settings.mcpServers.map((server) =>
    omitKeys({ ...server } as unknown as Record<string, unknown>, MCP_SECRET_KEYS)
  )
  return plain
}

const stringFields = [
  'apiBaseUrl',
  'apiModel',
  'systemPrompt',
  'voiceSystemPrompt',
  'asrBaseUrl',
  'searxngUrl',
  'asrModel',
  'ttsBaseUrl',
  'ttsModel',
  'ttsVoice',
  'screenVisionProfileId',
] as const

const booleanFields = [
  'showThinking',
  'agentMode',
  'confirmAgentWrites',
  'confirmAgentGenerate',
  'autoReadAloud',
  'skillsEnabled',
  'search',
  'expertMode',
  'siderCollapsed',
  'mcpEnabled',
  'webDownloadsEnabled',
  'browserControlEnabled',
  'systemAccessEnabled',
  'systemAppsEnabled',
  'systemFilesEnabled',
  'systemPhoneFilesEnabled',
  'systemShellEnabled',
  'systemAutomationEnabled',
  'screenVisionEnabled',
] as const

const numberFields = [
  'contextLimit',
  'agentMaxRounds',
  'contextCompactionThreshold',
  'contextRecentTurns',
  'ttsSpeed',
] as const

const enumFields: Record<string, readonly string[]> = {
  apiProtocol: ['openai', 'deepseek'],
  contextStrategy: ['compress', 'truncate'],
  asrProvider: ['deepseek', 'openai-compatible', 'local'],
  ttsProvider: ['deepseek', 'openai-compatible', 'local'],
  locale: ['zh-CN', 'en-US'],
  themePreference: ['light', 'dark', 'system'],
  fontSize: ['small', 'medium', 'large', 'xlarge'],
  memoryMode: ['off', 'manual', 'auto'],
  thinkingLevel: ['off', 'low', 'medium', 'high'],
  capabilityProfile: ['readonly', 'workspace', 'full'],
}

const mergeModelProfiles = (
  current: ModelProfile[],
  incoming: unknown,
  restoreStoredSecrets: boolean
): ModelProfile[] | null => {
  if (!Array.isArray(incoming)) {
    return null
  }
  const profiles: ModelProfile[] = []
  for (const item of incoming) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.model !== 'string' ||
      typeof item.baseUrl !== 'string' ||
      (item.difficulty !== 'easy' && item.difficulty !== 'hard')
    ) {
      continue
    }
    const existing = current.find((profile) => profile.id === item.id)
    const sameEndpointKey =
      existing && existing.baseUrl === item.baseUrl ? existing.apiKey : ''
    const apiKey =
      restoreStoredSecrets && typeof item.apiKey === 'string'
        ? item.apiKey
        : sameEndpointKey
    const profile: ModelProfile = {
      id: item.id,
      name: item.name,
      model: item.model,
      baseUrl: item.baseUrl,
      apiKey,
      difficulty: item.difficulty,
    }
    if (
      item.reasoningMode === 'auto' ||
      item.reasoningMode === 'none' ||
      item.reasoningMode === 'effort' ||
      item.reasoningMode === 'budget'
    ) {
      profile.reasoningMode = item.reasoningMode
    }
    profiles.push(profile)
  }
  return profiles.length > 0 ? profiles : null
}

const mergeMcpServers = (
  current: McpServerConfig[],
  incoming: unknown,
  restoreStoredSecrets: boolean
): McpServerConfig[] | null => {
  if (!Array.isArray(incoming)) {
    return null
  }
  const servers: McpServerConfig[] = []
  for (const item of incoming) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.url !== 'string' ||
      !item.url.startsWith('http')
    ) {
      continue
    }
    const existing = current.find((server) => server.id === item.id)
    const sameUrlToken = existing?.url === item.url ? existing.token : undefined
    const token = restoreStoredSecrets
      ? typeof item.token === 'string' && item.token
        ? item.token
        : undefined
      : sameUrlToken
    const server: McpServerConfig = {
      id: item.id,
      name: item.name,
      url: item.url,
      enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
    }
    if (token) {
      server.token = token
    }
    if (isStringArray(item.disabledTools)) {
      server.disabledTools = [...item.disabledTools]
    }
    servers.push(server)
  }
  return servers
}

/**
 * 将快照中的非敏感设置合并进当前设置：
 * 当前设备已有的 API Key、语音/搜索 Key、模型档案 Key、MCP Token 一律保留，不被空值或他人配置覆盖。
 */
export const mergeSettingsPreservingSecrets = (
  current: Settings,
  incoming: unknown,
  options: { restoreStoredSecrets?: boolean } = {}
): Settings => {
  const restoreStoredSecrets = options.restoreStoredSecrets === true
  const next: Settings = {
    ...current,
    modelProfiles: current.modelProfiles.map((profile) => ({ ...profile })),
    mcpServers: current.mcpServers.map((server) => ({ ...server })),
    userProfile: { ...current.userProfile },
  }
  if (!isRecord(incoming)) {
    return next
  }
  for (const field of stringFields) {
    const value = incoming[field]
    if (typeof value === 'string') {
      next[field] = value
    }
  }
  for (const field of booleanFields) {
    const value = incoming[field]
    if (typeof value === 'boolean') {
      next[field] = value
    }
  }
  for (const field of numberFields) {
    const value = incoming[field]
    if (isFiniteNumber(value)) {
      next[field] = value
    }
  }
  for (const [field, allowed] of Object.entries(enumFields)) {
    const value = incoming[field]
    if (typeof value === 'string' && allowed.includes(value)) {
      const target = next as unknown as Record<string, unknown>
      target[field] = value
    }
  }
  if (isRecord(incoming.toolPolicyOverrides)) {
    const overrides: ToolPolicyOverrides = {}
    for (const [name, policy] of Object.entries(incoming.toolPolicyOverrides)) {
      if (
        name &&
        name.length <= 100 &&
        (policy === 'auto' || policy === 'ask' || policy === 'deny')
      ) {
        overrides[name] = policy
      }
    }
    next.toolPolicyOverrides = overrides
  }

  const profiles = mergeModelProfiles(
    current.modelProfiles,
    incoming.modelProfiles,
    restoreStoredSecrets
  )
  if (profiles) {
    next.modelProfiles = profiles
  }
  const requestedActiveId =
    typeof incoming.activeModelId === 'string' ? incoming.activeModelId : current.activeModelId
  const active =
    profiles?.find((profile) => profile.id === requestedActiveId) ??
    next.modelProfiles.find((profile) => profile.id === requestedActiveId) ??
    next.modelProfiles[0]
  next.activeModelId = active.id
  next.apiBaseUrl = active.baseUrl
  next.apiModel = active.model
  // 顶层 apiKey 始终跟随恢复后的当前档案，避免把旧档案的密钥发给新端点。
  next.apiKey = active.apiKey || null
  next.voiceApiKey = current.voiceApiKey
  next.searchApiKey = current.searchApiKey
  next.tavilyApiKey = current.tavilyApiKey
  next.braveSearchApiKey = current.braveSearchApiKey

  const servers = mergeMcpServers(
    current.mcpServers,
    incoming.mcpServers,
    restoreStoredSecrets
  )
  if (servers) {
    next.mcpServers = servers
  }

  if (isRecord(incoming.userProfile)) {
    const profile = incoming.userProfile
    const merged = { ...next.userProfile }
    for (const key of ['displayName', 'roleDetail', 'interests', 'goals', 'notes'] as const) {
      if (typeof profile[key] === 'string') {
        merged[key] = profile[key]
      }
    }
    if (typeof profile.enabled === 'boolean') {
      merged.enabled = profile.enabled
    }
    if (typeof profile.role === 'string') {
      const roles: readonly string[] = ['', 'student', 'developer', 'researcher', 'designer', 'product', 'creator', 'business', 'other']
      if (roles.includes(profile.role)) {
        merged.role = profile.role as Settings['userProfile']['role']
      }
    }
    if (
      profile.answerStyle === 'concise' ||
      profile.answerStyle === 'balanced' ||
      profile.answerStyle === 'detailed'
    ) {
      merged.answerStyle = profile.answerStyle
    }
    next.userProfile = merged
  }

  if (incoming.location === null) {
    next.location = null
  } else if (
    isRecord(incoming.location) &&
    typeof incoming.location.region === 'string'
  ) {
    next.location = { ...incoming.location } as unknown as Settings['location']
  }
  return next
}

const REPLY_STATUSES = new Set(['pending', 'streaming', 'done', 'stopped', 'error'])

const isFileAttachment = (value: unknown): value is FileAttachment =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  value.id.length > 0 &&
  (value.serverId === null || typeof value.serverId === 'string') &&
  typeof value.name === 'string' &&
  isFiniteNumber(value.size) &&
  typeof value.isImage === 'boolean' &&
  typeof value.mimeType === 'string'

const isNullableString = (value: unknown): value is string | null | undefined =>
  value == null || typeof value === 'string'

const isReplyBlock = (value: unknown): boolean => {
  if (!isRecord(value) || typeof value.type !== 'string') {
    return false
  }
  switch (value.type) {
    case 'text':
      return (
        typeof value.text === 'string' &&
        (value.citations === undefined ||
          (Array.isArray(value.citations) &&
            value.citations.every(
              (citation) =>
                isRecord(citation) &&
                typeof citation.url === 'string' &&
                isNullableString(citation.title)
            )))
      )
    case 'thinking':
      return typeof value.thinking === 'string'
    case 'server_tool_use':
      return (
        typeof value.id === 'string' &&
        typeof value.name === 'string' &&
        isRecord(value.input) &&
        typeof value.input.action === 'string'
      )
    case 'web_search_tool_result':
      return (
        typeof value.tool_use_id === 'string' &&
        Array.isArray(value.content) &&
        value.content.every((item) => {
          if (!isRecord(item)) {
            return false
          }
          if (item.type === 'web_search_result') {
            return (
              typeof item.url === 'string' &&
              typeof item.title === 'string' &&
              isNullableString(item.snippet) &&
              isNullableString(item.site_icon) &&
              isNullableString(item.site_name) &&
              isNullableString(item.page_age)
            )
          }
          return item.type === 'web_search_tool_result_error' && typeof item.error_code === 'string'
        })
      )
    case 'web_fetch_tool_result':
      if (typeof value.tool_use_id !== 'string' || !isRecord(value.content)) {
        return false
      }
      if (value.content.type === 'web_fetch_tool_result_error') {
        return typeof value.content.error_code === 'string'
      }
      return (
        value.content.type === 'web_fetch_result' &&
        typeof value.content.url === 'string' &&
        isNullableString(value.content.published_at) &&
        isRecord(value.content.content) &&
        isNullableString(value.content.content.title)
      )
    default:
      return false
  }
}

const isMessage = (value: unknown): value is Session['messages'][number] => {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    value.id.length === 0 ||
    !isFiniteNumber(value.createdAt)
  ) {
    return false
  }
  if (value.role === 'user') {
    return (
      typeof value.content === 'string' &&
      Array.isArray(value.files) &&
      value.files.every(isFileAttachment)
    )
  }
  if (value.role === 'assistant') {
    return (
      (value.model === null || typeof value.model === 'string') &&
      typeof value.prefix === 'boolean' &&
      typeof value.status === 'string' &&
      REPLY_STATUSES.has(value.status) &&
      Array.isArray(value.blocks) &&
      value.blocks.every(isReplyBlock)
    )
  }
  return false
}

const isGroupConfig = (value: unknown): boolean => {
  if (value === undefined) {
    return true
  }
  if (!isRecord(value) || !Array.isArray(value.participants)) {
    return false
  }
  return value.participants.every(
    (person) =>
      isRecord(person) &&
      typeof person.id === 'string' &&
      typeof person.name === 'string' &&
      typeof person.role === 'string' &&
      typeof person.color === 'string'
  )
}

const isSession = (value: unknown): value is Session =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  value.id.length > 0 &&
  typeof value.title === 'string' &&
  isFiniteNumber(value.createdAt) &&
  isFiniteNumber(value.updatedAt) &&
  Array.isArray(value.messages) &&
  value.messages.every(isMessage) &&
  isGroupConfig(value.group) &&
  (value.projectId === undefined || typeof value.projectId === 'string')

const parseProjects = (value: unknown): Project[] | null => {
  if (!Array.isArray(value)) {
    return null
  }
  const projects: Project[] = []
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      item.id.length === 0 ||
      typeof item.name !== 'string' ||
      !isFiniteNumber(item.createdAt) ||
      !isFiniteNumber(item.updatedAt)
    ) {
      return null
    }
    projects.push({
      id: item.id,
      name: item.name,
      description: typeof item.description === 'string' ? item.description : '',
      paths: isStringArray(item.paths) ? item.paths : [],
      ...(isStringArray(item.mountIds) ? { mountIds: item.mountIds } : {}),
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    })
  }
  return projects
}

const MEMORY_TYPES = new Set<MemoryType>(['preference', 'fact', 'project', 'event', 'procedure'])

const parseMemories = (value: unknown): MemoryEntry[] | null => {
  if (!Array.isArray(value)) {
    return null
  }
  const memories: MemoryEntry[] = []
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      item.id.length === 0 ||
      typeof item.text !== 'string' ||
      typeof item.type !== 'string' ||
      !MEMORY_TYPES.has(item.type as MemoryType) ||
      !isFiniteNumber(item.createdAt) ||
      !isFiniteNumber(item.updatedAt)
    ) {
      return null
    }
    memories.push({
      id: item.id,
      text: item.text,
      type: item.type as MemoryType,
      keywords: isStringArray(item.keywords) ? item.keywords : [],
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      useCount: isFiniteNumber(item.useCount) ? item.useCount : 0,
      pinned: typeof item.pinned === 'boolean' ? item.pinned : false,
      enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
      ...(typeof item.spaceId === 'string' ? { spaceId: item.spaceId } : {}),
      ...(typeof item.sourceSessionId === 'string' ? { sourceSessionId: item.sourceSessionId } : {}),
      ...(typeof item.sourceMessageId === 'string' ? { sourceMessageId: item.sourceMessageId } : {}),
      ...(isFiniteNumber(item.lastUsedAt) ? { lastUsedAt: item.lastUsedAt } : {}),
    })
  }
  return memories
}

const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const SKILL_SOURCES = new Set(['github', 'zip', 'manual', 'agent', 'workspace'])

const parseCustomSkills = (value: unknown): CustomSkillSnapshot[] | null => {
  if (value === undefined) {
    return []
  }
  if (!Array.isArray(value)) {
    return null
  }
  const skills: CustomSkillSnapshot[] = []
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.name !== 'string' ||
      !SKILL_NAME_PATTERN.test(item.name) ||
      item.name.length > 64 ||
      typeof item.description !== 'string' ||
      !item.description.trim() ||
      item.description.length > 1024 ||
      typeof item.instructions !== 'string' ||
      !item.instructions.trim() ||
      item.source === 'builtin'
    ) {
      return null
    }
    skills.push({
      name: item.name,
      description: item.description.trim(),
      instructions: item.instructions.trim(),
      source:
        typeof item.source === 'string' && SKILL_SOURCES.has(item.source)
          ? (item.source as CustomSkillSnapshot['source'])
          : 'manual',
      enabled: item.enabled !== false,
    })
  }
  return skills
}

/** 严格校验 vc-backup-v1.json 结构；任何关键结构不合法都抛错，调用方在写入前拒绝。 */
export const validateFullSnapshot = (raw: unknown): FullSnapshotFile => {
  if (!isRecord(raw)) {
    throw new Error('备份文件不是有效的 JSON 对象')
  }
  if (raw.schemaVersion !== FULL_SNAPSHOT_SCHEMA_VERSION) {
    throw new Error('备份文件版本不受支持（仅支持 schemaVersion = 1）')
  }
  if (typeof raw.exportedAt !== 'string' || !Number.isFinite(Date.parse(raw.exportedAt))) {
    throw new Error('备份文件缺少有效的导出时间')
  }
  const payload = raw.payload
  if (!isRecord(payload)) {
    throw new Error('备份文件缺少 payload 数据体')
  }

  if (!Array.isArray(payload.sessions) || !payload.sessions.every(isSession)) {
    throw new Error('备份文件中的会话数据格式损坏')
  }
  const projects = parseProjects(payload.projects)
  if (!projects) {
    throw new Error('备份文件中的项目数据格式损坏')
  }
  const memories = parseMemories(payload.memories)
  if (!memories) {
    throw new Error('备份文件中的长期记忆数据格式损坏')
  }
  const flashcards = parseFlashcardsSnapshot(payload.flashcards)
  if (!flashcards) {
    throw new Error('备份文件中的闪卡数据格式损坏')
  }
  const planner = parsePlannerSnapshot(payload.planner)
  if (!planner) {
    throw new Error('备份文件中的备考计划数据格式损坏')
  }
  const customSkills = parseCustomSkills(payload.customSkills)
  if (!customSkills) {
    throw new Error('备份文件中的自定义技能格式损坏')
  }

  return {
    schemaVersion: FULL_SNAPSHOT_SCHEMA_VERSION,
    exportedAt: raw.exportedAt,
    appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : '',
    payload: {
      settingsWithoutSecrets: isRecord(payload.settingsWithoutSecrets)
        ? payload.settingsWithoutSecrets
        : {},
      projects,
      // 防御性去掉临时会话标记，避免恢复出“不落盘”的幽灵会话
      sessions: payload.sessions.map(
        (session) =>
          omitKeys({ ...session } as unknown as Record<string, unknown>, EPHEMERAL_KEYS) as unknown as Session
      ),
      memories,
      flashcards,
      planner,
      customSkills,
    },
  }
}

export const summarizeFullSnapshot = (snapshot: FullSnapshotFile): FullSnapshotSummary => ({
  sessionCount: snapshot.payload.sessions.length,
  messageCount: snapshot.payload.sessions.reduce(
    (sum, session) => sum + session.messages.length,
    0
  ),
  memoryCount: snapshot.payload.memories.length,
  projectCount: snapshot.payload.projects.length,
  flashcardCount: snapshot.payload.flashcards.cards.length,
  planCount: snapshot.payload.planner.plans.length,
  customSkillCount: snapshot.payload.customSkills.length,
  exportedAt: snapshot.exportedAt,
})
