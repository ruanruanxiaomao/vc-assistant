/**
 * VC → KY 投递契约的纯函数与类型（不依赖 Capacitor，可直接单测）。
 * 模块识别规则与 KY docs/specs/导入JSON规范.md 保持一致。
 */

export const KY_DELIVERABLE_EXT_RE = /\.(md|markdown|txt|json|pdf|epub|html?|htm)$/i

export type KyTargetModule =
  | 'auto'
  | 'reader'
  | 'math'
  | 'wrongbook'
  | 'essay'
  | 'vocab'
  | 'schedule'
  | 'md'
  | 'doc'

export type KyJsonModule =
  | 'reader'
  | 'math'
  | 'wrongbook'
  | 'essay'
  | 'vocab'
  | 'schedule'
  | 'bundle'
  | 'generic-json'

export type KyDeliveryMeta = {
  targetModule?: KyTargetModule
  openImmediately?: boolean
  conversationId?: string
  sessionTitle?: string
}

export type KyDeliveryReceipt = {
  id: string
  status: 'imported' | 'rejected'
  targetModule?: string
  itemId?: string
  batchSource?: string
  summary?: string
  error?: string
  title?: string
  type?: string
  ts?: number
}

export const KY_MODULE_LABELS: Record<string, string> = {
  reader: 'KY 精读',
  math: '数学题库',
  wrongbook: '错题本',
  essay: '作文范文',
  vocab: '词库记忆',
  schedule: '课表',
  bundle: '多模块数据包',
  'generic-json': '通用 JSON',
  md: '学习笔记',
  doc: '文档精读',
}

const SIX_MODULES = new Set<string>(['reader', 'math', 'wrongbook', 'essay', 'vocab', 'schedule'])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** 按首元素或单对象字段特征识别单个条目所属模块，识别不出返回空串。 */
const moduleOfItem = (item: unknown): string => {
  if (!isRecord(item)) {
    return ''
  }
  if ('snap' in item || 'causes' in item) {
    return 'wrongbook'
  }
  if ('stem' in item || ('options' in item && 'answer' in item && !('paragraphs' in item))) {
    return 'stem' in item ? 'math' : ''
  }
  if (isRecord(item.model) && 'paragraphs' in item.model) {
    return 'essay'
  }
  if ('paragraphs' in item || 'headline' in item) {
    return 'reader'
  }
  if ('weekday' in item || ('periods' in item && 'name' in item)) {
    return 'schedule'
  }
  if ('s' in item && 'due' in item) {
    return 'vocab'
  }
  if ('title' in item && ('model' in item || 'body' in item || 'text' in item)) {
    return 'model' in item ? 'essay' : 'reader'
  }
  return ''
}

export const detectKyJsonModule = (data: unknown): KyJsonModule => {
  if (Array.isArray(data)) {
    if (!data.length) {
      return 'generic-json'
    }
    const fromItem = moduleOfItem(data[0])
    return fromItem ? (fromItem as KyJsonModule) : 'generic-json'
  }
  if (!isRecord(data)) {
    return 'generic-json'
  }
  if (data.format === 'ky-next-connector') {
    return 'bundle'
  }
  if (data.spec === 'ky-next/import/v1') {
    const name = String(data.module ?? '')
    return SIX_MODULES.has(name) ? (name as KyJsonModule) : 'bundle'
  }
  if (data['kynext_vocab_srs_v1'] || data.gr_srs_v1 || data.srs || data.revlog || data.fav) {
    return 'vocab'
  }
  if (data.kySched_v1 || data.courses || data.week1Monday || data.semester) {
    return 'schedule'
  }
  if (data.kyWrongBook_v1 || data.wrongbook || data.wrongBook) {
    return 'wrongbook'
  }
  if (data.essays || data.kyEssayBank_v1) {
    return 'essay'
  }
  if (data.kyMathBank_v1 || data.math || data.questions || data['题目']) {
    return 'math'
  }
  if (data.articles || data.gr_reader_articles_v1 || data.kynext_articles_v1) {
    return 'reader'
  }
  if ('items' in data) {
    const items = data.items
    const sample = Array.isArray(items)
      ? items[0]
      : isRecord(items)
        ? Object.values(items)[0]
        : null
    const fromItem = moduleOfItem(sample)
    if (fromItem === 'math' || fromItem === 'wrongbook') {
      return fromItem
    }
  }
  const fromSelf = moduleOfItem(data)
  if (SIX_MODULES.has(fromSelf)) {
    return fromSelf as KyJsonModule
  }
  return 'generic-json'
}

