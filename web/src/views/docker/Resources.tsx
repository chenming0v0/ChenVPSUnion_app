import { useState } from 'react'
import { useAction, useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { DockerResource, Registry, Server } from '../../api/types'
import { AsyncState, Tag, Confirm, Empty, ErrorText, Panel } from '../../components/Common'
import { bytes, searchText } from '../../components/format'
import { Button, Field, Icon, Select, Submit } from '../../components/md'
import { notify, useProfile } from '../../stores/app'
import { identity, modules, runAction, type HostDocker, type ResourceKind } from './data'
import { Mirrors } from './Mirrors'

export function PullImage({
  hosts,
  desktop,
  onClose,
  saved,
}: {
  hosts: Server[]
  desktop?: { records: HostDocker[]; reload: () => void }
  onClose: () => void
  saved: () => void
}) {
  const [serverId, select] = useState(hosts[0]?.id ?? '')
  const [registryId, choose] = useState('')
  const [name, setName] = useState('')
  const { user } = useProfile()
  const owner = user.role === 'Owner'
  const [editing, edit] = useState(false)
  const host = hosts.find((item) => item.id === serverId)
  const settings = desktop?.records.find((item) => item.serverId === serverId)?.data?.settings
  const mirrors = settings?.registryMirrors
  const editable = can(user, 'docker:all')
  const registries = useRemote<Registry[]>(owner ? '/registries' : null)
  const registryOptions = (
    <>
      <option value="">{desktop ? 'Docker Hub · 默认仓库' : '默认仓库'}</option>
      {registries.data?.map((item) => (
        <option key={item.id} value={item.id}>{item.name}</option>
      ))}
    </>
  )
  const action = useAction()
  async function pull() {
    await runAction(serverId, 'images', name.trim(), 'pull', registryId || undefined)
    notify('镜像已拉取')
    saved()
  }
  return (
    <Panel
      title="拉取镜像"
      heading="拉取 Docker 镜像"
      icon="download"
      subtitle="选择目标主机、镜像名称和仓库凭据"
      onClose={onClose}
      busy={action.busy}
    >
      <form
        className="panel-form"
        onSubmit={(event) => {
          event.preventDefault()
          void action.run(pull)
        }}
      >
        <div className="panel-body stack">
          <section className="cf-section">
            <div className="cf-section-head">
              <Icon name="layers" />
              镜像配置
            </div>
            <Select label="目标主机" required value={serverId} onValue={select}>
              {hosts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
            <Field label="镜像名与标签" required data-focus={desktop ? undefined : ''}
              placeholder={desktop ? '如：nginx:alpine' : undefined} value={name} onValue={setName} />
          </section>
          {desktop && (
            <section className="cf-section dk-pull-settings">
              <div className="inline">
                <Icon name={registryId ? 'inventory_2' : 'speed'} />
                {owner && registries.data?.length ? (
                  <select aria-label="镜像仓库" value={registryId} onChange={(event) => choose(event.target.value)}>
                    {registryOptions}
                  </select>
                ) : <h3>Docker Hub · 默认仓库</h3>}
              </div>
              {!registryId && (
                <>
                  <div className="spread">主机当前配置<span>{mirrors == null ? '未读取' : `${mirrors.length} 个加速地址`}</span></div>
                  <p>保留原镜像名即可。Docker 按目标主机配置尝试加速源，草稿不参与拉取。</p>
                  {editable && host && settings && (
                    <Button variant="tonal" onClick={() => edit(true)}>配置本机加速源</Button>
                  )}
                </>
              )}
            </section>
          )}
          {!desktop && owner && (
            <section className="cf-section">
              <Select label="镜像仓库" value={registryId} onValue={choose}>{registryOptions}</Select>
            </section>
          )}
          <AsyncState value={registries} />
          <ErrorText text={action.error} />
        </div>
        <footer className="actions">
          {desktop && <Button variant="text" disabled={action.busy} onClick={onClose}>取消</Button>}
          <Submit busy={action.busy} disabled={!serverId || (!!desktop && !host) || !name.trim()}>
            确认拉取
          </Submit>
        </footer>
      </form>
      {desktop && editing && editable && host && settings && (
        <Panel title="配置本机加速源" onClose={() => edit(false)}>
          <div className="panel-body">
            <Mirrors host={host} settings={settings} reload={desktop.reload} />
          </div>
        </Panel>
      )}
    </Panel>
  )
}

interface Props {
  kind: ResourceKind
  hosts: Server[]
  items: DockerResource[]
  search: string
  grid: boolean
  reload: () => void
}
export function Resources({ kind, hosts, items, search, grid, reload }: Props) {
  const { user } = useProfile()
  const [target, select] = useState<DockerResource>()
  const [pulling, pull] = useState(false)
  const [filter, choose] = useState('全部')
  const names = new Map(hosts.map((host) => [host.id, host.name]))
  const online = hosts.filter((host) => host.status === 'online')
  const visible = items.filter(
    (item) =>
      searchText(search, item.name, item.id, item.driver, names.get(item.serverId)) &&
      (filter === '全部' || (filter === '使用中' ? !!item.usedBy?.length : !item.usedBy?.length)),
  )
  async function remove() {
    if (!target) return
    const current = items.find((item) => identity(item) === identity(target))
    if (!current || current.system || current.usedBy?.length) throw new Error('资源状态已变化，请刷新核对')
    await runAction(target.serverId, kind, target.id, 'remove')
    select(undefined)
    notify(`已删除${modules[kind]}`)
    reload()
  }
  return (
    <>
      <div className="spread">
        <div className="pills">
          {['全部', '使用中', '闲置'].map((value) => (
            <Tag key={value} active={value === filter} onClick={() => choose(value)}>
              {value}
            </Tag>
          ))}
        </div>
        {kind === 'images' && can(user, 'docker:pull') && (
          <Button icon="download" variant="primary" disabled={!online.length} onClick={() => pull(true)}>
            拉取镜像
          </Button>
        )}
      </div>
      {!visible.length && <Empty title={`没有符合条件的${modules[kind]}`} />}
      <div className={grid ? 'card-grid' : 'docker-list'}>
        {visible.map((item) => (
          <article key={identity(item)} className="card stack">
            <div className="inline">
              <Icon name={kind === 'images' ? 'layers' : kind === 'networks' ? 'lan' : 'storage'} />
              <div className="grow">
                <h3>{item.name}</h3>
                <p className="muted">{names.get(item.serverId)}</p>
              </div>
              <span
                className={`status-pill ${item.system ? 'primary' : item.usedBy?.length ? 'ok' : 'neutral'}`}
              >
                {item.system ? '系统资源' : item.usedBy?.length ? '使用中' : '闲置'}
              </span>
            </div>
            <dl className="info">
              <dt>ID</dt>
              <dd className="mono">{item.id}</dd>
              {item.size != null && (
                <>
                  <dt>大小</dt>
                  <dd>{bytes(item.size)}</dd>
                </>
              )}
              {item.driver && (
                <>
                  <dt>驱动</dt>
                  <dd>{item.driver}</dd>
                </>
              )}
              {item.mountpoint && (
                <>
                  <dt>挂载点</dt>
                  <dd>{item.mountpoint}</dd>
                </>
              )}
              {item.subnet && (
                <>
                  <dt>子网</dt>
                  <dd>{item.subnet}</dd>
                </>
              )}
              {item.gateway && (
                <>
                  <dt>网关</dt>
                  <dd>{item.gateway}</dd>
                </>
              )}
              <dt>引用容器</dt>
              <dd>{item.usedBy?.join('、') || '无'}</dd>
            </dl>
            {can(user, 'docker:all') && !item.system && !item.usedBy?.length && (
              <div className="actions">
                <Button variant="outline" icon="delete" onClick={() => select(item)}>
                  删除{modules[kind]}
                </Button>
              </div>
            )}
          </article>
        ))}
      </div>
      {target && (
        <Confirm
          title={`删除${modules[kind]}`}
          confirm="确认删除"
          onClose={() => select(undefined)}
          onConfirm={remove}
        >
          <p>
            将从 {names.get(target.serverId)} 永久删除 {target.name}。
          </p>
        </Confirm>
      )}
      {pulling && (
        <PullImage
          hosts={online}
          onClose={() => pull(false)}
          saved={() => {
            pull(false)
            reload()
          }}
        />
      )}
    </>
  )
}
