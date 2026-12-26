import type { Server } from '../../api/types'
import { duration } from '../../components/format'
import { Icon } from '../../components/md'
import { live, Sampling } from './Telemetry'
import { Monitor } from './Monitor'
import './desktop-metrics.css'

export function DesktopMetrics({ host }: { host: Server }) {
  const metrics = live(host)
  const at = Date.parse(host.sampledAt ?? '')
  const location = host.lat != null && host.lng != null ? ` (${host.lat}°, ${host.lng}°)` : ''
  return (
    <section className="surface-card sd-metrics">
      <div className="spread">
        <h3 className="inline"><Icon name="monitoring" />{host.mode === 'ssh' ? '主机信息' : '实时运行状态'}</h3>
        {host.mode === 'agent' && <Sampling server={host} />}
      </div>
      {metrics && <Monitor key={host.id} data={metrics} at={at} />}
      <div className="sd-spec-table">
        {Object.entries({
          操作系统: metrics?.os || host.osLabel,
          内核版本: metrics?.kernel,
          服务商: host.provider,
          处理器型号: metrics?.cpuModel || host.cpuModel,
          '运行时长 / 到期': `${metrics ? duration(metrics.uptime) : '—'} / ${host.expireDate || '—'}`,
          地区与坐标: `${host.region || '未设置地区'}${location}`,
        }).map(([name, value]) => (
          <div className="sd-spec-cell" key={name}>
            <div className="sd-spec-k">{name}</div>
            <div className={`sd-spec-v${name === '内核版本' ? ' mono' : ''}`}>{value || '—'}</div>
          </div>
        ))}
      </div>
    </section>
  )
}
