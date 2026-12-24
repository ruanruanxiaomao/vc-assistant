import { useEffect, useState } from 'react'
import {
  addModelProfile,
  createModelProfile,
  profileDifficultyLabel,
  removeModelProfile,
  setActiveModel,
  setApiProtocol,
  setAsrBaseUrl,
  setAsrModel,
  setAsrProvider,
  setContextCompactionThreshold,
  setContextLimit,
  setContextRecentTurns,
  setContextStrategy,
  setSystemPrompt,
  setShowThinking,
  setAgentMode,
  setAgentMaxRounds,
  setConfirmAgentWrites,
  setConfirmAgentGenerate,
  AGENT_MAX_ROUND_OPTIONS,
  setSearchApiKey,
  setTavilyApiKey,
  setBraveSearchApiKey,
  setSearxngUrl,
  setTtsBaseUrl,
  setTtsModel,
  setTtsProvider,
  setTtsSpeed,
  setTtsVoice,
  setVoiceApiKey,
  setVoiceSystemPrompt,
  setWebDownloadsEnabled,
  setBrowserControlEnabled,
  updateModelProfile,
  useSettings,
  type ApiProtocol,
  type ModelDifficulty,
  type ReasoningMode,
  type SpeechProviderId,
} from '../../services/settings.js'
import type { useApiKeyEditor } from './ApiKeyField.js'
import { ApiKeyConfirm, ApiKeyField } from './ApiKeyField.js'
import { AgentPermissionSettings } from './AgentPermissionSettings.js'
import styles from './ApiSettings.module.css'

type ApiKeyEditor = ReturnType<typeof useApiKeyEditor>

const providerOptions: { value: SpeechProviderId; label: string }[] = [
  { value: 'deepseek', label: 'DeepSeek 语音 API' },
  { value: 'openai-compatible', label: 'OpenAI 兼容语音 API' },
  { value: 'local', label: '本地 Piper（英文，Android）' },
]

