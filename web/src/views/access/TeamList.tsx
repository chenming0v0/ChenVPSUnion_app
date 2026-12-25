import { useEffect, useState, type ReactNode } from 'react'
import type { Group, User } from '../../api/types'
import { Button, Icon } from '../../components/md'
import { groupName, roleInfo } from './MemberForm'
import { TeamActions } from './TeamActions'
import './team-list.css'

type TeamFilters = { group: string; role: string; status: string; query: string; keyword: string }

interface ListProps {
  groups: Group[]
  members: User[]
  filtered: User[]
  total: number
  paused: number
  self: string
  selected: string
  view: (id: string) => void
  edit: (user: User) => void
  create: (type: 'group' | 'member') => void
  pageState: ReturnType<typeof useTeamPage>
  filters: TeamFilters
  change: (key: 'group' | 'role' | 'status' | 'keyword', value: string) => void
}

function Select({ label, value, change, children, size = false }: {
  label: string; value: string; change: (value: string) => void; children: ReactNode; size?: boolean
}) {
  return (
    <span className="m3-select-wrap">
      <select className={`m3-tool-select${size ? ' m3-page-size-select' : ''}`} aria-label={label}
        value={value} onChange={(event) => change(event.target.value)}>
        {children}
      </select>
      <Icon name="expand_more" />
    </span>
  )
}

function Scope({ member, total }: { member: User; total: number }) {
  const all = member.role === 'Owner' || member.includeFutureHosts
  const count = member.hostCount
  const title = all ? '动态全量：自动包含今后新增的主机' : count ? `${count} / ${total} 台，不含今后新增主机` : '无主机访问权限'
  return (
    <span className={`team-scope status-pill ${all ? 'primary' : count ? 'neutral' : 'err'}`} title={title}>
      {all ? `全部 ${total} 台` : count ? `${count} 台指定主机` : '0 台（无访问）'}
    </span>
  )
}

export function useTeamPage(filtered: User[], self: string, filters: TeamFilters, reset: () => void, reload: () => void) {
  const { group, role, status, query, keyword } = filters
  const [draft, setDraft] = useState(keyword)
  const [checked, setChecked] = useState(new Set<string>())
  const [pageSize, setPageSize] = useState(10)
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const current = Math.min(page, pages)
  const start = (current - 1) * pageSize
  const rows = filtered.slice(start, start + pageSize)
  const editable = (member: User) => member.id !== self && member.role !== 'Owner'
  const eligible = rows.filter(editable)
  const batch = filtered.filter((member) => editable(member) && checked.has(member.id))
  const allChecked = eligible.length > 0 && eligible.every((member) => checked.has(member.id))
  useEffect(() => {
    setPage(1)
    setChecked(new Set())
  }, [group, role, status, query, keyword])
  useEffect(() => setDraft(keyword), [keyword])
  function toggle(items: User[], add: boolean) {
    const next = new Set(checked)
    for (const { id } of items) {
      if (add) next.add(id)
      else next.delete(id)
    }
    setChecked(next)
  }
  function clear() {
    reset()
    setDraft('')
    setChecked(new Set())
    setPage(1)
  }
  function done() {
    setChecked(new Set())
    reload()
  }
  return {
    draft, setDraft, checked, pageSize, setPageSize, setPage, pages, current, start, rows, editable, eligible,
    batch, allChecked, toggle, clear, done,
  }
}

