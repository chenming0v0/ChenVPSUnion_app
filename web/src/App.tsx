import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ModelContext } from './views/models/ModelContext'
import { Providers } from './views/models/Providers'
import { MobileRouting } from './views/models/Routing'
import { message } from './api/client'
import type { Server } from './api/types'
import { useMobile } from './api/hooks'
import { canAddServer, scopeKey } from './api/permissions'
import { Empty, Loading } from './components/Common'
import { MobileNav, Sidebar, TopBar } from './components/Navigation'
import { Icon, Spinner } from './components/md'
import { boot, navigate, notify, refreshAll, useApp, useProfile } from './stores/app'
import { useLiveServers } from './stores/live'
import { resetTerminal, useTerminal } from './stores/terminal'
import { useAllowed } from './views/account/Account'
import MobileMore from './views/account/MobileMore'
import { Audit } from './views/account/Audit'
import { Settings } from './views/account/Settings'
import { Auth } from './views/auth/Auth'
import { LoginPromptModal } from './views/auth/LoginPromptModal'
import { Notes, OfflineNotes } from './views/notes/Notes'
import { Search } from './views/search/Search'
import { Servers } from './views/servers/Servers'
import { ServerForm } from './views/servers/ServerForm'

const Team = lazy(() => import('./views/access/Team').then((module) => ({ default: module.Team })))
const Tokens = lazy(() => import('./views/access/Tokens').then((module) => ({ default: module.Tokens })))
const Terminal = lazy(() => import('./views/terminal/Terminal'))
const MobileDocker = lazy(() => import('./views/docker/Docker'))
const DesktopDocker = lazy(() => import('./views/docker/desktop/DesktopDocker'))

