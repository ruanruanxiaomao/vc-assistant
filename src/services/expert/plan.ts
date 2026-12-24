import { createId } from '../../utils/id.js'

export const MAX_QUERIES = 4
export const MAX_SUBAGENTS = 5

export type ExpertIntent = 'research' | 'qa' | 'quiz' | 'writing' | 'analysis' | 'general'
export type ExpertToolScope = 'web' | 'knowledge'

/**
 * 决定专家任务是否执行前置通用网页搜索：未配通用搜索 Key 时不中止任务，
 * 跳过必失败的前置请求并给出显式警告，让子智能体继续使用免 Key 的 academic_search。
 */
export const resolveWebSearchAccess = (
  requiresWeb: boolean,
  hasWebProvider: boolean,
  allowAcademicFallback = false
): { runGeneralWebSearch: boolean; warning: string | null } => {
  if (!requiresWeb) {
    return { runGeneralWebSearch: false, warning: null }
  }
  if (hasWebProvider) {
    return { runGeneralWebSearch: true, warning: null }
  }
  if (allowAcademicFallback) {
    return {
      runGeneralWebSearch: true,
      warning:
        '未配置通用网页搜索 Key，已自动使用免 Key 学术源检索文献（前置检索与文献引用以学术记录为准）',
    }
  }
  return {
    runGeneralWebSearch: false,
    warning: '未配置通用网页搜索 Key，已跳过前置通用网页检索；子智能体可按需调用免 Key 学术检索',
  }
}

export type ExpertPlanTask = {
  id: string
  role: string
  task: string
  focus: string
  /** 该子智能体应交付的具体成果结构与要求。 */
  output: string
  /** 只读工具范围；空数组表示无需工具，直接生成/审校。 */
  tools: ExpertToolScope[]
}

export type ExpertPlan = {
  kind: ExpertIntent
  summary: string
  /** 最终交付物的明确规格：体裁、结构、篇幅、受众、必须包含的内容等。 */
  deliverable: string
  audience: string
  needsWebSearch: boolean
  needsKnowledgeBase: boolean
  needsImages: boolean
  needsCitations: boolean
  queries: string[]
  subagents: ExpertPlanTask[]
  qualityChecks: string[]
}

const cleanLine = (value: string) =>
  value
    .replace(/^[\s\d\-*?.)、：:]+/, '')
    .replace(/\s+/g, ' ')
    .trim()

const unique = <T>(items: T[]) => [...new Set(items)]

export const createExpertPlanTask = (
  role: string,
  task: string,
  focus: string,
  output = '',
  tools: ExpertToolScope[] = []
): ExpertPlanTask => ({
  id: createId(),
  role,
  task,
  focus,
  output:
    output.trim() ||
    '输出结构清晰、可直接交给总协调者整合的 Markdown 成果，覆盖本任务的全部要求。',
  tools: unique(tools),
})

const inferIntent = (topic: string): ExpertIntent => {
  const text = topic.toLowerCase()
  if (/出题|出卷|出.{0,8}题|道题|试卷|测验|练习题|习题|题库|知识点.*题|题目|quiz|exam|questions?\b|test paper/.test(text)) {
    return 'quiz'
  }
  if (/撰写|写作|写一?篇|文章|文案|博客|论文|演讲稿|邮件|书信|故事|剧本|essay|article|blog|copy|write/.test(text)) {
    return 'writing'
  }
  if (/是什么|为什么|怎么|如何|讲解|解释|答疑|问答|知识点|复习|总结|梳理|explain|what is|how to|why\b/.test(text)) {
    return 'qa'
  }
  if (/对比|比较|分析|评估|优缺点|差异|选型|compare|analy[sz]e|analysis|evaluate|versus|\bvs\b/.test(text)) {
    return 'analysis'
  }
  if (/研究|调研|综述|报告|论文综述|research|survey|report/.test(text)) {
    return 'research'
  }
  return 'general'
}

