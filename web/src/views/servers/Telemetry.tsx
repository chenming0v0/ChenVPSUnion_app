import { useRef, useState } from 'react'
import type { Metrics, Server } from '../../api/types'
import { bytes, percent, time } from '../../components/format'
import './telemetry.css'

export const serverStatus = {
  online: ['在线', 'ok'],
  offline: ['离线', 'err'],
  connecting: ['连接中', 'warn'],
  pending: ['待检测', 'warn'],
  'ssh-only': ['纯 SSH', 'neutral'],
}
export const live = (server: Server) => (server.status === 'online' ? server.metrics : undefined)
export function Status({ server }: { server: Server }) {
  const [label, tone] = serverStatus[server.mode === 'ssh' ? 'ssh-only' : server.status]
  return <span className={`status-pill ${tone}`}>{label}</span>
}
export function Sampling({ server }: { server: Server }) {
  return (
    <span className="sample-time">{server.sampledAt ? `采集于 ${time(server.sampledAt, true)}` : '暂无采样'}</span>
  )
}
export function Traffic({ server }: { server: Server }) {
  const metrics = live(server)
  return metrics ? (
    <span className="traffic mono">
      ↑ {bytes(metrics.netUp)}/s · ↓ {bytes(metrics.netDown)}/s
    </span>
  ) : null
}
function tone(value: number) {
  return value >= 90 ? 'var(--err)' : value >= 75 ? 'var(--warn)' : 'var(--ok)'
}
function Gauge({ name, value, meta }: { name: string; value?: number; meta: string }) {
  return (
    <div className="gauge">
      <div className="spread">
        <span>{name}</span>
        <small>{meta}</small>
      </div>
      <svg viewBox="0 0 96 52" role="img" aria-label={`${name} ${percent(value)}`}>
        <path d="M10 44 a38 38 0 0 1 76 0" className="arc" strokeDasharray={value == null ? '2 5' : undefined} />
        {value != null && value > 0 && (
          <path
            className="arc"
            d="M10 44 a38 38 0 0 1 76 0"
            pathLength="100"
            strokeDasharray="100"
            strokeDashoffset={100 - Math.min(100, value)}
            style={{ stroke: tone(value) }}
          />
        )}
        <text x="48" y="44" textAnchor="middle">
          {percent(value)}
        </text>
      </svg>
    </div>
  )
}
function Disks({ disks }: { disks: Metrics['disks'] }) {
  const [page, select] = useState(0)
  const drag = useRef<number | null>(null)
  const index = Math.max(0, Math.min(page, disks.length - 1))
  const disk = disks[index]
  const multi = disks.length > 1
  const change = (by: number) => select((index + by + disks.length) % disks.length)
  return (
    <div
      className={`disks ${multi ? 'draggable' : ''}`}
      role="group"
      aria-label="硬盘用量"
      tabIndex={multi ? 0 : undefined}
      onPointerDown={(event) => {
        if (!multi || (event.target as Element).closest('button')) return
        drag.current = event.clientX
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerCancel={() => {
        drag.current = null
      }}
      onPointerUp={(event) => {
        if (drag.current === null) return
        const offset = event.clientX - drag.current
        if (Math.abs(offset) > 26) change(offset < 0 ? 1 : -1)
        drag.current = null
      }}
      onKeyDown={(event) => {
        if (multi && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
          event.preventDefault()
          change(event.key === 'ArrowLeft' ? -1 : 1)
        }
      }}
    >
      <div key={disk?.mount} className="disk-slide">
        <div className="inline">
          <span className="ellipsis grow" title={disk?.mount}>
            {disk?.mount ?? '硬盘'} {multi && `(${index + 1}/${disks.length})`}
          </span>
          <small>{disk ? `${bytes(disk.used)} / ${bytes(disk.total)}` : '暂无采样'}</small>
        </div>
        <div className="inline">
          <div className="track">
            {disk && <div style={{ width: `${Math.min(100, disk.pct)}%`, background: tone(disk.pct) }} />}
          </div>
          <span className="mono">{percent(disk?.pct)}</span>
        </div>
      </div>
      {multi && (
        <div className="disk-dots">
          {disks.map((item, i) => (
            <button
              key={item.mount}
              type="button"
              aria-pressed={i === index}
              aria-label={`硬盘 ${i + 1} ${item.mount}`}
              onClick={() => select(i)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
export function Telemetry({ server }: { server: Server }) {
  const metrics = live(server)
  const load = metrics?.load
  const ratio = metrics && metrics.cpuCores > 0 ? Math.min(100, (metrics.load * 100) / metrics.cpuCores) : undefined
  return (
    <div className="telemetry">
      <div className="load-meter" title="一分钟平均负载，按 CPU 核数计算占比">
        <div>负载</div>
        <b className="mono">{load == null ? '—' : load.toFixed(2)}</b>
        <div className="tank">
          {ratio != null && <div style={{ height: `${ratio}%`, background: tone(ratio) }} />}
        </div>
      </div>
      <Gauge name="CPU" value={metrics?.cpu} meta={metrics?.cpuCores ? `${metrics.cpuCores} 核` : '—'} />
      <Gauge name="内存" value={metrics?.mem} meta={bytes(metrics?.memTotal)} />
      <Disks disks={metrics?.disks ?? []} />
    </div>
  )
}
