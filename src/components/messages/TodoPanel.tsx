import clsx from 'clsx'
import { useState } from 'react'
import {
  IconCheckedOutline14,
  IconChevronDownOutline14,
  IconChevronRightOutline14,
} from '../base/icons.js'
import { setSessionTodos, useChatStore } from '../../services/chat/store.js'
import styles from './TodoPanel.module.css'

const NO_TODOS: [] = []

/** 会话级任务清单：Agent 用 update_todo 维护，用户也可以直接勾选或清除。 */
export const TodoPanel = ({ sessionId }: { sessionId: string }) => {
  const todos = useChatStore((state) => state.sessionCache[sessionId]?.todos ?? NO_TODOS)
  const [open, setOpen] = useState(true)
  if (todos.length === 0) {
    return null
  }
  const completed = todos.filter((todo) => todo.done).length
  const allDone = completed === todos.length
  const toggle = (id: string) => {
    setSessionTodos(
      sessionId,
      todos.map((todo) => (todo.id === id ? { ...todo, done: !todo.done } : todo))
    )
  }
  return (
    <section className={clsx(styles.panel, allDone && styles.panelDone)} aria-label="任务清单">
      <div className={styles.header}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <span className={styles.progress}>
            {completed}/{todos.length}
          </span>
          <span className={styles.title}>{allDone ? '任务已完成' : '任务清单'}</span>
          {open ? <IconChevronDownOutline14 /> : <IconChevronRightOutline14 />}
        </button>
        <span className={styles.hint}>
          {allDone ? '可以继续追问或开始新任务' : 'AI 会按清单推进'}
        </span>
        <button
          type="button"
          className={styles.clear}
          onClick={() => setSessionTodos(sessionId, [])}
        >
          清除
        </button>
      </div>
      {open ? (
        <ul className={styles.list}>
          {todos.map((todo) => (
            <li key={todo.id}>
              <button
                type="button"
                className={clsx(styles.item, todo.done && styles.itemDone)}
                aria-pressed={todo.done}
                onClick={() => toggle(todo.id)}
              >
                <span className={clsx(styles.check, todo.done && styles.checkDone)}>
                  {todo.done ? <IconCheckedOutline14 /> : null}
                </span>
                <span className={styles.text}>{todo.text}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
