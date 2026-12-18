const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const isSameDay = (left: Date, right: Date) =>
  left.getFullYear() === right.getFullYear() &&
  left.getMonth() === right.getMonth() &&
  left.getDate() === right.getDate()

export const formatTime = (date: Date): string => timeFormatter.format(date)

export const formatDateTime = (date: Date): string => dateTimeFormatter.format(date)

export const formatDate = (date: Date): string => dateFormatter.format(date)

export const formatRelativeDue = (dueAt: Date, now: Date): string => {
  const diff = dueAt.getTime() - now.getTime()
  if (diff <= 0) {
    return '已到期'
  }
  if (diff < 60_000) {
    return `${Math.max(1, Math.ceil(diff / 1000))} 秒后`
  }
  if (diff < 3_600_000) {
    return `${Math.ceil(diff / 60_000)} 分钟后`
  }
  if (isSameDay(dueAt, now)) {
    return `今天 ${formatTime(dueAt)}`
  }
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (isSameDay(dueAt, tomorrow)) {
    return `明天 ${formatTime(dueAt)}`
  }
  if (diff < 86_400_000) {
    return `${Math.ceil(diff / 3_600_000)} 小时后`
  }
  return `${Math.ceil(diff / 86_400_000)} 天后`
}
