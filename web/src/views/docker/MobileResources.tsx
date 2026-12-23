import { useState } from 'react'
import { message, segment, send } from '../../api/client'
import type { useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { DockerResource, Registry, Server } from '../../api/types'
import { AsyncState, Confirm, Panel } from '../../components/Common'
import { bytes, searchText, time } from '../../components/format'
import { Icon } from '../../components/md'
import { notify, useApp, useProfile } from '../../stores/app'
import { identity, modules, runAction, type ResourceKind } from './data'
import { useDockerControls } from './mobile-controls'
import {
  FieldRow,
  Filters,
  NoResults,
  Preview,
  ResourceCard,
  splitImage,
  type FilterOption,
} from './MobileParts'
import { RegistryForm } from './Registries'

const icons = { images: 'layers', networks: 'lan', volumes: 'storage' }
const removable = (item: DockerResource) => !item.system && !item.usedBy?.length
const clear = () => useDockerControls.setState({ query: '' })
interface Props {
  filter: string
  setFilter: (key: string) => void
  kind: ResourceKind
  items: DockerResource[]
  hosts: Server[]
  reload: () => void
  loading: boolean
}
export function MobileResources({ kind, items, hosts, reload, loading, filter, setFilter }: Props) {
  const { user } = useProfile()
  const manage = can(user, 'docker:all')
  const query = useDockerControls((state) => state.query)
  const [plan, select] = useState<DockerResource[]>([])
  const [failures, report] = useState<string[]>([])
  const byId = new Map(hosts.map((host) => [host.id, host]))
  const image = kind === 'images'
  const network = kind === 'networks'
  const title = modules[kind]
  const matches = items.filter((item) => {
    const host = byId.get(item.serverId)
    return searchText(
      query,
      item.name,
      item.id,
      item.driver,
      item.subnet,
      item.gateway,
      item.mountpoint,
      host?.name,
      host?.ip,
      ...(item.usedBy ?? []),
    )
  })
  const group = (item: DockerResource) =>
    network ? (item.system ? '系统' : '自定义') : item.usedBy?.length ? '使用中' : '闲置'
  const options: FilterOption[] = [['', '全部', matches.length]]
  for (const key of network ? ['自定义', '系统'] : ['使用中', '闲置'])
    options.push([
      key,
      key,
      matches.filter((item) => group(item) === key).length,
      network ? undefined : key === '使用中' ? 'ok' : 'warn',
    ])
  const visible = matches
    .filter((item) => !filter || group(item) === filter)
    .sort((a, b) => (network ? Number(Boolean(b.system)) - Number(Boolean(a.system)) : 0))
  const unused = visible.filter(removable)
  async function remove() {
    const errors: string[] = []
    for (const item of plan) {
      if (useApp.getState().profile?.user.id !== user.id) return
      try {
        if (!unused.some((current) => identity(current) === identity(item)))
          throw new Error('资源状态已变化，请刷新核对')
        await runAction(item.serverId, kind, item.id, 'remove')
      } catch (error) {
        errors.push(`${byId.get(item.serverId)?.name} / ${item.name} · ${message(error)}`)
      }
    }
    if (!errors.length) notify(`已删除 ${plan.length} 个${title}`)
    select([])
    report(errors)
    reload()
  }
  return (
    <section className="m-dk-resources" aria-label={`${title}列表`}>
      <Filters options={options} value={filter} change={setFilter} />
      {manage && filter === '闲置' && !loading && !!unused.length && (
        <button className="m-dk-btn m-dk-bulk" onClick={() => select(unused)}>
          <Icon name="cleaning_services" />
          清理当前 {unused.length} 个闲置{title}
        </button>
      )}
      <div className="dk-card-list">
        {visible.map((item) => {
          const [repo, tag] = splitImage(item.name)
          const label = group(item)
          const tone = network ? (item.system ? 'neutral' : 'primary') : item.usedBy?.length ? 'ok' : 'warn'
          const names = item.usedBy?.join('、')
          const subnet = item.subnet && item.subnet !== '-'
          const preview = image ? (
            <Preview icon="deployed_code" text={repo} tag={tag} />
          ) : !network ? (
            <Preview icon="deployed_code" text={names || '未挂载到容器'} tag={item.driver} />
          ) : subnet ? (
            <>
              <span>网段</span>
              <span className="mono">{item.subnet}</span>
              <span>网关</span>
              <span className="mono">{item.gateway || '—'}</span>
            </>
          ) : (
            <Preview
              icon="info"
              text={
                item.driver === 'host'
                  ? '与宿主机共享网络'
                  : item.driver === 'null'
                    ? '仅启用回环接口'
                    : '未提供网段'
              }
            />
          )
          return (
            <ResourceCard
              key={identity(item)}
              name={image ? repo.split('/').pop() || repo : item.name}
              host={byId.get(item.serverId)?.name}
              icon={icons[kind]}
              badge={label}
              tone={tone}
              meta={network ? (item.driver === 'null' ? '隔离模式' : item.driver || '—') : bytes(item.size)}
              preview={preview}
            >
              <FieldRow
                label={image ? '完整镜像' : network ? '网络名' : '卷名'}
                value={item.name}
                copyable={image || network}
              />
              {image && <FieldRow label="镜像 ID" value={item.id} copyable />}
              {network && (
                <>
                  <FieldRow label="网段" value={item.subnet} copyable />
                  <FieldRow label="网关" value={item.gateway} copyable />
                </>
              )}
              <FieldRow label="挂载路径" value={item.mountpoint} copyable />
              {(!network || names) && <FieldRow label="关联容器" value={names || '无'} />}
              {item.createdAt && <FieldRow label="创建时间" value={time(item.createdAt)} />}
              {manage && removable(item) && (
                <div className="m-dk-actions">
                  <button className="m-dk-btn danger" onClick={() => select([item])}>
                    <Icon name="delete_outline" />
                    删除{title}
                  </button>
                </div>
              )}
            </ResourceCard>
          )
        })}
        {!loading && !visible.length && (
          <NoResults
            title={title}
            narrowed={!!filter || !!query.trim()}
            reset={() => {
              clear()
              setFilter('')
            }}
          />
        )}
      </div>
      {!!plan.length && (
        <Confirm title={`删除${title}`} confirm="确认删除" onClose={() => select([])} onConfirm={remove}>
          {plan.map((item) => (
            <p key={identity(item)}>
              将从 {byId.get(item.serverId)?.name} 永久删除 {item.name}。
            </p>
          ))}
        </Confirm>
      )}
      {!!failures.length && (
        <Panel kind="dialog" title={`${failures.length} 个删除失败`} onClose={() => report([])}>
          <div className="panel-body stack">
            {failures.map((error, i) => (
              <p className="critical" key={i}>
                {error}
              </p>
            ))}
          </div>
        </Panel>
      )}
    </section>
  )
}
interface RegistryProps {
  result: ReturnType<typeof useRemote<Registry[]>>
  adding: boolean
  setAdding: (value: boolean) => void
}
export function MobileRegistries({ result, adding, setAdding }: RegistryProps) {
  const manage = useProfile().user.role === 'Owner'
  const [target, select] = useState<Registry>()
  const query = useDockerControls((state) => state.query)
  const visible = (result.data ?? []).filter((item) =>
    searchText(query, item.name, item.url, item.user, item.remark),
  )
  async function remove() {
    if (!target) return
    await send(`/registries/${segment(target.id)}`, {}, 'DELETE')
    select(undefined)
    result.reload()
    notify('已删除仓库')
  }
  return (
    <section className="m-dk-resources" aria-label="仓库列表">
      <div className="m-dk-shared">
        <strong>仓库地址簿</strong>
        <span>{visible.length} 条记录</span>
      </div>
      <AsyncState value={result} />
      <div className="dk-card-list">
        {visible.map((item) => (
          <ResourceCard
            key={item.id}
            name={item.name}
            icon="inventory_2"
            tone="primary"
            meta={item.remark || '未填写备注'}
            preview={<Preview icon="link" text={item.url} />}
          >
            <FieldRow label="仓库名" value={item.name} />
            <FieldRow label="仓库地址" value={item.url} copyable />
            <FieldRow label="用户名备注" value={item.user} />
            <FieldRow label="备注" value={item.remark} />
            {manage && (
              <div className="m-dk-actions">
                <button className="m-dk-btn danger" onClick={() => select(item)}>
                  <Icon name="delete_outline" />
                  移除
                </button>
              </div>
            )}
          </ResourceCard>
        ))}
        {!visible.length && !result.loading && !result.error && (
          <NoResults title="仓库" narrowed={!!query.trim()} reset={clear} />
        )}
      </div>
      {manage && (
        <div className="m-fab-slot m-dk-fab">
          <md-fab variant="primary" aria-label="添加仓库" onClick={() => setAdding(true)}>
            <Icon name="add" slot="icon" />
          </md-fab>
        </div>
      )}
      {adding && manage && (
        <RegistryForm
          onClose={() => setAdding(false)}
          saved={() => {
            setAdding(false)
            clear()
            result.reload()
          }}
        />
      )}
      {target && (
        <Confirm title="删除仓库" confirm="确认删除" onClose={() => select(undefined)} onConfirm={remove}>
          <p>将从地址簿中删除 {target.name} 及其访问凭据。</p>
        </Confirm>
      )}
    </section>
  )
}
