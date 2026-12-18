import { useEffect, useRef, useState } from 'react'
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
  const [wink, setWink] = useState(0)
  return (
    <nav className="mobile-nav" aria-label="手机端主导航">
      {mobilePages.map(([key, label]) => (
        <button
          key={key}
          disabled={!allowed(key)}
          aria-current={current === key ? 'page' : undefined}
          onClick={() => {
            if (key === 'agent') setWink((value) => value + 1)
            visit(key)
          }}
        >
          <span className="nav-pill">
            {key === 'agent' ? (
              <img
                key={wink}
                src={current === key ? '/assets/agent.svg' : '/assets/agent-outline.svg'}
                alt=""
                width="24"
                height="24"
              />
            ) : (
              <Icon name={routes[key].icon} />
            )}
            <Ripple />
          </span>
          {label}
        </button>
      ))}
    </nav>
  )
}
function TerminalBar({ mobile }: { mobile: boolean }) {
  const tabs = useTerminal((state) => state.tabs)
  const sidebar = useTerminal((state) => state.sidebar)
  const ssh = can(useProfile().user, 'bash:exec')
  return (
    <div className="term-top inline grow">
      {!mobile && ssh && (
        <IconButton
          icon="dock_to_right"
          label={sidebar ? '收起主机栏' : '展开主机栏'}
          onClick={() => useTerminal.setState({ sidebar: !sidebar })}
        />
      )}
      <h2 className="ellipsis">{mobile ? '终端会话' : 'Bash 终端'}</h2>
      <span className="status-pill neutral">{tabs.filter((item) => item.status === 'open').length} 活跃</span>
      <IconButton label="终端设置" icon="settings" onClick={() => navigate('settings')} />
    </div>
  )
}
interface HeaderProps {
  mobile: boolean
  search: (text?: string) => void
  filter: () => void
  refresh: () => void
  refreshing: boolean
}
export function TopBar({ mobile, search, filter, refresh, refreshing }: HeaderProps) {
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
  return (
    <header className={`top-bar ${term ? 'terminal-top' : ''}`}>
      {term ? (
        <TerminalBar mobile={mobile} />
      ) : (
        <div className="top-search">
          {mobile && servers ? (
            <IconButton icon="menu" label="主机筛选" onClick={filter} />
          ) : (
            <Icon name="search" />
          )}
          <input
            type="search"
            aria-label="全局搜索"
            autoComplete="off"
            spellCheck={false}
            placeholder={mobile ? '搜索主机、Docker、备忘…' : '搜索主机名、IP、Docker 容器、密码备忘…'}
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
          {!mobile && (
            <button type="button" className="kbd" onClick={() => search()}>
              Shift ×3
            </button>
          )}
        </div>
      )}
      {(mobile || status === 'lost') &&
        !term &&
        (refreshing ? (
          <Spinner />
        ) : (
          <IconButton
            className={status === 'lost' ? 'disconnected' : ''}
            icon={status === 'live' ? 'cloud_done' : status === 'lost' ? 'cloud_off' : 'cloud'}
            label={status === 'lost' ? '实时连接断开，点击刷新' : '刷新数据'}
            onClick={refresh}
          />
        ))}
      <AccountTrigger />
    </header>
  )
}
