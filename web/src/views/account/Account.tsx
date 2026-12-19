import { useRef, useState } from 'react'
import { useAction } from '../../api/hooks'
import { can } from '../../api/permissions'
import { Avatar, Confirm, ErrorText, Panel } from '../../components/Common'
import { Button, Icon, Ripple } from '../../components/md'
import { logout, navigate, useApp, useProfile, type Page } from '../../stores/app'
import { DeviceSessions, TwoFactor } from './Security'
import './account.css'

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
  more: { title: '更多', icon: 'grid_view', permission: '' },
} satisfies Record<Page, { title: string; icon: string; permission: string }>

export function useAllowed() {
  const { user } = useProfile()
  return (page: Page) =>
    !routes[page].permission ||
    can(user, routes[page].permission) ||
    (page === 'terminal' && can(user, 'docker:all'))
}
export function AccountTrigger({ mobile = false }: { mobile?: boolean }) {
  const { user } = useProfile()
  const [open, show] = useState<'account' | 'switch' | null>(null)
  const start = useRef<number | null>(null)
  const swiped = useRef(false)
  return (
    <>
      <button
        type="button"
        className={mobile ? 'g-avatar-trigger sm' : 'account-trigger'}
        id={mobile ? 'mobileAvatarTrigger' : undefined}
        aria-label="账号菜单"
        title="打开账号菜单，向下滑动切换账号"
        onPointerDown={(event) => {
          start.current = event.clientY
          swiped.current = false
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerUp={(event) => {
          if (start.current !== null && event.clientY - start.current > 34) {
            swiped.current = true
            show('switch')
          }
          start.current = null
        }}
        onPointerCancel={() => {
          start.current = null
        }}
        onClick={(event) => {
          if (!swiped.current || event.detail === 0) show('account')
        }}
      >
        {mobile ? (
          <span className="g-avatar-inner">
            {user.role === 'Owner' ? <img className="avatar-img" src="/assets/avatar-owner.png" alt="" draggable={false} /> : Array.from(user.name)[0]}
          </span>
        ) : <Avatar name={user.name} />}
      </button>
      {open && (
        <Panel title={open === 'switch' ? '切换账号' : '账号管理'} kind="sheet" onClose={() => show(null)}>
          <div className="panel-body stack">
            {open === 'switch' ? <SwitchAccounts /> : <AccountLinks onClose={() => show(null)} />}
          </div>
        </Panel>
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
export function AccountLinks({ onClose }: { onClose?: () => void }) {
  const { user } = useProfile()
  const allowed = useAllowed()
  const [modal, show] = useState<'devices' | 'switch' | 'logout' | 'totp' | null>(null)
  const close = () => show(null)
  const pages: Page[] = ['notes', 'team', 'tokens', 'logs', 'settings']
  return (
    <div className="stack account-links">
      <div className="inline identity">
        <Avatar name={user.name} />
        <div className="grow">
          <h3>
            {user.name} <span className="status-pill primary">{user.role}</span>
          </h3>
          <p className="muted">{user.email}</p>
        </div>
      </div>
      <section className="account-group">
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
      <section className="account-group">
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
