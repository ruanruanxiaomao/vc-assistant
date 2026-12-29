import { useState } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import {
  setExpertMode,
  setThinkingLevel,
  useSettings,
  type ApiProtocol,
  type ReasoningMode,
  type ThinkingLevel,
} from '../../services/settings.js'
import { resolveReasoning, type ReasoningResolution } from '../../services/api/reasoning.js'
import { formatTokens } from '../../utils/format.js'
import { IconCheckOutline16, IconThinkOutline16 } from '../base/icons.js'
import { useAnchoredPosition, useDismiss } from '../base/anchored.js'
import styles from './ThinkingStrengthSelector.module.css'

const levels: { value: ThinkingLevel; label: TranslationKey; description: TranslationKey }[] = [
  { value: 'off', label: 'thinkingOff', description: 'thinkingOffDesc' },
  { value: 'low', label: 'thinkingLow', description: 'thinkingLowDesc' },
  { value: 'medium', label: 'thinkingMedium', description: 'thinkingMediumDesc' },
  { value: 'high', label: 'thinkingHigh', description: 'thinkingHighDesc' },
]

type ResolutionMap = Partial<Record<ThinkingLevel, ReasoningResolution>>

type ResolutionInputs = {
  model: string
  baseUrl: string
  apiProtocol: ApiProtocol
  mode: ReasoningMode
}

const resolutionCache = new Map<string, ResolutionMap>()
const pendingResolutions = new Map<string, Promise<ResolutionMap>>()

const resolutionKey = (inputs: ResolutionInputs) =>
  `${inputs.apiProtocol}|${inputs.baseUrl}|${inputs.model}|${inputs.mode ?? ''}`

const loadResolutions = (inputs: ResolutionInputs): Promise<ResolutionMap> => {
  const key = resolutionKey(inputs)
  const cached = resolutionCache.get(key)
  if (cached) {
    return Promise.resolve(cached)
  }
  const pending = pendingResolutions.get(key)
  if (pending) {
    return pending
  }
  const promise = Promise.all(
    levels.map(async (item) => {
      const resolution = await resolveReasoning({ ...inputs, level: item.value })
      return [item.value, resolution] as const
    })
  )
    .then((entries) => {
      const result = Object.fromEntries(entries) as ResolutionMap
      resolutionCache.set(key, result)
      pendingResolutions.delete(key)
      return result
    })
    .catch((error: unknown) => {
      pendingResolutions.delete(key)
      throw error
    })
  pendingResolutions.set(key, promise)
  return promise
}

const reasoningHint = (resolution?: ReasoningResolution) => {
  if (!resolution) {
    return '正在读取模型能力…'
  }
  const output = `输出上限 ${formatTokens(resolution.outputTokens)}`
  if (resolution.warning) {
    return `${resolution.warning} ${output}`
  }
  if (resolution.effective === 'unsupported') {
    return `该模型不支持思考强度，仅应用输出预算。${output}`
  }
  if (resolution.control === 'effort') {
    return `API effort：${String(resolution.params.reasoning_effort)} · 输出上限 ${formatTokens(resolution.outputTokens)}`
  }
  if (resolution.control === 'budget') {
    const thinking = resolution.params.thinking as { budget_tokens?: number }
    return `思考预算 ${formatTokens(thinking.budget_tokens ?? 0)} · 输出上限 ${formatTokens(resolution.outputTokens)}`
  }
  if (resolution.control === 'toggle') {
    return `仅支持思考开关 · 输出上限 ${formatTokens(resolution.outputTokens)}`
  }
  return `无推理参数 · 输出上限 ${formatTokens(resolution.outputTokens)}`
}

