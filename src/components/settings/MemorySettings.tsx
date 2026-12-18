import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { setMemoryMode, useSettings, type Locale } from '../../services/settings.js'
import {
  clearAllMemories,
  createMemory,
  loadMemories,
  removeMemory,
  replaceMemory,
  setMemoryPinned,
} from '../../services/memory/memory.js'
import type { MemoryEntry, MemoryMode, MemoryType } from '../../services/memory/types.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Select } from '../base/Select.js'
import { showToast } from '../base/toastState.js'
import styles from './MemorySettings.module.css'

const memoryTypes: MemoryType[] = ['preference', 'fact', 'project', 'event', 'procedure']
const typeLabels: Record<MemoryType, Record<Locale, string>> = {
  preference: { 'zh-CN': '偏好', 'en-US': 'Preference' },
  fact: { 'zh-CN': '事实', 'en-US': 'Fact' },
  project: { 'zh-CN': '项目 / 目标', 'en-US': 'Project / Goal' },
  event: { 'zh-CN': '事件', 'en-US': 'Event' },
  procedure: { 'zh-CN': '做法', 'en-US': 'Procedure' },
}

export const MemorySettings = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const mode = useSettings((state) => state.memoryMode)
  const [entries, setEntries] = useState<MemoryEntry[]>([])
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<{ text: string; type: MemoryType }>({ text: '', type: 'fact' })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)

  const refresh = async () => {
    try {
      setEntries(await loadMemories())
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
    }
  }

  useEffect(() => {
    void refresh()
    window.addEventListener('memory-updated', refresh)
    return () => window.removeEventListener('memory-updated', refresh)
  }, [])

  const visible = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase()
    return entries.filter(
      (memory) =>
        !memory.invalidatedAt && (!keyword || memory.text.toLocaleLowerCase().includes(keyword))
    )
  }, [entries, query])

  const save = async () => {
    if (!form.text.trim()) {
      showToast(t('memoryText'))
      return
    }
    try {
      if (editingId) {
        await replaceMemory(editingId, form.text, form.type)
      } else {
        await createMemory(form.text, form.type)
      }
      setForm({ text: '', type: form.type })
      setEditingId(null)
      await refresh()
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <>
      <section className={styles.card} aria-labelledby="memory-settings-title">
        <div className={styles.heading}>
          <div>
            <h3 id="memory-settings-title">{t('memoryTitle')}</h3>
            <p>{t('memoryDescription')}</p>
          </div>
          <span className={styles.count}>{visible.length}</span>
        </div>

        <div className={styles.modeLabel}>{t('memoryMode')}</div>
        <div className={styles.modes}>
          {(['off', 'manual', 'auto'] as MemoryMode[]).map((value) => (
            <button
              key={value}
              type="button"
              className={mode === value ? styles.modeActive : ''}
              onClick={() => setMemoryMode(value)}
            >
              <strong>
                {t(
                  value === 'off' ? 'memoryOff' : value === 'manual' ? 'memoryManual' : 'memoryAuto'
                )}
              </strong>
              <small>
                {t(
                  value === 'off'
                    ? 'memoryOffDesc'
                    : value === 'manual'
                      ? 'memoryManualDesc'
                      : 'memoryAutoDesc'
                )}
              </small>
            </button>
          ))}
        </div>

        <div className={styles.form}>
          <Select
            ariaLabel={t('memoryMode')}
            value={form.type}
            options={memoryTypes.map((type) => ({ value: type, label: typeLabels[type][locale] }))}
            onChange={(value) => setForm((current) => ({ ...current, type: value as MemoryType }))}
          />
          <textarea
            value={form.text}
            maxLength={600}
            rows={3}
            disabled={mode === 'off'}
            placeholder={t('memoryText')}
            onChange={(event) => setForm((current) => ({ ...current, text: event.target.value }))}
          />
          <div className={styles.formActions}>
            {editingId ? (
              <Button
                variant="outlined"
                size="s"
                onClick={() => {
                  setEditingId(null)
                  setForm({ text: '', type: form.type })
                }}
              >
                {t('cancel')}
              </Button>
            ) : null}
            <Button size="s" disabled={mode === 'off'} onClick={() => void save()}>
              {editingId ? t('memorySave') : t('memoryAdd')}
            </Button>
          </div>
        </div>

        <input
          className={styles.search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('memorySearch')}
        />

        <div className={styles.list}>
          {visible.length === 0 ? (
            <div className={styles.empty}>{t('memoryEmpty')}</div>
          ) : (
            visible.map((memory) => (
              <article key={memory.id} className={styles.item}>
                <div className={styles.itemTop}>
                  <span className={styles.type}>{typeLabels[memory.type][locale]}</span>
                  <span>{new Date(memory.updatedAt).toLocaleDateString(locale)}</span>
                </div>
                <p>{memory.text}</p>
                <div className={styles.itemActions}>
                  <button
                    type="button"
                    onClick={() => void setMemoryPinned(memory.id, !memory.pinned)}
                  >
                    {memory.pinned ? t('memoryUnpin') : t('memoryPin')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(memory.id)
                      setForm({ text: memory.text, type: memory.type })
                    }}
                  >
                    {t('memoryEdit')}
                  </button>
                  <button
                    type="button"
                    className={styles.danger}
                    onClick={async () => {
                      await removeMemory(memory.id)
                      await refresh()
                    }}
                  >
                    {t('memoryDelete')}
                  </button>
                </div>
              </article>
            ))
          )}
        </div>

        <p className={styles.privacy}>{t('memoryPrivacy')}</p>
        <Button
          variant="dangerOutlined"
          size="s"
          disabled={entries.every((memory) => memory.invalidatedAt)}
          onClick={() => setConfirmClear(true)}
        >
          {t('memoryClear')}
        </Button>
      </section>

      {confirmClear ? (
        <Modal
          title={t('memoryClearConfirmTitle')}
          onClose={() => setConfirmClear(false)}
          footer={
            <>
              <Button variant="outlined" onClick={() => setConfirmClear(false)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                onClick={async () => {
                  await clearAllMemories()
                  setConfirmClear(false)
                  await refresh()
                  showToast(t('memoryCleared'))
                }}
              >
                {t('memoryClear')}
              </Button>
            </>
          }
        >
          {t('memoryClearConfirmDescription')}
        </Modal>
      ) : null}
    </>
  )
}
