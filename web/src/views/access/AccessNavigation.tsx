import { createContext, useContext, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { message } from '../../api/client'
import { notify, refreshAll, useApp, useProfile } from '../../stores/app'
import { AccountAvatar } from '../account/AccountAvatar'
import { Icon } from '../../components/md'

// The same tools can be reached from More or inside the mobile account sheet.
export const AccessNavigation = createContext<((page: 'manage' | 'security' | 'tokens' | 'switcher') => void) | null>(null)

export function AccessHeader({ title, back = 'manage' }: { title: string; back?: 'manage' | 'security' }) {
  const open = useContext(AccessNavigation)
  const [header, setHeader] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (!open) setHeader(document.getElementById('mobileSubHeaderText'))
  }, [open])
  if (!open) return header && createPortal(title, header)
  return (
    <div className="m-acc-topbar m-acc-unified-topbar">
      <md-icon-button type="button" aria-label="返回" title="返回"
        data-action="m-acc-open-page"
        data-page={back === 'security' ? 'manage-security' : 'manage'}
        onClick={() => open(back)}>
        <Icon name="arrow_back" />
      </md-icon-button>
      <span className="m-acc-title">{title}</span>
      <MobileAccessActions switchAccount={() => open('switcher')} />
    </div>
  )
}

export function MobileAccessActions({ switchAccount, extra }: { switchAccount: () => void; extra?: React.ReactNode }) {
  const { user } = useProfile()
  const status = useApp(state => state.status)
  const [refreshing, setRefreshing] = useState(false)
  const pending = refreshing || status === 'connecting'
  async function refresh() {
    setRefreshing(true)
    try {
      await refreshAll()
    } catch (error) {
      notify(message(error))
    } finally {
      setRefreshing(false)
    }
  }
  return (
    <div className="m-acc-topbar-trailing">
      <md-icon-button type="button" className="m-acc-topbar-cloud" title="云同步状态" aria-label="云同步状态"
        disabled={refreshing} onClick={refresh}>
        <md-icon aria-hidden="true" className={pending ? 'spin' : status}>
          {pending ? 'sync' : status === 'lost' ? 'cloud_off' : 'cloud_done'}
        </md-icon>
      </md-icon-button>
      <button type="button" className="m-acc-topbar-avatar" title="切换账号" aria-label="切换账号" onClick={switchAccount}>
        <span className="m-acc-topbar-avatar-in"><AccountAvatar user={user} /></span>
      </button>
      {extra}
    </div>
  )
}
