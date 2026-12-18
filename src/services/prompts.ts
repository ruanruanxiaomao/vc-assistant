import { createId } from '../utils/id.js'

export type PromptTemplate = {
  id: string
  title: string
  content: string
  builtin?: boolean
}

const STORAGE_KEY = 'vc-assistant:prompt-library'

/** 内置提示词：覆盖手机上高频的总结、翻译、润色、解释、复盘和出题。 */
export const DEFAULT_PROMPTS: PromptTemplate[] = [
  {
    id: 'builtin-summary',
    title: '总结',
    content: '请把上面的内容总结成要点，保留关键事实、数字、结论和待办事项。',
    builtin: true,
  },
  {
    id: 'builtin-translate',
    title: '翻译',
    content: '请把下面的内容翻译成中文（如果原文是中文则翻译成英文），保持原意和语气：\n\n',
    builtin: true,
  },
  {
    id: 'builtin-polish',
    title: '润色',
    content: '请润色下面的文字，保持原意，让表达更自然、简洁，并指出修改理由：\n\n',
    builtin: true,
  },
  {
    id: 'builtin-explain',
    title: '解释',
    content: '请解释下面的概念或代码：先给一句话结论，再分点说明关键原理和容易误解的地方。\n\n',
    builtin: true,
  },
  {
    id: 'builtin-review',
    title: '复盘',
    content: '请复盘上面的任务或对话：做对了什么、哪里可以改进、下次如何做得更好。',
    builtin: true,
  },
  {
    id: 'builtin-quiz',
    title: '出题',
    content: '请根据上面的内容出 5 道练习题，附答案和简要解析。',
    builtin: true,
  },
]

const normalize = (value: unknown): PromptTemplate[] | null => {
  if (!Array.isArray(value)) {
    return null
  }
  const prompts: PromptTemplate[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const record = item as Record<string, unknown>
    const title = String(record.title ?? '')
      .trim()
      .slice(0, 40)
    const content = String(record.content ?? '')
      .trim()
      .slice(0, 4000)
    if (!title || !content) {
      continue
    }
    prompts.push({
      id: typeof record.id === 'string' && record.id ? record.id : createId(),
      title,
      content,
      builtin: record.builtin === true,
    })
  }
  return prompts
}

export const loadPrompts = (): PromptTemplate[] => {
  try {
    const stored = normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'))
    return stored && stored.length > 0 ? stored : DEFAULT_PROMPTS
  } catch {
    return DEFAULT_PROMPTS
  }
}

export const savePrompts = (prompts: PromptTemplate[]) => {
  const normalized = normalize(prompts) ?? []
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
  } catch {
    // 存储不可用时只保留本次会话内的提示词。
  }
  return normalized
}

export const resetPrompts = () => {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // 忽略。
  }
  return DEFAULT_PROMPTS
}

export const newPrompt = (): PromptTemplate => ({
  id: createId(),
  title: '',
  content: '',
})
