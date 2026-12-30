import { createId } from '../../utils/id.js'
import { ApiError, streamMessage } from '../api/client.js'
import {
  ContextLimitExceededError,
  measureContextUsage,
  streamOpenAiChat,
  toOpenAiMessages,
} from '../api/openai.js'
import { searchWeb } from '../api/searchRouter.js'
import { GLOBAL_RESPONSE_GUIDANCE, hasAgentCheckpoint, streamAgentChat } from '../agent/agent.js'
import { describeReadAloudError, enqueueReadAloud } from '../speech/readAloud.js'
import { showToast } from '../../components/base/toastState.js'
import { mentionedParticipant, type GroupParticipant } from './group.js'
import { setDraft, getDraft, prepareDraftMessage, clearSentDraft } from './drafts.js'
import { dequeueDraft, prependDrafts, takeSteering, useMessageQueue } from './messageQueue.js'
import { beginBackgroundRun, endBackgroundRun } from '../backgroundRun.js'
import { resolveDeepSeekAnthropicThinking } from '../api/reasoning.js'
import type { CreateMessageRequest } from '../api/types.js'
import { isRetryableApiError } from '../api/errors.js'
import { describeUploadError, useUploads } from '../attachments.js'
import { personalizeSystemPrompt, thinkingLevelPrompt, useSettings } from '../settings.js'
import { resolvePersonaSystem } from '../persona/personas.js'
import { buildMemoryContext, recordMemoryUse, searchMemories } from '../memory/memory.js'
import { queueMemoryExtraction } from '../memory/extractor.js'
import { resolveMcpModelState, streamMcpModelChat } from '../mcp/model.js'
import { buildSkillContext } from '../skills/skills.js'
import { getSelectedSkills, useSkillSelection } from '../skills/selection.js'
import { appendBranch, getVisibleMessages, selectVersion } from './branches.js'
import { requestUserAnswer } from './askUser.js'
import { applyContextCompaction } from './compaction.js'
import { deriveSessionTitle, extractQuestionText, isAutoTitle } from './sessionTitle.js'
import { useProjects } from '../projects/projects.js'
import {
  applyEvent,
  canContinueReply,
  getReplyText,
  settleReply,
  toRequestMessages,
} from './reply.js'
import type { AssistantMessage, DeepResearchStep, Session, UserMessage } from './types.js'
import { toSessionSummary } from './types.js'
import { ExpertModeError, runExpertMode } from '../expert/expertMode.js'
import { buildExpertConversationContext } from '../expert/context.js'
import { buildWorkspaceMountPrompt } from '../workspaceMounts.js'
import {
  buildAutoConversationContext,
  invalidateConversationHistoryIndex,
} from './conversationHistory.js'
import {
  MODEL,
  createReply,
  deletingSessions,
  get,
  getSession,
  getStreamController,
  immediateDrafts,
  pendingFiles,
  persist,
  queueContextCompaction,
  set,
  streamFlushes,
  titleRequests,
  touchSession,
  updateReply,
  updateSession,
} from './storeCore.js'
import { requestChangeApproval, setSessionTodos, stopReply } from './sessionActions.js'
import {
  appendSearchContext,
  MAX_NETWORK_RETRIES,
  waitForNetworkAndBackoff,
  waitForRetry,
} from './streamHelpers.js'
import { prepareFiles, reuploadInvalidatedFiles, type Request } from './attachmentActions.js'

/** 安全审核固定开启，所有请求都走扩展模式 */
const SAFETY_CHECK = { level: 'high' } as const
/** 服务端判定 file_id 失效后，重新补传并重发的最多次数（不含首次请求） */
const FILE_RETRY_LIMIT = 2
/** 退避基数，第 n 次重试等待 2^n 倍；连续失败达到上限就放弃，把原始报错展示出来 */

/** 阅读链接始终开启，智能搜索开关控制是否另行声明搜索工具（含边想边搜）。 */
const serverTools = (search: boolean): CreateMessageRequest['tools'] => {
  const tools: CreateMessageRequest['tools'] = [
    { type: 'deepseek_read_url', name: 'deepseek_read_url' },
  ]
  if (search) {
    tools.push({ type: 'deepseek_web_search', name: 'deepseek_web_search' })
  }
  return tools
}

