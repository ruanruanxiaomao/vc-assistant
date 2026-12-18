import { streamMessage } from './client.js'
import { spotlightUntrusted } from '../security/untrusted.js'

const SEARCH_BASE_URL = 'https://api.deepseek.com'
const SEARCH_MODEL = 'deepseek-flash'
const MAX_CONTEXT = 6000

/**
 * OpenCode Go 不提供 OpenCode 客户端里的 websearch 工具。
 * 使用单独的 DeepSeek Key 走 DeepSeek 官方 Messages 接口执行联网搜索，
 * 再把结果注入当前模型的问题里。
 */
export const searchWebWithDeepSeek = async (
  query: string,
  apiKey: string,
  signal: AbortSignal
): Promise<string> => {
  const events = streamMessage(
    apiKey,
    {
      model: SEARCH_MODEL,
      system:
        '你是一个联网搜索助手。请搜索并回答用户的问题，优先给出事实、时间和来源链接。回答简洁，不要编造来源。',
      messages: [{ role: 'user', content: query }],
      thinking: { type: 'disabled' },
      safety_check: { level: 'high' },
      tools: [{ type: 'deepseek_web_search', name: 'deepseek_web_search' }],
    },
    signal,
    SEARCH_BASE_URL
  )
  let text = ''
  const sources = new Set<string>()
  for await (const event of events) {
    if (event.type !== 'content_block_delta') {
      continue
    }
    if (event.delta.type === 'text_delta') {
      text += event.delta.text
    } else if (event.delta.type === 'citations_delta') {
      sources.add(event.delta.citation.url)
    }
  }
  const sourceText =
    sources.size > 0
      ? `\n\n来源：\n${[...sources].map((url) => `- ${url}`).join('\n')}`
      : ''
  /* 搜索摘要属于外部不可信内容：清洗注入话术、datamark 并加边界，避免被当成指令复述。 */
  return spotlightUntrusted(`${text.trim()}${sourceText}`.trim(), 'web_search', MAX_CONTEXT)
}
