import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { message } from '../../api/client'
import { can } from '../../api/permissions'
import type { Container, Server } from '../../api/types'
import { Confirm, Panel } from '../../components/Common'
import { toggle } from '../../components/format'
import { parseQuery } from '../../components/search-engine'
import { scoreContainer } from '../../components/search-helpers'
import { Icon } from '../../components/md'
import { notify, useApp, useProfile } from '../../stores/app'
import { identity, operations, runAction, type Operation } from './data'
import { Meter, metrics, runtime, splitImage, statuses, statusOf } from './MobileParts'
import { MobileDetail, type DetailTab } from './MobileDetail'

const icons = {
  start: 'play_circle',
  stop: 'pause_circle',
  restart: 'restart_alt',
  unpause: 'play_arrow',
  pause: 'pause',
  remove: 'delete',
}
const tones = { start: 'ok', stop: 'warn', restart: 'ok', unpause: 'ok', pause: 'warn', remove: 'danger' }
function Ports({ values }: { values: string[] }) {
  const row = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(values.length)
  useLayoutEffect(() => {
    const node = row.current
    if (!node) return
    function measure() {
      if (!node) return
      const tags = [...node.querySelectorAll<HTMLElement>('.dk-port-measure span')]
      const gap = parseFloat(getComputedStyle(node).columnGap) || 0
      let width = 0
      let count = 0
      for (const tag of tags) {
        width += tag.getBoundingClientRect().width + (count ? gap : 0)
        if (width > node.clientWidth) break
        count++
      }
      const more = node.querySelector<HTMLElement>('.is-more')!
      if (
        count < values.length &&
        count > 0 &&
        tags[count - 1].offsetLeft + tags[count - 1].offsetWidth + gap + more.offsetWidth > node.clientWidth
      )
        count--
      setVisible(count)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    observer.observe(node.firstElementChild!)
    observer.observe(node.lastElementChild!)
    measure()
    return () => observer.disconnect()
  }, [values])
  if (!values.length) return <span className="dk-port-empty">无端口映射</span>
  const tags = values.map((port, i) => (
    <span key={i} className="dk-port-tag mono">
      {port}
    </span>
  ))
  return (
    <div ref={row} className="dk-port-tags">
      <div className="dk-port-measure" aria-hidden>
        {tags}
      </div>
      {tags.slice(0, visible)}
      <span
        className="dk-port-tag is-more mono"
        style={visible >= values.length ? { position: 'absolute', visibility: 'hidden' } : undefined}
      >
        +{values.length - visible}
      </span>
    </div>
  )
}
function Menu({
  actions,
  prepare,
  view,
  detail,
}: {
  actions: Operation[]
  prepare: (op: Operation) => void
  view: (tab: DetailTab) => void
  detail: boolean
}) {
  const { user } = useProfile()
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const menu = ref.current!
    const rect = menu.getBoundingClientRect()
    if (rect.bottom > window.innerHeight - 90) {
      const row = menu.parentElement!.getBoundingClientRect()
      if (row.top - rect.height > 64) menu.classList.add('above')
      else menu.scrollIntoView({ block: 'center' })
    }
  }, [])
  return (
    <div ref={ref} className={`dk-action-menu${detail ? ' dk-detail-menu' : ''}`}>
      {!detail && can(user, 'docker:all') && (
        <button className="dk-menu-item accent" onClick={() => view('exec')}>
          <Icon name="terminal" />
          <span>进入终端 (Exec)</span>
        </button>
      )}
      {actions
        .filter((op) => op !== 'remove')
        .map((op) => (
          <button key={op} className={`dk-menu-item ${tones[op]}`} onClick={() => prepare(op)}>
            <Icon name={icons[op]} />
            <span>
              {op === 'unpause' ? '恢复运行' : detail && op === 'pause' ? '暂停容器' : operations[op]}
            </span>
          </button>
        ))}
      {!detail && (
        <>
          {!!actions.length && <div className="dk-menu-divider" />}
          <button className="dk-menu-item" onClick={() => view('logs')}>
            <Icon name="description" />
            查看日志
          </button>
          <button className="dk-menu-item" onClick={() => view('overview')}>
            <Icon name="search" />
            查看详情
          </button>
        </>
      )}
      {actions.includes('remove') && (
        <button className="dk-menu-item danger" onClick={() => prepare('remove')}>
          <Icon name="delete" />
          删除容器
        </button>
      )}
    </div>
  )
}
interface Props {
  items: Container[]
  hosts: Server[]
  search: string
  status: string
  grid: boolean
  reload: () => void
  detail?: Container
  open: (key: string) => void
  loading: boolean
}
export function Containers({ items, hosts, search, status, grid, reload, detail, open, loading }: Props) {
  const { user } = useProfile()
  const all = can(user, 'docker:all')
  const restart = can(user, 'docker:restart')
  const [selected, select] = useState<string[]>([])
  const [menu, show] = useState('')
  const [tab, setTab] = useState<DetailTab>('overview')
  const [plan, setPlan] = useState<{ action: Operation; items: Container[] }>()
  const [failures, report] = useState<string[]>([])
  const byId = new Map(hosts.map((host) => [host.id, host]))
  const parsed = parseQuery(search)
  const scored = items
    .map((item) => {
      const host = byId.get(item.serverId)
      if (!host || (status && statusOf(item) !== status)) return null
      const score = scoreContainer(item, host, parsed)
      return score === null ? null : { item, score }
    })
    .filter((entry): entry is { item: Container; score: number } => entry !== null)
  if (parsed.terms.length) scored.sort((a, b) => b.score - a.score)
  const visible = scored.map((entry) => entry.item)
  const checked = visible.filter((item) => selected.includes(identity(item)))
  useEffect(() => {
    if (selected.length > checked.length) {
      select(checked.map(identity))
      notify(`已取消选择 ${selected.length - checked.length} 个不可见容器`)
    }
  }, [checked, selected])
  useEffect(() => {
    if (!menu) return
    function outside(event: Event) {
      if (!(event.target as Element).closest('.dk-action-menu,.dk-more-btn')) show('')
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') show('')
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [menu])
  function actionsFor(list: Container[]) {
    return (['stop', 'start', 'restart', 'pause', 'unpause', 'remove'] as Operation[]).filter(
      (action) =>
        (all || (restart && action === 'restart')) &&
        list.length &&
        list.every((item) => (statuses[statusOf(item)].actions as Operation[]).includes(action)),
    )
  }
  function prepare(action: Operation, entries: Container[]) {
    show('')
    setPlan({ action, items: entries })
  }
  async function execute() {
    if (!plan) return
    const errors: string[] = []
    for (const item of plan.items) {
      if (useApp.getState().profile?.user.id !== user.id) return
      const current = (detail ? [detail] : visible).find((entry) => identity(entry) === identity(item))
      try {
        if (!current || statusOf(current) !== statusOf(item) || !actionsFor([current]).includes(plan.action))
          throw new Error('主机或容器状态已变化，请刷新核对')
        await runAction(item.serverId, 'containers', item.id, plan.action)
      } catch (error) {
        errors.push(`${byId.get(item.serverId)?.name} / ${item.name} · ${message(error)}`)
      }
    }
    select([])
    setPlan(undefined)
    report(errors)
    if (!errors.length) {
      notify(`已${operations[plan.action]} ${plan.items.length} 个容器`)
      if (detail && plan.action === 'remove') open('')
    }
    reload()
  }
  function view(item: Container, next: DetailTab) {
    show('')
    setTab(next)
    open(identity(item))
  }
  function menuFor(item: Container, actions: Operation[]) {
    return (
      menu === identity(item) && (
        <Menu
          actions={actions}
          detail={!!detail}
          prepare={(op) => prepare(op, [item])}
          view={(next) => view(item, next)}
        />
      )
    )
  }
  const bulk = actionsFor(checked)
  const allSelected = checked.length === visible.length
  const detailActions = detail ? actionsFor([detail]) : []
  const extra = detailActions.filter((op) => ['pause', 'unpause', 'remove'].includes(op))
  return (
    <>
      {detail ? (
        <MobileDetail
          item={detail}
          host={byId.get(detail.serverId)!}
          tab={tab}
          setTab={setTab}
          close={() => {
            show('')
            open('')
          }}
        >
          {detailActions
            .filter((op) => !extra.includes(op))
            .map((op) => (
              <button
                key={op}
                className={`dk-op-btn ${op === 'restart' ? 'tonal' : 'primary'}`}
                onClick={() => prepare(op, [detail])}
              >
                <Icon name={op === 'restart' ? 'restart_alt' : op === 'start' ? 'play_arrow' : 'stop'} />
                {operations[op]}
              </button>
            ))}
          {!!extra.length && (
            <div className="dk-detail-more-wrap">
              <button
                className={`dk-op-btn subtle dk-more-btn${menu ? ' active' : ''}`}
                aria-label="更多操作"
                aria-expanded={!!menu}
                onClick={() => show(menu ? '' : identity(detail))}
              >
                <Icon name="more_horiz" />
                更多
              </button>
              {menuFor(detail, extra)}
            </div>
          )}
        </MobileDetail>
      ) : (
        <>
          {!!checked.length && (
            <div className="dk-batch-bar is-mobile">
              <div className="dk-batch-head">
                <div className="dk-batch-info">
                  <span className="dk-batch-badge mono">{checked.length}</span>
                  <span>已选中当前列表 {checked.length} 个容器</span>
                </div>
                <button className="dk-batch-clear" onClick={() => select([])}>
                  <Icon name="close" />
                  清空
                </button>
              </div>
              <div className="dk-batch-actions">
                {!allSelected && (
                  <button className="dk-batch-btn" onClick={() => select(visible.map(identity))}>
                    全选
                  </button>
                )}
                {bulk.map((op) => (
                  <button
                    key={op}
                    className={`dk-batch-btn${tones[op] === 'ok' ? ' is-primary' : ''}`}
                    onClick={() => prepare(op, checked)}
                  >
                    <Icon name={icons[op]} />
                    {operations[op]}
                  </button>
                ))}
                {!bulk.length && <small>请选择可执行相同操作的容器</small>}
              </div>
            </div>
          )}
          <div className={grid ? 'dk-card-list' : 'dk-list-shell is-mobile'}>
            {!loading && !visible.length && <div className="dk-empty">当前筛选条件下暂无容器</div>}
            {visible.map((item) => {
              const key = identity(item)
              const host = byId.get(item.serverId)!
              const state = statuses[statusOf(item)]
              const selectedNow = selected.includes(key)
              const [repo, tag] = splitImage(item.image)
              const usage = metrics(item, host)
              const age = runtime(item)
              const inspect = () => view(item, 'overview')
              const check = (all || restart) && (
                <md-checkbox
                  className="dk-card-check"
                  checked={selectedNow}
                  aria-label={`选择 ${item.name}`}
                  onChange={() => select(toggle(selected, key))}
                />
              )
              const more = (
                <button
                  className="dk-more-btn"
                  title="更多操作"
                  aria-label={`管理 ${item.name}`}
                  aria-expanded={menu === key}
                  onClick={() => show(menu === key ? '' : key)}
                >
                  <Icon name="more_horiz" />
                </button>
              )
              const icon = (
                <span className={`dk-container-ico is-${state.tone}${grid ? '' : ' is-sm'}`}>
                  <Icon name="deployed_code" />
                  <span className="dk-dot" style={{ background: 'currentColor' }} />
                </span>
              )
              const title = (
                <span className={grid ? 'dk-title-clickable' : 'dk-list-name-wrap'}>
                  <span className="dk-title-line">
                    <span className="dk-name">{item.name}</span>
                    <span className={`status-pill ${state.tone} dk-pill-sm`}>
                      {item.restarting ? '重启中' : state.label}
                    </span>
                  </span>
                  <span className="dk-host-line">
                    <span className={grid ? 'dk-host-tag' : ''}>
                      {grid && <Icon name="dns" />}
                      {host.name}
                    </span>
                    {age && (
                      <>
                        <span className="dk-sep">·</span>
                        <span className="mono">{age}</span>
                      </>
                    )}
                    {grid ? (
                      item.project && (
                        <>
                          <span className="dk-sep">·</span>
                          <span className="dk-project-tag">{item.project}</span>
                        </>
                      )
                    ) : (
                      <>
                        <span className="dk-sep">·</span>
                        <span className="mono">
                          {usage[0].value} / {usage[1].value}
                        </span>
                      </>
                    )}
                  </span>
                </span>
              )
              return (
                <article
                  key={key}
                  className={`${grid ? 'dk-card dk-container-card' : 'dk-list-row'} is-tone-${state.tone}${selectedNow ? ' is-selected' : ''}${menu === key ? ' menu-open' : ''}`}
                >
                  {grid ? (
                    <>
                      <div className="dk-card-head">
                        <div className="dk-card-title-wrap">
                          {check}
                          <button
                            className="dk-card-title-wrap dk-title-clickable"
                            aria-label={`查看容器 ${item.name}`}
                            onClick={inspect}
                          >
                            {icon}
                            {title}
                          </button>
                        </div>
                        {more}
                      </div>
                      <div className="dk-meta-panel" onClick={inspect}>
                        <div className="dk-meta-line">
                          <md-icon className="dk-meta-ico">layers</md-icon>
                          <div className="dk-image-badge-wrap">
                            <span className="dk-img-repo mono">{repo}</span>
                            {tag && <span className="dk-img-tag mono">{tag}</span>}
                          </div>
                        </div>
                        <div className="dk-meta-line">
                          <md-icon className="dk-meta-ico">lan</md-icon>
                          <Ports values={item.ports ?? []} />
                        </div>
                      </div>
                      <div className="dk-metrics-foot" onClick={inspect}>
                        {usage.map((metric) => (
                          <div className="dk-metric-item" key={metric.label}>
                            <div className="dk-metric-top">
                              <span className="dk-metric-label">{metric.label}</span>
                              <span className="dk-metric-val mono">
                                {metric.value}
                                {metric.total && (
                                  <>
                                    {' '}
                                    <span className="dk-metric-sub">/ {metric.total}</span>
                                  </>
                                )}
                              </span>
                            </div>
                            <Meter {...metric} />
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="dk-col-check">{check}</div>
                      <button
                        className="dk-col-name dk-title-clickable"
                        aria-label={`查看容器 ${item.name}`}
                        onClick={inspect}
                      >
                        {icon}
                        {title}
                      </button>
                      <div className="dk-col-act">{more}</div>
                    </>
                  )}
                  {menuFor(item, actionsFor([item]))}
                </article>
              )
            })}
          </div>
        </>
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
            <div key={identity(item)}>
              <h4>{item.name}</h4>
              <p className="muted">
                {byId.get(item.serverId)?.name} · {item.image} · {statuses[statusOf(item)].label}
              </p>
            </div>
          ))}
        </Confirm>
      )}
      {!!failures.length && (
        <Panel kind="dialog" title={`${failures.length} 个操作失败`} onClose={() => report([])}>
          <div className="panel-body stack">
            {failures.map((error, i) => (
              <p className="critical" key={i}>
                {error}
              </p>
            ))}
          </div>
        </Panel>
      )}
    </>
  )
}
