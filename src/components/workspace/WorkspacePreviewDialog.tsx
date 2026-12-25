import { openWorkspaceFile } from '../../services/agent/tools.js'
import {
  deliverWorkspaceFileToKy,
  kyClientOnline,
  openKyApp,
} from '../../services/bridge/localAiServer.js'
import {
  detectKyJsonModule,
  KY_DELIVERABLE_EXT_RE,
  kyHashForModule,
  kyJsonModuleLabel,
  normalizeKyRoute,
} from '../../services/bridge/kyDeliveryProtocol.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { Markdown } from '../markdown/Markdown.js'
import { closeWorkspacePreview, useWorkspacePreview } from './workspacePreviewState.js'
import styles from './WorkspacePreviewDialog.module.css'

const kyViewable = (path: string) => KY_DELIVERABLE_EXT_RE.test(path)

const detectPreviewJsonLabel = (path: string, content?: string): string => {
  if (!/\.json$/i.test(path) || !content) {
    return ''
  }
  try {
    return kyJsonModuleLabel(detectKyJsonModule(JSON.parse(content) as unknown))
  } catch {
    return 'JSON（格式有误）'
  }
}

/** 工作区文件预览弹窗：Markdown/文本/JSON 可内嵌预览，并可直接在工作区或 KY 打开。 */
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
      const result = await deliverWorkspaceFileToKy(preview.path, { openImmediately: true })
      if (!(await kyClientOnline())) {
        try {
          await openKyApp({ route: normalizeKyRoute(kyHashForModule(result.targetModule || 'md')) })
        } catch (launchError) {
          showToast(`已投递到收件箱，但拉起 KY 失败：${String(launchError)}`)
          return
        }
      }
      showToast(
        result.via === 'ky-inbox'
          ? '已投递到 KY，正在自动导入并打开'
          : '已投递文件链接到 KY，正在拉取打开'
      )
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
    }
  }
  const jsonLabel = detectPreviewJsonLabel(preview.path, preview.content)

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
      {jsonLabel ? (
        <div style={{ marginBottom: 8, fontSize: 12 }}>识别模块：{jsonLabel}</div>
      ) : null}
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
