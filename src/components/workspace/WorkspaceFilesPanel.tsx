import clsx from 'clsx'
import type { Dispatch, SetStateAction } from 'react'
import { Button } from '../base/Button.js'
import { StudyNotesPanel } from '../studyNotes/StudyNotesPanel.js'
import type { FileEntry } from '../../services/agent/tools.js'
import { WorkspaceIcon } from './WorkspaceIcons.js'
import {
  canPreviewWorkspaceFile,
  formatFileSize,
  workspacePanelStyle,
  type DeletionTarget,
} from './workspaceDialogUtils.js'
import styles from './WorkspaceDialog.module.css'

type WorkspaceFilesPanelProps = {
  knowledgeView: 'files' | 'search'
  setKnowledgeView: Dispatch<SetStateAction<'files' | 'search'>>
  workspacePath: string
  openNewFileModal: () => void
  path: string
  refresh: (nextPath?: string) => Promise<void>
  loadingFiles: boolean
  filesError: string
  fileGroups: Array<[string, FileEntry[]]>
  openFile: (entry: FileEntry) => Promise<void>
  preview: { path: string; content: string } | null
  openInKy: (path: string) => Promise<void>
  openWithSystem: (path: string) => Promise<void>
  setDeletionTarget: Dispatch<SetStateAction<DeletionTarget | null>>
}