/** 信封 targetModule 优先；auto 时回落到 JSON 内容识别结果（供 KY 与工具提示统一映射）。 */
export const resolveKyTargetModule = (data: unknown, hint?: string): KyJsonModule => {
  if (hint && SIX_MODULES.has(hint)) {
    return hint as KyJsonModule
  }
  return detectKyJsonModule(data)
}

export const kyFileKindLabel = (path: string): string => {
  const lower = path.toLowerCase()
  if (/\.json$/.test(lower)) {
    return 'JSON 数据'
  }
  if (/\.(pdf|epub)$/.test(lower)) {
    return '文档精读'
  }
  if (/\.(html?|htm)$/.test(lower)) {
    return '交互网页'
  }
  return '学习笔记'
}

export type KyFileDeliveredEvent = {
  path: string
  title: string
  targetModule?: string
  inboxId?: string
}

const deliveredListeners = new Set<(event: KyFileDeliveredEvent) => void>()

/** 订阅文件投递事件（由 kyDeliveryStore 注册），避免 bridge 与 store 互相 import 形成环。 */
export const onKyFileDelivered = (listener: (event: KyFileDeliveredEvent) => void): void => {
  deliveredListeners.add(listener)
}

export const emitKyFileDelivered = (event: KyFileDeliveredEvent): void => {
  for (const listener of deliveredListeners) {
    listener(event)
  }
}

export const kyJsonModuleLabel = (module: KyJsonModule): string =>
  module === 'generic-json' ? '通用 JSON' : (KY_MODULE_LABELS[module] ?? 'KY 导入')

/** KY 路由：reader 用真实路由 #/read/<id>（无 id 时落 #/library），其余对应各模块路由。 */
export const kyHashForModule = (
  module: string,
  itemId?: string,
  batchSource?: string
): string => {
  if (module === 'reader') {
    return itemId ? `#/read/${encodeURIComponent(itemId)}` : '#/library'
  }
  if (module === 'math') {
    const params: string[] = []
    if (batchSource) {
      params.push(`batch=${encodeURIComponent(batchSource)}`)
    }
    if (itemId) {
      params.push(`focus=${encodeURIComponent(itemId)}`)
    }
    return params.length ? `#/math?${params.join('&')}` : '#/math'
  }
  if (SIX_MODULES.has(module)) {
    return `#/${module}`
  }
  return '#/md'
}

export const normalizeKyRoute = (route?: string): string => {
  const clean = (route || '').trim()
  if (!clean || clean === '#/reader') {
    return '#/library'
  }
  return clean.startsWith('#/') ? clean : `#/${clean.replace(/^\/+/, '')}`
}

type RawRecord = Record<string, unknown>

const nonEmptyString = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const READER_VOCAB_MODES = new Set(['article', 'smart', 'weak', 'all', 'off'])

/**
 * 归一化并校验 publish_ky_reader 入参，输出符合 KY Article 规范的文章对象。
 * 段落支持字符串句（容错）或 { en, cn, vocab?, syntax? } 对象，至少一句非空英文。
 */
export const normalizeKyReaderPayload = (raw: RawRecord): RawRecord => {
  const headline = nonEmptyString(raw.headline)
  if (!headline) {
    throw new Error('publish_ky_reader 缺少必填参数 headline（文章标题）')
  }
  if (!Array.isArray(raw.paragraphs) || raw.paragraphs.length === 0) {
    throw new Error('publish_ky_reader 的 paragraphs 必须是非空段落数组（每段为句子对象数组）')
  }
  const paragraphs: Array<Array<RawRecord>> = []
  for (const group of raw.paragraphs) {
    const list = Array.isArray(group) ? group : group ? [group] : []
    const sentences: Array<RawRecord> = []
    for (const item of list) {
      const record = typeof item === 'string' ? { en: item } : isRecord(item) ? item : {}
      const en = nonEmptyString(record.en)
      if (!en) {
        continue
      }
      const sentence: RawRecord = { en, cn: nonEmptyString(record.cn) }
      if (Array.isArray(record.vocab)) {
        sentence.vocab = record.vocab
      }
      if (Array.isArray(record.syntax)) {
        sentence.syntax = record.syntax.filter((s): s is string => typeof s === 'string')
      }
      sentences.push(sentence)
    }
    if (sentences.length > 0) {
      paragraphs.push(sentences)
    }
  }
  if (!paragraphs.length) {
    throw new Error('publish_ky_reader 没有可导入的英文句子（每句 en 不能为空）')
  }
  const rawVocabMode = nonEmptyString(raw.vocabMode).toLowerCase()
  if (rawVocabMode && !READER_VOCAB_MODES.has(rawVocabMode)) {
    throw new Error(
      `publish_ky_reader 的 vocabMode 必须为 article / smart / weak / all / off 之一，当前为「${rawVocabMode}」`
    )
  }
  const source = nonEmptyString(raw.source) || nonEmptyString(raw.footer)
  return {
    headline,
    deck: nonEmptyString(raw.deck),
    category: nonEmptyString(raw.category) || 'intensive',
    ...(source ? { footer: source } : {}),
    ...(nonEmptyString(raw.tagline) ? { tagline: nonEmptyString(raw.tagline) } : {}),
    ...(rawVocabMode ? { vocabMode: rawVocabMode } : {}),
    ...(Array.isArray(raw.quiz) || isRecord(raw.quiz) ? { quiz: raw.quiz } : {}),
    paragraphs,
  }
}

