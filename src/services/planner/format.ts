export const formatMinutes = (minutes: number): string => {
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60
  if (hours === 0) {
    return `${remainder} 分钟`
  }
  if (remainder === 0) {
    return `${hours} 小时`
  }
  return `${hours} 小时 ${remainder} 分钟`
}
