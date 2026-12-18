export type VoiceReminderRepeat = 'once' | 'daily' | 'weekdays'

export type VoiceReminderTask = {
  title: string
  prompt: string
  category: string
  date: string
  time: string
  repeat: VoiceReminderRepeat
}

export type VoiceReminderPreview = {
  task: VoiceReminderTask
  sourcePath?: string
}

type ReminderPreviewOptions = {
  now?: Date
  category?: string
  promptPrefix?: string
  sourcePath?: string
}

export type VoiceReminderValidationIssue = 'title' | 'prompt' | 'date' | 'time' | 'past' | null

const pad = (value: number) => String(value).padStart(2, '0')

const localDate = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

const localTime = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`

const reminderTitle = (text: string) => {
  const firstLine =
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? ''
  const cleaned = firstLine
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/, '')
    .replace(/[`*_~]/g, '')
    .trim()
  const characters = Array.from(cleaned || '语音速记')
  return characters.length > 48 ? `${characters.slice(0, 48).join('')}…` : characters.join('')
}

/**
 * 纯本地地生成提醒草稿。这里不访问模型、记忆、任务存储或系统调度器。
 * 默认建议下一个整点，用户必须在预览中确认内容。
 */
export const buildVoiceReminderPreview = (
  text: string,
  options: ReminderPreviewOptions = {}
): VoiceReminderPreview => {
  const content = text.trim()
  if (!content) {
    throw new Error('速记内容不能为空')
  }
  const now = options.now ?? new Date()
  const suggested = new Date(now)
  suggested.setMinutes(0, 0, 0)
  suggested.setHours(suggested.getHours() + 1)

  return {
    task: {
      title: reminderTitle(content),
      prompt: `${options.promptPrefix ?? '请提醒我：'}${content}`,
      category: options.category ?? '速记',
      date: localDate(suggested),
      time: localTime(suggested),
      repeat: 'once',
    },
    ...(options.sourcePath ? { sourcePath: options.sourcePath } : {}),
  }
}

const validDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) {
    return false
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
}

const validTime = (value: string) => {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  return Boolean(match && Number(match[1]) <= 23 && Number(match[2]) <= 59)
}

export const validateVoiceReminderTask = (
  task: VoiceReminderTask,
  now = new Date()
): VoiceReminderValidationIssue => {
  if (!task.title.trim()) {
    return 'title'
  }
  if (!task.prompt.trim()) {
    return 'prompt'
  }
  if (!validDate(task.date)) {
    return 'date'
  }
  if (!validTime(task.time)) {
    return 'time'
  }
  if (task.repeat === 'once') {
    const trigger = new Date(`${task.date}T${task.time}:00`).getTime()
    if (!Number.isFinite(trigger) || trigger <= now.getTime()) {
      return 'past'
    }
  }
  return null
}

export const formatVoiceReminderMarkdown = (preview: VoiceReminderPreview) => {
  const { task } = preview
  return [
    '# 提醒预览',
    '',
    `- 标题：${task.title}`,
    `- 分类：${task.category}`,
    `- 日期：${task.date}`,
    `- 时间：${task.time}`,
    `- 重复：${task.repeat}`,
    ...(preview.sourcePath ? [`- 来源：\`${preview.sourcePath}\``] : []),
    '',
    '## 执行内容',
    '',
    task.prompt,
    '',
  ].join('\n')
}
