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
  return <>
    <div className="m-acc-topbar m-acc-unified-topbar">
      <md-icon-button type="button" aria-label="返回" onClick={back}><Icon name="arrow_back" /></md-icon-button>
      <span className="m-acc-title">{page === 'providers' && current?.name}</span>
      <MobileAccessActions switchAccount={switchAccount} />
      {page === 'providers' && !current && <button className="m-acc-topbar-icon-btn m-acc-prov-extra" aria-label="添加提供商" onClick={() => add(true)}><Icon name="add" /></button>}
    </div>
    <div className="m-acc-scroll" key={providerId}>
      {page === 'models' ? <MobileRouting /> : <Providers mobile detail={providerId} open={detail} back={() => detail()} />}
    </div>
  </>
}
