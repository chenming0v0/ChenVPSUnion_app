import { useState } from 'react'
import { can } from '../../api/permissions'
import { Field, Icon, Select } from '../../components/md'
import { useProfile } from '../../stores/app'

const regions = [
  ['日本 · 东京', '35.6762', '139.6503'],
  ['中国香港', '22.3193', '114.1694'],
  ['新加坡', '1.3521', '103.8198'],
  ['美国 · 洛杉矶', '34.0522', '-118.2437'],
  ['德国 · 纽伦堡', '49.4521', '11.0767'],
  ['英国 · 伦敦', '51.5072', '-0.1276'],
  ['中国 · 内网 / 广州', '23.1291', '113.2644'],
]
const systems = ['Ubuntu 24.04 LTS', 'Ubuntu 22.04 LTS', 'Debian 12 Bookworm', 'Rocky Linux 9', 'Alpine Linux 3.20', 'Arch Linux']

export function ServerExtras({ agent }: { agent: boolean }) {
  const { user } = useProfile()
  const [location, setLocation] = useState({ region: '', lat: '', lng: '' })
  function choose(region: string) {
    const preset = regions.find(([label]) => label === region)
    setLocation({ region, lat: preset?.[1] ?? '', lng: preset?.[2] ?? '' })
  }
  return (
    <details className="cf-collapsible">
      <summary className="cf-collapsible-summary">
        <Icon name="tune" />3. 选填：地区、硬件规格与到期时间（留空则不写入默认值，探针接入后可自动采集硬件）
      </summary>
      <div className="cf-collapsible-body">
        <section className="cf-section">
          <div className="cf-section-head"><Icon name="public" />地区与标签（选填）</div>
          <Field name="region" label="国家或地区" list="host-regions" placeholder="选择地区或手动输入"
            value={location.region} onValue={choose} />
          <datalist id="host-regions">
            {regions.map(([name]) => <option key={name} value={name} />)}
          </datalist>
          <div className="cf-grid-2">
            <Field name="provider" label="服务商 / 机型" placeholder="例如：IIJ" />
            <Field name="tag" label="分组短标签" placeholder="例如：东京" maxLength={32} />
            <Field name="lat" label="纬度" type="number" step="any" min={-90} max={90}
              value={location.lat} onValue={(lat) => setLocation({ ...location, lat })} />
            <Field name="lng" label="经度" type="number" step="any" min={-180} max={180}
              value={location.lng} onValue={(lng) => setLocation({ ...location, lng })} />
          </div>
        </section>
        <fieldset className="cf-section" hidden={!agent} disabled={!agent}>
          <div className="cf-section-head"><Icon name="memory" />系统与硬件规格（选填 · 建议由探针自动采集）</div>
          <Select name="osLabel" label="操作系统发行版">
            <option value="">自动采集 / 未知</option>
            {systems.map((label) => <option key={label}>{label}</option>)}
          </Select>
          <div className="cf-grid-2">
            <Field name="cpuCores" label="CPU 核心数" type="number" min={1} max={65535} placeholder="例如：4" />
            <Field name="memTotal" label="内存容量" maxLength={32} placeholder="例如：8GB" />
            <Field name="diskTotal" label="磁盘总容量" maxLength={32} placeholder="例如：80GB" />
            <Field name="cpuModel" label="CPU 型号" maxLength={128} placeholder="例如：AMD EPYC 7763" />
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
