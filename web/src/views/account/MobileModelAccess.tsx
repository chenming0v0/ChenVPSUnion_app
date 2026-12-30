import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '../../components/md'
import { MobileAccessActions } from '../access/AccessNavigation'
import { useModels } from '../models/ModelContext'
import { Providers } from '../models/Providers'
import { MobileRouting } from '../models/Routing'

export function MobileModelAccess({ page, providerId, detail, back, switchAccount }: {
  page: 'models' | 'providers'
  providerId?: string
  detail: (id?: string) => void
  back: () => void
  switchAccount: () => void
}) {
  const { providers, add } = useModels()
  const current = providers.find(p => p.id === providerId)
  const isProvList = page === 'providers' && !current
  const prevId = useRef<string | undefined>(providerId)
  const [swapCls, setSwapCls] = useState('')
  const [scrolled, setScrolled] = useState(false)

  useLayoutEffect(() => {
    const prev = prevId.current
    prevId.current = providerId
    if (page !== 'providers' || prev === providerId || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setSwapCls('')
      return
    }
    const cls = providerId ? 'is-subview-swap' : 'is-subview-back'
    setSwapCls(cls)
    const timer = window.setTimeout(() => setSwapCls(''), 320)
    return () => window.clearTimeout(timer)
  }, [page, providerId])

  useEffect(() => { setScrolled(false) }, [page, providerId])

  return <>
    <div className={`m-acc-topbar m-acc-unified-topbar${isProvList ? ' is-prov-list' : ''}${scrolled ? ' scrolled' : ''}`}>
      <md-icon-button type="button" aria-label="返回" onClick={back}><Icon name="arrow_back" /></md-icon-button>
      <span className="m-acc-title">{page === 'providers' && current?.name}</span>
      <MobileAccessActions
        switchAccount={switchAccount}
        extra={isProvList ? (
          <button
            type="button"
            className="m-acc-topbar-icon-btn m-acc-prov-extra"
            data-action="ai-open-add-provider"
            title="添加提供商"
            aria-label="添加提供商"
            onClick={() => add(true)}
          >
            <Icon name="add" />
          </button>
        ) : undefined}
      />
    </div>
    <div
      className={`m-acc-scroll${swapCls ? ` ${swapCls}` : ''}`}
      key={providerId ?? 'list'}
      onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 8)}
    >
      {page === 'models' ? <MobileRouting /> : <Providers mobile detail={providerId} open={detail} back={() => detail()} />}
    </div>
  </>
}
