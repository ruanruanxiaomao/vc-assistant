import { useId, useState } from 'react'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import {
  formatVoiceReminderMarkdown,
  validateVoiceReminderTask,
  type VoiceReminderPreview,
  type VoiceReminderRepeat,
  type VoiceReminderTask,
} from '../../services/voiceNotes/index.js'
import { useSettings } from '../../services/settings.js'
import { copyText } from '../../utils/clipboard.js'
import { voiceNotesText } from './text.js'
import styles from './VoiceNotesPanel.module.css'

const validationText = (
  issue: Exclude<ReturnType<typeof validateVoiceReminderTask>, null>,
  text: (typeof voiceNotesText)['zh-CN']
) => {
  const messages = {
    title: text.invalidTitle,
    prompt: text.invalidPrompt,
    date: text.invalidDate,
    time: text.invalidTime,
    past: text.invalidPast,
  }
  return messages[issue]
}

export const ReminderPreviewModal = ({
  preview,
  onClose,
}: {
  preview: VoiceReminderPreview
  onClose: () => void
}) => {
  const locale = useSettings((state) => state.locale)
  const t = voiceNotesText[locale]
  const [task, setTask] = useState<VoiceReminderTask>(preview.task)
  const id = useId()
  const issue = validateVoiceReminderTask(task)

  const copyPreview = async () => {
    const copied = await copyText(formatVoiceReminderMarkdown({ ...preview, task }))
    showToast(copied ? t.previewCopied : t.copyFailed)
  }

  return (
    <Modal
      title={t.reminderTitle}
      closable
      onClose={onClose}
      className={styles.reminderModal}
      mainClassName={styles.reminderMain}
      footer={
        <>
          <Button variant="outlined" onClick={onClose}>
            {t.close}
          </Button>
          <Button disabled={issue !== null} onClick={() => void copyPreview()}>
            {t.copyPreview}
          </Button>
        </>
      }
    >
      <div className={styles.reminderBody}>
        <p className={styles.reminderNotice}>{t.reminderNotice}</p>
        <div className={styles.formGrid}>
          <label className={styles.fieldWide} htmlFor={`${id}-title`}>
            <span>{t.taskTitle}</span>
            <input
              id={`${id}-title`}
              value={task.title}
              placeholder={t.titlePlaceholder}
              onChange={(event) =>
                setTask((current) => ({ ...current, title: event.target.value }))
              }
            />
          </label>
          <label htmlFor={`${id}-category`}>
            <span>{t.taskCategory}</span>
            <input
              id={`${id}-category`}
              value={task.category}
              placeholder={t.categoryPlaceholder}
              onChange={(event) =>
                setTask((current) => ({ ...current, category: event.target.value }))
              }
            />
          </label>
          <label htmlFor={`${id}-repeat`}>
            <span>{t.taskRepeat}</span>
            <select
              id={`${id}-repeat`}
              value={task.repeat}
              onChange={(event) => {
                const repeat = event.target.value
                if (repeat === 'once' || repeat === 'daily' || repeat === 'weekdays') {
                  setTask((current) => ({ ...current, repeat: repeat as VoiceReminderRepeat }))
                }
              }}
            >
              <option value="once">{t.repeatOnce}</option>
              <option value="daily">{t.repeatDaily}</option>
              <option value="weekdays">{t.repeatWeekdays}</option>
            </select>
          </label>
          <label htmlFor={`${id}-date`}>
            <span>{t.taskDate}</span>
            <input
              id={`${id}-date`}
              type="date"
              value={task.date}
              onChange={(event) => setTask((current) => ({ ...current, date: event.target.value }))}
            />
          </label>
          <label htmlFor={`${id}-time`}>
            <span>{t.taskTime}</span>
            <input
              id={`${id}-time`}
              type="time"
              value={task.time}
              onChange={(event) => setTask((current) => ({ ...current, time: event.target.value }))}
            />
          </label>
          <label className={styles.fieldWide} htmlFor={`${id}-prompt`}>
            <span>{t.taskPrompt}</span>
            <textarea
              id={`${id}-prompt`}
              rows={7}
              value={task.prompt}
              onChange={(event) =>
                setTask((current) => ({ ...current, prompt: event.target.value }))
              }
            />
          </label>
        </div>
        {issue ? (
          <p className={styles.validationError} role="alert">
            {validationText(issue, t)}
          </p>
        ) : null}
        {preview.sourcePath ? (
          <p className={styles.sourcePath}>
            <span>{t.source}</span>
            <code>{preview.sourcePath}</code>
          </p>
        ) : null}
      </div>
    </Modal>
  )
}