export const ModelSettings = ({ editor }: { editor: ApiKeyEditor }) => {
  const settings = useSettings()

  return (
    <div className={styles.form}>
      <Section
        title="文本模型"
        description="任意 OpenAI 兼容的 Chat Completions 接口；API Key 仅保存在本机。"
      >
        <Field label="接口协议">
          <select
            value={settings.apiProtocol}
            onChange={(event) => setApiProtocol(event.target.value as ApiProtocol)}
          >
            <option value="openai">OpenAI 兼容（推荐）</option>
            <option value="deepseek">DeepSeek 官方扩展协议</option>
          </select>
        </Field>
        <div className={styles.hint}>
          OpenCode Go：Base URL 填 https://opencode.ai/inference/go/openai/v1，模型名使用 Go 模型
          ID，例如 kimi-k3、glm-5.2、deepseek-v4.1-flash。
        </div>
        <div className={styles.groupTitle}>我的模型</div>
        <div className={styles.profiles}>
          {settings.modelProfiles.map((profile) => {
            const active = profile.id === settings.activeModelId
            return (
              <div key={profile.id} className={styles.profileCard} data-active={active}>
                <div className={styles.profileHeader}>
                  <span className={styles.profileName}>{profile.name || profile.model}</span>
                  <span className={styles.profileBadge}>
                    {active ? '当前使用' : profileDifficultyLabel(profile.difficulty)}
                  </span>
                </div>
                <div className={styles.profileGrid}>
                  <Field label="显示名称">
                    <input
                      value={profile.name}
                      onChange={(event) =>
                        updateModelProfile(profile.id, { name: event.target.value })
                      }
                      placeholder="例如 DeepSeek Flash"
                    />
                  </Field>
                  <Field label="任务类型">
                    <select
                      value={profile.difficulty}
                      onChange={(event) =>
                        updateModelProfile(profile.id, {
                          difficulty: event.target.value as ModelDifficulty,
                        })
                      }
                    >
                      <option value="easy">适合简单任务</option>
                      <option value="hard">适合艰难任务</option>
                    </select>
                  </Field>
                </div>
                <Field label="模型 ID">
                  <input
                    value={profile.model}
                    onChange={(event) =>
                      updateModelProfile(profile.id, { model: event.target.value })
                    }
                    placeholder="deepseek-flash"
                    spellCheck={false}
                  />
                </Field>
                <Field label="API Base URL">
                  <input
                    value={profile.baseUrl}
                    onChange={(event) =>
                      updateModelProfile(profile.id, { baseUrl: event.target.value })
                    }
                    placeholder="https://api.deepseek.com/v1"
                    spellCheck={false}
                  />
                </Field>
                <Field label="API Key">
                  <input
                    type="password"
                    value={profile.apiKey}
                    onChange={(event) =>
                      updateModelProfile(profile.id, { apiKey: event.target.value })
                    }
                    placeholder="sk-..."
                    autoComplete="off"
                    spellCheck={false}
                  />
                </Field>
                <Field
                  label="思考参数兼容"
                  hint="自动按模型目录选择；未知兼容端点建议保持自动，仅在明确支持时手动指定。"
                >
                  <select
                    value={profile.reasoningMode ?? 'auto'}
                    onChange={(event) =>
                      updateModelProfile(profile.id, {
                        reasoningMode: event.target.value as ReasoningMode,
                      })
                    }
                  >
                    <option value="auto">自动（推荐）</option>
                    <option value="none">不使用推理参数</option>
                    <option value="effort">reasoning_effort</option>
                    <option value="budget">thinking budget_tokens</option>
                  </select>
                </Field>
                <div className={styles.profileActions}>
                  <button
                    type="button"
                    className={styles.profileAction}
                    disabled={active}
                    onClick={() => setActiveModel(profile.id)}
                  >
                    {active ? '正在使用' : '设为当前模型'}
                  </button>
                  <button
                    type="button"
                    className={styles.profileRemove}
                    disabled={settings.modelProfiles.length <= 1}
                    onClick={() => removeModelProfile(profile.id)}
                  >
                    删除
                  </button>
                </div>
              </div>
            )
          })}
        </div>
        <button
          type="button"
          className={styles.addModel}
          onClick={() =>
            addModelProfile({
              ...createModelProfile(),
              baseUrl: settings.apiBaseUrl,
              apiKey: settings.apiKey ?? '',
            })
          }
        >
          + 添加模型
        </button>
        <div className={styles.groupTitle}>当前模型 API Key（快速修改）</div>
        <ApiKeyField editor={editor} />
        <ApiKeyConfirm editor={editor} />
        <Field label="系统提示词">
          <textarea
            value={settings.systemPrompt}
            onChange={(event) => setSystemPrompt(event.target.value)}
            rows={3}
          />
        </Field>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={settings.showThinking}
            onChange={(event) => setShowThinking(event.target.checked)}
          />
          显示模型思考过程（开启后展示 reasoning）
        </label>
        <div className={styles.hint}>
          低/中/高会按模型能力映射为 reasoning_effort 或 thinking
          budget，并设置不同输出上限；不支持的档位会显示实际回退结果。
        </div>
        <div className={styles.groupTitle}>上下文管理</div>
        <Field
          label="上下文上限（估算 tokens）"
          hint="包含系统提示、技能、工具定义、工具结果和最近对话；只影响发送内容，不删除本地聊天记录。8K 只适合短对话，Agent 与技能建议至少 32K。"
        >
          <select
            value={settings.contextLimit}
            onChange={(event) => setContextLimit(Number(event.target.value))}
          >
            <option value={8000}>8K</option>
            <option value={16000}>16K</option>
            <option value={32000}>32K</option>
            <option value={64000}>64K</option>
            <option value={128000}>128K（推荐）</option>
            <option value={256000}>256K</option>
            <option value={1000000}>1M</option>
            <option value={0}>不限制</option>
          </select>
        </Field>
        <div className={styles.hint}>
          模型返回的深度思考不会回传给服务商，因此不计入上下文；工具调用参数、工具结果和图片都会计入。
          服务商返回用量时会显示“缓存命中”；系统提示和工具定义保持稳定，可提高自动前缀缓存命中率。
        </div>
        <Field
          label="较早对话处理"
          hint="滚动摘要会保留最近原文，并用当前模型把更早的对话整理成结构化摘要；直接丢弃不做摘要。"
        >
          <select
            value={settings.contextStrategy}
            onChange={(event) => setContextStrategy(event.target.value as 'compress' | 'truncate')}
          >
            <option value="compress">滚动摘要（推荐）</option>
            <option value="truncate">直接丢弃较早对话</option>
          </select>
        </Field>
        {settings.contextStrategy === 'compress' ? (
          <>
            <Field
              label="开始压缩的占用比例"
              hint="达到该比例后在后台生成摘要，留出空间给后续工具调用和回答。"
            >
              <select
                value={settings.contextCompactionThreshold}
                onChange={(event) => setContextCompactionThreshold(Number(event.target.value))}
              >
                {[60, 70, 75, 80, 85, 90].map((percent) => (
                  <option key={percent} value={percent}>
                    {percent}%{percent === 75 ? '（推荐）' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="保留最近原文"
              hint="这些轮次不进入摘要，按原文发送；其余较早内容进入滚动摘要。"
            >
              <select
                value={settings.contextRecentTurns}
                onChange={(event) => setContextRecentTurns(Number(event.target.value))}
              >
                {[4, 6, 8, 10, 12].map((turns) => (
                  <option key={turns} value={turns}>
                    {turns} 轮{turns === 6 ? '（推荐）' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <div className={styles.hint}>
              摘要保留目标、决定、关键事实、文件、完成项、未完成项和失败尝试。摘要生成失败时自动退回滑动窗口，不阻断回答；本地完整聊天记录始终保留。
            </div>
          </>
        ) : null}
      </Section>
    </div>
  )
}

export const VoiceSettings = () => {
  const settings = useSettings()
  const [voiceKey, setVoiceKey] = useState(settings.voiceApiKey ?? '')

  useEffect(() => setVoiceKey(settings.voiceApiKey ?? ''), [settings.voiceApiKey])

  return (
    <div className={styles.form}>
      <Section
        title="语音通话"
        description="语音识别与合成独立于文本模型；留空语音 Key 时自动复用文本模型 Key。"
      >
        <Field label="语音 API Key（可选）">
          <input
            type="password"
            value={voiceKey}
            onChange={(event) => setVoiceKey(event.target.value)}
            onBlur={() => setVoiceApiKey(voiceKey.trim() || null)}
            placeholder="留空则复用文本模型 Key"
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
        <div className={styles.groupTitle}>语音识别 ASR</div>
        <Field label="Provider">
          <select
            value={settings.asrProvider}
            onChange={(event) => setAsrProvider(event.target.value as SpeechProviderId)}
          >
            {providerOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        {settings.asrProvider === 'local' ? (
          <div className={styles.hint}>
            本地识别使用 SenseVoice，支持中文、英文、粤语、日语和韩语，不需要联网，也不消耗语音
            API。
          </div>
        ) : null}
        <Field label="服务地址">
          <input
            value={settings.asrBaseUrl}
            onChange={(event) => setAsrBaseUrl(event.target.value)}
            placeholder="https://api.deepseek.com"
            spellCheck={false}
          />
        </Field>
        <Field label="模型（OpenAI 兼容时填写）">
          <input
            value={settings.asrModel}
            onChange={(event) => setAsrModel(event.target.value)}
            placeholder="例如 whisper-1"
            spellCheck={false}
          />
        </Field>

        <div className={styles.groupTitle}>语音合成 TTS</div>
        <Field label="Provider">
          <select
            value={settings.ttsProvider}
            onChange={(event) => {
              const provider = event.target.value as SpeechProviderId
              setTtsProvider(provider)
              if (
                provider === 'local' &&
                !['en_US-hfc_female', 'en_US-hfc_male', 'en_US-joe'].includes(settings.ttsVoice)
              ) {
                setTtsVoice('en_US-hfc_female')
              }
            }}
          >
            {providerOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="服务地址">
          <input
            value={settings.ttsBaseUrl}
            onChange={(event) => setTtsBaseUrl(event.target.value)}
            placeholder="https://api.deepseek.com"
            spellCheck={false}
          />
        </Field>
        <Field label="模型（OpenAI 兼容时填写）">
          <input
            value={settings.ttsModel}
            onChange={(event) => setTtsModel(event.target.value)}
            placeholder="例如 tts-1"
            spellCheck={false}
          />
        </Field>
        <Field
          label="音色 ID"
          hint="DeepSeek：stella / tide；OpenAI 兼容：alloy；本地 Piper 仅英文女声/男声。中文语音请用 DeepSeek tide。"
        >
          {settings.ttsProvider === 'local' ? (
            <select
              value={
                ['en_US-hfc_female', 'en_US-hfc_male', 'en_US-joe'].includes(settings.ttsVoice)
                  ? settings.ttsVoice
                  : 'en_US-hfc_female'
              }
              onChange={(event) => setTtsVoice(event.target.value)}
            >
              <option value="en_US-hfc_female">en_US-hfc_female · HFC Female（英文女声）</option>
              <option value="en_US-hfc_male">en_US-hfc_male · HFC Male（英文男声）</option>
              <option value="en_US-joe">en_US-joe · Joe（英文男声）</option>
            </select>
          ) : (
            <input
              value={settings.ttsVoice}
              onChange={(event) => setTtsVoice(event.target.value)}
              placeholder="stella"
              spellCheck={false}
            />
          )}
        </Field>
        {settings.ttsProvider === 'local' ? (
          <Field label="语速" hint="0.5 较慢 · 1.0 标准 · 1.5 较快 · 2.0 最快">
            <div className={styles.speedRow}>
              <input
                type="range"
                min="0.5"
                max="2"
                step="0.05"
                value={settings.ttsSpeed}
                onChange={(event) => setTtsSpeed(Number(event.target.value))}
              />
              <output>{settings.ttsSpeed.toFixed(2)}×</output>
            </div>
          </Field>
        ) : null}
        <Field label="语音通话提示词">
          <textarea
            value={settings.voiceSystemPrompt}
            onChange={(event) => setVoiceSystemPrompt(event.target.value)}
            rows={4}
          />
        </Field>
      </Section>
    </div>
  )
}

export const AgentSettings = () => {
  const settings = useSettings()
  const [searchKey, setSearchKey] = useState(settings.searchApiKey ?? '')
  const [tavilyKey, setTavilyKey] = useState(settings.tavilyApiKey ?? '')
  const [braveKey, setBraveKey] = useState(settings.braveSearchApiKey ?? '')
  const [searxngUrl, setSearxngUrlValue] = useState(settings.searxngUrl)

  useEffect(() => setSearchKey(settings.searchApiKey ?? ''), [settings.searchApiKey])
  useEffect(() => setTavilyKey(settings.tavilyApiKey ?? ''), [settings.tavilyApiKey])
  useEffect(() => setBraveKey(settings.braveSearchApiKey ?? ''), [settings.braveSearchApiKey])
  useEffect(() => setSearxngUrlValue(settings.searxngUrl), [settings.searxngUrl])

  return (
    <div className={styles.form}>
      <AgentPermissionSettings />
      <Section
        title="搜索与 Agent"
        description="联网搜索按 DeepSeek → Tavily → Brave → SearXNG 顺序尝试，失败自动降级；OpenCode Go 等不内置搜索的接口填写任一搜索源即可获得联网上下文。"
      >
        <div className={styles.groupTitle}>联网搜索源（按顺序降级，均可留空）</div>
        <Field label="DeepSeek 搜索 API Key">
          <input
            type="password"
            value={searchKey}
            onChange={(event) => setSearchKey(event.target.value)}
            onBlur={() => setSearchApiKey(searchKey.trim() || null)}
            placeholder="仅用于联网搜索，可留空"
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
        <Field label="Tavily API Key">
          <input
            type="password"
            value={tavilyKey}
            onChange={(event) => setTavilyKey(event.target.value)}
            onBlur={() => setTavilyApiKey(tavilyKey.trim() || null)}
            placeholder="tvly-...，可留空"
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
        <Field label="Brave Search API Key">
          <input
            type="password"
            value={braveKey}
            onChange={(event) => setBraveKey(event.target.value)}
            onBlur={() => setBraveSearchApiKey(braveKey.trim() || null)}
            placeholder="Brave Search API 订阅 Token，可留空"
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
        <Field
          label="SearXNG 地址"
          hint="仅支持公网 https，或本机回环 http://127.0.0.1 / localhost；不需要 Key。"
        >
          <input
            value={searxngUrl}
            onChange={(event) => setSearxngUrlValue(event.target.value)}
            onBlur={() => setSearxngUrl(searxngUrl.trim())}
            placeholder="https://searx.example.com"
            spellCheck={false}
          />
        </Field>
        <div className={styles.hint}>
          全部留空时：DeepSeek 官方协议仍可用内置联网；其他兼容接口只能靠模型自身能力。
        </div>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={settings.agentMode}
            onChange={(event) => setAgentMode(event.target.checked)}
          />
          <span>Agent 模式：允许模型多轮搜索、读取网页和操作应用内工作区文件</span>
        </label>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={settings.confirmAgentWrites}
            onChange={(event) => setConfirmAgentWrites(event.target.checked)}
          />
          <span>写入/删除工作区文件前先确认：显示 diff，允许后才执行；改动可在回答下方撤销</span>
        </label>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={settings.confirmAgentGenerate}
            onChange={(event) => setConfirmAgentGenerate(event.target.checked)}
          />
          <span>生成 PDF/文档前也确认（默认关闭；生成的文件同样可以撤销）</span>
        </label>
        <Field
          label="工具调用轮数上限"
          hint="每轮 AI 可调用一个或多个工具。数值越大，复杂任务完成度越高，但等待时间和 token 消耗也可能增加。"
        >
          <select
            value={settings.agentMaxRounds}
            onChange={(event) => setAgentMaxRounds(Number(event.target.value))}
          >
            {AGENT_MAX_ROUND_OPTIONS.map((rounds) => (
              <option key={rounds} value={rounds}>
                {rounds === 0
                  ? '无限制（谨慎使用）'
                  : `${rounds} 轮${rounds === 6 ? '（默认）' : ''}`}
              </option>
            ))}
          </select>
        </Field>
        <div className={styles.hint}>
          {settings.agentMaxRounds === 0
            ? '当前工具调用不设轮数上限；仍受上下文上限、停止按钮和模型自身能力约束。'
            : `当前最多执行 ${settings.agentMaxRounds} 轮工具调用；达到上限后可点击“继续生成”，从检查点继续工具任务。`}
          搜索和文件步骤会显示在回答上方。安卓点击/读屏自动化暂未开启。
        </div>
        <div className={styles.hint}>
          技能按需调用独立于此开关：关闭 Agent
          后，已启用技能仍可使用技能读取和只读工作区资源，但不会开放写入、联网或定时任务工具。
        </div>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={settings.webDownloadsEnabled}
            onChange={(event) => setWebDownloadsEnabled(event.target.checked)}
          />
          <span>联网资源下载：允许 AI 搜索公开图片、保存文章和下载文件到工作区</span>
        </label>
        <div className={styles.hint}>
          仅支持公开 HTTP/HTTPS，屏蔽私网地址和带凭据链接；单文件默认最大 25MB。图片优先使用
          Openverse，失败时回退 Wikimedia
          Commons；下载后保留作者与来源，文件不会自动执行。连接失败时 AI 会提示是否需要科学上网。
        </div>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            checked={settings.browserControlEnabled}
            onChange={(event) => setBrowserControlEnabled(event.target.checked)}
          />
          <span>AI 操控内置浏览器：在右侧栏打开网页，AI 按快照操作（默认关闭）</span>
        </label>
        <div className={styles.hint}>
          仅安卓 App；AI 撞到登录墙时会自动打开页面并提示你登录，你在横幅里可选择是否记住登录态。
          Cookie 由浏览器自身保存、AI 看不到，也不能填写密码、验证码或支付信息——这些请在右侧栏里自己操作。
        </div>
      </Section>
    </div>
  )
}

const Section = ({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: React.ReactNode
}) => (
  <section className={styles.section}>
    <h3>{title}</h3>
    <p>{description}</p>
    {children}
  </section>
)

const Field = ({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) => (
  <label className={styles.field}>
    <span className={styles.label}>{label}</span>
    {children}
    {hint ? <span className={styles.hint}>{hint}</span> : null}
  </label>
)
