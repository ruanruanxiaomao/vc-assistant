const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

const pad = (value: number) => String(value).padStart(2, '0')

export const isDateString = (value: unknown): value is string =>
  typeof value === 'string' && DATE_PATTERN.test(value)

/** 只解析日期本身，避免 UTC 解析和夏令时造成的跨日偏移。 */
export const parseLocalDate = (value: string): Date | null => {
  if (!isDateString(value)) {
    return null
  }
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(0)
  date.setFullYear(year, month - 1, day)
  date.setHours(12, 0, 0, 0)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null
  }
  return date
}

export const formatLocalDate = (date: Date): string =>
  `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

export const todayLocalDate = (now = new Date()): string => formatLocalDate(now)

export const addDays = (value: string, amount: number): string => {
  const date = parseLocalDate(value)
  if (!date) {
    throw new Error(`无效日期：${value}`)
  }
  date.setDate(date.getDate() + amount)
  return formatLocalDate(date)
}

const calendarDayNumber = (value: string): number => {
  const date = parseLocalDate(value)
  if (!date) {
    return Number.NaN
  }
  const utcDate = new Date(0)
  utcDate.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate())
  utcDate.setUTCHours(0, 0, 0, 0)
  return utcDate.getTime() / 86_400_000
}

/** 按日历日计算，不受两端时区或夏令时影响。 */
export const diffInDays = (later: string, earlier: string): number =>
  calendarDayNumber(later) - calendarDayNumber(earlier)

export const weekdayLabel = (value: string): string => {
  const date = parseLocalDate(value)
  return date ? WEEKDAYS[date.getDay()] : ''
}

export const formatDateLabel = (value: string): string => {
  const date = parseLocalDate(value)
  if (!date) {
    return value
  }
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

export const formatDateRange = (start: string, end: string): string =>
  `${formatDateLabel(start)} - ${formatDateLabel(end)}`

export const relativeDateLabel = (value: string, today = todayLocalDate()): string => {
  const difference = diffInDays(value, today)
  if (difference === 0) {
    return '今天'
  }
  if (difference === 1) {
    return '明天'
  }
  if (difference === -1) {
    return '昨天'
  }
  return formatDateLabel(value)
}

export const formatLocalTimestamp = (timestamp: number): string => {
  const date = new Date(timestamp)
  return `${formatLocalDate(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
