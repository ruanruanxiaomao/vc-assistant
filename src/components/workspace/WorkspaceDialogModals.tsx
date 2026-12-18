import type { Dispatch, SetStateAction } from 'react'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import type { SkillEntry } from '../../services/skills/types.js'
import { WorkspaceIcon } from './WorkspaceIcons.js'
import {
  deletionDescription,
  deletionTitle,
  type DeletionTarget,
  type SkillAction,
} from './workspaceDialogUtils.js'
import styles from './WorkspaceDialog.module.css'

type WorkspaceDialogModalsProps = {
  newFileModalOpen: boolean
  setNewFileModalOpen: Dispatch<SetStateAction<boolean>>
  newFileFormOpen: boolean
  setNewFileFormOpen: Dispatch<SetStateAction<boolean>>
  newFile: { path: string; content: string }
  setNewFile: Dispatch<SetStateAction<{ path: string; content: string }>>
  createFile: () => Promise<void>
  skillPreview: { name: string; path: string; content: string } | null
  setSkillPreview: Dispatch<SetStateAction<{ name: string; path: string; content: string } | null>>
  skillPreviewLoading: boolean
  skillDeletionTarget: SkillEntry | null
  setSkillDeletionTarget: Dispatch<SetStateAction<SkillEntry | null>>
  skillsBusy: boolean
  confirmSkillDeletion: () => Promise<void>
  skillAction: SkillAction | ''
  skillActionName: string
  deletionTarget: DeletionTarget | null
  setDeletionTarget: Dispatch<SetStateAction<DeletionTarget | null>>
  deletePending: boolean
  confirmDeletion: () => Promise<void>
}

export const WorkspaceDialogModals = ({
  newFileModalOpen,
  setNewFileModalOpen,
  newFileFormOpen,
  setNewFileFormOpen,
  newFile,
  setNewFile,
  createFile,
  skillPreview,
  setSkillPreview,
  skillPreviewLoading,
  skillDeletionTarget,
  setSkillDeletionTarget,
  skillsBusy,
  confirmSkillDeletion,
  skillAction,
  skillActionName,
  deletionTarget,
  setDeletionTarget,
  deletePending,
  confirmDeletion,
}: WorkspaceDialogModalsProps) => (
  <>
      {newFileModalOpen ? (
        <Modal
          title="新建 UTF-8 文本文件"
          closable
          onClose={() => setNewFileModalOpen(false)}
          className={styles.newFileModal}
          mainClassName={styles.newFileMain}
        >
          {newFileFormOpen ? (
            <form
              id="new-workspace-file-form"
              className={styles.modalForm}
              onSubmit={(event) => {
                event.preventDefault()
                void createFile()
              }}
            >
              <label className={styles.field}>
                <span>相对路径</span>
                <input
                  autoFocus
                  value={newFile.path}
                  onChange={(event) =>
                    setNewFile((form) => ({ ...form, path: event.target.value }))
                  }
                  placeholder="例如：工作/周报草稿.txt"
                />
                <small>父目录会自动创建；同名文件会被覆盖。</small>
              </label>
              <label className={styles.field}>
                <span>文件内容</span>
                <textarea
                  value={newFile.content}
                  onChange={(event) =>
                    setNewFile((form) => ({ ...form, content: event.target.value }))
                  }
                  placeholder="输入 UTF-8 文本内容…"
                  rows={5}
                />
              </label>
              <div className={styles.modalActions}>
                <Button variant="outlined" onClick={() => setNewFileModalOpen(false)}>
                  取消
                </Button>
                <Button type="submit" className={styles.primaryButton}>
                  <WorkspaceIcon name="file-plus" size={16} />
                  创建文件
                </Button>
              </div>
            </form>
          ) : (
            <div className={styles.collapsedForm}>
              <span className={styles.emptyIcon}>
                <WorkspaceIcon name="file-plus" size={25} />
              </span>
              <h3>在知识库中创建文件</h3>
              <p>填写相对路径和文本内容，系统会自动创建所需的工作分组目录。</p>
              <div className={styles.modalActions}>
                <Button variant="outlined" onClick={() => setNewFileModalOpen(false)}>
                  取消
                </Button>
                <Button className={styles.primaryButton} onClick={() => setNewFileFormOpen(true)}>
                  填写文件信息
                  <WorkspaceIcon name="chevron-down" size={16} />
                </Button>
              </div>
            </div>
          )}
        </Modal>
      ) : null}

      {skillPreview ? (
        <Modal
          title={`SKILL.md · ${skillPreview.name}`}
          closable={!skillPreviewLoading}
          className={styles.skillMarkdownModal}
          mainClassName={styles.skillMarkdownMain}
          onClose={() => {
            if (!skillPreviewLoading) {
              setSkillPreview(null)
            }
          }}
        >
          {skillPreviewLoading ? (
            <div className={styles.loadingCard} role="status">
              <WorkspaceIcon name="loader" size={22} className={styles.spinner} />
              正在读取 SKILL.md…
            </div>
          ) : (
            <div className={styles.skillMarkdownContent}>
              <div className={styles.skillMarkdownPath}>
                <WorkspaceIcon name="file" size={16} />
                <code>{skillPreview.path}</code>
              </div>
              <pre className={styles.skillMarkdown}>{skillPreview.content}</pre>
            </div>
          )}
        </Modal>
      ) : null}

      {skillDeletionTarget ? (
        <Modal
          title="删除技能"
          className={styles.newFileModal}
          onClose={() => {
            if (!skillsBusy) {
              setSkillDeletionTarget(null)
            }
          }}
          footer={
            <>
              <Button
                variant="outlined"
                disabled={skillsBusy}
                onClick={() => setSkillDeletionTarget(null)}
              >
                取消
              </Button>
              <Button
                variant="danger"
                disabled={skillsBusy}
                onClick={() => void confirmSkillDeletion()}
              >
                {skillAction === 'delete' && skillActionName === skillDeletionTarget.name
                  ? '删除中…'
                  : '确认删除'}
              </Button>
            </>
          }
        >
          确定删除技能“{skillDeletionTarget.name}
          ”吗？技能文件夹及其全部资源文件都会被删除，且无法恢复。
        </Modal>
      ) : null}

      {deletionTarget ? (
        <Modal
          title={deletionTitle(deletionTarget)}
          onClose={() => {
            if (!deletePending) {
              setDeletionTarget(null)
            }
          }}
          footer={
            <>
              <Button
                variant="outlined"
                disabled={deletePending}
                onClick={() => setDeletionTarget(null)}
              >
                取消
              </Button>
              <Button
                variant="danger"
                disabled={deletePending}
                onClick={() => void confirmDeletion()}
              >
                {deletePending ? '删除中…' : '确认删除'}
              </Button>
            </>
          }
        >
          {deletionDescription(deletionTarget)}
        </Modal>
      ) : null}
  </>
)
