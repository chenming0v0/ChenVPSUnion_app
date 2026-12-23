import { useContext, useState } from 'react'
import { segment, send } from '../../api/client'
import { useAction, useMobile, useRemote } from '../../api/hooks'
import type { AccessList, Group, User } from '../../api/types'
import { AsyncState, Avatar, Confirm, ErrorText, Panel } from '../../components/Common'
import { searchText } from '../../components/format'
import { Button, Field, Icon, Submit } from '../../components/md'
import { AccessHeader, AccessNavigation } from './AccessNavigation'
import { notify, useProfile, useRevision } from '../../stores/app'
import { groupName, MemberForm, roleInfo } from './MemberForm'
import { HostList } from './Scope'
import { MemberReadout } from './MemberReadout'
import { TeamList, useTeamPage } from './TeamList'
import { TeamActions } from './TeamActions'
import './mobile-access.css'
import './mobile-team.css'

function NewGroup({ onClose, saved }: { onClose: () => void; saved: () => void }) {
  const action = useAction()
  const [name, setName] = useState('')
  async function create() {
    await send('/groups', { name: name.trim() })
    notify('已创建工作组')
    saved()
  }
  return (
    <Panel title="创建工作组" kind="dialog" onClose={onClose} busy={action.busy}>
      <form
        className="panel-form"
        onSubmit={(event) => {
          event.preventDefault()
          void action.run(create)
        }}
      >
        <div className="panel-body stack">
          <Field label="工作组名称" required data-focus="" value={name} onValue={setName} />
          <ErrorText text={action.error} />
        </div>
        <footer className="actions">
          <Submit disabled={!name.trim()} busy={action.busy}>
            确认创建
          </Submit>
        </footer>
      </form>
    </Panel>
  )
}

function MemberHeader({ member }: { member: User }) {
  const current = useProfile().user.id === member.id
  return (
    <div className="inline">
      <Avatar name={member.name} />
      <div className="grow">
        <div className="pills">
          <h3>{member.name}</h3>
          <span className="status-pill primary">{member.role}</span>
          <span className={`status-pill ${member.status === 'active' ? 'ok' : 'warn'}`}>
            {member.status === 'active' ? '正常' : '已暂停'}
          </span>
          {current && <small className="accent">当前登录</small>}
        </div>
        <p className="muted">{member.email}</p>
      </div>
    </div>
  )
}
function ScopeSummary({ member, total }: { member: User; total: number }) {
  return (
    <div className="spread small">
      <span>
        已分配主机{' '}
        <b className="mono">
          {member.hostCount} / {total}
        </b>{' '}
        台
      </span>
      {member.includeFutureHosts || member.role === 'Owner' ? (
        <span className="accent">含今后新增主机</span>
      ) : member.hostCount ? (
        <span className="subtle">仅限指定名单</span>
      ) : (
        <span className="warning">无主机访问权限</span>
      )}
    </div>
  )
}
function Automations({ member }: { member: User }) {
  const items = member.automations ?? []
  if (!items.length) return null
  return (
    <section className="stack">
      <h3>关联 Token 与任务 · {items.length} 项</h3>
      {items.map((item) => (
        <div key={item.id} className="inline">
          <Icon name="key" />
          <div className="grow">
            <h4>{item.name}</h4>
            <p className="muted">{item.task || '未填写关联任务'}</p>
          </div>
          <span className="status-pill neutral">{item.issued ? '由该成员签发' : '该成员负责'}</span>
        </div>
      ))}
    </section>
  )
}
export function MemberDetail({
  member,
  groups,
  total,
  onClose,
  saved,
}: {
  member: User
  groups: Group[]
  total: number
  onClose: () => void
  saved: () => void
}) {
  const [editing, edit] = useState(false)
  const [confirm, setConfirm] = useState<'暂停' | '恢复' | '移除' | null>(null)
  const self = useProfile().user.id === member.id
  const owner = member.role === 'Owner'
  async function changeStatus() {
    const path = `/members/${segment(member.id)}`
    if (confirm === '移除') await send(path, {}, 'DELETE')
    else await send(path, { status: confirm === '暂停' ? 'paused' : 'active' }, 'PATCH')
    saved()
    notify(`已${confirm}成员 ${member.name}`)
  }
  return (
    <Panel
      className="member-sheet"
      icon="person"
      title="成员权限详情（只读）"
      heading="成员详情"
      subtitle={`${member.name} · ${member.role}`}
      onClose={onClose}
    >
      <MemberReadout member={member} group={groupName(groups, member.groupId)} total={total} />
      {!self && !owner && (
        <footer className="actions">
          <Button variant="text" onClick={() => setConfirm('移除')}>
            移除成员
          </Button>
          <span className="grow" />
          <Button variant="outline" onClick={() => setConfirm(member.status === 'paused' ? '恢复' : '暂停')}>
            {member.status === 'paused' ? '恢复访问' : '暂停访问'}
          </Button>
          <Button variant="primary" icon="edit" onClick={() => edit(true)}>
            编辑权限
          </Button>
        </footer>
      )}
      {editing && (
        <MemberForm member={member} groups={groups} total={total} onClose={() => edit(false)} saved={saved} />
      )}
      {confirm && (
        <Confirm
          title={`${confirm}成员访问`}
          onClose={() => setConfirm(null)}
          confirm={`确认${confirm}`}
          onConfirm={changeStatus}
          danger={confirm !== '恢复'}
        >
          <MemberHeader member={member} />
          <ScopeSummary member={member} total={total} />
          <HostList all={member.includeFutureHosts} ids={member.serverIds ?? []} />
          <p>
            {confirm === '移除'
              ? '将永久移除该账号及其主机授权，成员将失去登录和操作权限。'
              : confirm === '暂停'
                ? '成员将无法登录或继续访问已授权主机，保留权限配置以便恢复。'
                : '成员可重新登录，并按现有授权访问主机。'}
          </p>
          {confirm !== '恢复' && member.automations?.some((item) => item.issued) && (
            <p className="warning">
              {confirm === '移除'
                ? '该成员签发的凭据将被删除，相关任务需要重新签发 Token。'
                : '该成员签发的凭据将在暂停期间失效。'}
            </p>
          )}
          {confirm !== '恢复' && member.automations?.some((item) => !item.issued) && (
            <p className="notice">请核对由该成员负责的任务并安排交接。</p>
          )}
          <Automations member={member} />
        </Confirm>
      )}
    </Panel>
  )
}

