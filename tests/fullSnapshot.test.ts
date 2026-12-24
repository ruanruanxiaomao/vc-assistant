import test from 'node:test'
import assert from 'node:assert/strict'
import {
  stripSettingsSecrets,
  mergeSettingsPreservingSecrets,
  validateFullSnapshot,
  summarizeFullSnapshot,
  type FullSnapshotFile,
} from '../src/services/backup/fullSnapshot.js'
import type { Settings } from '../src/services/settings.js'
import type { Flashcard } from '../src/services/flashcards/types.js'
import { PLAN_DAY_COUNT } from '../src/services/planner/types.js'

const createSettings = (): Settings => ({
  modelProfiles: [
    {
      id: 'p1',
      name: '主力模型',
      model: 'deepseek-chat',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-secret-current-profile',
      difficulty: 'easy',
    },
  ],
  activeModelId: 'p1',
  apiKey: 'sk-secret-current-top',
  apiBaseUrl: 'https://api.deepseek.com/v1',
  apiModel: 'deepseek-chat',
  apiProtocol: 'deepseek',
  systemPrompt: '当前系统提示词',
  voiceSystemPrompt: '语音提示词',
  showThinking: true,
  contextLimit: 128000,
  contextStrategy: 'compress',
  contextCompactionThreshold: 75,
  contextRecentTurns: 6,
  voiceApiKey: 'sk-voice-current',
  searchApiKey: 'sk-search-current',
  tavilyApiKey: 'tvly-secret-current',
  braveSearchApiKey: 'brave-secret-current',
  searxngUrl: 'https://searx.example.com',
  agentMode: true,
  capabilityProfile: 'workspace',
  toolPolicyOverrides: {},
  agentMaxRounds: 12,
  confirmAgentWrites: true,
  confirmAgentGenerate: false,
  asrProvider: 'deepseek',
  asrBaseUrl: 'https://api.deepseek.com',
  asrModel: '',
  ttsProvider: 'deepseek',
  ttsBaseUrl: 'https://api.deepseek.com',
  ttsModel: '',
  ttsVoice: 'tide',
  ttsSpeed: 1,
  autoReadAloud: false,
  locale: 'zh-CN',
  themePreference: 'light',
  fontSize: 'medium',
  userProfile: {
    enabled: true,
    displayName: '备考人',
    role: 'student',
    roleDetail: '考研',
    interests: '数学',
    goals: '上岸',
    answerStyle: 'detailed',
    notes: '',
  },
  memoryMode: 'auto',
  skillsEnabled: true,
  systemAccessEnabled: false,
  systemAppsEnabled: false,
  systemFilesEnabled: false,
  systemPhoneFilesEnabled: false,
  systemShellEnabled: false,
  systemAutomationEnabled: false,
  screenVisionEnabled: true,
  screenVisionProfileId: '',
  webDownloadsEnabled: true,
  browserControlEnabled: false,
  location: { region: 'CN', province: '320000' },
  thinkingLevel: 'medium',
  search: true,
  expertMode: false,
  siderCollapsed: false,
  mcpServers: [
    {
      id: 'mcp1',
      name: 'GitHub',
      url: 'https://api.githubcopilot.com/mcp/',
      enabled: true,
      token: 'ghp_current_token',
    },
  ],
  mcpEnabled: true,
  mcpModel: null,
})

const createFlashcard = (): Flashcard => {
  const due = new Date('2026-12-25T00:00:00.000Z')
  return {
    id: 'card-1',
    front: '拉格朗日中值定理条件',
    back: '闭区间连续、开区间可导',
    tags: ['高数'],
    sourceMessageId: 'msg-1',
    createdAt: 1766000000000,
    fsrs: {
      cardId: 'card-1',
      stability: 3.2,
      difficulty: 4.5,
      state: 2,
      scheduleStatus: 'review',
      dueAt: due,
      lastReviewAt: due,
      reps: 2,
      lapses: 0,
      scheduledDays: 3,
      learningStep: 0,
    } as Flashcard['fsrs'],
  }
}

