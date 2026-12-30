import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useAction } from '../../api/hooks'
import { can } from '../../api/permissions'
import { Avatar, Confirm, ErrorText, Panel } from '../../components/Common'
import { Button, Icon, Ripple } from '../../components/md'
import { logout, navigate, useApp, useProfile, useServers, type Page } from '../../stores/app'
import { DeviceSessions, TwoFactor } from './Security'
import './account.css'
import './desktop.css'
import { AccountAvatar } from './AccountAvatar'

const MobileAccount = lazy(() => import('./MobileAccount'))

export const routes = {
  servers: { title: '主机总览', icon: 'dns', permission: '' },
  docker: { title: 'Docker 批量', icon: 'deployed_code', permission: 'docker:read' },
  terminal: { title: 'Bash 终端', icon: 'terminal', permission: 'bash:exec' },
  tokens: { title: 'Token & API', icon: 'key', permission: 'token:manage' },
  team: { title: '团队与权限', icon: 'groups', permission: 'team:admin' },
  logs: { title: '操作日志', icon: 'history', permission: 'audit:read' },
  settings: { title: '系统设置', icon: 'settings', permission: '' },
  notes: { title: '备忘录与密码本', icon: 'description', permission: 'notes:read' },
  agent: { title: 'Agent', icon: 'smart_toy', permission: '' },
  models: { title: '默认模型', icon: 'auto_awesome', permission: '' },
  providers: { title: '提供商', icon: 'psychology', permission: '' },
  more: { title: '更多', icon: 'grid_view', permission: '' },
} satisfies Record<Page, { title: string; icon: string; permission: string }>