export function Team({ desktopQuery, clearSearch }: { desktopQuery: string; clearSearch: () => void }) {
  const self = useProfile().user.id
  const sheet = useContext(AccessNavigation)
  const [assign, setAssign] = useState<User>()
  const mobile = useMobile()
  const revision = useRevision()
  const members = useRemote<AccessList<User>>('/members', revision)
  const groups = useRemote<Group[]>('/groups', revision)
  const [group, setGroup] = useState('*')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState('')
  const [toolsOpen, setToolsOpen] = useState(false)
  const query = desktopQuery
  const [keyword, setKeyword] = useState('')
  const [selected, select] = useState('')
  const [form, setForm] = useState<'group' | 'member' | null>(null)
  const all = members.data?.items ?? []
  const total = members.data?.totalHosts ?? 0
  const list = groups.data ?? []
  const filtered = all.filter(
    (item) =>
      (group === '*' || item.groupId === group) &&
      (!role || item.role === role) &&
      (!status || item.status === status) &&
      searchText(keyword || query, item.id, item.name, item.email, item.role, groupName(list, item.groupId)),
  )
  if (mobile && sort === 'name') filtered.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  if (mobile && sort === 'hosts') filtered.sort((a, b) => b.hostCount - a.hostCount)
  if (mobile && sort === 'role') {
    const rank = { Owner: 4, Admin: 3, Member: 2, Viewer: 1 }
    filtered.sort((a, b) => rank[b.role] - rank[a.role])
  }
  const active = all.find((item) => item.id === selected)
  const paused = all.filter((member) => member.status === 'paused').length
  const filterCount = [group !== '*', status, role, sort, keyword || query.trim()].filter(Boolean).length
  const reset = () => {
    clearSearch()
    setKeyword('')
    setSort('')
    setGroup('*')
    setRole('')
    setStatus('')
  }
  const filters = { group, role, status, query, keyword }
  const pageState = useTeamPage(filtered, self, filters, reset, members.reload)
  const { batch, checked, current: page, pages, rows, setPage, toggle, clear, done } = pageState
  const saved = () => {
    setForm(null)
    setAssign(undefined)
    select('')
    members.reload()
  }
  return (
    <section className="page access-page">
      {mobile && <AccessHeader title={`团队与权限 (${filtered.length})`} />}
      <AsyncState value={groups} />
      <AsyncState value={members} />
      {!mobile ? (
        members.data && groups.data && (
          <TeamList
            members={all} groups={list} filtered={filtered} total={total} paused={paused}
            self={self} selected={selected} view={select} edit={setAssign} create={setForm}
            filters={filters} pageState={pageState}
            change={(key, value) => ({ group: setGroup, role: setRole, status: setStatus, keyword: setKeyword })[key](value)}
          />
        )
      ) : (
        <div className={sheet ? 'm-acc-scroll mobile-team' : 'm-sub-body mobile-team'}>
          <div className="m3-m-mgmt-shell">
            <div className="m3-m-mgmt-head">
              <span className="m3-m-mgmt-title"><Icon name="person_add" />用户管理</span>
              <div className="m3-m-summary-row">
                <span className="m3-mgmt-summary-tag ok">正常 {all.length - paused}</span>
                <span className="m3-mgmt-summary-tag err">暂停 {paused}</span>
              </div>
            </div>
            <button
              className="m3-m-tools-toggle"
              aria-expanded={toolsOpen}
              onClick={() => setToolsOpen(!toolsOpen)}
            >
              <Icon name={toolsOpen ? 'visibility_off' : 'visibility'} />
              <span>{toolsOpen ? '隐藏操作项' : '显示操作项'}{filterCount ? `（${filterCount}）` : ''}</span>
            </button>
            {toolsOpen && (
              <div className="m3-m-tools-panel">
                <form id="team-query" className="m3-search-box" onSubmit={(event) => {
                  event.preventDefault()
                  setKeyword(pageState.draft.trim())
                  setPage(1)
                }}>
                  <Icon name="search" />
                  <input className="m3-tool-input" aria-label="昵称、邮箱或工作组" placeholder="支持搜索 ID、昵称、邮箱、工作组..."
                    value={pageState.draft} onChange={(event) => pageState.setDraft(event.target.value)} />
                </form>
                <span className="m3-select-wrap">
                  <select className="m3-tool-select" aria-label="选择分组" value={group} onChange={(e) => e.target.value === 'new' ? setForm('group') : setGroup(e.target.value)}>
                    <option value="*">选择分组</option>
                    {list.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    <option value="new">＋ 创建工作组</option>
                  </select>
                  <Icon name="expand_more" />
                </span>
                <span className="m3-select-wrap">
                  <select className="m3-tool-select" aria-label="状态" value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="">状态（全部）</option>
                    <option value="active">正常</option>
                    <option value="paused">已暂停</option>
                  </select>
                  <Icon name="expand_more" />
                </span>
                <span className="m3-select-wrap">
                  <select className="m3-tool-select" aria-label="角色" value={role} onChange={(e) => setRole(e.target.value)}>
                    <option value="">角色（全部）</option>
                    {Object.keys(roleInfo).map((key) => <option key={key}>{key}</option>)}
                  </select>
                  <Icon name="expand_more" />
                </span>
                <span className="m3-select-wrap">
                  <select className="m3-tool-select" aria-label="排序" value={sort} onChange={(event) => { setSort(event.target.value); setPage(1) }}>
                    <option value="">排序（默认）</option>
                    <option value="name">按名称排序</option>
                    <option value="role">按角色权限</option>
                    <option value="hosts">按主机数量</option>
                  </select>
                  <Icon name="expand_more" />
                </span>
                <div className="m3-m-tools-grid">
                  <button className="m3-tool-btn primary sm" form="team-query" type="submit">查询</button>
                  <button className="m3-tool-btn outlined sm" onClick={clear}>重置</button>
                </div>
                <div className="m3-m-tools-grid">
                  <button className="m3-tool-btn outlined sm" disabled={!members.data || !list.length} onClick={() => setForm('member')}>
                    <Icon name="person_add" />创建成员账号
                  </button>
                  <TeamActions members={batch} onDone={done} mobile />
                </div>
              </div>
            )}
            {members.data && !filtered.length && (
              <div className="m-empty-card">
                <Icon name="group_off" />
                <div className="m-empty-title">暂无匹配成员</div>
                <Button variant="outline" onClick={clear}>重置筛选</Button>
              </div>
            )}
            {rows.map((member) => {
              const owner = member.role === 'Owner'
              const current = member.id === self
              const suspended = member.status === 'paused'
              const tone = { Owner: 'warn', Admin: 'ok', Member: 'primary', Viewer: 'neutral' }[member.role]
              const scope = owner ? `全部 ${total} 台` : member.includeFutureHosts
                ? `全部 ${total} 台主机（含今后新增）`
                : member.hostCount ? `${member.hostCount} 台指定主机` : '无主机访问权限'
              return (
                <article key={member.id} className={`m3-kv-card m-team-card${suspended ? ' is-dim' : ''}`}>
                  <md-checkbox className="m3-kv-check" aria-label={`选择 ${member.name}`}
                    checked={checked.has(member.id)} {...{ disabled: owner || current }}
                    onChange={() => toggle([member], !checked.has(member.id))} />
                  <button
                    className="team-card-details"
                    aria-label={`查看成员 ${member.name}`}
                    aria-describedby={`team-status-${member.id} team-summary-${member.id}`}
                    onClick={() => select(member.id)}
                  >
                    <span className="m3-kv-row">
                      <span className="m3-kv-k">成员</span>
                      <span className="m3-kv-v m3-kv-member-trigger">
                        <span className="m3-cell-avatar" data-role={member.role}>
                          <span className="m3-cell-avatar-inner">
                            {owner ? <img className="avatar-img" src="/assets/avatar-owner.png" alt="" /> : Array.from(member.name)[0]}
                          </span>
                        </span>
                        <span className="ellipsis">{member.name}</span>
                        {current && <span className="m3-self-dot">我</span>}
                      </span>
                    </span>
                    <span className="m3-kv-row">
                      <span className="m3-kv-k">邮箱</span>
                      <span className="m3-kv-v mono"><span className="ellipsis">{member.email}</span></span>
                    </span>
                    <span className="m3-kv-row" id={`team-status-${member.id}`}>
                      <span className="m3-kv-k">状态</span>
                      <span className="m3-kv-v">
                        <span className={`status-pill ${suspended ? 'err' : 'ok'}`}>{suspended ? '已暂停' : '正常'}</span>
                      </span>
                    </span>
                    <span className="m3-kv-row">
                      <span className="m3-kv-k">分组</span>
                      <span className="m3-kv-v">
                        <span className="status-pill primary"><span className="ellipsis">{groupName(list, member.groupId)}</span></span>
                      </span>
                    </span>
                    <span className="m3-kv-row">
                      <span className="m3-kv-k">角色</span>
                      <span className="m3-kv-v"><span className={`status-pill ${tone}`}>{member.role}</span></span>
                    </span>
                    <span className="m3-kv-row" id={`team-summary-${member.id}`}>
                      <span className="m3-kv-k">权限信息</span>
                      <span className="m3-kv-v m3-kv-pills">
                        <span className="status-pill neutral">{scope}</span>
                        <span className="status-pill neutral">{owner ? roleInfo.Owner.codes.length : member.permissions?.length ?? 0} 项权限</span>
                        <span className="status-pill neutral">{member.automations?.length ?? 0} 枚 Token</span>
                      </span>
                    </span>
                  </button>
                  <div className="m3-kv-foot is-user">
                    <TeamActions mobile members={owner || current ? [] : [member]} onDone={done}
                      details={() => select(member.id)} edit={owner || current ? undefined : () => setAssign(member)} />
                  </div>
                </article>
              )
            })}
            {rows.length > 0 && (
              <nav className="m3-m-pager" aria-label="成员分页">
                <button className="m3-page-btn" aria-label="上一页" disabled={page === 1} onClick={() => setPage(page - 1)}><Icon name="chevron_left" /></button>
                <span className="mono">{page} / {pages}</span>
                <button className="m3-page-btn" aria-label="下一页" disabled={page === pages} onClick={() => setPage(page + 1)}><Icon name="chevron_right" /></button>
                <label className="m3-m-pager-jump">跳至
                  <input type="number" className="m3-m-pager-input" aria-label="跳转页码" min={1} max={pages}
                    onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
                    onBlur={({ currentTarget }) => {
                      if (currentTarget.value && currentTarget.validity.valid) setPage(currentTarget.valueAsNumber)
                      currentTarget.value = ''
                    }} />页
                </label>
              </nav>
            )}
          </div>
        </div>
      )}
      {assign && (
        <MemberForm
          member={assign}
          groups={list}
          total={total}
          onClose={() => setAssign(undefined)}
          saved={saved}
        />
      )}
      {active && (
        <MemberDetail member={active} groups={list} total={total} onClose={() => select('')} saved={saved} />
      )}
      {form === 'member' && (
        <MemberForm
          groups={list}
          total={total}
          onClose={() => setForm(null)}
          saved={() => {
            clear()
            saved()
          }}
        />
      )}
      {form === 'group' && (
        <NewGroup
          onClose={() => setForm(null)}
          saved={() => {
            groups.reload()
            setForm(null)
          }}
        />
      )}
    </section>
  )
}
