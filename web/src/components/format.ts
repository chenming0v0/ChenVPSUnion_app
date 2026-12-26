export function time(value?: string, short = false) {
  if (!value || value.startsWith('0001-')) return '暂无记录'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('zh-CN', {
    year: short ? undefined : 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}
export function bytes(value?: number, precision = 1) {
  if (value == null || !Number.isFinite(value)) return '—'
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    unit++
    value /= 1024
  }
  return `${Number(value.toFixed(unit === 0 ? 0 : precision))} ${units[unit]}`
}
export function speed(value: number) {
  if (!Number.isFinite(value)) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2
  return `${value.toFixed(digits)} ${units[unit]}/s`
}

export function percent(value?: number) {
  return value == null || !Number.isFinite(value) ? '—' : `${Number(value.toFixed(1))}%`
}
export function duration(seconds: number) {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  return `${days ? `${days} 天 ` : ''}${hours} 小时 ${Math.floor((seconds % 3600) / 60)} 分钟`
}
export function toggle(items: string[], id: string) {
  return items.includes(id) ? items.filter((item) => item !== id) : [...items, id]
}
import { matches } from './search-engine'

export function searchText(query: string, ...values: (string | undefined)[]) {
  return matches(query, ...values)
}
