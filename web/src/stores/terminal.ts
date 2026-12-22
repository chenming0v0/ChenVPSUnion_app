import { create } from 'zustand'
import { query, segment } from '../api/client'
import { can } from '../api/permissions'
import type { Container, Server } from '../api/types'
import { navigate, notify, useApp } from './app'

export interface Tab {
  id: number
  title: string
  subtitle: string
  path: string
  hostId: string
  status: 'connecting' | 'open' | 'closed'
  attempt: number
}
interface TerminalState {
  tabs: Tab[]
  current: number | null
  picker: boolean
  pickerTab: 'all' | 'recent' | 'docker'
  recentSsh: string[]
  sidebar: boolean
  shortcuts: boolean
  clearRequest: number
}
const initial: TerminalState = {
  tabs: [],
  current: null,
  picker: false,
  pickerTab: 'all',
  recentSsh: [],
  sidebar: true,
  shortcuts: false,
  clearRequest: 0,
}
export const useTerminal = create<TerminalState>(() => initial)
const { getState, setState } = useTerminal
let nextId = 0

export function hasSsh(server: Server) {
  return server.mode === 'ssh' || Boolean(server.username)
}
export function openTab(server: Server, container?: Container, shell = '/bin/sh') {
  const { profile } = useApp.getState()
  if (!profile || !can(profile.user, container ? 'docker:all' : 'bash:exec')) {
    notify('当前账号没有终端权限')
    return
  }
  if (!container && !hasSsh(server)) {
    notify('此主机尚未配置 SSH 凭据')
    return
  }
  const path = container
    ? `docker/${segment(container.id)}/exec?${query({ serverId: server.id, shell })}`
    : `ssh/${segment(server.id)}`
  const tab: Tab = {
    id: ++nextId,
    path,
    hostId: server.id,
    title: container?.name ?? server.name,
    subtitle: container ? `${server.name} · ${shell}` : `${server.username}@${server.ip}:${server.port}`,
    status: 'connecting',
    attempt: 0,
  }
  setState((state) => ({ tabs: [...state.tabs, tab], current: tab.id, picker: false }))
  navigate('terminal')
}
export function newDefault(force = false) {
  const { servers, profile } = useApp.getState()
  if (!profile) return
  if (!can(profile.user, 'bash:exec')) {
    if (can(profile.user, 'docker:all')) navigate('terminal')
    return
  }
  const server = servers.find((item) => item.id === profile.settings.defaultServerId && hasSsh(item))
  if (server && (force || (profile.settings.autoOpen && !getState().tabs.length))) openTab(server)
  else {
    navigate('terminal')
    if (force) setState({ picker: true })
  }
}
export function changeTab(id: number, update: Partial<Pick<Tab, 'attempt' | 'status'>>) {
  setState((state) => ({ tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, ...update } : tab)) }))
}
// Keep only host IDs for this login. The picker rechecks SSH access against the current inventory.
export function rememberSsh(hostId: string) {
  setState(({ recentSsh }) => ({ recentSsh: [hostId, ...recentSsh.filter((id) => id !== hostId)].slice(0, 6) }))
}
export function closeTab(id: number) {
  const { tabs, current } = getState()
  const index = tabs.findIndex((tab) => tab.id === id)
  const rest = tabs.filter((tab) => tab.id !== id)
  const neighbor = rest[Math.min(index, rest.length - 1)]
  setState({ tabs: rest, current: current === id ? (neighbor?.id ?? null) : current })
}
export const resetTerminal = () => setState(initial)
