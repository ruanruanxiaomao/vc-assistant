import clsx from 'clsx'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button } from '../base/Button.js'
import { IconCheckedOutline14, IconRefreshOutline16, IconTrashOutline16 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { VoiceButton } from '../chatInput/VoiceButton.js'
import { useVoiceInput } from '../chatInput/useVoiceInput.js'
import {
  buildVoiceReminderPreview,
  deleteVoiceNote,
  listVoiceNotes,
  saveVoiceNote,
  VOICE_NOTES_DIRECTORY,
  voiceNotesStorageAvailable,
  type VoiceNoteEntry,
  type VoiceReminderPreview,
} from '../../services/voiceNotes/index.js'
import { useSettings } from '../../services/settings.js'
import { sendToKyInbox } from '../../services/bridge/localAiServer.js'
import { ReminderPreviewModal } from './ReminderPreviewModal.js'
import { formatVoiceNoteDate, voiceNotesText } from './text.js'
import { VoiceNoteViewerModal } from './VoiceNoteViewerModal.js'
import styles from './VoiceNotesPanel.module.css'

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

export const VoiceNotesPanel = ({ className }: { className?: string }) => {
  const locale = useSettings((state) => state.locale)
  const asrProvider = useSettings((state) => state.asrProvider)
  const panelId = useId()
  const t = voiceNotesText[locale]
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [sendingKy, setSendingKy] = useState(false)
  const [notes, setNotes] = useState<VoiceNoteEntry[]>([])
  const [loadingNotes, setLoadingNotes] = useState(false)
  const [notesError, setNotesError] = useState('')
  const [viewerEntry, setViewerEntry] = useState<VoiceNoteEntry | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<VoiceNoteEntry | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [reminderPreview, setReminderPreview] = useState<VoiceReminderPreview | null>(null)
  const savingRef = useRef(false)
  const listRequestRef = useRef(0)
  const storageAvailable = voiceNotesStorageAvailable()

  const appendTranscript = useCallback((text: string) => {
    setDraft((current) => (current.trim() ? `${current.replace(/\s+$/, '')}\n\n${text}` : text))
  }, [])
  const voice = useVoiceInput(appendTranscript)
  const voiceBusy = voice.status !== 'idle'
  const hasDraft = Boolean(draft.trim())

  const refreshNotes = useCallback(async () => {
    const request = ++listRequestRef.current
    if (!voiceNotesStorageAvailable()) {
      setNotes([])
      setNotesError('')
      setLoadingNotes(false)
      return
    }
    setLoadingNotes(true)
    setNotesError('')
    try {
      const next = await listVoiceNotes()
      if (listRequestRef.current === request) {
        setNotes(next)
      }
    } catch (error) {
      if (listRequestRef.current === request) {
        setNotesError(errorText(error))
      }
    } finally {
      if (listRequestRef.current === request) {
        setLoadingNotes(false)
      }
    }
  }, [])

  useEffect(() => {
    void refreshNotes()
  }, [refreshNotes])

  const save = async () => {
    if (!draft.trim() || savingRef.current || voiceBusy || !storageAvailable) {
      return
    }
    const textToSave = draft
    savingRef.current = true
    setSaving(true)
    try {
      await saveVoiceNote(textToSave)
      // 保存期间仍可能开始新录音或继续编辑，只清除实际保存的那份草稿。
      setDraft((current) => (current === textToSave ? '' : current))
      await refreshNotes()
      showToast(t.saved)
    } catch (error) {
      showToast(`${t.saveFailed}：${errorText(error)}`)
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const sendDraftToKy = async () => {
    const content = draft.trim()
    if (!content || sendingKy || voiceBusy) {
      return
    }
    setSendingKy(true)
    try {
      const firstLine = content.split('\n').map((line) => line.trim()).find(Boolean) ?? ''
      await sendToKyInbox(firstLine.slice(0, 40) || t.title, content)
      showToast(t.sentKy)
    } catch (error) {
      showToast(`${t.sendKyFailed}：${errorText(error)}`)
    } finally {
      setSendingKy(false)
    }
  }

  const createReminder = (content: string, sourcePath?: string) => {
    if (!content.trim() || voiceBusy) {
      return
    }
    try {
      setReminderPreview(
        buildVoiceReminderPreview(content, {
          category: locale === 'zh-CN' ? '速记' : 'Voice note',
          promptPrefix: locale === 'zh-CN' ? '请提醒我：' : 'Please remind me: ',
          sourcePath,
        })
      )
    } catch (error) {
      showToast(errorText(error))
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) {
      return
    }
    setDeleting(true)
    try {
      await deleteVoiceNote(deleteTarget.path)
      // 让删除前发出的列表请求失效，避免旧结果把文件重新显示回来。
      listRequestRef.current++
      setLoadingNotes(false)
      setNotes((current) => current.filter((note) => note.path !== deleteTarget.path))
      if (viewerEntry?.path === deleteTarget.path) {
        setViewerEntry(null)
      }
      setDeleteTarget(null)
      showToast(t.deleted)
    } catch (error) {
      showToast(`${t.deleteFailed}：${errorText(error)}`)
    } finally {
      setDeleting(false)
    }
  }

  const providerLabel =
    asrProvider === 'local' ? t.localAsr : asrProvider === 'deepseek' ? t.deepSeekAsr : t.openAiAsr
  const statusText = !voice.available
    ? t.requiresHttps
    : voice.status === 'recording'
      ? t.recording
      : voice.status === 'transcribing'
        ? t.transcribing
        : t.startHint

  return (
    <section className={clsx(styles.panel, className)} aria-labelledby={`${panelId}-title`}>
      <header className={styles.header}>
        <div>
          <h2 id={`${panelId}-title`}>{t.title}</h2>
          <p>{t.subtitle}</p>
        </div>
        <IconButton
          icon={<IconRefreshOutline16 />}
          size="m"
          tooltip={t.refresh}
          disabled={loadingNotes}
          onClick={() => void refreshNotes()}
        />
      </header>

      <div className={styles.privacyNote}>
        <IconCheckedOutline14 />
        <p>{t.privacy}</p>
      </div>

      <div className={styles.recorder}>
        <div className={styles.recorderTop}>
          <div
            className={clsx(styles.micFrame, voice.status === 'recording' && styles.micRecording)}
          >
            <VoiceButton
              status={voice.status}
              seconds={voice.seconds}
              disabled={!voice.available}
              onClick={() => void voice.toggle()}
            />
          </div>
          <div className={styles.recorderStatus}>
            <div className={styles.providerLine}>
              <span
                className={clsx(
                  styles.providerDot,
                  asrProvider === 'local' && styles.providerDotLocal
                )}
              />
              <span>{providerLabel}</span>
              {voice.status === 'recording' ? (
                <span className={styles.recordingTime}>{t.duration(voice.seconds)}</span>
              ) : null}
            </div>
            <p>{statusText}</p>
            {asrProvider !== 'local' ? (
              <p className={styles.cloudWarning}>{t.cloudAsrWarning}</p>
            ) : null}
          </div>
        </div>

        <label className={styles.editorLabel} htmlFor={`${panelId}-transcript`}>
          {t.transcriptLabel}
        </label>
        <textarea
          id={`${panelId}-transcript`}
          className={styles.transcript}
          value={draft}
          placeholder={t.transcriptPlaceholder}
          disabled={voiceBusy}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className={styles.editorFooter}>
          <span className={styles.characterCount}>{t.characterCount(draft.length)}</span>
          <div className={styles.editorActions}>
            <Button
              variant="outlined"
              disabled={!hasDraft || voiceBusy || sendingKy}
              onClick={() => void sendDraftToKy()}
            >
              {sendingKy ? t.sendingKy : t.sendKy}
            </Button>
            <Button
              variant="outlined"
              disabled={!hasDraft || voiceBusy || saving}
              onClick={() => createReminder(draft)}
            >
              {t.reminder}
            </Button>
            <Button
              disabled={!hasDraft || voiceBusy || saving || !storageAvailable}
              title={!storageAvailable ? t.androidOnly : !hasDraft ? t.saveDisabled : undefined}
              onClick={() => void save()}
            >
              {saving ? t.saving : t.save}
            </Button>
          </div>
        </div>
      </div>

      <section className={styles.notesSection} aria-labelledby={`${panelId}-notes`}>
        <div className={styles.notesHeading}>
          <div>
            <h3 id={`${panelId}-notes`}>{t.notes}</h3>
            <code>{VOICE_NOTES_DIRECTORY}</code>
          </div>
          <span className={styles.notesCount}>{t.notesCount(notes.length)}</span>
        </div>

        {!storageAvailable ? <p className={styles.storageNotice}>{t.androidOnly}</p> : null}
        {loadingNotes ? <p className={styles.listStatus}>{t.loading}</p> : null}
        {!loadingNotes && notesError ? (
          <div className={styles.listError} role="alert">
            <p>
              {t.listFailed}：{notesError}
            </p>
            <Button variant="outlined" size="m" onClick={() => void refreshNotes()}>
              {t.refresh}
            </Button>
          </div>
        ) : null}
        {!loadingNotes && !notesError && storageAvailable && notes.length === 0 ? (
          <p className={styles.emptyState}>{t.empty}</p>
        ) : null}
        {notes.length > 0 ? (
          <ul className={styles.notesList}>
            {notes.map((note) => (
              <li className={styles.noteRow} key={note.path}>
                <button
                  type="button"
                  className={styles.noteSummary}
                  title={note.path}
                  onClick={() => setViewerEntry(note)}
                >
                  <span className={styles.noteName}>{note.name}</span>
                  <span className={styles.noteMeta}>
                    {formatVoiceNoteDate(note.modifiedAt, locale, note.name)} ·{' '}
                    {t.fileSize(note.size)}
                  </span>
                </button>
                <Button variant="outlined" size="m" onClick={() => setViewerEntry(note)}>
                  {t.open}
                </Button>
                <IconButton
                  icon={<IconTrashOutline16 />}
                  size="m"
                  tooltip={t.delete}
                  aria-label={`${t.delete} ${note.name}`}
                  className={styles.deleteIcon}
                  onClick={() => setDeleteTarget(note)}
                />
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {viewerEntry ? (
        <VoiceNoteViewerModal
          entry={viewerEntry}
          onClose={() => setViewerEntry(null)}
          onDelete={setDeleteTarget}
          onReminder={createReminder}
        />
      ) : null}
      {deleteTarget ? (
        <Modal
          title={t.deleteTitle}
          onClose={() => {
            if (!deleting) {
              setDeleteTarget(null)
            }
          }}
          className={styles.deleteModal}
          footer={
            <>
              <Button variant="outlined" disabled={deleting} onClick={() => setDeleteTarget(null)}>
                {t.cancel}
              </Button>
              <Button variant="danger" disabled={deleting} onClick={() => void confirmDelete()}>
                {deleting ? t.deleting : t.confirmDelete}
              </Button>
            </>
          }
        >
          <div className={styles.deleteBody}>
            <p>{t.deleteDescription}</p>
            <code>{deleteTarget.path}</code>
          </div>
        </Modal>
      ) : null}
      {reminderPreview ? (
        <ReminderPreviewModal preview={reminderPreview} onClose={() => setReminderPreview(null)} />
      ) : null}
    </section>
  )
}
