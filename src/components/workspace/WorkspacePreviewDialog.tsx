import { openWorkspaceFile } from '../../services/agent/tools.js'
import { deliverWorkspaceFileToKy } from '../../services/bridge/localAiServer.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { Markdown } from '../markdown/Markdown.js'
import { closeWorkspacePreview, useWorkspacePreview } from './workspacePreviewState.js'
import styles from './WorkspacePreviewDialog.module.css'

const kyViewable = (path: string) => /\.(md|markdown|txt|pdf|epub|html?|htm)$/i.test(path)

/** 工作区文件预览弹窗：Markdown/文本/图片可内嵌预览，并可直接在工作区或 KY 打开。 */
export const WorkspacePreviewDialog = () => {
  const preview = useWorkspacePreview((state) => state.preview)

  if (!preview) {
    return null
  }
  const openWithSystem = async () => {
    try {
      await openWorkspaceFile(preview.path)
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
    }
  }
  const openInKy = async () => {
    try {
      const result = await deliverWorkspaceFileToKy(preview.path)
      showToast(
        result.via === 'ky-inbox'
          ? '已投递到 KY 收件箱，KY 将导入为学习笔记'
          : '已投递文件链接到 KY 收件箱，KY 拉取后打开'
      )
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <Modal
      title={preview.path.split('/').at(-1) ?? preview.path}
      closable
      className={styles.previewModal}
      onClose={closeWorkspacePreview}
      footer={
        kyViewable(preview.path) ? (
          <>
            <Button variant="outlined" onClick={() => void openWithSystem()}>
              在工作区打开
            </Button>
            <Button onClick={() => void openInKy()}>在 KY 中查看</Button>
          </>
        ) : (
          <Button variant="outlined" onClick={() => void openWithSystem()}>
            在工作区打开
          </Button>
        )
      }
    >
      {preview.loading ? (
        <div className={styles.loading}>正在读取预览…</div>
      ) : preview.kind === 'image' && preview.image ? (
        <img className={styles.previewImage} src={preview.image} alt={preview.path} />
      ) : preview.kind === 'markdown' ? (
        <div className={styles.markdownPreview}>
          <Markdown
            content={preview.content ?? ''}
            loading={false}
            cacheKey={`workspace-preview-${preview.path}`}
            disableLink={false}
          />
        </div>
      ) : (
        <pre className={styles.textPreview}>{preview.content}</pre>
      )}
    </Modal>
  )
}