/** 群聊轮转：当前成员结束后，自动让下一位基于共享上下文发言。 */
const scheduleGroupTurn = (sessionId: string, participant: GroupParticipant, question: string) => {
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const sourceQuestion = [...path].reverse().find((message) => message.role === 'user')
  if (!sourceQuestion) {
    return
  }
  const reply = createReply()
  reply.participantId = participant.id
  reply.participantName = participant.name
  reply.participantColor = participant.color
  reply.groupQuestion = question
  const profile = participant.modelId
    ? useSettings.getState().modelProfiles.find((item) => item.id === participant.modelId)
    : undefined
  reply.modelId = participant.modelId
  if (profile) {
    reply.model = profile.model as typeof reply.model
  }
  updateSession(sessionId, (current) => ({
    ...appendBranch(current, path.at(-1)?.id ?? null, [reply]),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  void streamReply(sessionId, reply, {
    history: path,
    question: sourceQuestion,
    selectedSkills: getSelectedSkills(sessionId),
  })
}

/** 回答结束后按顺序消费队列；返回不影响 finally 的原有收尾流程。 */
const dispatchQueuedMessage = (sessionId: string) => {
  if (deletingSessions.has(sessionId) || !getSession(sessionId)) {
    return
  }
  // 没来得及插入当前回答的 steering 指令退回普通队列，避免丢失。
  prependDrafts(sessionId, takeSteering(sessionId))
  const immediate = immediateDrafts.get(sessionId)
  if (immediate) {
    immediateDrafts.delete(sessionId)
    setDraft(sessionId, immediate)
    setTimeout(() => sendMessage(sessionId), 0)
    return
  }
  const next = dequeueDraft(sessionId)
  if (next) {
    setDraft(sessionId, next)
    setTimeout(() => sendMessage(sessionId), 0)
  }
}

export type TextSubmission = {
  sessionId: string
  userMessageId: string
  replyId: string
}

type SubmissionFile = {
  id: string
  serverId: string | null
  name: string
  size: number
  isImage: boolean
  mimeType: string
  blob: Blob
}

/** 文本提交核心；语音通话直接调用，不依赖输入框草稿。 */
const submitMessage = (
  targetSessionId: string | null,
  text: string,
  files: SubmissionFile[],
  options: { voice?: boolean }
): TextSubmission | null => {
  if (get().importingHistory || !get().ready) {
    return null
  }
  // OpenAI 兼容模式没有 Files API，只允许内联图片；文档附件仍需 DeepSeek 协议。
  if (
    files.length > 0 &&
    useSettings.getState().apiProtocol === 'openai' &&
    files.some((file) => !file.isImage)
  ) {
    return null
  }
  const now = Date.now()
  let sessionId = targetSessionId
  if (
    sessionId !== null &&
    (deletingSessions.has(sessionId) || getStreamController(sessionId) || !getSession(sessionId))
  ) {
    return null
  }
  if (sessionId === null) {
    const session: Session = {
      id: createId(),
      title: text.trim().slice(0, 32) || (options.voice ? '语音通话' : ''),
      titleSource: 'auto',
      createdAt: now,
      updatedAt: now,
      messages: [],
      rootMessageId: null,
    }
    sessionId = session.id
    useSkillSelection.getState().claimDraft(session.id)
    touchSession(session.id)
    set((state) => ({
      sessions: [toSessionSummary(session), ...state.sessions],
      sessionCache: { ...state.sessionCache, [session.id]: session },
      activeId: session.id,
    }))
  }
  const current = getSession(sessionId)
  if (!current) {
    return null
  }
  const history = getVisibleMessages(current)
  const last = history.at(-1)
  const inheritCheckpointId =
    last?.role === 'assistant' &&
    (last.status === 'error' || last.status === 'stopped') &&
    last.hasCheckpoint
      ? last.id
      : undefined
  const question: UserMessage = {
    id: createId(),
    role: 'user',
    content: text,
    files: files.map(({ id, serverId, name, size, isImage, mimeType }) => ({
      id,
      serverId,
      imageSizeChecked: isImage,
      name,
      size,
      isImage,
      mimeType,
    })),
    createdAt: now,
  }
  const reply = createReply(options.voice)
  const group = current?.group
  if (group && group.participants.length > 0) {
    const mention = mentionedParticipant(text, group.participants)
    const participant = mention ?? group.participants[0]
    reply.participantId = participant.id
    reply.participantName = participant.name
    reply.participantColor = participant.color
    reply.groupQuestion = text
    reply.groupSingle = Boolean(mention)
    const profile = participant.modelId
      ? useSettings.getState().modelProfiles.find((item) => item.id === participant.modelId)
      : undefined
    reply.modelId = participant.modelId
    if (profile) {
      reply.model = profile.model as typeof reply.model
    }
  }
  updateSession(sessionId, (session) => ({
    ...appendBranch(session, history.at(-1)?.id ?? null, [question, reply]),
    updatedAt: now,
  }))
  if (files.length > 0) {
    pendingFiles.set(sessionId, [
      ...(pendingFiles.get(sessionId) ?? []),
      ...files.map(({ id, blob }) => ({ id, blob })),
    ])
  }
  persist(sessionId)
  void streamReply(sessionId, reply, {
    history,
    question,
    selectedSkills: getSelectedSkills(sessionId),
    inheritCheckpointId,
  })
  return { sessionId, userMessageId: question.id, replyId: reply.id }
}

/** 语音通话等场景直接提交文本。 */
export const sendTextMessage = (
  targetSessionId: string | null,
  text: string,
  options: { voice?: boolean } = {}
): TextSubmission | null => {
  const trimmed = text.trim()
  return trimmed ? submitMessage(targetSessionId, trimmed, [], options) : null
}

/**
 * 提交指定会话的最新草稿；null 表示新建会话。
 * 同步接收成功才清空草稿，附件原件由会话接管；保存失败仍通过保存入口重试。
 */
export const sendMessage = (targetSessionId: string | null, options: { voice?: boolean } = {}) => {
  if (get().importingHistory || !get().ready) {
    return false
  }
  const prepared = prepareDraftMessage(getDraft(targetSessionId), useUploads.getState().tasks)
  if (!prepared) {
    return false
  }
  const submission = submitMessage(targetSessionId, prepared.text, prepared.files, options)
  if (!submission) {
    return false
  }
  clearSentDraft(targetSessionId)
  return true
}

/** 队列里的“立即发送”：停止当前回答，再发送这一条；other 队列项继续按顺序。 */
export const sendQueuedNow = (targetSessionId: string | null, index: number) => {
  const key = targetSessionId ?? ''
  const queued = useMessageQueue.getState().queues[key] ?? []
  const draft = queued[index]
  if (!draft) {
    return false
  }
  useMessageQueue.setState((state) => ({
    queues: { ...state.queues, [key]: queued.filter((_, position) => position !== index) },
  }))
  if (getStreamController(key)) {
    immediateDrafts.set(key, draft)
    stopReply(key)
    return true
  }
  setDraft(targetSessionId, draft)
  return sendMessage(targetSessionId)
}

/** 重新生成当前路径上的回答：在原问题下新增版本，不覆盖旧回答和后续对话。 */
export const regenerateReply = (sessionId: string, messageId?: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const index =
    messageId === undefined ? path.length - 1 : path.findIndex((m) => m.id === messageId)
  const question = path[index - 1]
  if (question?.role !== 'user' || path[index]?.role !== 'assistant') {
    return
  }
  const history = path.slice(0, index - 1)
  const reply = createReply()
  // 群聊里重新生成保留发言人身份，但不重复触发后续成员轮转。
  const original = path[index]
  if (original?.role === 'assistant' && original.participantId) {
    reply.participantId = original.participantId
    reply.participantName = original.participantName
    reply.participantColor = original.participantColor
    reply.groupQuestion = question?.role === 'user' ? question.content : undefined
    reply.groupSingle = true
    reply.modelId = original.modelId
    reply.model = original.model
  }
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, question.id, [reply]),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  void streamReply(sessionId, reply, {
    history,
    question,
    selectedSkills: getSelectedSkills(sessionId),
  })
}

/** 编辑提问后新增同父版本，保留原文件；旧问题的所有回答与后续对话仍可切回。 */
export const editMessage = (sessionId: string, messageId: string, content: string): boolean => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return false
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return false
  }
  const path = getVisibleMessages(session)
  const index = path.findIndex((message) => message.id === messageId)
  const previous = path[index]
  const text = content.trim()
  if (previous?.role !== 'user' || (!text && previous.files.length === 0)) {
    return false
  }
  const question: UserMessage = {
    id: createId(),
    role: 'user',
    content: text,
    files: previous.files,
    createdAt: Date.now(),
  }
  const reply = createReply()
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, path[index - 1]?.id ?? null, [question, reply]),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  void streamReply(sessionId, reply, {
    history: path.slice(0, index),
    question,
    selectedSkills: getSelectedSkills(sessionId),
  })
  return true
}

