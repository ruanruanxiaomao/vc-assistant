/**
 * KY（app v2）→ vc-assistant 数据连接器。
 *
 * 输入是 app v2 的 "导出给 VC" JSON 包：包含 6 种可导入 JSON 的规范，
 * 以及已经被 app v2 各自 exportXxx/importXxx 归一化过的数据。
 * 这里只做解析、校验和到 VC 数据结构的映射，不重新实现 app v2 的归一化。
 */
import type { FlashcardInput } from '../flashcards/types.js'

export const CONNECTOR_FORMAT = 'ky-next-connector'
export const CONNECTOR_VERSION = 1

export type ConnectorBundle = {
  format: string
  version: number
  exportedAt: string
  source: string
  specs: Array<{ id: string; label: string; module: string; targetInVoiceChat: string }>
  data: Record<string, unknown>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const asText = (value: unknown): string =>
  value === null || value === undefined ? '' : String(value)

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const extractEntries = (
  value: unknown,
  listKeys: string[],
  wrapperKeys: string[],
  singleIf?: (value: Record<string, unknown>) => boolean
): unknown[] => {
  let current = value
  for (let depth = 0; depth < 5; depth += 1) {
    if (Array.isArray(current)) {
      return current
    }
    if (!isRecord(current)) {
      return []
    }
    const record: Record<string, unknown> = current
    for (const key of listKeys) {
      const item = record[key]
      if (Array.isArray(item)) {
        return item
      }
      if (isRecord(item)) {
        const values = Object.values(item)
        if (values.length > 0 && values.every(isRecord)) {
          return values
        }
      }
    }
    const wrapper = wrapperKeys.find(
      (key) => key in record && record[key] !== undefined && record[key] !== null
    )
    if (wrapper) {
      current = record[wrapper]
      continue
    }
    if (singleIf && singleIf(record)) {
      return [record]
    }
    return []
  }
  return []
}

const unwrapSingle = (value: unknown, wrapperKeys: string[]): unknown => {
  let current = value
  for (let depth = 0; depth < 5; depth += 1) {
    if (!isRecord(current)) {
      return current
    }
    const record: Record<string, unknown> = current
    const wrapper = wrapperKeys.find(
      (key) => key in record && record[key] !== undefined && record[key] !== null
    )
    if (!wrapper) {
      return record
    }
    current = record[wrapper]
  }
  return current
}

const extractWrongbookEntries = (value: unknown): unknown[] => {
  let current = value
  for (let depth = 0; depth < 5; depth += 1) {
    if (Array.isArray(current)) {
      return current
    }
    if (!isRecord(current)) {
      return []
    }
    const record: Record<string, unknown> = current
    if ('items' in record) {
      const items = record.items
      if (Array.isArray(items)) {
        return items
      }
      if (isRecord(items)) {
        return Object.values(items)
      }
    }
    if ('snap' in record || 'stem' in record) {
      return [record]
    }
    const wrapper = [
      'wrongbook',
      'wrongBook',
      'kyWrongBook_v1',
      'kynext_wrongbook_v1',
      'data',
      'result',
      'list',
    ].find((key) => key in record && record[key] !== undefined && record[key] !== null)
    if (wrapper) {
      current = record[wrapper]
      continue
    }
    return Object.values(record).filter(isRecord)
  }
  return []
}

const extractReaderArticles = (value: unknown): unknown[] =>
  extractEntries(
    value,
    ['articles', 'gr_reader_articles_v1', 'kynext_articles_v1', 'list', 'items'],
    ['reader', 'data', 'result'],
    (item) => !('articles' in item) && ('headline' in item || 'paragraphs' in item || 'body' in item)
  )

const extractMathQuestions = (value: unknown): unknown[] =>
  extractEntries(
    value,
    ['math', 'questions', '\u9898\u76ee', 'list', 'items'],
    ['math', 'mathBank', 'kyMathBank_v1', 'data', 'result'],
    (item) => !('math' in item) && ('stem' in item || 'explainSteps' in item)
  )

const extractEssays = (value: unknown): unknown[] =>
  extractEntries(
    value,
    ['essays', 'essay', 'list', 'items'],
    ['essay', 'essayBank', 'kyEssayBank_v1', 'data', 'result'],
    (item) => !('essays' in item) && ('model' in item || 'paragraphs' in item || 'title' in item)
  )

const extractSchedule = (
  value: unknown
): { schedule: Record<string, unknown>; courses: unknown[] } => {
  let current = value
  for (let depth = 0; depth < 5; depth += 1) {
    if (Array.isArray(current)) {
      return { schedule: {}, courses: current }
    }
    if (!isRecord(current)) {
      return { schedule: {}, courses: [] }
    }
    const record: Record<string, unknown> = current
    if (Array.isArray(record.courses)) {
      return { schedule: record, courses: record.courses }
    }
    const wrapper = ['schedule', 'scheduleData', 'kySched_v1', 'data', 'result'].find(
      (key) => key in record && record[key] !== undefined && record[key] !== null
    )
    if (wrapper) {
      current = record[wrapper]
      continue
    }
    if ('weekday' in record || 'periods' in record) {
      return { schedule: {}, courses: [record] }
    }
    return { schedule: record, courses: [] }
  }
  return { schedule: {}, courses: [] }
}

const extractVocabSrs = (value: unknown): Record<string, unknown> => {
  const current = unwrapSingle(value, ['vocab', 'data', 'result'])
  if (!isRecord(current)) {
    return {}
  }
  const record: Record<string, unknown> = current
  for (const key of ['kynext_vocab_srs_v1', 'gr_srs_v1', 'srs']) {
    if (isRecord(record[key])) {
      return record[key] as Record<string, unknown>
    }
  }
  const metaKeys = [
    'revlog',
    'fav',
    'newlog',
    'kynext_vocab_revlog_v1',
    'kynext_vocab_fav_v1',
    'kynext_vocab_newlog_v1',
  ]
  if (metaKeys.some((key) => key in record)) {
    return {}
  }
  return record
}

export const parseConnectorBundle = (text: string): { bundle: ConnectorBundle | null; error: string } => {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { bundle: null, error: '不是合法的 JSON，请确认导出的是 KY「导出给 VC」文件' }
  }
  if (!isRecord(parsed)) {
    return { bundle: null, error: 'KY 连接器文件的顶层必须是对象' }
  }
  if (parsed.format !== CONNECTOR_FORMAT) {
    return { bundle: null, error: `格式不匹配：期望 ${CONNECTOR_FORMAT}，实际 ${asText(parsed.format)}` }
  }
  if (parsed.version !== CONNECTOR_VERSION) {
    return { bundle: null, error: `版本不支持：${asText(parsed.version)}（支持 ${CONNECTOR_VERSION}）` }
  }
  if (!isRecord(parsed.data)) {
    return { bundle: null, error: '缺少 data 字段' }
  }
  return {
    bundle: {
      format: asText(parsed.format),
      version: Number(parsed.version),
      exportedAt: asText(parsed.exportedAt),
      source: asText(parsed.source),
      specs: asArray(parsed.specs).flatMap((item) => {
        if (!isRecord(item)) {
          return []
        }
        return [
          {
            id: asText(item.id),
            label: asText(item.label),
            module: asText(item.module),
            targetInVoiceChat: asText(item.targetInVoiceChat),
          },
        ]
      }),
      data: parsed.data,
    },
    error: '',
  }
}

