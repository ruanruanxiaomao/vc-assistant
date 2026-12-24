import { Capacitor, CapacitorHttp } from '@capacitor/core'
import type { ApiProtocol, ReasoningMode, ThinkingLevel } from '../settings.js'

const CATALOG_URL = 'https://opencode.ai/inference/go/v1/models'
const CACHE_KEY = 'vc-assistant:opencode-reasoning-catalog'
const CACHE_TTL = 6 * 60 * 60 * 1000

export type ReasoningCapabilities = {
  supported: boolean
  efforts: string[]
  toggle: boolean
  budget: boolean
  budgetMin: number
  budgetMax: number
  outputLimit: number
  source: 'catalog' | 'fallback' | 'protocol' | 'manual' | 'none'
}

export type ReasoningResolution = {
  requested: ThinkingLevel
  effective: ThinkingLevel | 'unsupported'
  control: 'none' | 'toggle' | 'effort' | 'budget'
  params: Record<string, unknown>
  outputTokens: number
  warning?: string
}

type CatalogModel = {
  efforts?: string[]
  toggle?: boolean
  hasBudget?: boolean
  budgetMin?: number
  budgetMax?: number
  outputLimit?: number
}

const fallbackCatalog: Record<string, CatalogModel> = {
  'deepseek-v4.1-flash': { efforts: ['low', 'high', 'max'], outputLimit: 384_000 },
  'deepseek-v4-pro': { efforts: ['high', 'max'], outputLimit: 384_000 },
  'glm-5.3': { efforts: ['low', 'high', 'max'], outputLimit: 131_072 },
  'glm-5.3-flash': { efforts: ['low', 'high', 'max'], outputLimit: 131_072 },
  'kimi-k3': { efforts: ['max'], outputLimit: 1_048_576 },
  'kimi-k3.1-pro': { efforts: ['low', 'high', 'max'], outputLimit: 1_048_576 },
  'gpt-5.6-luna': {
    efforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
    outputLimit: 128_000,
  },
  'gpt-6-luna': {
    efforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
    outputLimit: 128_000,
  },
  'hungerg-free': { outputLimit: 65_536, hasBudget: false },
  'hy4-flash-free': { efforts: ['none', 'high'], outputLimit: 65_536 },
  hy4: { efforts: ['none', 'high'], outputLimit: 65_536 },
}

let catalogPromise: Promise<Record<string, CatalogModel>> | null = null

const readCache = (): { updatedAt: number; models: Record<string, CatalogModel> } | null => {
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as {
      updatedAt?: number
      models?: Record<string, CatalogModel>
      fallback?: boolean
    } | null
    const ttl = parsed?.fallback ? 5 * 60 * 1000 : CACHE_TTL
    if (!parsed?.models || !parsed.updatedAt || Date.now() - parsed.updatedAt > ttl) {
      return null
    }
    return { updatedAt: parsed.updatedAt, models: parsed.models }
  } catch {
    return null
  }
}

const parseCatalog = (payload: unknown): Record<string, CatalogModel> => {
  const models: Record<string, CatalogModel> = {}
  if (
    !payload ||
    typeof payload !== 'object' ||
    !('data' in payload) ||
    !Array.isArray(payload.data)
  ) {
    return models
  }
  for (const item of payload.data) {
    if (!item || typeof item !== 'object' || !('id' in item) || typeof item.id !== 'string') {
      continue
    }
    const value = item as Record<string, unknown>
    const capabilities =
      value.capabilities && typeof value.capabilities === 'object'
        ? (value.capabilities as Record<string, unknown>)
        : {}
    const reasoning =
      capabilities.reasoning && typeof capabilities.reasoning === 'object'
        ? (capabilities.reasoning as Record<string, unknown>)
        : {}
    const budget =
      reasoning.budget && typeof reasoning.budget === 'object'
        ? (reasoning.budget as Record<string, unknown>)
        : {}
    const limit =
      value.limit && typeof value.limit === 'object' ? (value.limit as Record<string, unknown>) : {}
    models[item.id] = {
      efforts: Array.isArray(reasoning.effort)
        ? reasoning.effort.filter((effort): effort is string => typeof effort === 'string')
        : undefined,
      toggle: reasoning.toggle === true,
      hasBudget: Boolean(reasoning.budget && typeof reasoning.budget === 'object'),
      budgetMin: typeof budget.min === 'number' ? budget.min : 1024,
      budgetMax: typeof budget.max === 'number' ? budget.max : 32_000,
      outputLimit: typeof limit.output === 'number' ? limit.output : undefined,
    }
  }
  return models
}

