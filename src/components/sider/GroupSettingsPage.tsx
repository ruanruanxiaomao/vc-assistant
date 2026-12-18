import { useEffect, useRef, useState } from 'react'
import { PageShell } from '../navigation/PageShell.js'
import {
  GROUP_PRESETS,
  loadGroupRoles,
  saveGroupRoles,
  type GroupParticipant,
} from '../../services/chat/group.js'
import { createGroupSession, updateGroupSession, useChatStore } from '../../services/chat/store.js'
import { closeGroupSettings, useGroupSettings } from './groupSettingsState.js'
import { showToast } from '../base/toastState.js'
import { Button } from '../base/Button.js'
import { useSettings, type SpeechProviderId } from '../../services/settings.js'
import styles from './GroupSettingsPage.module.css'

const COLORS = ['#d97706', '#2563eb', '#dc2626', '#059669', '#7c3aed', '#0891b2']
const TTS_VOICES: Record<SpeechProviderId, { value: string; label: string }[]> = {
  local: [
    { value: 'en_US-hfc_female', label: 'en_US-hfc_female · 英文女声' },
    { value: 'en_US-hfc_male', label: 'en_US-hfc_male · 英文男声' },
    { value: 'en_US-joe', label: 'en_US-joe · 英文男声' },
  ],
  deepseek: [
    { value: 'stella', label: 'stella · 女声' },
    { value: 'tide', label: 'tide · 男声' },
  ],
  'openai-compatible': [
    { value: 'alloy', label: 'alloy' },
    { value: 'echo', label: 'echo' },
    { value: 'fable', label: 'fable' },
    { value: 'onyx', label: 'onyx' },
    { value: 'nova', label: 'nova' },
    { value: 'shimmer', label: 'shimmer' },
  ],
}
const newRole = (): GroupParticipant => ({
  id: `custom-${Date.now().toString(36)}`,
  name: '',
  role: '',
  color: COLORS[Math.floor(Math.random() * COLORS.length)],
})

