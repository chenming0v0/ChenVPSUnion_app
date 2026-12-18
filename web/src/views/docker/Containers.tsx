import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { message } from '../../api/client'
import { can } from '../../api/permissions'
import type { Container, Server } from '../../api/types'
import { Chip, Confirm, Empty, Panel } from '../../components/Common'
import { searchText, toggle } from '../../components/format'
import { Button, Icon, IconButton } from '../../components/md'
import { notify, useApp, useProfile } from '../../stores/app'
import { ContainerDetail, ContainerStatus, Usage } from './ContainerDetail'
import { identity, operations, runAction, states, type Operation } from './data'

function Ports({ values }: { values: string[] }) {
  const row = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(values.length)
  const [dialog, show] = useState(false)
  useLayoutEffect(() => {
    const node = row.current
    if (!node) return
    const measure = () => {
      const tags = [...node.querySelectorAll<HTMLElement>('.port-measure code')]
      let width = 0
      let count = 0
      for (const tag of tags) {
        width += tag.offsetWidth + 5
        const extra = count + 1 === tags.length ? 0 : 44
        if (width + extra > node.clientWidth) break
        count++
      }
      setVisible(Math.max(1, count))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    measure()
    return () => observer.disconnect()
  }, [values])
  if (!values.length) return <small className="subtle">无端口映射</small>
  return (
    <div ref={row} className="port-chips grow">
      <div className="port-measure" aria-hidden>
        {values.map((port, i) => (
          <code key={i}>{port}</code>
        ))}
      </div>
      {values.slice(0, visible).map((port, index) => (
        <code key={index} className="ellipsis" title={port}>
          {port}
        </code>
      ))}
      {visible < values.length && (
        <button aria-label="展开全部端口" onClick={() => show(true)}>
          +{values.length - visible}
        </button>
      )}
      {dialog && (
        <Panel title="全部端口映射" kind="dialog" onClose={() => show(false)}>
          <div className="panel-body stack">
            {values.map((port, index) => (
              <code className="break" key={index}>
                {port}
              </code>
            ))}
          </div>
        </Panel>
      )}
    </div>
  )
}

interface ContainerProps {
  hosts: Server[]
  items: Container[]
  search: string
  grid: boolean
  reload: () => void
}
interface Plan {
  action: Operation
  items: Container[]
}
export function Containers({ hosts, items, search, grid, reload }: ContainerProps) {
  const { user } = useProfile()
  const target = useApp((state) => state.target)
  const [status, filter] = useState('')
  const [selected, select] = useState<string[]>([])
  const [inspect, open] = useState(
    target.containerId && target.serverId ? identity({ id: target.containerId, serverId: target.serverId }) : '',
  )
  const [menu, show] = useState<Container>()
  const [plan, setPlan] = useState<Plan>()
  const [failures, report] = useState<string[]>([])
  const all = can(user, 'docker:all')
  const restart = can(user, 'docker:restart')
  const names = new Map(hosts.map((host) => [host.id, host.name]))
  const matches = items.filter((item) =>
    searchText(search, item.name, item.image, names.get(item.serverId), ...(item.ports ?? [])),
  )
  const visible = matches.filter((item) => !status || item.status === status)
  const visibleKeys = new Set(visible.map(identity))
  const checked = visible.filter((item) => selected.includes(identity(item)))
  const detail = items.find((item) => identity(item) === inspect)
  const host = hosts.find((item) => item.id === detail?.serverId)
  useEffect(() => {
    const removed = selected.length - checked.length
    if (removed > 0) {
      select(checked.map(identity))
      notify(`已取消选择 ${removed} 个不可见容器`)
    }
  }, [checked, selected])
  function actionsFor(list: Container[]) {
    return (Object.keys(operations) as Operation[]).filter((action) => {
      if (!all && !(restart && action === 'restart')) return false
      return list.length > 0 && list.every((item) => (states[item.status].actions as Operation[]).includes(action))
    })
  }
  function prepare(action: Operation, entries: Container[]) {
    const list = entries.filter((item) => visibleKeys.has(identity(item)))
    show(undefined)
    if (list.length) setPlan({ action, items: list })
  }
  async function execute() {
    if (!plan) return
    const errors: string[] = []
    const activeUser = user.id
    for (const item of plan.items) {
      if (useApp.getState().profile?.user.id !== activeUser) return
      const id = identity(item)
      const current = visible.find((entry) => identity(entry) === id)
      try {
        if (!current || current.status !== item.status) throw new Error('主机或容器状态已变化，请刷新核对')
        await runAction(item.serverId, 'containers', item.id, plan.action)
      } catch (error) {
        errors.push(`${names.get(item.serverId)} / ${item.name} · ${message(error)}`)
      }
    }
    select([])
    setPlan(undefined)
    report(errors)
    if (!errors.length) notify(`已${operations[plan.action]} ${plan.items.length} 个容器`)
    reload()
  }
  return (
    <>
      <div className="scroll-row">
        <Chip active={!status} onClick={() => filter('')}>
          全部 {matches.length}
        </Chip>
        {Object.entries(states).map(([key, meta]) => (
          <Chip key={key} active={status === key} onClick={() => filter(key)}>
            {meta.label} {matches.filter((item) => item.status === key).length}
          </Chip>
        ))}
      </div>
      {(all || restart) && visible.length > 0 && (
        <div className="row bulk-tools">
          <label className="check">
            <input
              type="checkbox"
              checked={checked.length === visible.length}
              ref={(node) => {
                if (node) node.indeterminate = checked.length > 0 && checked.length < visible.length
              }}
              onChange={(event) => select(event.target.checked ? [...visibleKeys] : [])}
            />
            全选当前结果 · {checked.length}/{visible.length}
          </label>
          {actionsFor(checked).map((action) => (
            <Button
              variant={action === 'remove' ? 'danger' : 'tonal'}
              key={action}
              onClick={() => prepare(action, checked)}
            >
              批量{operations[action]}
            </Button>
          ))}
          {!!checked.length && !actionsFor(checked).length && (
            <small className="subtle">请选择可执行相同操作的容器</small>
          )}
        </div>
      )}
      {!visible.length && <Empty icon="deployed_code" title="没有符合条件的容器" />}
      <div className={grid ? 'card-grid' : 'docker-list'}>
        {visible.map((item) => {
          const key = identity(item)
          const chosen = selected.includes(key)
          return (
            <article key={key} className={`card container-card ${chosen ? 'chosen' : ''}`}>
              <div className="inline container-header">
                {(all || restart) && (
                  <input
                    type="checkbox"
                    aria-label={`选择 ${item.name}`}
                    checked={chosen}
                    onChange={() => select(toggle(selected, key))}
                  />
                )}
                <button className="inline grow" aria-label={`查看容器 ${item.name}`} onClick={() => open(key)}>
                  <Icon name="deployed_code" />
                  <span className="grow ellipsis">
                    <strong>{item.name}</strong>
                    <small className="ellipsis">{names.get(item.serverId)}</small>
                  </span>
                  <ContainerStatus item={item} />
                </button>
                <IconButton icon="more_horiz" label={`管理 ${item.name}`} onClick={() => show(item)} />
              </div>
              <div className="container-meta">
                <button className="inline block" onClick={() => open(key)}>
                  <Icon name="layers" />
                  <code className="ellipsis" title={item.image}>
                    {item.image}
                  </code>
                </button>
                <div className="inline">
                  <Icon name="lan" />
                  <Ports values={item.ports ?? []} />
                </div>
              </div>
              <Usage item={item} />
            </article>
          )
        })}
      </div>
      {menu && (
        <Panel title={menu.name} kind="dialog" onClose={() => show(undefined)}>
          <div className="panel-body">
            <button
              className="list-action"
              onClick={() => {
                open(identity(menu))
                show(undefined)
              }}
            >
              <Icon name="info" />
              查看详情
            </button>
            {actionsFor([menu]).map((action) => (
              <button
                key={action}
                className={`list-action ${action === 'remove' ? 'critical' : ''}`}
                onClick={() => prepare(action, [menu])}
              >
                {operations[action]}容器
              </button>
            ))}
          </div>
        </Panel>
      )}
      {plan && (
        <Confirm
          title={`确认${operations[plan.action]} ${plan.items.length} 个容器`}
          confirm={`确认${operations[plan.action]}`}
          onClose={() => setPlan(undefined)}
          onConfirm={execute}
          danger={['stop', 'remove', 'restart'].includes(plan.action)}
        >
          {plan.items.map((item) => (
            <div key={identity(item)} className="spread">
              <div className="grow">
                <h4>{item.name}</h4>
                <p className="muted">
                  {names.get(item.serverId)} · {item.image}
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
            {failures.map((text, index) => (
              <p key={index} className="critical">
                {text}
              </p>
            ))}
          </div>
        </Panel>
      )}
      {detail && host && <ContainerDetail item={detail} host={host} onClose={() => open('')} />}
    </>
  )
}
