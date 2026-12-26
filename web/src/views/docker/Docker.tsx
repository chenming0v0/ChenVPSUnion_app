import { useLayoutEffect, useRef, useState } from 'react'
import { useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { Registry } from '../../api/types'
import { ErrorText, Loading } from '../../components/Common'
import { Button, Icon } from '../../components/md'
import { useApp, useProfile, useRevision, useServers } from '../../stores/app'
import { serverStatus } from '../servers/Telemetry'
import './docker.css'
import './mobile-docker.css'
import { Containers } from './Containers'
import { identity, resourceOrder, useDocker, type Module } from './data'
import { useDockerControls } from './mobile-controls'
import { Filters, statuses, statusOf, type FilterOption } from './MobileParts'
import { MobileResources, MobileRegistries } from './MobileResources'
import { CreateResource } from './desktop/CreateResource'
import { PullImage } from './Resources'
import { MobileSettings } from './MobileSettings'

const controls = useDockerControls.setState
const closeMenu = () => controls({ menu: false })
const clearQuery = () => controls({ query: '' })

export default function Docker() {
  const target = useApp((state) => state.target)
  const { user } = useProfile()
  const servers = useServers()
  const readHosts = can(user, 'server:read')
  const serverError = useApp((state) => state.serverError)
  const [serverId, select] = useState(target.serverId ?? '')
  const [inspect, open] = useState(
    target.containerId && target.serverId
      ? identity({ id: target.containerId, serverId: target.serverId })
      : '',
  )
  const [section, setSection] = useState<Module>('containers')
  const [status, filter] = useState('')
  const [grid, setGrid] = useState(() => localStorage.getItem('cvu_docker_view_mode') !== 'list')
  const [creating, create] = useState(false)
  const [resourceFilter, setResourceFilter] = useState('')
  const { menu, query } = useDockerControls()
  const drawer = useRef<HTMLDialogElement>(null)
  const hostPicker = useRef<HTMLDetailsElement>(null)
  const root = useRef<HTMLElement>(null)
  const registry = section === 'registries'
  const settings = section === 'settings'
  const active = servers.find((host) => host.id === serverId)
  const hosts = servers.filter((host) => !serverId || host.id === serverId)
  const agents = hosts.filter((host) => host.mode === 'agent')
  const { records, loading, reload } = useDocker(agents, true)
  const directories = useRemote<Registry[]>(
    user.includeFutureHosts || user.hostCount || user.role === 'Owner' ? '/registries' : null,
    useRevision(),
  )
  const available = agents.flatMap(
    (host) => records.find((record) => record.serverId === host.id)?.data ?? [],
  )
  const items = resourceOrder(available.flatMap((data) => data.containers), !!serverId)
  const detail = inspect ? items.find((item) => identity(item) === inspect) : undefined
  const tabs: [Module, string, string, number | null][] = [
    ['containers', active ? '容器' : '全集群容器', 'deployed_code', items.length],
    ['images', active ? '本地镜像' : '全集群镜像', 'layers', available.flatMap((data) => data.images).length],
    [
      'networks',
      active ? '本地网络' : '全集群网络',
      'lan',
      available.flatMap((data) => data.networks).length,
    ],
    [
      'volumes',
      active ? '本地存储卷' : '全集群存储卷',
      'storage',
      available.flatMap((data) => data.volumes).length,
    ],
    ['registries', '仓库地址簿', 'inventory_2', directories.data?.length ?? null],
    [
      'settings',
      active ? '本机 Docker 设置' : '全集群 Docker 状态',
      'settings',
      active ? null : servers.length,
    ],
  ]
  const category = detail ? '' : tabs.find((tab) => tab[0] === section)![1]
  const options: FilterOption[] = [['', '全部', items.length]]
  for (const [key, meta] of Object.entries(statuses))
    options.push([key, meta.label, items.filter((item) => statusOf(item) === key).length, meta.tone])
  const filterLabel =
    section === 'containers' && status ? (options.find((option) => option[0] === status)?.[1] ?? '') : ''
  const online = agents.filter((host) => host.status === 'online')
  const offline = agents.filter((host) => host.status !== 'online')
  const searching = section === 'containers' && !!query.trim()
  const pull = section === 'images' && can(user, 'docker:pull')
  const creatable = section === 'containers' || section === 'networks' || section === 'volumes'
  const primary =
    creatable && can(user, 'docker:all') && online.length
      ? section === 'containers'
        ? '创建容器'
        : section === 'networks'
          ? '新建网络'
          : '新建存储卷'
      : ''
  const add = registry && user.role === 'Owner'
  useLayoutEffect(() => () => controls(useDockerControls.getInitialState()), [])
  useLayoutEffect(() => {
    controls({ category, filter: filterLabel })
  }, [category, filterLabel])
  useLayoutEffect(() => {
    const node = drawer.current
    if (!node || !menu) return
    node.showModal()
    node.querySelector('.m-menu-body')?.scrollTo(0, 0)
    const picker = hostPicker.current
    if (picker?.open) {
      picker.querySelector('summary')?.focus({ preventScroll: true })
      picker.querySelector('.dk-host-strip')?.scrollTo(0, 0)
      picker.querySelector('.dk-host-pill.active')?.scrollIntoView({ block: 'nearest' })
    }
    return () => {
      node.close()
      if (hostPicker.current) hostPicker.current.open = false
    }
  }, [menu])
  useLayoutEffect(() => {
    if (!inspect) return
    return useDockerControls.subscribe((next, previous) => {
      if (next.query !== previous.query) open('')
    })
  }, [inspect])
  useLayoutEffect(() => {
    root.current?.closest('.m-scroller')?.scrollTo(0, 0)
  }, [section, query, status, serverId, detail?.id, grid])
  function resetResources() {
    clearQuery()
    setResourceFilter('')
  }
  function saved() {
    create(false)
    resetResources()
    if (section === 'containers') filter('')
    reload()
  }
  function scope(id: string) {
    if (section !== 'containers') resetResources()
    select(id)
    open('')
    closeMenu()
  }
  const offlineNotice = !registry && !detail && !settings && !!offline.length && (
    <details className="docker-unavailable">
      <summary>{offline.length} 台探针暂未上线</summary>
      {offline.map((host) => (
        <p key={host.id}>{host.name}</p>
      ))}
    </details>
  )
  return (
    <section ref={root} className="m-docker">
      <dialog
        ref={drawer}
        className="m-menu-layer"
        aria-label="Docker 管理"
        onCancel={closeMenu}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeMenu()
        }}
      >
        <section className="m-menu-panel">
          <header className="m-menu-head">
            <h2>Docker 管理</h2>
            <button className="m-menu-close" aria-label="关闭菜单" onClick={closeMenu}>
              <Icon name="close" />
            </button>
          </header>
          <div className="m-menu-body">
            {active ? (
              <details ref={hostPicker} className="m-menu-hosts">
                <summary>
                  切换主机<span className="dk-host-name">{active.name}</span>
                  <Icon name="expand_more" />
                </summary>
                <div className="dk-host-strip">
                  {servers.map((host) => (
                    <button
                      key={host.id}
                      className={`dk-host-pill${host.id === serverId ? ' active' : ''}`}
                      aria-pressed={host.id === serverId}
                      onClick={() => scope(host.id)}
                    >
                      <span className={`dk-host-pill-dot dk-filter-dot is-${serverStatus[host.status][1]}`} />
                      <span className="dk-host-name">{host.name}</span>
                      {(host.id === serverId || host.containerCount != null) && (
                        <span className="dk-subtab-cnt">
                          {host.id === serverId ? items.length : host.containerCount}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </details>
            ) : (
              <div className="m-menu-summary">全局集群 · {servers.length} 台主机</div>
            )}
            {(pull || add || (primary && section !== 'containers')) && (
              <Button
                variant="primary"
                icon={pull ? 'download' : 'add'}
                disabled={!!pull && !online.length}
                onClick={() => {
                  closeMenu()
                  create(true)
                }}
              >
                {pull ? '拉取镜像' : primary || '添加仓库'}
              </Button>
            )}
            <h3>资源分类</h3>
            <div className="dk-subtabs" role="group" aria-label="Docker 功能模块">
              {tabs.map(([key, label, icon, count]) => (
                <button
                  key={key}
                  className={`dk-subtab${section === key ? ' active' : ''}`}
                  aria-pressed={section === key}
                  onClick={() => {
                    if (key !== section) resetResources()
                    setSection(key)
                    open('')
                    closeMenu()
                  }}
                >
                  <Icon name={icon} />
                  <span>{label}</span>
                  {count != null && <span className="dk-subtab-cnt">{count}</span>}
                </button>
              ))}
            </div>
            {section === 'containers' && (
              <div className="dk-toolbar">
                <h3>容器状态</h3>
                <Filters
                  options={options}
                  value={status}
                  change={(key) => {
                    filter(key)
                    closeMenu()
                  }}
                />
                <h3>容器视图</h3>
                <div className="dk-toolbar-right">
                  <div className="dk-view-switch" role="group" aria-label="视图切换">
                    {[true, false].map((value) => (
                      <button
                        key={String(value)}
                        aria-pressed={grid === value}
                        className={`dk-view-btn${grid === value ? ' active' : ''}`}
                        onClick={() => {
                          setGrid(value)
                          localStorage.setItem('cvu_docker_view_mode', value ? 'grid' : 'list')
                          closeMenu()
                        }}
                      >
                        <Icon name={value ? 'grid_view' : 'view_list'} />
                        {value ? '网格' : '列表'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {searching && offlineNotice}
          </div>
        </section>
      </dialog>
      {!registry && !detail && (
        <div className="dk-scope-bar" role="group" aria-label="Docker 管理视角">
          <button
            aria-pressed={!serverId}
            className={`dk-scope-btn${!serverId ? ' active' : ''}`}
            onClick={() => scope('')}
          >
            <Icon name="hub" />
            <span>全局集群 ({servers.length}台)</span>
          </button>
          <button
            aria-pressed={!!serverId}
            className={`dk-scope-btn${serverId ? ' active' : ''}`}
            disabled={!servers.length}
            onClick={() => {
              if (!active) return scope(servers[0].id)
              if (hostPicker.current) hostPicker.current.open = true
              controls({ menu: true })
            }}
          >
            <Icon name="dns" />
            <span>{active ? `单机 · ${active.name}` : '按单机管理'}</span>
            {active && <Icon name="expand_more" />}
          </button>
        </div>
      )}
      {!registry && !detail && (
        <>
          {!readHosts && <p className="notice">浏览主机上的 Docker 资源需要查看主机权限。</p>}
          <ErrorText text={serverError} />
          {loading && !available.length && <Loading label="正在读取 Docker 状态" />}
          {records
            .filter((entry) => entry.error)
            .map((entry) => (
              <ErrorText
                key={entry.serverId}
                text={`${hosts.find((host) => host.id === entry.serverId)?.name} · ${entry.error}`}
                retry={reload}
              />
            ))}
          {serverId && !active && <p className="notice">当前主机不可用，请切换到全局集群</p>}
          {active?.mode === 'ssh' && !settings && <p className="notice">纯 SSH 主机未安装探针</p>}
        </>
      )}
      {registry ? (
        <MobileRegistries result={directories} adding={creating} setAdding={create} />
      ) : !readHosts ? null : section === 'containers' ? (
        <Containers
          key={serverId}
          items={items}
          hosts={hosts}
          grid={grid}
          status={status}
          search={query}
          reload={reload}
          detail={detail}
          open={open}
          loading={loading}
        />
      ) : settings ? (
        <MobileSettings
          key={serverId}
          hosts={hosts}
          records={records}
          single={!!active}
          select={scope}
          reload={reload}
        />
      ) : (
        <MobileResources
          key={`${section}-${serverId}`}
          kind={section}
          filter={resourceFilter}
          setFilter={setResourceFilter}
          items={resourceOrder(available.flatMap((data) => data[section]), !!serverId)}
          hosts={hosts}
          reload={reload}
          loading={loading}
        />
      )}
      {!searching && offlineNotice}
      {primary && !detail && (
        <div className="m-fab-slot m-dk-fab">
          <md-fab variant="primary" aria-label={primary} onClick={() => create(true)}>
            <Icon name="add" slot="icon" />
          </md-fab>
        </div>
      )}
      {creating && creatable && !!primary && (
        <CreateResource hosts={online} kind={section} onClose={() => create(false)} saved={saved} />
      )}
      {creating && pull && <PullImage hosts={online} onClose={() => create(false)} saved={saved} />}
    </section>
  )
}
