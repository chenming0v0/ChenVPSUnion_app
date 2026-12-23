import { useEffect, useMemo, useRef, useState } from 'react'
import { query as encodeQuery } from '../../api/client'
import { useRemote } from '../../api/hooks'
import { can, canAddServer } from '../../api/permissions'
import { ErrorText, Loading } from '../../components/Common'
import type { Container, Note, SearchResults, Server } from '../../api/types'
import { percent, time, toggle } from '../../components/format'
import { MODULE_BY_ID, parseQuery } from '../../components/search-engine'
import { searchCluster } from '../../components/search-helpers'
import { Button, Icon, Ripple } from '../../components/md'
import { loadServers, navigate, useProfile, useRevision, useServers } from '../../stores/app'
import { openTab } from '../../stores/terminal'
import { useDocker } from '../docker/data'
import { live, serverStatus, Status, Telemetry } from './Telemetry'
import { counts } from './regions'
import './mobile-servers.css'

function speed(value: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2
  return `${value.toFixed(digits)} ${units[unit]}/s`
}

function unavailable(host: Server) {
  if (host.status === 'pending') return '待检测 · 尚未收到探针采样'
  const label = serverStatus[host.status][0]
  return host.sampledAt ? `${label} · 采集于 ${time(host.sampledAt, true)}` : label
}

function MobileHost({
  host,
  detailed,
  onToggle,
}: {
  host: Server
  detailed: boolean
  onToggle?: () => void
}) {
  const { user } = useProfile()
  const inspect = () => navigate('servers', { serverId: host.id })
  if (host.mode === 'ssh') {
    const shell = can(user, 'bash:exec')
    return (
      <button className="m-ssh-only-bar" onClick={shell ? () => openTab(host) : inspect}
        aria-label={shell ? `打开 ${host.name} 的 Bash 终端` : `查看主机 ${host.name}`}>
        <Ripple />
        <span className="m-ssh-only-ico"><Icon name="terminal" /></span>
        <span className="m-ssh-only-main">
          <span className="m-ssh-only-name">{host.name}</span>
          <span className="mono m-ssh-only-sub">{host.username}@{host.ip}:{host.port}</span>
        </span>
      </button>
    )
  }
  const metrics = live(host)
  const dot = `var(--${serverStatus[host.status][1]})`
  const traffic = metrics ? `↑ ${speed(metrics.netUp)} · ↓ ${speed(metrics.netDown)}` : unavailable(host)
  const expand = onToggle && (
    <button className="m-expand-icon-btn" aria-expanded={detailed} onClick={onToggle}
      aria-label={detailed ? '收起详细数据' : '展开详细数据'}>
      <Icon name={detailed ? 'expand_less' : 'expand_more'} />
    </button>
  )
  const card = `m-card mobile-host${metrics ? '' : ' is-muted-card'}`
  if (!detailed) return (
    <article className={`${card} m-card-compact`} data-testid="host-card"
      onClick={(event) => {
        if (!(event.target as Element).closest('button')) inspect()
      }}>
      <div className="m-compact-top">
        <button className="m-compact-id mobile-open" aria-label={`查看主机 ${host.name}`} onClick={inspect}>
          <span className="m-compact-dot" style={{ background: dot }} />
          <span className="m-compact-name">{host.name}</span>
          <Status server={host} />
        </button>
        {expand}
      </div>
      <div className="m-compact-metrics mono">
        <span>CPU <strong>{percent(metrics?.cpu)}</strong></span>
        <span>内存 <strong>{percent(metrics?.mem)}</strong></span>
        <span>硬盘 <strong>{percent(metrics?.disks?.[0]?.pct)}</strong></span>
      </div>
      <div className="m-compact-net mono">{traffic}</div>
    </article>
  )
  const days = metrics && Math.floor(metrics.uptime / 86400)
  const hours = metrics && Math.floor(metrics.uptime / 3600) % 24
  return (
    <article className={card} data-testid="host-card">
      <div className="inline">
        <div className="os-tile"><Icon name="dns" /><span className="os-dot" style={{ background: dot }} /></div>
        <div className="server-head-main">
          <div className="server-title-row">
            <button className="server-name-text mobile-open" aria-label={`查看主机 ${host.name}`} onClick={inspect}>
              {host.name}
            </button>
            <div className="mobile-state"><Status server={host} />{expand}</div>
          </div>
          <div className="server-sub-text mono">
            {host.ip}
            {metrics && ` · ${days}天 ${hours}小时`}
          </div>
        </div>
      </div>
      <Telemetry server={host} />
      <div className="mobile-readout">
        <span>{can(user, 'notes:read') && host.noteCount != null ? `${host.noteCount} 条备忘` : ''}</span>
        {host.status === 'pending' ? <Button variant="outline" onClick={() => void loadServers()}>检测</Button> : (
          <span className="card-net-inline mono">
            <span>{`↑ ${metrics ? speed(metrics.netUp) : '—'}`}</span>
            <span>{`↓ ${metrics ? speed(metrics.netDown) : '—'}`}</span>
          </span>
        )}
      </div>
    </article>
  )
}