function Shell() {
  const mobile = useMobile()
  const page = useApp((state) => state.page)
  const target = useApp((state) => state.target)
  const allowed = useAllowed()
  const [search, setSearch] = useState<string | null>(null)
  const [hostFilter, setHostFilter] = useState<Server['status'] | ''>('')
  const [pageQuery, setPageQuery] = useState('')
  const [mobileQuery, setMobileQuery] = useState('')
  const [adding, showAdd] = useState(false)
  const [filtering, filter] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [pull, setPull] = useState(0)
  const touchStart = useRef<number | null>(null)
  const content = useRef<HTMLElement>(null)
  const { siteTitle, user } = useProfile()
  const showFab = mobile && page === 'servers' && !target.serverId && canAddServer(user)
  const terminal = page === 'terminal'
  const activeTabs = useTerminal((state) => state.tabs.length > 0)
  const openSearch = useCallback((text = '') => setSearch(text), [])
  const add = () => showAdd(true)
  useLiveServers()
  useLayoutEffect(() => {
    content.current?.scrollTo(0, 0)
    content.current?.closest('.shell')?.scrollTo(0, 0)
    filter(false)
    setMobileQuery('')
    setPageQuery('')
    setHostFilter('')
  }, [mobile, page, target])
  useLayoutEffect(() => {
    if (mobile) content.current?.scrollTo(0, 0)
  }, [mobile, mobileQuery, hostFilter])
  useEffect(() => {
    document.title = siteTitle || '辰林统一服务器管理'
    return () => {
      document.title = '辰林统一服务器管理'
    }
  }, [siteTitle])
  useEffect(() => () => resetTerminal(), [])
  useEffect(() => {
    if (!mobile && (page === 'more' || page === 'agent' || page === 'providers' || page === 'models')) navigate('servers')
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
            hostFilter={hostFilter}
            setHostFilter={setHostFilter}
            query={mobileQuery}
            clearQuery={() => setMobileQuery('')}
            closeFilter={() => filter(false)}
            addServer={add}
            refresh={() => void refresh()}
          />
        )
      case 'notes':
        return <Notes noteId={target.noteId} />
      case 'team':
        return <Team desktopQuery={pageQuery} clearSearch={() => setPageQuery('')} />
      case 'tokens':
        return <Tokens desktopQuery={pageQuery} clearSearch={()=>setPageQuery('')} />
      case 'logs':
        return <Audit desktopQuery={pageQuery} onPageQuery={setPageQuery} />
      case 'settings':
        return <Settings addServer={add} />
      case 'docker':
        return mobile ? (
          <MobileDocker key={JSON.stringify(target)} />
        ) : (
          <DesktopDocker query={pageQuery} key={JSON.stringify(target)} />
        )
      case 'models':
        return <MobileRouting />
      case 'providers':
        return <Providers mobile detail={target.providerId} open={providerId => navigate('providers', { providerId })} back={() => navigate('providers')} />
      case 'more':
        return <MobileMore />
      case 'agent':
        return (
          <section className="m-agent-placeholder" aria-label="Agent">
            <div className="m-empty-title">Agent</div>
            <div className="m-empty-sub">AI 运维助手正在开发中</div>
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
          addServer={add}
          mobile={mobile}
          pageQuery={pageQuery}
          onPageQuery={setPageQuery}
          search={openSearch}
          hostFilter={hostFilter}
          mobileQuery={mobileQuery}
          onMobileQuery={setMobileQuery}
          filtering={filtering}
          filter={() => filter(true)}
          refresh={() => void refresh()}
          refreshing={refreshing}
        />
        <main
          ref={content}
          className={`content ${mobile ? 'm-scroller' : ''} ${showFab ? 'has-fab' : ''} ${terminal ? 'terminal-mode' : ''}`}
          onTouchStart={(event) => {
            const targetEl = event.target as Element
            if (targetEl.closest('.bt-disk-carousel.is-multi, dialog')) {
              touchStart.current = null
              return
            }
            const scroll = event.currentTarget.scrollTop
            touchStart.current =
              mobile &&
              !terminal &&
              scroll <= 2 &&
              event.touches.length === 1
                ? event.touches[0].clientY
                : null
          }}
          onTouchMove={(event) => {
            if (touchStart.current === null) return
            const distance = event.touches[0].clientY - touchStart.current
            if (distance < 0 || event.currentTarget.scrollTop > 2) {
              touchStart.current = null
              setPull(0)
            } else setPull(Math.min(78, distance))
          }}
          onTouchEnd={() => {
            if (pull > 52) void refresh()
            setPull(0)
            touchStart.current = null
          }}
          onTouchCancel={() => {
            touchStart.current = null
            setPull(0)
          }}
        >
          {mobile && (
            <div className={`pull-indicator${pull > 14 || refreshing ? ' visible' : ''}`} id="pullIndicator" aria-hidden={!(pull > 14 || refreshing)}>
              <div className="pull-bubble" id="pullBubble">
                {refreshing ? <Spinner /> : <Icon name={pull > 56 ? 'cloud_sync' : 'refresh'} />}
              </div>
            </div>
          )}
          <Suspense fallback={<Loading />}>
            {mobile && !terminal ? <div id="mobileContentArea">{view()}</div> : view()}
          </Suspense>
          {(terminal || activeTabs) && (
            <Suspense fallback={terminal ? <Loading /> : null}>
              <Terminal visible={terminal} />
            </Suspense>
          )}
        </main>
      </div>
      {showFab && (
        <div className="m-fab-slot">
          <md-fab variant="primary" aria-label="接入主机" title="接入主机" onClick={add}>
            <Icon slot="icon" name="add" />
          </md-fab>
        </div>
      )}
      {mobile && <MobileNav />}
      {adding && <ServerForm onClose={() => showAdd(false)} />}
      {search !== null && <Search addServer={add} initial={search} onClose={() => setSearch(null)} />}
      <LoginPromptModal />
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
      <ModelContext key={scopeKey(profile.user)}><Shell /></ModelContext>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  )
}