export function TeamList({ groups, members, filtered, total, paused, self, selected, view, edit, create, pageState, filters, change }: ListProps) {
  const { group, role, status } = filters
  const [compact, setCompact] = useState(() => {
    try { return localStorage.getItem('cvu_mgmt_compact') === '1' } catch { return false }
  })
  const {
    draft, setDraft, checked, pageSize, setPageSize, setPage, pages, current, start, rows, editable, eligible,
    batch, allChecked, toggle, clear, done,
  } = pageState
  return (
    <section className="team-list m3-mgmt-panel" aria-label="团队与权限">
      <header className="m3-mgmt-head">
        <div className="m3-mgmt-head-left">
          <Icon name="groups" />
          <h1 className="m3-mgmt-title">团队与权限</h1>
          <span className="m3-mgmt-count">{members.length}</span>
        </div>
        <div className="m3-mgmt-head-right">
          {['active', 'paused'].map((key) => (
            <button key={key} className={`m3-mgmt-summary-tag ${key === 'active' ? 'ok' : 'err'}${status === key ? ' active' : ''}`}
              aria-pressed={status === key} onClick={() => change('status', key === status ? '' : key)}>
              {key === 'active' ? `正常 ${members.length - paused}` : `暂停 ${paused}`}
            </button>
          ))}
          <button type="button" className="m3-mgmt-summary-tag primary" title="管理工作组" onClick={() => create('group')}>
            工作组 {groups.length}
          </button>
          <span className="m3-mgmt-summary-tag team-total-hosts">主机 {total}</span>
          <button className={`m3-density-btn${compact ? ' active' : ''}`} aria-pressed={compact} title="切换列表密度"
            onClick={() => {
              setCompact(!compact)
              try { localStorage.setItem('cvu_mgmt_compact', compact ? '0' : '1') } catch { /* Private browsing. */ }
            }}>
            <Icon name={compact ? 'density_small' : 'view_agenda'} />紧凑列表
          </button>
        </div>
      </header>
      <div className="m3-mgmt-toolbar">
        <div className="m3-mgmt-toolbar-left">
          <button className="m3-tool-btn primary" disabled={!groups.length} onClick={() => create('member')}>
            <Icon name="person_add" />创建成员账号
          </button>
          <button type="button" className="m3-tool-btn" onClick={() => create('group')}>
            <Icon name="workspaces" />工作组管理
          </button>
          <TeamActions members={batch} groups={groups} onDone={done} />
        </div>
        <form className="m3-mgmt-toolbar-right" onSubmit={(event) => {
          event.preventDefault()
          change('keyword', draft.trim())
          setPage(1)
        }}>
          <label className="m3-search-box">
            <Icon name="search" />
            <input className="m3-tool-input" value={draft} onChange={(event) => setDraft(event.target.value)}
              placeholder="昵称 / 邮箱 / 工作组" aria-label="昵称、邮箱或工作组" autoComplete="off" />
          </label>
          <Select label="工作组筛选" value={group} change={(value) => change('group', value)}>
            <option value="*">全部工作组</option>
            {groups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
          <Select label="角色筛选" value={role} change={(value) => change('role', value)}>
            <option value="">全部角色</option>
            {Object.keys(roleInfo).map((key) => <option key={key}>{key}</option>)}
          </Select>
          <Select label="状态筛选" value={status} change={(value) => change('status', value)}>
            <option value="">全部状态</option>
            <option value="active">正常</option>
            <option value="paused">已暂停</option>
          </Select>
          <button type="submit" className="m3-tool-btn tonal">查询</button>
          <button type="button" className="m3-tool-btn outlined" onClick={clear}>重置</button>
        </form>
      </div>
      <div className="m3-mgmt-table-wrap">
        {rows.length ? (
          <table className={`m3-mgmt-table${compact ? ' is-compact' : ''}`} aria-label="团队成员">
            <thead>
              <tr>
                <th className="col-check">
                  <md-checkbox aria-label="全选成员" checked={allChecked} {...{ disabled: !eligible.length }}
                    indeterminate={!allChecked && eligible.some((user) => checked.has(user.id))}
                    onChange={() => toggle(eligible, !allChecked)} />
                </th>
                <th>成员</th><th>状态</th><th>角色</th><th>工作组</th><th>主机范围</th><th>权限 / Token</th>
                <th className="col-actions">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((member) => {
                const { id, role, name } = member
                const owner = role === 'Owner'
                const mutable = editable(member)
                const dim = member.status === 'paused'
                const picked = checked.has(id)
                const tokenCount = member.automations?.length ?? 0
                const detail = () => view(id)
                const classes = ['member-card', dim && 'is-dim', picked && 'is-selected', selected === id && 'is-active-detail']
                return (
                  <tr key={id} className={classes.filter(Boolean).join(' ')} onClick={(event) => {
                    if (!(event.target as Element).closest('button,.col-check,.col-actions')) detail()
                  }}>
                    <td className="col-check">
                      <md-checkbox aria-label={`选择 ${name}`} checked={picked} {...{ disabled: !mutable }}
                        onChange={() => toggle([member], !picked)} />
                    </td>
                    <td>
                      <button className="member-info m3-cell-user" aria-label={`查看成员 ${name}`} onClick={detail}>
                        <span className="m3-cell-avatar" data-role={role}>
                          <span className="m3-cell-avatar-inner">
                            {owner ? <img className="avatar-img" src="/assets/avatar-owner.png" alt="" /> : Array.from(name)[0]}
                          </span>
                        </span>
                        <span style={{ minWidth: 0 }}>
                          <span className="m3-cell-primary">
                            <span className="ellipsis" title={name}>{name}</span>
                            {id === self && <span className="m3-self-dot">当前</span>}
                          </span>
                          <span className="m3-cell-sub mono" title={member.email}>{member.email}</span>
                        </span>
                      </button>
                    </td>
                    <td><span className={`status-pill ${dim ? 'err' : 'ok'}`}>{dim ? '已暂停' : '正常'}</span></td>
                    <td><span className={`status-pill ${owner ? 'primary' : role === 'Admin' ? 'ok' : 'neutral'}`} title={roleInfo[role].label}>{role}</span></td>
                    <td className="team-group"><span className="ellipsis" title={groupName(groups, member.groupId)}>{groupName(groups, member.groupId)}</span></td>
                    <td><Scope member={member} total={total} /></td>
                    <td className="team-counts">
                      <span className="mono">{owner ? roleInfo.Owner.codes.length : member.permissions?.length ?? 0} 项</span>
                      {' '}<span>·</span>{' '}
                      <span className={`mono ${tokenCount ? 'accent' : ''}`}>{tokenCount} Token</span>
                    </td>
                    <td className="col-actions">
                      <div className="m3-row-actions">
                        <button className="m3-row-btn" onClick={detail}>详情</button>
                        <button className="m3-row-btn tonal" disabled={!mutable} onClick={() => edit(member)}>编辑</button>
                        <TeamActions members={mutable ? [member] : []} onDone={done} details={detail} edit={mutable ? () => edit(member) : undefined} />
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        ) : (
          <div className="m3-table-empty">
            <Icon name="group_off" />暂无匹配的团队成员
            <Button variant="outline" onClick={clear}>重置筛选</Button>
          </div>
        )}
      </div>
      <footer className="m3-mgmt-foot">
        <div className="m3-mgmt-foot-left">
          <span>显示第 {rows.length ? start + 1 : 0} - {start + rows.length} 条，共 {filtered.length} 条</span>
          {batch.length > 0 && <span className="status-pill primary">已选 {batch.length} 项</span>}
        </div>
        <div className="m3-mgmt-foot-right">
          <button className="m3-page-btn" aria-label="上一页" disabled={current === 1} onClick={() => setPage(current - 1)}><Icon name="chevron_left" /></button>
          {Array.from({ length: pages }, (_, i) => i + 1).map((number) => (
            <button key={number} className={`m3-page-btn${current === number ? ' active' : ''}`}
              aria-current={current === number ? 'page' : undefined} onClick={() => setPage(number)}>{number}</button>
          ))}
          <button className="m3-page-btn" aria-label="下一页" disabled={current === pages} onClick={() => setPage(current + 1)}><Icon name="chevron_right" /></button>
          <Select label="每页条数" size value={String(pageSize)} change={(value) => { setPageSize(Number(value)); setPage(1) }}>
            {[10, 20, 50].map((size) => <option key={size} value={size}>每页 {size} 条</option>)}
          </Select>
        </div>
      </footer>
    </section>
  )
}
