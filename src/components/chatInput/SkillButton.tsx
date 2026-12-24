import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { listInstalledSkills } from '../../services/skills/skills.js'
import type { SkillEntry } from '../../services/skills/types.js'
import { useSettings } from '../../services/settings.js'
import { IconCode16 } from '../base/icons.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { DRAFT_SESSION_KEY, useSkillSelection } from './skillSelection.js'
import picker from './ToolPicker.module.css'
import styles from './SkillButton.module.css'

const EMPTY_SELECTION: string[] = []
const sourceLabels: Record<SkillEntry['source'], string> = {
  github: 'GitHub',
  zip: '本地 ZIP',
  manual: '手动创建',
  agent: 'Agent 创建',
  workspace: '工作区导入',
  builtin: '内置技能',
}

export const SkillButton = ({
  sessionId,
  compact = false,
}: {
  sessionId: string | null
  compact?: boolean
}) => {
  const t = useTranslate()
  const enabled = useSettings((state) => state.skillsEnabled)
  const sessionKey = sessionId ?? DRAFT_SESSION_KEY
  const selected = useSkillSelection((state) => state.selected[sessionKey] ?? EMPTY_SELECTION)
  const toggle = useSkillSelection((state) => state.toggle)
  const clear = useSkillSelection((state) => state.clear)
  const [open, setOpen] = useState(false)
  const [skills, setSkills] = useState<SkillEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')

  const refresh = async () => {
    setLoading(true)
    setError('')
    try {
      setSkills(await listInstalledSkills())
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : String(refreshError))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
    const onUpdated = () => void refresh()
    window.addEventListener('skills-updated', onUpdated)
    return () => window.removeEventListener('skills-updated', onUpdated)
  }, [])

  const selectedCount = useMemo(
    () =>
      enabled
        ? skills.filter(
            (skill) => skill.enabled && !skill.autoload && selected.includes(skill.name)
          ).length
        : 0,
    [enabled, selected, skills]
  )
  const visible = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase()
    return skills.filter(
      (skill) =>
        !keyword ||
        skill.name.toLocaleLowerCase().includes(keyword) ||
        skill.description.toLocaleLowerCase().includes(keyword)
    )
  }, [query, skills])

  return (
    <>
      <button
        type="button"
        className={clsx(
          picker.button,
          compact && picker.compact,
          selectedCount > 0 && picker.active
        )}
        aria-label="选择引用技能"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="选择引用技能"
        onClick={() => {
          setQuery('')
          setOpen(true)
          void refresh()
        }}
      >
        <IconCode16 />
        {!compact ? <span>技能</span> : null}
        {selectedCount > 0 ? <span className={picker.badge}>{selectedCount}</span> : null}
      </button>

      {open ? (
        <Modal
          title="选择技能"
          closable
          className={picker.dialog}
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button
                variant="outlined"
                disabled={selectedCount === 0}
                onClick={() => clear(sessionKey)}
              >
                清除引用
              </Button>
              <Button
                variant="outlined"
                onClick={() => {
                  setOpen(false)
                  openSettings('skills')
                }}
              >
                技能设置
              </Button>
              <Button onClick={() => setOpen(false)}>{t('confirm')}</Button>
            </>
          }
        >
          <div className={picker.explanation}>
            开启的技能会由 AI
            根据消息自动选择是否使用；内置通用技能默认直接进入上下文，无需勾选引用。
            勾选“引用”后，本对话会立即加载该技能的完整指令；关闭或停用的技能不会进入上下文。
          </div>

          {!enabled ? (
            <div className={picker.notice}>
              技能总开关已关闭，本对话不会加载任何技能。
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  openSettings('skills')
                }}
              >
                前往开启
              </button>
            </div>
          ) : null}

          <input
            className={styles.search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索技能名称或用途"
            aria-label="搜索技能"
          />

          {loading ? (
            <div className={picker.empty}>正在读取技能库…</div>
          ) : error ? (
            <div className={styles.error}>{error}</div>
          ) : visible.length === 0 ? (
            <div className={picker.empty}>
              {skills.length === 0
                ? '还没有技能，可在“技能设置”中导入或创建。'
                : '没有匹配的技能。'}
            </div>
          ) : (
            <div className={picker.list}>
              {visible.map((skill) => {
                const checked = enabled && skill.enabled && selected.includes(skill.name)
                return (
                  <label
                    key={skill.name}
                    className={clsx(picker.item, !skill.enabled && picker.disabled)}
                  >
                    <div className={picker.itemText}>
                      <div className={picker.itemTitle}>
                        <strong>{skill.name}</strong>
                        <span>{sourceLabels[skill.source]}</span>
                        {skill.autoload ? <span>常驻上下文</span> : null}
                        {!skill.enabled ? <span>已停用</span> : null}
                      </div>
                      <p>{skill.description}</p>
                    </div>
                    {skill.autoload ? (
                      <span className={styles.auto}>自动生效</span>
                    ) : (
                      <span className={picker.reference}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!enabled || !skill.enabled}
                          onChange={() => {
                            if (!checked && selectedCount >= 5) {
                              showToast('本对话最多同时引用 5 个技能')
                              return
                            }
                            toggle(sessionKey, skill.name)
                          }}
                        />
                        引用
                      </span>
                    )}
                  </label>
                )
              })}
            </div>
          )}
        </Modal>
      ) : null}
    </>
  )
}
