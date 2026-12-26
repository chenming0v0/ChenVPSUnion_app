import type { ReactNode } from 'react'
import type { Container, Server } from '../../api/types'
import { bytes, percent } from '../../components/format'
import { Icon } from '../../components/md'
import { notify } from '../../stores/app'
import { states } from './data'

export const statuses = {
  running: states.running,
  paused: states.paused,
  restarting: { label: '重启告警', tone: 'warn', actions: [] },
  stopped: states.stopped,
  exited: states.exited,
}
export function statusOf(item: Container) {
  return item.restarting ? 'restarting' : item.status
}
export function runtime(item: Container) {
  if (item.restarting) return item.restartCount == null ? '重启中' : `重启 ${item.restartCount} 次`
  const running = item.status === 'running' || item.status === 'paused'
  const stamp = running ? item.startedAt : item.finishedAt
  if (!stamp || stamp.startsWith('0001-')) return item.status === 'exited' ? `退出码 ${item.exitCode}` : ''
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(stamp)) / 60000))
  if (!Number.isFinite(minutes)) return ''
  const duration =
    minutes >= 1440
      ? `${Math.floor(minutes / 1440)}d`
      : minutes >= 60
        ? `${Math.floor(minutes / 60)}h`
        : `${minutes}m`
  return running ? duration : `${duration}前`
}
function memory(value?: number) {
  return bytes(value).replace('iB', 'B').replace(' ', '')
}
export function metrics(item: Container, host: Server, detail = false) {
  const sampled = item.status === 'running' || item.restarting
  const cpu = sampled ? item.cpu : undefined
  const mem = sampled ? item.mem : undefined
  const total = host.metrics?.memTotal || item.memLimit
  const ratio = mem != null && total ? Math.min(100, (mem / total) * 100) : undefined
  const pct = ratio == null ? '—' : ratio > 0 && ratio < 0.5 ? '<1%' : `${Math.round(ratio)}%`
  return [
    {
      label: 'CPU',
      value: percent(cpu),
      amount: cpu ?? 0,
      tone: (cpu ?? 0) >= (detail ? 80 : 75) ? 'err' : (cpu ?? 0) >= (detail ? 50 : 35) ? 'warn' : 'ok',
      sub: host.metrics?.cpuCores
        ? `宿主机 ${host.metrics.cpuCores} 核`
        : `状态 ${statuses[statusOf(item)].label}`,
    },
    {
      label: '内存',
      value: memory(mem),
      amount: detail ? (ratio ?? 0) : Math.round(ratio ?? 0),
      tone: (ratio ?? 0) >= 80 ? 'err' : (ratio ?? 0) >= 50 ? 'warn' : 'primary',
      total: memory(total),
      pct,
      sub: `${host.metrics?.memTotal ? '宿主机' : '内存上限'} ${memory(total)}`,
    },
  ]
}
export function Meter({ amount, tone }: { amount: number; tone: string }) {
  return (
    <div className="dk-meter-track">
      <div
        className={`dk-meter-fill is-${tone}`}
        style={{ width: `${amount > 0 ? Math.max(4, Math.min(100, amount)) : 0}%` }}
      />
    </div>
  )
}
export function splitImage(name: string) {
  const colon = name.lastIndexOf(':')
  if (name.includes('@') || name.startsWith('sha256:')) return [name, '']
  return colon > name.lastIndexOf('/') ? [name.slice(0, colon), name.slice(colon)] : [name, ':latest']
}
export async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    notify('已复制')
  } catch {
    notify('复制失败，请手动复制')
  }
}
export type FilterOption = [value: string, label: string, count: number, tone?: string]
export function Filters({
  options,
  value,
  change,
}: {
  options: FilterOption[]
  value: string
  change: (key: string) => void
}) {
  return (
    <div className="dk-filter-row" role="group" aria-label="状态筛选">
      {options.map(([key, label, count, tone]) => (
        <button
          key={key}
          className={`dk-filter-pill${key === value ? ' active' : ''}${key === 'exited' && count ? ' is-alert' : ''}`}
          aria-pressed={key === value}
          onClick={() => change(key)}
        >
          {tone && <span className={`dk-filter-dot is-${tone}`} />}
          <span>{label}</span>
          <span className="dk-filter-cnt mono">{count}</span>
        </button>
      ))}
    </div>
  )
}
export function FieldRow({ label, value, copyable }: { label: string; value?: string; copyable?: boolean }) {
  if (!value) return null
  return (
    <div className="m-dk-field">
      <span>{label}</span>
      <span className="mono">{value}</span>
      {copyable && (
        <button aria-label={`复制${label}`} onClick={() => void copy(value)}>
          <Icon name="content_copy" />
        </button>
      )}
    </div>
  )
}
export function Preview({ icon, text, tag }: { icon: string; text: string; tag?: string }) {
  return (
    <>
      <Icon name={icon} />
      <span className="m-dk-clip mono">{text}</span>
      {tag && <span className="dk-img-tag mono">{tag}</span>}
    </>
  )
}
interface CardProps {
  name: string
  icon: string
  tone: string
  badge?: string
  host?: string
  meta: string
  preview: ReactNode
  children: ReactNode
}
export function ResourceCard({ name, icon, tone, badge, host, meta, preview, children }: CardProps) {
  return (
    <details className={`dk-card dk-container-card is-tone-${tone} m-dk-resource`}>
      <summary>
        <span className="dk-card-head">
          <span className={`dk-container-ico is-${tone}`}>
            <Icon name={icon} />
          </span>
          <span className="m-dk-identity">
            <span className="dk-title-line">
              <span className="dk-name">{name}</span>
              {badge && <span className={`status-pill dk-pill-sm ${tone}`}>{badge}</span>}
            </span>
            <span className="dk-host-line">
              {host && (
                <>
                  <Icon name="dns" />
                  <span className="m-dk-clip">{host}</span>
                  <span className="dk-sep">·</span>
                </>
              )}
              <span className={host ? 'mono' : 'm-dk-clip'}>{meta}</span>
            </span>
          </span>
          <md-icon className="m-dk-chevron">expand_more</md-icon>
        </span>
        <span className="dk-meta-panel m-dk-preview">{preview}</span>
      </summary>
      <div className="m-dk-detail">
        {host && <FieldRow label="所属主机" value={host} />}
        {children}
      </div>
    </details>
  )
}
export function NoResults({
  title,
  narrowed,
  reset,
}: {
  title: string
  narrowed: boolean
  reset: () => void
}) {
  return (
    <div className="dk-empty">
      <Icon name="search_off" />
      <p>
        {narrowed ? '没有符合条件的' : '暂无'}
        {title}
      </p>
      {narrowed && (
        <button className="m-dk-btn" onClick={reset}>
          清除筛选
        </button>
      )}
    </div>
  )
}
