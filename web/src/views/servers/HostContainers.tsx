import { useState } from 'react'
import { segment } from '../../api/client'
import { useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { Container, DockerInfo, Server } from '../../api/types'
import { AsyncState, Confirm, Empty } from '../../components/Common'
import { bytes, percent } from '../../components/format'
import { Icon } from '../../components/md'
import { navigate, notify, useProfile, useRevision } from '../../stores/app'
import { openTab } from '../../stores/terminal'
import { containerActions, runContainerAction } from '../docker/ContainerMenu'
import { operations, states } from '../docker/data'
import './host-containers.css'

type QuickAction = 'start' | 'stop' | 'restart'
type Plan = { item: Container; action: QuickAction }
const quickActions: QuickAction[] = ['start', 'stop', 'restart']

export function HostContainers({ host, mobile = false }: { host: Server; mobile?: boolean }) {
  const { user } = useProfile()
  const online = host.status === 'online'
  const result = useRemote<DockerInfo>(online ? `/docker/${segment(host.id)}` : null, useRevision())
  const items = result.data?.containers ?? []
  const [plan, prepare] = useState<Plan>()

  async function execute() {
    if (!plan) return
    const current = items.find(item => item.id === plan.item.id)
    if (!current || !containerActions(user, [current]).includes(plan.action)) {
      throw new Error('主机或容器状态已变化，请刷新核对')
    }
    await runContainerAction(current, plan.action)
    prepare(undefined)
    result.reload()
    notify(`已${operations[plan.action]} ${current.name}`)
  }

  function row(item: Container) {
    const allowed = containerActions(user, [item])
    const running = !item.restarting && item.status === 'running'
    const status = item.restarting ? '重启中' : states[item.status].label
    const tone = item.restarting ? 'warn' : states[item.status].tone
    const ports = item.ports?.join(', ') || '无端口映射'
    const usage = running ? ` · CPU ${percent(item.cpu)} · MEM ${bytes(item.mem)}` : ''
    const detail = mobile ? `${status} · ${ports}` : `${item.image}${usage} · ${ports}`
    const open = () => navigate('docker', { serverId: host.id, containerId: item.id })
    return (
      <div className={mobile ? 'm-sd-docker-row' : 'sd-container-row'} key={item.id}>
        {!mobile && <span className={`sd-container-ico ${tone}`}><Icon name="deployed_code" /></span>}
        <button type="button" className={mobile ? 'm-sd-docker-meta' : 'sd-container-info'} onClick={open}>
          <span className={mobile ? 'm-sd-docker-name' : 'sd-container-name-row'}>
            {mobile && <span className={`m-sd-docker-dot ${tone}`} />}
            <span className="ellipsis" title={item.name}>{item.name}</span>
            {!mobile && <span className={`status-pill ${tone}`}>{status}</span>}
          </span>
          <span className={mobile ? 'mono m-sd-docker-sub' : 'mono sd-container-sub'} title={detail}>{detail}</span>
        </button>
        <div className={mobile ? 'm-sd-docker-acts' : 'sd-container-acts'}>
          {quickActions.filter(op => (!mobile || op === 'restart') && allowed.includes(op)).map(action => (
            <button type="button" className={mobile ? 'm-sd-mini-btn' : 'm3-tool-btn sm outlined'} key={action}
              onClick={() => prepare({ item, action })}>{operations[action]}</button>
          ))}
          {running && can(user, 'docker:all') && (
            <button type="button" className={mobile ? 'm-sd-ico-btn sm' : 'm3-tool-btn sm tonal'}
              aria-label="进入容器终端" title="进入容器终端" onClick={() => openTab(host, item)}>
              <Icon name="terminal" />{!mobile && '终端'}
            </button>
          )}
        </div>
      </div>
    )
  }

  const count = result.data ? `(${items.length})` : ''
  return (
    <section className={mobile ? 'm-card m-sd-docker-card' : 'surface-card sd-docker-card'}>
      {mobile ? (
        <div className="m-sd-card-head">
          <h3 className="m-sd-card-title">本机 Docker <span className="mono m-sd-cnt">{count}</span></h3>
        </div>
      ) : (
        <div className="sd-card-head">
          <div className="sd-card-title-group">
            <md-icon className="sd-card-ico">deployed_code</md-icon>
            <h3 className="sd-card-title">本机 Docker 容器 {count}</h3>
          </div>
          <button type="button" className="m3-tool-btn sm outlined" onClick={() => navigate('docker', { serverId: host.id })}>
            批量管理<Icon name="arrow_forward" />
          </button>
        </div>
      )}
      {online ? <AsyncState value={result} /> : <p className="muted">探针上线后可查看容器</p>}
      {result.data && !items.length && <Empty title="暂无容器" icon="deployed_code" />}
      {!!items.length && <div className={mobile ? 'm-sd-docker-list' : 'sd-container-list'}>{items.map(row)}</div>}
      {plan && (
        <Confirm title={`确认${operations[plan.action]} 1 个容器`} confirm={`确认${operations[plan.action]}`}
          onClose={() => prepare(undefined)} onConfirm={execute} danger={plan.action !== 'start'}>
          <p className="break">将{operations[plan.action]}「{host.name}」上的容器「{plan.item.name}」。</p>
        </Confirm>
      )}
    </section>
  )
}