const MATH_ANSWER_LETTERS = 'ABCDEFGH'

const stripMathOptionPrefix = (text: string): string =>
  text.replace(/^[A-H]\s*[.．、,，:：)）]\s*/i, '')

const compactAnswer = (text: string): string => text.replace(/\s+/g, '').trim()

const hasMathStep = (step: unknown): boolean => {
  if (typeof step === 'string') {
    return step.trim() !== ''
  }
  if (!isRecord(step)) {
    return false
  }
  return (
    nonEmptyString(step.md) !== '' ||
    nonEmptyString(step.text) !== '' ||
    nonEmptyString(step.content) !== ''
  )
}

const normalizeMathQuestion = (
  raw: unknown,
  index: number,
  title: string
): RawRecord => {
  if (!isRecord(raw)) {
    throw new Error(`数学题第 ${index + 1} 题不是对象`)
  }
  const question: RawRecord = { ...raw }
  const stem =
    nonEmptyString(question.stem) ||
    nonEmptyString(question.title) ||
    nonEmptyString(question.question)
  if (!stem) {
    throw new Error(`数学题第 ${index + 1} 题缺少 stem（题干）`)
  }
  question.stem = stem

  const rawOptions = Array.isArray(question.options)
    ? question.options
    : question.options == null
      ? []
      : [question.options]
  const options = rawOptions
    .map((entry) => {
      const text = isRecord(entry)
        ? nonEmptyString(entry.text) ||
          nonEmptyString(entry.value) ||
          nonEmptyString(entry.label) ||
          nonEmptyString(entry.content)
        : entry == null
          ? ''
          : String(entry).trim()
      return text.trim()
    })
    .filter(Boolean)
    .map(stripMathOptionPrefix)
    .map((text) => text.trim())
    .filter(Boolean)
  if (question.options !== undefined) {
    question.options = options
  }

  const rawType = nonEmptyString(question.type).toLowerCase()
  const isChoice = rawType === 'choice' || rawType === '选择' || rawType === '单选' || options.length >= 2
  if (isChoice) {
    if (options.length < 2) {
      throw new Error(`数学题第 ${index + 1} 题是选择题，但 options 少于 2 项`)
    }
    let rawAnswerValue: unknown = question.answer
    if (Array.isArray(rawAnswerValue)) {
      if (rawAnswerValue.length !== 1) {
        throw new Error(`数学题第 ${index + 1} 题是选择题，answer 必须是单个大写字母 A–H`)
      }
      rawAnswerValue = rawAnswerValue[0]
    }
    const rawAnswer = rawAnswerValue == null ? '' : String(rawAnswerValue).trim()
    if (!rawAnswer) {
      throw new Error(`数学题第 ${index + 1} 题缺少 answer（选择题必须为 A–H 单个字母）`)
    }
    let letter =
      rawAnswer
        .toUpperCase()
        .match(/^([A-H])(?:\s*[.．、,，:：)）])?$/)?.[1] || ''
    if (!letter) {
      const matched = options.findIndex(
        (option) => compactAnswer(option) === compactAnswer(rawAnswer)
      )
      if (matched >= 0 && matched < MATH_ANSWER_LETTERS.length) {
        letter = MATH_ANSWER_LETTERS.charAt(matched)
      }
    }
    if (!letter) {
      throw new Error(
        `数学题第 ${index + 1} 题是选择题，answer 必须为 A–H 单个字母（或与某个选项完全一致的文本），当前为「${rawAnswer}」`
      )
    }
    if (MATH_ANSWER_LETTERS.indexOf(letter) >= options.length) {
      throw new Error(
        `数学题第 ${index + 1} 题 answer ${letter} 超出选项数量（共 ${options.length} 项）`
      )
    }
    question.answer = letter
    if (rawType !== 'choice' && rawType !== '选择' && rawType !== '单选') {
      question.type = 'choice'
    }
  } else {
    const answerFilled = Array.isArray(question.answer)
      ? question.answer.some((item) => nonEmptyString(item) !== '')
      : nonEmptyString(question.answer) !== ''
    if (!answerFilled) {
      throw new Error(`数学题第 ${index + 1} 题缺少 answer`)
    }
  }

  const explainSteps = question.explainSteps
  if (!Array.isArray(explainSteps) || !explainSteps.some(hasMathStep)) {
    throw new Error(
      `数学题第 ${index + 1} 题缺少 explainSteps（必须提供 3–4 步 {h, md} 分步解析）`
    )
  }

  if (!nonEmptyString(question.source)) {
    question.source = title
  }
  return question
}

