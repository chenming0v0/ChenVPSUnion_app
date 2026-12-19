import { useState } from 'react'
import { Empty, ErrorText, Loading, PageTitle } from '../../components/Common'
import { Button, IconButton, Select } from '../../components/md'
import { useApp, useServers } from '../../stores/app'
import { Containers } from './Containers'
import { modules, useDocker, type Module } from './data'
import { Mirrors } from './Mirrors'
import { Registries } from './Registries'
import { Resources } from './Resources'
import './docker.css'

export default function Docker() {
  const target = useApp((state) => state.target)
  const servers = useServers().filter((item) => item.mode === 'agent')
  const [serverId, select] = useState(target.serverId ?? '')
  const [initialContainer, clearContainer] = useState(target.containerId)
  const [section, setSection] = useState<Module>('containers')
  const [search, setSearch] = useState('')
  const [grid, setGrid] = useState(true)
  const [refresh, reloadRegistry] = useState(0)
  const hosts = servers.filter((item) => !serverId || item.id === serverId)
  const registry = section === 'registries'
  const { records, loading, reload } = useDocker(hosts, !registry)
  const offline = hosts.filter((item) => item.status !== 'online')
  const available = records.flatMap((item) => (item.data ? [item.data] : []))
  const resources = section === 'images' || section === 'networks' || section === 'volumes'
  const settings = section === 'settings'
  return (
    <section className="page docker">
      <PageTitle
        title={serverId && !registry ? '单机 Docker' : 'Docker 集群'}
        subtitle={registry ? undefined : `在线探针 ${hosts.length - offline.length} / ${hosts.length}`}
      >
        <Button
          icon="refresh"
          onClick={() => (registry ? reloadRegistry((old) => old + 1) : reload())}
          disabled={loading}
        >
          刷新
        </Button>
      </PageTitle>
      <nav className="scroll-row docker-nav" aria-label="Docker 模块">
        {Object.entries(modules).map(([key, label]) => (
          <button
            key={key}
            aria-current={section === key ? 'page' : undefined}
            onClick={() => {
              setSearch('')
              clearContainer(undefined)
              setSection(key as Module)
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="docker-filters">
        {!registry && (
          <Select
            label="宿主机"
            value={serverId}
            onValue={(value) => {
              clearContainer(undefined)
              select(value)
              setSearch('')
            }}
          >
            <option value="">全部主机</option>
            {servers.map((server) => (
              <option value={server.id} key={server.id}>
                {server.name}
                {server.status !== 'online' ? ' · 未上线' : ''}
              </option>
            ))}
          </Select>
        )}
        {!settings && (
          <>
            <label className="field grow">
              <span>搜索{modules[section]}</span>
              <input
                type="search"
                placeholder="名称、镜像或主机"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <IconButton
              label={grid ? '切换列表' : '切换网格'}
              icon={grid ? 'view_list' : 'grid_view'}
              onClick={() => setGrid(!grid)}
            />
          </>
        )}
      </div>
      {registry ? (
        <Registries search={search} grid={grid} key={refresh} />
      ) : (
        <>
          {loading && <Loading label="正在读取 Docker 状态" />}
          {offline.length > 0 && (
            <details className="docker-unavailable">
              <summary>{offline.length} 台探针暂未上线</summary>
              {offline.map((host) => (
                <p key={host.id} className="muted">
                  {host.name} · {host.ip}
                </p>
              ))}
            </details>
          )}
          {records
            .filter((entry) => entry.error)
            .map((entry) => (
              <ErrorText
                key={entry.serverId}
                text={`${hosts.find((item) => item.id === entry.serverId)?.name} · ${entry.error}`}
                retry={reload}
              />
            ))}
          {!hosts.length && <Empty title="暂无可用的探针主机" icon="dns" />}
          {!!available.length && (
            <>
              {section === 'containers' && (
                <Containers
                  key={serverId}
                  initialContainer={initialContainer}
                  items={available.flatMap((item) => item.containers)}
                  hosts={hosts}
                  grid={grid}
                  search={search}
                  reload={reload}
                />
              )}
              {resources && (
                <Resources
                  kind={section}
                  key={section}
                  items={available.flatMap((item) => item[section])}
                  hosts={hosts}
                  search={search}
                  grid={grid}
                  reload={reload}
                />
              )}
              {settings &&
                records.map((record) => {
                  const host = hosts.find((item) => item.id === record.serverId)
                  if (host && record.data?.settings)
                    return <Mirrors key={host.id} host={host} settings={record.data.settings} reload={reload} />
                  return null
                })}
            </>
          )}
        </>
      )}
    </section>
  )
}