/** 识别单个模块导出的 JSON（非 bundle），用于支持 app v2 的 6 条独立导入路径。 */
const detectModule = (data: unknown): string => {
  if (Array.isArray(data)) {
    const first = data[0]
    if (!isRecord(first)) {
      return ''
    }
    if ('snap' in first) {
      return 'wrongbook'
    }
    if ('explainSteps' in first) {
      return 'math'
    }
    if ('model' in first) {
      return 'essay'
    }
    if ('weekday' in first || 'periods' in first) {
      return 'schedule'
    }
    if ('paragraphs' in first || 'body' in first) {
      return 'reader'
    }
    if ('stem' in first && 'options' in first) {
      return 'wrongbook'
    }
    if ('stem' in first) {
      return 'math'
    }
    return ''
  }
  if (!isRecord(data)) {
    return ''
  }
  if ('articles' in data || 'kynext_articles_v1' in data || 'gr_reader_articles_v1' in data) {
    return 'reader'
  }
  if ('items' in data || 'kyWrongBook_v1' in data || 'kynext_wrongbook_v1' in data) {
    return 'wrongbook'
  }
  if ('math' in data || 'questions' in data || '\u9898\u76ee' in data || 'kyMathBank_v1' in data) {
    return 'math'
  }
  if ('essays' in data || 'essay' in data || 'kyEssayBank_v1' in data) {
    return 'essay'
  }
  if ('courses' in data || 'kySched_v1' in data) {
    return 'schedule'
  }
  if (
    'kynext_vocab_srs_v1' in data ||
    'gr_srs_v1' in data ||
    'srs' in data ||
    'revlog' in data ||
    'kynext_vocab_revlog_v1' in data
  ) {
    return 'vocab'
  }
  for (const wrapper of [
    'data',
    'result',
    'wrongbook',
    'wrongBook',
    'reader',
    'essay',
    'schedule',
    'vocab',
  ]) {
    const nested = data[wrapper]
    if (nested && (Array.isArray(nested) || isRecord(nested))) {
      const detected = detectModule(nested)
      if (detected) {
        return detected
      }
    }
  }
  return ''
};

