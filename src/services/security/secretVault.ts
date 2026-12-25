import { Capacitor, registerPlugin } from '@capacitor/core'

/** 保险柜在 localStorage 中唯一的存储键：值始终是 Keystore 加密后的密文。 */
export const SECRET_VAULT_STORAGE_KEY = 'vc-assistant:secret-vault'

/** 旧版本或迁移中途残留的明文 localStorage 键，写入密文成功后才允许清除。 */
const PLAINTEXT_STORAGE_KEYS = [
  'vc-assistant:api-key',
  'chat-demo:api-key',
  'vc-assistant:voice-api-key',
  'vc-assistant:search-api-key',
  'vc-assistant:tavily-api-key',
  'vc-assistant:brave-search-api-key',
] as const

export type VaultData = {
  version: 1
  profileKeys: Record<string, string>
  mcpTokens: Record<string, string>
  keys: {
    voiceApiKey?: string
    searchApiKey?: string
    tavilyApiKey?: string
    braveSearchApiKey?: string
  }
}

/** 与 useSettings 中密钥相关的最小结构切片，避免反向 import settings 形成循环依赖。 */
export type SecretSource = {
  modelProfiles: Array<{ id: string; apiKey: string }>
  mcpServers: Array<{ id: string; token?: string }>
  voiceApiKey: string | null
  searchApiKey: string | null
  tavilyApiKey: string | null
  braveSearchApiKey: string | null
}

export type SecretBridge = {
  encrypt(plaintext: string): Promise<string>
  decrypt(ciphertext: string): Promise<string>
}

export type VaultStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

type NativeSecretVaultPlugin = {
  encrypt(options: { plaintext: string }): Promise<{ value: string }>
  decrypt(options: { ciphertext: string }): Promise<{ value: string }>
}

const nativePlugin = registerPlugin<NativeSecretVaultPlugin>('SecretVault')

export const isSecretVaultAvailable = (): boolean =>
  Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('SecretVault')

export const createNativeSecretBridge = (): SecretBridge => ({
  encrypt: async (plaintext) => (await nativePlugin.encrypt({ plaintext })).value,
  decrypt: async (ciphertext) => (await nativePlugin.decrypt({ ciphertext })).value,
})

export const stripModelProfileSecrets = <T extends { apiKey: string }>(
  profiles: readonly T[]
): Array<Omit<T, 'apiKey'>> =>
  profiles.map(
    (profile) =>
      Object.fromEntries(Object.entries(profile).filter(([key]) => key !== 'apiKey')) as Omit<
        T,
        'apiKey'
      >
  )

export const stripMcpServerTokens = <T extends { token?: string }>(
  servers: readonly T[]
): Array<Omit<T, 'token'>> =>
  servers.map(
    (server) =>
      Object.fromEntries(Object.entries(server).filter(([key]) => key !== 'token')) as Omit<
        T,
        'token'
      >
  )

export const extractVaultData = (source: SecretSource): VaultData => {
  const profileKeys: Record<string, string> = {}
  for (const profile of source.modelProfiles) {
    if (profile.apiKey) {
      profileKeys[profile.id] = profile.apiKey
    }
  }
  const mcpTokens: Record<string, string> = {}
  for (const server of source.mcpServers) {
    if (server.token) {
      mcpTokens[server.id] = server.token
    }
  }
  const keys: VaultData['keys'] = {}
  if (source.voiceApiKey) {
    keys.voiceApiKey = source.voiceApiKey
  }
  if (source.searchApiKey) {
    keys.searchApiKey = source.searchApiKey
  }
  if (source.tavilyApiKey) {
    keys.tavilyApiKey = source.tavilyApiKey
  }
  if (source.braveSearchApiKey) {
    keys.braveSearchApiKey = source.braveSearchApiKey
  }
  return { version: 1, profileKeys, mcpTokens, keys }
}

const mergeVaultData = (base: VaultData, override: VaultData): VaultData => ({
  version: 1,
  profileKeys: { ...base.profileKeys, ...override.profileKeys },
  mcpTokens: { ...base.mcpTokens, ...override.mcpTokens },
  keys: { ...base.keys, ...override.keys },
})

