import { useEffect, useRef, useState } from 'react'
import type { Server } from '../api/types'
import { serverStatus } from '../views/servers/Telemetry'
import { can, canAddServer } from '../api/permissions'
import { navigate, useApp, useProfile, useServers, type Page } from '../stores/app'
import { newDefault, useTerminal } from '../stores/terminal'
import { AccountTrigger, routes, useAllowed } from '../views/account/Account'
import { Button, Icon, IconButton, Ripple, Spinner } from './md'

const desktopGroups: [string, Page[]][] = [
  ['基础设施', ['servers', 'docker', 'terminal']],
  ['权限与记录', ['tokens', 'team', 'logs', 'settings']],
]
const mobilePages: [Page, string][] = [
  ['servers', '主机'],
  ['docker', 'Docker'],
  ['agent', 'Agent'],
  ['terminal', 'Bash'],
  ['more', '更多'],
]
function visit(page: Page) {
  if (page === 'terminal') newDefault()
  else navigate(page)
}
export function Sidebar({ add }: { add: () => void }) {
  const page = useApp((state) => state.page)
  const { user, siteTitle } = useProfile()
  const hosts = useServers()
  const allowed = useAllowed()
  const title = siteTitle || '辰林统一服务器管理'
  return (
    <aside className="sidebar">
      <div className="brand">
        <img src="/assets/logo.png" width="36" height="36" alt="" />
        <span className="ellipsis" title={title}>
          {title}
        </span>
      </div>
      {canAddServer(user) && (
        <Button className="add-host" variant="primary" icon="add" onClick={add}>
          接入主机
        </Button>
      )}
      {desktopGroups.map(([group, pages]) => (
        <nav key={group} aria-label={group}>
          <p>{group}</p>
          {pages.filter(allowed).map((key) => (
            <button key={key} aria-current={page === key ? 'page' : undefined} onClick={() => visit(key)}>
              <Icon name={routes[key].icon} />
              <span>{routes[key].title}</span>
              {key === 'servers' && <span className="mono">{hosts.length}</span>}
              {key === 'terminal' && <span className="mono">SSH</span>}
              <Ripple />
            </button>
          ))}
        </nav>
      ))}
    </aside>
  )
}
export function MobileNav() {
  const page = useApp((state) => state.page)
  const allowed = useAllowed()
  const current = mobilePages.some(([key]) => key === page) ? page : 'more'
  const eye = useRef<SVGAnimateElement>(null)
  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let timer: number
    function schedule() {
      clearTimeout(timer)
      if (!document.hidden && !reduced.matches) {
        timer = window.setTimeout(() => {
          eye.current?.beginElement()
          schedule()
        }, 6000 + Math.random() * 9000)
      }
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    reduced.addEventListener('change', schedule)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', schedule)
      reduced.removeEventListener('change', schedule)
    }
  }, [])
  return (
    <nav className="m-nav-bar" aria-label="手机端主导航">
      {mobilePages.map(([key, label]) => (
        <button
          key={key}
          className={`m-nav-btn${current === key ? ' active' : ''}`}
          disabled={!allowed(key)}
          aria-current={current === key ? 'page' : undefined}
          onClick={() => {
            if (key === 'agent') eye.current?.beginElement()
            visit(key)
          }}
        >
          <span className="m-nav-pill">
            <Ripple />
            {key === 'agent' ? (
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path className="m-agent-bubble" fillRule="evenodd" d="
                    M12 2C5.1 2 2 4.65 2 10.5C2 14.7 3.63 17.26 7 18.34V21.1C7 21.86 7.86 22.3 8.48 21.87L12.67 19C19.1 18.86 22 16.2 22 10.5C22 4.65 18.9 2 12 2Z
                    M12 4C6.18 4 4 5.87 4 10.5C4 13.98 5.24 15.75 8.16 16.6Q9 16.84 9 17.66V19.09L11.73 17.21Q12.03 17.01 12.41 17C17.88 16.93 20 15.03 20 10.5C20 5.87 17.82 4 12 4Z"/>
                  <g className="m-agent-eyes">
                    <path d="M8.3 8.08L11.7 9.69C12.39 10.01 12.39 10.99 11.7 11.31L8.3 12.92A.9.9 0 0 1 7.5 11.31L9.22 10.5L7.5 9.69A.9.9 0 0 1 8.3 8.08Z">
                      <animate ref={eye} attributeName="d" begin="indefinite" dur="380ms" restart="always"
                        calcMode="spline" keyTimes="0;0.26;0.4;0.8;1"
                        keySplines="0.45 0 0.77 0.38;0 0 1 1;0.16 0.78 0.34 1;0.3 0 0.46 1"
                        values="
                          M8.3 8.08L11.7 9.69C12.39 10.01 12.39 10.99 11.7 11.31L8.3 12.92A.9.9 0 0 1 7.5 11.31L9.22 10.5L7.5 9.69A.9.9 0 0 1 8.3 8.08Z;
                          M7.9 9.6L11.3 9.6C12.5 9.6 12.5 11.4 11.3 11.4L7.9 11.4A.9.9 0 0 1 7 10.5L7 10.5L7 10.5A.9.9 0 0 1 7.9 9.6Z;
                          M7.9 9.6L11.3 9.6C12.5 9.6 12.5 11.4 11.3 11.4L7.9 11.4A.9.9 0 0 1 7 10.5L7 10.5L7 10.5A.9.9 0 0 1 7.9 9.6Z;
                          M8.34 7.88L11.74 9.7C12.38 10.04 12.38 10.96 11.74 11.3L8.34 13.12A.9.9 0 0 1 7.48 11.54L9.4 10.5L7.48 9.46A.9.9 0 0 1 8.34 7.88Z;
                          M8.3 8.08L11.7 9.69C12.39 10.01 12.39 10.99 11.7 11.31L8.3 12.92A.9.9 0 0 1 7.5 11.31L9.22 10.5L7.5 9.69A.9.9 0 0 1 8.3 8.08Z"/>
                    </path>
                    <path d="M15 9A1 1 0 0 1 17 9V12A1 1 0 0 1 15 12Z"/>
                  </g>
                </svg>
            ) : <Icon name={routes[key].icon} />}
          </span>
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}
function TerminalBar() {
  const tabs = useTerminal((state) => state.tabs)
  const sidebar = useTerminal((state) => state.sidebar)
  const ssh = can(useProfile().user, 'bash:exec')
  return (
    <div className="term-top inline grow">
      {ssh && (
        <IconButton
          icon="dock_to_right"
          label={sidebar ? '收起主机栏' : '展开主机栏'}
          onClick={() => useTerminal.setState({ sidebar: !sidebar })}
        />
      )}
      <h2 className="ellipsis">Bash 终端</h2>
      <span className="status-pill neutral">{tabs.filter((item) => item.status === 'open').length} 活跃</span>
      <IconButton label="终端设置" icon="settings" onClick={() => navigate('settings')} />
    </div>
  )
}
interface HeaderProps {
  mobile: boolean
  search: (text?: string) => void
  filtering: boolean
  hostFilter: Server['status'] | ''
  mobileQuery: string
  onMobileQuery: (value: string) => void
  filter: () => void
  refresh: () => void
  refreshing: boolean
}
export function TopBar({ mobile, search, filter, filtering, hostFilter, mobileQuery, onMobileQuery, refresh, refreshing }: HeaderProps) {
  const page = useApp((state) => state.page)
  const target = useApp((state) => state.target)
  const status = useApp((state) => state.status)
  const term = page === 'terminal'
  const servers = page === 'servers' && !target.serverId

  const shifted = useRef<number[]>([])
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.repeat || event.isComposing || document.querySelector('dialog[open]')) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !term) {
        event.preventDefault()
        search()
      }
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 't') {
        event.preventDefault()
        newDefault(true)
      }
      if (event.key !== 'Shift') {
        shifted.current = []
        return
      }
      shifted.current = [...shifted.current.filter((time) => event.timeStamp - time < 850), event.timeStamp]
      if (shifted.current.length >= 3) {
        shifted.current = []
        event.preventDefault()
        search()
      }
    }
    window.addEventListener('keydown', keydown, true)
    return () => window.removeEventListener('keydown', keydown, true)
  }, [search, term])
  const searchField = (
    <input
      type={mobile ? 'text' : 'search'}
      role="searchbox"
      aria-label="全局搜索"
      autoComplete="off"
      spellCheck={false}
      placeholder={mobile ? '搜索主机、Docker、备忘...' : '搜索主机名、IP、Docker 容器、密码备忘…'}
      onClick={() => search()}
      onChange={(event) => {
        search(event.target.value)
        event.target.value = ''
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          search()
        }
      }}
    />
  )
  if (mobile) return (
    <MobileHeader filter={filter} filtering={filtering} servers={servers}
      hostFilter={hostFilter} mobileQuery={mobileQuery} onMobileQuery={onMobileQuery}
      refresh={refresh} refreshing={refreshing}>
      {searchField}
    </MobileHeader>
  )
  return (
    <header className={`top-bar ${term ? 'terminal-top' : ''}`}>
      {term ? <TerminalBar /> : (
        <div className="top-search">
          <Icon name="search" />
          {searchField}
          <button type="button" className="kbd" onClick={() => search()}>Shift ×3</button>
        </div>
      )}
      {status === 'lost' && !term && (refreshing ? <Spinner /> : (
        <IconButton className="disconnected" icon="cloud_off" label="实时连接断开，点击刷新" onClick={refresh} />
      ))}
      <AccountTrigger />
    </header>
  )
}