export const WorkspaceFilesPanel = ({
  knowledgeView,
  setKnowledgeView,
  workspacePath,
  openNewFileModal,
  path,
  refresh,
  loadingFiles,
  filesError,
  fileGroups,
  openFile,
  preview,
  openInKy,
  openWithSystem,
  setDeletionTarget,
}: WorkspaceFilesPanelProps) => (
            <div
              id="workspace-files-panel"
              className={styles.panel}
              style={workspacePanelStyle}
              role="tabpanel"
              aria-labelledby="workspace-files-tab"
            >
              <header className={styles.sectionHeader}>
                <div className={styles.sectionHeading}>
                  <h2>知识库</h2>
                  <p className={styles.location} title={workspacePath}>
                    {workspacePath || '正在读取知识库…'}
                  </p>
                </div>
                {knowledgeView === 'files' ? (
                  <Button className={styles.primaryButton} onClick={openNewFileModal}>
                    <WorkspaceIcon name="file-plus" size={17} />
                    新建文件
                  </Button>
                ) : null}
              </header>

              <div className={styles.knowledgeView} role="tablist" aria-label="知识库视图">
                <button
                  type="button"
                  role="tab"
                  aria-selected={knowledgeView === 'files'}
                  className={clsx(
                    styles.knowledgeViewTab,
                    knowledgeView === 'files' && styles.knowledgeViewTabActive
                  )}
                  onClick={() => setKnowledgeView('files')}
                >
                  资料文件
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={knowledgeView === 'search'}
                  className={clsx(
                    styles.knowledgeViewTab,
                    knowledgeView === 'search' && styles.knowledgeViewTabActive
                  )}
                  onClick={() => setKnowledgeView('search')}
                >
                  本地检索
                </button>
              </div>

              {knowledgeView === 'search' ? (
                <StudyNotesPanel />
              ) : (
                <>
                  <div className={styles.infoCard}>
                    <WorkspaceIcon name="info" size={17} />
                    <p>
                      Agent 创建的文件与本地资料会出现在这里：<strong>knowledge/</strong>
                      存放上传文档，<strong>reading/</strong> 存放稍后阅读的文章，
                      <strong>phone-files/</strong> 存放手机导入副本。顶层文件夹就是工作分组。
                    </p>
                  </div>

                  <nav className={styles.toolbar} aria-label="知识库目录导航">
                    <div className={styles.toolbarNavigation}>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        disabled={loadingFiles}
                        onClick={() => void refresh('')}
                      >
                        <WorkspaceIcon name="home" size={16} />
                        根目录
                      </button>
                      {path ? (
                        <button
                          type="button"
                          className={styles.secondaryButton}
                          disabled={loadingFiles}
                          onClick={() => void refresh(path.split('/').slice(0, -1).join('/'))}
                        >
                          <WorkspaceIcon name="arrow-left" size={16} />
                          上一级
                        </button>
                      ) : null}
                      <span
                        className={styles.currentPath}
                        title={path ? `/${path}` : '知识库根目录'}
                      >
                        <code>{path ? `/${path}` : '知识库根目录'}</code>
                      </span>
                    </div>
                    <div className={styles.toolbarActions}>
                      <button
                        type="button"
                        className={styles.iconButton}
                        aria-label="刷新目录"
                        title="刷新目录"
                        disabled={loadingFiles}
                        onClick={() => void refresh()}
                      >
                        <WorkspaceIcon
                          name="refresh"
                          size={17}
                          className={loadingFiles ? styles.spinner : undefined}
                        />
                      </button>
                      <button
                        type="button"
                        className={styles.dangerGhostButton}
                        onClick={() => setDeletionTarget({ kind: 'workspace' })}
                      >
                        <WorkspaceIcon name="trash" size={16} />
                        清空知识库
                      </button>
                    </div>
                  </nav>

                  {filesError ? (
                    <div className={styles.errorCard} role="alert">
                      <span className={styles.stateIcon}>
                        <WorkspaceIcon name="warning" size={22} />
                      </span>
                      <div>
                        <strong>无法读取知识库</strong>
                        <p>{filesError}</p>
                      </div>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() => void refresh('')}
                      >
                        <WorkspaceIcon name="refresh" size={16} />
                        重试
                      </button>
                    </div>
                  ) : loadingFiles ? (
                    <div className={styles.loadingCard} role="status">
                      <WorkspaceIcon name="loader" size={22} className={styles.spinner} />
                      正在读取知识库…
                    </div>
                  ) : fileGroups.length === 0 ? (
                    <div className={styles.emptyCard}>
                      <span className={styles.emptyIcon}>
                        <WorkspaceIcon name="file-plus" size={25} />
                      </span>
                      <h3>知识库还没有文件</h3>
                      <p>让 Agent 创建第一个文件，或手动新建一个 UTF-8 文本文件。</p>
                      <Button className={styles.primaryButton} onClick={openNewFileModal}>
                        <WorkspaceIcon name="plus" size={16} />
                        新建文件
                      </Button>
                    </div>
                  ) : (
                    <div className={styles.fileGroups}>
                      {fileGroups.map(([group, items]) => {
                        const isDirectoryGroup = !path && items[0]?.type === 'directory'
                        const groupLabel = path || isDirectoryGroup ? `${group}/` : group
                        const countLabel =
                          isDirectoryGroup && items.length === 1 ? '1 个目录' : `${items.length} 项`
                        return (
                          <section key={group} className={styles.fileGroup}>
                            <header className={styles.groupHeader}>
                              <div className={styles.groupName}>
                                <WorkspaceIcon
                                  name={isDirectoryGroup || path ? 'folder' : 'file'}
                                  size={17}
                                />
                                <h3>{groupLabel}</h3>
                              </div>
                              <span className={styles.countBadge}>{countLabel}</span>
                            </header>
                            <div className={styles.fileList}>
                              {items.map((entry) => {
                                const selected = preview?.path === entry.path
                                return (
                                  <div
                                    key={entry.path}
                                    className={`${styles.fileRow}${selected ? ` ${styles.selected}` : ''}`}
                                  >
                                    <button
                                      type="button"
                                      className={styles.fileMain}
                                      aria-pressed={entry.type === 'file' ? selected : undefined}
                                      onClick={() => void openFile(entry)}
                                    >
                                      <span className={styles.fileIdentity}>
                                        <span className={styles.fileIcon}>
                                          <WorkspaceIcon
                                            name={entry.type === 'directory' ? 'folder' : 'file'}
                                            size={18}
                                          />
                                        </span>
                                        <span className={styles.fileDetails}>
                                          <span className={styles.fileName}>{entry.name}</span>
                                          <small>
                                            {entry.type === 'directory'
                                              ? entry.path === 'system-files'
                                                ? '授权文件目录 · 删除会同步授权记录'
                                                : entry.path === 'phone-files'
                                                  ? '手机导入目录 · 仅应用内副本'
                                                  : '工作分组'
                                              : formatFileSize(entry.size)}
                                          </small>
                                        </span>
                                      </span>
                                      <WorkspaceIcon
                                        name={
                                          entry.type === 'directory'
                                            ? 'chevron-right'
                                            : canPreviewWorkspaceFile(entry)
                                              ? 'eye'
                                              : 'external'
                                        }
                                        size={16}
                                        className={styles.fileTrailingIcon}
                                      />
                                    </button>
                                    <div className={styles.fileActions}>
                                      {entry.type === 'file' ? (
                                        <>
                                          {/\.(md|markdown|txt|pdf|epub|html?|htm)$/i.test(
                                            entry.name
                                          ) ? (
                                            <button
                                              type="button"
                                              className={styles.secondaryButton}
                                              onClick={() => void openInKy(entry.path)}
                                            >
                                              <WorkspaceIcon name="file" size={15} />
                                              KY 查看
                                            </button>
                                          ) : null}
                                          <button
                                            type="button"
                                            className={styles.secondaryButton}
                                            onClick={() => void openWithSystem(entry.path)}
                                          >
                                            <WorkspaceIcon name="external" size={15} />
                                            系统打开
                                          </button>
                                        </>
                                      ) : null}
                                      <button
                                        type="button"
                                        className={`${styles.iconButton} ${styles.dangerIcon}`}
                                        aria-label={`删除 ${entry.name}`}
                                        title={`删除 ${entry.name}`}
                                        onClick={() =>
                                          setDeletionTarget({
                                            kind: 'file',
                                            path: entry.path,
                                            name: entry.name,
                                            type: entry.type,
                                          })
                                        }
                                      >
                                        <WorkspaceIcon name="trash" size={16} />
                                      </button>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </section>
                        )
                      })}
                    </div>
                  )}

                  {preview ? (
                    <section className={styles.preview} aria-label="文件文本预览">
                      <div className={styles.previewTitle}>
                        <div className={styles.previewFile}>
                          <WorkspaceIcon name="file" size={17} />
                          <span title={preview.path}>{preview.path}</span>
                        </div>
                        <div className={styles.previewActions}>
                          <span className={styles.encodingBadge}>UTF-8</span>
                          {/\.(md|markdown|txt|pdf|epub|html?|htm)$/i.test(preview.path) ? (
                            <button
                              type="button"
                              className={styles.secondaryButton}
                              onClick={() => void openInKy(preview.path)}
                            >
                              <WorkspaceIcon name="file" size={15} />
                              在 KY 中查看
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className={styles.secondaryButton}
                            onClick={() => void openWithSystem(preview.path)}
                          >
                            <WorkspaceIcon name="external" size={15} />
                            系统打开
                          </button>
                          <button
                            type="button"
                            className={`${styles.iconButton} ${styles.dangerIcon}`}
                            aria-label={`删除 ${preview.path}`}
                            title={`删除 ${preview.path}`}
                            onClick={() =>
                              setDeletionTarget({
                                kind: 'file',
                                path: preview.path,
                                name: preview.path.split('/').at(-1) ?? preview.path,
                                type: 'file',
                              })
                            }
                          >
                            <WorkspaceIcon name="trash" size={16} />
                          </button>
                        </div>
                      </div>
                      <pre>{preview.content}</pre>
                    </section>
                  ) : null}
                </>
              )}
            </div>
)