/** 把规范文档第 8 节建议的 connector 单模块包折算成模块自己的导出结构。 */
const fromRecommendedPackage = (data: Record<string, unknown>): { module: string; payload: unknown } | null => {
  if (data.spec !== 'ky-next/import/v1') {
    return null
  }
  const module = asText(data.module).trim()
  if (!module) {
    return null
  }
  if (module === 'vocab') {
    return {
      module,
      payload: {
        srs: data.srs ?? {},
        revlog: data.revlog ?? {},
        fav: data.fav ?? {},
        newlog: data.newlog ?? {},
      },
    }
  }
  const items = data.items
  if (!Array.isArray(items)) {
    return null
  }
  const key =
    module === 'reader'
      ? 'articles'
      : module === 'wrongbook'
        ? 'items'
        : module === 'math'
          ? 'math'
          : module === 'essay'
            ? 'essays'
            : module === 'schedule'
              ? 'courses'
              : ''
  if (!key) {
    return null
  }
  return { module, payload: { [key]: items } }
}

/** 既接受完整 bundle，也接受 6 个模块各自的导出 JSON 和规范文档建议的单模块包。 */
export const parseKyImport = (text: string): { bundle: ConnectorBundle | null; error: string } => {
  const bundleResult = parseConnectorBundle(text)
  if (bundleResult.bundle) {
    return bundleResult
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { bundle: null, error: '不是合法的 JSON' }
  }
  if (isRecord(parsed) && parsed.spec === 'ky-next/import/v1') {
    const converted = fromRecommendedPackage(parsed)
    if (!converted) {
      return {
        bundle: null,
        error: '连接器单模块包格式错误：需要 module 字段和 items 数组（vocab 用 srs/revlog/fav/newlog）',
      }
    }
    return {
      bundle: {
        format: CONNECTOR_FORMAT,
        version: CONNECTOR_VERSION,
        exportedAt: asText(parsed.generatedAt),
        source: 'ky-next-import-v1',
        specs: [
          { id: converted.module, label: converted.module, module: converted.module, targetInVoiceChat: '自动映射' },
        ],
        data: { [converted.module]: converted.payload },
      },
      error: '',
    }
  }
  const module = detectModule(parsed)
  if (!module) {
    return {
      bundle: null,
      error: '无法识别模块：需要完整 KY 连接器包，或 reader/wrongbook/math/essay/schedule/vocab 之一的导出 JSON',
    }
  }
  return {
    bundle: {
      format: CONNECTOR_FORMAT,
      version: CONNECTOR_VERSION,
      exportedAt: '',
      source: 'ky-next-raw',
      specs: [{ id: module, label: module, module, targetInVoiceChat: '自动映射' }],
      data: { [module]: parsed },
    },
    error: '',
  }
}

export const bundleCount = (bundle: ConnectorBundle, module: string): number => {
  switch (module) {
    case 'reader':
      return extractReaderArticles(bundle.data.reader).length
    case 'wrongbook':
      return extractWrongbookEntries(bundle.data.wrongbook).length
    case 'math':
      return extractMathQuestions(bundle.data.math).length
    case 'essay':
      return extractEssays(bundle.data.essay).length
    case 'schedule':
      return extractSchedule(bundle.data.schedule).courses.length
    case 'vocab':
      return Object.keys(extractVocabSrs(bundle.data.vocab)).length
    default:
      return 0
  }
}

const flattenedText = (values: unknown): string =>
  asArray(values)
    .map((item) => (isRecord(item) ? asText(item.md ?? item.h ?? item.text ?? item.zh ?? item.en) : asText(item)))
    .filter(Boolean)
    .join('\n')

