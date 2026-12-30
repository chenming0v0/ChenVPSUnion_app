import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRemote } from '../../api/hooks'
import { can, canAddServer } from '../../api/permissions'
import type { AccessList, User } from '../../api/types'
import { Confirm, ErrorText, Panel } from '../../components/Common'
import { Button, Icon, Ripple } from '../../components/md'
import { logout, navigate, useApp, useProfile, useRevision, useServers } from '../../stores/app'
import { AccountAvatar } from './AccountAvatar'
import MobileManage, { byMemberRole, ManagedPage } from './MobileManage'
import { MobileModelAccess } from './MobileModelAccess'
import MobilePersonal from './MobilePersonal'
import './mobile-account.css'
import './mobile-account-motion.css'

export { AccountAvatar }
const titles = {
  providers: '提供商', models: '默认模型',
  switcher: '账号菜单', manage: '账号管理', overview: '团队群组', team: '团队与权限', tokens: '令牌管理',
  profile: '个人信息', security: '安全性与登录', logs: '操作日志', sync: '设备与云同步',
}
export type AccountPage = keyof typeof titles
type Actions = { close: () => void; addServer: () => void; refresh: () => void }
type Open = (page: AccountPage) => void

const pageDepth = { providers: 3, models: 3, switcher: 0, manage: 1, overview: 2, profile: 2, security: 2, sync: 2, team: 3, tokens: 3, logs: 3 }
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export default function MobileAccount(props: Actions) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [page, setPage] = useState<AccountPage>('switcher')
  const [outgoing, setOutgoing] = useState<AccountPage>()
  const [phase, setPhase] = useState(() => reducedMotion() ? '' : 'sheet-entering')
  const returning = outgoing && pageDepth[page] < pageDepth[outgoing]
  const closing = phase === 'sheet-leaving'
  const [providerId, detail] = useState<string>()
  const [expanded, expand] = useState(true)
  const toast = useApp((s) => s.toast)
  useLayoutEffect(() => {
    const root = dialog.current!
    root.showModal()
    return () => root.close()
  }, [])
  useLayoutEffect(() => {
    dialog.current?.focus({ preventScroll: true })
  }, [page])
  const finishSheet = useEffectEvent(() => {
    if (closing) props.close()
    else setPhase('')
  })
  useLayoutEffect(() => {
    if (!phase) return
    const timer = window.setTimeout(() => finishSheet(), closing ? 310 : 440)
    return () => window.clearTimeout(timer)
  }, [phase, closing])
  useLayoutEffect(() => {
    if (!outgoing) return
    const timer = window.setTimeout(() => setOutgoing(undefined), returning ? 490 : 880)
    return () => window.clearTimeout(timer)
  }, [outgoing, returning])
  function open(next: AccountPage) {
    if (next === page || closing) return
    setOutgoing(reducedMotion() ? undefined : page)
    if (next === 'providers') detail(undefined)
    setPage(next)
  }
  function dismiss() {
    if (reducedMotion()) props.close()
    else {
      setOutgoing(undefined)
      setPhase('sheet-leaving')
    }
  }
  function back() {
    if (closing) return
    if (page === 'switcher') dismiss()
    else if (page === 'providers' && providerId) detail(undefined)
    else if (page === 'manage') open('switcher')
    else open(page === 'logs' ? 'security' : 'manage')
  }
  function layer(current: AccountPage, exiting: boolean) {
    let motion = ''
    if (outgoing) {
      if (exiting) motion = returning ? 'is-pop-out' : 'is-push-out'
      else if (returning) motion = 'is-back-in'
      else motion = current === 'manage' ? 'is-manage-in' : 'is-sub-in'
    }
    return (
      <div key={current} className={`${exiting ? 'm-acc-exit-layer' : 'm-acc-page-layer'} ${motion}`}
        inert={exiting || closing} aria-hidden={exiting || closing}>
        {current === 'switcher' ? (
          <Switcher {...props} dismiss={dismiss} open={open} expanded={expanded} toggle={() => expand(!expanded)} />
        ) : current === 'manage' ? (
          <MobileManage open={open} close={dismiss} />
        ) : current === 'models' || current === 'providers' ? (
          <MobileModelAccess page={current} providerId={providerId} detail={detail} back={back} switchAccount={() => open('switcher')} />
        ) : current === 'team' || current === 'tokens' || current === 'logs' ? (
          <ManagedPage page={current} open={open} close={props.close} query="" />
        ) : (
          <Subpage exiting={exiting} page={current} open={open} close={props.close} />
        )}
      </div>
    )
  }
  return createPortal(
    <dialog ref={dialog} id="mobileAccountSheet" className={`m-account-sheet open ${phase}`} aria-label={titles[page]}
      onKeyDown={(event) => {
        // 连续按下 Esc 时逐层返回，避免浏览器直接关闭整个对话框。
        if (event.key !== 'Escape' || event.defaultPrevented || (event.target as Element).closest('dialog') !== event.currentTarget) return
        event.preventDefault()
        if (!event.repeat) back()
      }}
      onCancel={(event) => {
        if (event.target !== event.currentTarget || !event.cancelable) return
        event.preventDefault()
        back()
      }}
      onClose={(event) => {
        if (event.target === event.currentTarget && !event.currentTarget.open) props.close()
      }}>
      {returning ? (
        <>
          {layer(page, false)}
          {outgoing && layer(outgoing, true)}
        </>
      ) : (
        <>
          {outgoing && layer(outgoing, true)}
          {layer(page, false)}
        </>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </dialog>, document.body,
  )
}

function Switcher({ close, dismiss, addServer, refresh, open, expanded, toggle }: Actions & {
  dismiss: () => void
  open: Open; expanded: boolean; toggle: () => void
}) {
  const { user, siteTitle } = useProfile()
  const accounts = useApp((s) => s.accounts)
  const [destination, setDestination] = useState<string | null>(null)
  const [signOut, setSignOut] = useState(false)
  const admin = can(user, 'team:admin')
  const members = useRemote<AccessList<User>>(admin ? '/members' : null, useRevision())
  const others = members.data?.items.filter((u) => u.id !== user.id && u.status === 'active').sort(byMemberRole) ?? []
  const previous = accounts.filter((email) => email !== user.email && !members.data?.items.some((u) => u.email === email))
  const visible = useServers().length
  const total = members.data?.totalHosts ?? (user.role === 'Owner' ? visible : undefined)
  const percent = total ? Math.min(100, Math.round(100 * visible / total)) : 0
  return <>
    <div className="m-acc-topbar switcher">
      <md-icon-button type="button" data-action="close-mobile-account" title="关闭" aria-label="关闭" onClick={dismiss}>
        <Icon name="close" />
      </md-icon-button>
    </div>
    <div className="m-acc-scroll">
      <div className="m-acc-card-group">
        <div className="m-acc-hero">
          <div className="m-acc-avatar">
            <div className="m-acc-avatar-in"><AccountAvatar user={user} /></div>
            <button className="m-acc-avatar-edit" aria-label="编辑个人信息" data-action="m-acc-open-page"
              data-page="manage-profile" onClick={() => open('profile')}><Icon name="edit" /></button>
          </div>
          <div className="grow">
            <div className="m-acc-hero-name">{user.name}</div>
            <div className="mono ellipsis m-acc-hero-email">{user.email}</div>
            <span className={`m-acc-role-badge role-${user.role.toLowerCase()}`}>{user.role}</span>
          </div>
          <button className="m-acc-expand-btn" data-action="toggle-account-list" title="展开/收起其他账号"
            aria-expanded={expanded} onClick={toggle}><Icon name={expanded ? 'expand_less' : 'expand_more'} /></button>
        </div>
        {expanded && others.map((u) => (
          <button key={u.id} className="m-acc-row" data-action="switch-user" data-user={u.id} onClick={() => setDestination(u.email)}>
            <Ripple />
            <span className="g-avatar-trigger sm" data-role={u.role}><span className="g-avatar-inner"><AccountAvatar user={u} /></span></span>
            <div className="grow"><div className="ellipsis">{u.name}</div><div className="mono ellipsis m-acc-hero-email">{u.email}</div></div>
          </button>
        ))}
        {expanded && previous.map((email) => (
          <button key={email} className="m-acc-row" data-action="switch-user" onClick={() => setDestination(email)}>
            <Ripple /><span className="m-acc-row-ico"><Icon name="person" /></span><span className="ellipsis">{email}</span>
          </button>
        ))}
        <button className="m-acc-row" data-action="open-login-modal" onClick={() => setDestination('')}>
          <Ripple /><span className="m-acc-row-ico"><Icon name="login" /></span>登录其他账号
        </button>
        {admin && <button className="m-acc-row" data-action="m-acc-open-page" data-page="manage-team" onClick={() => open('team')}>
          <Ripple /><span className="m-acc-row-ico plain"><Icon name="manage_accounts" /></span>管理团队成员与主机权限
        </button>}
      </div>
      <ErrorText text={members.error} retry={members.reload} />
      <button className="m-acc-manage-bar" data-action="open-mobile-account-manage" onClick={() => open('manage')}>
        <Ripple /><img src="/assets/logo.png" width="26" height="26" alt="" /><span>管理{siteTitle || '辰林统一服务器管理'}账号</span>
      </button>
      <div className="m-acc-storage-card">
        <div className="m-acc-storage-head"><Icon name="cloud_queue" />
          <span>{total === undefined ? `当前账号可见 ${visible} 台主机` : `已授权 ${percent}%，共 ${total} 台主机`}</span>
        </div>
        {total !== undefined && <div className="m-acc-storage-track"><div className="m-acc-storage-fill" style={{ width: `${percent}%` }} /></div>}
        <div className="m-acc-storage-sub">{total !== undefined && `${visible} 台可见 / ${total} 台集群 · `}
          {user.role === 'Owner' && total === visible
            ? `已管理全部 ${visible} 台主机（含今后新增）· 全部权限`
            : user.includeFutureHosts ? '含今后新增主机' : '仅限已授权主机'}
        </div>
        <div className="m-acc-storage-actions">
          {canAddServer(user) && <button className="m-acc-text-link" data-action="m-acc-add-server" onClick={() => { close(); addServer() }}>接入更多主机</button>}
          <button className="m-acc-text-link" data-action="m-acc-sync-now" onClick={() => { close(); refresh() }}>同步云端状态</button>
        </div>
      </div>
      <div className="m-acc-footer-links">
        {can(user, 'notes:read') && <button onClick={() => { close(); navigate('notes') }}>备忘录与密码本</button>}
        <button onClick={() => { close(); navigate('settings') }}>系统设置</button>
        <button onClick={() => setSignOut(true)}>退出登录</button>
      </div>
    </div>
    {destination !== null && <Confirm title={destination ? '切换账号' : '登录其他账号'} confirm="继续登录" danger={false}
      onClose={() => setDestination(null)} onConfirm={() => logout(destination)}>
      <p>继续将退出当前账号并关闭终端会话，请重新验证{destination || '其他账号'}。</p>
    </Confirm>}
    {signOut && <Confirm title="退出登录" confirm="确认退出" onClose={() => setSignOut(false)} onConfirm={() => logout()}>
      <p>退出 {user.email}，并关闭当前打开的终端会话。</p>
    </Confirm>}
  </>
}

const footer = {
  privacy: ['隐私权', '隐私权说明', '账号资料、节点配置和审计记录由您连接的自托管实例管理。请仅在可信设备上登录，并在离开时退出账号。'],
  terms: ['条款', '使用条款', '请仅管理获授权的主机，按最小必要原则分配权限，避免向不可信协作者开放 Root Bash 执行权限。'],
  help: ['帮助', '获取帮助', '如遇同步异常，请在「关联的设备与云同步」手动同步，或联系管理员检查操作日志。'],
  about: ['关于', '关于辰林统一服务器管理', 'ChenVPSUnion · 跨平台服务器与 Docker 集群统一控制台（Web / Android 手机端）。'],
}
function Subpage({ page, exiting, open, close }: {
  exiting: boolean
  page: 'overview' | 'profile' | 'security' | 'sync'; open: Open; close: () => void
}) {
  const { user } = useProfile()
  const [scrolled, setScrolled] = useState(false)
  const [query, search] = useState<string | null>(null)
  const [info, setInfo] = useState<string[] | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  function toggle() {
    search(query === null ? '' : null)
    scroll.current?.scrollTo(0, 0)
  }
  function help(topic: string) {
    setInfo(['知道了', `关于「${topic}」`, 'ChenVPSUnion 为自托管多端服务器管理平台。团队和登录设置由当前实例管理，操作权限受团队角色及主机授权范围限制。'])
  }
  return <>
    <div className={`m-acc-topbar subpage${scrolled ? ' scrolled' : ''}`} id={exiting ? undefined : 'mAccSubTopbar'}>
      <md-icon-button type="button" data-action="m-acc-open-page" data-page="manage" title="返回" aria-label="返回" onClick={() => open('manage')}>
        <Icon name="arrow_back" />
      </md-icon-button>
      <span className="m-acc-topbar-brand" id={exiting ? undefined : 'mAccSubTopbarBrand'}>{scrolled ? titles[page] : <>辰林 <span className="sub">账号</span></>}</span>
      <div className="m-acc-topbar-actions">
        <button className="m-acc-topbar-icon-btn" data-action="m-acc-show-help" title="帮助" onClick={() => help(titles[page])}><Icon name="help_outline" /></button>
        <button className="m-acc-topbar-icon-btn" data-action="m-acc-toggle-search" title="搜索账号设置" aria-expanded={query !== null} onClick={toggle}><Icon name="search" /></button>
        <button className="m-acc-topbar-avatar" data-action="m-acc-back-switcher" title="切换账号" onClick={() => open('switcher')}>
          <span className="m-acc-topbar-avatar-in"><AccountAvatar user={user} /></span>
        </button>
      </div>
    </div>
    <div className="m-acc-scroll" id={exiting ? undefined : 'mAccSubScroll'} ref={scroll} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 44)}>
      {query !== null && <div className="m-acc-search-strip">
        <Icon name="search" />
        <input ref={input} autoFocus id={exiting ? undefined : 'mAccSearchInput'} data-action="m-acc-search-input" value={query}
          aria-label="筛选当前页面设置项" placeholder="筛选当前页面设置项..." onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); toggle() } }} />
        {query && <button className="m-acc-topbar-icon-btn" data-action="m-acc-clear-search" title="清空" onClick={() => { search(''); input.current?.focus() }}><Icon name="close" /></button>}
      </div>}
      {page === 'overview' ? <ManagedPage page={page} open={open} close={close} query={query?.trim() ?? ''} />
        : <MobilePersonal page={page} open={open} query={query?.trim() ?? ''} />}
      {(page === 'profile' || page === 'security') && <div className="m-acc-bottom-actions">
        <button className="m-acc-bottom-pill" data-action="m-acc-toggle-search" onClick={toggle}><Icon name="search" />搜索辰林账号</button>
        <button className="m-acc-bottom-pill" data-action="m-acc-show-help" onClick={() => help('账号中心')}><Icon name="help_outline" />获取帮助</button>
      </div>}
      <div className="m-acc-footer-links">
        {Object.entries(footer).map(([kind, item]) => <button key={kind} data-action="m-acc-footer-info" data-kind={kind} onClick={() => setInfo(item)}>{item[0]}</button>)}
      </div>
    </div>
    {info && <Panel title={info[1]} kind="dialog" onClose={() => setInfo(null)}>
      <div className="panel-body stack"><p>{info[2]}</p><Button onClick={() => setInfo(null)}>{info[0] === '知道了' ? '知道了' : '确定'}</Button></div>
    </Panel>}
  </>
}