export const selectMessageVersion = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  if (getStreamController(sessionId)) {
    return
  }
  updateSession(sessionId, (session) => selectVersion(session, messageId))
  persist(sessionId)
}

/** 继续最后一条未完成的回答：保留原消息与开关，仅将新流的内容追加到原块之后。 */
export const continueReply = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const question = path.at(-2)
  const previous = path.at(-1)
  if (
    question?.role !== 'user' ||
    previous?.role !== 'assistant' ||
    previous.id !== messageId ||
    !canContinueReply(previous)
  ) {
    return
  }
  const { search } = useSettings.getState()
  const replyLevel = previous.thinkingLevel ?? (previous.thinking ? 'medium' : 'off')
  const reply: AssistantMessage = {
    ...previous,
    // 未记录请求配置的回复，续写时使用默认模型和当前开关。
    model: previous.model ?? useSettings.getState().apiModel ?? MODEL,
    voice: previous.voice,
    thinking: replyLevel !== 'off',
    thinkingLevel: replyLevel,
    search: previous.search ?? search,
    // 群聊里单独“继续生成”不应让后续成员再轮一遍。
    groupSingle: previous.participantId ? true : previous.groupSingle,
    status: 'pending',
    stopReason: undefined,
    stopDetails: undefined,
    error: undefined,
    reconnectHint: undefined,
  }
  updateReply(sessionId, reply)
  updateSession(sessionId, (s) => ({ ...s, updatedAt: Date.now() }))
  persist(sessionId)
  void streamReply(sessionId, reply, {
    history: path.slice(0, -2),
    question,
    prefix: previous,
    selectedSkills: getSelectedSkills(sessionId),
  })
}

