import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createSecretVault,
  SECRET_VAULT_STORAGE_KEY,
  type SecretSource,
  type VaultData,
} from '../src/services/security/secretVault.js'

class MemoryStorage {
  private readonly map = new Map<string, string>()

  getItem(key: string): string | null {
    return this.map.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value)
  }

  removeItem(key: string): void {
    this.map.delete(key)
  }

  entries(): Array<[string, string]> {
    return [...this.map.entries()]
  }

  snapshot(): string {
    return JSON.stringify(this.entries())
  }
}

const createFakeBridge = (
  overrides: Partial<{ decryptFail: boolean; encryptFail: boolean }> = {}
) => {
  const encryptedInputs: string[] = []
  return {
    encryptedInputs,
    bridge: {
      encrypt: async (plaintext: string): Promise<string> => {
        if (overrides.encryptFail) {
          throw new Error('keystore encrypt failed')
        }
        encryptedInputs.push(plaintext)
        return `ENC:${Buffer.from(plaintext, 'utf8').toString('base64')}`
      },
      decrypt: async (ciphertext: string): Promise<string> => {
        if (overrides.decryptFail || !ciphertext.startsWith('ENC:')) {
          throw new Error('bad ciphertext')
        }
        return Buffer.from(ciphertext.slice(4), 'base64').toString('utf8')
      },
    },
  }
}

const decodeVault = (raw: string | null): VaultData => {
  if (!raw || !raw.startsWith('ENC:')) {
    assert.fail('密文格式不正确')
  }
  return JSON.parse(Buffer.from(raw.slice(4), 'base64').toString('utf8')) as VaultData
}

const seedLegacyStorage = (storage: MemoryStorage) => {
  storage.setItem('chat-demo:api-key', 'sk-legacy-fallback')
  storage.setItem('vc-assistant:voice-api-key', 'sk-voice-secret')
  storage.setItem(
    'vc-assistant:model-profiles',
    JSON.stringify([
      {
        id: 'p1',
        name: '主力',
        model: 'deepseek-chat',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-profile-one',
        difficulty: 'easy',
      },
    ])
  )
  storage.setItem(
    'vc-assistant:mcp-servers',
    JSON.stringify([
      {
        id: 'gh',
        name: 'GitHub',
        url: 'https://api.githubcopilot.com/mcp',
        enabled: true,
        token: 'ghp_pat_secret',
      },
    ])
  )
}

const emptySource = (): SecretSource => ({
  modelProfiles: [{ id: 'p1', apiKey: '' }],
  mcpServers: [{ id: 'gh', token: undefined }],
  voiceApiKey: null,
  searchApiKey: null,
  tavilyApiKey: null,
  braveSearchApiKey: null,
})

const assertStorageHasNoPlaintext = (storage: MemoryStorage) => {
  const dump = JSON.stringify(storage.entries())
  for (const secret of ['sk-', 'ghp_']) {
    assert.equal(dump.includes(secret), false, `localStorage 不应包含明文片段 ${secret}: ${dump}`)
  }
}

test('首次水合把 localStorage 明文密钥迁入 Keystore 密文并清除明文', async () => {
  const storage = new MemoryStorage()
  seedLegacyStorage(storage)
  const fake = createFakeBridge()
  let source: SecretSource = {
    modelProfiles: [{ id: 'p1', apiKey: 'sk-profile-one' }],
    mcpServers: [{ id: 'gh', token: 'ghp_pat_secret' }],
    voiceApiKey: 'sk-voice-secret',
    searchApiKey: null,
    tavilyApiKey: null,
    braveSearchApiKey: null,
  }
  const appliedList: VaultData[] = []

  const vault = createSecretVault({
    storage,
    bridge: fake.bridge,
    getSource: () => source,
    applySecrets: (data) => {
      appliedList.push(data)
      source = {
        ...source,
        modelProfiles: source.modelProfiles.map((p) => ({
          ...p,
          apiKey: data.profileKeys[p.id] ?? '',
        })),
      }
    },
    onPersistError: (error) => {
      throw error
    },
  })

  await vault.hydrate()

  const storedVault = storage.getItem(SECRET_VAULT_STORAGE_KEY)
  assert.ok(storedVault?.startsWith('ENC:'))
  assert.equal(storage.getItem('chat-demo:api-key'), null)
  assert.equal(storage.getItem('vc-assistant:voice-api-key'), null)
  const profilesRaw = JSON.parse(storage.getItem('vc-assistant:model-profiles') ?? '[]') as Array<
    Record<string, unknown>
  >
  assert.equal('apiKey' in profilesRaw[0], false)
  assert.equal(profilesRaw[0].baseUrl, 'https://api.deepseek.com/v1')
  const mcpRaw = JSON.parse(storage.getItem('vc-assistant:mcp-servers') ?? '[]') as Array<
    Record<string, unknown>
  >
  assert.equal('token' in mcpRaw[0], false)
  assertStorageHasNoPlaintext(storage)

  const applied = appliedList.at(-1)
  assert.ok(applied)
  assert.equal(applied.profileKeys.p1, 'sk-profile-one')
  assert.equal(applied.mcpTokens.gh, 'ghp_pat_secret')
  assert.equal(applied.keys.voiceApiKey, 'sk-voice-secret')
})

