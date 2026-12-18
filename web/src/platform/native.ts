import { Capacitor, registerPlugin } from '@capacitor/core'
import type { Host, Note } from '../api/types'

export interface CacheStatus {
  serverUrl: string
  locked: boolean
  cursor: number
  count: number
  email: string
  updatedAt: string
}
export interface OfflineData {
  items: Note[]
  directory: Host[]
}
interface Credentials {
  email: string
  refreshToken: string
}
interface OfflinePlugin {
  status(): Promise<CacheStatus>
  configure(options: { serverUrl: string; locked?: boolean }): Promise<void>
  saveSession(options: Credentials): Promise<void>
  session(): Promise<Credentials>
  apply(options: OfflineData & { cursor: number; full: boolean }): Promise<void>
  read(): Promise<OfflineData>
  clear(options: { logout: boolean }): Promise<void>
}

export const android = Capacitor.getPlatform() === 'android'
export const offline = registerPlugin<OfflinePlugin>('OfflineNotes')

export function serverOrigin(value: string) {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw new Error('请输入完整的 HTTPS 控制端地址')
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('仅支持 HTTPS 域名和端口，请移除账号、路径与参数')
  }
  return url.origin
}

// 串行执行原生写入，确保退出时的清空发生在已提交的同步之后。
let writes = Promise.resolve()
export function nativeWrite(operation: () => Promise<void>) {
  const next = writes.then(operation)
  writes = next.catch(() => undefined)
  return next
}
