import { useState } from 'react'
import { regionPresets } from './regions'
import { can } from '../../api/permissions'
import { Field, Icon, Select } from '../../components/md'
import { useProfile } from '../../stores/app'

const systems = ['Ubuntu 24.04 LTS', 'Ubuntu 22.04 LTS', 'Debian 12 Bookworm', 'Rocky Linux 9', 'Alpine Linux 3.20', 'Arch Linux']

export function ServerExtras({ agent }: { agent: boolean }) {
  const { user } = useProfile()
  const [location, setLocation] = useState({ region: '', lat: '', lng: '' })
  function choose(region: string) {
    const preset = regionPresets.find(([label]) => label === region)
    setLocation({ region, lat: preset?.[1] ?? '', lng: preset?.[2] ?? '' })
  }
  return (
    <details className="cf-collapsible">
      <summary className="cf-collapsible-summary">
        <span className="m-extra-summary">更多选填信息<span>地区、规格与到期</span><Icon name="expand_more" /></span>
        <span className="cf-extra-summary">更多选填信息<span>地区、规格与到期</span><Icon name="expand_more" /></span>
      </summary>
      <div className="cf-collapsible-body">
        <section className="cf-section">
          <div className="cf-section-head"><Icon name="public" />地区与标签（选填）</div>
          <Field name="region" label="所在地区" list="host-regions"
            placeholder="未设置"
            value={location.region} onValue={choose} />
          <datalist id="host-regions">
            {regionPresets.map(([name]) => <option key={name} value={name} />)}
          </datalist>
          <div className="cf-grid-2">
            <Field name="provider" label="服务商" placeholder="如：搬瓦工" />
            <Field name="tag" label="分组标签" placeholder="如：东京" maxLength={32} />
            <Field name="lat" label="纬度" type="number" step="any" min={-90} max={90}
              value={location.lat} onValue={(lat) => setLocation({ ...location, lat })} />
            <Field name="lng" label="经度" type="number" step="any" min={-180} max={180}
              value={location.lng} onValue={(lng) => setLocation({ ...location, lng })} />
          </div>
        </section>
        <fieldset className="cf-section" hidden={!agent} disabled={!agent}>
          <div className="cf-section-head"><Icon name="memory" />系统与硬件规格（选填 · 建议由探针自动采集）</div>
          <Select name="osLabel" label="操作系统">
            <option value="">自动采集 / 未知</option>
            {systems.map((label) => <option key={label}>{label}</option>)}
          </Select>
          <div className="cf-grid-2">
            <Field name="cpuCores" label="核心数" type="number" min={1} max={65535} placeholder="如：4" />
            <Field name="memTotal" label="内存容量" maxLength={32} placeholder="如：8GB" />
            <Field name="diskTotal" label="磁盘容量" maxLength={32} placeholder="如：80GB" />
            <Field name="cpuModel" label="处理器型号" maxLength={128} placeholder="例如：AMD EPYC 7763" />
          </div>
        </fieldset>
        <section className="cf-section">
          <div className="cf-section-head"><Icon name="event_note" />到期时间与运维备注（选填）</div>
          <Field name="expireDate" label="到期日期 / 续费说明" placeholder="例如：2027-12-31 或 自购硬件" />
          {can(user, 'notes:all') && (
            <label className="field">
              <span>初始运维备忘（自动写入该主机备忘录）</span>
              <textarea name="initialNote" rows={2} placeholder="例如：面板入口、防火墙端口、探针部署说明..." />
            </label>
          )}
        </section>
      </div>
    </details>
  )
}
