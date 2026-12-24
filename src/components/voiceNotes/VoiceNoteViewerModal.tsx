import { useEffect, useState } from 'react'
import { Button } from '../base/Button.js'
import { IconTrashOutline16 } from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import {
  openVoiceNote,
  readVoiceNote,
  type VoiceNoteEntry,
} from '../../services/voiceNotes/index.js'
import { useSettings } from '../../services/settings.js'
import { copyText } from '../../utils/clipboard.js'
import { sendToKyInbox } from '../../services/bridge/localAiServer.js'
import { voiceNotesText } from './text.js'
import styles from './VoiceNotesPanel.module.css'

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

export const VoiceNoteViewerModal = ({
  entry,
  onClose,
  onDelete,
  onReminder,
}: {
  entry: VoiceNoteEntry
  onClose: () => void
  onDelete: (entry: VoiceNoteEntry) => void
  onReminder: (content: string, sourcePath: string) => void
}) => {
  const locale = useSettings((state) => state.locale)
  const t = voiceNotesText[locale]
  const [content, setContent] = useState('')
  const [loading, setLoading] = useState(true)
  const [opening, setOpening] = useState(false)
  const [sendingKy, setSendingKy] = useState(false)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setContent('')
    void readVoiceNote(entry.path)
      .then((document) => {
        if (active) {
          setContent(document.content)
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(errorText(reason))
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [entry.path, reloadKey])

  const copy = async () => {
    const copied = await copyText(content)
    showToast(copied ? t.copied : t.copyFailed)
  }

  const openExternal = async () => {
    if (opening) {
      return
    }
    setOpening(true)
    try {
      await openVoiceNote(entry.path)
    } catch (reason) {
      const message = errorText(reason)
      showToast(
        message.includes('NO_APP_TO_OPEN_FILE') ? t.noOpenApp : `${t.openFailed}：${message}`
      )
    } finally {
      setOpening(false)
    }
  }

  const sendToKy = async () => {
    if (sendingKy || !content.trim()) {
      return
    }
    setSendingKy(true)
    try {
      await sendToKyInbox(entry.name, content)
      showToast(t.sentKy)
    } catch (reason) {
      showToast(`${t.sendKyFailed}：${errorText(reason)}`)
    } finally {
      setSendingKy(false)
    }
  }

  return (
    <Modal
      title={entry.name}
      closable
      onClose={onClose}
      className={styles.viewerModal}
      mainClassName={styles.viewerMain}
      footer={
        <div className={styles.viewerFooter}>
          <Button
            variant="outlined"
            size="m"
            disabled={loading || !content}
            onClick={() => void copy()}
          >
            {t.copy}
          </Button>
          <Button
            variant="outlined"
            size="m"
            disabled={loading || sendingKy || !content.trim()}
            onClick={() => void sendToKy()}
          >
            {sendingKy ? t.sendingKy : t.sendKy}
          </Button>
          <Button
            variant="outlined"
            size="m"
            disabled={loading || opening}
            onClick={() => void openExternal()}
          >
            {t.openExternal}
          </Button>
          <Button
            variant="dangerOutlined"
            size="m"
            disabled={loading}
            onClick={() => onDelete(entry)}
          >
            <IconTrashOutline16 />
            {t.delete}
          </Button>
          <Button
            size="m"
            disabled={loading || !content.trim()}
            onClick={() => onReminder(content, entry.path)}
          >
            {t.reminder}
          </Button>
        </div>
      }
    >
      <div className={styles.viewerMeta}>
        <code>{entry.path}</code>
        <span>{t.fileSize(entry.size)}</span>
      </div>
      {loading ? <p className={styles.viewerStatus}>{t.loading}</p> : null}
      {!loading && error ? (
        <div className={styles.viewerStatus} role="alert">
          <p>
            {t.viewerFailed}：{error}
          </p>
          <Button variant="outlined" size="m" onClick={() => setReloadKey((value) => value + 1)}>
            {t.refresh}
          </Button>
        </div>
      ) : null}
      {!loading && !error ? <pre className={styles.noteContent}>{content}</pre> : null}
    </Modal>
  )
}
