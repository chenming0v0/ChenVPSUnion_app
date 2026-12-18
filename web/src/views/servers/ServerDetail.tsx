import { useState } from 'react'
import { segment, send } from '../../api/client'
import { useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { DockerInfo, Server } from '../../api/types'
import { AsyncState, Confirm, Copy, Empty, PageTitle } from '../../components/Common'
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
      {host.status !== 'online' ? <p className="muted">探针上线后可查看容器</p> : <AsyncState value={result} />}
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
      <PageTitle title={host.name} back={back} subtitle={`${host.ip} · ${host.region || '未设置地区'}`}>
        <Status server={host} />
        {hasSsh(host) && can(user, 'bash:exec') && (
          <Button variant="primary" icon="terminal" onClick={() => openTab(host)}>
            Bash 终端
          </Button>
        )}
        {can(user, 'server:all') && <IconButton label="移除主机" icon="delete" onClick={() => show(true)} />}
      </PageTitle>
      <div className="card-grid">
        {host.mode === 'agent' && (
          <section className="card stack">
            <div className="spread">
              <h3>实时监控</h3>
              <Sampling server={host} />
            </div>
            <Telemetry server={host} />
            <Traffic server={host} />
            {can(user, 'server:all') && (
              <Button variant="outline" icon="key" onClick={() => rotate(true)}>
                重新生成安装命令
              </Button>
            )}
          </section>
        )}
        <section className="card stack">
          <div className="spread">
            <h3>主机信息</h3>
            <Copy label="复制主机地址" value={host.ip} />
          </div>
          <dl className="info">
            <dt>地址</dt>
            <dd className="mono">{host.ip}</dd>
            {hasSsh(host) && (
              <>
                <dt>SSH</dt>
                <dd className="mono">
                  {host.username} · {host.port}
                </dd>
              </>
            )}
            {host.provider && (
              <>
                <dt>服务商</dt>
                <dd>{host.provider}</dd>
              </>
            )}
            {host.expireDate && (
              <>
                <dt>到期日期</dt>
                <dd>{host.expireDate}</dd>
              </>
            )}
            {metrics && (
              <>
                <dt>操作系统</dt>
                <dd>{metrics.os}</dd>
                <dt>内核</dt>
                <dd>{metrics.kernel}</dd>
                <dt>处理器</dt>
                <dd>
                  {metrics.cpuModel} · {metrics.cpuCores} 核
                </dd>
                <dt>物理内存</dt>
                <dd>{bytes(metrics.memTotal)}</dd>
                <dt>运行时间</dt>
                <dd>{duration(metrics.uptime)}</dd>
              </>
            )}
          </dl>
        </section>
      </div>
      {can(user, 'notes:read') && <Notes serverId={host.id} noteId={noteId} />}
      {host.mode === 'agent' && can(user, 'docker:read') && <HostContainers host={host} />}
      {can(user, 'audit:read') && <Audit serverId={host.id} />}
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