const defaultDeliverable = (kind: ExpertIntent, topic: string): string => {
  switch (kind) {
    case 'quiz':
      return `直接可用的题目成果：每道题包含题干、必要选项、标准答案、详细解析与难度/知识点标注；覆盖“${topic}”的核心知识点，难度梯度合理，答案与题目分开或清晰标注。若用户未指定题量，默认 8-12 题。`
    case 'writing':
      return `一篇可直接使用的完整文章/文稿：有合适标题、清晰结构、完整正文与结尾，符合“${topic}”中用户指定的体裁、受众、语气与篇幅；不要只给提纲或写作建议。`
    case 'qa':
      return `直接回答“${topic}”并讲清核心概念：先给结论，再分层解释关键原理、例子/易错点和必要来源；不要用空泛套话。`
    case 'analysis':
      return `针对“${topic}”给出结构化对比/分析：先给结论摘要，再用证据、维度对比、边界条件和可执行建议展开；区分事实、推断与不确定性。`
    case 'research':
      return `一份结构完整的研究报告：摘要/结论先行，覆盖背景、关键证据、争议与局限、实践建议；使用表格或列表提升可读性，并标注来源。`
    default:
      return `直接完成用户请求“${topic}”，交付一份完整、可直接使用的中文成果；严格遵守用户指定的格式、数量、受众与限制，信息不足时说明合理假设。`
  }
}

const fallbackFor = (topic: string): ExpertPlan => {
  const kind = inferIntent(topic)
  const needsWebSearch =
    kind === 'research' || kind === 'analysis' || /最新|新闻|实时|来源|引用|参考资料/.test(topic)
  const needsKnowledgeBase = /知识库|资料库|笔记|文档|教材|课件|附件|上传/.test(topic)
  const deliverable = defaultDeliverable(kind, topic)
  const create = (
    role: string,
    task: string,
    focus: string,
    output: string,
    tools: ExpertToolScope[] = []
  ) => createExpertPlanTask(role, task, focus, output, tools)

  let subagents: ExpertPlanTask[]
  switch (kind) {
    case 'quiz':
      subagents = [
        create('出题专家', `围绕“${topic}”设计覆盖核心知识点的题目、选项/题干与难度梯度`, '知识点覆盖、题干清晰、干扰项合理', '输出完整题目清单与答案要点', needsKnowledgeBase ? ['knowledge'] : []),
        create('答案与解析专家', `为“${topic}”相关题目核对答案并编写详细解析和易错点提示`, '答案准确、步骤清晰、指出易错原因', '输出逐题标准答案、解析与易错提示'),
        create('审题质检专家', `检查题目范围、难度、无歧义性与重复率，并提出修改`, '不超纲、无重复、答案唯一、难度平衡', '输出审题报告与逐题修订建议'),
      ]
      break
    case 'writing':
      subagents = [
        create('素材与事实核查专家', `为“${topic}”收集必要事实、例子、引用和背景，标注来源`, '真实准确、可引用、避免编造', '输出素材清单与来源链接', needsWebSearch ? ['web'] : needsKnowledgeBase ? ['knowledge'] : []),
        create('结构策划专家', `为“${topic}”确定目标读者、核心立意、文章结构、段落功能与开头结尾`, '结构完整、逻辑递进、贴合体裁', '输出标题候选、逐段大纲与写作要点'),
        create('撰稿专家', `根据结构大纲与素材写出“${topic}”的完整初稿`, '语言流畅、细节充分、符合受众与语气', '输出完整正文初稿'),
        create('风格审校专家', `审校“${topic}”初稿的结构、语言、事实一致性与可读性`, '删冗、纠错、统一语气、保留关键细节', '输出审校意见与可直接替换的修订段落'),
      ]
      break
    case 'qa':
      subagents = [
        create('知识梳理专家', `梳理“${topic}”的核心概念、前提与知识框架，定位可引用的可靠资料`, '概念准确、层次清楚、区分定义与例子', '输出知识要点与依据', needsKnowledgeBase ? ['knowledge'] : needsWebSearch ? ['web'] : []),
        create('答疑讲解专家', `面向目标读者直接回答“${topic}”，给出通俗解释、步骤或例子`, '先结论后解释、例子贴切、减少术语障碍', '输出可直接阅读的完整回答草稿'),
        create('例证与易错点专家', `补充“${topic}”的典型例子、类比、常见误区和延伸练习`, '例子准确、正反对比、覆盖常见误解', '输出例子、易错点与自查清单'),
      ]
      break
    case 'research':
      subagents = [
        create('领域综述专家', `围绕“${topic}”梳理核心概念、背景、主要流派与关键结论`, '定义、背景、现状与争议', '输出结构化综述笔记与来源', ['web']),
        create('证据与数据专家', `为“${topic}”检索并核对关键数据、研究、报告与案例证据`, '一二手来源、数据、时间线与引用', '输出带来源链接的证据清单与证据强度评估', ['web']),
        create('批判性审阅专家', `审视“${topic}”现有结论的局限、反例、风险与不同观点`, '反方证据、边界条件、不确定性与适用性', '输出批判性审阅意见与待核实问题'),
      ]
      break
    case 'analysis':
      subagents = [
        create('对比分析专家', `从核心维度拆解“${topic}”，建立对比框架并给出主要判断`, '维度清晰、结论有依据、避免只看单指标', '输出对比表、关键发现与结论草稿'),
        create('证据与边界专家', `为“${topic}”补充数据、案例、适用边界与反例`, '证据可追溯、形成条件明确、指出现有分歧', '输出证据清单与边界条件说明', needsWebSearch ? ['web'] : []),
        create('建议落地专家', `基于“${topic}”的分析结果给出分场景建议、风险与执行清单`, '建议具体、优先级清楚、成本与风险可见', '输出行动建议与检查清单'),
      ]
      break
    default:
      subagents = [
        create('方案设计专家', `拆解“${topic}”的目标、约束与完成标准，提出可执行方案`, '覆盖用户明确要求，标明假设与取舍', '输出方案要点与完整初稿'),
        create('质量审校专家', `检查“${topic}”方案的完整性、准确性、表达质量与遗漏项`, '逐条对照用户要求，找出事实与逻辑问题', '输出审校意见与具体修改建议'),
      ]
  }
  return {
    kind,
    summary: `按“${topic}”的实际目标动态安排子智能体与工具，由总协调者整合成最终成果。`,
    deliverable,
    audience: '',
    needsWebSearch,
    needsKnowledgeBase,
    needsImages: false,
    needsCitations: kind === 'research' || kind === 'analysis' || needsWebSearch,
    queries: needsWebSearch ? [topic] : [],
    subagents,
    qualityChecks: [
      '逐条回应用户的格式、数量、受众与限制',
      '区分事实、推断与假设，不编造来源',
      '完整整合所有可用子智能体成果，指出缺失信息',
    ],
  }
}

