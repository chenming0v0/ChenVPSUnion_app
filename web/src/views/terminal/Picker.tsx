import { useRef, useState, type KeyboardEvent } from 'react'
import { segment } from '../../api/client'
import { useMobile, useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { DockerInfo, Server } from '../../api/types'
import { AsyncState, Chip, Empty, ErrorText, Panel } from '../../components/Common'
import { searchText } from '../../components/format'
import { Icon, Select } from '../../components/md'
import { navigate, useProfile, useServers } from '../../stores/app'
import { hasSsh, openTab, useTerminal } from '../../stores/terminal'
import { identity, states, useDocker } from '../docker/data'
import './desktop-picker.css'

function matching(hosts: Server[], text: string) {
  const input = text.trim()
  if (!/^ssh\s/i.test(input))
    return hosts.filter((host) => searchText(input, host.name, host.ip, host.region, host.username))
  const parsed = /^ssh\s+(?:-p\s*(\d+)\s+)?(?:([^\s@]+)@)?(\[[^\]]+\]|[^\s]+)(?:\s+-p\s*(\d+))?$/i.exec(input)
  if (!parsed || (parsed[1] && parsed[4])) return []
  const [, first, user, target, last] = parsed
  const address = target.replace(/^\[|\]$/g, '').toLowerCase()
  const port = first || last
  return hosts.filter(
    (host) =>
      (!port || host.port === Number(port)) &&
      (!user || user === host.username) &&
      [host.ip, host.name].some((value) => value.toLowerCase() === address),
  )
}
export function HostOptions({ hosts }: { hosts: Server[] }) {
  return (
    <div className="term-hosts">
      {hosts.map((host) => (
        <button key={host.id} type="button" className="list-action" onClick={() => openTab(host)}>
          <Icon name="terminal" />
          <span className="grow">
            <span className="break">{host.name}</span>
            <code className="break">
              {host.username}@{host.ip}:{host.port}
            </code>
          </span>
        </button>
      ))}
      {!hosts.length && <Empty icon="terminal" title="暂无匹配的 SSH 主机" />}
    </div>
  )
}
function ExecPicker() {
  const hosts = useServers().filter((host) => host.mode === 'agent' && host.status === 'online')
  const [id, select] = useState(hosts[0]?.id ?? '')
  const [shell, setShell] = useState('/bin/sh')
  const host = hosts.find((item) => item.id === id)
  const data = useRemote<DockerInfo>(host ? `/docker/${segment(host.id)}` : null)
  const running = data.data?.containers?.filter((item) => item.status === 'running') ?? []
  if (!hosts.length) return <Empty title="暂无在线探针主机" />
  return (
    <>
      <Select label="宿主机" value={id} onValue={select}>
        {hosts.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </Select>
      <Select label="Shell" value={shell} onValue={setShell}>
        <option>/bin/sh</option>
        <option>/bin/bash</option>
      </Select>
      <AsyncState value={data} />
      {host &&
        running.map((container) => (
          <button className="list-action" key={container.id} onClick={() => openTab(host, container, shell)}>
            <Icon name="deployed_code" />
            {container.name}
            <Icon name="chevron_right" />
          </button>
        ))}
      {data.data && !running.length && <Empty title="没有运行中的容器" />}
    </>
  )
}
export function Picker() {
  return useMobile() ? <CompactPicker /> : <DesktopPicker />
}
interface RowProps {
  name: string
  address: string
  icon: string
  tone?: string
  badge?: string
  featured?: boolean
  disabled?: boolean
  onClick: () => void
}
function PickerRow({ name, address, icon, tone, badge, featured, disabled, onClick }: RowProps) {
  return (
    <button
      type="button"
      className={`d-term-picker-item${featured ? ' featured' : ''}`}
      disabled={disabled}
      title={`${name} · ${address}`}
      onClick={onClick}
    >
      <span className={`d-term-picker-ico ${tone ?? ''}`}>
        <Icon name={icon} />
      </span>
      <span className="d-term-picker-name">
        <span className="ellipsis">{name}</span>
        {badge && <span className="d-term-default-badge">{badge}</span>}
      </span>
      <span className="d-term-picker-addr ellipsis">{address}</span>
    </button>
  )
}
function sshIcon(host: Server) {
  const os = host.metrics?.os ?? ''
  if (/^alpine/i.test(os)) return 'landscape'
  if (/^(android|local)/i.test(os)) return 'terminal'
  return 'dns'
}
function DesktopPicker() {
  const { user, settings } = useProfile()
  const servers = useServers()
  const ssh = can(user, 'bash:exec')
  const exec = can(user, 'docker:all')
  const savedTab = useTerminal((state) => state.pickerTab)
  const recentIds = useTerminal((state) => state.recentSsh)
  const tab = !ssh ? 'docker' : !exec && savedTab === 'docker' ? 'all' : savedTab
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [query, search] = useState('')
  const [error, report] = useState('')
  const [shell, setShell] = useState('/bin/sh')
  const [hostId, selectHost] = useState('')
  const hosts = ssh ? matching(servers.filter(hasSsh), query) : []
  const recent = recentIds.flatMap((id) => hosts.filter((host) => host.id === id))
  const showDefault = tab === 'all' && !query.trim() && hosts.length > 0
  const primary = hosts.find((host) => host.id === settings.defaultServerId)
  const results = tab === 'recent' ? recent : hosts
  const rows = results.filter((host) => !showDefault || host !== primary)
  const agents = servers.filter((host) => host.mode === 'agent' && host.status === 'online')
  const { records, loading, reload } = useDocker(agents, !!exec)
  const selectedHost = agents.find((host) => host.id === hostId)
  const inventory = new Map(records.map((record) => [record.serverId, record.data?.containers]))
  const failed = records.some((record) => record.error)
  const containers = agents
    .flatMap((host) => {
      if (tab === 'docker' && selectedHost && host !== selectedHost) return []
      return (inventory.get(host.id) ?? [])
        .filter((item) => searchText(query, item.name, item.image, host.name))
        .map((item) => ({ host, item, running: item.status === 'running' && !item.restarting }))
    })
    .sort((a, b) => Number(b.running) - Number(a.running))
  const preview = tab === 'docker' ? containers : containers.slice(0, query.trim() ? 20 : 6)
  const close = () => useTerminal.setState({ picker: false })
  function resetList() {
    report('')
    list.current?.scrollTo(0, 0)
  }
  function submit() {
    if (!query.trim()) return report(tab === 'docker' ? '请先输入容器名' : '请先输入主机或 SSH 命令')
    if (tab === 'docker') {
      if (loading || failed || containers.length !== 1 || !containers[0].running)
        return report('请从列表选择运行中的容器')
      const { host, item } = containers[0]
      openTab(host, item, shell)
    } else if (results.length === 1) openTab(results[0])
    else report(results.length ? '匹配到多台主机，请从列表选择' : '请核对已配置的主机地址、用户名和端口')
  }
  function move(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || !['ArrowDown', 'ArrowUp'].includes(event.key)) return
    const items = Array.from(list.current!.querySelectorAll<HTMLButtonElement>('.d-term-picker-item:enabled'))
    const index = items.indexOf(event.target as HTMLButtonElement)
    if (index < 0 && event.target !== input.current) return
    event.preventDefault()
    const next =
      index < 0 && event.key === 'ArrowUp' ? items.length - 1 : index + (event.key === 'ArrowDown' ? 1 : -1)
    const destination = items[next] ?? input.current
    destination?.focus()
  }
  function chip(id: typeof savedTab, label: string, count: number) {
    return (
      <button
        type="button"
        className={`d-term-picker-tab ${id}`}
        aria-pressed={id === tab}
        onClick={() => {
          useTerminal.setState({ pickerTab: id })
          resetList()
          input.current?.focus()
        }}
      >
        {label} <span>{count}</span>
      </button>
    )
  }
  function hostRow(host: Server, featured = false) {
    const pending = host.status === 'pending' || host.status === 'connecting'
    return (
      <PickerRow
        key={host.id}
        name={host.name}
        icon={sshIcon(host)}
        tone={host.status === 'offline' ? 'err' : pending ? 'warn' : 'ok'}
        address={`${host.username}@${host.ip}${host.port !== 22 ? `:${host.port}` : ''}`}
        badge={host === primary ? '默认' : undefined}
        featured={featured}
        onClick={() => openTab(host)}
      />
    )
  }
  return (
    <Panel title="选择终端" kind="palette" className="terminal-picker d-term-picker-card" onClose={close}>
      <form
        className="d-term-picker-search"
        onKeyDown={move}
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <Icon name="search" />
        <input
          ref={input}
          data-focus=""
          type="text"
          role="searchbox"
          aria-label={tab === 'docker' ? '搜索 Docker 容器' : '搜索主机或输入 SSH 命令'}
          placeholder={
            tab === 'docker'
              ? '搜索 Docker 容器、镜像或宿主机...'
              : '搜索 SSH 主机，或输入 ssh root@host -p 22 回车直连...'
          }
          value={query}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="none"
          enterKeyHint="go"
          onChange={(event) => {
            search(event.target.value)
            resetList()
          }}
        />
        <button type="button" className="d-term-picker-esc" onClick={close}>
          esc
        </button>
      </form>
      <div className="d-term-picker-tabs">
        {ssh && chip('all', '全部', hosts.length)}
        {ssh && chip('recent', '最近', recent.length)}
        {exec && chip('docker', '容器 Bash', containers.length)}
        {exec && tab === 'docker' && (
          <>
            <select
              aria-label="宿主机"
              value={selectedHost?.id ?? ''}
              onChange={(e) => {
                selectHost(e.target.value)
                resetList()
              }}
            >
              <option value="">全部宿主机</option>
              {agents.map((host) => (
                <option key={host.id} value={host.id}>
                  {host.name}
                </option>
              ))}
            </select>
            <select aria-label="Shell" value={shell} onChange={(e) => setShell(e.target.value)}>
              <option>/bin/sh</option>
              <option>/bin/bash</option>
            </select>
          </>
        )}
      </div>
      <ErrorText text={error} />
      <div className="d-term-picker-list" ref={list} onKeyDown={move} aria-busy={loading}>
        {showDefault && (
          <>
            <div className="d-term-picker-group-label">默认部署宿主机</div>
            {primary ? (
              hostRow(primary, true)
            ) : (
              <PickerRow
                icon="dns"
                name="配置默认宿主机"
                badge="未设置"
                address="前往系统设置 →"
                featured
                onClick={() => {
                  close()
                  navigate('settings')
                }}
              />
            )}
          </>
        )}
        {ssh && tab !== 'docker' && (
          <>
            <div className="d-term-picker-group-label">{tab === 'recent' ? '最近连接' : 'SSH 主机'}</div>
            {rows.map((host) => hostRow(host))}
            {!rows.length && (
              <div className="d-term-picker-empty">
                {tab === 'recent' && !query ? '暂无最近连接' : '没有匹配的 SSH 主机'}
              </div>
            )}
          </>
        )}
        {exec && tab !== 'recent' && (tab === 'docker' || !!preview.length || loading || failed) && (
          <>
            <div className="d-term-picker-group-label">Docker 容器 Bash</div>
            {preview.map(({ host, item, running }) => (
              <PickerRow
                key={identity(item)}
                name={item.name}
                icon="deployed_code"
                tone={running ? 'docker' : 'err'}
                address={`${host.name} · ${running ? shell : item.restarting ? '重启中' : states[item.status].label}`}
                disabled={!running}
                onClick={() => openTab(host, item, shell)}
              />
            ))}
            {loading ? (
              <div className="d-term-picker-empty">正在读取容器…</div>
            ) : (
              !preview.length && <div className="d-term-picker-empty">没有匹配的 Docker 容器</div>
            )}
            {failed && <ErrorText text="部分宿主机的容器读取失败" retry={reload} />}
          </>
        )}
      </div>
    </Panel>
  )
}
function CompactPicker() {
  const hosts = useServers().filter(hasSsh)
  const { user } = useProfile()
  const [query, search] = useState('')
  const [error, setError] = useState('')
  const [exec, choose] = useState(!can(user, 'bash:exec'))
  const results = matching(hosts, query)
  function connect() {
    if (results.length === 1) openTab(results[0])
    else setError(results.length ? '匹配到多台主机，请从列表选择' : '请核对已配置的主机地址、用户名和端口')
  }
  return (
    <Panel
      title="选择终端"
      kind="palette"
      className="terminal-picker"
      onClose={() => useTerminal.setState({ picker: false })}
    >
      <div className="panel-body stack">
        {can(user, 'docker:all') && can(user, 'bash:exec') && (
          <div className="pills">
            <Chip active={!exec} onClick={() => choose(false)}>
              SSH 主机
            </Chip>
            <Chip active={exec} onClick={() => choose(true)}>
              容器 Exec
            </Chip>
          </div>
        )}
        {exec ? (
          <ExecPicker />
        ) : (
          <>
            <form
              onSubmit={(event) => {
                event.preventDefault()
                connect()
              }}
            >
              <input
                data-focus=""
                type="search"
                aria-label="搜索主机或输入 SSH 命令"
                placeholder="搜索主机或输入 ssh user@host -p 22"
                value={query}
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="none"
                enterKeyHint="go"
                onChange={(event) => {
                  search(event.target.value)
                  setError('')
                }}
              />
            </form>
            <ErrorText text={error} />
            <HostOptions hosts={results} />
          </>
        )}
      </div>
    </Panel>
  )
}
