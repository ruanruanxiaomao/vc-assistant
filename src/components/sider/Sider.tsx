import clsx from 'clsx'
import { memo, useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  IconAppsOutline16,
  IconBookOutline16,
  IconChevronDownOutline14,
  IconCat64,
  IconClockOutline16,
  IconFolderOutline16,
  IconGhostOutline16,
  IconMoonOutline16,
  IconPanelLeftOutline16,
  IconSettingsOutline16,
  IconSunOutline16,
  IconUsersOutline16,
  NewChatIcon,
} from '../base/icons.js'
import { useTheme } from '../../app/theme.js'
import { setSiderCollapsed, setThemePreference } from '../../services/settings.js'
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
import { Menu, type MenuOption } from '../base/Menu.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { closeMobileSider, useMobileSider } from './mobileSiderState.js'
import { SessionItem } from './SessionItem.js'
import { SessionSearch } from './SessionSearch.js'
import { openGroupSettings } from './groupSettingsState.js'
import { openWorkspace } from '../workspace/workspaceDialogState.js'
import { openFeatureCenter } from '../features/featureCenterState.js'
import { closeAppPage } from '../navigation/appPageState.js'
import { pauseBrowserOverlay } from '../../services/web/browserPane.js'
import styles from './Sider.module.css'

/** 展开的侧边栏：名称与收起按钮、开启新对话、按时间分组的会话列表、底部设置；移动端放在抽屉里，收起按钮关闭抽屉 */
export const Sider = memo(function Sider({ mobile = false }: { mobile?: boolean }) {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const taskCount = useTasks((state) => state.tasks.length)
  const projects = useProjects((state) => state.projects)
  const theme = useTheme()
  const nextTheme = theme === 'dark' ? 'light' : 'dark'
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

  const newChatOptions = useMemo<MenuOption[]>(
    () => [
      {
        key: 'temporary',
        label: t('temporaryChat'),
        icon: <IconGhostOutline16 />,
        onSelect: () => {
          closeAppPage()
          startTemporaryChat()
          closeMobileSider()
        },
      },
      {
        key: 'group',
        label: t('newGroupChat'),
        icon: <IconUsersOutline16 />,
        onSelect: () => {
          closeAppPage()
          openGroupSettings({ kind: 'create' })
          closeMobileSider()
        },
      },
      {
        key: 'tasks',
        label: `${t('scheduledTasks')}${taskCount > 0 ? ` · ${taskCount}` : ''}`,
        icon: <IconClockOutline16 />,
        onSelect: () => {
          closeAppPage()
          openWorkspace('tasks')
          closeMobileSider()
        },
      },
    ],
    [t, taskCount]
  )

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
      <div className={styles.top}>
        <div className={styles.brand}>
          <span className={styles.brandIcon}>
            <IconCat64 />
          </span>
          <span className={styles.brandText}>
            <span className={styles.appName}>{t('appName')}</span>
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
      <div className={styles.newChatRow}>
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
        <Menu options={newChatOptions}>
          {({ toggle }) => (
            <button
              type="button"
              className={styles.newChatMenuButton}
              aria-label={t('moreNewChatOptions')}
              title={t('moreNewChatOptions')}
              onClick={toggle}
            >
              <IconChevronDownOutline14 />
            </button>
          )}
        </Menu>
      </div>
      <div className={styles.navStack}>
        <button
          type="button"
          className={clsx(styles.settings, styles.workspaceEntry)}
          onClick={() => {
            openWorkspace('files')
            closeMobileSider()
          }}
        >
          <span className={styles.settingsIcon}>
            <IconBookOutline16 />
          </span>
          <span className={styles.settingsLabel}>{t('knowledgeBase')}</span>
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
            <IconAppsOutline16 />
          </span>
          <span className={styles.settingsLabel}>{t('featureCenter')}</span>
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
                      <IconFolderOutline16 />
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
              <div className={styles.emptyState}>
                <svg className={styles.emptySketch} viewBox="0 0 48 48" aria-hidden="true">
                  <path d="M14 7h13l7 7v25a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z" />
                  <path d="M27 7v7h7" />
                  <path d="M17 21h11M17 26h8M17 31h5" />
                  <path d="M30.5 35.5l8.5-8.5 3 3-8.5 8.5-3.8.8z" />
                  <path d="M37.5 27.5l3 3" />
                </svg>
                <span>{t('siderEmptySessions')}</span>
              </div>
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
        <div className={styles.bottomRow}>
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
          <button
            type="button"
            className={styles.themeToggle}
            onClick={() => setThemePreference(nextTheme)}
            aria-label={nextTheme === 'dark' ? '切换到深色主题' : '切换到浅色主题'}
            title={nextTheme === 'dark' ? '切换到深色主题' : '切换到浅色主题'}
          >
            {theme === 'dark' ? <IconSunOutline16 /> : <IconMoonOutline16 />}
          </button>
        </div>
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
})

/** 移动端抽屉：浮在页面上方，点空白区域关闭。 */
export const MobileSider = () => {
  const open = useMobileSider((state) => state.open)
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(open)

  // 抽屉挂载期间（含收起动画）都暂停原生浏览器浮层，避免盖住抽屉。
  useEffect(() => {
    if (!mounted) {
      return
    }
    return pauseBrowserOverlay()
  }, [mounted])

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