test('二次启动从密文水合恢复密钥，迁移幂等', async () => {
  const storage = new MemoryStorage()
  const fake = createFakeBridge()
  const first = createSecretVault({
    storage,
    bridge: fake.bridge,
    getSource: () => ({
      ...emptySource(),
      modelProfiles: [{ id: 'p1', apiKey: 'sk-reload-key' }],
      mcpServers: [{ id: 'gh', token: 'ghp_reload_token' }],
    }),
    applySecrets: () => undefined,
    onPersistError: (error) => {
      throw error
    },
  })
  await first.hydrate()
  const snapshotAfterFirst = storage.snapshot()

  const restoredList: VaultData[] = []
  const second = createSecretVault({
    storage,
    bridge: fake.bridge,
    getSource: emptySource,
    applySecrets: (data) => {
      restoredList.push(data)
    },
    onPersistError: (error) => {
      throw error
    },
  })
  await second.hydrate()
  await second.hydrate()

  const restored = restoredList.at(-1)
  assert.ok(restored)
  assert.equal(restored.profileKeys.p1, 'sk-reload-key')
  assert.equal(restored.mcpTokens.gh, 'ghp_reload_token')
  assert.equal(storage.snapshot(), snapshotAfterFirst)
  assertStorageHasNoPlaintext(storage)
})

test('坏密文或解密失败时不覆盖密文也不删除遗留明文', async () => {
  const storage = new MemoryStorage()
  seedLegacyStorage(storage)
  const fake = createFakeBridge()
  const seeder = createSecretVault({
    storage,
    bridge: fake.bridge,
    getSource: () => ({
      ...emptySource(),
      modelProfiles: [{ id: 'p1', apiKey: 'sk-vault-existing' }],
    }),
    applySecrets: () => undefined,
    onPersistError: (error) => {
      throw error
    },
  })
  await seeder.hydrate()
  // 模拟上一轮已写入密文但未来得及清理旧明文就崩溃的状态
  seedLegacyStorage(storage)
  const before = storage.snapshot()

  const failing = createSecretVault({
    storage,
    bridge: createFakeBridge({ decryptFail: true }).bridge,
    getSource: emptySource,
    applySecrets: () => {
      throw new Error('坏密文时不应更新内存密钥')
    },
    onPersistError: () => undefined,
  })
  await assert.rejects(() => failing.hydrate(), /bad ciphertext/)
  assert.equal(storage.snapshot(), before)
})

test('加密写入失败时不删除旧明文，防止数据丢失', async () => {
  const storage = new MemoryStorage()
  seedLegacyStorage(storage)
  const before = storage.snapshot()
  const vault = createSecretVault({
    storage,
    bridge: createFakeBridge({ encryptFail: true }).bridge,
    getSource: emptySource,
    applySecrets: () => undefined,
    onPersistError: () => undefined,
  })
  await assert.rejects(() => vault.hydrate(), /keystore encrypt failed/)
  assert.equal(storage.snapshot(), before)
  assert.equal(storage.getItem(SECRET_VAULT_STORAGE_KEY), null)
})

test('persist 串行队列保证最后状态覆盖且单次失败不卡死后续写入', async () => {
  const storage = new MemoryStorage()
  let source = emptySource()
  const errors: unknown[] = []
  let callIndex = 0
  const bridge = {
    encrypt: async (plaintext: string): Promise<string> => {
      callIndex += 1
      if (callIndex === 2) {
        throw new Error('transient encrypt failure')
      }
      if (callIndex === 3) {
        await new Promise((resolve) => setTimeout(resolve, 30))
      }
      return `ENC:${Buffer.from(plaintext, 'utf8').toString('base64')}`
    },
    decrypt: async (ciphertext: string): Promise<string> =>
      Buffer.from(ciphertext.slice(4), 'base64').toString('utf8'),
  }
  const vault = createSecretVault({
    storage,
    bridge,
    getSource: () => source,
    applySecrets: () => undefined,
    onPersistError: (error) => errors.push(error),
  })
  await vault.hydrate()

  source = { ...source, modelProfiles: [{ id: 'p1', apiKey: 'sk-second-call' }] }
  vault.persist()
  source = { ...source, modelProfiles: [{ id: 'p1', apiKey: 'sk-third-fails' }] }
  vault.persist()
  source = { ...source, modelProfiles: [{ id: 'p1', apiKey: 'sk-final-wins' }] }
  vault.persist()
  await vault.flush()

  assert.equal(errors.length, 1)
  assert.equal(
    decodeVault(storage.getItem(SECRET_VAULT_STORAGE_KEY)).profileKeys.p1,
    'sk-final-wins'
  )
  assertStorageHasNoPlaintext(storage)
})
