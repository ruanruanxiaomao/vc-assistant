import clsx from 'clsx'
import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  IconBrowseOutline16,
  IconClawd64,
  IconDataOutline16,
  IconPalette16,
  IconPanelLeftOutline16,
  IconSettingsOutline16,
  IconSparkles16,
  NewChatIcon,
} from '../base/icons.js'
import { setSiderCollapsed } from '../../services/settings.js'
import { groupSessions } from '../../services/chat/sessionGroups.js'
import {
  newChat,
  removeSession,
  selectSession,
  startTemporaryChat,
  useChatStore,
} from '../../services/chat/store.js'
import { useProjects } from '../../services/projects/projects.js'
import { openNewProject, openProjectDialog } from '../projects/projectDialogState.js'
import { useTasks } from '../../services/tasks.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { closeMobileSider, useMobileSider } from './mobileSiderState.js'
import { SessionItem } from './SessionItem.js'
import { SessionSearch } from './SessionSearch.js'
import { openGroupSettings } from './groupSettingsState.js'
import { ThemeSwitcher } from './ThemeSwitcher.js'
import { openWorkspace } from '../workspace/workspaceDialogState.js'
import { openFeatureCenter } from '../features/featureCenterState.js'
import { closeAppPage } from '../navigation/appPageState.js'
import styles from './Sider.module.css'

