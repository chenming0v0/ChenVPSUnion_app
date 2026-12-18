import { useEffect, useRef, useState } from 'react'
import { query } from '../../api/client'
import { useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { SearchResults } from '../../api/types'
import { Chip, Empty, ErrorText, Loading, Panel } from '../../components/Common'
import { searchText } from '../../components/format'
import { Button, Icon, IconButton } from '../../components/md'
import { navigate, useProfile, useServers, type Page } from '../../stores/app'
import { newDefault, openTab } from '../../stores/terminal'
import { routes, useAllowed } from '../account/Account'
import './search.css'

const categories = ['全部', '操作', '主机', '容器', '备忘'] as const
type Category = (typeof categories)[number]
interface Result {
  category: Category
  icon: string
  title: string
  detail: string
  open: () => void
}
export function Search({ onClose, initial = '' }: { onClose: () => void; initial?: string }) {
  const allowed = useAllowed()
  const ssh = can(useProfile().user, 'bash:exec')
  const hosts = useServers()
  const [text, setText] = useState(initial)
  const [debounced, update] = useState('')
  const [scope, select] = useState<Category>('全部')
  const [index, focus] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const value = text.trim()
  useEffect(() => {
    const id = window.setTimeout(() => update(value), 220)
    return () => window.clearTimeout(id)
  }, [value])
  const remote = useRemote<SearchResults>(
    debounced && debounced === value && scope !== '操作' ? `/search?${query({ q: debounced })}` : null,
  )
  const loading = scope !== '操作' && !!value && (value !== debounced || remote.loading)
  const items: Result[] = []
  const hostNames = new Map(hosts.map((host) => [host.id, host.name]))
  const describe = (id: string, detail: string) => [hostNames.get(id), detail].filter(Boolean).join(' · ')
  const pages: Page[] = ['servers', 'docker', 'terminal', 'notes', 'team', 'tokens', 'logs', 'settings']
  for (const page of pages.filter(allowed)) {
    const { title, icon } = routes[page]
    if (searchText(value, title))
      items.push({
        category: '操作',
        icon,
        title,
        detail: '打开页面',
        open: () => (page === 'terminal' ? newDefault() : navigate(page)),
      })
  }
  if (!value && scope !== '操作') {
    for (const server of hosts) {
      items.push({
        category: '主机',
        icon: 'dns',
        title: server.name,
        detail: server.ip,
        open: () => navigate('servers', { serverId: server.id }),
      })
    }
  }
  for (const server of remote.data?.servers ?? []) {
    items.push({
      category: '主机',
      icon: server.mode === 'ssh' ? 'terminal' : 'dns',
      title: server.name,
      detail: server.ip,
      open: () =>
        server.mode === 'ssh' && ssh
          ? openTab(server)
          : navigate('servers', { serverId: server.id }),
    })
  }
  for (const container of remote.data?.containers ?? []) {
    items.push({
      category: '容器',
      icon: 'deployed_code',
      title: container.name,
      detail: describe(container.serverId, container.image),
      open: () => navigate('docker', { serverId: container.serverId, containerId: container.id }),
    })
  }
  for (const note of remote.data?.notes ?? []) {
    items.push({
      category: '备忘',
      icon: 'description',
      title: note.title,
      detail: describe(note.serverId, note.category || '未分类'),
      open: () =>
        hosts.some((host) => host.id === note.serverId)
          ? navigate('servers', { serverId: note.serverId, noteId: note.id })
          : navigate('notes', { noteId: note.id }),
    })
  }
  const matches = items.filter((item) => scope === '全部' || item.category === scope)
  const active = Math.min(index, Math.max(0, matches.length - 1))
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [active, scope, value])
  function open(item?: Result) {
    if (!item) return
    onClose()
    item.open()
  }
  function clear() {
    setText('')
    focus(0)
    select('全部')
    input.current?.focus()
  }
  return (
    <Panel kind="palette" title="随处搜索" onClose={onClose} className="search-palette">
      <div className="search-box inline">
        <Icon name="search" />
        <input
          data-focus=""
          ref={input}
          type="text"
          aria-label="随处搜索"
          role="combobox"
          aria-controls="search-results"
          aria-expanded
          aria-activedescendant={matches.length ? `match-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="搜索主机、IP、容器或备忘"
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            focus(0)
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault()
              if (matches.length)
                focus((active + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length)
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              open(matches[active])
            }
            if (event.key === 'Tab' && !event.shiftKey) {
              event.preventDefault()
              select(categories[(categories.indexOf(scope) + 1) % categories.length])
              focus(0)
            }
          }}
        />
        {text && <IconButton icon="close" label="清空输入" onClick={clear} />}
      </div>
      <div className="panel-body search-results" ref={list}>
        {loading && <Loading label="正在搜索" />}
        <ErrorText text={remote.error} retry={remote.reload} />
        {!matches.length && !loading && !remote.error && (
          <Empty title={value ? `没有匹配「${value}」的结果` : '输入关键词开始搜索'} icon="search_off">
            {value && (
              <p className="muted">
                找到 0 台，共 {hosts.length} 台主机。可切换搜索范围或换个关键词。
              </p>
            )}
            <Button onClick={onClose}>清空搜索</Button>
          </Empty>
        )}
        <div role="listbox" id="search-results" aria-label="搜索结果">
          {matches.map((item, i) => (
            <button
              key={`${item.category}-${i}`}
              className="list-action"
              role="option"
              aria-selected={active === i}
              id={`match-${i}`}
              onClick={() => open(item)}
              onPointerMove={() => focus(i)}
            >
              <Icon name={item.icon} />
              <span className="grow break">
                {item.title}
                <small className="subtle">{item.detail}</small>
              </span>
              <small className="subtle">{item.category}</small>
            </button>
          ))}
        </div>
      </div>
      <footer className="stack">
        <div className="scroll-row">
          {categories.map((category) => (
            <Chip
              key={category}
              active={scope === category}
              onClick={() => {
                select(category)
                focus(0)
                input.current?.focus()
              }}
            >
              {category}
            </Chip>
          ))}
        </div>
        <small className="subtle desktop-only">↑↓ 选择　Enter 打开　Tab 切换分类　Esc 关闭</small>
      </footer>
    </Panel>
  )
}
