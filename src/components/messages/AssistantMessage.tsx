import { useTranslate } from '../../i18n/index.js'
import clsx from 'clsx'
import { useIsMobile } from '../../app/viewport.js'
import { memo, useMemo } from 'react'
import { Capacitor } from '@capacitor/core'
import {
  IconCatAnimated64,
  IconDownloadOutline16,
  IconRefreshOutline16,
  IconSendOutline16,
  IconWarningOutline16,
} from '../base/icons.js'
import { sendToKyInbox } from '../../services/bridge/localAiServer.js'
import { writeWorkspaceFile } from '../../services/agent/tools.js'
import { describeReply } from '../../services/chat/describe.js'
import { formatTokens } from '../../utils/format.js'
import { canContinueReply } from '../../services/chat/reply.js'
import {
  continueReply,
  forkSession,
  regenerateReply,
  useChatStore,
} from '../../services/chat/store.js'
import { parsePreferenceOptions, stripPreferenceOptions } from '../../services/preferenceOptions.js'
import { showToast } from '../base/toastState.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import type { AssistantMessage as AssistantMessageType } from '../../services/chat/types.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { useSettings } from '../../services/settings.js'
import { IconButton } from '../base/IconButton.js'
import { Button } from '../base/Button.js'
import { Markdown } from '../markdown/Markdown.js'
import { SiteThumbnails } from '../search/SiteLogo.js'
import { toggleSearchPanel, useSearchPanel } from '../search/searchPanelState.js'
import { ReadAloudButton } from './ReadAloudButton.js'
import { FileChanges } from './FileChanges.js'
import { collectKyDeliverablePaths, KyDeliveryCards } from './KyDeliveryCards.js'
import { CopyButton } from './CopyButton.js'
import { ExpertResourcesCard } from './ExpertResourcesCard.js'
import { KnowledgeSources } from './KnowledgeSources.js'
import { PreferenceOptionsCard } from './PreferenceOptionsCard.js'
import { ReplyArea } from './ReplyArea.js'
import { ResearchTimeline } from './ResearchTimeline.js'
import { useReplyView } from './useReplyView.js'
import { useClawd } from '../base/clawdState.js'
import {
  BranchSwitcher,
  type MessageVersions,
  type SelectMessageVersion,
} from './BranchSwitcher.js'
import styles from './AssistantMessage.module.css'

const TOP_UP_URL = 'https://platform.deepseek.com/top_up'

