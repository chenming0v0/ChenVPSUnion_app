import type { User } from './types'

export const permissions: Record<string, string> = {
  'server:read': '查看主机与指标',
  'server:all': '管理主机',
  'docker:read': '查看 Docker',
  'docker:restart': '重启容器',
  'docker:pull': '拉取镜像',
  'docker:all': '管理 Docker',
  'bash:exec': '执行终端命令',
  'notes:read': '查看备忘',
  'notes:all': '编辑备忘',
  'token:manage': '管理 Token',
  'team:admin': '管理团队',
  'audit:read': '查看操作日志',
}

export function can(user: User, permission: string) {
  const category = permission.split(':')[0]
  return (
    user.role === 'Owner' || user.permissions?.includes(permission) || user.permissions?.includes(`${category}:all`)
  )
}

export function canAddServer(user: User) {
  return can(user, 'server:all') && (user.role === 'Owner' || user.includeFutureHosts)
}
export function canGrant(user: User, code: string) {
  return can(user, code) && (user.role === 'Owner' || code !== 'team:admin')
}
export function scopeKey(user: User) {
  return JSON.stringify([
    user.id,
    user.role,
    user.includeFutureHosts,
    [...(user.serverIds ?? [])].sort(),
    [...(user.permissions ?? [])].sort(),
  ])
}
