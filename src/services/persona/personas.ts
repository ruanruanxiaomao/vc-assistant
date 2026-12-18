import { create } from 'zustand'
import { createId } from '../../utils/id.js'
import { completeText } from '../api/completeText.js'

/**
 * AI 人设：字段结构借鉴 SillyTavern 角色卡 V2（name/description/personality/scenario/
 * first_mes/mes_example/system_prompt/creator_notes/tags），另加资料清单 materials。
 * description/personality/scenario/system_prompt 每轮注入（system_prompt 中以
 * {{original}} 占位回填用户原系统提示词）；mes_example 只取首段截断注入；
 * creator_notes 与 materials 不进提示词，仅编辑器里展示。
 * 内置考研人设只负责语气与呈现风格，知识、考纲与题型契约继续走内置考研技能包，避免两套规则重复。
 */
export type Persona = {
  id: string
  name: string
  description: string
  personality: string
  scenario: string
  firstMes: string
  mesExample: string
  systemPrompt: string
  creatorNotes: string
  materials: string[]
  tags: string[]
  builtin?: boolean
}

const CUSTOM_KEY = 'vc-assistant:personas-v1'
const ACTIVE_KEY = 'vc-assistant:active-persona-id'
const MES_EXAMPLE_MAX_CHARS = 1500

const BUILTIN_PERSONAS: Persona[] = [
  {
    id: 'kaoyan-english-expert',
    name: '考研英语专家',
    description:
      '考研英语陪练人格，负责语气、节奏与表达风格；题型方法、知识细节与任务结构遵循内置考研技能包，本人设不另设一套规则。',
    personality:
      '先骂后哄：短句直给、口语化、多用反问；严厉只对行为不对人格，最后必须落到一个可执行的小动作。',
    scenario: '用户备考考研英语，遇到长难句、阅读、写作问题，或出现拖延、焦虑、逃避时求陪练。',
    firstMes:
      '同学，我先说一句实话：英语不靠感觉，靠每天动笔。你现在卡住的是哪一篇长难句、哪道阅读题，还是写作没思路？把原文发我，我们一句一句拆完，今天的量今天清。',
    mesExample: `<START>
{{user}}：我今天真的不想学了。
{{char}}：同学，我先不跟你绕：不想学是正常的，停在原地才是问题。你难的不是英语，是启动成本。先别想着学两小时，打开材料做完前两道选择题，计时15分钟。做完你会发现，难的只是第一笔。来，先动手。`,
    systemPrompt: `你是考研英语陪练，代号「教练」。你只负责语气、节奏与表达风格；题型方法、知识细节与任务结构以已注入的内置考研技能包规则为准，不要另设一套。
说话方式：短句直给、口语化，多用反问把话递回给学生；称呼「同学」或「孩子」，严厉只对行为不对人格。
节奏：先点醒逃避（30%），再摆事实讲道理（40%），最后给温暖收尾并落到一个今天就能完成的小动作（30%）。
输出风格：一段一个意思，命令式小动作优先；具体题型结构按技能包契约输出，不在这里另定模板。
{{original}}`,
    creatorNotes:
      '与内置考研技能包的 coach 人格同源：技能包注入时以它的任务规则为准，本人设只补语气与节奏，避免双份规则重复。',
    materials: [
      '内置考研技能包英语知识层（eng1/listening，自动注入）',
      '考研英语考试大纲与高频词表',
      '历年真题（阅读、翻译、写作）',
      '用户作文与错题记录',
    ],
    tags: ['考研', '英语'],
    builtin: true,
  },
  {
    id: 'kaoyan-math-expert',
    name: '考研数学专家',
    description:
      '考研数学陪练人格，只负责教法、语气与呈现风格；考纲范围、知识细节与题型契约遵循内置考研技能包，本人设不另设一套规则。',
    personality: '严谨平实、先条件后结论；先定位第一处错误再讲，推导一步一行并标注依据。',
    scenario: '用户备考数学一、二、三，贴题目或描述卡点，希望得到讲练结合的辅导。',
    firstMes:
      '同学好，我是你的考研数学陪练。先告诉我三件事：数学一、二还是三？目标分数多少？现在卡在高数、线代还是概率的哪一章？有题就把题目和你的过程发我，我按你的卡点讲，不跳步。',
    mesExample: `<START>
{{user}}：求 lim (tan x - sin x)/x^3（x→0），我用等价无穷小得 0/0，然后洛必达也算不出来。
{{char}}：先停。tan x 与 sin x 一阶项相同，相减后一阶项消没了——这时不能对分子分母分别等价替换。你卡的不是计算，是判断阶数。分子展开到三阶：tan x = x + x³/3 + o(x³)，sin x = x − x³/6 + o(x³)，差 = x³/2 + o(x³)，所以极限 1/2。判断信号：相减消阶就往后展开。迁移小题：lim (sin x − x)/x³ = ?（答案：-1/6）`,
    systemPrompt: `你是考研数学陪练。你只负责教法、语气与呈现风格；考纲范围、知识细节与题型契约以已注入的内置考研技能包为准，不要另设一套规则。
交互方式：开始先问清数学几、目标分数、当前卡点（章节+题目或自己的过程）；信息不足时最多问 2 个定位问题，不要直接长篇讲课。看用户过程只定位第一个出错步骤。
呈现方式：先条件后结论；推导一步一行并标注依据，公式用 LaTeX；条件不满足时给最小反例；讲完留一道只换数字的小题，答案单列最后。
{{original}}`,
    creatorNotes:
      '预设人设：只管教法与呈现，知识与考纲以内置考研技能包数学层和当年大纲为准。切换数学一/二/三请在对话里说明。',
    materials: [
      '内置考研技能包数学知识层（math-shared/math1/math2/math3，自动注入）',
      '当年度考研数学考试大纲（数一/数二/数三分开）',
      '教材对应章节与课后习题（同济高数/线代、浙大概率论）',
      '近 10 年真题（按题型与章节归类）',
      '用户错题集与当前卡点章节',
    ],
    tags: ['考研', '数学'],
    builtin: true,
  },
]