/** 展开的侧边栏：名称与收起按钮、开启新对话、按时间分组的会话列表、底部设置；移动端放在抽屉里，收起按钮关闭抽屉 */
export const Sider = ({ mobile = false }: { mobile?: boolean }) => {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const taskCount = useTasks((state) => state.tasks.length)
  const projects = useProjects((state) => state.projects)
  const [now, setNow] = useState(Date.now)
  const projectCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const session of sessions) {
      if (session.projectId) {
        counts.set(session.projectId, (counts.get(session.projectId) ?? 0) + 1)
      }
    }
    return counts
  }, [sessions])
  const visibleSessions = useMemo(() => {
    const projectIds = new Set(projects.map((project) => project.id))
    return sessions.filter((session) => !session.projectId || !projectIds.has(session.projectId))
  }, [sessions, projects])
  const groups = useMemo(() => groupSessions(visibleSessions, now, t), [visibleSessions, now, t])
  const [deleting, setDeleting] = useState<SessionSummary | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  const [query, setQuery] = useState('')
  const searching = query.trim().length > 0

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const midnight = new Date(time).setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
      <div className={styles.top}>
        <div className={styles.brand}>
          <span className={styles.brandIcon}>
            <IconClawd64 />
          </span>
          <span className={styles.brandText}>
            <span className={styles.brandTitle}>
              <span className={styles.appName}>{t('appName')}</span>
              <span className={styles.brandBadge}>Claude</span>
            </span>
            <span className={styles.brandSubtitle}>com.vcassistant</span>
          </span>
        </div>
        <IconButton
          size="m"
          icon={<IconPanelLeftOutline16 />}
          tooltip={t('collapseSiderbarButton')}
          tooltipPlacement="bottom"
          onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
        />
      </div>
      <button
        type="button"
        className={styles.newChat}
        onClick={() => {
          closeAppPage()
          newChat()
          closeMobileSider()
        }}
      >
        <span className={styles.newChatIcon}>
          <NewChatIcon />
        </span>
        {t('newChat')}
      </button>
      <div className={styles.navStack}>
        <button
          type="button"
          className={clsx(styles.settings, styles.workspaceEntry)}
          onClick={() => {
            closeAppPage()
            startTemporaryChat()
            closeMobileSider()
          }}
        >
          <span className={styles.settingsIcon}>
            <IconDataOutline16 />
          </span>
          <span className={styles.settingsLabel}>{t('temporaryChat')}</span>
        </button>
        <button
          type="button"
          className={clsx(styles.settings, styles.workspaceEntry)}
          onClick={() => {
            closeAppPage()
            openGroupSettings({ kind: 'create' })
            closeMobileSider()
          }}
        >
          <span className={styles.settingsIcon}>
            <IconSparkles16 />
          </span>
          <span className={styles.settingsLabel}>{t('newGroupChat')}</span>
        </button>
        <button
          type="button"
          className={clsx(styles.settings, styles.workspaceEntry)}
          onClick={() => {
            openFeatureCenter()
            closeMobileSider()
          }}
        >
          <span className={styles.settingsIcon}>
            <IconPalette16 />
          </span>
          <span className={styles.settingsLabel}>功能中心</span>
        </button>
        <button
          type="button"
          className={clsx(styles.settings, styles.workspaceEntry)}
          onClick={() => {
            openWorkspace('files')
            closeMobileSider()
          }}
        >
          <span className={styles.settingsIcon}>
            <IconBrowseOutline16 />
          </span>
          <span className={styles.settingsLabel}>知识库</span>
        </button>
        <button
          type="button"
          className={clsx(styles.settings, styles.workspaceEntry)}
          onClick={() => {
            openWorkspace('tasks')
            closeMobileSider()
          }}
        >
          <span className={styles.settingsIcon}>
            <IconDataOutline16 />
          </span>
          <span className={styles.settingsLabel}>定时任务</span>
          {taskCount > 0 ? <span className={styles.navBadge}>{taskCount}</span> : null}
        </button>
      </div>
      <div className={styles.listWrap}>
        <SessionSearch
          query={query}
          onQueryChange={setQuery}
          activeId={activeId}
          onPick={(id) => {
            selectSession(id)
            setQuery('')
            closeAppPage()
            closeMobileSider()
          }}
        />
        {searching ? null : (
          <div className={styles.projects}>
            <div className={styles.projectsHeader}>
              <span>{t('projects')}</span>
              {projects.length > 0 ? (
                <button
                  type="button"
                  className={styles.projectsNew}
                  onClick={() => {
                    openNewProject()
                    closeMobileSider()
                  }}
                >
                  ＋ {t('newProject')}
                </button>
              ) : null}
            </div>
            {projects.length === 0 ? (
              <button
                type="button"
                className={styles.projectEmpty}
                onClick={() => {
                  openNewProject()
                  closeMobileSider()
                }}
              >
                ＋ {t('newProject')}
              </button>
            ) : (
              <div className={styles.projectList}>
                {projects.map((project) => (
                  <button
                    key={project.id}
                    type="button"
                    className={styles.projectItem}
                    onClick={() => {
                      openProjectDialog(project.id)
                      closeMobileSider()
                    }}
                  >
                    <span className={styles.projectIcon}>
                      <IconDataOutline16 />
                    </span>
                    <span className={styles.projectName}>{project.name}</span>
                    <span className={styles.projectCount}>
                      {projectCounts.get(project.id) ?? 0}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {searching ? null : (
          <div className={styles.list} onClick={closeAppPage}>
            {groups.length === 0 ? (
              <div className={styles.emptyState}>暂无会话，开始一段新对话吧。</div>
            ) : (
              groups.map((group) => (
                <div key={group.key} className={styles.section}>
                  <div className={styles.sectionHeader}>{group.label}</div>
                  {group.sessions.map((session) => (
                    <SessionItem
                      key={session.id}
                      session={session}
                      active={session.id === activeId}
                      onDelete={() => setDeleting(session)}
                    />
                  ))}
                </div>
              ))
            )}
          </div>
        )}
      </div>
      <div className={styles.bottom}>
        <ThemeSwitcher />
        <button
          type="button"
          className={styles.settings}
          onClick={() => {
            openSettings('appearance')
            closeMobileSider()
          }}
        >
          <span className={styles.settingsIcon}>
            <IconSettingsOutline16 />
          </span>
          <span className={styles.settingsLabel}>{t('settings')}</span>
        </button>
      </div>
      {deleting ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
          onClose={() => {
            if (!deletePending) {
              setDeleting(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={deletePending} onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deletePending}
                onClick={async () => {
                  setDeletePending(true)
                  try {
                    if (await removeSession(deleting.id)) {
                      setDeleting(null)
                    } else {
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
                    }
                  } finally {
                    setDeletePending(false)
                  }
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('deleteSessionWithFilesDescription')}
        </Modal>
      ) : null}
    </div>
  )
}

/** 移动端抽屉：浮在页面上方，点空白区域关闭。 */
export const MobileSider = () => {
  const open = useMobileSider((state) => state.open)
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(open)

  useEffect(() => {
    if (open) {
      setMounted(true)
      const frame = requestAnimationFrame(() => setVisible(true))
      return () => cancelAnimationFrame(frame)
    }
    setVisible(false)
    const timer = window.setTimeout(() => setMounted(false), 300)
    return () => window.clearTimeout(timer)
  }, [open])

  if (!mounted) {
    return null
  }
  return (
    <>
      <div
        className={clsx(styles.drawerMask, visible && styles.drawerMaskVisible)}
        onClick={closeMobileSider}
      />
      <div className={clsx(styles.drawer, visible && styles.drawerVisible)}>
        <Sider mobile />
      </div>
    </>
  )
}