export const AssistantMessage = memo(function AssistantMessage({
  sessionId,
  message,
  ephemeral = false,
  isLast,
  streaming,
  busy,
  voice,
  versions,
  onSelectVersion,
}: {
  sessionId: string
  message: AssistantMessageType
  ephemeral?: boolean
  isLast: boolean
  streaming: boolean
  busy: boolean
  voice?: string
  versions: MessageVersions
  onSelectVersion: SelectMessageVersion
}) {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const showThinking = useSettings((state) => state.showThinking)
  const memoryMode = useSettings((state) => state.memoryMode)
  // 仅最后一条正在流式的消息订阅 Clawd 模式，历史消息 selector 恒为 'idle'，0 次多余重渲染
  const clawdMode = useClawd((state) => (isLast && streaming ? state.mode : 'idle'))
  // 非响应式按需读取，避免全量历史消息订阅 sessions 列表
  const sessionTitle = useChatStore.getState().sessions.find((item) => item.id === sessionId)?.title
  const thinkingLevel = message.thinkingLevel ?? (message.thinking ? 'medium' : 'off')
  const thinkingVisible = showThinking && thinkingLevel !== 'off'
  const view = useReplyView(message, streaming, thinkingVisible)
  const panelEntry = useSearchPanel((state) => state.entry)
  const notice = streaming ? null : describeReply(message)
  const reconnectHint =
    message.status === 'pending' || message.status === 'streaming'
      ? message.reconnectHint
      : undefined
  // 安全拒绝：已下发的思考与正文按协议丢弃，只显示模板答复。
  const refused = message.stopReason === 'refusal'
  const answer = refused ? null : view.answer
  const answerRawMarkdown = answer?.markdown ?? ''
  const answerRawText = answer?.text ?? ''
  const answerMarkdown = useMemo(
    () => stripPreferenceOptions(answerRawMarkdown),
    [answerRawMarkdown]
  )
  const answerText = useMemo(() => stripPreferenceOptions(answerRawText), [answerRawText])
  const preferencePrompt = useMemo(
    () =>
      !streaming && !refused && memoryMode !== 'off' && !ephemeral
        ? parsePreferenceOptions(answerRawMarkdown)
        : null,
    [answerRawMarkdown, streaming, refused, memoryMode, ephemeral]
  )
  const responseText = [answerText, notice?.presentation === 'response' ? notice.text : null]
    .filter(Boolean)
    .join('\n\n')
  const copyText = responseText || notice?.text
  const waiting =
    streaming && view.steps.length === 0 && !view.answer && !(thinkingVisible && message.thinking)
  const summaryEntry = `${message.id}-summary`
  const downloadReply = async () => {
    if (!copyText) {
      return
    }
    const fileName = `reply-${message.id.slice(0, 8)}.md`
    if (Capacitor.isNativePlatform()) {
      const path = `exports/${fileName}`
      try {
        await writeWorkspaceFile(path, copyText)
        showToast(`已导出到工作区：${path}`)
      } catch (error) {
        showToast(`导出失败：${error instanceof Error ? error.message : String(error)}`)
      }
      return
    }
    const blob = new Blob([copyText], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
  const hasKyCards =
    !refused &&
    collectKyDeliverablePaths(
      responseText,
      message.fileChanges,
      message.knowledgeCitations?.map((citation) => citation.path)
    ).length > 0
  const importToKy = () => {
    if (!copyText) {
      return
    }
    const title =
      copyText
        .split('\n')
        .map((line) => line.trim())
        .find((line) => line.length > 0)
        ?.slice(0, 40) || 'AI 生成内容'
    void sendToKyInbox(
      title,
      copyText,
      ephemeral ? undefined : { conversationId: sessionId, sessionTitle }
    )
      .then(() => showToast('已发送到 KY，KY 在线时会自动导入打开'))
      .catch((error: unknown) =>
        showToast(`发送失败：${error instanceof Error ? error.message : 'VC 本地连接器未就绪'}`)
      )
  }
  return (
    <div
      className={clsx(styles.message, isMobile && styles.mobile, isLast && styles.lastMessage)}
      data-message-id={message.id}
      data-role="assistant"
    >
      <div className={clsx(styles.avatarSonar, streaming && styles.sonarActive)} aria-hidden="true">
        {message.participantName ? (
          <span
            className={styles.participantAvatar}
            style={{ backgroundColor: message.participantColor ?? 'var(--accent)' }}
          >
            {message.participantName.slice(0, 1)}
          </span>
        ) : (
          <span className={styles.avatar}>
            <IconCatAnimated64 mode={clawdMode} />
          </span>
        )}
      </div>
      <div className={styles.messageBody}>
        {refused ? null : (
          <ReplyArea
            message={message}
            view={view}
            streaming={streaming}
            hasResponse={!!responseText}
          />
        )}
        {!refused ? <ResearchTimeline steps={message.researchSteps} streaming={streaming} /> : null}
        {answer ? (
          <Markdown
            className="ds-assistant-message-main-content"
            content={answerMarkdown}
            loading={streaming}
            cacheKey={message.id}
            disableLink={false}
            sources={view.sources}
            marginToc={!streaming}
          />
        ) : null}
        {!refused ? (
          <KnowledgeSources citations={message.knowledgeCitations} answerText={responseText} />
        ) : null}
        {!refused ? (
          <KyDeliveryCards
            sessionId={sessionId}
            message={message}
            sessionTitle={sessionTitle}
            ephemeral={ephemeral}
            text={responseText}
            excludePaths={message.knowledgeCitations?.map((citation) => citation.path)}
          />
        ) : null}
        {!refused && !streaming && message.expertResources ? (
          <ExpertResourcesCard sessionId={sessionId} message={message} />
        ) : null}
        {!refused ? <FileChanges sessionId={sessionId} message={message} /> : null}
        {preferencePrompt ? (
          <PreferenceOptionsCard
            sessionId={sessionId}
            messageId={message.id}
            prompt={preferencePrompt}
            saved={message.preferenceChoice}
          />
        ) : null}
        {message.participantName ? (
          <div
            className={styles.participantBadge}
            style={{ color: message.participantColor ?? undefined }}
          >
            {message.participantName}
          </div>
        ) : null}
        {waiting ? (
          <div className={styles.waiting}>
            {[0, 1, 2].map((index) => (
              <span key={index} className={styles.waitingDot} />
            ))}
          </div>
        ) : null}
        {reconnectHint ? (
          <div className={styles.reconnectHint} role="status" aria-live="polite">
            <span className={styles.reconnectDot} aria-hidden="true" />
            <span>{reconnectHint}</span>
          </div>
        ) : null}
        {notice?.presentation === 'response' ? (
          <Markdown
            className="ds-assistant-message-main-content"
            content={notice.text}
            loading={false}
            cacheKey={`${message.id}-template`}
            disableLink={false}
          />
        ) : notice ? (
          <div className={styles.notice}>
            <IconWarningOutline16 />
            <span>
              {notice.text}
              {notice.action === 'apiKey' ? (
                <>
                  {' '}
                  <button
                    type="button"
                    className={styles.noticeAction}
                    onClick={() => openSettings('data')}
                  >
                    {t('changeApiKey')}
                  </button>
                </>
              ) : null}
              {notice.action === 'context' ? (
                <>
                  {' '}
                  <button
                    type="button"
                    className={styles.noticeAction}
                    onClick={() => openSettings('model')}
                  >
                    调整上下文
                  </button>
                </>
              ) : null}
              {notice.action === 'topUp' ? (
                <>
                  {' '}
                  <a
                    className={styles.noticeAction}
                    href={TOP_UP_URL}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t('topUp')}
                  </a>
                </>
              ) : null}
            </span>
          </div>
        ) : null}
        {!streaming && !refused && view.searchResults.length > 0 ? (
          <div
            className={clsx(styles.summary, panelEntry === summaryEntry && styles.summaryActive)}
            onClick={() => toggleSearchPanel(summaryEntry, view.searchResults)}
          >
            <SiteThumbnails sources={view.searchResults} />
            <span>
              {t(
                view.searchResults.length === 1 ? 'messageSearchSummary' : 'messageSearchSummaries',
                { count: view.searchResults.length }
              )}
            </span>
          </div>
        ) : null}
        {streaming ? null : (
          <div className={styles.bottom}>
            <BranchSwitcher versions={versions} disabled={busy} onSelect={onSelectVersion} />
            <div
              className={clsx(
                styles.actions,
                isLast && styles.alwaysShow,
                !streaming && isLast && styles.actionsReveal
              )}
            >
              {copyText ? <CopyButton text={copyText} /> : null}
              {copyText ? (
                <IconButton
                  icon={<IconDownloadOutline16 />}
                  tooltip={
                    Capacitor.isNativePlatform() ? '导出 Markdown 到工作区' : '下载为 Markdown'
                  }
                  tooltipPlacement="bottom"
                  onClick={() => void downloadReply()}
                />
              ) : null}
              {copyText ? (
                <IconButton
                  icon={<IconSendOutline16 />}
                  tooltip={hasKyCards ? '把本条文字回复存为 KY 笔记' : '导入 KY'}
                  tooltipPlacement="bottom"
                  onClick={importToKy}
                />
              ) : null}
              {responseText && !refused ? (
                <ReadAloudButton messageId={message.id} text={responseText} voice={voice} />
              ) : null}
              <IconButton
                icon={<IconRefreshOutline16 />}
                tooltip={t('regenerate')}
                tooltipPlacement="bottom"
                disabled={busy || refused}
                onClick={() => {
                  stopReadAloud()
                  regenerateReply(sessionId, message.id)
                }}
              />
              <Button
                variant="outlined"
                size="s"
                disabled={busy}
                onClick={() => {
                  const id = forkSession(sessionId, message.id)
                  if (id) {
                    showToast(t('forkChatDone'))
                  }
                }}
              >
                {t('forkChat')}
              </Button>
            </div>
            {message.usage ? (
              <div className={styles.usage}>
                {formatTokens(message.usage.input_tokens)} in ·{' '}
                {formatTokens(message.usage.output_tokens)} out
                {message.usage.input_tokens > 0 && message.usage.cache_read_input_tokens > 0
                  ? ` · 缓存 ${Math.round(
                      (message.usage.cache_read_input_tokens / message.usage.input_tokens) * 100
                    )}%`
                  : ''}
              </div>
            ) : null}
            {isLast && canContinueReply(message) ? (
              <div className={styles.continueGroup}>
                {message.status === 'error' && message.hasCheckpoint ? (
                  <span className={styles.continueHint}>已保留工具进度</span>
                ) : null}
                <Button
                  variant="outlined"
                  size="s"
                  className={styles.continueButton}
                  disabled={busy}
                  onClick={() => {
                    stopReadAloud()
                    continueReply(sessionId, message.id)
                  }}
                >
                  {message.status === 'error' ? '从断点继续' : t('continueGenerating')}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
})
