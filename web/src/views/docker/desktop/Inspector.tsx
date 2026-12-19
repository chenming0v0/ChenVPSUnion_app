import { useEffect, useRef, useState } from 'react'
import { can } from '../../../api/permissions'
import type { Container, Server } from '../../../api/types'
import { Copy, Panel, Secret } from '../../../components/Common'
import { percent, time } from '../../../components/format'
import { Icon, Select } from '../../../components/md'
import { notify, useProfile } from '../../../stores/app'
import { openTab } from '../../../stores/terminal'
import { Logs } from '../Logs'
import { operations, type Operation } from '../data'
import { memory, Meter, runtime, statusOf } from './ContainerRow'
import './detail.css'
import './inspection.css'

const sections = {
  overview: ['info', '概览与资源'],
  exec: ['terminal', '容器终端 (Exec)'],
  logs: ['description', '实时日志'],
  env: ['tune', '环境变量与挂载'],
}
export type DetailTab = keyof typeof sections
interface Props {
  item: Container
  host: Server
  initial: DetailTab
  onClose: () => void
  actions: Operation[]
  prepare: (action: Operation) => void
}
function Overview({ item, host }: Pick<Props, 'item' | 'host'>) {
  const [expanded, toggle] = useState('')
  const cpu = item.cpu ?? 0
  const total = host.metrics?.memTotal || item.memLimit
  const ratio = total && item.mem != null ? Math.min(100, (100 * item.mem) / total) : undefined
  const ports = item.ports ?? []
  const info = {
    容器名称: item.name,
    '容器 ID': item.id,
    所属主机: `${host.name} (${host.ip})`,
    镜像: item.image,
    运行状态: [statusOf(item).label, runtime(item)].filter(Boolean).join(' · '),
    重启策略: item.restartPolicy,
    '网络 / IP': item.network,
    创建时间: time(item.createdAt),
  }
  return (
    <div className="dk-detail-grid">
      <div className="dk-card dk-detail-card">
        <div className="dk-detail-card-title">实时资源与端口</div>
        <div className="dk-detail-metrics">
          <div className="dk-metric-tile">
            <div className="dk-metric-tile-head">
              <span className="dk-k">CPU 占用</span>
            </div>
            <div className="dk-metric-tile-val mono">{percent(item.cpu)}</div>
            <Meter value={cpu} tone={cpu >= 80 ? 'err' : cpu >= 50 ? 'warn' : 'ok'} />
            <div className="dk-metric-tile-sub">宿主机 {host.metrics?.cpuCores ?? '—'} 核</div>
          </div>
          <div className="dk-metric-tile">
            <div className="dk-metric-tile-head">
              <span className="dk-k">内存占用</span>
              <span className="dk-metric-tile-pct mono">
                {ratio == null ? '—' : ratio > 0 && ratio < 0.5 ? '<1%' : `${Math.round(ratio)}%`}
              </span>
            </div>
            <div className="dk-metric-tile-val mono">{memory(item.mem)}</div>
            <Meter
              value={ratio ?? 0}
              tone={(ratio ?? 0) >= 80 ? 'err' : (ratio ?? 0) >= 50 ? 'warn' : 'primary'}
            />
            <div className="dk-metric-tile-sub">
              {host.metrics?.memTotal ? '宿主机' : '内存上限'} {memory(total)}
            </div>
          </div>
        </div>
        <div className="dk-port-section is-expanded">
          <div className="dk-port-section-head">
            <span className="dk-k">端口映射</span>
            {ports.length > 0 && <span className="dk-port-legend">宿主机 → 容器</span>}
          </div>
          {ports.length ? (
            <div className="dk-port-map-wrap">
              <div className="dk-port-map-list">
                {ports.map((raw) => {
                  const match = /^(\d+)\s*[:→]\s*(\d+)(?:\/(\w+))?$/.exec(raw)
                  return (
                    <button
                      key={raw}
                      className="dk-port-map-item mono"
                      onClick={() =>
                        void navigator.clipboard.writeText(raw).then(
                          () => notify('端口映射已复制'),
                          () => notify('复制失败'),
                        )
                      }
                    >
                      <span className="dk-port-host">{match?.[1] ?? raw}</span>
                      {match && (
                        <>
                          <span className="dk-port-arrow">→</span>
                          <span className="dk-port-cont">{match[2]}</span>
                          {match[3] && <span className="dk-port-proto">{match[3]}</span>}
                        </>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : (
            <div className="dk-port-map-empty">
              <Icon name="link_off" />
              无端口映射
            </div>
          )}
        </div>
      </div>
      <div className="dk-card dk-detail-card">
        <div className="dk-detail-card-title">基本信息</div>
        <div className="dk-info-list">
          {Object.entries(info).map(([label, value]) => (
            <button
              className={`dk-info-row ${expanded === label ? 'is-expanded' : ''}`}
              key={label}
              onClick={() => toggle(expanded === label ? '' : label)}
            >
              <span>{label}</span>
              <span className={`dk-info-val ${['所属主机', '运行状态'].includes(label) ? '' : 'mono'}`}>
                {value || '—'}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
function Environment({ item }: { item: Container }) {
  const [detail, show] = useState<{ title: string; value: string }>()
  const env = item.env ?? [],
    mounts = item.mounts ?? []
  return (
    <div className="dk-detail-grid">
      <div className="dk-card dk-detail-card">
        <div className="dk-detail-card-head">
          <span className="dk-detail-card-title">环境变量</span>
          <span className="dk-detail-card-meta">{env.length} 项 · 点按看全文</span>
        </div>
        <div className="dk-env-list">
          {env.map((entry, i) => {
            const [name, ...parts] = entry.split('=')
            return (
              <div className="dk-env-row" key={i}>
                <button className="dk-env-main" onClick={() => show({ title: '环境变量', value: entry })}>
                  <span className="dk-env-key mono">{name}</span>
                  <span className="dk-env-val mono">{parts.join('=')}</span>
                </button>
                <Copy label={`复制 ${name}`} value={entry} />
              </div>
            )
          })}
        </div>
      </div>
      <div className="dk-card dk-detail-card">
        <div className="dk-detail-card-head">
          <span className="dk-detail-card-title">挂载卷</span>
          <span className="dk-detail-card-meta">{mounts.length} 项 · 点按看全文</span>
        </div>
        <div className="dk-mount-list">
          {mounts.map((mount, i) => (
            <button
              key={i}
              className="dk-mount-item"
              onClick={() => show({ title: '挂载卷', value: `${mount.source} → ${mount.destination}` })}
            >
              <div className="dk-mount-head">
                <span className="dk-mount-name">{mount.destination.split('/').pop() || '/'}</span>
                <div className="dk-mount-head-right">
                  <span className={`dk-mount-mode ${mount.rw ? '' : 'is-ro'}`}>
                    {mount.rw ? 'rw · 读写' : 'ro · 只读'}
                  </span>
                  <md-icon className="dk-mount-chevron">chevron_right</md-icon>
                </div>
              </div>
              <div className="dk-mount-paths">
                <div className="dk-mount-line">
                  <span className="dk-mount-label">宿主机</span>
                  <span className="dk-mount-path mono">{mount.source}</span>
                </div>
                <div className="dk-mount-line">
                  <span className="dk-mount-label">容器内</span>
                  <span className="dk-mount-path is-target mono">{mount.destination}</span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
      {detail && (
        <Panel title={detail.title} kind="dialog" onClose={() => show(undefined)}>
          <div className="panel-body">
            <Secret label={`复制完整${detail.title}`} value={detail.value} />
          </div>
        </Panel>
      )}
    </div>
  )
}
export function Inspector({ item, host, initial, onClose, actions, prepare }: Props) {
  const [tab, setTab] = useState(initial)
  const [menu, show] = useState(false)
  const [shell, setShell] = useState('/bin/sh')
  const ref = useRef<HTMLElement>(null)
  const allowed = can(useProfile().user, 'docker:all')
  const state = statusOf(item)
  useEffect(() => {
    ref.current?.closest('.shell')?.scrollTo(0, 0)
  }, [item.id, item.serverId])
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        if (menu) show(false)
        else onClose()
      }
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [onClose, menu])
  return (
    <section className="dk-inspector" ref={ref} role="dialog" aria-label={item.name}>
      <div className="dk-detail-header">
        <div className="dk-detail-nav">
          <button className="dk-icon-btn" aria-label="返回" onClick={onClose}>
            <Icon name="arrow_back" />
          </button>
          <div className="dk-detail-title-wrap">
            <div className="dk-title-line">
              <span className="dk-detail-name">{item.name}</span>
              <span className={`status-pill ${state.tone}`}>{state.label}</span>
            </div>
            <div className="dk-host-line mono dk-detail-sub">
              {host.name} ({host.ip})
            </div>
          </div>
        </div>
        <div className="dk-detail-ops">
          {actions
            .filter((a) => ['start', 'stop', 'restart'].includes(a))
            .map((a) => (
              <button
                key={a}
                className={`dk-op-btn ${a === 'restart' ? 'tonal' : 'primary'}`}
                onClick={() => prepare(a)}
              >
                <Icon name={a === 'restart' ? 'restart_alt' : a === 'start' ? 'play_arrow' : 'stop'} />
                {operations[a]}
              </button>
            ))}
          {allowed && (
            <div className="dk-detail-more-wrap">
              <button
                className="dk-op-btn subtle dk-more-btn"
                aria-expanded={menu}
                onClick={() => show(!menu)}
              >
                <Icon name="more_horiz" />
                更多
              </button>
              {menu && (
                <div className="dk-action-menu dk-detail-menu">
                  {actions.map((a) => (
                    <button
                      key={a}
                      className="dk-menu-item"
                      onClick={() => {
                        show(false)
                        prepare(a)
                      }}
                    >
                      {operations[a]}容器
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="dk-subtabs">
        {(Object.keys(sections) as DetailTab[]).map((key) => (
          <button
            key={key}
            className={`dk-subtab ${tab === key ? 'active' : ''}`}
            aria-label={key === 'env' ? '环境与挂载' : sections[key][1]}
            onClick={() => {
              setTab(key)
              show(false)
            }}
          >
            <Icon name={sections[key][0]} />
            <span>{sections[key][1]}</span>
          </button>
        ))}
      </div>
      {tab === 'overview' && <Overview item={item} host={host} />}
      {tab === 'env' && <Environment item={item} />}
      {tab === 'logs' && (
        <div className="dk-card dk-detail-card">
          <Logs item={item} />
        </div>
      )}
      {tab === 'exec' &&
        (allowed ? (
          <div className="dk-term-hub-list">
            <button
              className="m-term-session-card dk-term-sess-card"
              disabled={item.status !== 'running'}
              onClick={() => openTab(host, item, shell)}
            >
              <div className="m-term-preview">
                <div className="m-term-line-sys">
                  docker exec -it {item.name} {shell}
                </div>
              </div>
              <div className="m-term-card-foot">
                <div className="m-term-os-badge docker">
                  <Icon name="deployed_code" />
                </div>
                <div className="m-term-card-meta">
                  <div className="m-term-card-name">未创建 Bash</div>
                  <div className="m-term-card-sub">
                    docker · {host.name} · {item.status === 'running' ? '点击连接' : state.label}
                  </div>
                </div>
                <md-icon className="dk-term-card-go">chevron_right</md-icon>
              </div>
            </button>
            <Select label="容器 Shell" value={shell} onValue={setShell}>
              <option>/bin/sh</option>
              <option>/bin/bash</option>
            </Select>
          </div>
        ) : (
          <p>当前账号没有终端权限</p>
        ))}
    </section>
  )
}
