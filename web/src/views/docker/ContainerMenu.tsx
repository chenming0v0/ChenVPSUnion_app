import { useLayoutEffect, useRef } from 'react'
import { can } from '../../api/permissions'
import type { Container, User } from '../../api/types'
import { Icon } from '../../components/md'
import { useProfile } from '../../stores/app'
import { operations, runAction, states, type Operation } from './data'

export const icons = {
  start: 'play_circle', stop: 'pause_circle', restart: 'restart_alt', kill: 'cancel',
  unpause: 'play_arrow', pause: 'pause', remove: 'delete',
}
export const tones = {
  start: 'ok', stop: 'warn', restart: 'ok', kill: 'danger', unpause: 'ok', pause: 'warn', remove: 'danger',
}

// 强制停止和先停后删只出现在单个运行中容器的菜单，不扩展批量操作。
export function containerActions(user: User, items: Container[], bulk = false) {
  if (!items.length || items.some(item => item.restarting)) return []
  const all = can(user, 'docker:all')
  const restart = can(user, 'docker:restart')
  return (Object.keys(operations) as Operation[]).filter(action => {
    if (!all && !(restart && action === 'restart')) return false
    if (!bulk && items.length === 1 && items[0].status === 'running' && (action === 'kill' || action === 'remove')) return true
    return items.every(item => (states[item.status].actions as Operation[]).includes(action))
  })
}

export async function runContainerAction(item: Container, action: Operation) {
  if (action === 'remove' && item.status === 'running') {
    await runAction(item.serverId, 'containers', item.id, 'stop')
  }
  await runAction(item.serverId, 'containers', item.id, action)
}

export function OperationNotice({ action, items }: { action: Operation; items: Container[] }) {
  if (action === 'kill') return <p>将立即终止容器进程，未保存的数据可能丢失。</p>
  if (action === 'remove' && items.some(item => item.status === 'running')) {
    return <p>将先停止容器，再删除容器及其可写层。停止失败时不会删除。</p>
  }
  return null
}

const detailOrder: Operation[] = ['pause', 'unpause', 'kill', 'remove']
export function extraActions(actions: Operation[]) {
  return detailOrder.filter(action => actions.includes(action))
}

export function ContainerMenu({ actions, prepare, view, mobile }: {
  actions: Operation[]
  prepare: (op: Operation) => void
  view?: (tab: 'exec' | 'logs' | 'overview') => void
  mobile?: boolean
}) {
  const { user } = useProfile()
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const menu = ref.current!
    const rect = menu.getBoundingClientRect()
    if (rect.bottom > window.innerHeight - (mobile ? 90 : 12)) {
      const row = menu.parentElement!.getBoundingClientRect()
      if (mobile && row.top - rect.height > 64) menu.classList.add('above')
      else menu.scrollIntoView({ block: 'center' })
    }
  }, [mobile])
  return (
    <div ref={ref} className={`dk-action-menu${view ? '' : ' dk-detail-menu'}`}>
      {view && can(user, 'docker:all') && (
        <button className="dk-menu-item accent" onClick={() => view('exec')}>
          <Icon name="terminal" /><span>进入终端 (Exec)</span>
        </button>
      )}
      {actions.filter(op => op !== 'remove').map(op => (
        <button key={op} className={`dk-menu-item ${tones[op]}`} onClick={() => prepare(op)}>
          <Icon name={icons[op]} />
          <span>{op === 'unpause' ? '恢复运行' : !view && op === 'pause' ? '暂停容器' : operations[op]}</span>
        </button>
      ))}
      {view && <>
        {!!actions.length && <div className="dk-menu-divider" />}
        <button className="dk-menu-item" onClick={() => view('logs')}>
          <Icon name="description" /><span>查看日志</span>
        </button>
        <button className="dk-menu-item" onClick={() => view('overview')}>
          <Icon name="search" /><span>查看详情</span>
        </button>
      </>}
      {actions.includes('remove') && <>
        { (view || actions.length > 1) && <div className="dk-menu-divider" />}
        <button className="dk-menu-item danger" onClick={() => prepare('remove')}>
          <Icon name="delete" /><span>删除容器</span>
        </button>
      </>}
    </div>
  )
}