const fetchCatalog = async (): Promise<Record<string, CatalogModel>> => {
  const cached = readCache()
  if (cached) {
    return cached.models
  }
  if (catalogPromise) {
    return catalogPromise
  }
  catalogPromise = (async () => {
    try {
      let payload: unknown
      if (Capacitor.isNativePlatform()) {
        const response = await CapacitorHttp.request({
          url: CATALOG_URL,
          method: 'GET',
          responseType: 'json',
          connectTimeout: 8_000,
          readTimeout: 12_000,
        })
        payload = response.data
      } else {
        const response = await fetch(CATALOG_URL)
        payload = await response.json()
      }
      const models = parseCatalog(typeof payload === 'string' ? JSON.parse(payload) : payload)
      if (Object.keys(models).length > 0) {
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ updatedAt: Date.now(), models }))
        } catch {
          // 缓存失败不影响本次能力判断。
        }
      }
      return models
    } catch {
      try {
        localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({ updatedAt: Date.now(), models: fallbackCatalog, fallback: true })
        )
      } catch {
        // 无法缓存时下次仍会快速回退到内置目录。
      }
      return fallbackCatalog
    } finally {
      catalogPromise = null
    }
  })()
  return catalogPromise
}

const deepSeekCapabilities = (): ReasoningCapabilities => ({
  supported: true,
  efforts: ['none', 'low', 'high', 'max'],
  toggle: true,
  budget: false,
  budgetMin: 1024,
  budgetMax: 32_000,
  outputLimit: 384_000,
  source: 'protocol',
})

const openAiCapabilities = (model: string): ReasoningCapabilities => {
  const reasoningModel = /^(?:gpt-5|o1(?:-|$)|o3(?:-|$)|o4(?:-|$))/i.test(model)
  return {
    supported: reasoningModel,
    efforts: reasoningModel ? ['none', 'low', 'medium', 'high', 'xhigh'] : [],
    toggle: false,
    budget: false,
    budgetMin: 1024,
    budgetMax: 32_000,
    outputLimit: 128_000,
    source: reasoningModel ? 'protocol' : 'none',
  }
}

export const getReasoningCapabilities = async ({
  model,
  baseUrl,
  apiProtocol,
}: {
  model: string
  baseUrl: string
  apiProtocol: ApiProtocol
}): Promise<ReasoningCapabilities> => {
  if (apiProtocol === 'deepseek' || /(?:^|\.)deepseek\.com/i.test(baseUrl)) {
    return deepSeekCapabilities()
  }
  if (baseUrl.includes('opencode.ai')) {
    const catalog = await fetchCatalog()
    const entry = catalog[model]
    if (entry) {
      return {
        supported: true,
        efforts: entry.efforts ?? [],
        toggle: entry.toggle ?? false,
        budget: entry.hasBudget ?? false,
        budgetMin: entry.budgetMin ?? 1024,
        budgetMax: entry.budgetMax ?? 32_000,
        outputLimit: entry.outputLimit ?? 128_000,
        source: 'catalog',
      }
    }
    const fallback = fallbackCatalog[model]
    return {
      supported: Boolean(fallback),
      efforts: fallback?.efforts ?? [],
      toggle: fallback?.toggle ?? false,
      budget: fallback?.hasBudget ?? false,
      budgetMin: fallback?.budgetMin ?? 1024,
      budgetMax: fallback?.budgetMax ?? 32_000,
      outputLimit: fallback?.outputLimit ?? 128_000,
      source: fallback ? 'fallback' : 'none',
    }
  }
  if (baseUrl.includes('api.openai.com')) {
    return openAiCapabilities(model)
  }
  return {
    supported: false,
    efforts: [],
    toggle: false,
    budget: false,
    budgetMin: 1024,
    budgetMax: 32_000,
    outputLimit: 128_000,
    source: 'none',
  }
}

const effortRank: Record<string, number> = {
  none: 0,
  minimal: 1,
  low: 2,
  medium: 3,
  high: 4,
  xhigh: 5,
  max: 6,
}

const nearestEffort = (requested: ThinkingLevel, efforts: string[]) => {
  const target = requested === 'off' ? 'none' : requested
  if (efforts.includes(target)) {
    return target
  }
  const targetRank = effortRank[target] ?? effortRank.high
  return [...efforts].sort((a, b) => {
    const distance =
      Math.abs((effortRank[a] ?? 0) - targetRank) - Math.abs((effortRank[b] ?? 0) - targetRank)
    return distance !== 0 ? distance : (effortRank[b] ?? 0) - (effortRank[a] ?? 0)
  })[0]
}

const effectiveLevel = (effort: string): ThinkingLevel => {
  if (effort === 'none') {
    return 'off'
  }
  if (effort === 'minimal' || effort === 'low') {
    return 'low'
  }
  if (effort === 'medium') {
    return 'medium'
  }
  return 'high'
}

const desiredOutputTokens = (level: ThinkingLevel, deepSeek: boolean) => {
  if (level === 'off') {
    return 8_192
  }
  if (deepSeek) {
    return level === 'low' ? 16_000 : level === 'medium' ? 64_000 : 128_000
  }
  return level === 'low' ? 25_000 : level === 'medium' ? 40_000 : 64_000
}

