import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { setSessionProject, useChatStore } from '../../services/chat/store.js'
import { createProject, useProjects } from '../../services/projects/projects.js'
import { openNewProject, openProjectDialog } from '../projects/projectDialogState.js'
import { Button } from '../base/Button.js'
import { IconFolderOutline16 } from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import picker from '../chatInput/ToolPicker.module.css'
import styles from './SessionWorkspaceButton.module.css'

const textOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** 项目工作区入口：手机文件夹由项目持有；未加入项目的会话在这里加入或新建项目。 */
export const SessionWorkspaceButton = ({
  sessionId,
  compact = false,
}: {
  sessionId: string | null
  compact?: boolean
}) => {
  const t = useTranslate()
  const projectId = useChatStore((state) =>
    sessionId && Object.hasOwn(state.sessionCache, sessionId)
      ? state.sessionCache[sessionId]?.projectId
      : undefined
  )
  const sessionTitle = useChatStore((state) =>
    sessionId && Object.hasOwn(state.sessionCache, sessionId)
      ? (state.sessionCache[sessionId]?.title ?? '')
      : ''
  )
  const project = useProjects((state) =>
    projectId ? state.projects.find((item) => item.id === projectId) : undefined
  )
  const projects = useProjects((state) => state.projects)
  const [open, setOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mountCount = project?.mountIds?.length ?? 0

  useEffect(() => {
    setOpen(false)
    setError('')
    setNewName('')
  }, [sessionId])

  const openWorkspace = () => {
    if (project) {
      openProjectDialog(project.id)
      return
    }
    setError('')
    setNewName(sessionId ? sessionTitle : '')
    setOpen(true)
  }

  const createAndJoin = async () => {
    if (busy || !sessionId) {
      return
    }
    setBusy(true)
    setError('')
    try {
      const created = await createProject(newName || sessionTitle || '', '')
      setSessionProject(sessionId, created.id)
      setOpen(false)
      showToast(`已新建项目「${created.name}」并移入当前会话`)
      openProjectDialog(created.id)
    } catch (caught) {
      setError(textOf(caught))
    } finally {
      setBusy(false)
    }
  }

  const joinProject = (target: { id: string; name: string }) => {
    if (busy || !sessionId) {
      return
    }
    setBusy(true)
    setError('')
    try {
      setSessionProject(sessionId, target.id)
      setOpen(false)
      showToast(`已移入项目「${target.name}」`)
      openProjectDialog(target.id)
    } catch (caught) {
      setError(textOf(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className={clsx(
          picker.button,
          compact && picker.compact,
          mountCount > 0 && picker.active
        )}
        aria-label="项目工作区"
        aria-haspopup={project ? 'dialog' : undefined}
        aria-expanded={project ? undefined : open}
        title={
          project
            ? `项目「${project.name}」工作区`
            : '项目工作区（手机文件夹按项目管理）'
        }
        onClick={openWorkspace}
      >
        <IconFolderOutline16 />
        {!compact ? <span>工作区</span> : null}
        {mountCount > 0 ? <span className={picker.badge}>{mountCount}</span> : null}
      </button>

      {open ? (
        <Modal
          title="项目工作区"
          closable
          className={styles.dialog}
          onClose={() => setOpen(false)}
          footer={
            <Button variant="outlined" size="m" onClick={() => setOpen(false)}>
              {t('close')}
            </Button>
          }
        >
          <div className={styles.explanation}>
            手机文件夹按项目管理：一个项目可挂载多个只读手机文件夹，项目内所有会话共享；不会写入、删除或移动手机文件，也不会获得其他目录的访问权限。
            {sessionId === null
              ? '请先选择或新建项目，再在项目中开始对话。'
              : '当前会话尚未加入项目。'}
          </div>

          {error ? (
            <div className={styles.error} role="alert">
              {error}
            </div>
          ) : null}

          {sessionId !== null ? (
            <section className={styles.section}>
              <h3>新建项目并把当前会话移入</h3>
              <div className={styles.formRow}>
                <input
                  value={newName}
                  maxLength={80}
                  placeholder={sessionTitle || t('projectNamePlaceholder')}
                  aria-label="新项目名称"
                  disabled={busy}
                  onChange={(event) => setNewName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                      event.preventDefault()
                      void createAndJoin()
                    }
                  }}
                />
                <Button
                  size="s"
                  disabled={busy}
                  onClick={() => void createAndJoin()}
                >
                  {busy ? '正在创建…' : '新建并移入'}
                </Button>
              </div>
            </section>
          ) : (
            <div className={styles.welcomeAction}>
              <Button
                variant="outlined"
                size="s"
                onClick={() => {
                  setOpen(false)
                  openNewProject()
                }}
              >
                新建项目
              </Button>
            </div>
          )}

          <section className={styles.section}>
            <h3>{sessionId !== null ? '加入已有项目' : '打开已有项目'}</h3>
            {projects.length === 0 ? (
              <div className={styles.empty}>还没有项目。</div>
            ) : (
              <div className={styles.list}>
                {projects.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={styles.projectRow}
                    disabled={busy}
                    onClick={() => {
                      if (sessionId === null) {
                        setOpen(false)
                        openProjectDialog(item.id)
                      } else {
                        joinProject(item)
                      }
                    }}
                  >
                    <span className={styles.projectName}>{item.name}</span>
                    <span className={styles.projectMeta}>
                      {item.mountIds?.length ?? 0} 个手机文件夹 · {item.paths.length} 条资料路径
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </Modal>
      ) : null}
    </>
  )
}
