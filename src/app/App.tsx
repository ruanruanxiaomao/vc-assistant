import clsx from 'clsx'
import { lazy, Suspense, useEffect, useRef } from 'react'
import { useTranslate } from '../i18n/index.js'
import { SETTINGS_WRITE_ERROR_EVENT, useSettings } from '../services/settings.js'
import { useIsMobile, useMobileViewport } from './viewport.js'
import {
  bindChatPersistence,
  initChat,
  newChat,
  retrySaveSessions,
  selectSession,
  sendMessage,
  useChatStore,
} from '../services/chat/store.js'
import { setDraftText } from '../services/chat/drafts.js'
import { consumePendingTask } from '../services/taskScheduler.js'
import { removeTask } from '../services/tasks.js'
import { SearchPanel } from '../components/search/SearchPanel.js'
import { closeSearchPanel, useSearchPanel } from '../components/search/searchPanelState.js'
import { BrowserPane } from '../components/browser/BrowserPane.js'
import { collapseBrowserPane, useBrowserPaneUi } from '../services/web/browserPane.js'
import { SessionView } from '../components/session/SessionView.js'
import { MobileHeader } from '../components/session/MobileHeader.js'
import { Welcome } from '../components/session/Welcome.js'
import { ensureApiKey } from '../components/settings/settingsDialogState.js'
import { ensureBuiltinSkills } from '../services/skills/skills.js'
import { consumeMcpImports, startLocalAiServer } from '../services/bridge/localAiServer.js'
import { refreshMcpTools } from '../services/mcp/client.js'
import { executeAgentTool } from '../services/agent/tools.js'
import { consumePendingKyQuote, initKyQuoteReceiver } from '../services/bridge/kyQuote.js'
import { consumePendingShare, initShareIntentReceiver } from '../services/bridge/shareIntent.js'
import { initProjects } from '../services/projects/projects.js'
import { ProjectDialog } from '../components/projects/ProjectDialog.js'
import { SideChatPanel } from '../components/sideChat/SideChatPanel.js'
import { WorkspacePreviewDialog } from '../components/workspace/WorkspacePreviewDialog.js'
import { VoiceCallScreen } from '../components/voiceCall/VoiceCallScreen.js'
import { useVoiceCall } from '../components/voiceCall/voiceCallState.js'
import { Toast } from '../components/base/Toast.js'
import { ClawdCourier } from '../components/base/ClawdCourier.js'
import { BackgroundRipple } from '../components/base/BackgroundRipple.js'
import { AskUserDialog } from '../components/messages/AskUserDialog.js'
import { useClawd } from '../components/base/clawdState.js'
import { showToast } from '../components/base/toastState.js'
import { onUploadNotice } from '../services/attachments.js'
import { Button } from '../components/base/Button.js'
import { ErrorBoundary } from '../components/base/ErrorBoundary.js'
import { stopReadAloud } from '../services/speech/readAloud.js'
import { CollapsedSider } from '../components/sider/CollapsedSider.js'
import { closeMobileSider, useMobileSider } from '../components/sider/mobileSiderState.js'
import { MobileSider, Sider } from '../components/sider/Sider.js'
import { closeWorkspace, useWorkspaceDialog } from '../components/workspace/workspaceDialogState.js'
import { closeAppPage, useAppPage } from '../components/navigation/appPageState.js'
import styles from './App.module.css'

const FeatureCenter = lazy(() =>
  import('../components/features/FeatureCenter.js').then((module) => ({
    default: module.FeatureCenter,
  }))
)
const WorkspaceDialog = lazy(() =>
  import('../components/workspace/WorkspaceDialog.js').then((module) => ({
    default: module.WorkspaceDialog,
  }))
)
const GroupSettingsPage = lazy(() =>
  import('../components/sider/GroupSettingsPage.js').then((module) => ({
    default: module.GroupSettingsPage,
  }))
)
const SettingsDialog = lazy(() =>
  import('../components/settings/SettingsDialog.js').then((module) => ({
    default: module.SettingsDialog,
  }))
)

/**
 * 排空 MCP 通道收到的 KY 导入包（本机连接器 /mcp 的 ky_import_bundle 工具写入队列），
 * 逐个复用 import_ky_bundle 工具完成导入；同时消费待处理的 KY 引用。
 * 启动与切前台时调用；单条失败不阻塞其余条目。
 */
let kyImportDraining = false

