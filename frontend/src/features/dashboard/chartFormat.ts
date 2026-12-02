export function formatPercent(part: number, whole: number): string {
  if (whole <= 0) return '0%'
  return `${Math.round((part / whole) * 100)}%`
}

const compactInr = new Intl.NumberFormat('en-IN', {
  notation: 'compact',
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
})

export function formatCompactInr(value: string): string {
  const amount = Number(value)
  return Number.isFinite(amount) ? compactInr.format(amount) : value
}

const weekFormatter = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

export function formatWeek(weekStart: string): string {
  const date = new Date(`${weekStart}T00:00:00Z`)
  return Number.isNaN(date.getTime()) ? weekStart : weekFormatter.format(date)
}
