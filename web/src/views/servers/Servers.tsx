import { useState } from 'react'
import { useMobile } from '../../api/hooks'
import { can, canAddServer } from '../../api/permissions'
import type { Server } from '../../api/types'
import { Chip, Empty, ErrorText, Loading, PageTitle, Panel } from '../../components/Common'
import { percent, toggle } from '../../components/format'
import { Button, Icon, IconButton, Select } from '../../components/md'
import { loadServers, navigate, useApp, useProfile, useServers } from '../../stores/app'
import { openTab } from '../../stores/terminal'
import { MapCard } from './MapCard'
import { counts, regionName } from './regions'
import { ServerDetail } from './ServerDetail'
import { live, Sampling, serverStatus, Status, Telemetry, Traffic } from './Telemetry'
import './servers.css'

function HostCard({
  host,
  compact,
  expanded,
  toggleDetails,
}: {
  host: Server
  compact: boolean
  expanded: boolean
  toggleDetails: () => void
}) {
  const metrics = live(host)
  const detailed = !compact || expanded
  const shell = can(useProfile().user, 'bash:exec') && !!host.username
  return (
    <article className={`card host-card ${detailed ? 'full' : 'compact'}`} data-testid="host-card">
      <div className="inline host-heading">
        <button
          type="button"
          className="inline grow host-open"
          aria-label={`查看主机 ${host.name}`}
          onClick={() => navigate('servers', { serverId: host.id })}
        >
          {detailed ? (
            <span className="host-icon">
              <Icon name="dns" />
            </span>
          ) : (
            <span className={`dot ${host.status}`} />
          )}
          <span className="grow ellipsis">
            <strong>{host.name}</strong>
            {detailed && <small className="mono ellipsis">{host.ip}</small>}
          </span>
          <Status server={host} />
        </button>
        {shell && <IconButton label={`连接 ${host.name} Bash`} icon="terminal" onClick={() => openTab(host)} />}
        {compact && (
          <IconButton
            label={expanded ? '收起详细数据' : '展开详细数据'}
            icon={expanded ? 'expand_less' : 'expand_more'}
            aria-expanded={expanded}
            onClick={toggleDetails}
          />
        )}
      </div>
      {detailed ? (
        <Telemetry server={host} />
      ) : (
        <div className="compact-stats mono">
          <span>
            CPU <b>{percent(metrics?.cpu)}</b>
          </span>
          <span>
            内存 <b>{percent(metrics?.mem)}</b>
          </span>
          <span>
            硬盘 <b>{percent(metrics?.disks?.[0]?.pct)}</b>
          </span>
        </div>
      )}
      <div className="spread">
        <Traffic server={host} />
        {(!metrics || detailed) && <Sampling server={host} />}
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
  closeFilter,
  refresh,
}: {
  addServer: () => void
  filtering: boolean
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
  const [status, selectStatus] = useState('')
  const [compact, setCompact] = useState(() => localStorage.getItem('hostDensity') !== 'full')
  const [expanded, expand] = useState<string[]>([])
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
  const { total, online, ssh } = counts(hosts)
  const filtered = hosts.filter(
    (host) => (!region || regionName(host) === region) && (!status || host.status === status),
  )
  const monitored = filtered.filter((host) => host.mode === 'agent')
  const direct = filtered.filter((host) => host.mode === 'ssh')
  function reset() {
    selectRegion('')
    selectStatus('')
  }
  function density(value: boolean) {
    setCompact(value)
    expand([])
    localStorage.setItem('hostDensity', value ? 'compact' : 'full')
  }
  const statusPicker = (
    <div className="pills">
      <Chip active={!status} onClick={() => selectStatus('')}>
        全部 {hosts.length}
      </Chip>
      {Object.entries(serverStatus).map(([key, [label]]) => {
        const count = hosts.filter((host) => host.status === key).length
        return count || status === key ? (
          <Chip key={key} active={status === key} onClick={() => selectStatus(key)}>
            <span className={`dot ${key}`} />
            {label} {count}
          </Chip>
        ) : null
      })}
    </div>
  )
  return (
    <section className="page servers-page">
      {mobile ? (
        <div className="mobile-host-tools spread">
          <div className="inline">
            <span>
              探针在线{' '}
              <b>
                {online}/{total}
              </b>
              {ssh > 0 && ` · 纯 SSH ${ssh}`}
            </span>
            <IconButton
              icon={compact ? 'view_agenda' : 'view_stream'}
              label={compact ? '切换详细视图' : '切换紧凑视图'}
              onClick={() => density(!compact)}
            />
          </div>
          {admin && (
            <Button icon="add" onClick={addServer}>
              接入主机
            </Button>
          )}
        </div>
      ) : (
        <>
          <PageTitle title="服务器集群">
            <Button icon="refresh" onClick={refresh}>
              刷新探针
            </Button>
            {admin && (
              <Button variant="primary" icon="add" onClick={addServer}>
                接入主机
              </Button>
            )}
          </PageTitle>
          <MapCard hosts={hosts} region={region} onSelect={selectRegion} />
          {hosts.length > 0 && statusPicker}
        </>
      )}
      {mobile && (status || region) && (
        <div className="spread">
          <span className="muted">
            {region} {status && serverStatus[status as Server['status']][0]} · {filtered.length} 台
          </span>
          <Button variant="text" onClick={reset}>
            重置筛选
          </Button>
        </div>
      )}
      {mobile && filtering && (
        <Panel title="主机筛选" kind="sheet" onClose={closeFilter}>
          <div className="panel-body stack">
            <h3>主机状态</h3>
            {statusPicker}
            <Select label="国家或地区" value={region} onValue={selectRegion}>
              <option value="">全部地区</option>
              {[...new Set(hosts.map(regionName))].map((name) => (
                <option key={name}>{name}</option>
              ))}
            </Select>
            <h3>主机视图</h3>
            <div className="pills">
              <Chip active={compact} onClick={() => density(true)}>
                紧凑
              </Chip>
              <Chip active={!compact} onClick={() => density(false)}>
                详细
              </Chip>
            </div>
          </div>
          <footer className="actions">
            <Button variant="text" onClick={reset}>
              重置筛选
            </Button>
            <Button variant="primary" onClick={closeFilter}>
              查看 {filtered.length} 台
            </Button>
          </footer>
        </Panel>
      )}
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
          {!mobile && <h3>探针主机 · {monitored.length}</h3>}
          <div className="card-grid host-grid">
            {monitored.map((host) => (
              <HostCard
                key={host.id}
                host={host}
                compact={mobile && compact}
                expanded={expanded.includes(host.id)}
                toggleDetails={() => expand(toggle(expanded, host.id))}
              />
            ))}
          </div>
        </>
      )}
      {!!direct.length && (
        <>
          <h3>纯 SSH · {direct.length}</h3>
          {direct.map((host) => (
            <SshRow key={host.id} host={host} />
          ))}
        </>
      )}
    </section>
  )
}
