import { createPortal } from 'react-dom'
import { useLayoutEffect } from 'react'
import '../styles/mobile-subpage.css'
import { useModels } from '../views/models/ModelContext'
import { MobileConnections } from '../views/terminal/MobileConnections'
import { useDockerControls } from '../views/docker/mobile-controls'

import { useEffect, useRef, useState } from 'react'
import { useRemote } from '../api/hooks'
import type { Server } from '../api/types'
import { serverStatus } from '../views/servers/Telemetry'
import { can, canAddServer } from '../api/permissions'
import { navigate, useApp, useProfile, useServers, type Page } from '../stores/app'
import { closeTab, newDefault, useTerminal } from '../stores/terminal'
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
  const revision = useApp((state) => state.revision)
  const stats = useRemote<Partial<Record<Page, number>>>('/navigation', revision).data
  const title = siteTitle || '辰林统一服务器管理'
  return (
    <aside className="sidebar">
      <div className="brand">
        <img src="/assets/logo.png" width="34" height="34" alt="" />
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
            <button
              key={key}
              aria-label={routes[key].title}
              aria-current={page === key ? 'page' : undefined}
              onClick={() => visit(key)}
            >
              <Icon name={routes[key].icon} />
              <span>{routes[key].title}</span>
              {key === 'servers' && <span className="mono">{hosts.length}</span>}
              {key === 'docker' && hosts.some((host) => host.containerCount != null) && (
                <span className="mono">{hosts.reduce((n, host) => n + (host.containerCount ?? 0), 0)}</span>
              )}
              {stats?.[key] != null && <span className="mono">{stats[key]}</span>}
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
        timer = window.setTimeout(
          () => {
            eye.current?.beginElement()
            schedule()
          },
          6000 + Math.random() * 9000,
        )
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
                <path
                  className="m-agent-bubble"
                  fillRule="evenodd"
                  d="
                    M12 2C5.1 2 2 4.65 2 10.5C2 14.7 3.63 17.26 7 18.34V21.1C7 21.86 7.86 22.3 8.48 21.87L12.67 19C19.1 18.86 22 16.2 22 10.5C22 4.65 18.9 2 12 2Z
                    M12 4C6.18 4 4 5.87 4 10.5C4 13.98 5.24 15.75 8.16 16.6Q9 16.84 9 17.66V19.09L11.73 17.21Q12.03 17.01 12.41 17C17.88 16.93 20 15.03 20 10.5C20 5.87 17.82 4 12 4Z"
                />
                <g className="m-agent-eyes">
                  <path d="M8.3 8.08L11.7 9.69C12.39 10.01 12.39 10.99 11.7 11.31L8.3 12.92A.9.9 0 0 1 7.5 11.31L9.22 10.5L7.5 9.69A.9.9 0 0 1 8.3 8.08Z">
                    <animate
                      ref={eye}
                      attributeName="d"
                      begin="indefinite"
                      dur="380ms"
                      restart="always"
                      calcMode="spline"
                      keyTimes="0;0.26;0.4;0.8;1"
                      keySplines="0.45 0 0.77 0.38;0 0 1 1;0.16 0.78 0.34 1;0.3 0 0.46 1"
                      values="
                          M8.3 8.08L11.7 9.69C12.39 10.01 12.39 10.99 11.7 11.31L8.3 12.92A.9.9 0 0 1 7.5 11.31L9.22 10.5L7.5 9.69A.9.9 0 0 1 8.3 8.08Z;
                          M7.9 9.6L11.3 9.6C12.5 9.6 12.5 11.4 11.3 11.4L7.9 11.4A.9.9 0 0 1 7 10.5L7 10.5L7 10.5A.9.9 0 0 1 7.9 9.6Z;
                          M7.9 9.6L11.3 9.6C12.5 9.6 12.5 11.4 11.3 11.4L7.9 11.4A.9.9 0 0 1 7 10.5L7 10.5L7 10.5A.9.9 0 0 1 7.9 9.6Z;
                          M8.34 7.88L11.74 9.7C12.38 10.04 12.38 10.96 11.74 11.3L8.34 13.12A.9.9 0 0 1 7.48 11.54L9.4 10.5L7.48 9.46A.9.9 0 0 1 8.34 7.88Z;
                          M8.3 8.08L11.7 9.69C12.39 10.01 12.39 10.99 11.7 11.31L8.3 12.92A.9.9 0 0 1 7.5 11.31L9.22 10.5L7.5 9.69A.9.9 0 0 1 8.3 8.08Z"
                    />
                  </path>
                  <path d="M15 9A1 1 0 0 1 17 9V12A1 1 0 0 1 15 12Z" />
                </g>
              </svg>
            ) : (
              <Icon name={routes[key].icon} />
            )}
          </span>
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}
function TerminalBar() {
  const { tabs, current, sidebar, shortcuts } = useTerminal()
  const active = tabs.find((tab) => tab.id === current)
  const user = useProfile().user
  return (
    <div className="term-top grow">
      <div className="d-term-topbar-left">
        <button
          className={`d-term-ico-btn ${sidebar ? 'active' : ''}`}
          aria-label={sidebar ? '收起主机栏' : '展开主机栏'}
          onClick={() => useTerminal.setState({ sidebar: !sidebar })}
        >
          <Icon name="dock_to_right" />
        </button>
        <button className="d-term-ico-btn" aria-label="终端设置" onClick={() => navigate('settings')}>
          <Icon name="settings" />
        </button>
      </div>
      <div className="d-term-topbar-title">{active?.title ?? 'Bash 终端'}</div>
      <div className="d-term-topbar-right">
        <button
          className="d-term-ico-btn"
          aria-label="新建终端标签"
          onClick={() => useTerminal.setState({ picker: true })}
        >
          <Icon name="search" />
        </button>
        <button
          className={`d-term-ico-btn ${shortcuts ? 'active' : ''}`}
          aria-label="快捷命令"
          onClick={() => useTerminal.setState({ shortcuts: !shortcuts })}
        >
          <Icon name="bolt" />
        </button>
        {active && (
          <>
            {can(user, 'notes:read') && (
              <button
                className="d-term-ico-btn"
                aria-label="查看此机备忘录"
                onClick={() => navigate('servers', { serverId: active.hostId })}
              >
                <Icon name="description" />
              </button>
            )}
            <button
              className="d-term-ico-btn"
              aria-label="清屏"
              onClick={() => useTerminal.setState((s) => ({ clearRequest: s.clearRequest + 1 }))}
            >
              <Icon name="cleaning_services" />
            </button>
            <button className="d-term-ico-btn" aria-label="断开当前会话" onClick={() => closeTab(active.id)}>
              <Icon name="close" />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
interface HeaderProps {
  addServer: () => void
  pageQuery: string
  onPageQuery: (text: string) => void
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
export function TopBar({
  addServer,
  pageQuery,
  onPageQuery,
  mobile,
  search,
  filter,
  filtering,
  hostFilter,
  mobileQuery,
  onMobileQuery,
  refresh,
  refreshing,
}: HeaderProps) {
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
  const pageSearch = (!mobile && page === 'docker') || ['team', 'tokens', 'logs'].includes(page)
  const searchField = (
    <input
      type={mobile ? 'text' : 'search'}
      role="searchbox"
      aria-label={
        pageSearch
          ? (
              { team: '搜索成员', tokens: '搜索 Token', logs: '搜索日志', docker: '搜索 Docker' } as Record<
                string,
                string
              >
            )[page]
          : '全局搜索'
      }
      autoComplete="off"
      spellCheck={false}
      placeholder={mobile ? '搜索主机、Docker、备忘...' : '搜索主机、Docker、备忘（支持拼音 / 简拼 / @ssh @docker @s-d）...'}
      value={pageSearch ? pageQuery : undefined}
      key={pageSearch ? 'docker' : 'global'}
      onClick={() => {
        if (!pageSearch) search()
      }}
      onChange={(event) => {
        if (pageSearch) return onPageQuery(event.target.value)
        search(event.target.value)
        event.target.value = ''
      }}
      onKeyDown={(event) => {
        if (pageSearch) {
          if (event.key === 'Escape') onPageQuery('')
          return
        }
        if (event.key === 'Enter') {
          event.preventDefault()
          search()
        }
      }}
    />
  )
  if (mobile)
    return (
      <MobileHeader
        addServer={addServer}
        filter={filter}
        filtering={filtering}
        servers={servers}
        hostFilter={hostFilter}
        mobileQuery={mobileQuery}
        onMobileQuery={onMobileQuery}
        refresh={refresh}
        refreshing={refreshing}
      >
        {searchField}
      </MobileHeader>
    )
  return (
    <header className={`top-bar ${term ? 'terminal-top' : ''}`}>
      {term ? (
        <TerminalBar />
      ) : (
        <div className="top-search">
          <Icon name="search" />
          {searchField}
          <button type="button" className="kbd" onClick={() => search()}>
            Shift ×3
          </button>
        </div>
      )}
      {status === 'lost' &&
        !term &&
        (refreshing ? (
          <Spinner />
        ) : (
          <IconButton
            className="disconnected"
            icon="cloud_off"
            label="实时连接断开，点击刷新"
            onClick={refresh}
          />
        ))}
      <AccountTrigger />
    </header>
  )
}

type MobileHeaderProps = Omit<HeaderProps, 'mobile' | 'search' | 'onPageQuery' | 'pageQuery'> & {
  servers: boolean
  children: React.ReactNode
}

function isManagementPage(page: Page) {
  return page === 'models' || page === 'providers' || page === 'logs' || page === 'team' || page === 'tokens'
}

function MobileHeader({
  addServer,
  filter,
  filtering,
  servers,
  hostFilter,
  mobileQuery: query,
  onMobileQuery: onQuery,
  refresh,
  refreshing,
  children,
}: MobileHeaderProps) {
  const page = useApp((state) => state.page)
  const status = useApp((state) => state.status)
  const count = useTerminal((state) => state.tabs.filter((tab) => tab.status === 'open').length)
  const terminal = page === 'terminal'
  const subpage = isManagementPage(page)
  const { providers, add } = useModels()
  const providerId = useApp(state => state.target.providerId)
  const detail = page === 'providers' && providers.find(p => p.id === providerId)
  const docker = useDockerControls()
  const dockerList = page === 'docker' && !!docker.category
  const dockerSearch = dockerList || (page === 'docker' && !!docker.query)
  const label = ['Docker 管理', docker.category, docker.filter].filter(Boolean).join(' · ')
  const [connecting, connect] = useState(false)
  const hasTabs = useTerminal((state) => state.tabs.length > 0)
  const header = useRef<HTMLElement>(null)
  const [emptySlot, setEmptySlot] = useState<Element | null>(null)
  useLayoutEffect(() => {
    if (!terminal) connect(false)
    setEmptySlot(terminal && !hasTabs ? (header.current?.nextElementSibling ?? null) : null)
  }, [terminal, hasTabs])
  const previous = useRef(page)
  const [animation, setAnimation] = useState('')
  useLayoutEffect(() => {
    const from = previous.current
    previous.current = page
    const fromSubpage = isManagementPage(from)
    let transition = ''
    let duration = 0
    if (subpage && !fromSubpage) {
      transition = 'subpage-entering'
      duration = 820
    } else if (page !== from && terminal) {
      transition = 'bash-entering'
      if (from === 'agent') transition += ' bash-from-agent'
      if (fromSubpage) transition += ' bash-from-subpage'
      duration = 940
    } else if (fromSubpage && !subpage && page !== 'agent') {
      transition = 'subpage-leaving'
      duration = 660
    } else if (from === 'terminal' && page !== 'agent' && !terminal) {
      transition = 'bash-leaving'
      duration = 580
    }
    setAnimation(transition)
    if (!transition) return
    const timer = setTimeout(() => setAnimation(''), duration)
    return () => clearTimeout(timer)
  }, [page, terminal, subpage])
  const pending = refreshing || status === 'connecting'
  return (
    <>
      <header
        ref={header}
        className={`m-search-wrap ${terminal ? 'bash-mode' : subpage ? 'subpage-mode' : ''} ${animation}`}
        hidden={page === 'agent'}
      >
        <div className="m-search-bar">
          <div className="m-search-pill-bg" />
          <div className="m-search-main" inert={terminal || subpage}>
            {dockerList ? (
              <button
                className={`m-menu-trigger${docker.filter ? ' has-filter' : ''}`}
                aria-label={label}
                aria-haspopup="dialog"
                aria-expanded={docker.menu}
                onClick={() => useDockerControls.setState({ menu: true })}
              >
                <Ripple />
                <Icon name="menu" />
              </button>
            ) : servers ? (
              <button
                className={`m-menu-trigger${hostFilter ? ' has-filter' : ''}`}
                aria-label="主机筛选"
                aria-haspopup="dialog"
                aria-expanded={filtering}
                onClick={filter}
              >
                <Ripple />
                <Icon name="menu" />
              </button>
            ) : (
              <Icon name="search" />
            )}
            {dockerSearch ? (
              <input
                type="text"
                role="searchbox"
                aria-label="搜索 Docker"
                autoComplete="off"
                spellCheck={false}
                placeholder={`${docker.filter ? `${docker.filter} · ` : ''}搜索${docker.category || '容器'}...`}
                value={docker.query}
                onChange={(event) => useDockerControls.setState({ query: event.target.value })}
              />
            ) : servers ? (
              <input
                type="text"
                role="searchbox"
                aria-label="全局搜索"
                autoComplete="off"
                spellCheck={false}
                placeholder={
                  hostFilter ? `${serverStatus[hostFilter][0]} · 搜索主机...` : '搜索主机、Docker、备忘...'
                }
                value={query}
                onChange={(event) => onQuery(event.target.value)}
              />
            ) : (
              children
            )}
            {dockerSearch && !!docker.query && (
              <button
                className="search-clear-btn sm"
                aria-label="清空输入"
                onClick={() => useDockerControls.setState({ query: '' })}
              >
                <Icon name="close" />
              </button>
            )}
            {servers && !!query && (
              <button className="search-clear-btn sm" aria-label="清空输入" onClick={() => onQuery('')}>
                <Icon name="close" />
              </button>
            )}
          </div>
          <div className="m-bash-header-title" aria-hidden={!terminal}>
            <span className="m-bash-title-text">终端会话</span>
            <span className="m-bash-title-badge">{count} 活跃</span>
          </div>
          <div className="m-sub-header-title" inert={!subpage} aria-hidden={!subpage}>
            <md-icon-button type="button" aria-label="返回" onClick={() => navigate(detail ? 'providers' : 'more')}>
              <Icon name="arrow_back" />
            </md-icon-button>
            <span className="m-sub-header-text" id="mobileSubHeaderText">{detail && detail.name}</span>
          </div>
          <div className="m-search-trailing">
            <md-icon-button
              id="mobileCloudBtn"
              type="button"
              aria-label={status === 'lost' ? '实时连接断开，点击刷新' : '刷新数据'}
              onClick={refresh}
            >
              <md-icon aria-hidden="true" className={pending ? 'connecting spin' : status}>
                {pending ? 'sync' : status === 'lost' ? 'cloud_off' : 'cloud_done'}
              </md-icon>
            </md-icon-button>
            <AccountTrigger mobile addServer={addServer} refresh={refresh} />
            {page === 'providers' && !detail && <md-icon-button type="button" aria-label="添加提供商" onClick={() => add(true)}><Icon name="add" /></md-icon-button>}
          </div>
        </div>
        <div className="m-bash-split-slot" inert={!terminal}>
          <div className="m-bash-split-inner">
            <button
              className="m-bash-cmd-bar"
              aria-label="选择服务器或输入 SSH 命令"
              onClick={() => connect(true)}
            >
              <Icon name="terminal" />
              <span className="m-bash-cmd-placeholder">输入 ssh root@host -p 22 或选主机</span>
            </button>
          </div>
        </div>
      </header>
      {emptySlot &&
        terminal &&
        !hasTabs &&
        createPortal(
          <button className="m-term-empty" onClick={() => connect(true)}>
            <span className="m-term-empty-ico">
              <Icon name="terminal" />
            </span>
            <strong>暂无活跃终端窗口</strong>
            <span>
              点击上方命令栏选择已配置服务器
              <br />
              或输入 <span className="mono">ssh root@host -p 22</span> 按回车连接
            </span>
          </button>,
          emptySlot,
        )}
      {terminal && connecting && <MobileConnections close={() => connect(false)} />}
    </>
  )
}
