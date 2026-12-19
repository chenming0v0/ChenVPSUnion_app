import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import type { Server } from '../../api/types'
import { ErrorText, Loading } from '../../components/Common'
import { Button, Icon, Ripple } from '../../components/md'
import { serverStatus } from './Telemetry'
import { counts, mapPoints, regionName } from './regions'

const Globe = lazy(() => import('./Globe'))
const FlatMap = lazy(() => import('./FlatMap'))

export function MapCard({
  hosts,
  region,
  onSelect,
  status,
  selectStatus,
}: {
  hosts: Server[]
  region: string
  onSelect: (value: string) => void
  status: Server['status'] | ''
  selectStatus: (status: Server['status'] | '') => void
}) {
  const [collapsed, collapse] = useState(() => localStorage.getItem('mapCollapsed') === '1')
  const [flat, setFlat] = useState(false)
  const [error, setError] = useState(false)
  const [fallback, setFallback] = useState(false)
  const points = useMemo(() => mapPoints(hosts), [hosts])
  const regions = [...new Set(hosts.map(regionName))]
  const { online, total, ssh } = counts(hosts)
  const change = (value: boolean) => {
    setFlat(value)
    setError(false)
    setFallback(false)
  }
  const failed = useCallback(() => {
    if (flat) setError(true)
    else {
      setFallback(true)
      setFlat(true)
    }
  }, [flat])
  const View = flat ? FlatMap : Globe
  return (
    <>
      <div className={`map-card globe-hero ${collapsed ? 'is-collapsed' : ''}`}>
        <div className="globe-hero-head">
          <div className="map-summary">
            <Icon name="public" />
            <span>全球节点分布 · 已点亮 {regions.length} 个国家/地区</span>
            {(Object.keys(serverStatus) as Server['status'][]).map((key) => {
              const n = key === 'ssh-only' ? ssh : hosts.filter((item) => item.status === key).length
              if (!n && key !== 'online' && status !== key) return null
              return (
                <button
                  key={key}
                  className={`status-pill clickable-pill ${serverStatus[key][1]}`}
                  aria-pressed={status === key}
                  onClick={() => selectStatus(key === status ? '' : key)}
                >
                  {key === 'online' ? `探针在线 ${online}/${total}` : `${serverStatus[key][0]} ${n}`}
                </button>
              )
            })}
            {status && (
              <button className="status-pill neutral" onClick={() => selectStatus('')}>
                全部 {hosts.length}
              </button>
            )}
          </div>
          <div className="globe-hero-tools">
            {!collapsed && (
              <div className="map-mode-bar">
                {[false, true].map((value) => (
                  <button
                    key={String(value)}
                    className={`map-mode-pill ${flat === value ? 'active' : ''}`}
                    aria-pressed={flat === value}
                    onClick={() => change(value)}
                  >
                    <Ripple />
                    <Icon name={value ? 'map' : 'public'} />
                    <span>{value ? '2D 地图' : '3D 地球'}</span>
                  </button>
                ))}
              </div>
            )}
            <Button
              variant="outline"
              icon={collapsed ? 'expand_more' : 'expand_less'}
              onClick={() => {
                collapse(!collapsed)
                localStorage.setItem('mapCollapsed', collapsed ? '0' : '1')
              }}
            >
              {collapsed ? '展开地图' : '收起地图'}
            </Button>
          </div>
        </div>
        {!collapsed && (
          <div className="globe-canvas-wrap">
            {error ? (
              <ErrorText text="地图加载失败" retry={() => setError(false)} />
            ) : (
              <Suspense fallback={<Loading label="正在加载地图" />}>
                <View points={points} region={region} onSelect={onSelect} onFailure={failed} />
              </Suspense>
            )}
            {fallback && <small className="map-message">当前设备使用二维地图</small>}
          </div>
        )}
      </div>
      {!!hosts.length && (
        <div className="globe-region-strip" aria-label="地区筛选">
          {['', ...regions].map((name) => {
            const list = name ? hosts.filter((host) => regionName(host) === name) : hosts
            const stats = counts(list)
            const point = list.find((host) => host.lat != null && host.lng != null)
            const coords = point ? `${point.lat!.toFixed(1)}°, ${point.lng!.toFixed(1)}°` : '未设置坐标'
            return (
              <button
                type="button"
                className={`region-card globe-region-card ${name === region ? 'active' : ''}`}
                key={name}
                aria-pressed={name === region}
                onClick={() => onSelect(name)}
              >
                <Ripple />
                <span className="globe-region-card-row">
                  <span>{name || '全部国家'}</span>
                  <span
                    className={`status-pill ${stats.total === 0 ? 'neutral' : stats.online === stats.total ? 'ok' : 'warn'}`}
                  >
                    {stats.total ? `${stats.online}/${stats.total}` : `SSH ${stats.ssh}`}
                  </span>
                </span>
                <span className="mono">
                  {name ? coords : `${regions.length} 个地区`}
                  {stats.ssh ? ` · +${stats.ssh} 纯SSH` : ''}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}