const createSnapshotJsonRoundTrip = (): FullSnapshotFile => {
  const start = '2026-12-01'
  const days = Array.from({ length: PLAN_DAY_COUNT }, (_, index) => ({
    date: `2026-12-0${index + 1}`,
    status: 'pending' as const,
    plannedMinutes: 120,
    actualMinutes: 0,
    completedAt: null,
    note: '',
    tasks: [
      {
        id: `t-${index}`,
        subjectId: 'math',
        subjectName: '数学',
        title: '高数刷题',
        minutes: 120,
        weakPointId: null,
        completed: false,
      },
    ],
  }))
  const snapshot: FullSnapshotFile = {
    schemaVersion: 1,
    exportedAt: '2026-12-24T08:00:00.000Z',
    appVersion: '0.1.0',
    payload: {
      settingsWithoutSecrets: stripSettingsSecrets(createSettings()),
      projects: [
        {
          id: 'proj-1',
          name: '考研数学',
          description: '数学一备考',
          paths: ['notes/math'],
          createdAt: 1766000000000,
          updatedAt: 1766100000000,
        },
      ],
      sessions: [
        {
          id: 's-1',
          title: '中值定理答疑',
          createdAt: 1766000000000,
          updatedAt: 1766100000000,
          messages: [
            {
              id: 'msg-1',
              role: 'user',
              content: '讲一下拉格朗日中值定理',
              files: [
                {
                  id: 'file-1',
                  serverId: null,
                  name: '题图.png',
                  size: 100,
                  isImage: true,
                  mimeType: 'image/png',
                },
              ],
              createdAt: 1766000000000,
            },
          ],
        },
      ],
      memories: [
        {
          id: 'mem-1',
          text: '偏好用表格总结公式',
          type: 'preference',
          keywords: ['表格'],
          createdAt: 1766000000000,
          updatedAt: 1766000000000,
          useCount: 1,
          pinned: false,
          enabled: true,
          spaceId: 'global',
        },
      ],
      flashcards: { cards: [createFlashcard()], reviewLogs: [] },
      planner: {
        version: 1,
        plans: [
          {
            id: 'plan-1',
            examDate: '2026-12-20',
            startDate: start,
            endDate: '2026-12-07',
            subjects: [{ id: 'math', name: '数学' }],
            dailyMinutes: 120,
            weakPoints: [],
            unavailableDates: [],
            days,
            createdAt: 1766000000000,
            updatedAt: 1766000000000,
          },
        ],
        reviews: [],
        activePlanId: 'plan-1',
      },
      customSkills: [
        {
          name: 'my-math-coach',
          description: '数学习惯技能',
          instructions: '先引导思路再给答案。',
          source: 'manual',
          enabled: true,
        },
      ],
    },
  }
  return JSON.parse(JSON.stringify(snapshot)) as FullSnapshotFile
}

test('stripSettingsSecrets 剥离所有顶层、模型档案与 MCP 密钥且序列化后无泄漏', () => {
  const settings = createSettings()
  const stripped = stripSettingsSecrets(settings)
  const text = JSON.stringify(stripped)
  assert.equal('apiKey' in stripped, false)
  assert.equal('voiceApiKey' in stripped, false)
  assert.equal('searchApiKey' in stripped, false)
  assert.equal('tavilyApiKey' in stripped, false)
  assert.equal('braveSearchApiKey' in stripped, false)
  assert.equal(stripped.searxngUrl, 'https://searx.example.com')
  assert.ok(!text.includes('sk-secret-current-profile'))
  assert.ok(!text.includes('sk-secret-current-top'))
  assert.ok(!text.includes('sk-voice-current'))
  assert.ok(!text.includes('sk-search-current'))
  assert.ok(!text.includes('tvly-secret-current'))
  assert.ok(!text.includes('brave-secret-current'))
  assert.ok(!text.includes('ghp_current_token'))
  assert.equal(stripped.systemPrompt, '当前系统提示词')
  const profiles = stripped.modelProfiles as Record<string, unknown>[]
  assert.equal('apiKey' in profiles[0], false)
  const servers = stripped.mcpServers as Record<string, unknown>[]
  assert.equal('token' in servers[0], false)
})

