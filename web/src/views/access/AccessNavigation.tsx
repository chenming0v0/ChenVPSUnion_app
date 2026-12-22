import { createContext, useContext } from 'react'
import { Icon } from '../../components/md'
import { navigate } from '../../stores/app'

// The same tools can be reached from More or inside the mobile account sheet.
export const AccessNavigation = createContext<((page: 'manage' | 'security' | 'tokens') => void) | null>(null)

export function AccessHeader({ title, back = 'manage' }: { title: string; back?: 'manage' | 'security' }) {
  const open = useContext(AccessNavigation)
  return (
    <div className={open ? 'm-acc-topbar' : 'm-sub-topbar'}>
      <md-icon-button type="button" aria-label="返回" title="返回"
        data-action={open ? 'm-acc-open-page' : undefined}
        data-page={open ? back === 'security' ? 'manage-security' : 'manage' : undefined}
        onClick={() => open ? open(back) : navigate('more')}>
        <Icon name="arrow_back" />
      </md-icon-button>
      <span className={open ? 'm-acc-title' : 'm-sub-title'}>{title}</span>
      <span />
    </div>
  )
}