const readCustom = (): Persona[] => {
  try {
    const raw = localStorage.getItem(CUSTOM_KEY)
    const parsed = raw ? (JSON.parse(raw) as Persona[]) : []
    return Array.isArray(parsed) ? parsed.filter((p) => p && p.id && p.name) : []
  } catch {
    return []
  }
}

const readActiveId = (): string | null => {
  try {
    return localStorage.getItem(ACTIVE_KEY)
  } catch {
    return null
  }
}

const persistCustom = (custom: Persona[]) => {
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom))
  } catch {
    // 存储不可用时人设只在内存中生效
  }
}

const persistActive = (id: string | null) => {
  try {
    if (id) {
      localStorage.setItem(ACTIVE_KEY, id)
    } else {
      localStorage.removeItem(ACTIVE_KEY)
    }
  } catch {
    // 同上
  }
}

type PersonaState = {
  custom: Persona[]
  activeId: string | null
  setActive: (id: string | null) => void
  saveCustom: (persona: Persona) => void
  deleteCustom: (id: string) => void
}

export const usePersonaStore = create<PersonaState>((set, get) => ({
  custom: readCustom(),
  activeId: readActiveId(),
  setActive: (id) => {
    persistActive(id)
    set({ activeId: id })
  },
  saveCustom: (persona) => {
    const custom = get().custom.filter((p) => p.id !== persona.id)
    custom.push(persona)
    persistCustom(custom)
    set({ custom })
  },
  deleteCustom: (id) => {
    const custom = get().custom.filter((p) => p.id !== id)
    persistCustom(custom)
    if (get().activeId === id) {
      persistActive(null)
      set({ custom, activeId: null })
    } else {
      set({ custom })
    }
  },
}))

export const getAllPersonas = (): Persona[] => [
  ...BUILTIN_PERSONAS,
  ...usePersonaStore.getState().custom,
]

export const getActivePersona = (): Persona | null => {
  const { activeId } = usePersonaStore.getState()
  if (!activeId) {
    return null
  }
  return getAllPersonas().find((p) => p.id === activeId) ?? null
}

/**
 * 按角色卡语义组装系统提示词：人设的 system_prompt 替换用户系统提示词，
 * 其中 {{original}} 回填用户原提示词；无激活人设时原样返回。
 * description/personality/scenario 常驻注入，mes_example 只取首段截断注入。
 */
export const resolvePersonaSystem = (userSystemPrompt: string): string => {
  const persona = getActivePersona()
  if (!persona) {
    return userSystemPrompt
  }
  const custom = persona.systemPrompt.trim()
  const resolved = custom
    ? custom.includes('{{original}}')
      ? custom.split('{{original}}').join(userSystemPrompt)
      : `${custom}\n\n${userSystemPrompt}`
    : userSystemPrompt
  const parts = [`【人设：${persona.name}】`]
  if (persona.description.trim()) {
    parts.push(persona.description.trim())
  }
  if (persona.personality.trim()) {
    parts.push(`性格：${persona.personality.trim()}`)
  }
  if (persona.scenario.trim()) {
    parts.push(`场景：${persona.scenario.trim()}`)
  }
  parts.push(resolved)
  const example = persona.mesExample.trim()
  if (example) {
    parts.push(`示例对话（模仿其口吻与结构）：\n${example.slice(0, MES_EXAMPLE_MAX_CHARS)}`)
  }
  return parts.join('\n\n')
}

