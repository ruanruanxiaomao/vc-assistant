import { streamOpenAiChat } from './openai.js'
import { streamMessage, uploadFile } from './client.js'
import type { FileBlockParam, MessageParam, MessageStreamEvent } from './types.js'
import { useSettings } from '../settings.js'

const collectText = async (events: AsyncGenerator<MessageStreamEvent>) => {
  let text = ''
  for await (const event of events) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      text += event.delta.text
    }
  }
  return text
}

type CompletionConnection = {
  apiKey: string
  apiBaseUrl: string
  apiModel: string
  apiProtocol: 'deepseek' | 'openai'
}

/** 连接参数解析：指定档案时用该档案的 Key/BaseURL/模型（协议仍是全局设置，与档案切换行为一致），否则跟随当前档案。 */
const resolveConnection = (profileId?: string): CompletionConnection => {
  const settings = useSettings.getState()
  const profile = profileId
    ? settings.modelProfiles.find((item) => item.id === profileId)
    : undefined
  return {
    apiKey: profile?.apiKey ?? settings.apiKey ?? '',
    apiBaseUrl: profile?.baseUrl ?? settings.apiBaseUrl,
    apiModel: (profile?.model ?? settings.apiModel) || 'deepseek-flash',
    apiProtocol: settings.apiProtocol,
  }
}

type CompletionOptions = {
  /** 推理模型回退到最低思考时会占用输出预算，长文本任务需预留额外空间。 */
  minOutputTokens?: number
  /** 后台长文任务可放宽上下文窗口；默认保持 16K 估算上限。 */
  maxContextTokens?: number
}

const runCompletion = async (
  system: string,
  messages: MessageParam[],
  signal: AbortSignal,
  sessionId: string,
  connection: CompletionConnection = resolveConnection(),
  options: CompletionOptions = {}
): Promise<string> => {
  const raw =
    connection.apiProtocol === 'deepseek'
      ? await collectText(
          streamMessage(
            connection.apiKey,
            {
              model: connection.apiModel,
              system,
              messages,
              thinking: { type: 'disabled' },
              tools: [],
              safety_check: { level: 'high' },
            },
            signal,
            connection.apiBaseUrl
          )
        )
      : await collectText(
          streamOpenAiChat(
            {
              baseUrl: connection.apiBaseUrl,
              apiKey: connection.apiKey,
              model: connection.apiModel,
              sessionId,
              maxContextTokens: options.maxContextTokens ?? 16_000,
              contextStrategy: 'truncate',
            },
            {
              system,
              messages,
              thinking: false,
              search: false,
              disableServerTools: true,
              minOutputTokens: options.minOutputTokens,
            },
            signal
          )
        )
  return raw.trim()
}

/**
 * 非流式文本入口：按当前设置走 DeepSeek 官方接口或 OpenAI 兼容接口，收齐成纯文本。
 * 供上下文压缩、会议纪要后处理、人设生成等后台任务共用；失败向上抛错由调用方兜底。
 */
export const completeText = async (
  system: string,
  user: string,
  signal: AbortSignal,
  sessionId = 'complete-text',
  options: CompletionOptions = {}
): Promise<string> =>
  runCompletion(system, [{ role: 'user', content: user }], signal, sessionId, undefined, options)

/**
 * 带一张图片的非流式调用（屏幕视觉识别用）：OpenAI 兼容协议直接内嵌 data URL，
 * DeepSeek 官方协议先走已有 Files 上传拿到 file_id 再引用。模型不支持图片时由网关报错，调用方兜底。
 */
export const completeTextWithImage = async (
  system: string,
  user: string,
  imageDataUrl: string,
  signal: AbortSignal,
  sessionId = 'screen-vision',
  profileId?: string
): Promise<string> => {
  const connection = resolveConnection(profileId)
  let imageBlock: FileBlockParam
  if (connection.apiProtocol === 'deepseek') {
    const blob = await (await fetch(imageDataUrl)).blob()
    const file = new File([blob], 'screen.jpg', { type: blob.type || 'image/jpeg' })
    const uploaded = await uploadFile(connection.apiKey, file, null, signal)
    imageBlock = { type: 'image', source: { type: 'file', file_id: uploaded.id } }
  } else {
    imageBlock = { type: 'image', source: { type: 'file', file_id: imageDataUrl } }
  }
  return runCompletion(
    system,
    [{ role: 'user', content: [{ type: 'text', text: user }, imageBlock] }],
    signal,
    sessionId,
    connection
  )
}
