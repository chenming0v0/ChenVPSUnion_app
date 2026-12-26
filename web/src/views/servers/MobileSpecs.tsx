import { useState } from 'react'
import type { Server } from '../../api/types'
import { bytes, duration } from '../../components/format'
import { Icon } from '../../components/md'
import { live } from './Telemetry'
import './mobile-specs.css'

export function MobileSpecs({ host }: { host: Server }) {
  const [expanded, toggle] = useState(false)
  const data = live(host)
  const os = data?.os || host.osLabel || '未知系统'
  const cores = data?.cpuCores || host.cpuCores
  const details = {
    操作系统: os,
    内核版本: data?.kernel,
    处理器型号: data?.cpuModel || host.cpuModel,
    内存容量: bytes(data?.memTotal),
    服务商: host.provider,
    地区: host.region,
    运行时长: data && duration(data.uptime),
    到期日期: host.expireDate,
  }
  return <div className="sd-m-spec-box">
    <div className="sd-m-spec-brief">
      <span>{os}{cores ? ` · ${cores}核` : ''}</span>
      {data && <span className="mono">{Math.floor(data.uptime / 86400)}天 {Math.floor(data.uptime / 3600) % 24}小时</span>}
    </div>
    {expanded && <div className="sd-m-spec-grid">
      {Object.entries(details).map(([label, value]) => <div key={label} className="sd-spec-cell">
        <span className="sd-spec-k">{label}</span><span className="sd-spec-v">{value || '—'}</span>
      </div>)}
    </div>}
    <button type="button" className="sd-m-spec-toggle" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
      {expanded ? '收起硬件参数' : '展开全部硬件参数'}<Icon name={expanded ? 'expand_less' : 'expand_more'} />
    </button>
  </div>
}
