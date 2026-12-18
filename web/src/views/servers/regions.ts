import type { Server } from '../../api/types'

export const regionName = (server: Server) => server.region?.trim() || '未设置地区'
export function counts(hosts: Server[]) {
  const monitored = hosts.filter((host) => host.mode === 'agent')
  const online = monitored.filter((host) => host.status === 'online').length
  return { online, total: monitored.length, ssh: hosts.length - monitored.length }
}
export interface MapPoint {
  lat: number
  lng: number
  region: string
  label: string
  color: string
}
export function mapPoints(hosts: Server[]) {
  const locations = new Map<string, Server[]>()
  for (const host of hosts) {
    if (host.lat == null || host.lng == null) continue
    const key = `${host.lat},${host.lng}`
    const group = locations.get(key) ?? []
    group.push(host)
    locations.set(key, group)
  }
  return [...locations.values()].map((items) => {
    const host = items[0]
    const { total, online, ssh } = counts(items)
    const region = regionName(host)
    const color = !total ? '#a8c7fa' : online === total ? '#6ee09a' : online ? '#fdd663' : '#f2b8b5'
    const label = `${region} · 探针在线 ${online}/${total}${ssh ? ` · 纯 SSH ${ssh}` : ''}`
    return { lat: host.lat!, lng: host.lng!, region, label, color }
  })
}
export interface MapProps {
  points: MapPoint[]
  region: string
  onSelect: (region: string) => void
  onFailure: () => void
}
