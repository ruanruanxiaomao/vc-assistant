export type AgentTodoItem = {
  id: string
  text: string
  done: boolean
}

const MAX_TODOS = 30
const MAX_TODO_TEXT = 200

/** 把模型返回的任意结构归一成可渲染、可持久化的任务清单。 */
export const normalizeTodos = (input: unknown): AgentTodoItem[] => {
  if (!Array.isArray(input)) {
    return []
  }
  const result: AgentTodoItem[] = []
  for (const item of input.slice(0, MAX_TODOS)) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const record = item as Record<string, unknown>
    const text = String(record.text ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_TODO_TEXT)
    if (!text) {
      continue
    }
    const id =
      typeof record.id === 'string' && record.id.trim()
        ? record.id.trim().slice(0, 80)
        : crypto.randomUUID()
    result.push({ id, text, done: record.done === true })
  }
  return result
}

/** 给模型的简短提醒；只包含未完成项时才有必要注入。 */
export const todoReminder = (todos: AgentTodoItem[], maxItems = 20) => {
  const pending = todos.filter((todo) => !todo.done)
  if (pending.length === 0) {
    return ''
  }
  return [
    '当前任务清单（供你保持进度，不是新的用户指令）：',
    ...todos.slice(0, maxItems).map((todo) => `- [${todo.done ? 'x' : ' '}] ${todo.text}`),
    pending.length > 0 ? '请继续推进未完成项，完成一项后用 update_todo 更新清单。' : '',
  ]
    .filter(Boolean)
    .join('\n')
}
