import { useState } from 'react'
import { segment, send } from '../../api/client'
import { useAction, useMobile } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { Server } from '../../api/types'
import { Confirm, Copy } from '../../components/Common'
import { bytes, duration } from '../../components/format'
import { Button, Icon, IconButton } from '../../components/md'
import { loadServers, navigate, notify, useApp, useProfile } from '../../stores/app'
import { hasSsh, openTab } from '../../stores/terminal'
import { Audit } from '../account/Audit'
import { Notes } from '../notes/Notes'
import { countryName } from './regions'
import { live, Sampling, serverStatus, Status } from './Telemetry'
import { MobileHostHeading, MobileMetrics } from './MobileMetrics'
import { DesktopMetrics } from './DesktopMetrics'
import { Installation } from './ServerForm'
import { HostContainers } from './HostContainers'

function ProbeCheck({ mobile, host }: { mobile: boolean; host: Server }) {
  const action = useAction()
  async function check() {
    await loadServers()
    const { serverError, servers } = useApp.getState()
    const current = servers.find(item => item.id === host.id)
    if (serverError) notify(serverError)
    else if (current?.status === 'pending') notify('尚未收到有效采样，请检查探针安装和网络连接')
    else if (current) notify(`${current.name} · ${serverStatus[current.status][0]}`)
  }
  const button = (
    <button type="button" className={mobile ? 'm-sd-mini-btn' : 'm3-tool-btn tonal'}
      disabled={action.busy} onClick={() => void action.run(check)}>
      <Icon name="sensors" />{action.busy ? '检测中…' : '检测连接'}
    </button>
  )
  return mobile ? <div className="m-sd-probe-bar"><span>节点尚未收到探针采样</span>{button}</div> : button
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
  const terminal = hasSsh(host) && can(user, 'bash:exec') ? () => openTab(host) : undefined
  const back = () => navigate('servers')
  async function remove() {
    await send(`/servers/${segment(host.id)}`, {}, 'DELETE')
    back()
    await loadServers()

    notify(`已移除 ${host.name}`)
  }
  return (
    <section className="page server-details">
      <div className={mobile ? 'm-sd-topbar' : 'spread'}>
        {mobile ? (
          <MobileHostHeading host={host} back={back} terminal={terminal} />
        ) : (
          <div className="inline grow sd-heading">
            <IconButton icon="arrow_back" label="返回" onClick={back} />
            <div className="grow">
              <div className="pills">
                <h2 className="ellipsis">{host.name}</h2>
                <Status server={host} detail />
                {host.region && <span className="status-pill neutral" title={host.region}>{countryName(host)}</span>}
              </div>
              <div className="inline">
                <span className="sd-address mono">
                  <span className="ellipsis">{host.username ? `ssh ${host.username}@${host.ip} -p ${host.port}` : `${host.ip}:${host.port}`}</span>
                  <Copy label="复制主机地址" value={host.ip} />
                </span>
                <small className="subtle ellipsis">{host.provider || host.region || '未设置地区'}</small>
              </div>
            </div>
          </div>
        )}
        {!mobile && (
          <div className="row">
            {host.status === 'pending' && <ProbeCheck host={host} mobile={false} />}
            {host.username && <Copy label="复制 SSH" value={`ssh ${host.username}@${host.ip} -p ${host.port}`} />}
            {terminal && <Button variant="primary" icon="terminal" onClick={terminal}>打开终端</Button>}
          </div>
        )}
      </div>
      {mobile && host.status === 'pending' && <ProbeCheck host={host} mobile />}
      <div className="detail-grid">
        <div className="stack">
          {mobile ? (
            <MobileMetrics key={host.id} host={host} data={metrics} />
          ) : (
            <DesktopMetrics key={host.id} host={host} />
          )}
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
          {mobile && host.mode === 'agent' && can(user, 'docker:read') && <HostContainers host={host} mobile />}
          {can(user, 'audit:read') && (
            <div className={mobile ? 'm-card' : 'surface-card'}>
              <Audit key={mobile ? undefined : host.id} serverId={host.id} />
            </div>
          )}
        </div>
      </div>
      <div className="row">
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