const drainPendingKyImports = async (): Promise<void> => {
  if (kyImportDraining) {
    return
  }
  kyImportDraining = true
  try {
    const payloads = await consumeMcpImports().catch(() => [] as string[])
    let notes = 0
    let failed = 0
    for (const json of payloads) {
      try {
        const result = await executeAgentTool(
          'import_ky_bundle',
          JSON.stringify({ json }),
          { searchEnabled: false, searchApiKey: null },
          new AbortController().signal
        )
        const parsed = JSON.parse(result) as { imported?: { notes?: number } }
        notes += parsed.imported?.notes ?? 0
      } catch {
        failed += 1
        // 单条导入失败（格式问题等）不阻塞队列其余条目与引用消费，避免反复重试同一坏包。
      }
    }
    if (payloads.length > 0) {
      if (notes > 0) {
        showToast(`已从 KY 同步：${notes} 份资料`)
      } else if (failed === 0) {
        showToast('已检查 KY 数据：没有新的资料')
      }
      if (failed > 0) {
        showToast(`有 ${failed} 条 KY 数据导入失败，请重新从 KY 导出`)
      }
    }
    await consumePendingKyQuote()
  } finally {
    kyImportDraining = false
  }
}

export const App = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  // 移动端侧边栏以独立抽屉管理开合状态
  const siderCollapsed = useSettings((state) => state.siderCollapsed) && !isMobile
  const ready = useChatStore((state) => state.ready)
  const initError = useChatStore((state) => state.initError)
  const saveError = useChatStore((state) => Object.values(state.sessionSaveErrors).some(Boolean))
  const importingHistory = useChatStore((state) => state.importingHistory)
  const activeId = useChatStore((state) => state.activeId)
  const hasActiveSession = useChatStore(
    (state) => state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
  )
  const sessionLoadError = useChatStore((state) =>
    state.activeId === null ? false : state.sessionLoadErrors[state.activeId] === true
  )
  const frameRef = useMobileViewport(isMobile)
  const streaming = useChatStore((state) =>
    state.activeId === null ? false : Object.hasOwn(state.streaming, state.activeId)
  )
  const voiceCallOpen = useVoiceCall((state) => state.open)
  const mobileSiderOpen = useMobileSider((state) => state.open)
  const workspaceTab = useWorkspaceDialog((state) => state.initialTab)
  const appPage = useAppPage((state) => state.page)
  const clawdMode = useClawd((state) => state.mode)
  const browserPaneExpanded = useBrowserPaneUi((state) => state.open && !state.collapsed)
  const searchEntry = useSearchPanel((state) => state.entry)
  const pendingTaskRunning = useRef(false)

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  useEffect(() => {
    document.body.dataset.clawdMode = clawdMode
  }, [clawdMode])

  // 文件数、存储空间达到上限时，附件上只显示「上传失败」，原因用 toast 说明
  useEffect(() => onUploadNotice(showToast), [])
  useEffect(bindChatPersistence, [])
  useEffect(() => {
    const onSettingsWriteError = () => showToast(t('settingsSaveFailed'))
    window.addEventListener(SETTINGS_WRITE_ERROR_EVENT, onSettingsWriteError)
    return () => window.removeEventListener(SETTINGS_WRITE_ERROR_EVENT, onSettingsWriteError)
  }, [t])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        closeAppPage()
        newChat()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // 搜索结果面板只属于当前会话
  useEffect(closeSearchPanel, [activeId])
  // 内置浏览器打开时收起搜索面板，两个右栏不同时挤在右侧
  useEffect(() => {
    if (browserPaneExpanded) {
      closeSearchPanel()
    }
  }, [browserPaneExpanded])
  // 反向互斥：用户从正文打开搜索结果时收起内置浏览器，避免右侧两栏同时挤占。
  useEffect(() => {
    if (!searchEntry) {
      return
    }
    const ui = useBrowserPaneUi.getState()
    if (ui.open && !ui.collapsed) {
      collapseBrowserPane()
    }
  }, [searchEntry])
  // 切换会话时停止朗读
  useEffect(stopReadAloud, [activeId])
  // 选中或新建会话后回到聊天页；移动端同时收起抽屉。
  useEffect(closeAppPage, [activeId])
  useEffect(closeMobileSider, [activeId, isMobile])
  useEffect(() => {
    if (isMobile && appPage !== 'chat') {
      closeMobileSider()
    }
  }, [appPage, isMobile])

  useEffect(() => {
    void initChat()
    void initProjects()
    void ensureBuiltinSkills().catch(() => {
      // Web 端或插件不可用时跳过内置技能初始化。
    })
    void startLocalAiServer().catch(() => {
      // 非安卓端或插件不可用时跳过本机连接器。
    })
    void refreshMcpTools().catch(() => {
      // MCP 服务器未配置或不可达时跳过（设置里启用后会自动刷新）。
    })
    // 首次打开先在设置里输入 API Key
    ensureApiKey()
  }, [])

  useEffect(() => {
    const runPendingTask = async () => {
      if (!ready || pendingTaskRunning.current) {
        return
      }
      pendingTaskRunning.current = true
      try {
        const task = await consumePendingTask()
        if (task?.id && task.prompt) {
          const targetSessionId = useChatStore.getState().activeId
          closeWorkspace()
          setDraftText(targetSessionId, task.prompt)
          if (!task.repeat || task.repeat === 'once') {
            removeTask(task.id)
          }
          showToast(task.title ? `定时任务：${task.title}` : '定时任务已触发')
          if (!sendMessage(targetSessionId)) {
            showToast('定时任务已打开，但消息未发送，请检查 API 设置')
          }
        }
      } finally {
        pendingTaskRunning.current = false
      }
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void runPendingTask()
        void drainPendingKyImports()
        void consumePendingShare()
      }
    }
    const onScheduledTask = () => void runPendingTask()
    void runPendingTask()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    window.addEventListener('scheduled-task', onScheduledTask)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      window.removeEventListener('scheduled-task', onScheduledTask)
    }
  }, [ready])

  useEffect(() => {
    if (!ready) {
      return
    }
    void drainPendingKyImports()
    void consumePendingShare()
    // MCP 通道随时可能投递导入包/引用：前台时定时排空（队列为空时仅一次原生调用，开销可忽略）。
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void drainPendingKyImports()
      }
    }, 15_000)
    const unlisten = initKyQuoteReceiver()
    const unlistenShare = initShareIntentReceiver()
    return () => {
      window.clearInterval(timer)
      unlisten()
      unlistenShare()
    }
  }, [ready])

  return (
    <>
      <div ref={frameRef} className={styles.frame}>
        {isMobile ? <MobileSider /> : siderCollapsed ? null : <Sider />}
        <main className={clsx(styles.main, isMobile && mobileSiderOpen && styles.mainDrawerOpen)}>
          {saveError ? (
            <div className={styles.saveError} role="alert">
              <span>{t('sessionSaveFailed')}</span>
              <Button
                variant="outlined"
                size="s"
                disabled={importingHistory}
                onClick={retrySaveSessions}
              >
                {t('retry')}
              </Button>
            </div>
          ) : null}
          <div className={styles.content}>
            {siderCollapsed ? <CollapsedSider /> : null}
            <div
              className={clsx(styles.chatLayer, appPage !== 'chat' && styles.chatLayerHidden)}
              aria-hidden={appPage !== 'chat'}
            >
              {!ready || (activeId !== null && !hasActiveSession) ? (
                <div className={styles.loadingView}>
                  {isMobile ? <MobileHeader sessionId={activeId} /> : null}
                  <div className={styles.loadingState} role="status" aria-live="polite">
                    <span>
                      {(!ready ? initError : sessionLoadError)
                        ? t(!ready ? 'sessionListLoadFailed' : 'sessionLoadFailed')
                        : t('sessionLoading')}
                    </span>
                    {(!ready ? initError : sessionLoadError) ? (
                      <Button
                        variant="outlined"
                        size="m"
                        onClick={() => {
                          if (!ready) {
                            void initChat()
                          } else if (activeId !== null) {
                            selectSession(activeId)
                          }
                        }}
                      >
                        {t('retry')}
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : activeId !== null ? (
                <ErrorBoundary resetKey={activeId}>
                  <SessionView
                    sessionId={activeId}
                    streaming={streaming}
                    siderCollapsed={siderCollapsed}
                  />
                </ErrorBoundary>
              ) : (
                <Welcome />
              )}
            </div>
            {appPage !== 'chat' ? (
              <Suspense fallback={null}>
                {appPage === 'features' ? (
                  <FeatureCenter />
                ) : appPage === 'workspace' ? (
                  <WorkspaceDialog open initialTab={workspaceTab} onClose={closeWorkspace} />
                ) : appPage === 'group' ? (
                  <GroupSettingsPage />
                ) : (
                  <SettingsDialog />
                )}
              </Suspense>
            ) : null}
          </div>
        </main>
        {appPage === 'chat' && !voiceCallOpen ? <BrowserPane /> : null}
        <SearchPanel />
      </div>
      {voiceCallOpen ? <VoiceCallScreen /> : null}
      <BackgroundRipple />
      <Toast />
      <AskUserDialog />
      <ProjectDialog />
      <SideChatPanel />
      <WorkspacePreviewDialog />
      <ClawdCourier />
    </>
  )
}
