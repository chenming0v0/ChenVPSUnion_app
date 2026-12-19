import { useState } from 'react'
import { segment, send } from '../../api/client'
import { useAction, useMobile, useRemote } from '../../api/hooks'
import { permissions } from '../../api/permissions'
import type { AccessList, Group, User } from '../../api/types'
import { AsyncState, Avatar, Confirm, Empty, ErrorText, PageTitle, Panel } from '../../components/Common'
import { searchText } from '../../components/format'
import { Button, Field, Icon, Submit } from '../../components/md'
import { navigate, notify, useProfile, useRevision, useServers } from '../../stores/app'
import { groupName, MemberForm, roleInfo } from './MemberForm'
import { HostList, PermissionList } from './Scope'
import './mobile-access.css'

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
function MemberDetail({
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
  const codes = owner ? Object.keys(permissions) : (member.permissions ?? [])
  async function changeStatus() {
    const path = `/members/${segment(member.id)}`
    if (confirm === '移除') await send(path, {}, 'DELETE')
    else await send(path, { status: confirm === '暂停' ? 'paused' : 'active' }, 'PATCH')
    saved()
    notify(`已${confirm}成员 ${member.name}`)
  }
  return (
    <Panel className="member-sheet" title="成员权限详情（只读）" onClose={onClose}>
      <div className="panel-body stack">
        <MemberHeader member={member} />
        <dl className="info">
          <dt>所属工作组</dt>
          <dd>{groupName(groups, member.groupId)}</dd>
          <dt>团队角色</dt>
          <dd>
            {member.role} · {roleInfo[member.role].label}
          </dd>
          <dt>两步验证</dt>
          <dd>{member.twoFactorEnabled ? '已启用' : '未启用'}</dd>
        </dl>
        <hr />
        <ScopeSummary member={member} total={total} />
        <HostList all={owner || member.includeFutureHosts} ids={member.serverIds ?? []} />
        <hr />
        <h3>操作权限 · {codes.length} 项</h3>
        <PermissionList codes={codes} />
        <Automations member={member} />
      </div>
      {!self && !owner && (
        <footer className="actions">
          <Button variant="text" onClick={() => setConfirm('移除')}>
            移除成员
          </Button>
          <Button variant="outline" onClick={() => setConfirm(member.status === 'paused' ? '恢复' : '暂停')}>
            {member.status === 'paused' ? '恢复访问' : '暂停访问'}
          </Button>
          <Button variant="primary" icon="edit" onClick={() => edit(true)}>
            编辑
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
  const servers = useServers()
  const self = useProfile().user.id
  const [assign, setAssign] = useState<User>()
  const mobile = useMobile()
  const revision = useRevision()
  const members = useRemote<AccessList<User>>('/members', revision)
  const groups = useRemote<Group[]>('/groups', revision)
  const [group, setGroup] = useState('*')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const query = desktopQuery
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
      searchText(query, item.name, item.email, item.role, groupName(list, item.groupId)),
  )
  const active = all.find((item) => item.id === selected)
  const reset = () => {
    clearSearch()
    setGroup('*')
    setRole('')
    setStatus('')
  }
  const saved = () => {
    setForm(null)
    setAssign(undefined)
    select('')
    members.reload()
  }
  return (
    <section className="page access-page">
      {mobile ? (
        <div className="m-sub-topbar">
          <md-icon-button type="button" aria-label="返回" onClick={() => navigate('more')}>
            <Icon name="arrow_back" />
          </md-icon-button>
          <span className="m-sub-title">
            团队成员与权限 ({filtered.length}/{all.length})
          </span>
          <button className="m-acc-sub-pill-btn" aria-label="创建成员账号" onClick={() => setForm('member')}>
            <Icon name="person_add" />
            创建
          </button>
        </div>
      ) : (
        <PageTitle
          title="团队与权限管理 (Team)"
          subtitle="按工作组、角色与状态管理成员；点击成员卡片先核对只读详情，账号切换统一放在右上角头像菜单"
        >
          <Button
            variant="primary"
            icon="person_add"
            disabled={!members.data || !list.length}
            onClick={() => setForm('member')}
          >
            创建成员账号
          </Button>
        </PageTitle>
      )}
      {!mobile ? (
        <>
          <div className="cluster-status-bar" aria-label="工作组筛选">
            {[{ id: '*', name: '全部工作组' }, ...list].map((item) => (
              <button
                className={`cluster-stat-chip ${group === item.id ? 'active' : ''}`}
                key={item.id}
                onClick={() => setGroup(item.id)}
              >
                <span>{item.name}</span>
                <strong className="mono">
                  {item.id === '*' ? all.length : all.filter((user) => user.groupId === item.id).length}
                </strong>
              </button>
            ))}
            <button
              className="access-add-group"
              aria-label="创建工作组"
              title="创建工作组"
              onClick={() => setForm('group')}
            >
              <Icon name="add" />
            </button>
            <span className="cluster-stat-meta">
              集群主机总数 <strong className="mono">{total}</strong> 台
            </span>
          </div>
          <div className="cluster-status-bar" style={{ marginTop: -4 }}>
            {['', 'active', 'paused'].map((key) => (
              <button
                className={`dk-filter-pill ${key === status ? 'active' : ''}`}
                key={key}
                onClick={() => setStatus(key)}
              >
                {key
                  ? `${key === 'active' ? '正常' : '已暂停'} (${all.filter((u) => u.status === key).length})`
                  : '全部状态'}
              </button>
            ))}
            <span className="access-divider" />
            {['', ...Object.keys(roleInfo)].map((key) => (
              <button
                className={`dk-filter-pill ${key === role ? 'active' : ''}`}
                key={key}
                onClick={() => setRole(key)}
              >
                {key || '全部角色'}
              </button>
            ))}
            {(group !== '*' || status || role || query) && (
              <Button variant="text" onClick={reset}>
                重置筛选
              </Button>
            )}
          </div>
        </>
      ) : (
        <div className="m-filter-panel">
          <div className="m-filter-strip" aria-label="工作组筛选">
            {[{ id: '*', name: '全部工作组' }, ...list].map((item) => (
              <button
                key={item.id}
                className={`m-stat-pill ${group === item.id ? 'active' : ''}`}
                onClick={() => setGroup(item.id)}
              >
                {item.name} (
                {item.id === '*' ? all.length : all.filter((user) => user.groupId === item.id).length})
              </button>
            ))}
            <button className="m-stat-pill" onClick={() => setForm('group')}>
              创建工作组
            </button>
          </div>
          <div className="m-filter-strip">
            {['', 'active', 'paused'].map((key) => (
              <button
                key={key}
                className={`m-stat-pill ${status === key ? 'active' : ''}`}
                onClick={() => setStatus(key)}
              >
                {!key ? '全部状态' : key === 'active' ? '正常' : '已暂停'}
              </button>
            ))}
            <span className="m-filter-divider" />
            {Object.keys(roleInfo).map((key) => (
              <button
                className={`m-stat-pill ${role === key ? 'active' : ''}`}
                key={key}
                onClick={() => setRole(key === role ? '' : key)}
              >
                {key}
              </button>
            ))}
          </div>
        </div>
      )}
      <AsyncState value={groups} />
      <AsyncState value={members} />
      {members.data && !filtered.length && (
        <Empty title="没有符合条件的成员" icon="person_search">
          <Button onClick={reset}>显示全部成员</Button>
        </Empty>
      )}
      {!mobile ? (
        <div className="card-grid-2">
          {filtered.map((member) => {
            const current = member.id === self
            const allHosts = member.role === 'Owner' || member.includeFutureHosts
            const names = (member.serverIds ?? []).map(
              (id) => servers.find((host) => host.id === id)?.name ?? id,
            )
            const codes = member.permissions?.length
              ? member.permissions
              : member.role === 'Owner'
                ? Object.keys(permissions)
                : []
            const count = member.automations?.length ?? 0
            return (
              <article
                key={member.id}
                className={`surface-card member-card ${current ? 'is-me' : ''} ${member.status === 'paused' ? 'is-suspended' : ''}`}
              >
                <button
                  className="member-info"
                  aria-label={`查看成员 ${member.name}`}
                  onClick={() => select(member.id)}
                >
                  <div className="inline user-row">
                    <span className="g-avatar-trigger">
                      <span className="g-avatar-inner">
                        {member.role === 'Owner' ? (
                          <img className="avatar-img" src="/assets/avatar-owner.png" alt="" />
                        ) : (
                          Array.from(member.name)[0]
                        )}
                      </span>
                    </span>
                    <div className="grow">
                      <div className="pills">
                        <span className="access-name">{member.name}</span>
                        <span
                          className={`status-pill ${member.role === 'Owner' ? 'primary' : member.role === 'Admin' ? 'ok' : 'neutral'}`}
                        >
                          {member.role}
                        </span>
                        <span className={`status-pill tiny ${member.status === 'active' ? 'ok' : 'warn'}`}>
                          {member.status === 'active' ? '正常' : '已暂停'}
                        </span>
                        {current && <span className="status-pill primary tiny">当前登录</span>}
                      </div>
                      <div className="mono access-caption">
                        {member.email} · {groupName(list, member.groupId)}
                      </div>
                    </div>
                    <Icon name="more_horiz" />
                  </div>
                  <div>
                    <div className="access-label">
                      已分配可使用的服务器（{member.hostCount} / {total} 台）
                      <small>
                        {allHosts ? '含今后新增主机' : member.hostCount ? '不含今后新增' : '无访问权限'}
                      </small>
                    </div>
                    <div className="pills">
                      {allHosts ? (
                        <span className="status-pill primary">全部主机（{total} 台）</span>
                      ) : !member.hostCount ? (
                        <span className="status-pill err">无主机访问权限（0 台）</span>
                      ) : (
                        names.slice(0, 4).map((name, i) => (
                          <span key={i} className="status-pill primary">
                            {name}
                          </span>
                        ))
                      )}
                      {names.length > 4 && (
                        <span className="status-pill neutral">+{names.length - 4} 台</span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="access-label">
                      功能权限范围（{codes.length} 项 · {roleInfo[member.role]?.label}）
                    </div>
                    <div className="pills">
                      {codes.map((code) => (
                        <span key={code} className="status-pill neutral mono" title={permissions[code]}>
                          {code}
                        </span>
                      ))}
                      {!codes.length && <span className="status-pill err">无操作权限</span>}
                    </div>
                  </div>
                </button>
                <div className="card-foot">
                  <span>{count ? `关联 ${count} 枚有效 Token` : '无关联自动化 Token'}</span>
                  <div className="row">
                    <Button variant="text" onClick={() => select(member.id)}>
                      只读详情
                    </Button>
                    {!current && member.role !== 'Owner' && (
                      <Button variant="outline" icon="tune" onClick={() => setAssign(member)}>
                        分配服务器与权限
                      </Button>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="m-sub-body">
          {filtered.map((member) => {
            const current = member.id === self,
              full = member.includeFutureHosts || member.role === 'Owner'
            const names = (member.serverIds ?? []).map(
              (id) => servers.find((host) => host.id === id)?.name ?? id,
            )
            const summary = full
              ? `全部 ${total} 台主机（含今后新增）`
              : !member.hostCount
                ? '无主机访问权限（0 台）'
                : `${member.hostCount} 台 · ${names.slice(0, 2).join('、')}${names.length > 2 ? ' 等' : ''}`
            return (
              <article
                key={member.id}
                className={`m-acc-sub-card m-team-card ${current ? 'active' : ''} ${member.status === 'paused' ? 'is-suspended' : ''}`}
              >
                <button
                  className="mobile-member"
                  aria-label={`查看成员 ${member.name}`}
                  onClick={() => select(member.id)}
                >
                  <div className="m-team-card-head">
                    <span className="g-avatar-trigger">
                      <span className="g-avatar-inner">
                        {member.role === 'Owner' ? (
                          <img className="avatar-img" src="/assets/avatar-owner.png" alt="" />
                        ) : (
                          member.name[0]
                        )}
                      </span>
                    </span>
                    <div className="grow">
                      <div className="m-team-card-title-row">
                        <span className="m-team-card-name">{member.name}</span>
                        <span className={`m-acc-role-badge role-${member.role.toLowerCase()}`}>
                          {member.role}
                        </span>
                        <span className={`status-pill ${member.status === 'paused' ? 'err' : 'ok'}`}>
                          {member.status === 'paused' ? '已暂停' : current ? '当前' : '正常'}
                        </span>
                      </div>
                      <div className="m-team-card-sub">
                        {groupName(list, member.groupId)} · {member.email}
                      </div>
                    </div>
                    <md-icon className="m-team-card-chevron">chevron_right</md-icon>
                  </div>
                  <div className={`m-team-scope-bar ${member.hostCount ? '' : 'is-empty'}`}>
                    <Icon name={member.hostCount ? 'dns' : 'block'} />
                    <span>{summary}</span>
                  </div>
                </button>
                <div className="m-team-card-foot">
                  <div className="m-team-meta-group">
                    <span className="m-team-meta-item">
                      <Icon name="verified_user" />
                      {member.role === 'Owner'
                        ? Object.keys(permissions).length
                        : (member.permissions?.length ?? 0)}{' '}
                      项权限
                    </span>
                    {!!member.automations?.length && (
                      <span className="m-team-meta-item">
                        <Icon name="key" />
                        {member.automations.length} 枚 Token
                      </span>
                    )}
                  </div>
                  {current || member.role === 'Owner' ? (
                    <button className="m-acc-mini-btn tonal" onClick={() => select(member.id)}>
                      <Icon name="visibility" />
                      查看详情
                    </button>
                  ) : (
                    <button className="m-acc-mini-btn tonal" onClick={() => setAssign(member)}>
                      <Icon name="tune" />
                      分配权限
                    </button>
                  )}
                </div>
              </article>
            )
          })}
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
            reset()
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
