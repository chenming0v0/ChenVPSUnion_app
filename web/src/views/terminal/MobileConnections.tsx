import { useLayoutEffect, useRef, useState } from 'react'
import { can } from '../../api/permissions'
import type { Container, Server } from '../../api/types'
import { ErrorText, Loading } from '../../components/Common'
import { searchText } from '../../components/format'
import { Icon } from '../../components/md'
import { useProfile, useServers } from '../../stores/app'
import { hasSsh, openTab, useTerminal } from '../../stores/terminal'
import { identity, states, useDocker } from '../docker/data'
import './mobile-connections.css'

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

export function MobileConnections({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const hostList = useRef<HTMLDivElement>(null)
  const containerList = useRef<HTMLDivElement>(null)
  const recentIds = useTerminal((state) => state.recentSsh)
  const [leaving, leave] = useState(false)
  const [query, search] = useState('')
  const [error, report] = useState('')
  const [shell, setShell] = useState('/bin/sh')
  const { user } = useProfile()
  const servers = useServers()
  const ssh = can(user, 'bash:exec')
  const exec = can(user, 'docker:all')
  const hosts = ssh ? matching(servers.filter(hasSsh), query) : []
  const recent = recentIds.flatMap((id) => hosts.filter((host) => host.id === id))
  const { records, loading, reload } = useDocker(
    servers.filter((host) => host.mode === 'agent'),
    !!exec,
  )
  const containers = records
    .flatMap((record) => {
      const host = servers.find((item) => item.id === record.serverId)
      if (!host) return []
      return (record.data?.containers ?? [])
        .filter((item) => searchText(query, item.name, item.image, host.name))
        .map((item) => ({ item, host }))
    })
    .sort((a, b) => Number(b.item.status === 'running') - Number(a.item.status === 'running'))
  useLayoutEffect(() => {
    const node = dialog.current!
    // Let Material render the back button before showModal chooses its first focus target.
    const back = node.querySelector('md-icon-button')!
    void back.updateComplete.then(() => {
      if (dialog.current === node && !node.open) node.showModal()
    })
    return () => node.close()
  }, [])
  function jumpTo(section: HTMLDivElement | null) {
    section?.focus({ preventScroll: true })
    section?.scrollIntoView({ block: 'start' })
  }
  function dismiss() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) close()
    else leave(true)
  }
  function connect(host: Server, item?: Container) {
    openTab(host, item, shell)
    close()
  }
  function submit() {
    if (!query.trim()) {
      report('请先输入主机、SSH 命令或容器名')
      return
    }
    if (hosts.length === 1) connect(hosts[0])
    else if (
      !ssh &&
      containers.length === 1 &&
      containers[0].item.status === 'running' &&
      !containers[0].item.restarting
    )
      connect(containers[0].host, containers[0].item)
    else report(hosts.length ? '匹配到多台主机，请从列表选择' : '请核对主机或选择运行中的容器')
  }
  return (
    <dialog
      className={`m-term-overlay ${leaving ? 'anim-newconn-out' : 'anim-newconn'}`}
      ref={dialog}
      aria-label="选择终端"
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
      onAnimationEnd={(event) => {
        if (event.animationName === 'mTermNewConnShellOut') close()
      }}
    >
      <div className="m-newconn-wrap">
        <header className="m-newconn-top">
          <md-icon-button type="button" onClick={dismiss} aria-label="返回">
            <Icon name="arrow_back" />
          </md-icon-button>
          <span className="m-newconn-title">连接服务器</span>
          {exec ? (
            <md-icon-button type="button" aria-label="刷新容器" onClick={reload}>
              <Icon name="refresh" />
            </md-icon-button>
          ) : (
            <span className="m-newconn-spacer" />
          )}
        </header>
        <div className="m-newconn-body">
          <form
            className="m-term-quickbar"
            onSubmit={(event) => {
              event.preventDefault()
              submit()
            }}
          >
            <Icon name="terminal" />
            <input
              type="text"
              role="searchbox"
              aria-label={ssh ? '搜索主机或输入 SSH 命令' : '搜索 Docker 容器'}
              placeholder={ssh ? '搜索主机或输入 ssh user@host -p 22' : '搜索 Docker 容器'}
              value={query}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="go"
              onChange={(event) => {
                search(event.target.value)
                report('')
              }}
            />
            <button type="submit" className="m-term-connect-btn">
              连接
            </button>
          </form>
          <ErrorText text={error} />
          {(exec || (ssh && !query.trim())) && (
            <div className="m-newconn-group">
              {ssh && !query.trim() && (
                <button className="m-newconn-item" onClick={() => jumpTo(hostList.current)}>
                  <span className="m-term-os-badge local"><Icon name="terminal" /></span>
                  <span>
                    <span className="m-newconn-item-title">SSH 终端</span>
                    <span className="m-newconn-item-sub">选择已配置的服务器</span>
                  </span>
                </button>
              )}
              {exec && !query.trim() && (
                <button className="m-newconn-item" onClick={() => jumpTo(containerList.current)}>
                  <span className="m-term-os-badge"><Icon name="deployed_code" /></span>
                  <span>
                    <span className="m-newconn-item-title">Docker 容器</span>
                    <span className="m-newconn-item-sub">进入运行中的容器</span>
                  </span>
                </button>
              )}
              {exec && (
                <label className="m-newconn-item m-newconn-shell">
                  <span className="m-term-os-badge local"><Icon name="tune" /></span>
                  <span className="grow">
                    <span className="m-newconn-item-title">容器 Shell</span>
                    <span className="m-newconn-item-sub">用于新连接</span>
                  </span>
                  <select aria-label="容器 Shell" value={shell} onChange={(event) => setShell(event.target.value)}>
                    <option>/bin/sh</option>
                    <option>/bin/bash</option>
                  </select>
                </label>
              )}
            </div>
          )}
          {!!recent.length && !query.trim() && (
            <>
              <div className="m-newconn-sec">最近连接</div>
              <div className="m-newconn-group">
                {recent.map((host) => (
                  <button key={host.id} className="m-newconn-item" onClick={() => connect(host)}>
                    <span className="m-term-os-badge ssh"><Icon name="dns" /></span>
                    <span className="grow">
                      <span className="m-newconn-item-title">{host.name}</span>
                      <span className="m-newconn-item-sub">ssh {host.username}@{host.ip} -p {host.port}</span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
          {ssh && (
            <>
              <div className="m-newconn-sec" ref={hostList} tabIndex={-1}>已配置服务器 ({hosts.length})</div>
              <div className="m-newconn-group">
                {hosts.map((host) => (
                  <button key={host.id} className="m-newconn-item" onClick={() => connect(host)}>
                    <span className="m-term-os-badge ssh">
                      <Icon name="terminal" />
                    </span>
                    <span className="grow">
                      <span className="m-newconn-item-title">{host.name}</span>
                      <span className="m-newconn-item-sub">
                        ssh · {host.username}@{host.ip}:{host.port}
                      </span>
                    </span>
                  </button>
                ))}
                {!hosts.length && <div className="m-newconn-empty">暂无匹配的 SSH 主机</div>}
              </div>
            </>
          )}
          {exec && (
            <>
              <div className="m-newconn-sec" ref={containerList} tabIndex={-1}>Docker 容器 Bash ({containers.length})</div>
              <div className="m-newconn-group">
                {containers.map(({ item, host }) => {
                  const running = item.status === 'running' && !item.restarting
                  return (
                    <button
                      key={identity(item)}
                      className="m-newconn-item"
                      disabled={!running}
                      onClick={() => connect(host, item)}
                    >
                      <span className="m-term-os-badge docker">
                        <Icon name="deployed_code" />
                      </span>
                      <span className="grow">
                        <span className="m-newconn-item-title">{item.name}</span>
                        <span className="m-newconn-item-sub">
                          docker · {host.name} ·{' '}
                          {running ? shell : item.restarting ? '重启中' : states[item.status].label}
                        </span>
                      </span>
                    </button>
                  )
                })}
                {loading && <Loading label="正在读取容器" />}
                {!loading && !containers.length && (
                  <div className="m-newconn-empty">没有匹配的 Docker 容器</div>
                )}
              </div>
              {records.map(
                (record) =>
                  record.error && (
                    <ErrorText
                      key={record.serverId}
                      text={`${servers.find((host) => host.id === record.serverId)?.name} · ${record.error}`}
                      retry={reload}
                    />
                  ),
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  )
}