export const parseExpertPlan = (raw: string, topic: string): ExpertPlan => {
  const fallback = fallbackFor(topic)
  try {
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    if (start < 0 || end <= start) {
      return fallback
    }
    const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>
    const parseKind = (value: unknown): ExpertIntent => {
      if (typeof value !== 'string') {
        return fallback.kind
      }
      const normalized = value.toLowerCase()
      if (/(quiz|exam|question|出题|测验|试卷|练习|题目)/.test(normalized)) {
        return 'quiz'
      }
      if (/(writ|article|essay|blog|copy|写作|文章|文案|撰文)/.test(normalized)) {
        return 'writing'
      }
      if (/(qa|answer|explain|tutor|问答|答疑|讲解|知识)/.test(normalized)) {
        return 'qa'
      }
      if (/(analy|compare|review|分析|对比|评估)/.test(normalized)) {
        return 'analysis'
      }
      if (/(research|survey|研究|调研)/.test(normalized)) {
        return 'research'
      }
      return 'general'
    }
    const kind = parseKind(parsed.kind ?? parsed.intent)
    const fallbackPlan = fallback
    const readBoolean = (value: unknown, defaultValue: boolean) =>
      typeof value === 'boolean' ? value : defaultValue

    const queries = Array.isArray(parsed.queries)
      ? unique(
          parsed.queries
            .filter((item): item is string => typeof item === 'string')
            .map(cleanLine)
            .filter((item) => item.length >= 2 && item.length <= 160)
        ).slice(0, MAX_QUERIES)
      : []

    const rawSubagents = Array.isArray(parsed.subagents) ? parsed.subagents : []
    const subagents = rawSubagents
      .flatMap((item): ExpertPlanTask[] => {
        if (!item || typeof item !== 'object') {
          return []
        }
        const value = item as Record<string, unknown>
        const role = typeof value.role === 'string' ? value.role.trim().slice(0, 40) : ''
        const task = typeof value.task === 'string' ? value.task.trim().slice(0, 600) : ''
        if (!role || !task) {
          return []
        }
        const focus =
          typeof value.focus === 'string' && value.focus.trim()
            ? value.focus.trim().slice(0, 200)
            : '交付完整、准确、可整合的成果'
        const output =
          typeof value.output === 'string' && value.output.trim()
            ? value.output.trim().slice(0, 600)
            : ''
        const tools: ExpertToolScope[] = Array.isArray(value.tools)
          ? value.tools.flatMap((tool): ExpertToolScope[] => {
              if (typeof tool !== 'string') {
                return []
              }
              const normalized = tool.toLowerCase()
              if (/(web|search_url|web_search|read_url|联网|搜索|网页)/.test(normalized)) {
                return ['web']
              }
              if (/(knowledge|study|file|笔记|知识库|资料库|文件)/.test(normalized)) {
                return ['knowledge']
              }
              return []
            })
          : []
        return [createExpertPlanTask(role, task, focus, output, tools)]
      })
      .slice(0, MAX_SUBAGENTS)

    const needsWebSearchDefault =
      fallbackPlan.needsWebSearch || queries.length > 0
    const needsWebSearch = readBoolean(parsed.needsWebSearch, needsWebSearchDefault)
    const needsKnowledgeBase = readBoolean(parsed.needsKnowledgeBase, fallbackPlan.needsKnowledgeBase)
    const needsImages = readBoolean(parsed.needsImages, fallbackPlan.needsImages)
    const needsCitations = readBoolean(parsed.needsCitations, fallbackPlan.needsCitations)
    const qualityChecks = Array.isArray(parsed.qualityChecks)
      ? parsed.qualityChecks
          .filter((item): item is string => typeof item === 'string')
          .map(cleanLine)
          .filter((item) => item.length >= 2 && item.length <= 200)
          .slice(0, 8)
      : []
    const summary =
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 600)
        : fallbackPlan.summary
    const deliverable =
      typeof parsed.deliverable === 'string' && parsed.deliverable.trim()
        ? parsed.deliverable.trim().slice(0, 1200)
        : defaultDeliverable(kind, topic)
    const audience =
      typeof parsed.audience === 'string' && parsed.audience.trim()
        ? parsed.audience.trim().slice(0, 120)
        : ''
    return {
      kind,
      summary,
      deliverable,
      audience,
      needsWebSearch,
      needsKnowledgeBase,
      needsImages,
      needsCitations,
      queries:
        needsWebSearch
          ? queries.length > 0
            ? queries
            : [topic]
          : queries,
      subagents: subagents.length > 0 ? subagents : fallbackPlan.subagents,
      qualityChecks:
        qualityChecks.length > 0 ? qualityChecks : fallbackPlan.qualityChecks,
    }
  } catch {
    return fallback
  }
}