export function useAllowed() {
  const { user } = useProfile()
  return (page: Page) =>
    !routes[page].permission ||
    can(user, routes[page].permission) ||
    (page === 'terminal' && can(user, 'docker:all'))
}
type TriggerProps = { mobile: true; addServer: () => void; refresh: () => void } | { mobile?: false }
export function AccountTrigger(props: TriggerProps) {
  const { mobile } = props
  const { user } = useProfile()
  const [open, show] = useState<'account' | 'switch' | 'manage' | null>(null)
  const start = useRef<number | null>(null)
  const swiped = useRef(false)
  const innerRef = useRef<HTMLSpanElement>(null)
  const swipeTimer = useRef<number | undefined>(undefined)
  const prevUser = useRef(user.id)

  useEffect(() => () => window.clearTimeout(swipeTimer.current), [])

  useEffect(() => {
    if (prevUser.current === user.id) return
    prevUser.current = user.id
    const inner = innerRef.current
    if (!inner) return
    inner.classList.remove('swipe-in-top', 'swipe-out-down')
    void inner.offsetWidth
    inner.classList.add('swipe-in-top')
    const timer = window.setTimeout(() => inner.classList.remove('swipe-in-top'), 360)
    return () => window.clearTimeout(timer)
  }, [user.id])

  function playSwipeIn() {
    const inner = innerRef.current
    if (!inner) return
    inner.classList.remove('swipe-in-top', 'swipe-out-down')
    void inner.offsetWidth
    inner.classList.add('swipe-in-top')
    window.clearTimeout(swipeTimer.current)
    swipeTimer.current = window.setTimeout(() => inner.classList.remove('swipe-in-top'), 360)
  }

  return (
    <>
      <button
        type="button"
        className={mobile ? 'g-avatar-trigger sm' : 'g-avatar-trigger'}
        id={mobile ? 'mobileAvatarTrigger' : undefined}
        aria-label="账号菜单"
        title="打开账号菜单，向下滑动切换账号"
        onPointerDown={(event) => {
          start.current = event.clientY
          swiped.current = false
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (start.current === null || swiped.current) return
          const dy = event.clientY - start.current
          const inner = innerRef.current
          if (dy > 6 && dy < 44 && inner) {
            inner.style.transform = `translateY(${Math.min(dy * 0.45, 14)}px)`
          }
          if (dy > 26) {
            swiped.current = true
            if (inner) {
              inner.style.transform = ''
              inner.classList.add('swipe-out-down')
            }
            window.clearTimeout(swipeTimer.current)
            swipeTimer.current = window.setTimeout(() => {
              show('switch')
              playSwipeIn()
            }, 140)
          }
        }}
        onPointerUp={() => {
          const inner = innerRef.current
          if (inner) inner.style.transform = ''
          start.current = null
        }}
        onPointerCancel={() => {
          const inner = innerRef.current
          if (inner) {
            inner.style.transform = ''
            inner.classList.remove('swipe-out-down')
          }
          start.current = null
          swiped.current = false
        }}
        onClick={(event) => {
          if (!swiped.current || event.detail === 0) show('account')
          swiped.current = false
        }}
      >
        <span className="g-avatar-inner" ref={innerRef}>
          <AccountAvatar user={user} />
        </span>
      </button>
      {props.mobile && open === 'account' ? (
        <Suspense fallback={null}>
          <MobileAccount close={() => show(null)} addServer={props.addServer} refresh={props.refresh} />
        </Suspense>
      ) : open === 'account' ? (
        <DesktopAccount
          close={() => show(null)}
          manage={() => show('manage')}
          switchAccount={() => show('switch')}
        />
      ) : (
        open && (
          <Panel
            title={open === 'switch' ? '切换账号' : '账号管理'}
            kind="sheet"
            onClose={() => show(null)}
          >
            <div className="panel-body stack">
              {open === 'switch' ? <SwitchAccounts /> : <AccountLinks onClose={() => show(null)} />}
            </div>
          </Panel>
        )
      )}
    </>
  )
}
function SwitchAccounts() {
  const accounts = useApp((state) => state.accounts)
  const action = useAction()
  return (
    <div className="stack">
      <p className="muted">切换后，当前会话将退出，请重新验证目标账号。</p>
      {accounts.slice(1).map((email) => (
        <button
          className="list-action"
          key={email}
          disabled={action.busy}
          onClick={() => void action.run(() => logout(email))}
        >
          <Avatar name={email} />
          <span className="grow break">{email}</span>
          <Icon name="chevron_right" />
        </button>
      ))}
      <Button
        variant="primary"
        icon="person_add"
        disabled={action.busy}
        onClick={() => void action.run(() => logout())}
      >
        登录其他账号
      </Button>
      <ErrorText text={action.error} />
    </div>
  )
}
function AccountLinks({ onClose }: { onClose: () => void }) {
  const { user } = useProfile()
  const allowed = useAllowed()
  const [modal, show] = useState<'devices' | 'switch' | 'logout' | 'totp' | null>(null)
  const close = () => show(null)
  const hosts = useServers()
  const pages: Page[] = ['notes', 'team', 'tokens', 'logs', 'settings']
  return (
    <div className="stack account-links">
      <div className="inline identity">
        <div className="m-acc-avatar">
          <div className="m-acc-avatar-in">
            <AccountAvatar user={user} />
          </div>
        </div>
        <div className="grow">
          <h3>{user.name}</h3>
          <p className="muted">{user.email}</p>
          <span className={`m-acc-role-badge role-${user.role.toLowerCase()}`}>{user.role}</span>
        </div>
      </div>
      <section className="account-group account-pages">
        {pages.filter(allowed).map((page) => (
          <button
            className="list-action"
            key={page}
            onClick={() => {
              onClose?.()
              navigate(page)
            }}
          >
            <Icon name={routes[page].icon} />
            {routes[page].title}
            <Icon name="chevron_right" />
            <Ripple />
          </button>
        ))}
      </section>
      <div className="m-acc-storage-card">
        <div className="m-acc-storage-head">
          <Icon name="cloud_queue" />
          当前账号可见 {hosts.length} 台主机
        </div>
        <div className="m-acc-storage-sub">
          {user.role === 'Owner' || user.includeFutureHosts ? '含今后新增主机' : '仅限已授权主机'}
        </div>
      </div>
      <section className="account-group account-security">
        <button className="list-action" onClick={() => show('devices')}>
          <Icon name="devices" />
          设备会话
          <Icon name="chevron_right" />
        </button>
        <button className="list-action" onClick={() => show('totp')}>
          <Icon name="verified_user" />
          两步验证<span className="muted">{user.twoFactorEnabled ? '已开启' : '未开启'}</span>
          <Icon name="chevron_right" />
        </button>
        <button className="list-action" onClick={() => show('switch')}>
          <Icon name="switch_account" />
          切换账号
          <Icon name="chevron_right" />
        </button>
        <button className="list-action critical" onClick={() => show('logout')}>
          <Icon name="logout" />
          退出登录
        </button>
      </section>
      {modal === 'devices' && <DeviceSessions onClose={close} />}
      {modal === 'totp' && <TwoFactor onClose={close} />}
      {modal === 'switch' && (
        <Panel title="切换账号" kind="dialog" onClose={close}>
          <div className="panel-body">
            <SwitchAccounts />
          </div>
        </Panel>
      )}
      {modal === 'logout' && (
        <Confirm title="退出登录" confirm="确认退出" onClose={close} onConfirm={() => logout()}>
          <p>退出 {user.email}，并关闭当前打开的终端会话。</p>
        </Confirm>
      )}
    </div>
  )
}