type MobileHeaderProps = Omit<HeaderProps, 'mobile' | 'search'> & {
  servers: boolean
  children: React.ReactNode
}

function MobileHeader({
  filter, filtering, servers, hostFilter, mobileQuery: query, onMobileQuery: onQuery, refresh, refreshing, children,
}: MobileHeaderProps) {
  const page = useApp((state) => state.page)
  const status = useApp((state) => state.status)
  const count = useTerminal((state) => state.tabs.filter(tab => tab.status === 'open').length)
  const terminal = page === 'terminal'
  const previous = useRef(page)
  const [animation, setAnimation] = useState('')
  useEffect(() => {
    const from = previous.current
    previous.current = page
    if (page !== from && terminal) setAnimation(from === 'agent' ? 'bash-entering bash-from-agent' : 'bash-entering')
    else if (from === 'terminal' && page !== 'agent') setAnimation('bash-leaving')
    else setAnimation('')
    const timer = setTimeout(() => setAnimation(''), terminal ? 940 : 580)
    return () => clearTimeout(timer)
  }, [page, terminal])
  const pending = refreshing || status === 'connecting'
  return (
    <header className={`m-search-wrap ${terminal ? 'bash-mode' : ''} ${animation}`} hidden={page === 'agent'}>
      <div className="m-search-bar">
        <div className="m-search-main" inert={terminal}>
          {servers ? (
            <button className={`m-menu-trigger${hostFilter ? ' has-filter' : ''}`} aria-label="主机筛选" aria-haspopup="dialog" aria-expanded={filtering} onClick={filter}>
              <Ripple /><Icon name="menu" />
            </button>
          ) : <Icon name="search" />}
          {servers ? (
            <input type="text" role="searchbox" aria-label="全局搜索" autoComplete="off" spellCheck={false}
              placeholder={hostFilter ? `${serverStatus[hostFilter][0]} · 搜索主机...` : '搜索主机、Docker、备忘...'}
              value={query} onChange={event => onQuery(event.target.value)} />
          ) : children}
          {servers && !!query && (
            <button className="search-clear-btn sm" aria-label="清空输入" onClick={() => onQuery('')}><Icon name="close" /></button>
          )}
        </div>
        <div className="m-bash-header-title" aria-hidden={!terminal}>
          <span className="m-bash-title-text">终端会话</span>
          <span className="m-bash-title-badge">{count} 活跃</span>
        </div>
        <div className="m-search-trailing">
          <md-icon-button id="mobileCloudBtn" type="button" aria-label={status === 'lost' ? '实时连接断开，点击刷新' : '刷新数据'} onClick={refresh}>
            <md-icon aria-hidden="true" className={pending ? 'connecting spin' : status}>
              {pending ? 'sync' : status === 'lost' ? 'cloud_off' : 'cloud_done'}
            </md-icon>
          </md-icon-button>
          <AccountTrigger mobile />
        </div>
      </div>
      <div className="m-bash-split-slot" inert={!terminal}>
        <div className="m-bash-split-inner">
          <button className="m-bash-cmd-bar" aria-label="选择服务器或输入 SSH 命令" onClick={() => useTerminal.setState({ picker: true })}>
            <Icon name="terminal" />
            <span className="m-bash-cmd-placeholder">输入 ssh root@host -p 22 或选主机</span>
          </button>
        </div>
      </div>
    </header>
  )
}
