import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { can } from '../../api/permissions'
import type { Container, Server } from '../../api/types'
import { ErrorText, Loading } from '../../components/Common'
import { Highlight } from '../../components/Highlight'
import { parseQuery } from '../../components/search-engine'
import { filterTerminalContainers, filterTerminalHosts } from '../../components/search-helpers'
import { Icon } from '../../components/md'
import { useProfile, useServers } from '../../stores/app'
import { hasSsh, openTab, useTerminal } from '../../stores/terminal'
import { identity, states, useDocker } from '../docker/data'
import './mobile-connections.css'

function connectionHint(host: Server, query: string) {
  const os = host.metrics?.os || host.osLabel
  if (os && !query) return ['ssh', host.username, os, host.tag || host.region].filter(Boolean).join(' · ')
  return `ssh · ${host.username}@${host.ip}:${host.port}`
}

export function MobileConnections({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const hostList = useRef<HTMLDivElement>(null)
  const containerList = useRef<HTMLDivElement>(null)
  const recentIds = useTerminal((state) => state.recentSsh)
  const [entering, enter] = useState(true)
  const [leaving, leave] = useState(false)
  const onClose = useRef(close)
  const [query, search] = useState('')
  const [error, report] = useState('')
  const [shell, setShell] = useState('/bin/sh')
  const { user } = useProfile()
  const servers = useServers()
  const ssh = can(user, 'bash:exec')
  const exec = can(user, 'docker:all')
  const { records, loading, reload } = useDocker(
    servers.filter((host) => host.mode === 'agent'),
    !!exec,
  )
  const parsed = useMemo(() => parseQuery(query), [query])
  const dockerHostIds = useMemo(() => {
    const ids = new Set<string>()
    for (const record of records) {
      if (record.data?.containers?.length) ids.add(record.serverId)
    }
    for (const host of servers) {
      if (host.containerCount && host.containerCount > 0) ids.add(host.id)
    }
    return ids
  }, [records, servers])
  const hosts = ssh ? filterTerminalHosts(servers.filter(hasSsh), query, dockerHostIds) : []
  const recent = recentIds.flatMap((id) => hosts.filter((host) => host.id === id))
  const allContainers = useMemo(
    () =>
      records.flatMap((record) => {
        const host = servers.find((item) => item.id === record.serverId)
        if (!host) return []
        return (record.data?.containers ?? []).map((item) => ({ item, host }))
      }),
    [records, servers],
  )
  const containers = useMemo(
    () => filterTerminalContainers(allContainers, query),
    [allContainers, query],
  )
  useLayoutEffect(() => {
    const node = dialog.current!
    // 等待返回按钮完成渲染，让对话框先确定初始焦点。
    let timer: number | undefined
    let entryTimer: number | undefined
    const back = node.querySelector('md-icon-button')!
    void back.updateComplete.then(() => {
      if (dialog.current !== node || node.open) return
      node.showModal()
      entryTimer = window.setTimeout(() => enter(false), 820)
      const initialFocus = document.activeElement
      timer = window.setTimeout(() => {
        if (document.activeElement === initialFocus && !node.classList.contains('anim-newconn-out')) {
          searchInput.current?.focus({ preventScroll: true })
        }
      }, 40)
    })
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(entryTimer)
      node.close()
    }
  }, [])
  useLayoutEffect(() => { onClose.current = close }, [close])
  useLayoutEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => onClose.current(), 360)
    return () => window.clearTimeout(timer)
  }, [leaving])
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
      className={`m-term-overlay ${leaving ? 'anim-newconn-out' : entering ? 'anim-newconn' : ''}`}
      ref={dialog}
      aria-label="选择终端"
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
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
              ref={searchInput}
              role="searchbox"
              aria-label={ssh ? '搜索主机或输入 SSH 命令' : '搜索 Docker 容器'}
              placeholder={ssh ? '拼音/模糊搜主机（@s-d）或 ssh user@host' : '拼音/模糊搜索 Docker 容器'}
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
          {ssh && (recent.length > 0 || !query.trim()) && (
            <>
              <div className="m-newconn-sec">最近连接</div>
              <div className="m-newconn-group">
                {!recent.length && <div className="m-newconn-empty">暂无最近连接，连接服务器后将在这里显示</div>}
                {recent.map((host) => (
                  <button key={host.id} className="m-newconn-item" onClick={() => connect(host)}>
                    <span className="m-term-os-badge ssh"><Icon name="dns" /></span>
                    <span className="grow">
                      <span className="m-newconn-item-title"><Highlight text={host.name} query={parsed} /></span>
                      <span className="m-newconn-item-sub">
                        <Highlight text={`ssh ${host.username}@${host.ip} -p ${host.port}`} query={parsed} />
                      </span>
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
                    <span className="grow" title={`${host.name} · ${host.username}@${host.ip}:${host.port}`}>
                      <span className="m-newconn-item-title"><Highlight text={host.name} query={parsed} /></span>
                      <span className="m-newconn-item-sub">
                        <Highlight text={connectionHint(host, query)} query={parsed} />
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
                        <span className="m-newconn-item-title"><Highlight text={item.name} query={parsed} /></span>
                        <span className="m-newconn-item-sub">
                          docker · <Highlight text={host.name} query={parsed} /> ·{' '}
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