test('mergeSettingsPreservingSecrets 恢复非敏感设置但绝不覆盖当前设备密钥与 Token', () => {
  const current = createSettings()
  const incoming = stripSettingsSecrets(current)
  incoming.themePreference = 'dark'
  incoming.systemPrompt = '来自快照的新提示词'
  incoming.modelProfiles = [
    { id: 'p1', name: '主力模型-快照', model: 'm1', baseUrl: 'https://api.deepseek.com/v1', difficulty: 'hard' },
    { id: 'p2-new', name: '新设备档案', model: 'm2', baseUrl: 'https://m2.example/v1', difficulty: 'easy' },
  ]
  incoming.activeModelId = 'p1'
  incoming.mcpServers = [
    { id: 'mcp1', name: 'GitHub', url: 'https://api.githubcopilot.com/mcp/', enabled: false },
    { id: 'mcp2', name: 'Other', url: 'https://example.com/mcp', enabled: true },
  ]
  // 恶意或意外混入的 secret 字段也不能生效
  incoming.apiKey = 'attacker-key'
  incoming.voiceApiKey = 'attacker-voice'
  incoming.tavilyApiKey = 'attacker-tavily'
  incoming.braveSearchApiKey = 'attacker-brave'

  const merged = mergeSettingsPreservingSecrets(current, incoming)
  assert.equal(merged.themePreference, 'dark')
  assert.equal(merged.systemPrompt, '来自快照的新提示词')
  assert.equal(merged.apiKey, 'sk-secret-current-profile')
  assert.equal(merged.voiceApiKey, 'sk-voice-current')
  assert.equal(merged.searchApiKey, 'sk-search-current')
  assert.equal(merged.tavilyApiKey, 'tvly-secret-current')
  assert.equal(merged.braveSearchApiKey, 'brave-secret-current')
  assert.equal(merged.modelProfiles.length, 2)
  assert.equal(merged.modelProfiles[0].apiKey, 'sk-secret-current-profile')
  assert.equal(merged.modelProfiles[1].apiKey, '')
  assert.equal(merged.apiModel, 'm1')
  assert.equal(merged.mcpServers[0].token, 'ghp_current_token')
  assert.equal(merged.mcpServers[0].enabled, false)
  assert.equal(merged.mcpServers[1].token, undefined)
})

test('mergeSettingsPreservingSecrets 只在端点一致时沿用 Key/Token，内部预备份可显式恢复密钥', () => {
  const current = createSettings()
  const incoming = stripSettingsSecrets(current)
  incoming.modelProfiles = [
    { id: 'p1', name: '被改地址', model: 'm1', baseUrl: 'https://evil.example/v1', difficulty: 'easy' },
  ]
  incoming.activeModelId = 'p1'
  incoming.mcpServers = [
    { id: 'mcp1', name: 'GitHub', url: 'https://evil.example/mcp', enabled: true },
  ]
  const external = mergeSettingsPreservingSecrets(current, incoming)
  assert.equal(external.modelProfiles[0].apiKey, '')
  assert.equal(external.apiKey, null)
  assert.equal(external.mcpServers[0].token, undefined)

  const restoreState: Settings = {
    ...createSettings(),
    modelProfiles: [
      {
        id: 'p2',
        name: '新设备档案',
        model: 'm2',
        baseUrl: 'https://m2.example/v1',
        apiKey: 'sk-other',
        difficulty: 'easy',
      },
    ],
    activeModelId: 'p2',
    apiKey: 'sk-other',
    mcpServers: [],
  }
  const internal = mergeSettingsPreservingSecrets(restoreState, current, {
    restoreStoredSecrets: true,
  })
  assert.equal(internal.modelProfiles[0].apiKey, 'sk-secret-current-profile')
  assert.equal(internal.apiKey, 'sk-secret-current-profile')
  assert.equal(internal.mcpServers[0].token, 'ghp_current_token')
})

test('mergeSettingsPreservingSecrets 拒绝非法枚举、非法数值与空模型档案数组', () => {
  const current = createSettings()
  const merged = mergeSettingsPreservingSecrets(current, {
    themePreference: 'neon',
    locale: 'fr-FR',
    contextLimit: 'abc',
    modelProfiles: [],
    mcpServers: [{ id: 'x', name: 'bad', url: 'javascript:alert(1)' }],
  })
  assert.equal(merged.themePreference, 'light')
  assert.equal(merged.locale, 'zh-CN')
  assert.equal(merged.contextLimit, 128000)
  assert.equal(merged.modelProfiles.length, 1)
  assert.deepEqual(merged.mcpServers, [])
})

test('mergeSettingsPreservingSecrets 校验能力档位与单工具例外', () => {
  const current = createSettings()
  const merged = mergeSettingsPreservingSecrets(current, {
    capabilityProfile: 'readonly',
    toolPolicyOverrides: {
      write_file: 'deny',
      run_shell_command: 'ask',
      list_files: 'auto',
      invalid: 'root',
      '': 'auto',
    },
  })
  assert.equal(merged.capabilityProfile, 'readonly')
  assert.deepEqual(merged.toolPolicyOverrides, {
    write_file: 'deny',
    run_shell_command: 'ask',
    list_files: 'auto',
  })

  const invalid = mergeSettingsPreservingSecrets(current, {
    capabilityProfile: 'root',
    toolPolicyOverrides: [],
  })
  assert.equal(invalid.capabilityProfile, 'workspace')
  assert.deepEqual(invalid.toolPolicyOverrides, {})
})