/** 全屏群聊设置页：新建群聊和已有群聊的设置共用。 */
export const GroupSettingsPage = () => {
  const mode = useGroupSettings((state) => state.mode)
  const session = useChatStore((state) =>
    mode?.kind === 'edit' ? state.sessionCache[mode.sessionId] : undefined
  )
  const [title, setTitle] = useState('AI 讨论组')
  const [roles, setRoles] = useState<GroupParticipant[]>(() => loadGroupRoles())
  const [selected, setSelected] = useState<string[]>([])
  const [maxTurns, setMaxTurns] = useState(0)
  const [editing, setEditing] = useState<GroupParticipant | null>(null)
  const profiles = useSettings((state) => state.modelProfiles)
  const ttsProvider = useSettings((state) => state.ttsProvider)
  const initialized = useRef('')

  useEffect(() => {
    if (!mode) {
      initialized.current = ''
      return
    }
    const key = mode.kind === 'create' ? 'create' : mode.sessionId
    if (initialized.current === key) {
      return
    }
    initialized.current = key
    const saved = loadGroupRoles()
    if (mode.kind === 'edit' && session) {
      const participants = session.group?.participants ?? []
      const extra = participants.filter((person) => !saved.some((role) => role.id === person.id))
      setRoles([...saved, ...extra])
      setSelected(participants.map((person) => person.id))
      setTitle(session.title)
      setMaxTurns(session.group?.maxTurns ?? 0)
    } else {
      setRoles(saved)
      setSelected(saved.slice(0, 3).map((person) => person.id))
      setTitle('AI 讨论组')
      setMaxTurns(0)
    }
    setEditing(null)
  }, [mode, session])

  if (!mode) {
    return null
  }

  const toggle = (id: string) =>
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    )

  const updateRoles = (next: GroupParticipant[]) => {
    setRoles(next)
    saveGroupRoles(next)
  }

  const move = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= roles.length) {
      return
    }
    const next = [...roles]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    updateRoles(next)
  }

  const saveEditing = () => {
    if (!editing?.name.trim() || !editing.role.trim()) {
      showToast('名称和角色设定不能为空')
      return
    }
    const role = {
      ...editing,
      name: editing.name.trim().slice(0, 24),
      role: editing.role.trim().slice(0, 600),
    }
    const exists = roles.some((item) => item.id === role.id)
    updateRoles(
      exists ? roles.map((item) => (item.id === role.id ? role : item)) : [...roles, role]
    )
    setSelected((current) => (current.includes(role.id) ? current : [...current, role.id]))
    setEditing(null)
  }

  const save = () => {
    const participants = roles.filter((person) => selected.includes(person.id)).slice(0, 6)
    if (participants.length < 2) {
      showToast('至少选择 2 位成员')
      return
    }
    const turns =
      maxTurns === 0 ? participants.length : Math.max(1, Math.min(maxTurns, participants.length))
    const group = { participants, maxTurns: turns }
    if (mode.kind === 'create') {
      const id = createGroupSession(participants)
      if (id) {
        updateGroupSession(id, { title, group })
      }
      showToast('AI 讨论组已创建')
    } else {
      updateGroupSession(mode.sessionId, { title, group })
      showToast('群聊设置已保存')
    }
    closeGroupSettings()
  }

  return (
    <PageShell
      title={mode.kind === 'create' ? '新建 AI 讨论组' : '群聊设置'}
      description="成员按顺序轮流发言，共享同一段上下文；@名字 可以只让其中一位回复。"
      onBack={closeGroupSettings}
    >
      <div className={styles.form}>
        <label className={styles.field}>
          <span>群聊名称</span>
          <input
            value={title}
            maxLength={40}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="AI 讨论组"
          />
        </label>

        <section className={styles.section}>
          <div className={styles.sectionHeader}>
            <h3>成员与发言顺序</h3>
            <Button variant="outlined" size="s" onClick={() => setEditing(newRole())}>
              新建角色
            </Button>
          </div>
          <p className={styles.hint}>
            勾选参会成员，用 ↑↓ 调整发言顺序；最多 6 位。角色设定会作为该成员的系统提示词。
          </p>
          <div className={styles.list}>
            {roles.map((person, index) => (
              <div key={person.id} className={styles.row}>
                <input
                  type="checkbox"
                  checked={selected.includes(person.id)}
                  onChange={() => toggle(person.id)}
                />
                <span className={styles.person}>
                  <strong style={{ color: person.color }}>{person.name}</strong>
                  <small>
                    {person.modelId
                      ? (profiles.find((profile) => profile.id === person.modelId)?.name ??
                        '跟随全局')
                      : '跟随全局'}
                    {person.ttsVoice ? ` · 音色 ${person.ttsVoice}` : ''}
                    {' · '}
                    {person.role}
                  </small>
                </span>
                <div className={styles.rowActions}>
                  <Button variant="outlined" size="s" onClick={() => move(index, -1)}>
                    ↑
                  </Button>
                  <Button variant="outlined" size="s" onClick={() => move(index, 1)}>
                    ↓
                  </Button>
                  <Button variant="outlined" size="s" onClick={() => setEditing({ ...person })}>
                    编辑
                  </Button>
                  <Button
                    variant="dangerOutlined"
                    size="s"
                    onClick={() => {
                      updateRoles(roles.filter((item) => item.id !== person.id))
                      setSelected((current) => current.filter((id) => id !== person.id))
                    }}
                  >
                    删除
                  </Button>
                </div>
              </div>
            ))}
          </div>
          <div className={styles.inlineActions}>
            <Button
              variant="outlined"
              onClick={() => {
                updateRoles(GROUP_PRESETS)
                setSelected(GROUP_PRESETS.slice(0, 3).map((person) => person.id))
                setEditing(null)
              }}
            >
              恢复默认角色
            </Button>
          </div>
        </section>

        <section className={styles.section}>
          <h3>发言设置</h3>
          <label className={styles.field}>
            <span>每次提问最多发言人数</span>
            <select value={maxTurns} onChange={(event) => setMaxTurns(Number(event.target.value))}>
              <option value={0}>全部成员（{selected.length} 位）</option>
              {Array.from(
                { length: Math.max(0, selected.length - 1) },
                (_, index) => index + 1
              ).map((count) => (
                <option key={count} value={count}>
                  {count} 位
                </option>
              ))}
            </select>
          </label>
          <p className={styles.hint}>
            限制人数可以减少 token 消耗；未说完的成员本轮不发言，下一轮再从第一位开始。
          </p>
          <div className={styles.lockedRow}>
            <span>发言顺序</span>
            <span>轮流发言 · 已锁定</span>
          </div>
          <div className={styles.lockedRow}>
            <span>同一成员连续发言</span>
            <span>禁止 · 已锁定</span>
          </div>
          <div className={styles.lockedRow}>
            <span>发言人标签</span>
            <span>开启 · 已锁定</span>
          </div>
          <div className={styles.lockedRow}>
            <span>上下文与压缩</span>
            <span>跟随全局设置 · 已锁定</span>
          </div>
          <p className={styles.hint}>
            这些选项直接影响共享上下文、缓存命中和防死循环；改动它们会破坏群聊效果，因此不可修改。
          </p>
        </section>

        {editing ? (
          <section className={styles.editor}>
            <h3>{roles.some((item) => item.id === editing.id) ? '编辑角色' : '新建角色'}</h3>
            <label className={styles.field}>
              <span>名字（用 @名字 指定这位成员）</span>
              <input
                value={editing.name}
                maxLength={24}
                autoFocus
                onChange={(event) =>
                  setEditing((current) =>
                    current ? { ...current, name: event.target.value } : current
                  )
                }
              />
            </label>
            <label className={styles.field}>
              <span>角色设定</span>
              <textarea
                value={editing.role}
                rows={4}
                maxLength={600}
                onChange={(event) =>
                  setEditing((current) =>
                    current ? { ...current, role: event.target.value } : current
                  )
                }
              />
            </label>
            <label className={styles.field}>
              <span>使用模型（不同成员可用不同模型）</span>
              <select
                value={editing.modelId ?? ''}
                onChange={(event) =>
                  setEditing((current) =>
                    current ? { ...current, modelId: event.target.value || undefined } : current
                  )
                }
              >
                <option value="">跟随全局</option>
                {profiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.name || profile.model} · {profile.model}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              <span>音色（不同成员可用不同音色，留空跟随全局）</span>
              {ttsProvider === 'local' ? (
                <select
                  value={editing.ttsVoice ?? ''}
                  onChange={(event) =>
                    setEditing((current) =>
                      current ? { ...current, ttsVoice: event.target.value || undefined } : current
                    )
                  }
                >
                  <option value="">跟随全局</option>
                  {TTS_VOICES.local.map((voice) => (
                    <option key={voice.value} value={voice.value}>
                      {voice.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={editing.ttsVoice ?? ''}
                  list="group-tts-voices"
                  placeholder={
                    ttsProvider === 'deepseek' ? '例如 stella、tide' : '例如 alloy、nova'
                  }
                  onChange={(event) =>
                    setEditing((current) =>
                      current ? { ...current, ttsVoice: event.target.value || undefined } : current
                    )
                  }
                />
              )}
              <datalist id="group-tts-voices">
                {TTS_VOICES[ttsProvider].map((voice) => (
                  <option key={voice.value} value={voice.value}>
                    {voice.label}
                  </option>
                ))}
              </datalist>
            </label>
            <div className={styles.colors}>
              {COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={styles.colorDot}
                  style={{
                    backgroundColor: color,
                    outline: editing.color === color ? color : 'none',
                  }}
                  aria-label={`颜色 ${color}`}
                  onClick={() =>
                    setEditing((current) => (current ? { ...current, color } : current))
                  }
                />
              ))}
            </div>
            <div className={styles.inlineActions}>
              <Button variant="outlined" onClick={() => setEditing(null)}>
                取消
              </Button>
              <Button onClick={saveEditing}>保存角色</Button>
            </div>
          </section>
        ) : null}

        <div className={styles.footer}>
          <Button variant="outlined" onClick={closeGroupSettings}>
            取消
          </Button>
          <Button onClick={save}>{mode.kind === 'create' ? '创建讨论组' : '保存设置'}</Button>
        </div>
      </div>
    </PageShell>
  )
}
