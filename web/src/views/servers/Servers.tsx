import { useState } from 'react'
import { useMobile } from '../../api/hooks'
import { can, canAddServer } from '../../api/permissions'
import type { Server } from '../../api/types'
import { Empty, ErrorText, Loading, PageTitle } from '../../components/Common'
import { MobileServers } from './MobileServers'
import { Button, Icon, IconButton } from '../../components/md'
import { loadServers, navigate, useApp, useProfile, useServers } from '../../stores/app'
import { openTab } from '../../stores/terminal'
import { MapCard } from './MapCard'
import { regionName } from './regions'
import { ServerDetail } from './ServerDetail'
import { Sampling, Status, Telemetry } from './Telemetry'
import { bytes } from '../../components/format'
import './servers.css'
import './overview.css'

function HostCard({ host }: { host: Server }) {
  const shell = can(useProfile().user, 'bash:exec') && !!host.username
  const metrics = host.metrics
  const speed = (value?: number) => (value == null ? '—' : `${bytes(value).replace('iB', 'B')}/s`)
  return (
    <article
      className={`surface-card clickable host-card ${metrics ? '' : 'is-offline'}`}
      data-testid="host-card"
    >
      <md-elevation />
      <button
        className="server-head host-open"
        aria-label={`查看主机 ${host.name}`}
        onClick={() => navigate('servers', { serverId: host.id })}
      >
        <span className="os-tile">
          <Icon name="dns" />
          <span className={`os-dot dot ${host.status}`} />
        </span>
        <span className="server-head-main">
          <span className="server-title-row">
            <span className="server-name-text" title={host.name}>
              {host.name}
            </span>
            <Status server={host} />
          </span>
          <span className="server-sub-text mono">
            {host.ip}:{host.port} · {regionName(host)}
          </span>
        </span>
      </button>
      <Telemetry server={host} />
      <div className="card-foot">
        <span className="inline">
          {host.containerCount != null && (
            <span>
              <Icon name="deployed_code" />
              {host.runningCount}/{host.containerCount}
            </span>
          )}
          {host.noteCount != null && (
            <span>
              <Icon name="description" />
              {host.noteCount} 备忘
            </span>
          )}
        </span>
        {metrics ? (
          <span className="card-net-inline mono">
            <span>↑ {speed(metrics.netUp)}</span>
            <span>↓ {speed(metrics.netDown)}</span>
          </span>
        ) : (
          <Sampling server={host} />
        )}
        {shell && (
          <IconButton
            className="host-quick"
            label={`连接 ${host.name} Bash`}
            icon="terminal"
            onClick={() => openTab(host)}
          />
        )}
      </div>
    </article>
  )
}
function SshRow({ host }: { host: Server }) {
  const { user } = useProfile()
  const shell = can(user, 'bash:exec')
  return (
    <div className="ssh-row inline">
      <button
        className="inline grow"
        onClick={() => (shell ? openTab(host) : navigate('servers', { serverId: host.id }))}
      >
        <span className="host-icon">
          <Icon name="terminal" />
        </span>
        <span className="grow ellipsis">
          <strong>{host.name}</strong>
          <span className="mono ellipsis">
            {host.username}@{host.ip}:{host.port}
          </span>
        </span>
        <Icon name={shell ? 'arrow_forward' : 'lock'} />
      </button>
      {shell && (
        <IconButton
          label={`主机详情 ${host.name}`}
          icon="info"
          onClick={() => navigate('servers', { serverId: host.id })}
        />
      )}
    </div>
  )
}

export function Servers({
  addServer,
  filtering,
  hostFilter,
  setHostFilter,
  query,
  clearQuery,
  closeFilter,
  refresh,
}: {
  addServer: () => void
  filtering: boolean
  hostFilter: Server['status'] | ''
  setHostFilter: (value: Server['status'] | '') => void
  query: string
  clearQuery: () => void
  closeFilter: () => void
  refresh: () => void
}) {
  const hosts = useServers()
  const { user } = useProfile()
  const mobile = useMobile()
  const target = useApp((state) => state.target)
  const loading = useApp((state) => state.serverLoading)
  const error = useApp((state) => state.serverError)
  const [region, selectRegion] = useState('')
  const [status, selectStatus] = useState<Server['status'] | ''>('')
  const targetHost = hosts.find((host) => host.id === target.serverId)
  const admin = canAddServer(user)
  if (loading) return <Loading label="正在获取主机" />
  if (error) return <ErrorText text={error} retry={() => void loadServers()} />
  if (targetHost) return <ServerDetail key={targetHost.id} host={targetHost} noteId={target.noteId} />
  if (target.serverId)
    return (
      <Empty title="该主机已移除或权限已变更">
        <Button onClick={() => navigate('servers')}>返回列表</Button>
      </Empty>
    )
  if (mobile)
    return (
      <MobileServers
        addServer={addServer}
        query={query.trim()}
        clearQuery={clearQuery}
        filtering={filtering}
        closeFilter={closeFilter}
        status={hostFilter}
        selectStatus={setHostFilter}
      />
    )
  const filtered = hosts.filter(
    (host) => (!region || regionName(host) === region) && (!status || host.status === status),
  )
  const monitored = filtered.filter((host) => host.mode === 'agent')
  const direct = filtered.filter((host) => host.mode === 'ssh')
  function reset() {
    selectRegion('')
    selectStatus('')
  }
  return (
    <section className="page servers-page">
      <PageTitle title="服务器集群">
        <Button icon="sync" onClick={refresh}>
          刷新探针
        </Button>
        {admin && (
          <Button variant="primary" icon="add" onClick={addServer}>
            接入主机
          </Button>
        )}
      </PageTitle>
      <MapCard
        hosts={hosts}
        region={region}
        onSelect={selectRegion}
        status={status}
        selectStatus={selectStatus}
      />
      {!filtered.length && (
        <Empty title={hosts.length ? '没有符合条件的主机' : '暂无主机'} icon="dns">
          {hosts.length ? (
            <Button onClick={reset}>显示全部主机</Button>
          ) : (
            admin && <p className="muted">接入探针采集指标，或使用纯 SSH 连接终端。</p>
          )}
        </Empty>
      )}
      {!!monitored.length && (
        <>
          <div className="server-grid">
            {monitored.map((host) => (
              <HostCard key={host.id} host={host} />
            ))}
          </div>
        </>
      )}
      {!!direct.length && (
        <>
          <div className="ssh-only-section-head">
            <Icon name="terminal" />纯 SSH 节点（未安装 Agent 探针 · 点击直连 Bash）
            <span className="status-pill neutral">{direct.length} 台</span>
          </div>
          {direct.map((host) => (
            <SshRow key={host.id} host={host} />
          ))}
        </>
      )}
    </section>
  )
}