/** 错题 + 数学题库 + 词库进度 → 闪卡输入。词汇只带进度，释义仍需回 KY 查看。 */
export const collectFlashcards = (bundle: ConnectorBundle): FlashcardInput[] => {
  const inputs: FlashcardInput[] = []
  const now = Date.now()

  const wrongbook = extractWrongbookEntries(bundle.data.wrongbook)
  if (wrongbook.length > 0) {
    for (const entry of wrongbook) {
      if (!isRecord(entry)) {
        continue
      }
      const snap = isRecord(entry.snap) ? entry.snap : entry
      const stem = asText(snap.stem).trim()
      if (!stem) {
        continue
      }
      const answer = asText(snap.answer)
      const explain = asText(snap.explain)
      const back = [answer ? `答案：${answer}` : '', explain ? `解析：${explain}` : '']
        .filter(Boolean)
        .join('\n')
      if (!back) {
        continue
      }
      const causes = asArray(entry.causes).map(asText).filter(Boolean)
      const subject = asText(entry.sub) === 'en' ? '英语' : '数学'
      inputs.push({
        front: stem,
        back,
        tags: ['KY错题', subject, ...causes],
        sourceMessageId: null,
        createdAt: now,
      })
    }
  }

  const mathQuestions = extractMathQuestions(bundle.data.math)
  for (const entry of mathQuestions) {
    if (!isRecord(entry)) {
      continue
    }
    const stem = asText(entry.stem).trim()
    if (!stem) {
      continue
    }
    const options = asArray(entry.options).map(asText).filter(Boolean)
    const front = options.length > 0 ? `${stem}\n${options.join('\n')}` : stem
    const answer = asText(entry.answer)
    const steps = flattenedText(entry.explainSteps)
    const explanation = asText(entry.explanation)
    const back = [`答案：${answer || '见解析'}`, steps, explanation].filter(Boolean).join('\n')
    const difficulty = asText(entry.difficulty)
    const tags = [
      'KY数学',
      asText(entry.chapter),
      asText(entry.topic),
      difficulty ? `难度${difficulty}` : '',
    ]
      .map((tag) => tag.trim())
      .filter(Boolean)
    inputs.push({ front, back, tags, sourceMessageId: null, createdAt: now })
  }

  const srs = extractVocabSrs(bundle.data.vocab)
  for (const [word, value] of Object.entries(srs)) {
    if (!isRecord(value) || !word.trim()) {
      continue
    }
    const stage = Number(value.s)
    inputs.push({
      front: word,
      back: '（词库进度导入；释义请在 KY 词库中查看）',
      tags: ['KY词库', Number.isFinite(stage) ? `阶段${stage}` : '未分类'],
      sourceMessageId: null,
      createdAt: now,
    })
  }

  return inputs
}

const safeName = (value: string) =>
  value.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || '未命名'

