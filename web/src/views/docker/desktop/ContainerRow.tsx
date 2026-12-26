import { useLayoutEffect, useRef, useState } from 'react'
import type { Container, Server } from '../../../api/types'
import { Panel } from '../../../components/Common'
import { bytes, percent } from '../../../components/format'
import { Icon } from '../../../components/md'
import { states, type Operation } from '../data'
import type { ReactNode } from 'react'

export function statusOf(item: Container) {
  return item.restarting ? { tone: 'warn', label: '重启中', actions: [] } : states[item.status]
}
export function runtime(item: Container) {
  if (item.restarting) return `重启 ${item.restartCount ?? 0} 次`
  const running = item.status === 'running' || item.status === 'paused'
  const date = running ? item.startedAt : item.finishedAt
  if (!date || date.startsWith('0001')) return ''
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 1000))
  if (!Number.isFinite(seconds)) return ''
  const duration =
    seconds >= 86400
      ? `${Math.floor(seconds / 86400)}d`
      : seconds >= 3600
        ? `${Math.floor(seconds / 3600)}h`
        : `${Math.floor(seconds / 60)}m`
  return running ? duration : `${statusOf(item).label} ${duration}`
}
export function memory(value?: number) {
  return bytes(value).replace('iB', 'B').replace(' ', '')
}
export function Meter({ value, tone, mini }: { value: number; tone: string; mini?: boolean }) {
  const width = value > 0 ? Math.max(mini ? 5 : 4, Math.min(100, value)) : 0
  return (
    <div className={`dk-meter-track ${mini ? 'is-mini' : ''}`}>
      <div className={`dk-meter-fill is-${tone}`} style={{ width: `${width}%` }} />
    </div>
  )
}
function Usage({ item, host, grid }: { item: Container; host: Server; grid: boolean }) {
  const total = host.metrics?.memTotal || item.memLimit
  const ratio = total ? Math.round(((item.mem ?? 0) * 100) / total) : 0
  const cpu = item.cpu ?? 0
  const metrics = [
    {
      label: 'CPU',
      text: percent(item.cpu),
      value: cpu,
      tone: cpu >= 75 ? 'err' : cpu >= 35 ? 'warn' : 'ok',
    },
    {
      label: grid ? '内存' : 'MEM',
      text: memory(item.mem),
      value: ratio,
      tone: ratio >= 80 ? 'err' : ratio >= 50 ? 'warn' : 'primary',
    },
  ]
  if (!grid)
    return (
      <div className="dk-list-metric-pair">
        {metrics.map((metric) => (
          <div className="dk-list-metric-line" key={metric.label}>
            <span className="dk-list-metric-k">{metric.label}</span>
            <span className="mono dk-list-metric-v">{metric.text}</span>
            <Meter {...metric} mini />
          </div>
        ))}
      </div>
    )
  return (
    <div className="dk-metrics-foot">
      {metrics.map((metric) => (
        <div className="dk-metric-item" key={metric.label}>
          <div className="dk-metric-top">
            <span className="dk-metric-label">{metric.label}</span>
            <span className="dk-metric-val mono">
              {metric.text}
              {metric.label === '内存' && !!total && (
                <>
                  {' '}<span className="dk-metric-sub">/ {memory(total)}</span>
                </>
              )}
            </span>
          </div>
          <Meter {...metric} />
        </div>
      ))}
    </div>
  )
}
function Ports({ values, grid }: { values: string[]; grid: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [show, setShow] = useState(false)
  useLayoutEffect(() => {
    const row = ref.current
    if (!row || !values.length) return
    const tags = row.querySelectorAll<HTMLElement>('span')
    const more = row.querySelector('button')!
    function measure() {
      if (!row?.clientWidth) return
      tags.forEach((tag) => {
        tag.hidden = false
      })
      more.hidden = true
      for (let i = tags.length - 1; i >= 0 && row.scrollWidth > row.clientWidth + 1; i--) {
        tags[i].hidden = true
        more.hidden = false
        more.textContent = `+${tags.length - i}`
      }
    }
    const observer = new ResizeObserver(measure)
    observer.observe(row)
    document.fonts.addEventListener('loadingdone', measure)
    measure()
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', measure)
    }
  }, [values, grid])
  return (
    <div className="dk-port-tags" ref={ref} title={values.join(', ')}>
      {values.length ? (
        values.map((port, i) => (
          <span key={i} className="dk-port-tag mono">
            {port}
          </span>
        ))
      ) : (
        <span className="dk-port-empty">{grid ? '无端口映射' : '--'}</span>
      )}
      <button
        hidden
        className="dk-port-tag is-more mono"
        aria-label="展开全部端口"
        onClick={() => setShow(true)}
      />
      {show && (
        <Panel title="全部端口映射" kind="dialog" onClose={() => setShow(false)}>
          <div className="panel-body stack">
            {values.map((port, i) => (
              <code key={i}>{port}</code>
            ))}
          </div>
        </Panel>
      )}
    </div>
  )
}
interface RowProps {
  item: Container
  host: Server
  grid: boolean
  checked: boolean
  toggle?: () => void
  inspect: () => void
  menu?: ReactNode
  onMenu: () => void
  actions: Operation[]
  prepare: (action: Operation) => void
}
export function ContainerRow({
  item,
  host,
  grid,
  checked,
  toggle,
  inspect,
  menu,
  onMenu,
  actions,
  prepare,
}: RowProps) {
  const { tone, label } = statusOf(item)
  const uptime = runtime(item)
  const index = item.image.lastIndexOf(':')
  const tagged = index > item.image.lastIndexOf('/')
  const image = (
    <div className="dk-image-badge-wrap" title={item.image}>
      <span className="dk-img-repo mono">{tagged ? item.image.slice(0, index) : item.image}</span>
      <span className="dk-img-tag mono">{tagged ? item.image.slice(index) : ':latest'}</span>
    </div>
  )
  const badge = (
    <span className={`status-pill ${tone} dk-pill-sm`}>
      {label}
      {item.status === 'exited' && ` · 退出码 ${item.exitCode}`}
    </span>
  )
  const checkbox = toggle && (
    <md-checkbox
      className="dk-card-check"
      checked={checked}
      aria-label={`选择 ${item.name}`}
      onChange={toggle}
    />
  )
  const icon = (
    <div className={`dk-container-ico is-${tone} ${grid ? '' : 'is-sm'}`}>
      <Icon name="deployed_code" />
      <span
        className="dk-dot"
        style={{ background: `var(--${tone === 'neutral' ? 'md-sys-color-outline' : tone})` }}
      />
    </div>
  )
  const title = (
    <>
      <div className="dk-title-line">
        <span className="dk-name">{item.name}</span>
        {grid && badge}
      </div>
      <div className="dk-host-line">
        {grid ? (
          <span className="dk-host-tag">
            <Icon name="dns" />
            {host.name}
          </span>
        ) : (
          <span>{host.name}</span>
        )}
        {uptime && (
          <>
            <span className="dk-sep">·</span>
            <span className="mono">{uptime}</span>
          </>
        )}
        {item.project && (
          <>
            <span className="dk-sep">·</span>
            <span className="dk-project-tag">{item.project}</span>
          </>
        )}
      </div>
    </>
  )
  const more = (
    <button className="dk-more-btn" aria-label={`管理 ${item.name}`} aria-expanded={!!menu} onClick={onMenu}>
      <Icon name="more_horiz" />
    </button>
  )
  const ports = <Ports values={item.ports ?? []} grid={grid} />
  const metrics = <Usage item={item} host={host} grid={grid} />
  const open = { 'aria-label': `查看容器 ${item.name}`, onClick: inspect }
  return (
    <article
      className={`container-card ${grid ? 'dk-card dk-container-card' : 'dk-list-row'} is-tone-${tone} ${checked ? 'is-selected' : ''} ${menu ? 'menu-open' : ''}`}
      onClick={(event) => {
        if (!(event.target as Element).closest('button,md-checkbox,.dk-action-menu')) inspect()
      }}
    >
      {grid ? (
        <>
          <div className="dk-card-head">
            <div className="dk-card-title-wrap">
              {checkbox}
              {icon}
              <button className="dk-title-clickable" {...open}>
                {title}
              </button>
            </div>
            {more}
          </div>
          <div className="dk-meta-panel">
            <div className="dk-meta-line">
              <md-icon className="dk-meta-ico">layers</md-icon>
              {image}
            </div>
            <div className="dk-meta-line">
              <md-icon className="dk-meta-ico">lan</md-icon>
              {ports}
            </div>
          </div>
          {metrics}
        </>
      ) : (
        <>
          <div className="dk-col-check">{checkbox}</div>
          <button className="dk-col-name dk-title-clickable" {...open}>
            {icon}
            <div className="dk-list-name-wrap">{title}</div>
          </button>
          <div className="dk-col-status">{badge}</div>
          <div className="dk-col-image">{image}</div>
          <div className="dk-col-ports">{ports}</div>
          <div className="dk-col-res">{metrics}</div>
          <div className="dk-col-act">
            {actions.includes('stop') && (
              <button className="dk-row-ico-btn is-warn" title="停止容器" onClick={() => prepare('stop')}>
                <Icon name="stop_circle" />
              </button>
            )}
            {actions.includes('start') && (
              <button className="dk-row-ico-btn is-ok" title="启动容器" onClick={() => prepare('start')}>
                <Icon name="play_circle" />
              </button>
            )}
            {actions.includes('restart') && (
              <button className="dk-row-ico-btn" title="重启容器" onClick={() => prepare('restart')}>
                <Icon name="restart_alt" />
              </button>
            )}
            {more}
          </div>
        </>
      )}
      {menu}
    </article>
  )
}