test('vc-backup-v1 快照 JSON 往返后完整校验通过且日期字段被还原为 Date', () => {
  const raw = createSnapshotJsonRoundTrip()
  const validated = validateFullSnapshot(raw)
  assert.equal(validated.schemaVersion, 1)
  assert.equal(validated.payload.flashcards.cards[0].fsrs.dueAt instanceof Date, true)
  assert.equal(validated.payload.sessions[0].messages[0].id, 'msg-1')
  const summary = summarizeFullSnapshot(validated)
  assert.deepEqual(
    {
      sessions: summary.sessionCount,
      messages: summary.messageCount,
      memories: summary.memoryCount,
      flashcards: summary.flashcardCount,
      plans: summary.planCount,
      skills: summary.customSkillCount,
    },
    { sessions: 1, messages: 1, memories: 1, flashcards: 1, plans: 1, skills: 1 }
  )
})

test('validateFullSnapshot 拒绝错误版本、损坏结构、非法技能名与内置技能混入', () => {
  const base = createSnapshotJsonRoundTrip()
  const withPatch = (fn: (draft: Record<string, unknown>) => void): unknown => {
    const draft = structuredClone(base) as unknown as Record<string, unknown>
    fn(draft)
    return draft
  }

  assert.throws(() => validateFullSnapshot(null))
  assert.throws(() => validateFullSnapshot(withPatch((d) => { d.schemaVersion = 2 })))
  assert.throws(() => validateFullSnapshot(withPatch((d) => { d.exportedAt = 'not-a-date' })))
  assert.throws(() => validateFullSnapshot(withPatch((d) => { d.payload = null })))
  assert.throws(() =>
    validateFullSnapshot(
      withPatch((d) => {
        const payload = d.payload as Record<string, unknown>
        payload.sessions = [{ id: 's', title: 'bad', messages: 'broken' }]
      })
    )
  )
  assert.throws(() =>
    validateFullSnapshot(
      withPatch((d) => {
        const payload = d.payload as Record<string, unknown>
        payload.sessions = [
          {
            id: 's',
            title: 'bad',
            createdAt: 1,
            updatedAt: 1,
            messages: [{ id: 'm', role: 'user', content: 'hi', createdAt: 1 }],
          },
        ]
      })
    )
  )
  assert.throws(() =>
    validateFullSnapshot(
      withPatch((d) => {
        const payload = d.payload as Record<string, unknown>
        payload.sessions = [
          {
            id: 's',
            title: 'bad',
            createdAt: 1,
            updatedAt: 1,
            messages: [
              { id: 'a', role: 'assistant', createdAt: 1, model: null, blocks: [] },
            ],
          },
        ]
      })
    )
  )
  assert.throws(() =>
    validateFullSnapshot(
      withPatch((d) => {
        const payload = d.payload as Record<string, unknown>
        const sessions = payload.sessions as Array<Record<string, unknown>>
        sessions[0].group = { participants: [{ id: 'p' }] }
      })
    )
  )
  assert.throws(() =>
    validateFullSnapshot(
      withPatch((d) => {
        const payload = d.payload as Record<string, unknown>
        payload.flashcards = { cards: [{ id: 'broken' }], reviewLogs: [] }
      })
    )
  )
  assert.throws(() =>
    validateFullSnapshot(
      withPatch((d) => {
        const payload = d.payload as Record<string, unknown>
        payload.planner = { version: 2, plans: [] }
      })
    )
  )
  assert.throws(() =>
    validateFullSnapshot(
      withPatch((d) => {
        const payload = d.payload as Record<string, unknown>
        payload.customSkills = [
          { name: 'Invalid Name', description: 'x', instructions: 'y', source: 'manual' },
        ]
      })
    )
  )
  assert.throws(() =>
    validateFullSnapshot(
      withPatch((d) => {
        const payload = d.payload as Record<string, unknown>
        payload.customSkills = [
          { name: 'builtin-copy', description: 'x', instructions: 'y', source: 'builtin' },
        ]
      })
    )
  )
})
