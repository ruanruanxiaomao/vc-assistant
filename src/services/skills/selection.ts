import { create } from 'zustand'
import { DEPRECATED_BUILTIN_SKILLS, SKILL_ALIASES } from './builtinSkills.js'
import { hasUserOverride } from './skills.js'

const STORAGE_KEY = 'vc-assistant:selected-skills'
export const DRAFT_SESSION_KEY = '__draft__'

export const normalizeSelected = (values: unknown): string[] => {
  if (!Array.isArray(values)) {
    return []
  }
  const normalized = new Set<string>()
  for (const item of values) {
    if (typeof item !== 'string') {
      continue
    }
    const userOwned = hasUserOverride(item)
    const next = userOwned ? item : (SKILL_ALIASES[item] ?? item)
    if (!userOwned && DEPRECATED_BUILTIN_SKILLS.includes(next)) {
      continue
    }
    normalized.add(next)
  }
  return [...normalized]
}

const load = (): Record<string, string[]> => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    return Object.fromEntries(
      Object.entries(parsed).map(([key, value]) => [key, normalizeSelected(value)])
    )
  } catch {
    return {}
  }
}

const save = (selected: Record<string, string[]>) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(selected))
  } catch {
    // 存储不可用时仅保留内存状态。
  }
}

type SkillSelectionState = {
  selected: Record<string, string[]>
  toggle: (sessionKey: string, name: string) => void
  clear: (sessionKey: string) => void
  claimDraft: (sessionId: string) => void
  remove: (sessionId: string) => void
  clearAll: () => void
}

export const useSkillSelection = create<SkillSelectionState>((set) => ({
  selected: load(),
  toggle: (sessionKey, name) =>
    set((state) => {
      const current = state.selected[sessionKey] ?? []
      const next = current.includes(name)
        ? current.filter((item) => item !== name)
        : [...current, name]
      const selected = { ...state.selected, [sessionKey]: next }
      save(selected)
      return { selected }
    }),
  clear: (sessionKey) =>
    set((state) => {
      const selected = { ...state.selected, [sessionKey]: [] }
      save(selected)
      return { selected }
    }),
  claimDraft: (sessionId) =>
    set((state) => {
      const draft = state.selected[DRAFT_SESSION_KEY] ?? []
      if (draft.length === 0 && !Object.hasOwn(state.selected, DRAFT_SESSION_KEY)) {
        return state
      }
      const selected = Object.fromEntries(
        Object.entries({ ...state.selected, [sessionId]: draft }).filter(
          ([key]) => key !== DRAFT_SESSION_KEY
        )
      )
      save(selected)
      return { selected }
    }),
  remove: (sessionId) =>
    set((state) => {
      if (!Object.hasOwn(state.selected, sessionId)) {
        return state
      }
      const selected = Object.fromEntries(
        Object.entries(state.selected).filter(([key]) => key !== sessionId)
      )
      save(selected)
      return { selected }
    }),
  clearAll: () =>
    set(() => {
      save({})
      return { selected: {} }
    }),
}))

export const getSelectedSkills = (sessionId: string): string[] => [
  ...(useSkillSelection.getState().selected[sessionId] ?? []),
]
