import type { TranslationMessage } from '../../i18n/index.js'
import type { ApiErrorKind } from '../api/client.js'
import type { ContextUsage } from '../api/openai.js'
import type { AgentToolTraceEntry } from '../agent/agent.js'
import type { AgentFileChange } from '../agent/changes.js'
import type { AgentTodoItem } from '../agent/todo.js'
import type { GroupConfig } from './group.js'
import type { ThinkingLevel } from '../settings.js'
import type {
  ChatModel,
  MessageUsage,
  ServerToolBlock,
  StopDetails,
  StopReason,
  TextCitation,
} from '../api/types.js'

/**
 * 消息附件。id 是本地标识（IndexedDB files 表的主键，原件按它存储，所有引用同一 id 的消息共用一份），
 * 导入的附件沿用导出产物里的文件 ID；本地没有原件的附件只展示文件名，不进入请求。
 * serverId 是 Files API 返回的 file_id，导入的数据或尚未上传成功的文件为 null，发送前补传。
 */
export type FileAttachment = {
  id: string
  serverId: string | null
  /** 当前 serverId 对应的上传图片已确认符合长边限制。旧记录缺少此字段。 */
  imageSizeChecked?: boolean
  name: string
  size: number
  /** 附件类别；导入时沿用归档的 is_image，不由 MIME 识别结果决定。 */
  isImage: boolean
  /** 具体 MIME；导入时没有原件或无法识别的为空字符串，不影响图片身份。 */
  mimeType: string
}

/** 本地消息的分支关系；字段缺省时按线性消息列表处理。 */
type MessageBranch = {
  parentId?: string | null
  /** 当前选中的下一条消息；切换版本时保留每条分支原有的选择。 */
  selectedChildId?: string
}

export type UserMessage = MessageBranch & {
  id: string
  role: 'user'
  content: string
  files: FileAttachment[]
  createdAt: number
}

/** 思考块：thinking_delta 累积，签名随 signature_delta 到达；历史轮次的思考服务端会丢弃，不回传 */
export type ThinkingPart = {
  type: 'thinking'
  thinking: string
  signature?: string
  /** reasoning 为模型深度思考，tool 为 Agent 工具调用进度；旧记录缺省按 reasoning 处理。 */
  kind?: 'reasoning' | 'tool'
  /** content_block_start 的时间；没有事件时间的历史块缺省 */
  startedAt?: number
  /** content_block_stop（或回复结束）的时间 */
  endedAt?: number
  /** 仅有耗时、没有事件时间时保存秒数。 */
  elapsedSeconds?: number
}

/** 文本块：text_delta 累积，citations_delta 追加引用 */
export type TextPart = {
  type: 'text'
  text: string
  citations?: TextCitation[]
  /** 服务端提示文案，仅用于展示，不作为模型回答参与上下文或续写。 */
  isTemplate?: boolean
}

/** 服务端工具调用与结果块按协议原样保存；历史请求只回传 read_link 调用与结果 */
export type ReplyBlock = ThinkingPart | TextPart | ServerToolBlock

/**
 * pending：已发出请求，还没收到事件；streaming：正在接收；
 * done：收到 message_stop；stopped：用户停止或页面关闭；error：请求或流出错
 */
export type ReplyStatus = 'pending' | 'streaming' | 'done' | 'stopped' | 'error'

/** 专家模式自动生成并保存到工作区的可管理资料清单。 */
export type ExpertResources = {
  projectId?: string
  projectName?: string
  materialsDir?: string
  reportMarkdownPath?: string
  reportHtmlPath?: string
  sourcePaths: string[]
  subagentPaths: string[]
  skillNames: string[]
  loadedSkills: string[]
  warnings: string[]
}

export type ExpertResourcesDisposition = 'kept' | 'deleted'