type Filter = Server['status'] | ''
interface ListProps {
  addServer: () => void
  filtering: boolean
  closeFilter: () => void
  query: string
  clearQuery: () => void
  status: Filter
  selectStatus: (value: Filter) => void
}

export function MobileServers({ addServer, filtering, closeFilter, query, clearQuery, status, selectStatus }: ListProps) {
  const all = useServers()
  const { user } = useProfile()
  const revision = useRevision()
  const [compact, setCompact] = useState(() => localStorage.getItem('hostDensity') !== 'full')
  const { total, online } = counts(all)
  const [term, setTerm] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query), 220)
    return () => clearTimeout(timer)
  }, [query])
  const parsed = useMemo(() => parseQuery(query), [query])
  const ready = !!query && query === term
  const remoteText = parsed.text
  const results = useRemote<SearchResults>(
    ready && remoteText ? `/search?${encodeQuery({ q: remoteText })}` : null,
    revision,
  )
  const localNotes = useRemote<Note[]>(
    can(user, 'notes:read') ? '/notes' : null,
    revision,
  )
  const onlineAgents = useMemo(
    () => all.filter((host) => host.mode === 'agent' && host.status === 'online'),
    [all],
  )
  const docker = useDocker(onlineAgents, can(user, 'docker:read'))
  const waiting = !!query && (!ready || results.loading)
  const cluster = useMemo(() => {
    if (!query) return null
    const serverMap = new Map<string, Server>()
    for (const host of all) serverMap.set(host.id, host)
    for (const host of results.data?.servers ?? []) {
      if (!serverMap.has(host.id)) serverMap.set(host.id, host)
    }
    const containerMap = new Map<string, Container>()
    for (const record of docker.records) {
      for (const item of record.data?.containers ?? []) {
        containerMap.set(`${item.serverId}:${item.id}`, item)
      }
    }
    for (const item of results.data?.containers ?? []) {
      containerMap.set(`${item.serverId}:${item.id}`, item)
    }
    const noteMap = new Map<string, Note>()
    for (const item of localNotes.data ?? []) noteMap.set(item.id, item)
    for (const item of results.data?.notes ?? []) noteMap.set(item.id, item)
    return searchCluster(query, {
      servers: [...serverMap.values()],
      containers: [...containerMap.values()],
      notes: [...noteMap.values()],
    })
  }, [query, all, results.data, docker.records, localNotes.data])
  const hosts = (cluster ? cluster.servers : all).filter(
    (host) => !status || host.status === status,
  )
  const containers = cluster?.containers ?? []
  const notes = cluster?.notes ?? []
  const cross = !!(containers.length || notes.length)
  const summary = query ? `找到 ${hosts.length} 台，共 ${all.length} 台` : `共 ${all.length} 台 · 在线 ${online}/${total}`
  const [expanded, expand] = useState<string[]>([])
  const menu = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = menu.current!
    if (filtering) node.showModal()
    return () => node.close()
  }, [filtering])
  const options: Filter[] = ['', 'online', 'offline', 'connecting', 'pending', 'ssh-only']
  return (
    <>
      <dialog className="m-menu-layer" ref={menu} aria-label="主机管理" onCancel={closeFilter}
        onClick={event => { if (event.target === event.currentTarget) closeFilter() }}>
        <section className="m-menu-panel">
          <header className="m-menu-head">
            <h2>主机管理</h2>
            <button className="m-menu-close" aria-label="关闭菜单" onClick={closeFilter}><Icon name="close" /></button>
          </header>
          <div className="m-menu-body">
            {canAddServer(user) && (
              <md-filled-button
                type="button"
                className="m-drawer-cta"
                onClick={() => {
                  closeFilter()
                  addServer()
                }}
              >
                <Icon slot="icon" name="add" />
                接入主机
              </md-filled-button>
            )}
            <div className="m-menu-summary">{`${user.name} · ${summary}`}</div>
            <h3>主机状态</h3>
            <div className="dk-filter-row" role="group" aria-label="状态筛选">
              {options.map(key => {
                const count = key ? all.filter(host => host.status === key).length : all.length
                if (key && !count && key !== status) return null
                const [label, tone] = key ? serverStatus[key] : ['全部', '']
                return (
                  <button key={key} className={`dk-filter-pill${status === key ? ' active' : ''}`} aria-pressed={status === key}
                    onClick={() => { selectStatus(status === key ? '' : key); closeFilter() }}>
                    {tone && <span className={`dk-filter-dot is-${tone}`} />}
                    <span>{label}</span><span className="dk-filter-cnt mono">{count}</span>
                  </button>
                )
              })}
            </div>
            <h3>主机视图</h3>
            <div className="dk-view-switch" role="group" aria-label="视图切换">
              {[true, false].map(value => (
                <button key={String(value)} className={`dk-view-btn${value === compact ? ' active' : ''}`}
                  aria-pressed={value === compact} onClick={() => {
                    setCompact(value)
                    expand([])
                    localStorage.setItem('hostDensity', value ? 'compact' : 'full')
                    closeFilter()
                  }}>
                  <Icon name={value ? 'view_agenda' : 'view_stream'} />{value ? '紧凑' : '详细'}
                </button>
              ))}
            </div>
          </div>
        </section>
      </dialog>
      {waiting && !hosts.length && !cross && <Loading label="正在搜索" />}
      <ErrorText text={results.error} retry={results.reload} />
      {parsed.hasPrefix && parsed.modules.length > 0 && (
        <div className="m-prefix-bar">
          <span className="m-prefix-label">已筛选模块</span>
          {parsed.modules.map((mid) => {
            const mod = MODULE_BY_ID.get(mid)
            return mod ? (
              <span key={mid} className="m-prefix-tag">
                <Icon name={mod.icon} />
                <span>{mod.label}</span>
              </span>
            ) : null
          })}
          <button type="button" className="m-inline-clear-btn" onClick={clearQuery}>清空</button>
        </div>
      )}
      {cross && (
        <section className="m-cross-panel">
          <div className="m-cross-head">
            <span>全局命中：主机 {hosts.length} · 容器 {containers.length} · 备忘 {notes.length}</span>
            <button className="m-inline-clear-btn" onClick={clearQuery}>清空</button>
          </div>
          {!!containers.length && <div className="m-cross-group-title">Docker 容器 ({containers.length})</div>}
          {containers.map(({ container: item, server }) => (
            <SearchMatch key={`${item.serverId}:${item.id}`} hostId={item.serverId} hostName={server?.name} title={item.name} container
              open={() => navigate('docker', { serverId: item.serverId, containerId: item.id })} />
          ))}
          {!!notes.length && <div className="m-cross-group-title">主机备忘 ({notes.length})</div>}
          {notes.map(({ note: item, server }) => (
            <SearchMatch key={item.id} hostId={item.serverId} hostName={server?.name} title={item.title}
              open={() => navigate(can(user, 'server:read') ? 'servers' : 'notes', { serverId: item.serverId, noteId: item.id })} />
          ))}
        </section>
      )}
      {!hosts.length && !waiting && !results.error && (
        <div className="m-empty-card">
          <Icon name="search_off" />
          <div className="m-empty-title">{query ? summary : '当前筛选条件下暂无主机'}</div>
          <div className="m-empty-sub">
            {!query ? '可切换状态筛选或清空条件以恢复列表。' : cross
              ? `关键词「${query}」未命中主机，已在上方列出匹配的容器与备忘。`
              : `未找到与「${query}」匹配的主机、容器或备忘（支持拼音/简拼与 @ssh / @docker / @s-d）。`}
          </div>
          <div className="m-empty-actions">
            {query && <Button onClick={clearQuery}>清空搜索</Button>}
            {status && <Button variant="outline" onClick={() => selectStatus('')}>显示全部</Button>}
          </div>
        </div>
      )}
      {hosts.map(host => (
        <MobileHost key={host.id} host={host} detailed={!compact || expanded.includes(host.id)}
          onToggle={compact ? () => expand(toggle(expanded, host.id)) : undefined} />
      ))}
    </>
  )
}

interface MatchProps {
  hostId: string
  hostName?: string
  title: string
  container?: boolean
  open: () => void
}
function SearchMatch({ hostId, hostName, title, container, open }: MatchProps) {
  const host = useServers().find(item => item.id === hostId)
  const resolvedName = hostName ?? host?.name ?? '未知'
  return (
    <button className="m-cross-item" onClick={open}>
      <Icon name={container ? 'deployed_code' : 'description'} />
      <div className="m-cross-main">
        <div className="m-cross-name">{title}</div>
        <div className={`m-cross-sub${container ? ' mono' : ''}`}>所属主机：{resolvedName}</div>
      </div>
      <md-icon className="m-cross-arrow" aria-hidden="true">chevron_right</md-icon>
    </button>
  )
}