function DesktopAccount({
  close,
  manage,
  switchAccount,
}: {
  close: () => void
  manage: () => void
  switchAccount: () => void
}) {
  const { user } = useProfile()
  const accounts = useApp((state) => state.accounts)
  const servers = useServers()
  const [expanded, expand] = useState(true)
  const action = useAction()
  return (
    <Panel title="账号菜单" kind="sheet" className="account-popover" onClose={close}>
      <div className="g-pop-group">
        <div className="g-pop-hero">
          <div className="g-pop-profile">
            <div className="g-hero-avatar-wrap">
              <div className="g-hero-avatar-inner">
                <AccountAvatar user={user} />
              </div>
            </div>
            <div className="grow">
              <div className="ellipsis" style={{ fontSize: 17, fontWeight: 500 }}>
                {user.name}
              </div>
              <div className="mono ellipsis" style={{ fontSize: 12, color: 'var(--muted)' }}>
                {user.email}
              </div>
              <span className="g-pro-pill">{user.role}</span>
            </div>
            <md-icon-button type="button" aria-label="切换账号列表" onClick={() => expand(!expanded)}>
              <Icon name={expanded ? 'expand_less' : 'expand_more'} />
            </md-icon-button>
          </div>
          <button className="g-manage-pill-btn" onClick={manage}>
            <Ripple />
            <Icon name="admin_panel_settings" />
            管理账号与服务器权限
          </button>
        </div>
        {expanded &&
          accounts
            .filter((email) => email !== user.email)
            .map((email) => (
              <button
                key={email}
                className="g-pop-row"
                disabled={action.busy}
                onClick={() => void action.run(() => logout(email))}
              >
                <Avatar name={email} />
                <span className="ellipsis">{email}</span>
                <Ripple />
              </button>
            ))}
        <button className="g-pop-row" onClick={switchAccount}>
          <Icon name="login" />
          登录其他账号
          <Ripple />
        </button>
        <button
          className="g-pop-row"
          onClick={() => {
            close()
            navigate('settings')
          }}
        >
          <Icon name="settings" />
          系统设置
          <Ripple />
        </button>
        {can(user, 'notes:read') && (
          <button
            className="g-pop-row"
            onClick={() => {
              close()
              navigate('notes')
            }}
          >
            <Icon name="description" />
            备忘录与密码本
            <Ripple />
          </button>
        )}
        <button className="g-pop-row" disabled={action.busy} onClick={() => void action.run(() => logout())}>
          <Icon name="logout" />
          退出登录
          <Ripple />
        </button>
      </div>
      <ErrorText text={action.error} />
      <div className="g-pop-quota">
        <Icon name="cloud_queue" />
        <div>
          当前账号可见 {servers.length} 台主机
          <div className="subtle">{user.includeFutureHosts ? '含今后新增主机' : '仅限已授权主机'}</div>
        </div>
      </div>
      <div className="g-pop-footer">辰林统一服务器管理 · 自托管团队 RBAC</div>
    </Panel>
  )
}
