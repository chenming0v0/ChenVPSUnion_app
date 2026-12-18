import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { message } from './api/client'
import { useMobile } from './api/hooks'
import { scopeKey } from './api/permissions'
import { Empty, Loading } from './components/Common'
import { MobileNav, Sidebar, TopBar } from './components/Navigation'
import { Icon, Spinner } from './components/md'
import { boot, navigate, notify, refreshAll, useApp, useProfile } from './stores/app'
import { useLiveServers } from './stores/live'
import { resetTerminal, useTerminal } from './stores/terminal'
import { AccountLinks, useAllowed } from './views/account/Account'
import { Audit } from './views/account/Audit'
import { Settings } from './views/account/Settings'
import { Auth } from './views/auth/Auth'
import { Notes, OfflineNotes } from './views/notes/Notes'
import { Search } from './views/search/Search'
import { Servers } from './views/servers/Servers'
import { ServerForm } from './views/servers/ServerForm'

const Team = lazy(() => import('./views/access/Team').then((module) => ({ default: module.Team })))
const Tokens = lazy(() => import('./views/access/Tokens').then((module) => ({ default: module.Tokens })))
const Terminal = lazy(() => import('./views/terminal/Terminal'))
const Docker = lazy(() => import('./views/docker/Docker'))

function Shell() {
  const mobile = useMobile()
  const page = useApp((state) => state.page)
  const target = useApp((state) => state.target)
  const allowed = useAllowed()
  const [search, setSearch] = useState<string | null>(null)
  const [adding, showAdd] = useState(false)
  const [filtering, filter] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [pull, setPull] = useState(0)
  const touchStart = useRef<number | null>(null)
  const content = useRef<HTMLElement>(null)
  const { siteTitle } = useProfile()
  const terminal = page === 'terminal'
  const activeTabs = useTerminal((state) => state.tabs.length > 0)
  const openSearch = useCallback((text = '') => setSearch(text), [])
  const add = () => showAdd(true)
  useLiveServers()
  useLayoutEffect(() => {
    content.current?.scrollTo(0, 0)
    filter(false)
  }, [page, target])
  useEffect(() => {
    document.title = siteTitle || '辰林统一服务器管理'
    return () => {
      document.title = '辰林统一服务器管理'
    }
  }, [siteTitle])
  useEffect(() => () => resetTerminal(), [])
  useEffect(() => {
    if (!mobile && (page === 'more' || page === 'agent')) navigate('servers')
  }, [mobile, page])
  async function refresh() {
    if (refreshing) return
    setRefreshing(true)
    try {
      await refreshAll()
    } catch (error) {
      notify(message(error))
    } finally {
      setRefreshing(false)
    }
  }
  function view() {
    if (!allowed(page)) return <Empty icon="lock" title="当前账号没有此项权限" />
    switch (page) {
      case 'servers':
        return (
          <Servers
            filtering={filtering}
            closeFilter={() => filter(false)}
            addServer={add}
            refresh={() => void refresh()}
          />
        )
      case 'notes':
        return <Notes noteId={target.noteId} />
      case 'team':
        return <Team />
      case 'tokens':
        return <Tokens />
      case 'logs':
        return <Audit />
      case 'settings':
        return <Settings addServer={add} />
      case 'docker':
        return <Docker key={`${target.serverId ?? ''}-${target.containerId ?? ''}`} />
      case 'more':
        return <AccountLinks />
      case 'agent':
        return (
          <section className="agent-view">
            <img src="/assets/agent.svg" alt="" width="52" height="52" />
            <h2>Agent</h2>
            <p className="muted">AI 运维助手正在开发中</p>
          </section>
        )
      case 'terminal':
        return null
    }
  }
  return (
    <div className="shell">
      {!mobile && <Sidebar add={add} />}
      <div className="workspace">
        <TopBar
          mobile={mobile}
          search={openSearch}
          filter={() => filter(true)}
          refresh={() => void refresh()}
          refreshing={refreshing}
        />
        <main
          ref={content}
          className={`content ${terminal ? 'terminal-mode' : ''}`}
          onTouchStart={(event) => {
            const scroll = event.currentTarget.scrollTop
            touchStart.current =
              mobile &&
              !terminal &&
              scroll <= 0 &&
              event.touches.length === 1 &&
              !(event.target as Element).closest('dialog')
                ? event.touches[0].clientY
                : null
          }}
          onTouchMove={(event) => {
            if (touchStart.current === null) return
            const distance = event.touches[0].clientY - touchStart.current
            if (distance < 0 || event.currentTarget.scrollTop > 0) {
              touchStart.current = null
              setPull(0)
            } else setPull(Math.min(78, distance * 0.55))
          }}
          onTouchEnd={() => {
            if (pull >= 55) void refresh()
            setPull(0)
            touchStart.current = null
          }}
          onTouchCancel={() => {
            touchStart.current = null
            setPull(0)
          }}
        >
          {mobile && (pull > 0 || refreshing) && (
            <div className="pull-refresh" style={{ height: refreshing ? 50 : pull }}>
              {refreshing ? (
                <Spinner />
              ) : (
                <>
                  <Icon name={pull >= 55 ? 'refresh' : 'arrow_downward'} />
                  {pull >= 55 ? '松开刷新' : '下拉刷新'}
                </>
              )}
            </div>
          )}
          <Suspense fallback={<Loading />}>{view()}</Suspense>
          {(terminal || activeTabs) && (
            <Suspense fallback={terminal ? <Loading /> : null}>
              <Terminal visible={terminal} />
            </Suspense>
          )}
        </main>
      </div>
      {mobile && <MobileNav />}
      {adding && <ServerForm onClose={() => showAdd(false)} />}
      {search !== null && <Search initial={search} onClose={() => setSearch(null)} />}
    </div>
  )
}

export function App() {
  const stage = useApp((state) => state.stage)
  const profile = useApp((state) => state.profile)
  const toast = useApp((state) => state.toast)
  useEffect(() => {
    void boot()
  }, [])
  if (stage === 'offline') return <OfflineNotes />
  if (stage !== 'ready' || !profile) return <Auth />
  return (
    <>
      <Shell key={scopeKey(profile.user)} />
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  )
}
