/**
 * 会话标题的本地维护规则。
 *
 * - 自动标题：由首句或每轮问答提炼，回答结束后可继续更新。
 * - 手动标题：用户在侧栏重命名、分叉、群聊等，永远不被自动逻辑覆盖。
 */

export type TitleSource = 'auto' | 'manual'

type TitleSession = {
  title: string
  titleSource?: TitleSource
  messages: { role: string; content?: unknown }[]
}

/** 短到没有主题意义的追问，用回答的首句代替。 */
const GENERIC_QUESTION =
  /^(继续|接着|再说|请继续|继续说|继续生成|好的?|嗯+|是的?|对|Ok|OK|okay|yes|yeah|sure|go on|more|again|repeat|thanks?|thank you|hello|hi|嗨|你好|谢谢|感谢)$/i

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}]/gu

/** 从 API 的 user content（纯文本或 text/file 块）中取出文本。 */
export const extractQuestionText = (content: unknown): string => {
  if (typeof content === 'string') {
    return content
  }
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (block && typeof block === 'object' && (block as { type?: unknown }).type === 'text') {
          const text = (block as { text?: unknown }).text
          return typeof text === 'string' ? text : ''
        }
        return ''
      })
      .join(' ')
  }
  return ''
}

/** 去掉 Markdown、文件块标记、链接和 emoji，避免标题出现乱码或代码片段。 */
export const cleanTitleText = (raw: string): string =>
  raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/---\s*文件：[^\n]*---/g, ' ')
    .replace(/^\s*(?:[-*+#>]|\d+[.、])\s*/gm, ' ')
    .replace(/[*_~|]/g, ' ')
    .replace(/@[^\s@]+/g, ' ')
    .replace(EMOJI, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const firstSentence = (text: string, limit: number): string => {
  // 中文逗号也作为切分点，标题更像一个完整话题而不是被截断的长句。
  const clause = text.match(/^[^，。！？!?,;\n]{4,}/)?.[0] ?? text
  let title = clause.slice(0, limit).trim()
  // 英文在 28 字处截断时尽量退到上一个单词边界。
  if (
    clause.length > limit &&
    /[A-Za-z0-9]$/.test(title) &&
    /[A-Za-z0-9]/.test(clause[limit] ?? '')
  ) {
    const boundary = title.lastIndexOf(' ')
    if (boundary >= 8) {
      title = title.slice(0, boundary).trim()
    }
  }
  return title
}

/**
 * 回答结束后根据这一轮问答提炼标题；优先用用户问题，泛泛的追问则用回答首句。
 * 返回 null 表示这一轮没有足够内容生成标题。
 */
export const deriveSessionTitle = (question: unknown, answer: string): string | null => {
  const answerText = cleanTitleText(answer)
  let questionText = cleanTitleText(extractQuestionText(question))
  if (!questionText || questionText.length < 2 || GENERIC_QUESTION.test(questionText)) {
    questionText = answerText
  }
  if (!questionText) {
    return null
  }
  return firstSentence(questionText, 28) || null
}

/** 只有自动标题才允许被内容更新；老数据按首句截断规则推断。 */
export const isAutoTitle = (session: TitleSession): boolean => {
  if (session.titleSource) {
    return session.titleSource === 'auto'
  }
  if (!session.title) {
    return true
  }
  const firstUser = session.messages.find((message) => message.role === 'user')
  const firstText = firstUser ? cleanTitleText(extractQuestionText(firstUser.content)) : ''
  return Boolean(firstText && firstText.startsWith(session.title.trim()))
}
