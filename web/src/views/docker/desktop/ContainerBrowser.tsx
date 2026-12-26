import { useEffect, useState } from 'react'
import { message } from '../../../api/client'
import { can } from '../../../api/permissions'
import type { Container, Server } from '../../../api/types'
import { Confirm, Panel } from '../../../components/Common'
import { toggle } from '../../../components/format'
import { parseQuery } from '../../../components/search-engine'
import { scoreContainer } from '../../../components/search-helpers'
import { Icon } from '../../../components/md'
import { notify, useApp, useProfile } from '../../../stores/app'
import { ContainerStatus } from '../ContainerDetail'
import { ContainerMenu, OperationNotice, containerActions, icons, runContainerAction } from '../ContainerMenu'
import { identity, operations, states, type Operation } from '../data'
import { ContainerRow } from './ContainerRow'
import { Inspector, type DetailTab } from './Inspector'

const filters = {
  all: { label: '全部', tone: '' },
  running: states.running,
  paused: states.paused,
  restarting: { label: '重启告警', tone: 'warn' },
  stopped: states.stopped,
  exited: states.exited,
}
interface Props {
  hosts: Server[]
  items: Container[]
  query: string
  grid: boolean
  changeView: (grid: boolean) => void
  reload: () => void
  initialContainer?: string
  closeInitial: () => void
}
interface Plan {
  action: Operation
  items: Container[]
}
export function ContainerBrowser({
  hosts,
  items,
  query,
  grid,
  changeView,
  reload,
  initialContainer,
  closeInitial,
}: Props) {
  const { user } = useProfile()
  const [status, filter] = useState('all')
  const [selected, select] = useState<string[]>([])
  const [inspect, open] = useState(
    initialContainer && hosts.length === 1 ? identity({ id: initialContainer, serverId: hosts[0].id }) : '',
  )
  const [tab, setTab] = useState<DetailTab>('overview')
  const [menu, show] = useState('')
  const [plan, setPlan] = useState<Plan>()
  const [failures, report] = useState<string[]>([])
  const all = can(user, 'docker:all')
  const restart = can(user, 'docker:restart')
  const byHost = new Map(hosts.map((host) => [host.id, host]))
  const parsed = parseQuery(query)
  const scoredMatches = items
    .map((item) => {
      const host = byHost.get(item.serverId)
      if (!host) return null
      const score = scoreContainer(item, host, parsed)
      return score === null ? null : { item, score }
    })
    .filter((entry): entry is { item: Container; score: number } => entry !== null)
  if (parsed.terms.length) scoredMatches.sort((a, b) => b.score - a.score)
  const matches = scoredMatches.map((entry) => entry.item)
  const byStatus = (key: string) =>
    matches.filter((item) => key === 'all' || (item.restarting ? 'restarting' : item.status) === key)
  const visible = byStatus(status)
  const checked = visible.filter((item) => selected.includes(identity(item)))
  const detail = items.find((item) => identity(item) === inspect)
  const host = detail && byHost.get(detail.serverId)
  useEffect(() => {
    if (checked.length < selected.length) {
      notify(`已取消选择 ${selected.length - checked.length} 个不可见容器`)
      select(checked.map(identity))
    }
  }, [checked, selected])
  useEffect(() => {
    if (!menu) return
    function outside(e: Event) {
      if (!(e.target as Element).closest('.dk-action-menu,.dk-more-btn')) show('')
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') show('')
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [menu])
  function prepare(action: Operation, entries: Container[]) {
    show('')
    if (containerActions(user, entries).includes(action)) setPlan({ action, items: entries })
  }
  async function execute() {
    if (!plan) return
    const errors: string[] = []
    for (const item of plan.items) {
      if (useApp.getState().profile?.user.id !== user.id) return
      const current = (inspect ? items : visible).find((entry) => identity(entry) === identity(item))
      try {
        if (!current || current.status !== item.status || !containerActions(user, [current]).includes(plan.action))
          throw new Error('容器状态已变更，请刷新核对')
        await runContainerAction(item, plan.action)
      } catch (error) {
        errors.push(`${byHost.get(item.serverId)?.name} / ${item.name} · ${message(error)}`)
      }
    }
    select([])
    setPlan(undefined)
    report(errors)
    if (!errors.length) {
      notify(`已${operations[plan.action]} ${plan.items.length} 个容器`)
      if (detail && plan.action === 'remove') {
        open('')
        closeInitial()
      }
    }
    reload()
  }
  function menuFor(item: Container, actions: Operation[]) {
    function visit(next: DetailTab) {
      setTab(next)
      open(identity(item))
      show('')
    }
    return <ContainerMenu actions={actions} prepare={(op) => prepare(op, [item])} view={visit} />
  }
  const bulk = containerActions(user, checked, true)
  const rows = visible.map((item) => {
    const key = identity(item)
    const actions = containerActions(user, [item])
    return (
      <ContainerRow
        key={key}
        item={item}
        host={byHost.get(item.serverId)!}
        grid={grid}
        checked={selected.includes(key)}
        toggle={all || restart ? () => select(toggle(selected, key)) : undefined}
        inspect={() => {
          show('')
          setTab('overview')
          open(key)
        }}
        actions={actions}
        prepare={(action) => prepare(action, [item])}
        menu={menu === key && menuFor(item, actions)}
        onMenu={() => show(menu === key ? '' : key)}
      />
    )
  })
  const empty = <div className="dk-empty">当前筛选条件下暂无容器</div>
  return (
    <>
      {detail && host ? (
        <Inspector
          item={detail}
          host={host}
          initial={tab}
          onClose={() => {
            open('')
            closeInitial()
          }}
          actions={containerActions(user, [detail])}
          prepare={(action) => prepare(action, [detail])}
        />
      ) : (
        <>
          <div className="dk-toolbar">
            <div className="dk-filter-row" role="group" aria-label="状态筛选">
              {Object.entries(filters).map(([key, meta]) => {
                const count = byStatus(key).length
                return (
                  <button
                    key={key}
                    className={`dk-filter-pill ${key === status ? 'active' : ''} ${key === 'exited' && count ? 'is-alert' : ''}`}
                    aria-pressed={key === status}
                    aria-label={`${meta.label} ${count}`}
                    onClick={() => filter(key)}
                  >
                    {meta.tone && <span className={`dk-filter-dot is-${meta.tone}`} />}
                    <span>{meta.label}</span>
                    <span className="dk-filter-cnt mono">{count}</span>
                  </button>
                )
              })}
            </div>
            <div className="dk-toolbar-right">
              <div className="dk-view-switch" role="group" aria-label="视图切换">
                {[true, false].map((value) => (
                  <button
                    key={String(value)}
                    className={`dk-view-btn ${grid === value ? 'active' : ''}`}
                    aria-pressed={grid === value}
                    onClick={() => changeView(value)}
                  >
                    <Icon name={value ? 'grid_view' : 'view_list'} />
                    <span>{value ? '网格' : '列表'}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          {!!checked.length && (
            <div className="dk-batch-bar">
              <div className="dk-batch-head">
                <div className="dk-batch-info">
                  <span className="dk-batch-badge mono">{checked.length}</span>
                  <span>已选中当前列表 {checked.length} 个容器</span>
                </div>
                <button className="dk-batch-clear" onClick={() => select([])}>
                  <Icon name="close" />
                  <span>清空</span>
                </button>
              </div>
              <div className="dk-batch-actions">
                {bulk.map((action) => (
                  <button
                    key={action}
                    className={`dk-batch-btn ${['start', 'restart'].includes(action) ? 'is-primary' : ''}`}
                    aria-label={`批量${operations[action]}`}
                    onClick={() => prepare(action, checked)}
                  >
                    <Icon name={action === 'stop' ? 'stop' : icons[action]} />
                    <span>{operations[action]}</span>
                  </button>
                ))}
                {!bulk.length && <small>请选择可执行相同操作的容器</small>}
              </div>
            </div>
          )}
          {grid ? (
            <div className="dk-card-grid">{rows.length ? rows : empty}</div>
          ) : (
            <div className="dk-table">
              <div className="dk-list-shell">
                <div className="dk-list-head">
                  <div className="dk-col-check">
                    {(all || restart) && (
                      <md-checkbox
                        aria-label="全选当前列表"
                        checked={!!rows.length && checked.length === rows.length}
                        indeterminate={!!checked.length && checked.length < rows.length}
                        onChange={() => select(checked.length === rows.length ? [] : visible.map(identity))}
                      />
                    )}
                  </div>
                  <div>容器 / 主机</div>
                  <div>状态</div>
                  <div>镜像</div>
                  <div>端口映射</div>
                  <div>CPU / 内存</div>
                  <div>操作</div>
                </div>
                <div className="dk-list-body">{rows.length ? rows : empty}</div>
              </div>
            </div>
          )}
        </>
      )}
      {plan && (
        <Confirm
          title={`确认${operations[plan.action]} ${plan.items.length} 个容器`}
          confirm={`确认${operations[plan.action]}`}
          onClose={() => setPlan(undefined)}
          onConfirm={execute}
          danger={['stop', 'kill', 'remove', 'restart'].includes(plan.action)}
        >
          <OperationNotice action={plan.action} items={plan.items} />
          {plan.items.map((item) => (
            <div key={identity(item)} className="spread">
              <div className="grow">
                <h4>{item.name}</h4>
                <p className="muted">
                  {byHost.get(item.serverId)?.name} · {item.image}
                </p>
              </div>
              <ContainerStatus item={item} />
            </div>
          ))}
        </Confirm>
      )}
      {!!failures.length && (
        <Panel title={`${failures.length} 个操作失败`} kind="dialog" onClose={() => report([])}>
          <div className="panel-body stack">
            {failures.map((text) => (
              <p key={text} className="critical">
                {text}
              </p>
            ))}
          </div>
        </Panel>
      )}
    </>
  )
}