export const resolveReasoning = async ({
  model,
  baseUrl,
  apiProtocol,
  level,
  mode = 'auto',
  toolsEnabled = false,
  minOutputTokens = 0,
}: {
  model: string
  baseUrl: string
  apiProtocol: ApiProtocol
  level: ThinkingLevel
  mode?: ReasoningMode
  toolsEnabled?: boolean
  /** 为长文本/摘要请求预留足够的输出空间；推理模型即使回退到最低思考也会占用部分预算。 */
  minOutputTokens?: number
}): Promise<ReasoningResolution> => {
  const deepSeek = apiProtocol === 'deepseek' || /(?:^|\.)deepseek\.com/i.test(baseUrl)
  const officialOpenAi = baseUrl.includes('api.openai.com')
  let capabilities = await getReasoningCapabilities({ model, baseUrl, apiProtocol })
  if (mode === 'none') {
    capabilities = {
      ...capabilities,
      supported: false,
      efforts: [],
      toggle: false,
      budget: false,
      source: 'manual',
    }
  } else if (mode === 'effort') {
    capabilities = {
      ...capabilities,
      supported: true,
      efforts:
        capabilities.efforts.length > 0 ? capabilities.efforts : ['none', 'low', 'medium', 'high'],
      budget: false,
      source: 'manual',
    }
  } else if (mode === 'budget') {
    capabilities = { ...capabilities, supported: true, budget: true, source: 'manual' }
  }

  const outputLimit = Math.max(4_096, capabilities.outputLimit || 128_000)
  const outputTokens = Math.min(
    outputLimit,
    Math.max(desiredOutputTokens(level, deepSeek), minOutputTokens ?? 0)
  )
  const outputField =
    officialOpenAi && /^(?:gpt-5|o1(?:-|$)|o3(?:-|$)|o4(?:-|$))/i.test(model)
      ? 'max_completion_tokens'
      : 'max_tokens'

  if (!capabilities.supported) {
    return {
      requested: level,
      effective: 'unsupported',
      control: 'none',
      params: { [outputField]: outputTokens },
      outputTokens,
      warning: '该模型未提供思考强度控制，当前只应用输出预算。',
    }
  }

  if (mode === 'budget' || (capabilities.efforts.length === 0 && capabilities.budget)) {
    const desiredBudget =
      level === 'off' ? 0 : level === 'low' ? 2_048 : level === 'medium' ? 8_192 : 16_384
    if (desiredBudget === 0) {
      return {
        requested: level,
        effective: 'off',
        control: 'none',
        params: { [outputField]: outputTokens },
        outputTokens,
      }
    }
    const maxBudget = Math.max(
      capabilities.budgetMin,
      Math.min(capabilities.budgetMax, Math.floor(outputTokens * 0.8), outputTokens - 1)
    )
    const budgetTokens = Math.min(desiredBudget, maxBudget)
    return {
      requested: level,
      effective: level,
      control: 'budget',
      params: {
        thinking: { type: 'enabled', budget_tokens: budgetTokens },
        [outputField]: Math.max(outputTokens, budgetTokens + 1),
      },
      outputTokens: Math.max(outputTokens, budgetTokens + 1),
    }
  }

  if (capabilities.efforts.length > 0) {
    let effort = nearestEffort(level, capabilities.efforts)
    let warning: string | undefined
    if (level === 'off' && effort !== 'none') {
      warning = '该模型不支持关闭思考，已回退到最低可用档位。'
    } else if (effort !== (level === 'off' ? 'none' : level)) {
      warning = `该模型不支持 ${level === 'off' ? '不思考' : level}，已回退到 ${effort}。`
    }
    if (officialOpenAi && toolsEnabled && /^gpt-5\.[4-9]/i.test(model) && effort !== 'none') {
      effort = 'none'
      warning = '当前 Chat Completions 工具模式不支持该模型的思考 effort，已关闭推理参数。'
    }
    return {
      requested: level,
      effective: effectiveLevel(effort),
      control: 'effort',
      params: { reasoning_effort: effort, [outputField]: outputTokens },
      outputTokens,
      warning,
    }
  }

  if (capabilities.toggle) {
    return {
      requested: level,
      effective: level === 'off' ? 'off' : level,
      control: 'toggle',
      params: {
        thinking: { type: level === 'off' ? 'disabled' : 'enabled' },
        [outputField]: outputTokens,
      },
      outputTokens,
      warning:
        level === 'off'
          ? undefined
          : '该模型只支持思考开关，不支持分档预算；差异主要来自输出上限。',
    }
  }

  return {
    requested: level,
    effective: 'unsupported',
    control: 'none',
    params: { [outputField]: outputTokens },
    outputTokens,
    warning: '该模型支持推理但没有可调档位，当前只应用输出预算。',
  }
}

/** DeepSeek Anthropic 兼容协议：effort 走 output_config，budget_tokens 会被忽略。 */
export const resolveDeepSeekAnthropicThinking = (level: ThinkingLevel) => {
  const effort = level === 'off' ? 'none' : level === 'low' ? 'low' : 'high'
  const maxTokens =
    level === 'off' ? 8_192 : level === 'low' ? 16_000 : level === 'medium' ? 64_000 : 128_000
  return {
    thinking: { type: level === 'off' ? ('disabled' as const) : ('enabled' as const) },
    output_config: { effort },
    max_tokens: maxTokens,
  }
}
