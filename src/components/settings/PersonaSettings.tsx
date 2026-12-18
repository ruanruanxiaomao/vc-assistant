import { useEffect, useRef, useState } from 'react'
import {
  createDraftPersona,
  generatePersonaDraft,
  getAllPersonas,
  parseCharacterCard,
  toCharacterCard,
  usePersonaStore,
  type Persona,
} from '../../services/persona/personas.js'
import { useSettings } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import styles from './PersonaSettings.module.css'

const downloadJson = (persona: Persona) => {
  const blob = new Blob([JSON.stringify(toCharacterCard(persona), null, 2)], {
    type: 'application/json;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${persona.name.replace(/[\\/:*?"<>|]/g, '_') || 'persona'}.json`
  a.click()
  URL.revokeObjectURL(url)
}

export const PersonaSettings = () => {
  const custom = usePersonaStore((s) => s.custom)
  const activeId = usePersonaStore((s) => s.activeId)
  const setActive = usePersonaStore((s) => s.setActive)
  const saveCustom = usePersonaStore((s) => s.saveCustom)
  const deleteCustom = usePersonaStore((s) => s.deleteCustom)
  const [editing, setEditing] = useState<Persona | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [aiPrompt, setAiPrompt] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const hasApiKey = useSettings((s) => !!s.apiKey)

  useEffect(
    () => () => {
      abortRef.current?.abort()
    },
    []
  )

  const generateDraft = async () => {
    const description = aiPrompt.trim()
    if (!description || aiBusy) {
      return
    }
    if (!hasApiKey) {
      showToast('请先在「文本模型」里配置 API Key，再让 AI 生成人设。')
      return
    }
    const controller = new AbortController()
    abortRef.current = controller
    setAiBusy(true)
    try {
      const draft = await generatePersonaDraft(description, controller.signal)
      if (draft) {
        setEditing(draft)
        setAiPrompt('')
        showToast('AI 已生成人设草案并填入编辑器，检查后保存即可。')
      } else {
        showToast('生成失败：模型输出不符合角色卡格式，请换个描述再试。')
      }
    } finally {
      setAiBusy(false)
    }
  }

  const all = getAllPersonas()
  const presets = all.filter((p) => p.builtin)
  const activePersona = all.find((p) => p.id === activeId) ?? null

  const updateDraft = (patch: Partial<Persona>) => {
    setEditing((draft) => (draft ? { ...draft, ...patch } : draft))
  }

  const saveDraft = () => {
    if (!editing) {
      return
    }
    if (!editing.name.trim()) {
      showToast('名称不能为空。')
      return
    }
    saveCustom({ ...editing, name: editing.name.trim() })
    setEditing(null)
    showToast('人设已保存。')
  }

  const importCard = async (file: File) => {
    try {
      const parsed = parseCharacterCard(JSON.parse(await file.text()))
      if (!parsed) {
        showToast('角色卡解析失败：缺少 name 字段。')
        return
      }
      saveCustom(parsed)
      showToast(`已导入人设「${parsed.name}」。`)
    } catch {
      showToast('角色卡解析失败，请确认是有效的 JSON 文件。')
    }
  }

  const personaRow = (persona: Persona) => (
    <div className={styles.row} key={persona.id}>
      <div className={styles.rowMain}>
        <strong>
          {persona.name}
          {persona.id === activeId ? <span className={styles.activeChip}>使用中</span> : null}
        </strong>
        <p>{persona.description || persona.personality}</p>
        {persona.tags.length > 0 ? <small>{persona.tags.join(' · ')}</small> : null}
      </div>
      <div className={styles.rowActions}>
        {persona.id === activeId ? (
          <Button variant="outlined" size="s" onClick={() => setActive(null)}>
            停用
          </Button>
        ) : (
          <Button size="s" onClick={() => setActive(persona.id)}>
            启用
          </Button>
        )}
        <Button variant="outlined" size="s" onClick={() => downloadJson(persona)}>
          导出
        </Button>
        {!persona.builtin ? (
          <>
            <Button
              variant="outlined"
              size="s"
              onClick={() => {
                setEditing({ ...persona })
                setConfirmDeleteId(null)
              }}
            >
              编辑
            </Button>
            {confirmDeleteId === persona.id ? (
              <Button
                variant="danger"
                size="s"
                onClick={() => {
                  deleteCustom(persona.id)
                  setConfirmDeleteId(null)
                  if (editing?.id === persona.id) {
                    setEditing(null)
                  }
                }}
              >
                确认删除
              </Button>
            ) : (
              <Button
                variant="dangerOutlined"
                size="s"
                onClick={() => setConfirmDeleteId(persona.id)}
              >
                删除
              </Button>
            )}
          </>
        ) : null}
      </div>
    </div>
  )

  return (
    <section className={styles.card} aria-labelledby="persona-settings-title">
      <div className={styles.heading}>
        <div>
          <h3 id="persona-settings-title">AI 人设</h3>
          <p>
            设定对话 AI
            的角色与教法：先选预设或自建人设，启用后每轮对话都会带上人设的描述、性格和系统提示词（其中
            {' {{original}} '}会替换为你的全局系统提示词）。
            {activePersona
              ? `当前启用：${activePersona.name}`
              : '当前未启用任何人设，使用全局系统提示词。'}
          </p>
        </div>
      </div>

      <h4 className={styles.subTitle}>内置预设</h4>
      <div className={styles.list}>{presets.map(personaRow)}</div>

      <div className={styles.aiBox}>
        <h4 className={styles.subTitle}>让 AI 帮我定人设</h4>
        <p className={styles.empty}>
          用一句话描述你想要的人设，AI
          会生成草案直接填到下方编辑器；检查无误后点「保存人设」再启用。
        </p>
        <div className={styles.aiRow}>
          <label className={`${styles.field} ${styles.aiField}`}>
            <span>想要什么样的 AI？</span>
            <input
              value={aiPrompt}
              maxLength={200}
              placeholder="例如：温柔的物理老师，讲相对论多用生活比喻，先问我卡在哪再讲"
              disabled={aiBusy}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  void generateDraft()
                }
              }}
            />
          </label>
          <Button
            size="m"
            disabled={aiBusy || !aiPrompt.trim()}
            onClick={() => void generateDraft()}
          >
            {aiBusy ? '生成中…' : '生成草案'}
          </Button>
        </div>
      </div>

      <div className={styles.sectionHead}>
        <h4 className={styles.subTitle}>自定义人设</h4>
        <div className={styles.rowActions}>
          <Button
            variant="outlined"
            size="s"
            onClick={() => {
              setEditing(createDraftPersona())
              setConfirmDeleteId(null)
            }}
          >
            新建人设
          </Button>
          <Button variant="outlined" size="s" onClick={() => fileRef.current?.click()}>
            导入角色卡 JSON
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) {
                void importCard(file)
              }
              e.target.value = ''
            }}
          />
        </div>
      </div>
      {custom.length > 0 ? (
        <div className={styles.list}>{custom.map(personaRow)}</div>
      ) : (
        <p className={styles.empty}>
          还没有自定义人设。用内置预设改一版，或导入现成的角色卡 JSON。
        </p>
      )}

      {editing ? (
        <div className={styles.editor}>
          <div className={styles.grid}>
            <label className={styles.field}>
              <span>名称 *</span>
              <input
                value={editing.name}
                maxLength={24}
                onChange={(e) => updateDraft({ name: e.target.value })}
                placeholder="如：考研数学专家"
              />
            </label>
            <label className={styles.field}>
              <span>标签（逗号分隔）</span>
              <input
                value={editing.tags.join(', ')}
                onChange={(e) =>
                  updateDraft({
                    tags: e.target.value
                      .split(/[,，]/)
                      .map((t) => t.trim())
                      .filter(Boolean),
                  })
                }
                placeholder="考研, 数学"
              />
            </label>
          </div>
          <label className={styles.field}>
            <span>描述（每轮都会发送，写清专长与背景）</span>
            <textarea
              rows={3}
              value={editing.description}
              onChange={(e) => updateDraft({ description: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>性格（简短，决定说话方式）</span>
            <textarea
              rows={2}
              value={editing.personality}
              onChange={(e) => updateDraft({ personality: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>场景（对话的初始情境）</span>
            <textarea
              rows={2}
              value={editing.scenario}
              onChange={(e) => updateDraft({ scenario: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>开场白（第一人称示例，仅预览用）</span>
            <textarea
              rows={2}
              value={editing.firstMes}
              onChange={(e) => updateDraft({ firstMes: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>示例对话（用 &lt;START&gt; 分隔，只取首段注入）</span>
            <textarea
              rows={5}
              value={editing.mesExample}
              onChange={(e) => updateDraft({ mesExample: e.target.value })}
              placeholder={'<START>\n{{user}}：……\n{{char}}：……'}
            />
          </label>
          <label className={styles.field}>
            <span>系统提示词（留有 {'{{original}}'} 时回填你的全局提示词）</span>
            <textarea
              rows={7}
              value={editing.systemPrompt}
              onChange={(e) => updateDraft({ systemPrompt: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>资料清单（每行一项，仅供自己参考，不发送给模型）</span>
            <textarea
              rows={4}
              value={editing.materials.join('\n')}
              onChange={(e) =>
                updateDraft({
                  materials: e.target.value.split('\n').filter((m) => m.trim()),
                })
              }
              placeholder={'当年度考试大纲\n教材章节与习题\n历年真题'}
            />
          </label>
          <label className={styles.field}>
            <span>备注（不发送给模型）</span>
            <textarea
              rows={2}
              value={editing.creatorNotes}
              onChange={(e) => updateDraft({ creatorNotes: e.target.value })}
            />
          </label>
          <div className={styles.rowActions}>
            <Button size="m" onClick={saveDraft}>
              保存人设
            </Button>
            <Button variant="outlined" size="m" onClick={() => setEditing(null)}>
              取消
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