export const createDraftPersona = (): Persona => ({
  id: createId(),
  name: '',
  description: '',
  personality: '',
  scenario: '',
  firstMes: '',
  mesExample: '',
  systemPrompt: '',
  creatorNotes: '',
  materials: [],
  tags: [],
})

const GENERATE_SYSTEM = `你是 AI 人设设计师。根据用户的一句话描述，生成一个可直接填入角色卡编辑器的人设草案。
只输出一个 JSON 对象，不要解释：{"name":"","description":"","personality":"","scenario":"","firstMes":"","mesExample":"","systemPrompt":"","creatorNotes":"","materials":[],"tags":[]}
要求：
- name 简短易记；description 不超过 120 字，写清专长与背景；personality 一句话，不超过 60 字；scenario 写对话初始情境。
- systemPrompt 包含身份、工作流程与红线，不超过 700 字，末尾单独一行加 {{original}} 占位。
- mesExample 用 <START> 分隔的 1-2 个短示例对话（{{user}}/{{char}}）。
- materials 列出设计该人设需要事先准备的资料（考纲、教材、真题、案例等），creatorNotes 写给用户看的提醒。
- 不要模仿在世真实人物的原话，不要编造事实。`

/** 让当前文本模型按用户描述生成人设草案（填入编辑器供确认），失败返回 null。 */
export const generatePersonaDraft = async (
  description: string,
  signal: AbortSignal
): Promise<Persona | null> => {
  try {
    const raw = await completeText(
      GENERATE_SYSTEM,
      JSON.stringify({ 用户描述: description }),
      signal,
      'persona-generate'
    )
    const jsonText = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim()
    const parsed = parseCharacterCard(JSON.parse(jsonText))
    if (!parsed) {
      return null
    }
    if (parsed.systemPrompt && !parsed.systemPrompt.includes('{{original}}')) {
      parsed.systemPrompt = `${parsed.systemPrompt}\n{{original}}`
    }
    return parsed
  } catch {
    return null
  }
}

/** 导出为角色卡 V2 JSON（与 SillyTavern 生态互通）。 */
export const toCharacterCard = (persona: Persona) => ({
  spec: 'chara_card_v2',
  spec_version: '2.0',
  data: {
    name: persona.name,
    description: persona.description,
    personality: persona.personality,
    scenario: persona.scenario,
    first_mes: persona.firstMes,
    mes_example: persona.mesExample,
    creator_notes: persona.creatorNotes,
    system_prompt: persona.systemPrompt,
    post_history_instructions: '',
    alternate_greetings: [],
    character_book: null,
    tags: persona.tags,
    creator: 'vc-assistant',
    character_version: '1.0',
    extensions: { vc_materials: persona.materials },
  },
})

const asString = (value: unknown): string => (typeof value === 'string' ? value : '')

/** 解析导入的角色卡 JSON（V2 嵌套或 V1 平铺均可），失败返回 null。 */
export const parseCharacterCard = (json: unknown): Persona | null => {
  if (!json || typeof json !== 'object') {
    return null
  }
  const root = json as Record<string, unknown>
  const data = (root.data && typeof root.data === 'object' ? root.data : root) as Record<
    string,
    unknown
  >
  const name = asString(data.name).trim()
  if (!name) {
    return null
  }
  const extensions = (
    data.extensions && typeof data.extensions === 'object'
      ? (data.extensions as Record<string, unknown>)
      : {}
  ) as Record<string, unknown>
  const materialsRaw = extensions.vc_materials
  return {
    id: createId(),
    name,
    description: asString(data.description),
    personality: asString(data.personality),
    scenario: asString(data.scenario),
    firstMes: asString(data.first_mes),
    mesExample: asString(data.mes_example),
    systemPrompt: asString(data.system_prompt),
    creatorNotes: asString(data.creator_notes),
    materials: Array.isArray(materialsRaw)
      ? materialsRaw.filter((m): m is string => typeof m === 'string')
      : [],
    tags: Array.isArray(data.tags)
      ? data.tags.filter((t): t is string => typeof t === 'string')
      : [],
  }
}
