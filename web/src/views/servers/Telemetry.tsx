import { useRef, useState } from 'react'
import { useMobile } from '../../api/hooks'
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
export function Status({ server, detail }: { server: Server; detail?: boolean }) {
  const [label, tone] = serverStatus[server.mode === 'ssh' ? 'ssh-only' : server.status]
  return <span className={`status-pill ${tone}`}>{detail && server.mode === 'agent' && server.status === 'online' ? '在线运行' : label}</span>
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
function tone(value?: number) {
  if (value == null) return 'muted'
  return value >= 78 ? 'err' : value >= 58 ? 'warn' : 'ok'
}

const arc = 'M 11 38 A 31 31 0 0 1 73 38'

function Gauge({ name, value, meta }: { name: string; value?: number; meta: string }) {
  const text = percent(value)
  return (
    <div className="bt-gauge-card">
      <div className="bt-gauge-head">
        <span className="bt-label">{name}</span>
        <span className="bt-meta mono">{meta}</span>
      </div>
      <div className={`bt-semi-wrap${value == null ? ' is-unavailable' : ''}`} role="img" aria-label={`${name} ${text}`}>
        <svg className="bt-semi-svg" viewBox="0 0 84 44" aria-hidden="true">
          <path className={`bt-semi-track${value == null ? ' is-dashed' : ''}`} d={arc} pathLength="100" />
          {value != null && value > 0 && (
            <path className={`bt-semi-arc tone-${tone(value)}`} d={arc} pathLength="100"
              strokeDasharray="100" strokeDashoffset={100 - Math.min(value, 100)} />
          )}
          <text className={`bt-semi-val${value == null ? ' is-muted' : ''}`} x="42" y="37.5" textAnchor="middle">{text}</text>
        </svg>
      </div>
    </div>
  )
}

function Disks({ disks }: { disks: Metrics['disks'] }) {
  const [page, select] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [dragOffset, setDragOffset] = useState(0)
  const viewportRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    pointerId: number
    startX: number
    startY: number
    startTime: number
    axis: 'x' | 'y' | null
    dx: number
    width: number
    captured: boolean
  } | null>(null)
  const suppressClickUntil = useRef(0)
  const index = Math.max(0, Math.min(page, disks.length - 1))
  const multi = disks.length > 1
  if (!disks.length) return (
    <div className="bt-disk-card is-unavailable">
      <div className="bt-disk-head"><span className="bt-disk-mount">根目录 (/)</span><span className="bt-meta mono">—</span></div>
      <div className="bt-disk-bar-row">
        <div className="disk-empty-track" aria-label="暂无磁盘采样" />
        <span className="bt-disk-pct tone-muted mono">—</span>
      </div>
    </div>
  )
  const change = (by: number) => select((index + by + disks.length) % disks.length)
  const finishDrag = (event: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const cur = drag.current
    if (!cur || event.pointerId !== cur.pointerId) return
    drag.current = null
    setDragging(false)
    setDragOffset(0)
    if (cur.axis !== 'x') return
    suppressClickUntil.current = performance.now() + 360
    const elapsed = Math.max(1, performance.now() - cur.startTime)
    const velocity = Math.abs(cur.dx) / elapsed
    const threshold = Math.min(48, cur.width * 0.22)
    let nextIdx = index
    if (!cancelled && (Math.abs(cur.dx) > threshold || (Math.abs(cur.dx) > 20 && velocity > 0.3))) {
      nextIdx = cur.dx < 0 ? index + 1 : index - 1
    }
    select(Math.max(0, Math.min(disks.length - 1, nextIdx)))
  }
  return (
    <div
      className={`bt-disk-card bt-disk-carousel${multi ? ' is-multi' : ''}${dragging ? ' is-dragging' : ''}`}
      role="group"
      aria-label="硬盘用量"
      tabIndex={multi ? 0 : undefined}
      onPointerDown={(event) => {
        if (!multi || (event.button !== undefined && event.button !== 0 && event.pointerType === 'mouse')) return
        if ((event.target as Element).closest('.bt-disk-dot')) return
        const width = viewportRef.current?.getBoundingClientRect().width || 1
        drag.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          startTime: performance.now(),
          axis: null,
          dx: 0,
          width,
          captured: false,
        }
      }}
      onPointerMove={(event) => {
        const cur = drag.current
        if (!cur || event.pointerId !== cur.pointerId) return
        const dx = event.clientX - cur.startX
        const dy = event.clientY - cur.startY
        if (!cur.axis) {
          if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
          if (Math.abs(dx) > Math.abs(dy)) {
            cur.axis = 'x'
            setDragging(true)
            if (!cur.captured) {
              try {
                event.currentTarget.setPointerCapture(event.pointerId)
                cur.captured = true
              } catch { /* ignore */ }
            }
          } else {
            drag.current = null
            return
          }
        }
        event.preventDefault()
        cur.dx = dx
        const atStart = index === 0 && dx > 0
        const atEnd = index === disks.length - 1 && dx < 0
        setDragOffset(atStart || atEnd ? dx * 0.28 : dx)
      }}
      onPointerCancel={(event) => finishDrag(event, true)}
      onPointerUp={(event) => finishDrag(event, false)}
      onClickCapture={(event) => {
        if (performance.now() < suppressClickUntil.current) {
          suppressClickUntil.current = 0
          event.stopPropagation()
          event.preventDefault()
        }
      }}
      onKeyDown={(event) => {
        if (multi && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
          event.preventDefault()
          change(event.key === 'ArrowLeft' ? -1 : 1)
        }
      }}
    >
      <div className="bt-disk-viewport" ref={viewportRef}>
        <div
          className="bt-disk-track"
          style={{ transform: dragging ? `translate3d(calc(-${index * 100}% + ${dragOffset}px),0,0)` : `translate3d(-${index * 100}%,0,0)` }}
        >
          {disks.map((disk, i) => (
            <div key={disk.mount} className="bt-disk-slide" aria-hidden={i !== index}>
              <div className="bt-disk-head">
                <div className="bt-disk-title">
                  <span className="bt-disk-mount" title={disk.mount}>{disk.mount === '/' ? '根目录 (/)' : disk.mount}</span>
                  {multi && <span className="bt-disk-frac mono">({i + 1}/{disks.length})</span>}
                </div>
                <span className="bt-meta mono" title={`${bytes(disk.used)} / ${bytes(disk.total)}`}>
                  {bytes(disk.used).replace('iB', 'B')}
                </span>
              </div>
              <div className="bt-disk-bar-row">
                <div className="bt-disk-track-bg">
                  <span className={`bt-disk-fill tone-${tone(disk.pct)}`} style={{ width: `${disk.pct ? Math.max(3, disk.pct) : 0}%` }} />
                </div>
                <span className={`bt-disk-pct tone-${tone(disk.pct)} mono`}>{percent(disk.pct)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      {multi && (
        <div className="bt-disk-dots">
          {disks.map((item, i) => (
            <button
              key={item.mount}
              className={`bt-disk-dot${i === index ? ' active' : ''}`}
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
  const mobile = useMobile()
  const ratio = metrics && metrics.cpuCores > 0 ? Math.min(100, (metrics.load * 100) / metrics.cpuCores) : undefined
  const level = tone(ratio)
  const text = { muted: '—', err: '繁忙', warn: '较高', ok: '流畅' }[level]
  const memory = bytes(metrics?.memTotal).replace('iB', 'B').replace(' ', '')
  return (
    <div className={`telemetry bt-telemetry${mobile ? ' is-mobile' : ''}`}>
      <div className="bt-load-card" title={`一分钟平均负载 ${metrics?.load.toFixed(2) ?? '—'}，按 CPU 核数计算占比`}>
        <div className="bt-load-head">
          <span className="bt-label">负载</span>
          <span className={`bt-state-text tone-${level}`}>{text}</span>
        </div>
        <span className={`bt-load-val mono${ratio == null ? ' is-muted' : ''}`}>{percent(ratio)}</span>
        <div className={`bt-load-meter${ratio == null ? ' is-unavailable' : ''}`} role="img" aria-label={`系统负载 ${percent(ratio)}`}>
          {ratio != null && ratio > 0 && <span className={`bt-load-fill tone-${level}`} style={{ height: `${Math.max(8, ratio)}%` }} />}
        </div>
      </div>
      <div className="bt-right-col">
        <div className="bt-top-pair">
          <Gauge name="CPU" value={metrics?.cpu} meta={metrics?.cpuCores ? `${metrics.cpuCores}核` : '—'} />
          <Gauge name="内存" value={metrics?.mem} meta={memory} />
        </div>
        <Disks disks={metrics?.disks ?? []} />
      </div>
    </div>
  )
}
