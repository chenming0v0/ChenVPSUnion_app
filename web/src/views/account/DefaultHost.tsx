import type { Server } from '../../api/types'
import { Icon } from '../../components/md'
import { openTab } from '../../stores/terminal'
import './host-settings.css'

interface HostProps {
  primary?: Server
  hosts: Server[]
  count: number
  search: string
  filter: (query: string) => void
  choose: (id: string) => void
  add?: () => void
  busy: boolean
}
export function DefaultHost({ primary, hosts, count, search, filter, choose, add, busy }: HostProps) {
  return <>
    <div className="m3-settings-section-head">
      <div className="m3-settings-section-heading">
        <h2 className="m3-settings-section-title">默认部署宿主机</h2>
        <div className="m3-settings-section-desc">在 Bash 终端点击 <code>+</code> 或按 <code>Ctrl+Shift+T</code> 时默认连接的控制端宿主机</div>
      </div>
      <div className="ai-gw-head-acts">
        {add && <button type="button" className="m3-tool-btn outlined" onClick={add}><Icon name="add" /><span>接入主机</span></button>}
        <button type="button" className="m3-tool-btn primary" disabled={!primary || busy} onClick={() => primary && openTab(primary)}>
          <Icon name="terminal" /><span>打开默认终端</span>
        </button>
      </div>
    </div>
    {primary && <div className="d-defhost-active-banner">
      <div className="d-defhost-active-main">
        <span className={`dot ${primary.status}`} />
        <div className="d-defhost-active-info"><div className="d-defhost-active-title-row">
          <span className="d-defhost-active-name">{primary.name}</span><span className="d-defhost-active-pill">当前默认</span>
          {primary.region && <span className="d-defhost-region-tag">{primary.region}</span>}
        </div><div className="d-defhost-active-endpoint mono">ssh {primary.username || 'root'}@{primary.ip}{primary.port !== 22 && ` -p ${primary.port}`}</div></div>
      </div>
      <span className="d-defhost-hint">选择下方主机后保存设置</span>
    </div>}
    <div className="d-defhost-toolbar">
      <div className="d-defhost-toolbar-label"><span>可选主机</span><span className="d-defhost-count mono">{count}</span></div>
      <div className="m3-settings-search"><Icon name="search" />
        <input type="text" aria-label="筛选默认宿主机" value={search} onChange={e => filter(e.target.value)} placeholder="筛选主机名、IP、地区（支持拼音）" autoComplete="off" />
      </div>
    </div>
    <div className="d-settings-host-list">{hosts.map(host => {
      const selected = primary?.id === host.id
      return <button type="button" key={host.id} aria-label={`设为默认 ${host.name}`} aria-pressed={selected} disabled={busy}
        className={`d-settings-host-card ${selected ? 'selected' : ''}`} onClick={() => choose(host.id)}>
        <div className="d-defhost-card-top"><span className={`dot ${host.status}`} /><span className="d-defhost-card-name">{host.name}</span><md-icon className="d-defhost-radio">{selected ? 'check_circle' : 'radio_button_unchecked'}</md-icon></div>
        <div className="d-defhost-card-bottom"><span className="d-defhost-card-addr mono">{host.username || 'root'}@{host.ip}:{host.port}</span>{host.region && <span className="d-defhost-card-region">{host.region}</span>}</div>
      </button>
    })}{!hosts.length && <p>{count ? '没有匹配该关键字的主机' : '暂无已配置 SSH 的主机'}</p>}</div>
  </>
}
