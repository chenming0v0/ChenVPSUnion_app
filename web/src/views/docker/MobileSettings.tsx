import { useState } from 'react'
import { message, segment, send } from '../../api/client'
import { can } from '../../api/permissions'
import type { DockerSettings, Server } from '../../api/types'
import { Confirm, Panel } from '../../components/Common'
import { bytes, searchText, toggle } from '../../components/format'
import { Button, Icon } from '../../components/md'
import { notify, useApp, useProfile } from '../../stores/app'
import { serverStatus } from '../servers/Telemetry'
import type { HostDocker } from './data'
import { Mirrors } from './Mirrors'
import { useDockerControls } from './mobile-controls'
import { FieldRow, Filters, NoResults, Preview, ResourceCard } from './MobileParts'

function summary(settings: DockerSettings) {
  const draft = settings.draft?.length
  const urls = draft ? settings.draft : settings.registryMirrors
  if (!urls) return '加速源未读取'
  if (!urls.length) return '未配置加速源'
  return `${draft ? '草稿 · ' : ''}${urls[0].replace(/^https?:\/\//, '').replace(/\/$/, '')}${urls.length > 1 ? ` +${urls.length - 1}` : ''}`
}
export function Values({ settings }: { settings: DockerSettings }) {
  return (
    <div className="dk-mirror-values">
      <div>
        <span>主机当前配置</span>
        <span>
          {settings.registryMirrors?.join(' → ') ?? '未读取'}
          {settings.registryMirrors?.length === 0 && '未配置加速源'}
        </span>
      </div>
      {!!settings.draft?.length && (
        <div className="is-draft">
          <span>草稿 · 未应用</span>
          <span>{settings.draft.join(' → ')}</span>
        </div>
      )}
    </div>
  )
}
export function Batch({ hosts, close, reload }: { hosts: Server[]; close: () => void; reload: () => void }) {
  const [selected, select] = useState<string[]>([])
  const [draft, edit] = useState('')
  const [review, confirm] = useState(false)
  const [errors, report] = useState<string[]>([])
  const { user } = useProfile()
  const urls = draft
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const targets = hosts.filter((host) => selected.includes(host.id))
  async function save() {
    if (!targets.length) throw new Error('所选主机已离线，请重新选择')
    const failures: string[] = []
    const retry: string[] = []
    for (const host of targets) {
      if (useApp.getState().profile?.user.id !== user.id) return
      try {
        await send(`/docker/${segment(host.id)}/mirrors`, { draft: urls }, 'PUT')
      } catch (error) {
        failures.push(`${host.name} · ${message(error)}`)
        retry.push(host.id)
      }
    }
    reload()
    if (!failures.length) {
      notify(`已保存 ${targets.length} 台主机的草稿`)
      close()
      return
    }
    report(failures)
    select(retry)
    confirm(false)
  }
  return (
    <Panel
      icon="speed"
      title="批量配置加速源"
      subtitle="选择目标宿主机并批量保存 Docker Hub 镜像加速草稿"
      onClose={close}
    >
      <div className="panel-body stack">
        <section className="cf-section">
          <div className="cf-section-head">
            <Icon name="dns" />
            目标宿主机 · {targets.length}/{hosts.length}
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={!!targets.length && targets.length === hosts.length}
              onChange={(e) => select(e.target.checked ? hosts.map((host) => host.id) : [])}
            />
            全选 · {targets.length}/{hosts.length}
          </label>
          {hosts.map((host) => (
            <label key={host.id} className="check">
              <input
                type="checkbox"
                checked={selected.includes(host.id)}
                onChange={() => select(toggle(selected, host.id))}
              />
              {host.name}
            </label>
          ))}
        </section>
        <section className="cf-section">
          <div className="cf-section-head">
            <Icon name="hub" />
            Docker Hub 加速源草稿
          </div>
          <label className="field">
            Docker Hub 加速源 · 每行一个 HTTPS 地址
            <textarea value={draft} onChange={(e) => edit(e.target.value)} />
          </label>
          <pre>{JSON.stringify({ 'registry-mirrors': urls }, null, 2)}</pre>
        </section>
        {errors.map((error, i) => (
          <p className="critical" key={i}>
            {error}
          </p>
        ))}
        {review && (
          <Confirm title="核对加速源草稿" confirm="保存草稿" onClose={() => confirm(false)} onConfirm={save}>
            <p>将覆盖以下 {targets.length} 台主机的草稿，运行配置由探针回读。</p>
            <p>{urls.join(' → ') || '清空加速源草稿'}</p>
            {targets.map((host) => (
              <p key={host.id}>{host.name}</p>
            ))}
          </Confirm>
        )}
      </div>
      <footer className="actions">
        <Button variant="text" onClick={close}>
          取消
        </Button>
        <Button variant="primary" disabled={!targets.length} onClick={() => confirm(true)}>
          核对草稿
        </Button>
      </footer>
    </Panel>
  )
}
interface Props {
  hosts: Server[]
  records: HostDocker[]
  single: boolean
  select: (id: string) => void
  reload: () => void
}
export function MobileSettings({ hosts, records, single, select, reload }: Props) {
  const editable = can(useProfile().user, 'docker:all')
  const query = useDockerControls((state) => state.query)
  const [filter, choose] = useState('')
  const [editor, edit] = useState('')
  const data = new Map(records.map((record) => [record.serverId, record.data]))
  const matches = hosts.filter((host) => {
    const settings = data.get(host.id)?.settings
    return searchText(
      query,
      host.name,
      host.ip,
      settings?.dockerVersion,
      settings?.dataRoot,
      settings ? '运行中' : '未知',
      serverStatus[host.status][0],
      settings && summary(settings),
      ...(settings?.registryMirrors ?? []),
      ...(settings?.draft ?? []),
    )
  })
  const available = matches.filter((host) => data.get(host.id)?.settings)
  // 探针只有在 Docker 可用时才能返回资源清单，读取失败归为未知。
  const visible = matches.filter(
    (host) => !filter || filter === (data.get(host.id)?.settings ? 'running' : 'unknown'),
  )
  const target = hosts.find((host) => host.id === editor)
  const config = target && data.get(target.id)?.settings
  const close = () => edit('')
  return (
    <section className="m-dk-resources" aria-label="主机列表">
      {!single && (
        <Filters
          options={[
            ['', '全部', matches.length],
            ['running', '运行', available.length, 'ok'],
            ['unknown', '未知', matches.length - available.length, 'warn'],
          ]}
          value={filter}
          change={choose}
        />
      )}
      {!single && editable && filter !== 'unknown' && !!available.length && (
        <button className="dk-mirror-entry" onClick={() => edit('batch')}>
          <Icon name="speed" />
          批量配置加速源<span>{available.length} 台可选</span>
          <Icon name="chevron_right" />
        </button>
      )}
      <div className="dk-card-list">
        {visible.map((host) => {
          const info = data.get(host.id)
          const settings = info?.settings
          const [label, tone] = settings
            ? ['运行中', 'ok']
            : host.status === 'online'
              ? ['未知', 'warn']
              : serverStatus[host.status]
          if (single && settings) {
            const metrics = host.metrics
            const rows = [
              ['主机名', host.name],
              ['系统版本', metrics?.os || host.osLabel],
              ['内核版本', metrics?.kernel],
              ['CPU核心', metrics?.cpuCores || host.cpuCores],
              ['内存大小', metrics?.memTotal ? bytes(metrics.memTotal) : host.memTotal],
              ['Docker版本', settings.dockerVersion],
              ['数据目录', settings.dataRoot],
            ]
            return (
              <div key={host.id} className="dk-settings-grid is-mobile">
                <div className="dk-card">
                  <div className="dk-title-line">
                    <span className="dk-container-ico is-ok">
                      <Icon name="dns" />
                    </span>
                    <span className="dk-name">{host.name}</span>
                    <span className="status-pill ok">{label}</span>
                  </div>
                  <div className="dk-host-actions">
                    <Button variant="outline" onClick={() => select('')}>全集群</Button>
                    <Button onClick={reload}>刷新状态</Button>
                  </div>
                </div>
                <div className="dk-card">
                  <strong>Docker Hub 镜像加速</strong>
                  <Values settings={settings} />
                  {editable && (
                    <Button icon="speed" onClick={() => edit(host.id)}>
                      配置加速源
                    </Button>
                  )}
                </div>
                <div className="dk-card dk-settings-span">
                  <h4 title={`${host.name} (${host.ip})`}>
                    本机基本信息 · {host.name} ({host.ip})
                  </h4>
                  <div className="dk-info-list">
                    {rows.map(([key, value]) => (
                      <div className="dk-info-row" key={key}>
                        <span>{key}：</span>
                        <span className="mono">{value || '—'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )
          }
          return (
            <ResourceCard
              key={host.id}
              name={host.name}
              icon="dns"
              tone={tone}
              badge={label}
              meta={info ? `${host.ip} · ${info.containers.length} 个容器` : host.ip}
              preview={
                settings ? (
                  <Preview
                    icon="speed"
                    text={summary(settings)}
                    tag={settings.dockerVersion && `v${settings.dockerVersion}`}
                  />
                ) : (
                  <Preview
                    icon="info"
                    text={host.mode === 'ssh' ? '未安装探针，无法获取服务状态' : '暂时无法获取 Docker 状态'}
                  />
                )
              }
            >
              <FieldRow label="主机名" value={host.name} />
              <FieldRow label="IP 地址" value={host.ip} copyable />
              {settings ? (
                <>
                  <Values settings={settings} />
                  <FieldRow label="数据目录" value={settings.dataRoot} copyable />
                  <div className="m-dk-actions">
                    {editable && (
                      <button className="m-dk-btn" onClick={() => edit(host.id)}>
                        <Icon name="speed" />
                        配置加速源
                      </button>
                    )}
                    <button className="m-dk-btn" onClick={() => select(host.id)}>
                      <Icon name="settings" />
                      单机设置
                    </button>
                  </div>
                </>
              ) : (
                <FieldRow label="主机状态" value={label} />
              )}
            </ResourceCard>
          )
        })}
      </div>
      {!visible.length && (
        <NoResults
          title="主机"
          narrowed={!!filter || !!query.trim()}
          reset={() => {
            choose('')
            useDockerControls.setState({ query: '' })
          }}
        />
      )}
      {editor === 'batch' && <Batch hosts={available} close={close} reload={reload} />}
      {target && config && (
        <Panel title="配置加速源" onClose={close}>
          <div className="panel-body">
            <Mirrors host={target} settings={config} reload={reload} />
          </div>
        </Panel>
      )}
    </section>
  )
}