export type AssistantMessage = MessageBranch & {
  id: string
  role: 'assistant'
  createdAt: number
  /** 未记录模型时为 null，续写使用当前默认模型。 */
  model: ChatModel | null
  /** 专家模式：主智能体编排子智能体后产出的研究步骤时间线。 */
  expertMode?: boolean
  /** 旧版深度研究标记，保留用于读取历史消息。 */
  deepResearch?: boolean
  researchSteps?: DeepResearchStep[]
  /** 专家模式保存的资料目录、报告与自动沉淀技能，供用户保留或删除。 */
  expertResources?: ExpertResources
  expertResourcesDisposition?: ExpertResourcesDisposition
  /** 本轮 search_study_notes 检索到的知识库来源，用于回复下方来源卡。 */
  knowledgeCitations?: KnowledgeCitation[]
  /** 群聊成员使用的模型预设 id；普通会话为空。 */
  modelId?: string
  /** 是否由语音通话发起；语音轮次使用更简短的口语系统提示词。 */
  voice?: boolean
  /** 请求时是否开启思考；旧记录可能只有这个布尔字段。 */
  thinking?: boolean
  /** 请求时的思考强度；旧记录缺省时按 boolean 兼容。 */
  thinkingLevel?: ThinkingLevel
  /** 请求时是否声明 deepseek_web_search；关闭时仍声明 deepseek_read_url */
  search?: boolean
  /** 本轮请求的系统信息快照；各回答版本独立保存，续写沿用。历史消息中缺省的快照保持为空。 */
  latestReminder?: string
  /** 是否允许作为续写前缀；仍需满足回复状态与内容限制。 */
  prefix: boolean
  /** 断网挂起或自动重连时的轻量状态提示；结束后清除，不进入持久分支判断。 */
  reconnectHint?: string
  /** Agent 是否保留了可恢复的工具检查点（中断后用于续写/继续按钮提示）。 */
  hasCheckpoint?: boolean
  status: ReplyStatus
  /** 可识别的内容块按接收顺序排列；续写产生的块追加在已有块之后 */
  blocks: ReplyBlock[]
  stopReason?: StopReason
  stopDetails?: StopDetails
  /** 最近一次请求的用量，续写后更新 */
  usage?: MessageUsage
  /** 本轮发送给模型前的上下文估算与压缩结果。 */
  contextUsage?: ContextUsage
  /**
   * Agent 工具调用记录（名称、参数、结果摘要）。只用于后续轮次的上下文，
   * 不重复展示在气泡里；每条结果已截断，避免会话体积失控。
   */
  agentTrace?: AgentToolTraceEntry[]
  /** 本轮 Agent 写入/删除的工作区文件，用于展示 diff 和撤销。 */
  fileChanges?: AgentFileChange[]
  /** 回答末尾风格偏好选项卡的确认记录；保存后卡片显示为已记住，不再重复保存。 */
  preferenceChoice?: {
    labels: string[]
    memoryTexts: string[]
    memoryIds: string[]
    savedAt: number
  }
  /** 群聊中这条回复的发言人。 */
  participantId?: string
  participantName?: string
  participantColor?: string
  /** 群聊原始用户问题与是否只让一位成员回复。 */
  groupQuestion?: string
  groupSingle?: boolean
  error?: {
    /** upload：发送前补传附件失败；context：上下文上限不足以容纳最小请求 */
    kind: ApiErrorKind | 'upload' | 'context'
    message: string
    status?: number
    localMessage?: TranslationMessage
    /** 仅 upload：重新上传是否可能成功（网络、限流、服务端繁忙）；过大、格式不支持为 false */
    retryable?: boolean
  }
}

export type DeepResearchStep = {
  id: string
  label: string
  detail?: string
  status: 'running' | 'done' | 'error'
  startedAt: number
  endedAt?: number
}

/** 知识库检索命中的片段：用于回复里的引用来源卡与点击预览。 */
export type KnowledgeCitation = {
  path: string
  title: string
  snippet: string
  score: number
}

export type Message = UserMessage | AssistantMessage

/** 项目/文件夹：把会话、工作区资料（如 reading/ 文章）组织在一起。 */
export type Project = {
  id: string
  name: string
  description: string
  /** 关联的工作区相对路径（文件或目录） */
  paths: string[]
  /** 项目挂载的手机文件夹授权 id（只读虚拟路径 phone-folders/<id>），项目内会话共享 */
  mountIds?: string[]
  createdAt: number
  updatedAt: number
}

/** 较早对话的滚动摘要；throughMessageId 之前的消息不再逐条发送。 */
export type ContextCompaction = {
  summary: string
  throughMessageId: string
  messageIds: string[]
  createdAt: number
  tokens: number
  sourceTokens: number
}

export type Session = {
  id: string
  title: string
  /** 自动标题可随对话内容更新；手动标题（重命名/分叉/群聊）不会被覆盖。 */
  titleSource?: 'auto' | 'manual'
  createdAt: number
  updatedAt: number
  /** 包含所有分支的消息，按创建顺序存储。 */
  messages: Message[]
  /** undefined 表示线性消息列表；null 表示空会话。 */
  rootMessageId?: string | null
  compaction?: ContextCompaction
  /** Agent 在长任务中维护的待办清单；用户也可以直接勾选。 */
  todos?: AgentTodoItem[]
  /** 用户选择“本会话自动允许”后，写入/生成不再逐次弹确认。 */
  autoApproveWrites?: boolean
  /** AI 角色群聊配置。 */
  group?: GroupConfig
  /** 所属项目/文件夹；缺省为未分组会话。 */
  projectId?: string
  /** 临时对话：只保留在当前页面内存，不落盘、不进历史与记忆。 */
  ephemeral?: boolean
}

/** 会话列表元数据；消息只在打开会话时加载。 */
export type SessionSummary = Pick<
  Session,
  'id' | 'title' | 'createdAt' | 'updatedAt' | 'group' | 'projectId'
>

/** 显式提取字段，避免将完整会话的消息带进列表。 */
export const toSessionSummary = (session: SessionSummary): SessionSummary => ({
  id: session.id,
  title: session.title,
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
  projectId: session.projectId,
  group: session.group
    ? {
        ...session.group,
        participants: session.group.participants.map((person) => ({ ...person })),
      }
    : undefined,
})