/** 思考模式选择器：一个入口里选择思考强度，或切换到专家模式（两者互斥）。 */
export const ThinkingStrengthSelector = () => {
  const t = useTranslate()
  const level = useSettings((state) => state.thinkingLevel)
  const expertMode = useSettings((state) => state.expertMode)
  const model = useSettings((state) => state.apiModel)
  const baseUrl = useSettings((state) => state.apiBaseUrl)
  const apiProtocol = useSettings((state) => state.apiProtocol)
  const activeModelId = useSettings((state) => state.activeModelId)
  const profiles = useSettings((state) => state.modelProfiles)
  const reasoningMode = profiles.find((profile) => profile.id === activeModelId)?.reasoningMode
  const inputs: ResolutionInputs = {
    model,
    baseUrl,
    apiProtocol,
    mode: reasoningMode ?? 'auto',
  }
  const key = resolutionKey(inputs)
  const [resolved, setResolved] = useState<{ key: string; map: ResolutionMap } | null>(null)
  const [open, setOpen] = useState(false)
  const { anchorRef, floatingRef, position } = useAnchoredPosition<
    HTMLButtonElement,
    HTMLDivElement
  >(open, { side: 'top', align: 'start', offset: 8 })
  useDismiss(open, [anchorRef, floatingRef], () => setOpen(false))
  const current = levels.find((item) => item.value === level) ?? levels[2]
  const triggerLabel = expertMode ? t('expertMode') : t(current.label)
  const resolutions = resolved?.key === key ? resolved.map : resolutionCache.get(key)

  // 仅在展开或首次悬停/聚焦时按需解析，并按模型配置缓存，切会话不再重复计算。
  const ensureResolutions = () => {
    const cached = resolutionCache.get(key)
    if (cached) {
      setResolved((previous) =>
        previous?.key === key && previous.map === cached ? previous : { key, map: cached }
      )
      return
    }
    void loadResolutions(inputs).then((map) => {
      setResolved((previous) =>
        previous?.key === key && previous.map === map ? previous : { key, map }
      )
    })
  }

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className={clsx(styles.trigger, (expertMode || level !== 'off') && styles.active)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${t('thinkingMode')}: ${triggerLabel}`}
        title={expertMode ? t('expertModeTooltip') : reasoningHint(resolutions?.[level])}
        onPointerEnter={ensureResolutions}
        onFocus={ensureResolutions}
        onClick={() => {
          if (!open) {
            ensureResolutions()
          }
          setOpen((value) => !value)
        }}
      >
        <IconThinkOutline16 />
        <span>{triggerLabel}</span>
      </button>
      {open
        ? createPortal(
            <div
              ref={floatingRef}
              className={styles.menu}
              role="listbox"
              aria-label={t('thinkingMode')}
              style={position ?? { visibility: 'hidden' }}
            >
              <div className={styles.title}>{t('thinkingStrength')}</div>
              {levels.map((item) => {
                const selected = !expertMode && item.value === level
                return (
                  <button
                    key={item.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={clsx(styles.option, selected && styles.selected)}
                    onClick={() => {
                      setExpertMode(false)
                      setThinkingLevel(item.value)
                      setOpen(false)
                    }}
                  >
                    <span className={styles.optionText}>
                      <strong>{t(item.label)}</strong>
                      <small>{t(item.description)}</small>
                      <small className={styles.budget}>
                        {reasoningHint(resolutions?.[item.value])}
                      </small>
                    </span>
                    {selected ? <IconCheckOutline16 /> : null}
                  </button>
                )
              })}
              <div className={styles.divider} />
              <button
                type="button"
                role="option"
                aria-selected={expertMode}
                className={clsx(styles.option, expertMode && styles.selected)}
                onClick={() => {
                  setExpertMode(true)
                  setOpen(false)
                }}
              >
                <span className={styles.optionText}>
                  <strong>{t('expertMode')}</strong>
                  <small>{t('expertModeDesc')}</small>
                </span>
                {expertMode ? <IconCheckOutline16 /> : null}
              </button>
            </div>,
            document.body
          )
        : null}
    </>
  )
}
