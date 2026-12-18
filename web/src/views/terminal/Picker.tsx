import { useState } from 'react'
import { segment } from '../../api/client'
import { useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { DockerInfo, Server } from '../../api/types'
import { AsyncState, Chip, Empty, ErrorText, Panel } from '../../components/Common'
import { searchText } from '../../components/format'
import { Icon, Select } from '../../components/md'
import { useProfile, useServers } from '../../stores/app'
import { hasSsh, openTab, useTerminal } from '../../stores/terminal'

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
