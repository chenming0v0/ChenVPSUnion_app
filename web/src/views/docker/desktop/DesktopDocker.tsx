import { useState } from 'react'
import { useRemote } from '../../../api/hooks'
import { can } from '../../../api/permissions'
import type { Registry } from '../../../api/types'
import { AsyncState, ErrorText, Loading } from '../../../components/Common'
import { Button, Icon } from '../../../components/md'
import { useApp, useProfile, useRevision, useServers } from '../../../stores/app'
import { modules, resourceOrder, useDocker, type Module } from '../data'
import { PullImage } from '../Resources'
import { RegistryForm } from '../Registries'
import { ContainerBrowser } from './ContainerBrowser'
import { ResourceCards, RegistryCards, HostSettings } from './Inventory'
import { CreateResource } from './CreateResource'
import '../docker.css'
import './scope.css'
import './cards.css'
import './resources.css'
import './desktop.css'

const tabs = {
  containers: ['全集群容器', '容器', '创建容器'],
  images: ['全集群镜像', '本地镜像', '拉取镜像'],
  networks: ['全集群网络', '本地网络', '新建网络'],
  volumes: ['全集群存储卷', '本地存储卷', '新建存储卷'],
  registries: ['仓库地址簿', '仓库地址簿', '添加仓库'],
  settings: ['全集群 Docker 状态', '本机 Docker 设置', ''],
}

