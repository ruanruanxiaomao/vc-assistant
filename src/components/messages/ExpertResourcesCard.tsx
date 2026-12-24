import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { AssistantMessage } from '../../services/chat/types.js'
import { setReplyExpertDisposition } from '../../services/chat/store.js'
import { deleteExpertResources } from '../../services/expert/resources.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import { openWorkspacePreview } from '../workspace/workspacePreviewState.js'
import styles from './ExpertResourcesCard.module.css'

const fileName = (path: string) => path.split('/').at(-1) ?? path

/** 专家模式生成的资料与技能：展示保存位置，并让用户保留或删除本次生成物。 */
export const ExpertResourcesCard = ({
  sessionId,
  message,
}: {
  sessionId: string
  message: AssistantMessage
}) => {
  const t = useTranslate()
  const resources = message.expertResources
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  if (!resources) {
    return null
  }
  const disposition = message.expertResourcesDisposition
  const reports = [
    resources.reportMarkdownPath
      ? { label: 'Markdown', path: resources.reportMarkdownPath }
      : null,
    resources.reportHtmlPath ? { label: 'HTML', path: resources.reportHtmlPath } : null,
  ].filter((item): item is { label: string; path: string } => item !== null)
  const pending = disposition === undefined

  const keep = () => {
    setReplyExpertDisposition(sessionId, message.id, 'kept')
    setConfirming(false)
    showToast(t('expertResourcesKeptToast'))
  }

  const remove = async () => {
    setDeleting(true)
    try {
      await deleteExpertResources(resources)
      setReplyExpertDisposition(sessionId, message.id, 'deleted')
      setConfirming(false)
      showToast(t('expertResourcesDeletedToast'))
    } catch (error) {
      showToast(
        t('expertResourcesDeleteFailed', {
          message: error instanceof Error ? error.message : String(error),
        })
      )
    } finally {
      setDeleting(false)
    }
  }

  return (
    <section
      className={styles.panel}
      data-state={disposition ?? 'pending'}
      aria-label={t('expertResourcesTitle')}
    >
      <div className={styles.header}>
        <span className={styles.title}>{t('expertResourcesTitle')}</span>
        <span className={styles.badge}>
          {disposition === 'kept'
            ? t('expertResourcesKept')
            : disposition === 'deleted'
              ? t('expertResourcesDeleted')
              : t('expertResourcesPending')}
        </span>
      </div>

      {disposition === 'deleted' ? (
        <p className={styles.deletedNote}>{t('expertResourcesDeletedNote')}</p>
      ) : (
        <>
          {pending ? <p className={styles.hint}>{t('expertResourcesHint')}</p> : null}
          <dl className={styles.facts}>
            {resources.projectName ? (
              <div className={styles.fact}>
                <dt>{t('expertResourcesProject')}</dt>
                <dd>{resources.projectName}</dd>
              </div>
            ) : null}
            {resources.materialsDir ? (
              <div className={styles.fact}>
                <dt>{t('expertResourcesMaterials')}</dt>
                <dd>
                  <code>{resources.materialsDir}</code>
                </dd>
              </div>
            ) : null}
            {reports.length > 0 ? (
              <div className={styles.fact}>
                <dt>{t('expertResourcesReports')}</dt>
                <dd className={styles.chips}>
                  {reports.map((report) => (
                    <button
                      key={report.path}
                      type="button"
                      className={styles.chipButton}
                      title={report.path}
                      aria-label={t('expertResourcesOpen', { name: fileName(report.path) })}
                      onClick={() => void openWorkspacePreview(report.path)}
                    >
                      {report.label}
                    </button>
                  ))}
                </dd>
              </div>
            ) : null}
            {resources.skillNames.length > 0 ? (
              <div className={styles.fact}>
                <dt>{t('expertResourcesSkills')}</dt>
                <dd className={styles.chips}>
                  {resources.skillNames.map((name) => (
                    <code key={name}>{name}</code>
                  ))}
                </dd>
              </div>
            ) : null}
            {resources.loadedSkills.length > 0 ? (
              <div className={styles.fact}>
                <dt>{t('expertResourcesLoadedSkills')}</dt>
                <dd className={styles.chips}>
                  {resources.loadedSkills.map((name) => (
                    <code key={name}>{name}</code>
                  ))}
                </dd>
              </div>
            ) : null}
            {resources.sourcePaths.length > 0 ? (
              <div className={styles.fact}>
                <dt>{t('expertResourcesSources')}</dt>
                <dd>{resources.sourcePaths.length}</dd>
              </div>
            ) : null}
            {resources.subagentPaths.length > 0 ? (
              <div className={styles.fact}>
                <dt>{t('expertResourcesSubagents')}</dt>
                <dd>{resources.subagentPaths.length}</dd>
              </div>
            ) : null}
          </dl>
          {resources.warnings.length > 0 ? (
            <ul className={styles.warnings}>
              {resources.warnings.slice(0, 4).map((warning, index) => (
                <li key={`${index}-${warning}`}>
                  <strong>{t('expertResourcesWarnings')}：</strong>
                  {warning}
                </li>
              ))}
            </ul>
          ) : null}
          {confirming ? (
            <div className={styles.confirm} role="alertdialog" aria-label={t('expertResourcesConfirm')}>
              <p>{t('expertResourcesConfirm')}</p>
              <div className={styles.actions}>
                <Button
                  variant="outlined"
                  size="s"
                  disabled={deleting}
                  onClick={() => setConfirming(false)}
                >
                  {t('expertResourcesCancel')}
                </Button>
                <Button
                  variant="danger"
                  size="s"
                  disabled={deleting}
                  onClick={() => void remove()}
                >
                  {deleting ? t('expertResourcesDeleting') : t('expertResourcesConfirmDelete')}
                </Button>
              </div>
            </div>
          ) : pending ? (
            <div className={styles.actions}>
              <Button variant="outlined" size="s" onClick={keep}>
                {t('expertResourcesKeep')}
              </Button>
              <Button
                variant="dangerOutlined"
                size="s"
                onClick={() => setConfirming(true)}
              >
                {t('expertResourcesDelete')}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}
