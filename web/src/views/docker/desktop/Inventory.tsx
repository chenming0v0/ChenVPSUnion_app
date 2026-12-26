import { useState, type ReactNode } from 'react'
import { segment, send, message } from '../../../api/client'
import { can } from '../../../api/permissions'
import type { DockerResource, Registry, Server } from '../../../api/types'
import { Confirm, Copy, Panel } from '../../../components/Common'
import { bytes, searchText, time } from '../../../components/format'
import { Button, Icon } from '../../../components/md'
import { notify, useProfile, useApp } from '../../../stores/app'
import { identity, modules, resourceSize, runAction, type ResourceKind, type HostDocker } from '../data'
import { Values } from '../MobileSettings'
import { BatchMirrors } from './BatchMirrors'
import { Mirrors } from '../Mirrors'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="dk-meta-row">
      <span className="dk-k">{label}：</span>
      {children}
    </div>
  )
}
function DeleteButton({ label, remove }: { label: string; remove: () => void }) {
  return (
    <md-icon-button type="button" aria-label={label} onClick={remove}>
      <md-icon className="critical">delete_outline</md-icon>
    </md-icon-button>
  )
}
interface Props {
  query: string
  reload: () => void
}
interface Resources extends Props {
  kind: ResourceKind
  items: DockerResource[]
  hosts: Server[]
}
export function ResourceCards({ kind, items, hosts, query, reload }: Resources) {
  const [targets, confirm] = useState<DockerResource[]>([])
  const [filter, setFilter] = useState('')
  const { user } = useProfile()
  const all = can(user, 'docker:all')
  const names = new Map(hosts.map((host) => [host.id, host.name]))
  const matches = items.filter((item) =>
    searchText(
      query,
      item.id,
      item.name,
      names.get(item.serverId),
      item.driver,
      item.mountpoint,
      item.gateway,
      item.subnet,
      ...(item.usedBy ?? []),
    ),
  )
  const visible = matches.filter((item) => !filter || (filter === 'used') === !!item.usedBy?.length)
  const unused = visible.filter((item) => !item.system && !item.usedBy?.length)
  const images = kind === 'images'
  const networks = kind === 'networks'
  async function remove() {
    const failures: string[] = []
    for (const target of targets) {
      if (useApp.getState().profile?.user.id !== user.id) return
      const current = items.find((item) => identity(item) === identity(target))
      if (!current || current.system || current.usedBy?.length) {
        failures.push(target.name)
        continue
      }
      try {
        await runAction(current.serverId, kind, current.id, 'remove')
      } catch (error) {
        failures.push(`${target.name} · ${message(error)}`)
      }
    }
    reload()
    confirm([])
    notify(failures.length ? `删除失败或仍在使用：${failures.join('、')}` : `已删除${modules[kind]}`)
  }
  return (
    <>
      {!networks && (
        <div className="dk-subbar">
          <select
            className="dk-subbar-hint"
            aria-label="资源使用情况"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">
              共 {matches.length} 个{images ? '本地镜像' : '存储卷'} · {images ? '未使用' : '闲置'}{' '}
              {matches.filter((i) => !i.usedBy?.length).length} 个
            </option>
            <option value="used">使用中</option>
            <option value="unused">闲置</option>
          </select>
          {all && !!unused.length && (
            <Button variant="outline" icon="cleaning_services" onClick={() => confirm(unused)}>
              清理未使用 ({unused.length})
            </Button>
          )}
        </div>
      )}
      <div className="dk-card-grid">
        {!visible.length && <div className="dk-empty">暂无{modules[kind]}</div>}
        {visible.map((item) => {
          const used = item.usedBy ?? []
          const tags = (
            <div className="dk-tags">
              {used.map((name) => (
                <span key={name} className="dk-tag-green">
                  {name}
                </span>
              ))}
            </div>
          )
          return (
            <article key={identity(item)} className="dk-card">
              <div className="dk-card-head" style={{ alignItems: images ? 'flex-start' : undefined }}>
                {images ? (
                  <div className="grow">
                    <div className="dk-image-name mono">{item.name}</div>
                    <div className="dk-host-line">{names.get(item.serverId)}</div>
                  </div>
                ) : (
                  <div className="dk-title-line">
                    <span className={`dk-name ${networks ? '' : 'mono'}`} title={item.id}>
                      {item.name}
                    </span>
                    <span
                      className={`status-pill dk-pill-sm ${networks && !item.system ? 'primary' : 'neutral'}`}
                    >
                      {item.system ? '系统资源' : names.get(item.serverId)}
                    </span>
                  </div>
                )}
                {all && !item.system && !used.length && (
                  <DeleteButton label={`删除${modules[kind]}`} remove={() => confirm([item])} />
                )}
              </div>
              <div className="dk-meta-table">
                {images ? (
                  <>
                    <Row label="镜像ID">
                      <span className="mono ellipsis" title={item.id}>
                        {item.id.replace(/^sha256:/, '').slice(0, 12)}
                      </span>
                    </Row>
                    <Row label="大小">
                      <span className="mono">{resourceSize(item.size, true)}</span>
                    </Row>
                  </>
                ) : networks ? (
                  <>
                    <Row label="设备/驱动">
                      <span>{item.driver || '—'}</span>
                    </Row>
                    <Row label="IPv4网段">
                      <code className="dk-code-pill">{item.subnet || '-'}</code>
                    </Row>
                    <Row label="IPv4网关">
                      <code className="dk-code-pill">{item.gateway || '-'}</code>
                    </Row>
                  </>
                ) : (
                  <>
                    <Row label="驱动">
                      <span>
                        {item.driver}
                        {item.size != null && ` · ${resourceSize(item.size, false)}`}
                      </span>
                    </Row>
                    <Row label="挂载点">
                      <code className="dk-code-pill" title={item.mountpoint}>
                        {item.mountpoint}
                      </code>
                    </Row>
                  </>
                )}
                <Row label="创建时间">
                  <span className="mono">{time(item.createdAt).replaceAll('/', '-')}</span>
                </Row>
                {!networks && (
                  <Row label="使用情况">
                    {used.length ? (
                      images ? (
                        <span className="success">被 {used.length} 个容器使用</span>
                      ) : (
                        tags
                      )
                    ) : (
                      <span className="dk-k">未使用</span>
                    )}
                  </Row>
                )}
              </div>
              {images && !!used.length && (
                <div className="dk-used-wrap">
                  <div className="dk-k" style={{ marginBottom: 6 }}>
                    使用的容器：
                  </div>
                  {tags}
                </div>
              )}
              {networks && !!used.length && (
                <details>
                  <summary>引用容器 · {used.length}</summary>
                  {tags}
                </details>
              )}
            </article>
          )
        })}
      </div>
      {!!targets.length && (
        <Confirm
          title={`删除${modules[kind]}`}
          confirm="确认删除"
          onClose={() => confirm([])}
          onConfirm={remove}
        >
          {targets.map((target) => (
            <p key={identity(target)}>
              将从 {names.get(target.serverId)} 永久删除 {target.name}。
            </p>
          ))}
        </Confirm>
      )}
    </>
  )
}
export function RegistryCards({ items, query, reload }: Props & { items: Registry[] }) {
  const [target, select] = useState<Registry>()
  const owner = useProfile().user.role === 'Owner'
  const visible = items.filter((item) => searchText(query, item.name, item.url, item.user, item.remark))
  return (
    <div className="dk-card-grid">
      {!visible.length && <div className="dk-empty">暂无匹配的镜像仓库</div>}
      {visible.map((item) => (
        <article className="dk-card" key={item.id}>
          <div className="dk-card-head">
            <span className="dk-name">{item.name}</span>
            <div className="inline">
              <Copy value={item.url} label="复制仓库地址" />
              {owner && <DeleteButton label="删除仓库" remove={() => select(item)} />}
            </div>
          </div>
          <div className="dk-meta-table">
            {item.user && (
              <Row label="用户名备注">
                <span>{item.user}</span>
              </Row>
            )}
            <Row label="URL">
              <code className="dk-code-pill green" title={item.url}>
                {item.url}
              </code>
            </Row>
            <Row label="备注">
              <span>{item.remark || '-'}</span>
            </Row>
          </div>
        </article>
      ))}
      {target && (
        <Confirm
          title="删除仓库"
          confirm="确认删除"
          onClose={() => select(undefined)}
          onConfirm={async () => {
            await send(`/registries/${segment(target.id)}`, {}, 'DELETE')
            select(undefined)
            reload()
            notify('已删除仓库')
          }}
        >
          将从地址簿中删除 {target.name} 及其访问凭据。
        </Confirm>
      )}
    </div>
  )
}
interface Settings extends Props {
  hosts: Server[]
  records: HostDocker[]
  single: boolean
  select: (id: string) => void
}
export function HostSettings({ hosts, records, single, select, query, reload }: Settings) {
  const editable = can(useProfile().user, 'docker:all')
  const [batch, setBatch] = useState(false)
  const [editing, edit] = useState('')
  const rows = hosts
    .map((host) => ({ host, data: records.find((record) => record.serverId === host.id)?.data }))
    .filter(({ host, data }) =>
      searchText(query, host.name, host.ip, data?.settings?.dockerVersion, data?.settings?.dataRoot),
    )
  const active = rows.filter((row) => row.data?.settings)
  const current = active.find((row) => row.host.id === editing)
  if (!rows.length) return <div className="dk-empty">没有匹配的主机</div>
  return (
    <>
      {!single && (
        <div className="dk-card" style={{ marginBottom: 14 }}>
          <strong>
            Docker 状态 · 运行 {active.length} 台 · 未知 {rows.length - active.length} 台
          </strong>
          {editable && !!active.length && (
            <button className="dk-mirror-entry" onClick={() => setBatch(true)}>
              <Icon name="speed" />
              批量配置加速源<span>{active.length} 台可选</span>
              <Icon name="chevron_right" />
            </button>
          )}
        </div>
      )}
      <div className={single ? 'dk-settings-grid' : 'dk-card-grid'}>
        {rows.map(({ host, data }) => (
          <article className="dk-card" key={host.id}>
            <div className="dk-title-line">
              <span className="dk-name">{host.name}</span>
              <span className={`status-pill ${data ? 'ok' : 'neutral'}`}>{data ? '运行中' : '未知'}</span>
            </div>
            <div className="dk-host-line mono">
              {host.ip}
              {data?.settings
                ? ` · Docker ${data.settings.dockerVersion} · ${data.containers.length} 容器`
                : ' · 无法获取 Docker 状态'}
            </div>
            {data?.settings && (
              <>
                <div className="dk-meta-table">
                  <Values settings={data.settings} />
                  <Row label="数据目录">
                    <code className="dk-code-pill">{data.settings.dataRoot}</code>
                  </Row>
                </div>
                <div className="dk-card-foot">
                  <Button variant="tonal" icon="speed" onClick={() => edit(host.id)}>
                    配置加速源
                  </Button>
                  {!single && (
                    <button className="dk-inline-link" onClick={() => select(host.id)}>
                      单机设置 <Icon name="chevron_right" />
                    </button>
                  )}
                </div>
              </>
            )}
          </article>
        ))}
        {single &&
          active.map(({ host, data }) => (
            <div key={host.id} className="dk-card">
              <strong>本机基本信息</strong>
              <div className="dk-info-list">
                {Object.entries({
                  主机名: host.name,
                  系统版本: host.metrics?.os,
                  内核版本: host.metrics?.kernel,
                  CPU核心: host.metrics?.cpuCores,
                  内存大小: bytes(host.metrics?.memTotal),
                  Docker版本: data?.settings.dockerVersion,
                  数据目录: data?.settings.dataRoot,
                }).map(([k, v]) => (
                  <div className="dk-info-row" key={k}>
                    <span>{k}：</span>
                    <span className="mono">{v || '—'}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
      </div>
      {batch && editable && <BatchMirrors rows={active} close={() => setBatch(false)} reload={reload} />}
      {current?.data && (
        <Panel title="配置加速源" onClose={() => edit('')}>
          <div className="panel-body">
            <Mirrors host={current.host} settings={current.data.settings} reload={reload} />
          </div>
        </Panel>
      )}
    </>
  )
}