export default function DesktopDocker({ query }: { query: string }) {
  const { user } = useProfile()
  const target = useApp((state) => state.target)
  const servers = useServers()
  const [serverId, select] = useState(target.serverId ?? '')
  const [initial, inspect] = useState(target.containerId)
  const [section, choose] = useState<Module>('containers')
  const [adding, add] = useState(false)
  const [grid, setGrid] = useState(() => localStorage.getItem('cvu_docker_view_mode') !== 'list')
  const hostMode = !!serverId
  const hosts = servers.filter((host) => !serverId || host.id === serverId)
  const agents = hosts.filter((host) => host.mode === 'agent')
  const online = agents.filter((host) => host.status === 'online')
  const {
    records: inventory,
    loading,
    reload,
  } = useDocker(
    servers.filter((server) => server.mode === 'agent'),
    true,
  )
  const records = inventory.filter((record) => !serverId || record.serverId === serverId)
  const registry = useRemote<Registry[]>(
    user.role === 'Owner' || user.includeFutureHosts || user.hostCount ? '/registries' : null,
    useRevision(),
  )
  const data = agents.flatMap((host) => records.find((item) => item.serverId === host.id)?.data ?? [])
  const containers = resourceOrder(data.flatMap((item) => item.containers), hostMode)
  const counts = {
    containers: containers.length,
    images: data.reduce((n, item) => n + item.images.length, 0),
    networks: data.reduce((n, item) => n + item.networks.length, 0),
    volumes: data.reduce((n, item) => n + item.volumes.length, 0),
    registries: registry.data?.length,
    settings: hostMode ? undefined : servers.length,
  }
  const available =
    section === 'registries'
      ? user.role === 'Owner'
      : can(user, section === 'images' ? 'docker:pull' : 'docker:all') && online.length > 0
  function switchHost(id: string) {
    inspect(undefined)
    select(id)
  }
  function saved() {
    add(false)
    if (section === 'registries') registry.reload()
    else reload()
  }
  return (
    <section className="page docker desktop-docker">
      <header className="spread docker-heading">
        <div className="row">
          <h1>Docker 管理</h1>
          <div className="dk-scope-bar" role="group" aria-label="Docker 管理视角">
            <button
              className={`dk-scope-btn ${!hostMode ? 'active' : ''}`}
              aria-pressed={!hostMode}
              onClick={() => switchHost('')}
            >
              <Icon name="hub" />
              <span>全局集群 ({servers.length}台)</span>
            </button>
            <button
              className={`dk-scope-btn ${hostMode ? 'active' : ''}`}
              aria-pressed={hostMode}
              disabled={!servers.length}
              onClick={() => switchHost(serverId || servers[0].id)}
            >
              <Icon name="dns" />
              <span>按单机管理</span>
            </button>
          </div>
          <button
            className="dk-refresh"
            title="刷新"
            aria-label="刷新"
            disabled={loading}
            onClick={() => {
              reload()
              registry.reload()
            }}
          >
            <Icon name="refresh" />
          </button>
        </div>
        {available && section !== 'settings' && (
          <Button
            variant="primary"
            icon={section === 'images' ? 'download' : 'add'}
            onClick={() => add(true)}
          >
            {tabs[section][2]}
          </Button>
        )}
      </header>
      {hostMode && (
        <div className="dk-host-strip">
          {servers.map((host) => (
            <button
              key={host.id}
              className={`dk-host-pill ${host.id === serverId ? 'active' : ''}`}
              aria-pressed={serverId === host.id}
              onClick={() => switchHost(host.id)}
            >
              <span className={`dk-host-pill-dot dot ${host.status}`} />
              <span className="dk-host-name">{host.name}</span>
              <span className="dk-subtab-cnt">
                {inventory.find((record) => record.serverId === host.id)?.data?.containers.length ??
                  host.containerCount ??
                  '—'}
              </span>
            </button>
          ))}
        </div>
      )}
      <nav className="dk-subtabs" aria-label="Docker 功能模块">
        {(Object.keys(tabs) as Module[]).map((key) => (
          <button
            key={key}
            aria-label={modules[key]}
            aria-pressed={section === key}
            className={`dk-subtab ${section === key ? 'active' : ''}`}
            onClick={() => {
              inspect(undefined)
              choose(key)
            }}
          >
            <span>{tabs[key][hostMode ? 1 : 0]}</span>
            {counts[key] != null && <span className="dk-subtab-cnt">{counts[key]}</span>}
          </button>
        ))}
      </nav>
      {section === 'registries' ? (
        <>
          <AsyncState value={registry} />
          {registry.data && <RegistryCards items={registry.data} query={query} reload={registry.reload} />}
        </>
      ) : (
        <>
          {loading && !data.length && <Loading label="正在读取 Docker 状态" />}
          {records.map(
            (record) =>
              record.error && (
                <ErrorText
                  key={record.serverId}
                  text={`${hosts.find((host) => host.id === record.serverId)?.name} · ${record.error}`}
                  retry={reload}
                />
              ),
          )}
          {section === 'settings' ? (
            <HostSettings
              hosts={hosts}
              records={records}
              single={hostMode}
              select={switchHost}
              query={query}
              reload={reload}
            />
          ) : section === 'containers' ? (
            <ContainerBrowser
              key={serverId}
              hosts={agents}
              items={containers}
              query={query}
              grid={grid}
              changeView={(value) => {
                setGrid(value)
                localStorage.setItem('cvu_docker_view_mode', value ? 'grid' : 'list')
              }}
              initialContainer={initial}
              closeInitial={() => inspect(undefined)}
              reload={reload}
            />
          ) : (
            <ResourceCards
              key={`${section}-${serverId}`}
              kind={section}
              hosts={agents}
              query={query}
              items={resourceOrder(data.flatMap((item) => item[section]), hostMode)}
              reload={reload}
            />
          )}
          {section !== 'settings' && online.length < hosts.length && (
            <details className="docker-unavailable">
              <summary>{hosts.length - online.length} 台主机暂无在线探针</summary>
              {hosts
                .filter((host) => host.status !== 'online')
                .map((host) => (
                  <p key={host.id}>
                    {host.name} · {host.ip}
                  </p>
                ))}
            </details>
          )}
        </>
      )}
      {adding &&
        available &&
        (section === 'registries' ? (
          <RegistryForm desktop onClose={() => add(false)} saved={saved} />
        ) : section === 'images' ? (
          <PullImage hosts={online} desktop={{ records, reload }} onClose={() => add(false)} saved={saved} />
        ) : (
          section !== 'settings' && (
            <CreateResource hosts={online} kind={section} onClose={() => add(false)} saved={saved} />
          )
        ))}
    </section>
  )
}
