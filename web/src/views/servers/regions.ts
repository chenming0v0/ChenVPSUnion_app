import type { Server } from '../../api/types'

export const regionPresets = [
  ['日本 · 东京', '35.6762', '139.6503'],
  ['中国香港', '22.3193', '114.1694'],
  ['新加坡', '1.3521', '103.8198'],
  ['美国 · 洛杉矶', '34.0522', '-118.2437'],
  ['德国 · 纽伦堡', '49.4521', '11.0767'],
  ['英国 · 伦敦', '51.5072', '-0.1276'],
  ['中国 · 内网 / 广州', '23.1291', '113.2644'],
]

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
// 主机保留完整线路名。只有能识别的地区前缀才参与国家聚合，内网按接入时的预设坐标归属。
export function countryName(host: Server) {
  const region = regionName(host)
  let prefix = region.split('·', 1)[0].trim()
  if (prefix === '内网') {
    const preset = regionPresets.find(([, lat, lng]) => host.lat === Number(lat) && host.lng === Number(lng))
    if (!preset) return region
    prefix = preset[0].split('·', 1)[0].trim()
  }
  if (prefix === '国内') return '中国'
  if (prefix === '香港' || prefix === '台湾') return `中国${prefix}`
  return Object.hasOwn(countries, prefix) ? prefix : region
}

export function groupRegions(hosts: Server[]) {
  const groups = new Map<string, Server[]>()
  for (const host of hosts) {
    const key = countryName(host)
    const list = groups.get(key) ?? []
    list.push(host)
    groups.set(key, list)
  }
  return [...groups].map(([region, items]) => ({
    region, ...counts(items), offline: items.some(host => host.status === 'offline'),
    location: items.find(host => host.lat != null && host.lng != null),
  }))
}

export function mapPoints(groups: ReturnType<typeof groupRegions>): MapPoint[] {
  return groups.flatMap(({ region, location, online, total, ssh }) => {
    if (!location) return []
    const color = !total ? '#a8c7fa' : online === total ? '#6ee09a' : online ? '#f5b942' : '#f2b8b5'
    const label = `${region} · 探针在线 ${online}/${total}${ssh ? ` · 纯 SSH ${ssh}` : ''}`
    return [{ lat: location.lat!, lng: location.lng!, region, label, color, total, online }]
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
  中国香港: 'China',
  中国台湾: 'Taiwan',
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
  return Object.hasOwn(countries, region) ? countries[region] : region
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
