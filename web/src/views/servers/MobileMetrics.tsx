import { MobileSpecs } from './MobileSpecs'
import type { Metrics, Server } from '../../api/types'
import { Copy } from '../../components/Common'
import { Monitor } from './Monitor'
import { Icon, IconButton } from '../../components/md'
import { Sampling, Status, Telemetry } from './Telemetry'
import './mobile-metrics.css'

export function MobileHostHeading({
  host,
  back,
  terminal,
}: {
  host: Server
  back: () => void
  terminal?: () => void
}) {
  const sshCommand = host.username ? `ssh ${host.username}@${host.ip} -p ${host.port}` : `${host.ip}:${host.port}`
  return <>
    <IconButton icon="arrow_back" label="返回列表" onClick={back} className="m-sd-back-btn" />
    <div className="m-sd-title-col">
      <div className="m-sd-title-row"><span className="m-sd-name">{host.name}</span><Status server={host} /></div>
      <span className="m-sd-addr mono">{host.username && `${host.username}@`}{host.ip}:{host.port} · {host.region || '未设置地区'}</span>
    </div>
    <div className="m-sd-top-acts">
      <Copy label={host.username ? '复制 SSH 命令' : '复制主机地址'} value={sshCommand} />
      {terminal && (
        <button type="button" className="m-sd-term-btn" aria-label="打开 Bash 终端" onClick={terminal}>
          <Icon name="terminal" />终端
        </button>
      )}
    </div>
  </>
}

export function MobileMetrics({ host, data }: { host: Server; data?: Metrics }) {
  return <section className="m-card m-sd-monitor-card">
    {host.mode === 'agent' && (data ? <Monitor key={host.id} mobile data={data} at={Date.parse(host.sampledAt ?? '')} /> : <>
      <div className="notice"><Icon name="cloud_off" /><Sampling server={host} /></div>
      <Telemetry server={host} />
    </>)}
    <MobileSpecs key={host.id} host={host} />
  </section>
}
