import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  createProjectSession,
  removeSession,
  selectSession,
  useChatStore,
} from '../../services/chat/store.js'
import type { Project, SessionSummary } from '../../services/chat/types.js'
import {
  createProject,
  removeProject,
  updateProject,
  useProjects,
} from '../../services/projects/projects.js'
import { listWorkspaceFiles } from '../../services/agent/tools.js'
import { normalizeWorkspacePath } from '../../services/workspacePath.js'
import { WorkspaceMountsPanel } from '../workspace/WorkspaceMountsPanel.js'
import { WorkspacePathPicker } from './WorkspacePathPicker.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { closeProjectDialog, useProjectDialog } from './projectDialogState.js'
import styles from './ProjectDialog.module.css'

export const ProjectDialog = () => {
  const open = useProjectDialog((state) => state.open)
  const projectId = useProjectDialog((state) => state.projectId)
  const creating = useProjectDialog((state) => state.creating)
  const project = useProjects((state) =>
    projectId ? state.projects.find((item) => item.id === projectId) : undefined
  )
  if (!open || (!creating && !project)) {
    return null
  }
  return (
    <ProjectDialogContent
      key={creating ? 'new' : (project?.id ?? 'none')}
      project={creating ? null : (project ?? null)}
    />
  )
}

const ProjectDialogContent = ({ project }: { project: Project | null }) => {
  const t = useTranslate()
  const [name, setName] = useState(project?.name ?? '')
  const [description, setDescription] = useState(project?.description ?? '')
  const [pathInput, setPathInput] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [readingFiles, setReadingFiles] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deletingSession, setDeletingSession] = useState<SessionSummary | null>(null)
  const [deleteSessionPending, setDeleteSessionPending] = useState(false)
  const sessions = useChatStore((state) => state.sessions)
  const projectSessions = project
    ? sessions.filter((session) => session.projectId === project.id)
    : []

  useEffect(() => {
    if (!project) {
      return
    }
    let alive = true
    void listWorkspaceFiles('reading')
      .then((result) => {
        if (alive) {
          setReadingFiles(
            result.entries
              .filter((entry) => entry.type === 'file')
              .map((entry) => entry.path)
              .slice(0, 30)
          )
        }
      })
      .catch(() => {
        // 工作区尚不可用或 reading/ 为空时，仍可手动填写路径。
      })
    return () => {
      alive = false
    }
  }, [project])

  const create = async () => {
    if (!name.trim() || busy) {
      return
    }
    setBusy(true)
    setError('')
    try {
      const created = await createProject(name, description)
      useProjectDialog.setState({ open: true, projectId: created.id, creating: false })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    if (!project || busy) {
      return
    }
    setBusy(true)
    setError('')
    try {
      await updateProject(project.id, { name, description })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const savePaths = async (paths: string[]) => {
    if (!project || busy) {
      return
    }
    setBusy(true)
    setError('')
    try {
      await updateProject(project.id, { name, description, paths })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const saveMounts = async (mountIds: string[]) => {
    if (!project || busy) {
      return
    }
    setBusy(true)
    setError('')
    try {
      await updateProject(project.id, { name, description, mountIds })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const addPath = (raw: string) => {
    if (!project) {
      return
    }
    let normalized: string
    try {
      normalized = normalizeWorkspacePath(raw)
    } catch {
      setError(t('projectPathInvalid'))
      return
    }
    if (!normalized) {
      return
    }
    if (project.paths.includes(normalized)) {
      setPathInput('')
      return
    }
    setPathInput('')
    void savePaths([...project.paths, normalized])
  }

  return (
    <>
      <Modal
        title={project ? project.name : t('newProject')}
        onClose={closeProjectDialog}
        closable
        className={styles.dialog}
        mainClassName={styles.main}
        footer={
          project ? (
            <>
              <Button variant="outlined" onClick={closeProjectDialog}>
                {t('close')}
              </Button>
              <Button disabled={busy || !name.trim()} onClick={() => void save()}>
                {t('projectSave')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outlined" onClick={closeProjectDialog}>
                {t('cancel')}
              </Button>
              <Button disabled={busy || !name.trim()} onClick={() => void create()}>
                {busy ? t('projectCreating') : t('newProject')}
              </Button>
            </>
          )
        }
      >
      <div className={styles.fields}>
        <label className={styles.field}>
          <span>{t('projectName')}</span>
          <input
            value={name}
            maxLength={80}
            placeholder={t('projectNamePlaceholder')}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>{t('projectDescription')}</span>
          <textarea
            rows={3}
            value={description}
            maxLength={2000}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </div>

      {project ? (
        <>
          <section className={styles.section}>
            <div className={styles.sectionHeader}>
              <h3>{t('projectSessions')}</h3>
              <Button
                size="s"
                variant="outlined"
                onClick={() => {
                  const id = createProjectSession(project.id)
                  if (id) {
                    closeProjectDialog()
                  }
                }}
              >
                {t('newProjectChat')}
              </Button>
            </div>
            {projectSessions.length === 0 ? (
              <p className={styles.empty}>{t('projectEmptySessions')}</p>
            ) : (
              <div className={styles.sessionList}>
                {projectSessions.map((session) => {
                  const title = session.title || t('untitledChat')
                  return (
                    <div className={styles.sessionRow} key={session.id}>
                      <button
                        type="button"
                        className={styles.sessionItem}
                        onClick={() => {
                          selectSession(session.id)
                          closeProjectDialog()
                        }}
                      >
                        {title}
                      </button>
                      <Button
                        size="s"
                        variant="dangerOutlined"
                        aria-label={`${t('delete')} ${title}`}
                        disabled={busy}
                        onClick={() => setDeletingSession(session)}
                      >
                        {t('delete')}
                      </Button>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          <section className={styles.section}>
            <div className={styles.sectionHeader}>
              <h3>{t('projectPaths')}</h3>
              <Button
                size="s"
                variant="outlined"
                disabled={busy}
                onClick={() => setPickerOpen((open) => !open)}
              >
                {pickerOpen ? '收起选择器' : '从知识库选择'}
              </Button>
            </div>
            {project.paths.length === 0 ? (
              <p className={styles.empty}>{t('projectEmptyPaths')}</p>
            ) : (
              <div className={styles.pathList}>
                {project.paths.map((path) => (
                  <span key={path} className={styles.pathChip}>
                    <span title={path}>{path}</span>
                    <button
                      type="button"
                      aria-label={`${t('delete')} ${path}`}
                      onClick={() => void savePaths(project.paths.filter((item) => item !== path))}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className={styles.addRow}>
              <input
                value={pathInput}
                placeholder={t('projectPathPlaceholder')}
                onChange={(event) => setPathInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    addPath(pathInput)
                  }
                }}
              />
              <Button
                size="s"
                variant="outlined"
                disabled={busy || !pathInput.trim()}
                onClick={() => addPath(pathInput)}
              >
                {t('addProjectPath')}
              </Button>
            </div>
            {pickerOpen ? (
              <WorkspacePathPicker selected={project.paths} disabled={busy} onAdd={addPath} />
            ) : null}
            {readingFiles.length > 0 ? (
              <div className={styles.reading}>
                <span className={styles.readingHint}>{t('projectReadingHint')}</span>
                <div className={styles.readingList}>
                  {readingFiles
                    .filter((path) => !project.paths.includes(path))
                    .map((path) => (
                      <button
                        key={path}
                        type="button"
                        className={styles.readingChip}
                        disabled={busy}
                        onClick={() => addPath(path)}
                      >
                        + {path.replace(/^reading\//, '')}
                      </button>
                    ))}
                </div>
              </div>
            ) : null}
          </section>

          <section className={styles.section}>
            <h3>手机文件夹（只读 · 项目共享）</h3>
            <WorkspaceMountsPanel
              boundIds={project.mountIds ?? []}
              onBindChange={(mountIds) => void saveMounts(mountIds)}
              disabled={busy}
            />
          </section>

          <section className={styles.danger}>
            {confirmDelete ? (
              <>
                <span>{t('deleteProjectConfirm')}</span>
                <Button size="s" variant="outlined" onClick={() => setConfirmDelete(false)}>
                  {t('cancel')}
                </Button>
                <Button
                  size="s"
                  variant="danger"
                  onClick={() => {
                    void removeProject(project.id).then(closeProjectDialog)
                  }}
                >
                  {t('delete')}
                </Button>
              </>
            ) : (
              <Button size="s" variant="outlined" onClick={() => setConfirmDelete(true)}>
                {t('deleteProject')}
              </Button>
            )}
          </section>
        </>
      ) : null}
      </Modal>

      {deletingSession ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
          onClose={() => {
            if (!deleteSessionPending) {
              setDeletingSession(null)
            }
          }}
          footer={
            <>
              <Button
                variant="outlined"
                disabled={deleteSessionPending}
                onClick={() => setDeletingSession(null)}
              >
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deleteSessionPending}
                onClick={async () => {
                  if (deleteSessionPending) {
                    return
                  }
                  setDeleteSessionPending(true)
                  try {
                    if (await removeSession(deletingSession.id)) {
                      setDeletingSession(null)
                    } else {
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
                    }
                  } finally {
                    setDeleteSessionPending(false)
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
    </>
  )
}
