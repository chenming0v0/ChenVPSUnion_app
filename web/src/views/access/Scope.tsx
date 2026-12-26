import { useMemo, useState } from 'react'
import { canGrant, permissions } from '../../api/permissions'
import type { Host, Server } from '../../api/types'
import { ErrorText } from '../../components/Common'
import { Highlight } from '../../components/Highlight'
import { Button, Icon } from '../../components/md'
import { toggle } from '../../components/format'
import { parseQuery } from '../../components/search-engine'
import { scoreServer } from '../../components/search-helpers'
import { useProfile, useServers } from '../../stores/app'
import './access.css'
import './desktop-access.css'
import './desktop-grants.css'

export function hostName(hosts: Host[], id: string) {
  return hosts.find((host) => host.id === id)?.name ?? id
}

export function HostList({ ids, all }: { ids: string[]; all?: boolean }) {
  const hosts = useServers()
  const byId = new Map(hosts.map((host) => [host.id, host]))
  const list = all ? hosts.map((host) => host.id) : ids
  if (!list.length) return <p className="subtle">{all ? '暂无主机' : '无主机访问权限'}</p>
  return (
    <ul className="access-list">
      {list.map((id) => {
        const host = byId.get(id)
        return (
          <li key={id}>
            <Icon name="dns" />
            <span className="grow break">{host?.name ?? id}</span>
            <code>{host?.ip ?? '当前不可见'}</code>
          </li>
        )
      })}
    </ul>
  )
}
export function PermissionList({ codes }: { codes: string[] }) {
  if (!codes.length) return <p className="subtle">未分配操作权限</p>
  return (
    <ul className="access-list">
      {codes.map((code) => (
        <li key={code}>
          <Icon name={code.endsWith(':read') ? 'visibility' : 'tune'} />
          <span className="grow">{permissions[code] || '其他权限'}</span>
          <code>{code}</code>
        </li>
      ))}
    </ul>
  )
}
interface PickerProps {
  selected: string[]
  onChange: (selected: string[]) => void
  error?: string
}
interface HostPickerProps extends PickerProps {
  compact?: boolean
  reveal?: boolean
}
export function HostPicker({ selected, onChange, error, compact, reveal = false }: HostPickerProps) {
  const [open, setOpen] = useState<boolean>()
  const expanded = !compact || !!error || (open ?? reveal)
  const hosts = useServers()
  const [q, search] = useState('')
  const parsed = useMemo(() => parseQuery(q), [q])
  const matches = useMemo(() => {
    const scored = hosts
      .map((host) => ({ host, score: scoreServer(host, parsed) }))
      .filter((x): x is { host: Server; score: number } => x.score !== null)
    if (parsed.terms.length) scored.sort((a, b) => b.score - a.score)
    return scored.map((x) => x.host)
  }, [hosts, parsed])
  const hidden = selected.filter((id) => !hosts.some((host) => host.id === id))
  return (
    <section className={compact ? 'stack picker grant-picker' : 'stack picker'} data-testid="host-picker">
      {compact && (
        <div className="inline grant-search">
          <input type="search" aria-label="搜索主机" placeholder="搜索主机名称或地址" value={q}
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              search(event.target.value)
              setOpen(true)
            }} />
          <button type="button" aria-label={expanded ? '收起主机列表' : '展开主机列表'} aria-expanded={expanded}
            disabled={!!error} onClick={() => setOpen(!expanded)}>
            <Icon name={expanded ? 'expand_less' : 'expand_more'} />
          </button>
        </div>
      )}
      <div className="spread" hidden={!expanded}>
        <h3>授权主机 · 已选 {selected.length} 台</h3>
        <div className="inline">
          <Button
            variant="text"
            disabled={!matches.length}
            onClick={() => onChange([...new Set([...selected, ...matches.map((host) => host.id)])])}
          >
            选中当前结果
          </Button>
          <Button variant="text" disabled={!selected.length} onClick={() => onChange([])}>
            清空
          </Button>
        </div>
      </div>
      {!compact && <input
        type="search"
        aria-label="搜索主机"
        placeholder="按主机名、IP 或地区搜索"
        value={q}
        onChange={(event) => search(event.target.value)}
      />}
      <ErrorText text={error} />
      <div className="picker-list" hidden={!expanded}>
        {matches.map((host) => (
          <label key={host.id} className="check">
            <input
              type="checkbox"
              checked={selected.includes(host.id)}
              onChange={() => onChange(toggle(selected, host.id))}
            />
            <span className="grow break"><Highlight text={host.name} query={parsed} /></span>
            <code><Highlight text={host.ip} query={parsed} /></code>
          </label>
        ))}
        {!matches.length && <p className="muted">{hosts.length ? '没有匹配的主机' : '暂无可选主机'}</p>}
        {hidden.map((id) => (
          <label className="check" key={id}>
            <input type="checkbox" checked onChange={() => onChange(toggle(selected, id))} />
            {id} · 当前不可见
          </label>
        ))}
      </div>
    </section>
  )
}
export function PermissionPicker({ selected, onChange, error, token = false }: PickerProps & { token?: boolean }) {
  const { user } = useProfile()
  const codes = Object.keys(permissions).filter(
    (code) => canGrant(user, code) && (!token || code === 'server:read' || /^(notes|docker|bash):/.test(code)),
  )
  const options = [...new Set([...codes, ...selected])]
  return (
    <section className="stack picker" data-testid="permission-picker">
      <div className="spread">
        <h3>操作权限 · {selected.length} 项</h3>
        <Button variant="text" disabled={!selected.length} onClick={() => onChange([])}>
          清空权限
        </Button>
      </div>
      <ErrorText text={error} />
      <div className="permission-grid">
        {options.map((code) => (
          <label key={code} className="check">
            <input
              type="checkbox"
              checked={selected.includes(code)}
              onChange={() => onChange(toggle(selected, code))}
            />
            <span>
              {permissions[code] || '其他权限'}
              <code>{code}</code>
            </span>
          </label>
        ))}
      </div>
    </section>
  )
}