const STOP_TOKENS = new Set([
  '研究',
  '分析',
  '报告',
  '资料',
  '问题',
  '相关',
  '进行',
  '一个',
  '如何',
  '以及',
  '通过',
  '内容',
  '领域',
  '使用',
  '专家',
  '检索',
  '提供',
  '需要',
  '可以',
  '方法',
  '包括',
  '系统',
  '信息',
  '数据',
  '写作',
  '撰写',
  '任务',
  '用户',
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'into',
  'about',
])

/** 从任务与计划中提取中英文关键词，供相关技能召回使用。 */
export const extractRelevantTokens = (sourceText: string): string[] => {
  const lower = sourceText.toLowerCase()
  const tokens: string[] = []
  for (const match of lower.matchAll(/[a-z0-9][a-z0-9_-]{2,}/g)) {
    tokens.push(match[0])
  }
  for (const match of lower.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
    const run = match[0]
    if (run.length <= 6) {
      tokens.push(run)
    }
    for (let index = 0; index < run.length - 1; index += 1) {
      tokens.push(run.slice(index, index + 2))
    }
    if (run.length > 2) {
      for (let index = 0; index < run.length - 2; index += 1) {
        tokens.push(run.slice(index, index + 3))
      }
    }
  }
  return unique(tokens.filter((token) => !STOP_TOKENS.has(token))).slice(0, 120)
}

export const scoreSkillRelevance = (
  sourceText: string,
  skill: { name: string; description: string; instructions: string }
): number => {
  const haystack = `${skill.name} ${skill.description} ${skill.instructions.slice(0, 2500)}`.toLowerCase()
  const tokens = extractRelevantTokens(sourceText)
  let score = 0
  for (const token of tokens) {
    if (!haystack.includes(token)) {
      continue
    }
    // 长词/汉字三字词比通用双字词更有区分度。
    score += token.length >= 3 ? 2 : 1
  }
  return score
}
