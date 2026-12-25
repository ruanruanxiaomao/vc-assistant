import { useEffect } from 'react'
import clsx from 'clsx'
import type { Dispatch, SetStateAction } from 'react'
import { Button } from '../base/Button.js'
import { StudyNotesPanel } from '../studyNotes/StudyNotesPanel.js'
import type { FileEntry } from '../../services/agent/tools.js'
import { openKyApp } from '../../services/bridge/localAiServer.js'
import { showToast } from '../base/toastState.js'
import {
  refreshKyOnline,
  startKyDeliveryMonitor,
  useKyDeliveryStore,
} from '../../services/bridge/kyDeliveryStore.js'
import { WorkspaceIcon } from './WorkspaceIcons.js'
import { WorkspaceFileManager } from './WorkspaceFileManager.js'
import { workspacePanelStyle, type DeletionTarget } from './workspaceDialogUtils.js'
import styles from './WorkspaceDialog.module.css'

type WorkspaceFilesPanelProps = {
  knowledgeView: 'files' | 'search'
  setKnowledgeView: Dispatch<SetStateAction<'files' | 'search'>>
  workspacePath: string
  openNewFileModal: () => void
  openInKy: (path: string) => Promise<void>
  setDeletionTarget: Dispatch<SetStateAction<DeletionTarget | null>>
  filesVersion: number
}

export type { FileEntry }

const KyConnectionPill = () => {
  const kyOnline = useKyDeliveryStore((state) => state.kyOnline)
  useEffect(() => startKyDeliveryMonitor(), [])

  const handleClick = async () => {
    if (!kyOnline) {
      try {
        await openKyApp()
        showToast('正在拉起 KY，实时通道连上后自动同步…')
      } catch (error) {
        showToast(`拉起 KY 失败：${error instanceof Error ? error.message : String(error)}`)
      }
    }
    await refreshKyOnline()
  }

  return (
    <button
      type="button"
      className={clsx(styles.kyPill, kyOnline && styles.kyPillOnline)}
      data-testid="ky-connection-pill"
      onClick={() => void handleClick()}
      title={
        kyOnline
          ? 'KY 已连接 MCP 实时通道（分屏同步中），点击刷新状态'
          : 'KY 未连接；点击立即拉起 KY 并同步收件箱'
      }
    >
      {kyOnline ? '● KY 在线' : '○ KY 未连'}
    </button>
  )
}

export const WorkspaceFilesPanel = ({
  knowledgeView,
  setKnowledgeView,
  workspacePath,
  openNewFileModal,
  openInKy,
  setDeletionTarget,
  filesVersion,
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
        <h2>知识库与文件</h2>
        <p className={styles.location} title={workspacePath}>
          {workspacePath || '正在读取知识库…'}
        </p>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <KyConnectionPill />
        {knowledgeView === 'files' ? (
          <Button className={styles.primaryButton} onClick={openNewFileModal}>
            <WorkspaceIcon name="file-plus" size={17} />
            新建文件
          </Button>
        ) : null}
      </div>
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
      <WorkspaceFileManager
        openNewFileModal={openNewFileModal}
        openInKy={openInKy}
        onDeleteOne={(target) => setDeletionTarget(target as DeletionTarget)}
        filesVersion={filesVersion}
      />
    )}
  </div>
)
