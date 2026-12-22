import { useState } from 'react'
import { segment, send } from '../../api/client'
import { useMobile, useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { DockerInfo, Server } from '../../api/types'
import { AsyncState, Confirm, Copy, Empty } from '../../components/Common'
import { bytes, duration } from '../../components/format'
import { Button, Icon, IconButton } from '../../components/md'
import { loadServers, navigate, notify, useProfile, useRevision } from '../../stores/app'
import { hasSsh, openTab } from '../../stores/terminal'
import { Audit } from '../account/Audit'
import { Notes } from '../notes/Notes'
import { live, Sampling, Status, Telemetry, Traffic } from './Telemetry'
import { Installation } from './ServerForm'

function HostContainers({ host }: { host: Server }) {
  const result = useRemote<DockerInfo>(
    host.status === 'online' ? `/docker/${segment(host.id)}` : null,
    useRevision(),
  )
  return (
    <section className="card stack">
      <div className="spread">
        <h3>Docker 容器</h3>
        <Button variant="text" onClick={() => navigate('docker', { serverId: host.id })}>
          查看全部
        </Button>
      </div>
      {host.status !== 'online' ? (
        <p className="muted">探针上线后可查看容器</p>
      ) : (
        <AsyncState value={result} />
      )}
      {result.data && !result.data.containers?.length && <Empty title="暂无容器" icon="deployed_code" />}
      {result.data?.containers?.map((container) => (
        <button
          key={container.id}
          className="list-action"
          onClick={() => navigate('docker', { serverId: host.id, containerId: container.id })}
        >
          <Icon name="deployed_code" />
          <span className="grow break">{container.name}</span>
          <code>{container.status}</code>
          <Icon name="chevron_right" />
        </button>
      ))}
    </section>
  )
}
export function ServerDetail({ host, noteId }: { host: Server; noteId?: string }) {
  const { user } = useProfile()
  const [confirm, show] = useState(false)
  const [rotating, rotate] = useState(false)
  const [command, setCommand] = useState('')
  async function renew() {
    const result = await send<{ installCommand: string }>(`/servers/${segment(host.id)}/enrollment`)
    rotate(false)
    setCommand(result.installCommand)
    void loadServers()
  }
  const mobile = useMobile()
  const metrics = live(host)
  const back = () => navigate('servers')
  async function remove() {
    await send(`/servers/${segment(host.id)}`, {}, 'DELETE')
    back()
    await loadServers()

    notify(`已移除 ${host.name}`)
  }
  return (
    <section className="page server-details">
      <div className="spread">
        {mobile ? (
          <Button variant="text" icon="arrow_back" onClick={back}>
            返回列表
          </Button>
        ) : (
          <div className="inline grow">
            <IconButton icon="arrow_back" label="返回" onClick={back} />
            <div className="grow">
              <div className="pills">
                <h2 className="ellipsis">{host.name}</h2>
                <Status server={host} />
              </div>
              <p className="mono muted">
                {host.username && `ssh ${host.username}@`}
                {host.ip} -p {host.port} · {host.region || '未设置地区'}
              </p>
            </div>
          </div>
        )}
        <div className="row">
          {!mobile && <Copy label="复制主机地址" value={host.ip} />}
          {hasSsh(host) && can(user, 'bash:exec') && (
            <Button
              variant={mobile ? 'tonal' : 'primary'}
              icon={mobile ? undefined : 'terminal'}
              onClick={() => openTab(host)}
            >
              {mobile ? 'Bash' : '打开 Bash 终端'}
            </Button>
          )}
        </div>
      </div>
      <div className="detail-grid">
        <div className="stack">
          <section className={mobile ? 'm-card' : 'surface-card'}>
            {mobile ? (
              <>
                <div className="pills">
                  <h3>{host.name}</h3>
                  <Status server={host} />
                </div>
                <p className="mono muted">
                  {host.username && `${host.username}@`}
                  {host.ip} -p {host.port} · {host.region || '未设置地区'}
                </p>
              </>
            ) : (
              <h3>实时探针状态</h3>
            )}
            {host.mode === 'agent' && (
              <>
                {!metrics && (
                  <div className="notice">
                    <Icon name="cloud_off" />
                    <Sampling server={host} />
                  </div>
                )}
                <Telemetry server={host} />
              </>
            )}
            {mobile ? (
              <div className="mobile-spec">
                系统：{metrics?.os || '未知'} · 内核 {metrics?.kernel || '未知'}
                <br />
                配置：{metrics?.cpuModel || '未知'} · 到期 {host.expireDate || '未填写'}
                <br />
                网络：
                <Traffic server={host} />
              </div>
            ) : (
              <div className="spec-grid">
                {Object.entries({
                  系统及发行版: metrics?.os,
                  内核版本: metrics?.kernel,
                  处理器型号: metrics?.cpuModel,
                  '运行时长 / 到期': `${metrics ? duration(metrics.uptime) : '—'} / ${host.expireDate || '—'}`,
                  实时网络吞吐: <Traffic server={host} />,
                  地理位置: `${host.region || '未设置地区'} ${host.lat != null ? `(${host.lat}°, ${host.lng}°)` : ''}`,
                }).map(([name, value]) => (
                  <div key={name}>
                    <small>{name}</small>
                    <div>{value || '—'}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
          {(host.tag || host.osLabel || host.cpuCores || host.cpuModel || host.memTotal || host.diskTotal) && (
            <section className={mobile ? 'm-card' : 'surface-card'}>
              <h3>接入档案（手动填写）</h3>
              {host.tag && <p>分组：{host.tag}</p>}
              {host.osLabel && <p>系统：{host.osLabel}</p>}
              {(host.cpuModel || host.cpuCores) && <p>CPU：{host.cpuModel} {host.cpuCores && `${host.cpuCores} 核`}</p>}
              {host.memTotal && <p>内存：{host.memTotal}</p>}
              {host.diskTotal && <p>磁盘：{host.diskTotal}</p>}
            </section>
          )}
          {!mobile && host.mode === 'agent' && can(user, 'docker:read') && <HostContainers host={host} />}
        </div>
        <div className="stack">
          {can(user, 'notes:read') && (
            <div className={mobile ? 'm-card' : 'surface-card'}>
              <Notes serverId={host.id} noteId={noteId} />
            </div>
          )}
          {mobile && host.mode === 'agent' && can(user, 'docker:read') && <HostContainers host={host} />}
          {can(user, 'audit:read') && (
            <div className={mobile ? 'm-card' : 'surface-card'}>
              <Audit serverId={host.id} />
            </div>
          )}
        </div>
      </div>
      <div className="row">
        {mobile && <Copy label="复制主机地址" value={host.ip} />}
        {metrics && <Sampling server={host} />}
        {host.provider && <span>{host.provider}</span>}
        {metrics && (
          <span className="muted">
            {metrics.cpuCores} 核 · {bytes(metrics.memTotal)} · {duration(metrics.uptime)}
          </span>
        )}
        {can(user, 'server:all') && (
          <>
            {host.mode === 'agent' && (
              <Button variant="outline" icon="key" onClick={() => rotate(true)}>
                重新生成安装命令
              </Button>
            )}
            <IconButton label="移除主机" icon="delete" onClick={() => show(true)} />
          </>
        )}
      </div>
      {rotating && (
        <Confirm title="轮换探针注册凭据" confirm="确认轮换" onClose={() => rotate(false)} onConfirm={renew}>
          <p>{host.name} 的旧探针将立即断开，旧安装命令随即失效。请使用新命令重新接入探针。</p>
        </Confirm>
      )}
      {command && <Installation host={host} command={command} onClose={() => setCommand('')} />}
      {confirm && (
        <Confirm title="移除主机" onClose={() => show(false)} confirm="确认移除" onConfirm={remove}>
          <p>
            将从控制端移除 {host.name}（{host.ip}），成员与 Token 将失去对该主机的访问。
          </p>
        </Confirm>
      )}
    </section>
  )
}
