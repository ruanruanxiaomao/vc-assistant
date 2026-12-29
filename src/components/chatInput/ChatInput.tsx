import clsx from 'clsx'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  IconCameraOutline16,
  IconCloseFill14,
  IconGlobeLanguageOutline14,
  IconImageOutline16,
  IconPaperclipOutline16,
  IconPlusOutline16,
  IconSendOutline16,
} from '../base/icons.js'
import { setSearch, useSettings } from '../../services/settings.js'
import { useIsMobile } from '../../app/viewport.js'
import { useInputCapabilities } from '../../app/platform.js'
import { sendMessage, useChatStore, sendQueuedNow } from '../../services/chat/store.js'
import { stopReply } from '../../services/chat/sessionActions.js'
import {
  addDraftFiles,
  addInlineImageDraft,
  EMPTY_DRAFT,
  getDraft,
  prepareDraftMessage,
  removeDraftAttachment,
  removeDraftQuote,
  retryDraftAttachment,
  setDraft,
  setDraftText,
  useDrafts,
} from '../../services/chat/drafts.js'
import {
  enqueueDraft,
  removeQueuedDraft,
  takeBackQueuedDraft,
  enqueueSteering,
  clearSteering,
  useMessageQueue,
} from '../../services/chat/messageQueue.js'
import { isCameraCaptureAvailable, takePhotoFile } from '../../services/bridge/cameraCapture.js'
import { claimPendingShare, usePendingShare } from '../../services/bridge/shareIntent.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import { openSideChat } from '../../services/chat/sideChat.js'
import { IconButton } from '../base/IconButton.js'
import { Menu, type MenuOption } from '../base/Menu.js'
import { Tooltip } from '../base/Tooltip.js'
import { ensureApiKey } from '../settings/settingsDialogState.js'
import { DragMask, useFileDrop } from './DragMask.js'
import { showToast } from '../base/toastState.js'
import { ACCEPT, useUploads } from '../../services/attachments.js'
import { isTextUploadName } from '../../services/uploadExts.js'
import { extractChatDocument, stageChatFile } from '../../services/documents/index.js'
import { ingestDocumentsToKnowledge } from '../../services/knowledge/ingest.js'
import { DraftAttachments } from './DraftAttachments.js'
import { ComposerTextarea } from './ComposerTextarea.js'
import { ContextMeter } from './ContextMeter.js'
import { useVoiceInput } from './useVoiceInput.js'
import { VoiceButton } from './VoiceButton.js'
import { Spectrum } from './Spectrum.js'
import { ThinkingStrengthSelector } from './ThinkingStrengthSelector.js'
import { PromptManager, PromptMenu } from './PromptLibrary.js'
import { MentionMenu, type MentionOption } from './MentionMenu.js'
import type { GroupParticipant } from '../../services/chat/group.js'
import { ALL_MEMBERS_NAME } from '../../services/chat/group.js'
import { useClawd } from '../base/clawdState.js'
import { loadPrompts, type PromptTemplate } from '../../services/prompts.js'
import { useTranslate } from '../../i18n/index.js'
import styles from './ChatInput.module.css'

const fileToDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(file)
  })

const MAX_LOCAL_FILE_CONTEXT = 80_000
const MAX_INLINE_TEXT_BYTES = 2 * 1024 * 1024
const MAX_TEXT_IMPORT_BYTES = 25 * 1024 * 1024
const MAX_CHAT_DOCUMENT_BYTES = 25 * 1024 * 1024
const NO_PARTICIPANTS: GroupParticipant[] = []

