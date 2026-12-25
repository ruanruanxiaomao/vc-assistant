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
export const kyHashForModule = (module: string, itemId?: string): string => {
  if (module === 'reader') {
    return itemId ? `#/read/${encodeURIComponent(itemId)}` : '#/library'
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
  const source = nonEmptyString(raw.source) || nonEmptyString(raw.footer)
  return {
    headline,
    deck: nonEmptyString(raw.deck),
    category: nonEmptyString(raw.category) || 'intensive',
    ...(source ? { footer: source } : {}),
    ...(nonEmptyString(raw.tagline) ? { tagline: nonEmptyString(raw.tagline) } : {}),
    ...(Array.isArray(raw.quiz) || isRecord(raw.quiz) ? { quiz: raw.quiz } : {}),
    paragraphs,
  }
}

export const kyExportSlug = (headline: string): string => {
  const cleaned = headline
    .replace(/[\\/:*?"<>|\n\r]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48)
  return cleaned || 'article'
}
