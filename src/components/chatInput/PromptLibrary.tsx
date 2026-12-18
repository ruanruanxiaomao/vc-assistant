import clsx from 'clsx'
import { useEffect, useState } from 'react'
import type { PromptTemplate } from '../../services/prompts.js'
import { newPrompt, resetPrompts, savePrompts } from '../../services/prompts.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from './PromptLibrary.module.css'

export const PromptMenu = ({
  prompts,
  activeIndex,
  onApply,
  onManage,
}: {
  prompts: PromptTemplate[]
  activeIndex: number
  onApply: (prompt: PromptTemplate) => void
  onManage: () => void
}) => (
  <div className={styles.menu} role="listbox" aria-label="提示词">
    <div className={styles.menuHeader}>提示词</div>
    {prompts.length === 0 ? <div className={styles.empty}>没有匹配的提示词</div> : null}
    {prompts.map((prompt, index) => (
      <button
        key={prompt.id}
        type="button"
        role="option"
        aria-selected={index === activeIndex}
        className={clsx(styles.option, index === activeIndex && styles.optionActive)}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => onApply(prompt)}
      >
        <span className={styles.optionTitle}>{prompt.title}</span>
        <span className={styles.optionText}>
          {prompt.content.replace(/\s+/g, ' ').slice(0, 72)}
        </span>
      </button>
    ))}
    <button
      type="button"
      className={styles.manage}
      onPointerDown={(event) => event.preventDefault()}
      onClick={onManage}
    >
      管理提示词…
    </button>
  </div>
)

export const PromptManager = ({
  open,
  prompts,
  onClose,
  onChange,
}: {
  open: boolean
  prompts: PromptTemplate[]
  onClose: () => void
  onChange: (prompts: PromptTemplate[]) => void
}) => {
  const [editing, setEditing] = useState<PromptTemplate | null>(null)

  useEffect(() => {
    if (!open) {
      setEditing(null)
    }
  }, [open])

  const save = () => {
    if (!editing) {
      return
    }
    const title = editing.title.trim()
    const content = editing.content.trim()
    if (!title || !content) {
      return
    }
    const exists = prompts.some((prompt) => prompt.id === editing.id)
    const next = exists
      ? prompts.map((prompt) =>
          prompt.id === editing.id ? { ...prompt, title, content, builtin: false } : prompt
        )
      : [...prompts, { ...editing, title, content, builtin: false }]
    onChange(savePrompts(next))
    setEditing(null)
  }

  const remove = (id: string) => {
    onChange(savePrompts(prompts.filter((prompt) => prompt.id !== id)))
    if (editing?.id === id) {
      setEditing(null)
    }
  }

  return !open ? null : (
    <Modal
      title="我的提示词"
      onClose={onClose}
      footer={
        <>
          <Button
            variant="outlined"
            onClick={() => {
              onChange(savePrompts(resetPrompts()))
              setEditing(null)
            }}
          >
            恢复默认
          </Button>
          <Button variant="outlined" onClick={onClose}>
            关闭
          </Button>
        </>
      }
    >
      {editing ? (
        <div className={styles.editor}>
          <label className={styles.field}>
            <span>名称</span>
            <input
              value={editing.title}
              maxLength={40}
              autoFocus
              onChange={(event) =>
                setEditing((current) =>
                  current ? { ...current, title: event.target.value } : current
                )
              }
            />
          </label>
          <label className={styles.field}>
            <span>提示词内容</span>
            <textarea
              value={editing.content}
              rows={5}
              maxLength={4000}
              onChange={(event) =>
                setEditing((current) =>
                  current ? { ...current, content: event.target.value } : current
                )
              }
            />
          </label>
          <div className={styles.editorActions}>
            <Button variant="outlined" onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button disabled={!editing.title.trim() || !editing.content.trim()} onClick={save}>
              保存
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.list}>
            {prompts.map((prompt) => (
              <div key={prompt.id} className={styles.row}>
                <div className={styles.rowText}>
                  <strong>{prompt.title}</strong>
                  <small>{prompt.content.replace(/\s+/g, ' ').slice(0, 80)}</small>
                </div>
                <Button
                  variant="outlined"
                  size="s"
                  onClick={() => setEditing({ ...prompt, builtin: false })}
                >
                  编辑
                </Button>
                <Button variant="dangerOutlined" size="s" onClick={() => remove(prompt.id)}>
                  删除
                </Button>
              </div>
            ))}
            {prompts.length === 0 ? <div className={styles.empty}>还没有提示词。</div> : null}
          </div>
          <div className={styles.editorActions}>
            <Button onClick={() => setEditing(newPrompt())}>新建提示词</Button>
          </div>
        </>
      )}
    </Modal>
  )
}