const formatFileSize = (size: number) =>
  size >= 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)}MB` : `${Math.ceil(size / 1024)}KB`

/** 输入框：自适应高度的文本框 + 文件 + 思考强度与智能搜索 + 语音输入 + 发送 / 停止 */
export const ChatInput = memo(function ChatInput({ sessionId }: { sessionId: string | null }) {
  return <Input sessionId={sessionId} />
})

const Input = ({ sessionId }: { sessionId: string | null }) => {
  const t = useTranslate()
  const draft = useDrafts((state) => state.drafts.get(sessionId) ?? EMPTY_DRAFT)
  const queued = useMessageQueue((state) => state.queues[sessionId ?? ''] ?? [])
  const steering = useMessageQueue((state) => state.steering[sessionId ?? ''] ?? [])
  const { text, attachments } = draft
  const setText = (value: string) => setDraftText(sessionId, value)
  const draftReady = useUploads((state) => prepareDraftMessage(draft, state.tasks) !== null)
  const streaming = useChatStore(
    (state) => sessionId !== null && Object.hasOwn(state.streaming, sessionId)
  )
  const importingHistory = useChatStore((state) => state.importingHistory)
  const isMobile = useIsMobile()
  const caps = useInputCapabilities()
  const search = useSettings((state) => state.search)
  const agentMode = useSettings((state) => state.agentMode)
  const asrProvider = useSettings((state) => state.asrProvider)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const composerFlushRef = useRef<(() => void) | null>(null)
  const togglesRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLDivElement>(null)
  const launchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [launching, setLaunching] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const pendingShare = usePendingShare((state) => state.pending)
  const [prompts, setPrompts] = useState<PromptTemplate[]>(() => loadPrompts())
  const [promptManagerOpen, setPromptManagerOpen] = useState(false)
  const [promptIndex, setPromptIndex] = useState(0)
  const [slashDismissed, setSlashDismissed] = useState(false)
  const [caret, setCaret] = useState(0)
  const [mentionDismissed, setMentionDismissed] = useState(false)
  const [mentionIndex, setMentionIndex] = useState(0)
  const participants = useChatStore((state) =>
    sessionId
      ? (state.sessionCache[sessionId]?.group?.participants ?? NO_PARTICIPANTS)
      : NO_PARTICIPANTS
  )
  const slashQuery =
    text.startsWith('/') && !text.includes('\n') && !/^\/btw(?:\s|$)/i.test(text)
      ? (text.slice(1).split(/\s/)[0] ?? '').toLowerCase()
      : null
  const slashPrompts = useMemo(
    () =>
      slashQuery === null
        ? []
        : prompts.filter(
            (prompt) =>
              !slashQuery ||
              prompt.title.toLowerCase().includes(slashQuery) ||
              prompt.content.toLowerCase().includes(slashQuery)
          ),
    [prompts, slashQuery]
  )
  const slashOpen =
    slashQuery !== null && !slashDismissed && !promptManagerOpen && !importingHistory
  const mentionToken = useMemo(() => {
    if (sessionId === null || participants.length === 0 || slashQuery !== null) {
      return null
    }
    const before = text.slice(0, Math.min(caret, text.length))
    const at = before.lastIndexOf('@')
    // 邮箱等单词内部的 @ 不触发；中文、标点或行首后的 @ 都触发。
    if (at < 0 || (at > 0 && /[A-Za-z0-9_]/.test(before[at - 1]))) {
      return null
    }
    const query = before.slice(at + 1)
    return /\s/.test(query) ? null : { start: at, query }
  }, [caret, participants.length, sessionId, slashQuery, text])
  const mentionQuery = mentionToken?.query ?? null
  const mentionOptions = useMemo<MentionOption[]>(() => {
    if (mentionToken === null) {
      return []
    }
    const query = mentionToken.query.toLowerCase()
    const all = !query || ALL_MEMBERS_NAME.toLowerCase().includes(query)
    return [
      ...(all
        ? [{ id: '__all__', name: ALL_MEMBERS_NAME, detail: '所有成员都会参与', all: true }]
        : []),
      ...participants
        .filter(
          (person) =>
            !query ||
            person.name.toLowerCase().includes(query) ||
            person.id.toLowerCase().includes(query)
        )
        .map((person) => ({
          id: person.id,
          name: person.name,
          color: person.color,
          detail: person.role,
        })),
    ]
  }, [mentionToken, participants])
  const mentionOpen =
    mentionToken !== null &&
    mentionOptions.length > 0 &&
    !mentionDismissed &&
    !slashOpen &&
    !promptManagerOpen &&
    !importingHistory
  const setClawdMode = useClawd((state) => state.setMode)
  const launchCourier = useClawd((state) => state.launchCourier)
  const wasStreaming = useRef(false)

  useEffect(
    () => () => {
      if (launchTimerRef.current !== null) {
        clearTimeout(launchTimerRef.current)
      }
    },
    []
  )

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    if (streaming) {
      if (!wasStreaming.current) {
        setClawdMode('thinking')
        timer = setTimeout(() => setClawdMode('writing'), 900)
      }
      wasStreaming.current = true
    } else if (wasStreaming.current) {
      wasStreaming.current = false
      setClawdMode('celebrating')
      timer = setTimeout(() => setClawdMode('idle'), 950)
    }
    return () => {
      if (timer) {
        clearTimeout(timer)
      }
    }
  }, [streaming, setClawdMode])

  useLayoutEffect(() => {
    const toggles = togglesRef.current
    if (!toggles) {
      return
    }

    const updateLabels = () => {
      toggles.classList.remove(styles.collapsedToggles)
      toggles.classList.toggle(styles.collapsedToggles, toggles.scrollWidth > toggles.clientWidth)
    }

    updateLabels()
    const observer = new ResizeObserver(updateLabels)
    observer.observe(toggles)
    return () => observer.disconnect()
  }, [t])

  useEffect(() => {
    setPromptIndex(0)
  }, [slashQuery])

  useEffect(() => {
    setMentionIndex(0)
  }, [mentionQuery])

  useEffect(() => {
    if (!slashOpen && !mentionOpen) {
      return
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!composerRef.current?.contains(event.target as Node)) {
        setSlashDismissed(true)
        setMentionDismissed(true)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [slashOpen, mentionOpen])

  const applyPrompt = (prompt: PromptTemplate) => {
    const consumed = text.match(/^\/\S*/)?.[0] ?? ''
    const next = prompt.content + text.slice(consumed.length)
    setText(next)
    setCaret(next.length)
    setSlashDismissed(true)
    setPromptManagerOpen(false)
    requestAnimationFrame(() => {
      const textarea = textareaRef.current
      textarea?.focus({ preventScroll: true })
      textarea?.setSelectionRange(next.length, next.length)
    })
  }

  const applyMention = (option: MentionOption) => {
    if (mentionToken === null) {
      return
    }
    const suffix = text.slice(caret)
    const insert = `@${option.name}${suffix.startsWith(' ') ? '' : ' '}`
    const next = text.slice(0, mentionToken.start) + insert + suffix
    const nextCaret = mentionToken.start + insert.length
    setText(next)
    setCaret(nextCaret)
    setMentionDismissed(true)
    requestAnimationFrame(() => {
      const textarea = textareaRef.current
      textarea?.focus({ preventScroll: true })
      textarea?.setSelectionRange(nextCaret, nextCaret)
    })
  }

  const ingestKnowledge = useCallback(
    (files: File[]) => {
      const session = sessionId ? useChatStore.getState().sessionCache[sessionId] : undefined
      if (session?.ephemeral) {
        return
      }
      void ingestDocumentsToKnowledge(files)
        .then(({ saved, failed }) => {
          if (saved.length > 0) {
            showToast(`已自动存入知识库：${saved.map((path) => path.split('/').at(-1)).join('、')}`)
          }
          if (failed.length > 0) {
            showToast(
              `部分文档未加入知识库：${failed.map((item) => `${item.name}（${item.reason}）`).join('；')}`
            )
          }
        })
        .catch((error: unknown) => {
          showToast(error instanceof Error ? error.message : String(error))
        })
    },
    [sessionId]
  )

  const acceptFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0 || useChatStore.getState().importingHistory || !ensureApiKey()) {
        return
      }
      if (useSettings.getState().apiProtocol === 'openai') {
        const documentPattern = /\.(pdf|docx|xlsx|xls|pptx|epub)$/i
        const textFiles = files.filter(
          (file) => isTextUploadName(file.name) && file.size <= MAX_TEXT_IMPORT_BYTES
        )
        const documentFiles = files.filter(
          (file) => documentPattern.test(file.name) && file.size <= MAX_CHAT_DOCUMENT_BYTES
        )
        const imageFiles = files.filter((file) => file.type.startsWith('image/'))
        const oversizedText = files.filter(
          (file) => isTextUploadName(file.name) && file.size > MAX_TEXT_IMPORT_BYTES
        )
        const oversizedDocuments = files.filter(
          (file) => documentPattern.test(file.name) && file.size > MAX_CHAT_DOCUMENT_BYTES
        )
        const rejected = files.filter(
          (file) =>
            !textFiles.includes(file) &&
            !documentFiles.includes(file) &&
            !imageFiles.includes(file) &&
            !oversizedText.includes(file) &&
            !oversizedDocuments.includes(file)
        )
        if (rejected.length > 0) {
          showToast(
            `暂不支持：${rejected.map((file) => file.name).join('、')}。支持文本、代码、HTML、PDF、Word、Excel、PowerPoint、EPUB 和图片。`
          )
        }
        if (oversizedText.length > 0) {
          showToast(
            `超过 25MB 未导入：${oversizedText.map((file) => file.name).join('、')}。可以拆分文件，或放进知识库后再处理。`
          )
        }
        if (oversizedDocuments.length > 0) {
          showToast(`文档不能超过 25MB：${oversizedDocuments.map((file) => file.name).join('、')}`)
        }
        const localFiles = [...textFiles, ...documentFiles]
        if (localFiles.length > 0) {
          ingestKnowledge(localFiles)
          const agentMode = useSettings.getState().agentMode
          void (async () => {
            const blocks: string[] = []
            const failures: string[] = []
            let stagedCount = 0
            for (const file of localFiles) {
              try {
                if (textFiles.includes(file)) {
                  // 超过输入框容量的文件不截断丢内容，改为存进工作区供 AI 分段读取。
                  if (agentMode && file.size > MAX_LOCAL_FILE_CONTEXT) {
                    try {
                      const staged = await stageChatFile(file)
                      stagedCount += 1
                      blocks.push(
                        `\n\n--- 文件：${file.name}（已保存到工作区）---\n路径：${staged.path}\n大小：${formatFileSize(staged.size)}\n[文件较大，未直接展开。需要内容时请调用 read_file，配合 offset/nextOffset 分段读取，直到 hasMore 为 false。]`
                      )
                      continue
                    } catch {
                      // 落盘失败时退回本机截断读取，不让文件直接丢失。
                    }
                  }
                  if (!agentMode && file.size > MAX_INLINE_TEXT_BYTES) {
                    failures.push(
                      `${file.name}：超过 ${formatFileSize(MAX_INLINE_TEXT_BYTES)}，开启 Agent 模式后可由 AI 分段读取完整内容`
                    )
                    continue
                  }
                  blocks.push(`\n\n--- 文件：${file.name} ---\n${await file.text()}`)
                  continue
                }
                const document = await extractChatDocument(file)
                blocks.push(
                  `\n\n--- 文件：${document.name} ---\n${document.text}${
                    document.truncated ? '\n[文档内容已截断]' : ''
                  }`
                )
              } catch (error) {
                failures.push(
                  `${file.name}：${error instanceof Error ? error.message : String(error)}`
                )
              }
            }
            const current = getDraft(sessionId).text
            const available = Math.max(0, MAX_LOCAL_FILE_CONTEXT - current.length)
            if (blocks.length > 0 && available > 0) {
              const joined = blocks.join('')
              const block = joined.slice(0, available)
              setDraftText(sessionId, current + block)
              showToast(
                `已在本机处理 ${blocks.length} 个文件${
                  stagedCount > 0
                    ? `，其中 ${stagedCount} 个较大文件已存入工作区（AI 会分段读取）`
                    : '到输入框'
                }${block.length < joined.length ? '，超出部分已截断' : ''}。`
              )
            }
            if (failures.length > 0) {
              showToast(`部分文件读取失败：${failures.join('；')}`)
            }
            if (blocks.length > 0 && available === 0) {
              showToast('输入框中的文件上下文已达到 80,000 字符上限，请先发送或清理。')
            }
          })().catch((error: unknown) => {
            showToast(error instanceof Error ? error.message : String(error))
          })
        }
        for (const image of imageFiles) {
          void fileToDataUrl(image)
            .then((dataUrl) => {
              const error = addInlineImageDraft(sessionId, image, dataUrl)
              if (error) {
                showToast(error)
              }
            })
            .catch((error: unknown) => {
              showToast(error instanceof Error ? error.message : String(error))
            })
        }
        return
      }
      const error = addDraftFiles(sessionId, files, useSettings.getState().apiKey ?? '')
      if (error) {
        showToast(error)
      } else {
        ingestKnowledge(files)
      }
    },
    [ingestKnowledge, sessionId]
  )

  // 系统分享/划词发送的内容落到新对话草稿，复用附件校验与上传链路。
  useEffect(() => {
    if (sessionId !== null || !pendingShare) {
      return
    }
    const claimed = claimPendingShare(pendingShare.id)
    if (!claimed) {
      return
    }
    const current = getDraft(sessionId).text
    if (claimed.text) {
      setDraftText(
        sessionId,
        current.trim() ? `${current.trim()}\n\n${claimed.text}` : claimed.text
      )
    }
    if (claimed.files.length > 0) {
      acceptFiles(claimed.files)
    }
  }, [sessionId, pendingShare, acceptFiles])

  const retryFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory && ensureApiKey()) {
        retryDraftAttachment(sessionId, id, useSettings.getState().apiKey ?? '')
      }
    },
    [sessionId]
  )
  const removeFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory) {
        removeDraftAttachment(sessionId, id)
      }
    },
    [sessionId]
  )
  const dragging = useFileDrop(acceptFiles)

  /** 转写结果插入到光标处，并把光标移到插入内容之后 */
  const voice = useVoiceInput((transcript) => {
    const textarea = textareaRef.current
    const current = getDraft(sessionId).text
    const start = textarea?.selectionStart ?? current.length
    const end = textarea?.selectionEnd ?? current.length
    setText(current.slice(0, start) + transcript + current.slice(end))
    requestAnimationFrame(() => {
      textarea?.focus({ preventScroll: true })
      textarea?.setSelectionRange(start + transcript.length, start + transcript.length)
    })
  })

  // 欢迎页导入后会话 ID 不变，不能依赖卸载取消语音；订阅开始事件也覆盖快速完成的导入。
  const cancelVoice = voice.cancel
  useEffect(
    () =>
      useChatStore.subscribe((state, previous) => {
        if (state.importingHistory && !previous.importingHistory) {
          cancelVoice()
        }
      }),
    [cancelVoice]
  )

  // 切换目标时只重置临时 UI 状态并释放录音/转写，不销毁重建整个输入组件树。
  useEffect(() => {
    setSlashDismissed(false)
    setMentionDismissed(false)
    setPromptIndex(0)
    setMentionIndex(0)
    cancelVoice()
  }, [sessionId, cancelVoice])

  // 移动端录音时用频谱替代输入框内容
  const recording = voice.status === 'recording'

  // 发送按钮在流式期间仍然可用：Agent 模式下这条消息作为“插话”插入当前回答，
  // 其它模式进入待发送队列，回答结束后自动发出。
  const canSend = !importingHistory && voice.status === 'idle' && draftReady

  const send = () => {
    // 确保 60ms 节流窗口内最后一个字也已提交草稿
    composerFlushRef.current?.()
    if (useChatStore.getState().importingHistory) {
      return
    }
    const btwDraft = getDraft(sessionId)
    const btwMatch =
      !btwDraft.attachments.length && !btwDraft.quotes.length
        ? /^\/btw(?:\s+([\s\S]*))?$/i.exec(btwDraft.text.trim())
        : null
    if (btwMatch) {
      if (!ensureApiKey()) {
        return
      }
      setDraftText(sessionId, '')
      openSideChat(sessionId, (btwMatch[1] ?? '').trim())
      return
    }
    if (
      voice.status !== 'idle' ||
      !prepareDraftMessage(getDraft(sessionId), useUploads.getState().tasks) ||
      !ensureApiKey()
    ) {
      return
    }
    if (streaming) {
      const draft = getDraft(sessionId)
      if (agentMode && draft.text.trim()) {
        // 与原来单独的「插话」按钮一致：Agent 会在下一轮工具调用前看到这条指令。
        enqueueSteering(sessionId, draft)
        showToast(t('queueSteerHint'))
      } else {
        enqueueDraft(sessionId, draft)
      }
      setDraft(sessionId, EMPTY_DRAFT)
      requestAnimationFrame(() => {
        if (caps.allowAutoFocus || document.activeElement === textareaRef.current) {
          textareaRef.current?.focus({ preventScroll: true })
        }
      })
      return
    }
    // 帧 0：只做最高优先级的业务状态提交，避免与量测、动画、键盘收起挤在同一帧
    if (!sendMessage(sessionId)) {
      return
    }
    stopReadAloud()
    setClawdMode('thinking')
    setLaunching(false)
    if (launchTimerRef.current !== null) {
      clearTimeout(launchTimerRef.current)
    }
    // 帧 1：布局量测、微动效与焦点/键盘处理错帧执行
    requestAnimationFrame(() => {
      const anchor =
        textareaRef.current?.closest('[data-clawd-composer="true"]') ?? textareaRef.current
      const rect = anchor?.getBoundingClientRect()
      if (rect) {
        launchCourier(rect.left + rect.width / 2, rect.top + rect.height / 2)
      }
      setLaunching(true)
      launchTimerRef.current = setTimeout(() => {
        launchTimerRef.current = null
        setLaunching(false)
      }, 460)
      if (!caps.allowAutoFocus) {
        textareaRef.current?.blur()
      } else {
        textareaRef.current?.focus({ preventScroll: true })
      }
    })
  }

  const attachmentOptions: MenuOption[] = [
    ...(isCameraCaptureAvailable()
      ? [
          {
            key: 'camera',
            label: t('takePhoto'),
            icon: <IconCameraOutline16 />,
            onSelect: () => {
              if (!ensureApiKey()) {
                return
              }
              setCapturing(true)
              void takePhotoFile()
                .then((file) => {
                  if (file) {
                    acceptFiles([file])
                  }
                })
                .catch(() => showToast({ key: 'cameraFailed' }))
                .finally(() => setCapturing(false))
            },
          },
        ]
      : []),
    {
      key: 'gallery',
      label: t('chooseFromGallery'),
      icon: <IconImageOutline16 />,
      onSelect: () => {
        if (ensureApiKey()) {
          imageInputRef.current?.click()
        }
      },
    },
    {
      key: 'file',
      label: t('chooseFile'),
      icon: <IconPaperclipOutline16 />,
      onSelect: () => {
        if (ensureApiKey()) {
          fileInputRef.current?.click()
        }
      },
    },
  ]

  return (
    <div ref={composerRef} className={styles.composer}>
      {mentionOpen ? (
        <MentionMenu
          options={mentionOptions}
          activeIndex={Math.min(mentionIndex, mentionOptions.length - 1)}
          onApply={applyMention}
        />
      ) : null}
      {slashOpen ? (
        <PromptMenu
          prompts={slashPrompts}
          activeIndex={Math.min(promptIndex, Math.max(0, slashPrompts.length - 1))}
          onApply={applyPrompt}
          onManage={() => {
            setSlashDismissed(true)
            setPromptManagerOpen(true)
          }}
        />
      ) : null}
      {draft.quotes.length > 0 ? (
        <div className={styles.quotes}>
          {draft.quotes.map((quote) => (
            <span key={quote.id} className={styles.quoteChip} title={quote.text}>
              <span className={styles.quoteText}>{quote.text}</span>
              <button
                type="button"
                aria-label="移除引用"
                onClick={() => removeDraftQuote(sessionId, quote.id)}
              >
                <IconCloseFill14 />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <DraftAttachments items={attachments} onRetry={retryFile} onRemove={removeFile} />
      {steering.length > 0 ? (
        <div className={styles.queue}>
          <span className={styles.queueCaption}>{t('queueSteer')}</span>
          {steering.map((item, index) => (
            <span key={index} className={styles.queueChip}>
              <span className={styles.queueText} title={item.text}>
                {item.text.slice(0, 50)}
              </span>
              <button
                type="button"
                className={styles.queueAction}
                onClick={() => clearSteering(sessionId)}
              >
                {t('queueRemove')}
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {queued.length > 0 ? (
        <div className={styles.queue}>
          <span className={styles.queueCaption}>{t('queued')}</span>
          {queued.map((item, index) => (
            <span key={index} className={styles.queueChip}>
              <span className={styles.queueText} title={item.text}>
                {index + 1}. {item.text.slice(0, 50)}
              </span>
              <button
                type="button"
                className={styles.queueAction}
                onClick={() => sendQueuedNow(sessionId, index)}
              >
                {t('queueSendNow')}
              </button>
              <button
                type="button"
                className={styles.queueAction}
                onClick={() => {
                  const restored = takeBackQueuedDraft(sessionId, index)
                  if (restored) {
                    setDraft(sessionId, restored)
                    requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }))
                  }
                }}
              >
                {t('queueTakeBack')}
              </button>
              <button
                type="button"
                className={styles.queueAction}
                aria-label={t('queueRemove')}
                onClick={() => removeQueuedDraft(sessionId, index)}
              >
                <IconCloseFill14 />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {voice.status !== 'idle' ? (
        <div className={styles.asrBar} role="status" aria-live="polite">
          <div className={styles.asrInfo}>
            <span className={styles.asrPulse} aria-hidden="true" />
            <span>
              {t(voice.status === 'recording' ? 'asrListening' : 'asrTranscribing')}
              {' · '}
              {asrProvider === 'local'
                ? 'SenseVoice'
                : asrProvider === 'deepseek'
                  ? 'DeepSeek ASR'
                  : 'OpenAI ASR'}
              {' · '}
              {String(Math.floor(voice.seconds / 60)).padStart(2, '0')}:
              {String(voice.seconds % 60).padStart(2, '0')}
            </span>
            <span className={styles.asrEq} aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>
          <div className={styles.asrActions}>
            <button type="button" onClick={voice.cancel}>
              {t('cancel')}
            </button>
            <button
              type="button"
              className={styles.asrFinish}
              disabled={voice.status !== 'recording'}
              onClick={() => void voice.toggle()}
            >
              {t('asrFinish')}
            </button>
          </div>
        </div>
      ) : null}
      <div className={styles.meterRow}>
        <ContextMeter sessionId={sessionId} />
      </div>
      <div
        className={styles.shell}
        data-clawd-composer="true"
        data-typing={text.trim() ? 'true' : 'false'}
        data-launching={launching ? 'true' : 'false'}
      >
        <div
          className={clsx(styles.wrapper, sessionId === null ? styles.home : styles.session)}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              textareaRef.current?.focus({ preventScroll: true })
            }
          }}
        >
          <div className={styles.textareaWrapper}>
            <ComposerTextarea
              sessionId={sessionId}
              externalText={text}
              textareaRef={textareaRef}
              className={clsx(styles.textarea, recording && isMobile && styles.textareaHidden)}
              placeholder={t('chatInputPlaceholderChat')}
              // 原生 App / 触控设备不自动聚焦，避免一打开就弹出键盘
              autoFocus={caps.allowAutoFocus}
              disabled={importingHistory}
              isIosSafari={caps.isIosSafari}
              flushRef={composerFlushRef}
              onCommitText={(value, caret) => {
                setText(value)
                // 单聊无 @ 提及功能，仅群聊需要跟踪光标位置
                if (participants.length > 0) {
                  setCaret(caret)
                }
                setSlashDismissed(false)
                setMentionDismissed(false)
              }}
              onCaretChange={(caret) => {
                if (participants.length > 0) {
                  setCaret(caret)
                }
              }}
              onKeyDown={(event) => {
                if (mentionOpen && !event.nativeEvent.isComposing) {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault()
                    setMentionIndex((index) => (index + 1) % mentionOptions.length)
                    return
                  }
                  if (event.key === 'ArrowUp') {
                    event.preventDefault()
                    setMentionIndex(
                      (index) => (index - 1 + mentionOptions.length) % mentionOptions.length
                    )
                    return
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    setMentionDismissed(true)
                    return
                  }
                  if (event.key === 'Enter' && !event.shiftKey) {
                    const option = mentionOptions[mentionIndex]
                    if (option) {
                      event.preventDefault()
                      applyMention(option)
                      return
                    }
                  }
                }
                if (slashOpen) {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault()
                    setPromptIndex((index) =>
                      slashPrompts.length === 0 ? 0 : (index + 1) % slashPrompts.length
                    )
                    return
                  }
                  if (event.key === 'ArrowUp') {
                    event.preventDefault()
                    setPromptIndex((index) =>
                      slashPrompts.length === 0
                        ? 0
                        : (index - 1 + slashPrompts.length) % slashPrompts.length
                    )
                    return
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    setSlashDismissed(true)
                    return
                  }
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    const prompt = slashPrompts[promptIndex]
                    if (prompt) {
                      event.preventDefault()
                      applyPrompt(prompt)
                      return
                    }
                  }
                }
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  send()
                }
              }}
              onPaste={(event) => {
                const files = Array.from(event.clipboardData.files)
                if (files.length > 0) {
                  event.preventDefault()
                  acceptFiles(files)
                }
              }}
            />
            {recording && isMobile ? <Spectrum getAnalyser={voice.getAnalyser} /> : null}
            <div className={styles.mirror} aria-hidden>
              {`${text}\n`}
            </div>
          </div>
          <div className={styles.functionRow}>
            <div ref={togglesRef} className={styles.toggles}>
              <ThinkingStrengthSelector />
              <Tooltip content={t('deactivatedSearchTooltip')}>
                <button
                  type="button"
                  className={clsx(styles.toggle, search && styles.selected)}
                  aria-label={t('search')}
                  aria-pressed={search}
                  onClick={() => setSearch(!search)}
                >
                  <IconGlobeLanguageOutline14 />
                  <span className={styles.toggleLabel}>{t('search')}</span>
                </button>
              </Tooltip>
            </div>
            <div className={styles.right}>
              <VoiceButton
                status={voice.status}
                disabled={!voice.available}
                seconds={voice.seconds}
                onClick={() => {
                  if (
                    voice.status !== 'idle' ||
                    (!useChatStore.getState().importingHistory && ensureApiKey())
                  ) {
                    void voice.toggle()
                  }
                }}
              />
              <Menu options={attachmentOptions}>
                {({ toggle }) => (
                  <IconButton
                    size="s"
                    tone="primary"
                    icon={<IconPlusOutline16 />}
                    tooltip={t('addAttachment')}
                    disabled={importingHistory || capturing}
                    onClick={toggle}
                  />
                )}
              </Menu>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                accept={`${ACCEPT},text/*,application/octet-stream`}
                onChange={(event) => {
                  acceptFiles(Array.from(event.target.files ?? []))
                  event.target.value = ''
                }}
              />
              <input
                ref={imageInputRef}
                type="file"
                multiple
                hidden
                accept="image/*"
                onChange={(event) => {
                  acceptFiles(Array.from(event.target.files ?? []))
                  event.target.value = ''
                }}
              />
              {streaming && sessionId !== null ? (
                <button
                  type="button"
                  className={styles.stopButton}
                  aria-label={t('chatInputStopButtonTooltip')}
                  title={t('chatInputStopButtonTooltip')}
                  onClick={() => {
                    stopReadAloud()
                    stopReply(sessionId)
                  }}
                >
                  <IconCloseFill14 />
                </button>
              ) : null}
              <button
                type="button"
                className={clsx(styles.sendButton, !canSend && styles.disabled)}
                aria-label={streaming ? (agentMode ? t('queueSteer') : t('queueSend')) : t('send')}
                aria-disabled={!canSend}
                onClick={send}
              >
                <IconSendOutline16 />
              </button>
            </div>
            {dragging ? <DragMask /> : null}
          </div>
        </div>
      </div>
      <PromptManager
        open={promptManagerOpen}
        prompts={prompts}
        onClose={() => setPromptManagerOpen(false)}
        onChange={(next) => {
          setPrompts(next)
          setPromptIndex(0)
        }}
      />
    </div>
  )
}