/**
 * 归一化并校验 publish_ky_json 的数学题库载荷：
 * 支持裸数组 / { math } / { questions } / { spec, module:'math', items } / 单题对象 / kyMathBank_v1。
 * 校验 stem 与选择题单字母 answer，自动把选项文本答案映射为字母、为缺失 source 补本次 title。
 */
export const normalizeKyMathPayload = (
  raw: unknown,
  options: { title: string }
): { payload: unknown; count: number } => {
  const title = nonEmptyString(options.title) || 'ky-export'
  let kind: 'array' | 'math' | 'questions' | 'items' | 'single' | 'legacy'
  let sourceList: unknown[]
  let container: RawRecord | null = null

  if (Array.isArray(raw)) {
    kind = 'array'
    sourceList = raw
  } else if (isRecord(raw)) {
    container = raw
    if (
      raw.spec === 'ky-next/import/v1' &&
      raw.module === 'math' &&
      Array.isArray(raw.items)
    ) {
      kind = 'items'
      sourceList = raw.items
    } else if (Array.isArray(raw.math)) {
      kind = 'math'
      sourceList = raw.math
    } else if (Array.isArray(raw.questions)) {
      kind = 'questions'
      sourceList = raw.questions
    } else if (raw.kyMathBank_v1 != null) {
      const legacy = Array.isArray(raw.kyMathBank_v1)
        ? raw.kyMathBank_v1
        : typeof raw.kyMathBank_v1 === 'string'
          ? (() => {
              try {
                const parsed = JSON.parse(raw.kyMathBank_v1) as unknown
                return Array.isArray(parsed) ? parsed : null
              } catch {
                return null
              }
            })()
          : null
      if (!legacy) {
        throw new Error('publish_ky_json 的 kyMathBank_v1 必须是题目数组或题目数组 JSON 字符串')
      }
      kind = 'legacy'
      sourceList = legacy
    } else if (
      nonEmptyString(raw.stem) ||
      nonEmptyString(raw.title) ||
      nonEmptyString(raw.question)
    ) {
      kind = 'single'
      sourceList = [raw]
    } else {
      throw new Error(
        'publish_ky_json 的数学内容需为题目数组、{math:[…]}、{questions:[…]} 或 {spec:"ky-next/import/v1", module:"math", items:[…]}'
      )
    }
  } else {
    throw new Error(
      'publish_ky_json 的数学内容需为题目数组、{math:[…]}、{questions:[…]} 或 {spec:"ky-next/import/v1", module:"math", items:[…]}'
    )
  }

  if (!sourceList.length) {
    throw new Error('publish_ky_json 的数学题目列表为空')
  }
  const questions = sourceList.map((item, index) => normalizeMathQuestion(item, index, title))
  if (kind === 'array') {
    return { payload: questions, count: questions.length }
  }
  if (kind === 'single') {
    return { payload: questions[0], count: 1 }
  }
  if (kind === 'items') {
    return { payload: { ...(container || {}), items: questions }, count: questions.length }
  }
  if (kind === 'math') {
    return { payload: { ...(container || {}), math: questions }, count: questions.length }
  }
  if (kind === 'questions') {
    return { payload: { ...(container || {}), questions }, count: questions.length }
  }
  return { payload: { ...(container || {}), kyMathBank_v1: questions }, count: questions.length }
}

export const kyExportSlug = (headline: string): string => {
  const cleaned = headline
    .replace(/[\\/:*?"<>|\n\r]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48)
  return cleaned || 'article'
}
