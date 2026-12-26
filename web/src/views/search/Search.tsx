import { useEffect, useMemo, useRef, useState } from 'react'
import { message, query } from '../../api/client'
import { useRemote, useMobile } from '../../api/hooks'
import { can, canAddServer } from '../../api/permissions'
import type { Container, Note, SearchResults, Server } from '../../api/types'
import { Tag, Empty, ErrorText, Loading, Panel } from '../../components/Common'
import { Highlight } from '../../components/Highlight'
import {
  applyPrefixSuggestion,
  matchFields,
  MODULE_BY_ID,
  parseQuery,
} from '../../components/search-engine'
import { scoreContainer, scoreNote, scoreServer } from '../../components/search-helpers'
import { Button, Icon, IconButton } from '../../components/md'
import { navigate, notify, refreshAll, useProfile, useRevision, useServers, type Page } from '../../stores/app'
import { hasSsh, newDefault, openTab } from '../../stores/terminal'
import { CreateResource } from '../docker/desktop/CreateResource'
import { NoteForm } from '../notes/NoteForm'
import { useDocker } from '../docker/data'
import { routes, useAllowed } from '../account/Account'
import './search.css'

const categories = ['全部', '操作', '主机', '容器', '备忘'] as const
type Category = (typeof categories)[number]

interface Result {
  id: string
  group: string
  category: Category
  icon: string
  title: string
  detail: string
  meta: string
  isKbd?: boolean
  opensForm?: boolean
  open: () => void
}

const pageKeywords: Partial<Record<Page, string>> = {
  servers: '主机 服务器 集群 节点 vps host',
  docker: 'Docker 容器 镜像 网络 存储卷 container',
  terminal: 'Bash SSH 终端 命令行 shell terminal',
  notes: '备忘录 密码本 笔记 运维清单 note',
  team: '团队 成员 权限 角色 工作组 RBAC',
  tokens: 'API Token 令牌 凭证 自动化',
  logs: '审计 日志 安全记录 活动 audit',
  settings: '系统设置 偏好 默认宿主机 同步 settings',
}

