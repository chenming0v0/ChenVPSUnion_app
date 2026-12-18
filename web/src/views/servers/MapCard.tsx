import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import type { Server } from '../../api/types'
import { Chip, ErrorText, Loading } from '../../components/Common'
import { Button, Icon } from '../../components/md'
import { counts, mapPoints, regionName } from './regions'

const Globe = lazy(() => import('./Globe'))
const FlatMap = lazy(() => import('./FlatMap'))

export function MapCard({
  hosts,
  region,
  onSelect,
}: {
  hosts: Server[]
  region: string
  onSelect: (value: string) => void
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
      <div className="map-card card stack">
        <div className="spread">
          <div className="pills">
            <Icon name="public" />
            <h3>全球节点分布</h3>
            <span className={`status-pill ${!total ? 'neutral' : online === total ? 'ok' : 'warn'}`}>
              探针在线 {online}/{total}
            </span>
            {ssh > 0 && <span className="status-pill neutral">纯 SSH {ssh}</span>}
          </div>
          <div className="row">
            {!collapsed && (
              <div className="map-mode">
                <Chip active={!flat} onClick={() => change(false)}>
                  <Icon name="public" />
                  3D 地球
                </Chip>
                <Chip active={flat} onClick={() => change(true)}>
                  <Icon name="map" />
                  2D 地图
                </Chip>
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
          <div className="map-stage">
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
        <div className="scroll-row region-strip" aria-label="地区筛选">
          {['', ...regions].map((name) => {
            const list = name ? hosts.filter((host) => regionName(host) === name) : hosts
            const stats = counts(list)
            return (
              <button
                type="button"
                className="region-card"
                key={name}
                aria-pressed={name === region}
                onClick={() => onSelect(name)}
              >
                <span className="spread">
                  <strong>{name || '全部地区'}</strong>
                  <span
                    className={`status-pill ${stats.total === 0 ? 'neutral' : stats.online === stats.total ? 'ok' : 'warn'}`}
                  >
                    {stats.total ? `${stats.online}/${stats.total}` : `SSH ${stats.ssh}`}
                  </span>
                </span>
                <span className="small subtle">
                  {name ? `共 ${list.length} 台` : `${regions.length} 个地区`}
                  {stats.ssh ? ` · 纯 SSH ${stats.ssh}` : ''}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}