const isStringRecord = (value: unknown): value is Record<string, string> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((entry) => typeof entry === 'string')

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const parseVaultData = (json: string): VaultData => {
  const parsed: unknown = JSON.parse(json)
  if (
    !isRecord(parsed) ||
    parsed.version !== 1 ||
    !isStringRecord(parsed.profileKeys) ||
    !isStringRecord(parsed.mcpTokens) ||
    !isStringRecord(parsed.keys)
  ) {
    throw new Error('密钥保险箱内容格式损坏')
  }
  const keys = parsed.keys as VaultData['keys']
  return {
    version: 1,
    profileKeys: parsed.profileKeys,
    mcpTokens: parsed.mcpTokens,
    keys: {
      ...(keys.voiceApiKey ? { voiceApiKey: keys.voiceApiKey } : {}),
      ...(keys.searchApiKey ? { searchApiKey: keys.searchApiKey } : {}),
      ...(keys.tavilyApiKey ? { tavilyApiKey: keys.tavilyApiKey } : {}),
      ...(keys.braveSearchApiKey ? { braveSearchApiKey: keys.braveSearchApiKey } : {}),
    },
  }
}

const hasPlaintextEntry = (raw: string | null, field: string): boolean => {
  if (!raw) {
    return false
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    return (
      Array.isArray(parsed) &&
      parsed.some(
        (item) =>
          typeof item === 'object' &&
          item !== null &&
          field in item &&
          typeof (item as Record<string, unknown>)[field] === 'string' &&
          Boolean((item as Record<string, unknown>)[field])
      )
    )
  } catch {
    return false
  }
}

const hasLegacyPlaintext = (storage: VaultStorage): boolean =>
  PLAINTEXT_STORAGE_KEYS.some((key) => Boolean(storage.getItem(key))) ||
  hasPlaintextEntry(storage.getItem('vc-assistant:model-profiles'), 'apiKey') ||
  hasPlaintextEntry(storage.getItem('vc-assistant:mcp-servers'), 'token')

export type SecretVaultOptions = {
  storage: VaultStorage
  bridge: SecretBridge
  getSource: () => SecretSource
  applySecrets: (data: VaultData) => void
  onPersistError: (error: unknown) => void
}

/**
 * 创建保险柜控制器：
 * - hydrate：启动时解密密文到内存；有旧明文时先写密文成功再清除明文，坏密文/加密失败一律原样保留 localStorage。
 * - persist：同步内存更新后串行排队异步加密落盘，执行时读取最新状态，避免乱序覆盖。
 */
export const createSecretVault = (options: SecretVaultOptions) => {
  const { storage, bridge, getSource, applySecrets, onPersistError } = options
  let queue: Promise<void> = Promise.resolve()

  // 就地剥离 localStorage JSON 中的密钥字段，保留 baseUrl 等非密钥字段原样不动。
  const stripArrayFieldInStorage = (key: string, field: string) => {
    const raw = storage.getItem(key)
    if (!raw) {
      return
    }
    try {
      const parsed: unknown = JSON.parse(raw)
      if (!Array.isArray(parsed)) {
        return
      }
      const stripped = parsed.map((item) =>
        isRecord(item)
          ? Object.fromEntries(Object.entries(item).filter(([entryKey]) => entryKey !== field))
          : item
      )
      storage.setItem(key, JSON.stringify(stripped))
    } catch {
      // 非数组 JSON 不是本模块写入的数据，不覆盖以免破坏其它配置。
    }
  }

  const writeCleanStorage = () => {
    stripArrayFieldInStorage('vc-assistant:model-profiles', 'apiKey')
    stripArrayFieldInStorage('vc-assistant:mcp-servers', 'token')
    for (const key of PLAINTEXT_STORAGE_KEYS) {
      storage.removeItem(key)
    }
  }

  const saveNow = async () => {
    const encrypted = await bridge.encrypt(JSON.stringify(extractVaultData(getSource())))
    storage.setItem(SECRET_VAULT_STORAGE_KEY, encrypted)
    writeCleanStorage()
  }

  const hydrate = async (): Promise<void> => {
    const existingRaw = storage.getItem(SECRET_VAULT_STORAGE_KEY)
    const legacy = hasLegacyPlaintext(storage)
    const current = extractVaultData(getSource())
    let data: VaultData
    if (existingRaw === null) {
      data = current
    } else {
      const base = parseVaultData(await bridge.decrypt(existingRaw))
      data = legacy ? mergeVaultData(base, current) : base
    }
    if (existingRaw === null || legacy) {
      const encrypted = await bridge.encrypt(JSON.stringify(data))
      // 先确认密文落盘成功，再清理明文，任何失败都保留原始数据不丢密钥。
      storage.setItem(SECRET_VAULT_STORAGE_KEY, encrypted)
    }
    applySecrets(data)
    writeCleanStorage()
  }

  const persist = (): void => {
    queue = queue.then(saveNow).catch((error: unknown) => {
      onPersistError(error)
    })
  }

  return {
    hydrate,
    persist,
    flush: (): Promise<void> => queue,
  }
}