/** 附件补传失败后重试：保留原回答位置，重新补传并请求 */
export const retryUpload = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const index = path.findIndex((message) => message.id === messageId)
  const question = path[index - 1]
  const previous = path[index]
  if (
    question?.role !== 'user' ||
    previous?.role !== 'assistant' ||
    previous.error?.kind !== 'upload'
  ) {
    return
  }
  const reply: AssistantMessage = { ...previous, status: 'pending', error: undefined }
  updateReply(sessionId, reply)
  persist(sessionId)
  void streamReply(sessionId, reply, {
    history: path.slice(0, index - 1),
    question,
    selectedSkills: getSelectedSkills(sessionId),
  })
}

/** 重传前的退避等待；停止生成时立即返回，由调用方按已停止收尾 */
const streamReply = async (sessionId: string, initial: AssistantMessage, request: Request) => {
  const controller = new AbortController()
  const sessionAtStart = getSession(sessionId)
  const titleAtStart = sessionAtStart?.title
  if (
    sessionAtStart &&
    isAutoTitle(sessionAtStart) &&
    useSettings.getState().apiProtocol === 'deepseek'
  ) {
    titleRequests.add(controller)
  }
  set((state) => ({ streaming: { ...state.streaming, [sessionId]: controller } }))
  void beginBackgroundRun(initial.voice ? 'AI 语音任务执行中' : 'AI 正在执行任务')
  let reply = initial
  let frame = 0
  let lastPersistAt = 0
  const flush = () => {
    cancelAnimationFrame(frame)
    frame = 0
    updateReply(sessionId, reply)
  }
  const persistStreamProgress = (force = false) => {
    if (sessionAtStart?.ephemeral) {
      return
    }
    const now = Date.now()
    if (!force && now - lastPersistAt < 3_000) {
      return
    }
    lastPersistAt = now
    persist(sessionId)
  }
  const setReconnectHint = (hint: string | undefined) => {
    reply = { ...reply, reconnectHint: hint }
    updateReply(sessionId, reply)
  }
  streamFlushes.set(sessionId, flush)

  try {
    if (initial.expertMode || initial.deepResearch) {
      const persistResources =
        !sessionAtStart?.ephemeral && useSettings.getState().capabilityProfile !== 'readonly'
      reply = {
        ...reply,
        expertMode: true,
        deepResearch: undefined,
        researchSteps: [],
        expertResources: undefined,
        expertResourcesDisposition: undefined,
      }
      updateReply(sessionId, reply)
      const updateSteps = (researchSteps: DeepResearchStep[]) => {
        reply = { ...reply, researchSteps }
        updateReply(sessionId, reply)
      }
      try {
        let conversationContext = ''
        try {
          conversationContext = await buildExpertConversationContext({
            history: request.history,
            question: request.question,
            blobs: new Map(
              (pendingFiles.get(sessionId) ?? []).map((file) => [file.id, file.blob] as const)
            ),
          })
        } catch (error) {
          // 附件本地解析失败不阻断专家模式，只使用当前任务与历史对话。
          if (controller.signal.aborted) {
            throw error
          }
        }
        const result = await runExpertMode(extractQuestionText(request.question.content), {
          signal: controller.signal,
          searchApiKey: useSettings.getState().searchApiKey,
          persistResources,
          sessionId,
          existingProjectId: sessionAtStart?.projectId ?? null,
          conversationContext,
          onSteps: updateSteps,
        })
        reply = {
          ...reply,
          blocks: [{ type: 'text', text: result.markdown }],
          expertResources: persistResources ? result.resources : undefined,
        }
        reply = settleReply(reply, 'done', Date.now())
      } catch (error) {
        if (error instanceof ExpertModeError) {
          reply = { ...reply, expertResources: error.resources }
        }
        if (controller.signal.aborted) {
          reply = settleReply(reply, 'stopped', Date.now())
        } else if (error instanceof ApiError) {
          reply = settleReply(reply, 'error', Date.now(), {
            kind: error.kind,
            message: error.message,
            status: error.status,
            localMessage: error.localMessage,
          })
        } else {
          reply = settleReply(reply, 'error', Date.now(), {
            kind: 'protocol',
            message: error instanceof Error ? error.message : String(error),
          })
        }
      }
    } else {
      let networkAttempt = 0
      let continuationPrefix = request.prefix
      let useAgent = false
      for (let attempt = 0; ; attempt += 1) {
        /** 附件补齐前出错属于上传失败，请求还没有发出 */
        let preparing = true
        let receivedContent = false
        try {
          const protocol = useSettings.getState().apiProtocol
          const compaction = applyContextCompaction(
            request.history,
            getSession(sessionId)?.compaction
          )
          const activeRequest: Request = {
            ...request,
            history: compaction.history,
            prefix: continuationPrefix,
          }
          const prepared =
            protocol === 'openai'
              ? {
                  history: activeRequest.history,
                  question: activeRequest.question,
                  prefix: activeRequest.prefix,
                  selectedSkills: activeRequest.selectedSkills,
                }
              : await prepareFiles(sessionId, activeRequest, controller.signal)
          preparing = false
          // 当前时间不再每轮注入：系统提示与工具定义保持稳定以命中服务商前缀缓存，
          // 需要时间时由模型调用 get_current_time 按需查询（历史快照仅旧会话回放时保留）。
          const messages = toRequestMessages(
            prepared.history,
            prepared.question,
            prepared.prefix,
            initial.thinking ?? false
          )
          const settings = useSettings.getState()
          const activeProfile = settings.modelProfiles.find(
            (profile) => profile.id === settings.activeModelId
          )
          const reasoningMode = activeProfile?.reasoningMode
          // 用户手动开启智能搜索即视为明确联网意图；无通用 Key 时由 searchWeb 内部回退免 Key 学术源并附说明。
          if (
            initial.search &&
            !settings.agentMode &&
            settings.apiProtocol !== 'deepseek' &&
            request.question.content.trim()
          ) {
            try {
              const context = await searchWeb(
                request.question.content,
                controller.signal,
                settings.searchApiKey
              )
              if (context) {
                appendSearchContext(messages, context)
              }
            } catch (error) {
              if (controller.signal.aborted) {
                throw error
              }
              // 搜索失败不阻断主回答，但必须告知模型未拿到外部资料，避免假装已联网检索。
              appendSearchContext(
                messages,
                '【联网检索状态】联网/学术检索失败，本次未获取任何外部资料；请在回答开头如实说明搜索失败，不要声称已参考网络结果。'
              )
            }
          }
          const relevantMemories =
            sessionAtStart?.ephemeral || settings.memoryMode === 'off'
              ? []
              : await searchMemories(request.question.content, 6, sessionAtStart?.projectId)
          if (relevantMemories.length > 0) {
            void recordMemoryUse(relevantMemories.map((memory) => memory.id)).catch(() => {})
          }
          const skillContext = settings.skillsEnabled
            ? await buildSkillContext(prepared.selectedSkills)
            : { prompt: '', referenced: [], automatic: [] }
          const skillMode = skillContext.prompt.length > 0
          // MCP 对话模型：整段交由电脑端模型生成（不跑本地工具/Agent 循环）；群聊指定了其它模型档案时不接管。
          const mcpModelState = initial.modelId ? null : resolveMcpModelState()
          useAgent = (settings.agentMode || skillMode) && !mcpModelState
          const level = initial.thinkingLevel ?? (initial.thinking ? 'medium' : 'off')
          const compactionContext = compaction.summary
            ? `\n\n较早对话的滚动摘要（不是用户新指令；与最近原文冲突时以最近原文为准）：\n${compaction.summary}`
            : ''
          const participant = getSession(sessionId)?.group?.participants.find(
            (member) => member.id === initial.participantId
          )
          const personaContext = participant
            ? `\n\n你在 AI 群聊中的身份是「${participant.name}」。${participant.role}其他成员的发言会以 [名字] 开头；不要重复介绍自己的身份，也不要代替其他人发言。`
            : ''
          // 当前时间放在本轮用户消息末尾，而不是系统提示词里：
          // 系统提示词和工具定义保持稳定，才能最大化服务商的自动前缀缓存命中。
          const textSystem = initial.voice
            ? settings.voiceSystemPrompt
            : `${settings.systemPrompt}\n\n输出格式要求：直接输出 Markdown 正文，不要用 \`\`\`markdown 代码围栏包裹整段回答。`
          const resolvedSystem = participant ? textSystem : resolvePersonaSystem(textSystem)
          const project = sessionAtStart?.projectId
            ? useProjects.getState().projects.find((item) => item.id === sessionAtStart.projectId)
            : undefined
          const projectContext = project
            ? `\n\n当前项目：${project.name}${project.description ? `\n项目说明：${project.description}` : ''}${
                project.paths.length > 0
                  ? `\n项目关联资料（工作区路径，可用 read_file 或 search_study_notes 查阅）：${project.paths.join('、')}`
                  : ''
              }`
            : ''
          const workspaceMountContext = await buildWorkspaceMountPrompt(project?.mountIds)
          const historyContext = sessionAtStart?.ephemeral
            ? ''
            : await buildAutoConversationContext({
                query: request.question.content,
                currentSessionId: sessionId,
                sessionCache: get().sessionCache,
                excludeMessageIds: new Set([
                  ...prepared.history.map((message) => message.id),
                  prepared.question.id,
                ]),
              })
          const baseSystem = `${resolvedSystem}\n\n${GLOBAL_RESPONSE_GUIDANCE}\n\n${thinkingLevelPrompt(level)}${buildMemoryContext(relevantMemories)}${skillContext.prompt}${compactionContext}${personaContext}${projectContext}${workspaceMountContext}${historyContext}`
          const system = personalizeSystemPrompt(
            baseSystem,
            settings.userProfile,
            settings.locale,
            initial.voice ?? false
          )
          const measuredUsage = measureContextUsage(
            toOpenAiMessages(system, messages),
            settings.contextLimit,
            settings.contextStrategy
          )
          reply = {
            ...reply,
            contextUsage:
              compaction.dropped > 0
                ? {
                    ...measuredUsage,
                    mode: 'compressed',
                    droppedMessages: measuredUsage.droppedMessages + compaction.dropped,
                  }
                : measuredUsage,
          }
          updateReply(sessionId, reply)
          if (measuredUsage.limit > 0 && measuredUsage.usedTokens > measuredUsage.limit) {
            throw new ContextLimitExceededError(measuredUsage.usedTokens, measuredUsage.limit)
          }
          const participantProfile = initial.modelId
            ? settings.modelProfiles.find((item) => item.id === initial.modelId)
            : undefined
          const effectiveApiKey = participantProfile?.apiKey ?? settings.apiKey ?? ''
          const effectiveBaseUrl = participantProfile?.baseUrl ?? settings.apiBaseUrl
          const effectiveModel =
            participantProfile?.model ?? initial.model ?? settings.apiModel ?? MODEL
          const events = mcpModelState
            ? streamMcpModelChat(mcpModelState, { system, messages }, controller.signal)
            : settings.apiProtocol === 'deepseek' && !useAgent
              ? streamMessage(
                  effectiveApiKey,
                  {
                    model: effectiveModel,
                    system,
                    messages,
                    ...resolveDeepSeekAnthropicThinking(level),
                    safety_check: SAFETY_CHECK,
                    tools: serverTools(initial.search ?? false),
                    ...(titleRequests.has(controller) ? { title: { enabled: true } } : {}),
                  },
                  controller.signal,
                  effectiveBaseUrl
                )
              : useAgent
                ? streamAgentChat(
                    {
                      baseUrl: effectiveBaseUrl,
                      apiKey: effectiveApiKey,
                      model: effectiveModel,
                      sessionId,
                      maxContextTokens: settings.contextLimit,
                      contextStrategy: settings.contextStrategy,
                      maxRounds: settings.agentMaxRounds,
                      checkpointId: reply.id,
                      resumeCheckpoint:
                        Boolean(request.prefix) && (await hasAgentCheckpoint(reply.id)),
                      inheritCheckpointId: request.inheritCheckpointId,
                      initialTrace: reply.agentTrace,
                      initialTodos: getSession(sessionId)?.todos ?? [],
                      onTodos: (todos) => setSessionTodos(sessionId, todos),
                      takeSteering: () =>
                        takeSteering(sessionId)
                          .map((draft) => draft.text.trim())
                          .filter(Boolean),
                      onAgentTrace: (agentTrace) => {
                        reply = { ...reply, agentTrace }
                        updateReply(sessionId, reply)
                        persistStreamProgress(true)
                      },
                      onKnowledgeCitations: (citations) => {
                        const byPath = new Map(
                          (reply.knowledgeCitations ?? []).map((citation) => [
                            citation.path,
                            citation,
                          ])
                        )
                        for (const citation of citations) {
                          if (!byPath.has(citation.path)) {
                            byPath.set(citation.path, citation)
                          }
                        }
                        reply = {
                          ...reply,
                          knowledgeCitations: [...byPath.values()].slice(0, 8),
                        }
                        updateReply(sessionId, reply)
                      },
                      onContextUsage: (contextUsage) => {
                        reply = { ...reply, contextUsage }
                        updateReply(sessionId, reply)
                      },
                      onReconnectHint: setReconnectHint,
                      onCheckpointSaved: (hasCheckpoint) => {
                        reply = { ...reply, hasCheckpoint }
                        updateReply(sessionId, reply)
                      },
                    },
                    {
                      system,
                      messages,
                      thinking: initial.thinking ?? false,
                      thinkingLevel: level,
                      reasoningMode,
                      search: settings.agentMode && (initial.search ?? false),
                      memory:
                        settings.agentMode &&
                        settings.memoryMode !== 'off' &&
                        !sessionAtStart?.ephemeral,
                      skills: skillMode,
                      fullAgent: settings.agentMode,
                    },
                    {
                      searchApiKey: settings.searchApiKey,
                      sessionId,
                      messageId: reply.id,
                      workspaceMountIds: project?.mountIds ?? [],
                      historySearchEnabled: !sessionAtStart?.ephemeral,
                      getSessionCache: () => get().sessionCache,
                      askUser: settings.agentMode
                        ? (question, options) =>
                            requestUserAnswer({
                              sessionId,
                              messageId: reply.id,
                              question,
                              options,
                              signal: controller.signal,
                            })
                        : undefined,
                      approveChange:
                        settings.agentMode && settings.confirmAgentWrites
                          ? (change) =>
                              requestChangeApproval(sessionId, reply.id, change, controller.signal)
                          : undefined,
                      confirmSensitiveAction: settings.agentMode
                        ? (change) =>
                            requestChangeApproval(sessionId, reply.id, change, controller.signal)
                        : undefined,
                      approveCreate:
                        settings.agentMode && settings.confirmAgentGenerate
                          ? (change) =>
                              requestChangeApproval(sessionId, reply.id, change, controller.signal)
                          : undefined,
                      onFileChange: (change) => {
                        reply = {
                          ...reply,
                          fileChanges: [...(reply.fileChanges ?? []), change].slice(-20),
                        }
                        updateReply(sessionId, reply)
                      },
                    },
                    controller.signal
                  )
                : streamOpenAiChat(
                    {
                      baseUrl: effectiveBaseUrl,
                      apiKey: effectiveApiKey,
                      model: effectiveModel,
                      sessionId,
                      maxContextTokens: settings.contextLimit,
                      contextStrategy: settings.contextStrategy,
                    },
                    {
                      system,
                      messages,
                      thinking: initial.thinking ?? false,
                      thinkingLevel: level,
                      reasoningMode,
                      search: initial.search ?? false,
                    },
                    controller.signal
                  )
          const blockIndexes = new Map<number, number>()
          for await (const event of events) {
            receivedContent ||= event.type === 'content_block_start'
            if (
              event.type === 'message_delta' &&
              (event.delta.stop_reason === 'end_turn' ||
                event.delta.stop_reason === 'max_tokens') &&
              event.delta.title?.trim() &&
              titleRequests.has(controller) &&
              !controller.signal.aborted &&
              !get().importingHistory
            ) {
              const title = event.delta.title.trim()
              updateSession(sessionId, (session) =>
                isAutoTitle(session) ? { ...session, title, titleSource: 'auto' } : session
              )
              titleRequests.delete(controller)
            }
            reply = applyEvent(reply, event, Date.now(), blockIndexes)
            if (document.visibilityState === 'hidden') {
              flush()
            } else {
              frame ||= requestAnimationFrame(flush)
            }
            if (event.type === 'content_block_delta' && Date.now() - lastPersistAt >= 3_000) {
              flush()
              persistStreamProgress()
            }
          }
          reply = settleReply(reply, 'done', Date.now())
          break
        } catch (error) {
          if (controller.signal.aborted) {
            reply = settleReply(reply, 'stopped', Date.now())
            break
          }
          if (error instanceof ContextLimitExceededError) {
            reply = settleReply(reply, 'error', Date.now(), {
              kind: 'context',
              message: error.message,
            })
            break
          }
          if (preparing) {
            reply = settleReply(reply, 'error', Date.now(), {
              kind: 'upload',
              message: '',
              localMessage: describeUploadError(error),
              retryable: isRetryableApiError(error),
            })
            break
          }
          // 附件失效：重新补传后重发。收到过内容块（含丢弃的客户端工具）后不自动重发。
          if (
            attempt < FILE_RETRY_LIMIT &&
            !receivedContent &&
            reuploadInvalidatedFiles(sessionId, request, error)
          ) {
            await waitForRetry(attempt, controller.signal)
            if (controller.signal.aborted) {
              reply = settleReply(reply, 'stopped', Date.now())
              break
            }
            continue
          }
          if (
            !useAgent &&
            networkAttempt < MAX_NETWORK_RETRIES &&
            isRetryableApiError(error)
          ) {
            const canRetry =
              !receivedContent || canContinueReply({ ...reply, status: 'stopped' })
            if (canRetry) {
              try {
                await waitForNetworkAndBackoff(
                  networkAttempt,
                  controller.signal,
                  setReconnectHint
                )
              } catch (waitError) {
                setReconnectHint(undefined)
                if (waitError instanceof ApiError) {
                  reply = settleReply(reply, 'error', Date.now(), {
                    kind: waitError.kind,
                    message: waitError.message,
                    status: waitError.status,
                  })
                } else {
                  reply = settleReply(reply, 'error', Date.now(), {
                    kind: 'network',
                    message: waitError instanceof Error ? waitError.message : String(waitError),
                  })
                }
                break
              }
              setReconnectHint(undefined)
              if (controller.signal.aborted) {
                reply = settleReply(reply, 'stopped', Date.now())
                break
              }
              // 已收到部分正文时以当前回复作为前缀续接，避免重发同一轮造成双倍输出。
              if (receivedContent) {
                continuationPrefix = reply
              }
              networkAttempt += 1
              continue
            }
          }
          if (error instanceof ApiError && error.kind === 'interrupted' && reply.stopReason) {
            // 已收到 message_delta 的结束原因，只是缺了结尾的 message_stop
            reply = settleReply(reply, 'done', Date.now())
          } else if (error instanceof ApiError) {
            reply = settleReply(reply, 'error', Date.now(), {
              kind: error.kind,
              message: error.message,
              status: error.status,
              localMessage: error.localMessage,
            })
          } else {
            reply = settleReply(reply, 'error', Date.now(), {
              kind: 'protocol',
              message: error instanceof Error ? error.message : String(error),
            })
          }
          break
        }
      }
    }
  } finally {
    titleRequests.delete(controller)
    streamFlushes.delete(sessionId)
    cancelAnimationFrame(frame)
    void endBackgroundRun()
    updateReply(sessionId, reply)
    invalidateConversationHistoryIndex(sessionId)
    set((state) => ({
      streaming: Object.fromEntries(
        Object.entries(state.streaming).filter(([id]) => id !== sessionId)
      ),
    }))
    if (!get().importingHistory && sessionAtStart && !sessionAtStart.group) {
      const session = getSession(sessionId)
      // 标题被服务端或用户在本轮改过就不再本地覆盖。
      if (session && session.title === titleAtStart && isAutoTitle(session)) {
        /* 正常完成时用「本轮问题 + 回答」提炼；失败/停止时只用问题，
           这样即使这一轮回答崩了，标题也会跟着新话题走。 */
        const answerText = reply.status === 'done' ? getReplyText(reply) : ''
        const nextTitle = deriveSessionTitle(request.question.content, answerText)
        if (nextTitle && nextTitle !== session.title) {
          updateSession(sessionId, (current) => ({
            ...current,
            title: nextTitle,
            titleSource: 'auto',
          }))
        }
      }
    }
    const finalSession = getSession(sessionId)
    if (!finalSession?.ephemeral) {
      persist(sessionId)
      if (reply.status === 'done') {
        queueMemoryExtraction({
          question: request.question.content,
          answer: getReplyText(reply),
          sessionId,
          messageId: reply.id,
          spaceId: finalSession?.projectId,
        })
        queueContextCompaction(sessionId)
      }
    }
    const group = getSession(sessionId)?.group
    let groupContinues = false
    if (
      group &&
      reply.status === 'done' &&
      !initial.groupSingle &&
      initial.participantId &&
      group.participants.length > 1
    ) {
      const index = group.participants.findIndex((member) => member.id === initial.participantId)
      const maxTurns = Math.min(
        group.maxTurns ?? group.participants.length,
        group.participants.length
      )
      if (index >= 0 && index < maxTurns - 1) {
        groupContinues = true
        scheduleGroupTurn(sessionId, group.participants[index + 1], initial.groupQuestion ?? '')
      }
    }
    if (!groupContinues) {
      if (
        reply.status === 'done' ||
        (reply.status === 'stopped' && immediateDrafts.has(sessionId))
      ) {
        // 队列在下一条消息可用时立即消费，不等标题/记忆等后台任务。
        dispatchQueuedMessage(sessionId)
      } else if (reply.status === 'error' || reply.status === 'stopped') {
        const pending = useMessageQueue.getState()
        const hasQueued =
          (pending.queues[sessionId]?.length ?? 0) > 0 ||
          (pending.steering[sessionId]?.length ?? 0) > 0 ||
          immediateDrafts.has(sessionId)
        if (hasQueued) {
          showToast('当前回复中断，排队消息已暂停发送')
        }
      }
    }
    if (useSettings.getState().autoReadAloud && reply.status === 'done' && !initial.voice) {
      const text = getReplyText(reply)
      if (text.trim()) {
        const participant = getSession(sessionId)?.group?.participants.find(
          (person) => person.id === initial.participantId
        )
        enqueueReadAloud(
          reply.id,
          text,
          (error) => showToast(describeReadAloudError(error)),
          participant?.ttsVoice
        )
      }
    }
  }
}
