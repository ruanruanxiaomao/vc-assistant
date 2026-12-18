import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  createSkill,
  deleteSkill,
  importGithubSkill,
  importSkillArchive,
  importWorkspaceSkill,
  listInstalledSkills,
  setSkillEnabled,
} from '../../services/skills/skills.js'
import type { SkillEntry, SkillImportResult } from '../../services/skills/types.js'
import { setSkillsEnabled, useSettings } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './SkillSettings.module.css'

const sourceLabels: Record<SkillEntry['source'], string> = {
  github: 'GitHub',
  zip: '本地 ZIP',
  manual: '手动创建',
  agent: 'Agent 创建',
  workspace: '工作区导入',
  builtin: '内置技能',
}

const importSummary = (result: SkillImportResult) => {
  const parts = [`已导入：${result.imported.join('、') || '无'}`]
  if (result.skipped.length) {
    parts.push(`跳过同名：${result.skipped.join('、')}`)
  }
  if (result.warnings.length) {
    parts.push(`警告：${result.warnings.slice(0, 2).join('；')}`)
  }
  return parts.join('；')
}

export const SkillSettings = () => {
  const t = useTranslate()
  const enabled = useSettings((state) => state.skillsEnabled)
  const [skills, setSkills] = useState<SkillEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [github, setGithub] = useState('')
  const [workspacePath, setWorkspacePath] = useState('')
  const [manualOpen, setManualOpen] = useState(false)
  const [manual, setManual] = useState({ name: '', description: '', instructions: '' })
  const [preview, setPreview] = useState<SkillEntry | null>(null)
  const [deleting, setDeleting] = useState<SkillEntry | null>(null)
  const zipRef = useRef<HTMLInputElement>(null)

  const refresh = async () => {
    setLoading(true)
    try {
      setSkills(await listInstalledSkills())
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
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

  const run = async (action: () => Promise<void>) => {
    if (busy) {
      return
    }
    setBusy(true)
    try {
      await action()
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  const importGithub = () =>
    run(async () => {
      if (!github.trim()) {
        throw new Error('请填写 GitHub 仓库链接')
      }
      const result = await importGithubSkill(github.trim())
      setGithub('')
      await refresh()
      showToast(importSummary(result))
    })

  const importZip = (file: File) =>
    run(async () => {
      const result = await importSkillArchive(new Uint8Array(await file.arrayBuffer()), 'zip')
      await refresh()
      showToast(importSummary(result))
    })

  const importWorkspace = () =>
    run(async () => {
      if (!workspacePath.trim()) {
        throw new Error('请填写技能文件夹路径')
      }
      const skill = await importWorkspaceSkill(workspacePath.trim())
      setWorkspacePath('')
      await refresh()
      showToast(`已导入：${skill.name}`)
    })

  const createManual = () =>
    run(async () => {
      if (!manual.name.trim() || !manual.description.trim() || !manual.instructions.trim()) {
        throw new Error('请填写名称、描述和指令')
      }
      await createSkill({
        name: manual.name.trim(),
        description: manual.description.trim(),
        instructions: manual.instructions.trim(),
        source: 'manual',
      })
      setManual({ name: '', description: '', instructions: '' })
      setManualOpen(false)
      await refresh()
      showToast('技能已创建')
    })

  const toggle = (skill: SkillEntry) =>
    run(async () => {
      await setSkillEnabled(skill.name, !skill.enabled)
      setSkills((current) =>
        current.map((item) =>
          item.name === skill.name ? { ...item, enabled: !skill.enabled } : item
        )
      )
    })

  const remove = () =>
    run(async () => {
      if (!deleting) {
        return
      }
      await deleteSkill(deleting.name)
      setSkills((current) => current.filter((item) => item.name !== deleting.name))
      setDeleting(null)
      if (preview?.name === deleting.name) {
        setPreview(null)
      }
      showToast('技能已删除')
    })

  return (
    <section className={styles.card} aria-labelledby="skill-settings-title">
      <header className={styles.header}>
        <div>
          <h2 id="skill-settings-title">技能设置</h2>
          <p>
            导入可复用流程。内置通用技能默认直接进入上下文；其他启用技能由 AI
            按消息自动选择，聊天顶部也可勾选本对话要引用的技能。
          </p>
        </div>
        <label className={styles.masterSwitch}>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setSkillsEnabled(event.target.checked)}
          />
          启用技能
        </label>
      </header>

      <div className={styles.notice}>
        技能可能包含提示词注入。请只导入可信来源，脚本不会自动执行；不需要时关闭总开关或单个技能。
      </div>

      <div className={styles.importGrid}>
        <div className={styles.importCard}>
          <h3>GitHub 仓库</h3>
          <p>支持 owner/repo、完整链接和仓库内技能路径。</p>
          <div className={styles.inlineForm}>
            <input
              value={github}
              disabled={busy}
              onChange={(event) => setGithub(event.target.value)}
              placeholder="owner/repo 或 https://github.com/owner/repo"
            />
            <Button disabled={busy || !enabled} onClick={() => void importGithub()}>
              下载并导入
            </Button>
          </div>
        </div>

        <div className={styles.importCard}>
          <h3>本地 ZIP</h3>
          <p>选择包含 SKILL.md 的压缩包，最大 25MB。</p>
          <Button
            variant="outlined"
            disabled={busy || !enabled}
            onClick={() => zipRef.current?.click()}
          >
            选择 ZIP 文件
          </Button>
          <input
            ref={zipRef}
            hidden
            type="file"
            accept=".zip,application/zip"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (file) {
                void importZip(file)
              }
            }}
          />
        </div>

        <div className={styles.importCard}>
          <h3>从工作区导入</h3>
          <p>填写包含 SKILL.md 的文件夹，也可以直接填写文件路径。</p>
          <div className={styles.inlineForm}>
            <input
              value={workspacePath}
              disabled={busy}
              onChange={(event) => setWorkspacePath(event.target.value)}
              placeholder="例如：考研数英全科深度学习系统"
            />
            <Button disabled={busy || !enabled} onClick={() => void importWorkspace()}>
              导入
            </Button>
          </div>
        </div>
      </div>

      <div className={styles.manual}>
        <button type="button" onClick={() => setManualOpen((value) => !value)}>
          {manualOpen ? '收起创建表单' : '手动创建技能'}
        </button>
        {manualOpen ? (
          <div className={styles.manualForm}>
            <input
              value={manual.name}
              disabled={busy}
              onChange={(event) => setManual((form) => ({ ...form, name: event.target.value }))}
              placeholder="技能名称，例如 weekly-report"
            />
            <input
              value={manual.description}
              disabled={busy}
              onChange={(event) =>
                setManual((form) => ({ ...form, description: event.target.value }))
              }
              placeholder="技能描述：做什么、什么时候使用"
            />
            <textarea
              value={manual.instructions}
              disabled={busy}
              rows={5}
              onChange={(event) =>
                setManual((form) => ({ ...form, instructions: event.target.value }))
              }
              placeholder="技能指令：步骤、输出格式、注意事项"
            />
            <Button disabled={busy || !enabled} onClick={() => void createManual()}>
              创建技能
            </Button>
          </div>
        ) : null}
      </div>

      <div className={styles.libraryHeader}>
        <h3>已安装技能</h3>
        <span>
          {skills.filter((skill) => skill.enabled).length} / {skills.length} 启用
        </span>
        <Button variant="outlined" size="s" disabled={loading} onClick={() => void refresh()}>
          刷新
        </Button>
      </div>

      {loading ? (
        <div className={styles.empty}>正在读取技能库…</div>
      ) : skills.length === 0 ? (
        <div className={styles.empty}>还没有技能。可从 GitHub、ZIP、工作区导入，或手动创建。</div>
      ) : (
        <div className={styles.list}>
          {skills.map((skill) => (
            <article key={skill.name} className={styles.skill}>
              <div className={styles.skillTop}>
                <div>
                  <h4>{skill.name}</h4>
                  <span>
                    {sourceLabels[skill.source]} · {skill.fileCount} 个文件
                    {skill.autoload ? ' · 常驻上下文' : ''}
                  </span>
                </div>
                <label>
                  <input
                    type="checkbox"
                    checked={skill.enabled}
                    disabled={busy || !enabled}
                    onChange={() => void toggle(skill)}
                  />
                  {skill.enabled ? '已启用' : '已停用'}
                </label>
              </div>
              <p>{skill.description}</p>
              <div className={styles.skillActions}>
                <Button
                  variant="outlined"
                  size="s"
                  disabled={busy}
                  onClick={() => setPreview(skill)}
                >
                  查看指令
                </Button>
                <Button
                  variant="dangerOutlined"
                  size="s"
                  disabled={busy}
                  onClick={() => setDeleting(skill)}
                >
                  删除
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      {preview ? (
        <Modal
          title={preview.name}
          closable
          onClose={() => setPreview(null)}
          className={styles.previewModal}
        >
          <pre className={styles.preview}>{preview.instructions}</pre>
        </Modal>
      ) : null}

      {deleting ? (
        <Modal
          title="删除技能"
          onClose={() => setDeleting(null)}
          footer={
            <>
              <Button variant="outlined" disabled={busy} onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button variant="danger" disabled={busy} onClick={() => void remove()}>
                确认删除
              </Button>
            </>
          }
        >
          确定删除“{deleting.name}”吗？技能文件夹及全部资源都会被删除。
        </Modal>
      ) : null}
    </section>
  )
}