/** 文章 / 作文 / 数学解析 / 课表 → 可写入 workspace 的 Markdown 笔记。 */
export const collectStudyNotes = (bundle: ConnectorBundle): Array<{ path: string; content: string }> => {
  const notes: Array<{ path: string; content: string }> = []
  const articles = extractReaderArticles(bundle.data.reader)
  articles.forEach((entry, index) => {
    if (!isRecord(entry)) {
      return
    }
    const lines = [`# ${asText(entry.headline) || '未命名文章'}`, '']
    const deck = asText(entry.deck)
    if (deck) {
      lines.push(`> ${deck}`, '')
    }
    const paragraphs = asArray(entry.paragraphs)
    paragraphs.forEach((paragraph, pIndex) => {
      lines.push(`## 第 ${pIndex + 1} 段`, '')
      asArray(paragraph).forEach((sentence, sIndex) => {
        if (!isRecord(sentence)) {
          lines.push(asText(sentence), '')
          return
        }
        lines.push(`${sIndex + 1}. ${asText(sentence.en)}`)
        const cn = asText(sentence.cn)
        if (cn) {
          lines.push(`   - 译文：${cn}`)
        }
        const vocab = asArray(sentence.vocab)
          .map((item) => (isRecord(item) ? `${asText(item.w)} ${asText(item.cn)}` : asText(item)))
          .filter(Boolean)
        if (vocab.length) {
          lines.push(`   - 词汇：${vocab.join('；')}`)
        }
        const syntax = asArray(sentence.syntax).map(asText).filter(Boolean)
        if (syntax.length) {
          lines.push(`   - 句型：${syntax.join('；')}`)
        }
      })
      lines.push('')
    })
    const quiz = isRecord(entry.quiz) ? asArray(entry.quiz.questions) : []
    if (quiz.length) {
      lines.push('## 练习', '')
      quiz.forEach((question, qIndex) => {
        if (!isRecord(question)) {
          return
        }
        lines.push(`${qIndex + 1}. ${asText(question.stem)}`)
        const options = asArray(question.options).map(asText).filter(Boolean)
        if (options.length) {
          lines.push(`   - ${options.join(' / ')}`)
        }
        lines.push(`   - 答案：${asText(question.correct)}`, '')
      })
    }
    notes.push({
      path: `reader/${String(index + 1).padStart(3, '0')}-${safeName(asText(entry.headline))}.md`,
      content: lines.join('\n'),
    })
  })

  const essays = extractEssays(bundle.data.essay)
  essays.forEach((entry, index) => {
    if (!isRecord(entry)) {
      return
    }
    const lines = [`# ${asText(entry.title) || '未命名作文'}`, '']
    const directions = asText(entry.directionsZh) || asText(entry.directions)
    if (directions) {
      lines.push(`> ${directions}`, '')
    }
    const model = isRecord(entry.model) ? entry.model : {}
    asArray(model.paragraphs).forEach((paragraph, pIndex) => {
      lines.push(`## 第 ${pIndex + 1} 段`, '')
      asArray(paragraph).forEach((sentence) => {
        if (!isRecord(sentence)) {
          lines.push(asText(sentence), '')
          return
        }
        lines.push(`- ${asText(sentence.en)}`)
        const zh = asText(sentence.zh)
        if (zh) {
          lines.push(`  - ${zh}`)
        }
        const note = asText(sentence.note)
        if (note) {
          lines.push(`  - 注释：${note}`)
        }
      })
      lines.push('')
    })
    const words = asArray(entry.words)
      .map((item) => (isRecord(item) ? `${asText(item.w)}：${asText(item.zh)}` : asText(item)))
      .filter(Boolean)
    if (words.length) {
      lines.push('## 词汇', '', words.join('；'), '')
    }
    const patterns = asArray(entry.patterns)
      .map((item) => (isRecord(item) ? `${asText(item.en)}：${asText(item.zh)}` : asText(item)))
      .filter(Boolean)
    if (patterns.length) {
      lines.push('## 句型', '', patterns.join('；'), '')
    }
    notes.push({
      path: `essay/${String(index + 1).padStart(3, '0')}-${safeName(asText(entry.title))}.md`,
      content: lines.join('\n'),
    })
  })

  if (mathQuestionsText(bundle)) {
    notes.push({ path: 'math/题库.md', content: mathQuestionsText(bundle) })
  }

  const { schedule, courses } = extractSchedule(bundle.data.schedule)
  if (courses.length > 0) {
    const lines = [
      '# KY 课表',
      '',
      `- 学期：${asText(schedule.semester)}`,
      `- 第一周周一：${asText(schedule.week1Monday)}`,
      '',
      '| 星期 | 节次 | 课程 | 教师 | 教室 | 周次 |',
      '| --- | --- | --- | --- | --- | --- |',
    ]
    const weekdays = ['一', '二', '三', '四', '五', '六', '日']
    for (const course of courses) {
      if (!isRecord(course)) {
        continue
      }
      const weekday = Number(course.weekday)
      const weeks = asArray(course.weeks)
        .map((week) => (Array.isArray(week) ? `${asText(week[0])}-${asText(week[1])}` : asText(week)))
        .filter(Boolean)
        .join('、')
      lines.push(
        `| 周${weekdays[weekday - 1] ?? weekday} | ${asArray(course.periods).map(asText).join(',')} | ${asText(course.name)} | ${asText(course.teacher)} | ${asText(course.room)} | ${weeks} |`
      )
    }
    notes.push({ path: 'schedule/课表.md', content: lines.join('\n') })
  }

  return notes
}

function mathQuestionsText(bundle: ConnectorBundle): string {
  const questions = extractMathQuestions(bundle.data.math)
  if (questions.length === 0) {
    return ''
  }
  const lines = ['# KY 数学题库', '']
  questions.forEach((entry, index) => {
    if (!isRecord(entry)) {
      return
    }
    lines.push(`## ${index + 1}. ${asText(entry.stem)}`, '')
    const options = asArray(entry.options).map(asText).filter(Boolean)
    if (options.length) {
      lines.push(...options.map((option) => `- ${option}`), '')
    }
    lines.push(`答案：${asText(entry.answer) || '见解析'}`, '')
    const steps = flattenedText(entry.explainSteps)
    if (steps) {
      lines.push('解析：', steps, '')
    }
  })
  return lines.join('\n')
}

export const connectorSummary = (bundle: ConnectorBundle) => {
  const specs = bundle.specs.map((spec) => spec.id)
  return {
    format: bundle.format,
    version: bundle.version,
    exportedAt: bundle.exportedAt,
    modules: specs.map((id) => ({ id, count: bundleCount(bundle, id) })),
    specCount: bundle.specs.length,
    flashcards: collectFlashcards(bundle).length,
    studyNotes: collectStudyNotes(bundle).length,
  }
}
