import { completeText } from '../api/completeText.js'

export type TranslateMode = 'off' | 'zh' | 'en' | 'both'

export type PolishResult = {
  corrected: string
  translation: string
}

const POLISH_SYSTEM = `你是讲座转写校对员。输入是语音识别草稿和前文（已校对段落，供理解语境）。
任务：
1. 纠正：结合前文语境纠正同音字、近音词识别错误，补齐标点，去除口头禅和无意义重复。保持原意，不增删事实，不改写句式风格。数字、人名、地名、公式不确定时保留原样，不要猜。
2. 翻译：按目标语言翻译纠错后的文本。目标为 off 时 translation 输出空字符串；为 zh 时译成中文；为 en 时译成英文；为 both 时译成与原文不同的另一种语言。术语与人名保持一致。
只输出一个 JSON 对象，不要解释：{"corrected":"纠错后文本","translation":"译文"}`

/**
 * 对一段原始转写做上下文纠错（可选）与翻译（可选）。
 * 失败或输出不可解析时回退原文，绝不丢段落。
 */
export const polishSegment = async (args: {
  raw: string
  context: string
  glossary: string
  mode: TranslateMode
  signal: AbortSignal
}): Promise<PolishResult> => {
  const fallback: PolishResult = { corrected: args.raw, translation: '' }
  if (!args.raw.trim()) {
    return fallback
  }
  try {
    const user = JSON.stringify({
      前文: args.context.slice(-1500),
      术语表: args.glossary.trim() || '（无）',
      目标语言: args.mode,
      草稿: args.raw,
    })
    const raw = await completeText(POLISH_SYSTEM, user, args.signal)
    const jsonText = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim()
    const parsed = JSON.parse(jsonText) as { corrected?: unknown; translation?: unknown }
    return {
      corrected:
        typeof parsed.corrected === 'string' && parsed.corrected.trim()
          ? parsed.corrected.trim()
          : args.raw,
      translation: typeof parsed.translation === 'string' ? parsed.translation.trim() : '',
    }
  } catch {
    return fallback
  }
}

const SUMMARY_SYSTEM = `你是会议纪要整理员。根据给定的讲座/会议转写（已纠错）整理结构化纪要。
只输出 Markdown 正文，不要解释过程，不要编造转写中没有的信息。
使用这些标题：
## 主题
（一句话主题）
## 要点
（分条列出核心内容，每条一句话）
## 关键结论
## 待办与问题
（不确定的列为问题，不要当结论）`

/** 全文滚动纪要：输入已有纪要和新增段落文本，输出更新后的完整纪要。 */
export const summarizeMeeting = async (args: {
  existing: string
  transcript: string
  signal: AbortSignal
}): Promise<string> => {
  const user = [
    args.existing ? `此前纪要：\n${args.existing}` : '',
    `新增转写：\n${args.transcript.slice(-24_000)}`,
  ]
    .filter(Boolean)
    .join('\n\n')
  const raw = await completeText(SUMMARY_SYSTEM, user, args.signal)
  return raw
    .replace(/^```(?:markdown)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
    .slice(0, 8000)
}