export function Search({
  onClose,
  initial = '',
  addServer,
}: {
  onClose: () => void
  initial?: string
  addServer: () => void
}) {
  const mobile = useMobile()
  const allowed = useAllowed()
  const { user } = useProfile()
  const revision = useRevision()
  const ssh = can(user, 'bash:exec')
  const hosts = useServers()
  const [form, setForm] = useState<'container' | 'note'>()
  const [text, setText] = useState(initial)
  const [debounced, update] = useState('')
  const [scope, select] = useState<Category>('全部')
  const [index, focus] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const value = text.trim()
  const parsed = useMemo(() => parseQuery(text), [text])
  const remoteQuery = parsed.text
  useEffect(() => {
    const id = window.setTimeout(() => update(remoteQuery), 300)
    return () => window.clearTimeout(id)
  }, [remoteQuery])
  const remote = useRemote<SearchResults>(
    debounced && debounced === remoteQuery && scope !== '操作'
      ? `/search?${query({ q: debounced })}`
      : null,
    revision,
  )
  const canReadNotes = can(user, 'notes:read')
  const canReadDocker = can(user, 'docker:read')
  const mods = parsed.modules
  const hasMods = mods.length > 0
  const hasSshMod = mods.includes('ssh')
  const hasDockerMod = mods.includes('docker')
  const hasHostMod = mods.includes('host')
  const hasNoteMod = mods.includes('note')
  const hasActionMod = mods.includes('action')
  const isSshDockerCombo = hasSshMod && hasDockerMod

  const localNotes = useRemote<Note[]>(canReadNotes ? '/notes' : null, revision)
  const onlineAgents = useMemo(
    () => hosts.filter((host) => host.mode === 'agent' && host.status === 'online'),
    [hosts],
  )
  const docker = useDocker(onlineAgents, canReadDocker)
  const loading = scope !== '操作' && !!remoteQuery && (remoteQuery !== debounced || remote.loading)

  const matches = useMemo(() => {
    const hostMap = new Map<string, Server>()
    for (const host of hosts) hostMap.set(host.id, host)
    for (const server of remote.data?.servers ?? []) {
      if (!hostMap.has(server.id)) hostMap.set(server.id, server)
    }
    const allServers = [...hostMap.values()]

    const containerMap = new Map<string, Container>()
    for (const record of docker.records) {
      for (const container of record.data?.containers ?? []) {
        containerMap.set(`${container.serverId}:${container.id}`, container)
      }
    }
    for (const container of remote.data?.containers ?? []) {
      containerMap.set(`${container.serverId}:${container.id}`, container)
    }
    const allContainers = [...containerMap.values()]
    const preview = !mobile && !hasMods && scope === '全部' && !value
    if (preview) allContainers.sort((a, b) => a.id.localeCompare(b.id))

    const noteMap = new Map<string, Note>()
    for (const note of localNotes.data ?? []) {
      if (!note.deletedAt) noteMap.set(note.id, note)
    }
    for (const note of remote.data?.notes ?? []) {
      if (!note.deletedAt) noteMap.set(note.id, note)
    }
    const allNotes = [...noteMap.values()]

    const containersByServer = new Map<string, Container[]>()
    for (const c of allContainers) {
      const bucket = containersByServer.get(c.serverId)
      if (bucket) bucket.push(c)
      else containersByServer.set(c.serverId, [c])
    }
    const dockerHostIds = new Set(containersByServer.keys())
    for (const s of allServers) {
      if (s.containerCount && s.containerCount > 0) dockerHostIds.add(s.id)
    }

    const statusLabel: Record<Server['status'], string> = {
      online: '在线',
      connecting: '连接中',
      pending: '待检测',
      offline: '离线',
      'ssh-only': '纯 SSH',
    }
    const items: Result[] = []

    // 0. SSH 终端直连（@ssh / @s-d / @ssh-docker 前缀置顶）
    if (hasSshMod && ssh) {
      const sshPool = allServers.filter(hasSsh)
      const sshScored = sshPool
        .map((server): { score: number; item: Result } | null => {
          const hostContainers = containersByServer.get(server.id) ?? []
          const containerNames = hostContainers.map((c) => c.name).join(' ')
          const score = scoreServer(server, parsed, {
            requireDocker: isSshDockerCombo,
            dockerHostIds,
            extraText: isSshDockerCombo ? containerNames : undefined,
          })
          if (score === null) return null
          const dockerCount = hostContainers.length || server.containerCount || 0
          return {
            score,
            item: {
              id: `ssh-${server.id}`,
              group: isSshDockerCombo
                ? 'SSH + Docker 主机（回车直连 Bash）'
                : 'SSH 终端直连（回车打开 Bash）',
              category: '主机' as Category,
              icon: 'terminal',
              title: server.name,
              detail: [
                `ssh ${server.username}@${server.ip}${server.port !== 22 ? ` -p ${server.port}` : ''}`,
                server.region,
                dockerCount ? `${dockerCount} 个 Docker 容器` : '',
              ]
                .filter(Boolean)
                .join(' · '),
              meta: isSshDockerCombo ? `SSH · Docker (${dockerCount})` : '直连 SSH',
              isKbd: true,
              open: () => openTab(server),
            },
          }
        })
        .filter((x): x is { score: number; item: Result } => x !== null)
        .sort((a, b) => b.score - a.score)
      for (const entry of sshScored) items.push(entry.item)
    }

    // 1. 快捷操作
    if ((!hasMods && (scope === '全部' || scope === '操作')) || hasActionMod) {
      const pages: Page[] = ['servers', 'docker', 'terminal', 'notes', 'team', 'tokens', 'logs', 'settings']
      const actionCandidates: {
        id: string
        icon: string
        title: string
        detail: string
        keywords: string
        meta?: string
        opensForm?: boolean
        open: () => void
      }[] = []
      if (canAddServer(user)) {
        actionCandidates.push({
          id: 'act-add-server',
          icon: mobile ? 'add' : 'add_circle',
          title: '接入新主机',
          detail: '添加 SSH 服务器节点',
          keywords: '新增 添加 服务器 节点',
          open: addServer,
        })
      }
      if (!mobile && onlineAgents.length && can(user, 'docker:all')) {
        actionCandidates.push({
          id: 'act-create-container', icon: 'deployed_code', title: '创建 Docker 容器',
          detail: '快速部署新容器实例', keywords: '新建 部署 镜像 container', meta: 'Docker',
          opensForm: true, open: () => setForm('container'),
        })
      }
      if (!mobile && hosts.length && can(user, 'notes:all')) {
        actionCandidates.push({
          id: 'act-new-note', icon: 'edit_note', title: '写一条主机备忘',
          detail: '记录密码、端口或运维说明', keywords: '新建 备忘录 笔记 note', meta: '备忘',
          opensForm: true, open: () => setForm('note'),
        })
      }
      for (const page of pages.filter(allowed)) {
        const { title, icon } = routes[page]
        actionCandidates.push({
          id: `act-${page}`,
          icon,
          title,
          detail: '打开页面',
          keywords: pageKeywords[page] ?? '',
          open: () => (page === 'terminal' ? newDefault() : navigate(page)),
        })
      }
      const scoredActions = actionCandidates
        .map((act): { score: number; item: Result } | null => {
          const hit = !parsed.terms.length
            ? { score: 1 }
            : matchFields(parsed, [
                { text: act.title, weight: 1.4 },
                { text: act.detail, weight: 1.1 },
                { text: act.keywords, weight: 0.95 },
              ])
          if (!hit) return null
          return {
            score: hit.score,
            item: {
              id: act.id,
              group: '快捷操作',
              category: '操作' as Category,
              icon: act.icon,
              title: act.title,
              detail: act.detail,
              meta: act.meta ?? '操作',
              opensForm: act.opensForm,
              isKbd: true,
              open: act.open,
            },
          }
        })
        .filter((x): x is { score: number; item: Result } => x !== null)
      if (parsed.terms.length) scoredActions.sort((a, b) => b.score - a.score)
      const actionList =
        !hasMods && scope === '全部' && !parsed.terms.length
          ? scoredActions.slice(0, mobile ? 4 : 3)
          : scoredActions
      for (const entry of actionList) items.push(entry.item)
    }

    // 2. 主机节点
    if ((!hasMods && (scope === '全部' || scope === '主机')) || hasHostMod) {
      const requireDocker = hasHostMod && hasDockerMod
      const hostScored = allServers
        .map((server) => {
          const score = scoreServer(server, parsed, { requireDocker, dockerHostIds })
          if (score === null) return null
          return {
            score,
            item: {
              id: `srv-${server.id}`,
              group: '主机节点',
              category: '主机' as Category,
              icon: server.mode === 'ssh' ? 'terminal' : 'dns',
              title: server.name,
              detail: [server.ip, server.region].filter(Boolean).join(' · '),
              meta: statusLabel[server.status] ?? '主机',
              open: () =>
                server.mode === 'ssh' && ssh
                  ? openTab(server)
                  : navigate('servers', { serverId: server.id }),
            },
          }
        })
        .filter((x): x is { score: number; item: Result } => x !== null)
      if (parsed.terms.length) hostScored.sort((a, b) => b.score - a.score)
      for (const entry of preview ? hostScored.slice(0, 5) : hostScored) items.push(entry.item)
    }

    // 3. Docker 容器
    if ((!hasMods && (scope === '全部' || scope === '容器') && (!mobile || !!value)) || hasDockerMod) {
      const ctrScored = allContainers
        .map((container) => {
          const srv = hostMap.get(container.serverId)
          const score = scoreContainer(container, srv, parsed)
          if (score === null) return null
          return {
            score,
            item: {
              id: `ctr-${container.serverId}:${container.id}`,
              group: isSshDockerCombo ? '关联 Docker 容器' : 'Docker 容器',
              category: '容器' as Category,
              icon: 'deployed_code',
              title: container.name,
              detail: [container.image, srv?.name].filter(Boolean).join(' · '),
              meta: srv?.name || 'Docker',
              open: () =>
                navigate('docker', { serverId: container.serverId, containerId: container.id }),
            },
          }
        })
        .filter((x): x is { score: number; item: Result } => x !== null)
      if (parsed.terms.length) ctrScored.sort((a, b) => b.score - a.score)
      for (const entry of preview ? ctrScored.slice(0, 5) : ctrScored) items.push(entry.item)
    }

    // 4. 主机备忘录
    if ((!hasMods && (scope === '全部' || scope === '备忘') && (!mobile || !!value)) || hasNoteMod) {
      const noteScored = allNotes
        .map((note) => {
          const srv = hostMap.get(note.serverId)
          const score = scoreNote(note, srv, parsed)
          if (score === null) return null
          return {
            score,
            item: {
              id: `note-${note.id}`,
              group: '主机备忘录',
              category: '备忘' as Category,
              icon: 'description',
              title: note.title,
              detail: ((mobile || value) && note.content?.replace(/\s+/g, ' ').slice(0, 48)) || note.category || '未分类',
              meta: srv?.name || '备忘',
              open: () =>
                hosts.some((host) => host.id === note.serverId)
                  ? navigate('servers', { serverId: note.serverId, noteId: note.id })
                  : navigate('notes', { noteId: note.id }),
            },
          }
        })
        .filter((x): x is { score: number; item: Result } => x !== null)
      if (parsed.terms.length) noteScored.sort((a, b) => b.score - a.score)
      for (const entry of preview ? noteScored.slice(0, 4) : noteScored) items.push(entry.item)
    }

    return items
  }, [
    hosts,
    mobile,
    onlineAgents,
    remote.data,
    docker.records,
    localNotes.data,
    parsed,
    scope,
    value,
    hasMods,
    hasSshMod,
    hasDockerMod,
    hasHostMod,
    hasNoteMod,
    hasActionMod,
    isSshDockerCombo,
    ssh,
    user,
    allowed,
    addServer,
  ])

  const active = Math.min(index, Math.max(0, matches.length - 1))
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [active, scope, value])

  function open(item?: Result) {
    if (!item) return
    if (!item.opensForm) onClose()
    item.open()
  }
  function clear() {
    setText('')
    focus(0)
    select('全部')
    input.current?.focus()
  }
  function insertPrefix(insertText: string) {
    setText(applyPrefixSuggestion(text, insertText))
    focus(0)
    input.current?.focus()
  }
  function clearPrefix() {
    setText(parsed.text)
    focus(0)
    input.current?.focus()
  }

  function reload() {
    void refreshAll(true).catch((error) => notify(message(error)))
  }
  function saved() {
    onClose()
    reload()
  }
  if (!mobile && form === 'container' && onlineAgents.length && can(user, 'docker:all')) {
    return <CreateResource hosts={onlineAgents} kind="containers" onClose={onClose} saved={saved} />
  }
  if (!mobile && form === 'note' && hosts.length && can(user, 'notes:all')) {
    return <NoteForm hosts={hosts} onClose={onClose} saved={saved} reload={reload} />
  }

  const showSuggestions = parsed.isTypingPrefix && parsed.suggestions.length > 0
  const showActivePrefix = !showSuggestions && parsed.hasPrefix && parsed.modules.length > 0

  return (
    <Panel kind="palette" title="随处搜索" onClose={onClose} className="search-palette">
      <div className="search-box inline cmd-palette-head">
        <md-icon className="cmd-search-ico">search</md-icon>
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
          placeholder="支持拼音/模糊搜索，或用 @ssh / @docker / @s-d 精准筛选..."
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
            if (event.key === 'Tab') {
              event.preventDefault()
              if (showSuggestions) {
                insertPrefix(parsed.suggestions[0].insertText)
                return
              }
              const delta = event.shiftKey ? -1 : 1
              select(categories[(categories.indexOf(scope) + delta + categories.length) % categories.length])
              focus(0)
            }
          }}
        />
        {mobile ? text && <IconButton icon="close" label="清空输入" onClick={clear} /> : (
          <button type="button" className="cmd-clear-btn" aria-label={text ? '清空输入' : '关闭搜索'} onClick={text ? clear : onClose}>
            <Icon name="close" />
          </button>
        )}
        {!mobile && <kbd className="cmd-kbd-hint">Shift ×3</kbd>}
      </div>
      {(showSuggestions || showActivePrefix) && (
        <div className="cmd-prefix-bar">
          {showSuggestions ? (
            <>
              <span className="cmd-prefix-label">
                <Icon name="auto_awesome" />
                <span>模块前缀{!mobile && '（Tab 补全）'}：</span>
              </span>
              {parsed.suggestions.map((sg, i) => (
                <button
                  key={sg.prefix}
                  type="button"
                  className={`cmd-prefix-sugg${i === 0 ? ' is-top' : ''}`}
                  title={sg.desc}
                  onClick={() => insertPrefix(sg.insertText)}
                >
                  <code>{sg.prefix}</code>
                  <span>{sg.label}</span>
                </button>
              ))}
            </>
          ) : (
            <>
              <span className="cmd-prefix-label">
                已识别{' '}
                <code>{parsed.prefixTokens.map((t) => t.raw).join(' ')}</code>：
              </span>
              {parsed.modules.map((mid) => {
                const mod = MODULE_BY_ID.get(mid)
                return mod ? (
                  <span key={mid} className="cmd-prefix-tag">
                    <Icon name={mod.icon} />
                    <span>{mod.label}</span>
                  </span>
                ) : null
              })}
              {isSshDockerCombo && (
                <span className="cmd-prefix-label">· 联查含 Docker 的 SSH 主机</span>
              )}
              <button type="button" className="cmd-prefix-clear" onClick={clearPrefix}>
                清除前缀
              </button>
            </>
          )}
        </div>
      )}
      <div className="panel-body search-results cmd-palette-body" ref={list}>
        {loading && <Loading label="正在搜索" />}
        <ErrorText text={remote.error} retry={remote.reload} />
        {!matches.length && !loading && !remote.error && (
          <Empty title={value ? `没有匹配「${value}」的结果` : '输入关键词开始搜索'} icon="search_off">
            {value && (
              <p className="muted">
                找到 0 台，共 {hosts.length} 台主机。支持全拼/简拼/模糊音，或输入 @ssh / @docker / @s-d。
              </p>
            )}
            <Button onClick={clear}>清空搜索</Button>
          </Empty>
        )}
        <div role="listbox" id="search-results" aria-label="搜索结果">
          {matches.map((item, i) => (
            <div key={item.id}>
              {matches[i - 1]?.group !== item.group && (
                <div className="cmd-group-title">{item.group}</div>
              )}
              <button
                className={mobile ? 'list-action' : `cmd-item ${active === i ? 'active' : ''}`}
                role="option"
                aria-selected={active === i}
                id={`match-${i}`}
                onClick={() => open(item)}
                onPointerMove={() => focus(i)}
              >
                <md-icon className="cmd-item-ico">{item.icon}</md-icon>
                <span className={mobile ? 'grow break' : 'cmd-item-main'}>
                  <span className="cmd-item-title">
                    <Highlight text={item.title} query={parsed} />
                  </span>
                  <small className={mobile ? 'subtle' : 'cmd-item-sub'}>
                    <Highlight text={item.detail} query={parsed} />
                  </small>
                </span>
                <small
                  className={mobile ? 'subtle' : `cmd-item-meta ${item.isKbd ? 'kbd' : ''}`}
                >
                  {item.meta}
                </small>
              </button>
            </div>
          ))}
        </div>
      </div>
      <footer className={mobile ? 'stack' : 'cmd-palette-foot'}>
        <div className={mobile ? 'scroll-row' : 'cmd-filter-tabs'}>
          {categories.map((category) => (
            <Tag
              key={category}
              active={scope === category}
              onClick={() => {
                select(category)
                focus(0)
                input.current?.focus()
              }}
            >
              {category}
            </Tag>
          ))}
        </div>
        {!mobile && (
          <div className="cmd-foot-hints">
            <span>
              <kbd>↑↓</kbd> 选择
            </span>
            <span>
              <kbd>↵</kbd> 打开
            </span>
            <span>
              <kbd>Tab</kbd> 分类
            </span>
            <kbd>Esc</kbd>
          </div>
        )}
      </footer>
    </Panel>
  )
}
