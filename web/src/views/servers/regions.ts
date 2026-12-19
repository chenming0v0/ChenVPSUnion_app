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
  total: number
  online: number
  color: string
}
export function mapPoints(hosts: Server[]) {
  const locations = new Map<string, Server[]>()
  for (const host of hosts) {
    if (host.lat == null || host.lng == null) continue
    const key = `${regionName(host)}|${host.lat.toFixed(1)},${host.lng.toFixed(1)}`
    const group = locations.get(key) ?? []
    group.push(host)
    locations.set(key, group)
  }
  return [...locations.values()].map((items) => {
    const host = items[0]
    const { total, online, ssh } = counts(items)
    const region = regionName(host)
    const color = !total ? '#a8c7fa' : online === total ? '#6ee09a' : online ? '#f5b942' : '#f2b8b5'
    const label = `${region} · 探针在线 ${online}/${total}${ssh ? ` · 纯 SSH ${ssh}` : ''}`
    return { lat: host.lat!, lng: host.lng!, region, label, color, total: items.length, online }
  })
}
export interface MapProps {
  points: MapPoint[]
  region: string
  onSelect: (region: string) => void
  onFailure: () => void
}

const countries: Record<string, string> = {
  中国: 'China',
  香港: 'China',
  台湾: 'Taiwan',
  日本: 'Japan',
  新加坡: 'Singapore',
  美国: 'United States of America',
  德国: 'Germany',
  韩国: 'South Korea',
  英国: 'United Kingdom',
  法国: 'France',
  荷兰: 'Netherlands',
  加拿大: 'Canada',
  澳大利亚: 'Australia',
}
export function geoName(region: string) {
  const country = Object.keys(countries)
    .reverse()
    .find((key) => region.includes(key))
  return country ? countries[country] : region
}
export function links(points: MapPoint[]) {
  const hub = points.find((point) => point.online) || points[0]
  return points
    .filter((p) => p !== hub)
    .map((point) => ({
      startLat: hub.lat,
      startLng: hub.lng,
      endLat: point.lat,
      endLng: point.lng,
      online: point.online > 0,
      color: point.online
        ? ['rgba(110,224,154,.85)', 'rgba(168,199,250,.85)']
        : ['rgba(245,185,66,.75)', 'rgba(242,184,181,.65)'],
    }))
}
