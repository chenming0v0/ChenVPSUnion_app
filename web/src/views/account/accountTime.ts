import type { User } from '../../api/types'
import { time } from '../../components/format'

export const languages: Record<string, string> = { 'zh-CN': '简体中文', 'zh-TW': '繁體中文', 'en-US': 'English' }
export const zones = ['UTC', 'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Tokyo', 'Asia/Singapore', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney']

export function accountTime(value: string, user: User) {
  if (!user.timezone && !user.language) return time(value)
  try {
    return new Date(value).toLocaleString(user.language || 'zh-CN', { timeZone: user.timezone || undefined })
  } catch {
    return time(value)
  }
}
