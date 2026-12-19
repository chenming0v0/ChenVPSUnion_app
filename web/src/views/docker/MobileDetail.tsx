import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { can } from '../../api/permissions'
import type { Container, Server } from '../../api/types'
import { Panel, Secret } from '../../components/Common'
import { bytes, time } from '../../components/format'
import { Icon, Select } from '../../components/md'
import { navigate, useProfile } from '../../stores/app'
import { openTab, useTerminal } from '../../stores/terminal'
import { Logs } from './Logs'
import { copy, Meter, metrics, runtime, statuses, statusOf } from './MobileParts'
import './mobile-detail.css'

const tabs = {
  overview: ['info', '概览'],
  exec: ['terminal', '终端'],
  logs: ['description', '日志'],
  env: ['tune', '环境'],
}
export type DetailTab = keyof typeof tabs
interface Props {
  item: Container
  host: Server
  close: () => void
  tab: DetailTab
  setTab: (tab: DetailTab) => void
  children: ReactNode
}
function Ports({ ports }: { ports: string[] }) {
  const list = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  const [expanded, expand] = useState(false)
  useLayoutEffect(() => {
    const node = list.current
    if (!node || expanded) return
    const observer = new ResizeObserver(() => {
      const width = Array.from(node.children).reduce(
        (sum, entry) => sum + entry.getBoundingClientRect().width + 8,
        -8,
      )
      setOverflow(width > node.clientWidth)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [ports, expanded])
  return (
    <div className={`dk-port-section${overflow ? ' is-overflowing' : ''}${expanded ? ' is-expanded' : ''}`}>
      <div className="dk-port-section-head">
        <span className="dk-k">端口映射</span>
        {!!ports.length && (
          <span className="dk-port-legend">
            {ports.some((p) => /[:→]/.test(p)) ? '宿主机 → 容器' : '端口范围'}
          </span>
        )}
      </div>
      {ports.length ? (
        <div className="dk-port-map-wrap">
          <div ref={list} className="dk-port-map-list">
            {ports.map((port, i) => {
              const pair = /^(\d+)\s*[:→]\s*(\d+)(?:\/(tcp|udp|sctp))?$/i.exec(port)
              return (
                <button
                  key={i}
                  className="dk-port-map-item mono"
                  aria-label={`复制端口 ${port}`}
                  onClick={() => void copy(port)}
                >
                  <span className="dk-port-host">{pair?.[1] ?? port}</span>
                  {pair && (
                    <>
                      <span className="dk-port-arrow">→</span>
                      <span className="dk-port-cont">{pair[2]}</span>
                      {pair[3] && <span className="dk-port-proto">{pair[3]}</span>}
                    </>
                  )}
                </button>
              )
            })}
          </div>
          <button className="dk-port-more-btn mono" aria-label="展开全部端口" onClick={() => expand(true)}>
            ...
          </button>
        </div>
      ) : (
        <div className="dk-port-map-empty">
          <Icon name="link_off" />
          无端口映射
        </div>
      )}
    </div>
  )
}
function Overview({ item, host }: Pick<Props, 'item' | 'host'>) {
  const [expanded, expand] = useState('')
  const rows: [string, string | undefined][] = [
    ['容器名称', item.name],
    ['容器 ID', item.id],
    ['所属主机', `${host.name} (${host.ip})`],
    ['镜像', item.image],
    [
      '运行状态',
      [item.restarting ? '重启中' : statuses[item.status].label, runtime(item)].filter(Boolean).join(' · '),
    ],
    ['重启策略', item.restartPolicy],
    ['网络 / IP', item.network],
    ['重启次数', item.restartCount?.toString()],
    ['退出码', item.status === 'exited' ? String(item.exitCode) : undefined],
    ['内存上限', item.memLimit ? bytes(item.memLimit) : undefined],
    ['创建时间', time(item.createdAt)],
  ]
  return (
    <div className="dk-detail-grid is-mobile">
      <div className="dk-card dk-detail-card">
        <div className="dk-detail-card-title">实时资源与端口</div>
        <div className="dk-detail-metrics">
          {metrics(item, host, true).map((metric) => (
            <div key={metric.label} className="dk-metric-tile">
              <div className="dk-metric-tile-head">
                <span className="dk-k">
                  {metric.label}
                  {metric.label === 'CPU' ? ' ' : ''}占用
                </span>
                {metric.pct && <span className="dk-metric-tile-pct mono">{metric.pct}</span>}
              </div>
              <div className="dk-metric-tile-val mono">{metric.value}</div>
              <Meter {...metric} />
              <div className="dk-metric-tile-sub">{metric.sub}</div>
            </div>
          ))}
        </div>
        <Ports ports={item.ports ?? []} />
      </div>
      <div className="dk-card dk-detail-card">
        <div className="dk-detail-card-title">基本信息</div>
        <div className="dk-info-list">
          {rows.map(
            ([label, value]) =>
              value && (
                <button
                  key={label}
                  className={`dk-info-row${expanded === label ? ' is-expanded' : ''}`}
                  aria-expanded={expanded === label}
                  onClick={() => expand(expanded === label ? '' : label)}
                >
                  <span>{label}</span>
                  <span
                    className={`dk-info-val${label === '所属主机' || label === '运行状态' ? '' : ' mono'}`}
                  >
                    {value}
                  </span>
                </button>
              ),
          )}
        </div>
      </div>
    </div>
  )
}
function Exec({ item, host }: Pick<Props, 'item' | 'host'>) {
  const [shell, select] = useState('/bin/sh')
  const sessions = useTerminal((state) => state.tabs).filter(
    (tab) => tab.hostId === host.id && tab.path.startsWith(`docker/${encodeURIComponent(item.id)}/exec?`),
  )
  const running = statusOf(item) === 'running'
  return (
    <div className="dk-term-hub-list">
      {sessions.map((tab) => (
        <button
          className="m-term-session-card dk-term-sess-card"
          key={tab.id}
          onClick={() => {
            useTerminal.setState({ current: tab.id })
            navigate('terminal')
          }}
        >
          <span className="m-term-card-foot">
            <Icon name="deployed_code" />
            {tab.title} · {tab.subtitle}
            <Icon name="chevron_right" />
          </span>
        </button>
      ))}
      <button
        className="m-term-session-card dk-term-sess-card"
        disabled={!running}
        onClick={() => openTab(host, item, shell)}
      >
        <span className="m-term-preview">
          <span className="m-term-line-sys">
            {running
              ? `docker exec -it ${item.name} ${shell}`
              : `# 容器当前${statuses[statusOf(item)].label}`}
          </span>
        </span>
        <span className="m-term-card-foot">
          <span className="m-term-os-badge docker">
            <Icon name="deployed_code" />
          </span>
          <span className="m-term-card-meta">
            <span className="m-term-card-name">{sessions.length ? '新建 Bash' : '未创建 Bash'}</span>
            <span className="m-term-card-sub">
              docker · {host.name} · {running ? '点击连接' : statuses[statusOf(item)].label}
            </span>
          </span>
          {running && <md-icon className="dk-term-card-go">chevron_right</md-icon>}
        </span>
      </button>
      <Select label="容器 Shell" value={shell} onValue={select}>
        <option>/bin/sh</option>
        <option>/bin/bash</option>
      </Select>
    </div>
  )
}
function Environment({ item }: { item: Container }) {
  const [selected, show] = useState<{ title: string; value: string }>()
  const { user } = useProfile()
  return (
    <div className="dk-detail-grid is-mobile">
      {can(user, 'docker:all') && (
        <div className="dk-card dk-detail-card">
          <div className="dk-detail-card-head">
            <span className="dk-detail-card-title">环境变量</span>
            <span className="dk-detail-card-meta">{item.env?.length ?? 0} 项 · 点按看全文</span>
          </div>
          <div className="dk-env-list is-mobile">
            {item.env?.map((entry, i) => {
              const name = entry.split('=', 1)[0]
              return (
                <div key={i} className="dk-env-row">
                  <button className="dk-env-main" onClick={() => show({ title: '环境变量', value: entry })}>
                    <span className="dk-env-key mono">{name}</span>
                    <span className="dk-env-val mono">••••••</span>
                  </button>
                  <button
                    className="dk-env-copy-btn"
                    aria-label={`复制 ${name}`}
                    onClick={() => void copy(entry)}
                  >
                    <Icon name="content_copy" />
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}
      <div className="dk-card dk-detail-card">
        <div className="dk-detail-card-head">
          <span className="dk-detail-card-title">挂载卷</span>
          <span className="dk-detail-card-meta">{item.mounts?.length ?? 0} 项 · 点按看全文</span>
        </div>
        <div className="dk-mount-list">
          {item.mounts?.map((mount, index) => (
            <button
              key={index}
              className="dk-mount-item"
              onClick={() => show({ title: '挂载路径', value: `${mount.source} → ${mount.destination}` })}
            >
              <span className="dk-mount-head">
                <span className="dk-mount-name">{mount.destination}</span>
                <span className="dk-mount-head-right">
                  <span className={`dk-mount-mode${mount.rw ? '' : ' is-ro'}`}>
                    {mount.rw ? '读写' : '只读'}
                  </span>
                  <md-icon className="dk-mount-chevron">chevron_right</md-icon>
                </span>
              </span>
              <span className="dk-mount-paths">
                <span className="dk-mount-line">
                  <span className="dk-mount-label">宿主机</span>
                  <span className="dk-mount-path mono">{mount.source}</span>
                </span>
                <span className="dk-mount-line">
                  <span className="dk-mount-label">容器内</span>
                  <span className="dk-mount-path mono is-target">{mount.destination}</span>
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
      {selected && (
        <Panel title={selected.title} kind="dialog" onClose={() => show(undefined)}>
          <div className="panel-body">
            <Secret value={selected.value} label={`复制完整${selected.title}`} />
          </div>
        </Panel>
      )}
    </div>
  )
}
export function MobileDetail({ item, host, close, tab, setTab, children }: Props) {
  const state = statuses[statusOf(item)]
  const { user } = useProfile()
  const exec = can(user, 'docker:all')
  return (
    <>
      <div className="dk-detail-header is-mobile">
        <div className="dk-detail-nav">
          <button className="dk-icon-btn" aria-label="返回" onClick={close}>
            <Icon name="arrow_back" />
          </button>
          <div className="dk-detail-title-wrap">
            <div className="dk-title-line">
              <span className="dk-detail-name">{item.name}</span>
              <span className={`status-pill ${state.tone}`}>{item.restarting ? '重启中' : state.label}</span>
            </div>
            <div className="dk-host-line mono dk-detail-sub">
              {host.name} ({host.ip})
            </div>
          </div>
        </div>
        <div className="dk-detail-ops">{children}</div>
      </div>
      <div className="dk-subtabs is-mobile-detail" role="group" aria-label="容器详情模块">
        {(Object.keys(tabs) as DetailTab[]).map((key) => (
          <button
            key={key}
            disabled={key === 'exec' && !exec}
            aria-pressed={key === tab}
            className={`dk-subtab${key === tab ? ' active' : ''}`}
            onClick={() => setTab(key)}
          >
            <Icon name={tabs[key][0]} />
            <span>{tabs[key][1]}</span>
          </button>
        ))}
      </div>
      {tab === 'overview' && <Overview item={item} host={host} />}
      {tab === 'exec' && exec && <Exec item={item} host={host} />}
      {tab === 'logs' && (
        <div className="dk-card">
          <Logs item={item} />
        </div>
      )}
      {tab === 'env' && <Environment item={item} />}
    </>
  )
}
