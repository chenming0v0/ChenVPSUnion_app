import { useState, type ReactNode } from 'react'
import { send } from '../../api/client'
import { useRemote } from '../../api/hooks'
import { can } from '../../api/permissions'
import type { AccessList, AuditEntry, Group, Note, Token, User } from '../../api/types'
import { AsyncState, Confirm, Panel } from '../../components/Common'
import { bytes, searchText } from '../../components/format'
import { Button, Icon, Ripple } from '../../components/md'
import { navigate, notify, useApp, useProfile, useRevision, useServers } from '../../stores/app'
import { AccessNavigation } from '../access/AccessNavigation'
import { MemberForm } from '../access/MemberForm'
import { MemberDetail, Team } from '../access/Team'
import { WorkgroupsPanel } from '../access/WorkgroupsPanel'
import { Tokens } from '../access/Tokens'
import { Audit } from './Audit'
import type { AccountPage } from './MobileAccount'
import { AccountAvatar } from './AccountAvatar'
import './mobile-manage.css'

const roleOrder = { Owner: 0, Admin: 1, Member: 2, Viewer: 3 }
export const byMemberRole = (a: User, b: User) => roleOrder[a.role] - roleOrder[b.role]

interface Navigation {
  open: (page: AccountPage) => void
  close: () => void
}

function useSummary() {
  const { user } = useProfile()
  const revision = useRevision()
  const admin = can(user, 'team:admin')
  const token = can(user, 'token:manage')
  const audit = can(user, 'audit:read')
  const members = useRemote<AccessList<User> & { sharing: boolean }>(admin ? '/members' : null, revision)
  const tokens = useRemote<AccessList<Token>>(token ? '/tokens' : null, revision)
  const logs = useRemote<AuditEntry[]>(audit ? '/audit' : null, revision)
  return {
    admin, token, audit, members,
    tokenText: tokens.data ? `已签发 ${tokens.data.items.length} 枚 PAT 令牌` : tokens.error || '正在读取令牌',
    logText: logs.data ? `已记录 ${logs.data.length} 条近期审计事件` : logs.error || '正在读取审计记录',
  }
}

export default function MobileManage({ open, close }: Navigation) {
  const { user, siteTitle } = useProfile()
  const { admin, token, audit, members, tokenText, logText } = useSummary()
  const hosts = useServers()
  const status = useApp(state => state.status)
  const [scrolled, setScrolled] = useState(false)
  function item(page: AccountPage, tone: string, icon: string, title: string, description: string) {
    return (
      <button type="button" className="m-acc-menu-item" data-action="m-acc-open-page" data-page={`manage-${page}`}
        onClick={() => open(page)}>
        <Ripple />
        <span className={`m-acc-circle-ico ${tone}`}><Icon name={icon} /></span>
        <span className="grow"><span className="m-acc-item-title">{title}</span>
          <span className="m-acc-item-sub">{description}</span></span>
      </button>
    )
  }
  return (
    <>
      <div className={`m-acc-topbar${scrolled ? ' scrolled' : ''}`} id="mAccTopbar">
        <md-icon-button type="button" data-action="close-mobile-account" title="关闭" aria-label="关闭" onClick={close}>
          <Icon name="close" />
        </md-icon-button>
        <span className="m-acc-title">{siteTitle}</span>
        <button className="m-acc-mini-avatar" data-action="m-acc-back-switcher" title="切换账号" aria-label="切换账号"
          tabIndex={scrolled ? 0 : -1} aria-hidden={!scrolled} onClick={() => open('switcher')}>
          <span className="m-acc-mini-avatar-in"><AccountAvatar user={user} /></span>
        </button>
      </div>
      <div className="m-acc-scroll" id="mAccScroll" onScroll={event => setScrolled(event.currentTarget.scrollTop > 74)}>
        <div className="m-acc-hero standalone">
          <button className="m-acc-avatar" data-action="m-acc-open-page" data-page="manage-profile"
            aria-label="编辑个人信息" onClick={() => open('profile')}>
            <span className="m-acc-avatar-in"><AccountAvatar user={user} /></span>
            <span className="m-acc-avatar-edit"><Icon name="edit" /></span>
          </button>
          <div className="grow">
            <div className="m-manage-name">{user.name}</div>
            <div className="mono m-manage-email">{user.email}</div>
            <span className={`m-acc-role-badge role-${user.role.toLowerCase()}`}>{user.role}</span>
          </div>
          <button className="m-acc-expand-btn" data-action="m-acc-back-switcher" title="切换账号" aria-label="切换账号"
            onClick={() => open('switcher')}><Icon name="expand_more" /></button>
        </div>
        {admin && <button className="m-acc-team-strip" data-action="m-acc-open-page" data-page="manage-team-overview"
          onClick={() => open('overview')}>
          <Ripple /><Icon name="groups" />
          <span>团队成员{members.data && `（${members.data.items.length} 人）`}</span>
          <span className="m-acc-avatar-stack">
            {members.data?.items.slice().sort(byMemberRole).slice(0, 4).map(member => (
              <span key={member.id} className="m-acc-stack-dot" data-role={member.role}><AccountAvatar user={member} /></span>
            ))}
          </span>
        </button>}
        <div className="m-acc-menu-group">
          {item('models', 'purple', 'auto_awesome', '默认模型', '设置各个功能的默认模型')}
          {item('providers', 'purple', 'psychology', '提供商', '配置 AI 提供商')}
          {admin && item('team', 'purple', 'admin_panel_settings', '团队与主机权限分配',
            `成员管理、分配主机节点、当前可见 ${hosts.length}/${members.data?.totalHosts ?? '—'} 台`)}
          {token && item('tokens', 'purple', 'vpn_key', 'API Token 与访问凭证', `${tokenText}、启停与新建`)}
        </div>
        <div className="m-acc-menu-group">
          {item('profile', 'green', 'badge', '个人信息', `修改头像、姓名、邮箱、电话与工作组（${user.role}）`)}
        </div>
        <div className="m-acc-menu-group">
          {item('security', 'blue', 'shield', '安全性与登录', '两步验证、通行密钥、登录设备与近期安全活动')}
          {audit && item('logs', 'blue', 'history', '操作与安全日志', `${logText}与切换记录`)}
          {item('sync', 'blue', 'hub', '关联的设备与云同步',
            `${{ live: '已连接', lost: '连接中断', connecting: '连接中' }[status]} · Web 与手机端同步`)}
        </div>
      </div>
    </>
  )
}

export function ManagedPage({ page, open, close, query }: Navigation & { page: AccountPage; query: string }) {
  const { user } = useProfile()
  const props = { desktopQuery: '', clearSearch: () => {} }
  let content: ReactNode
  if (page === 'overview' && can(user, 'team:admin')) content = <Overview open={open} close={close} query={query} />
  else if (page === 'team' && can(user, 'team:admin')) content = <Team {...props} />
  else if (page === 'tokens' && can(user, 'token:manage')) content = <Tokens {...props} />
  else if (page === 'logs' && can(user, 'audit:read')) content = <Audit />
  else return <button className="m-acc-inline-link" onClick={() => open('manage')}>当前账号无权访问，返回账号管理</button>
  return <AccessNavigation.Provider value={open}>{content}</AccessNavigation.Provider>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <div className="m-acc-section-head">
    <div className="m-acc-section-title">{title}</div><div className="m-acc-section-sub">{children}</div>
  </div>
}

function Quota({ total }: { total: number }) {
  const hosts = useServers()
  const pct = total ? Math.min(100, hosts.length / total * 100) : 0
  const samples = hosts.flatMap(host => host.metrics ? [host.metrics] : [])
  const cpu = samples.reduce((sum, metrics) => sum + metrics.cpuCores, 0)
  const mem = samples.reduce((sum, metrics) => sum + metrics.memTotal, 0)
  const disk = samples.reduce((sum, metrics) => sum + (metrics.disks?.reduce((n, d) => n + d.total, 0) ?? 0), 0)
  return <>
    <div className="m-acc-quota-track">
      <div className="m-acc-quota-fill" style={{ width: `${pct}%` }} /><span className="m-acc-quota-dot" />
    </div>
    <div className="m-acc-seg-val muted">已授权 {hosts.length} 台（在线 {hosts.filter(h => h.status === 'online').length}），共 {total} 台
      {!!samples.length && ` · ${samples.length} 台采样：${cpu} vCPU / ${bytes(mem)} / ${bytes(disk)}`}</div>
  </>
}

function Overview({ open, close, query }: Navigation & { query: string }) {
  const { user } = useProfile()
  const revision = useRevision()
  const { members, token, audit, tokenText, logText } = useSummary()
  const groups = useRemote<Group[]>('/groups', revision)
  const notes = useRemote<Note[]>(can(user, 'notes:read') ? '/notes' : null, revision)
  const [selected, select] = useState('')
  const [manageGroups, setManageGroups] = useState(false)
  const [help, explain] = useState('')
  const [confirm, ask] = useState<'stop' | 'resume' | 'disband' | null>(null)
  const data = members.data
  if (!data || !groups.data) return <><AsyncState value={members} /><AsyncState value={groups} /></>
  const { items, totalHosts, sharing } = data
  const owner = user.role === 'Owner'
  const member = items.find(item => item.id === selected)
  const detailProps = {
    total: totalHosts, groups: groups.data, onClose: () => select(''),
    saved: () => { select(''); members.reload() },
  }
  function helpButton(topic: string) {
    return <button className="m-acc-inline-link" data-action="m-acc-show-help" data-topic={topic}
      onClick={() => explain(topic)}>了解详情</button>
  }
  function link(page: 'team' | 'tokens' | 'logs' | 'notes', icon: string, title: string, description?: ReactNode) {
    const badge = page === 'logs' || page === 'notes'
    return <button className="m-acc-seg-item" data-action={page === 'notes' ? 'm-acc-goto-notes' : 'm-acc-open-page'}
      data-page={page === 'notes' ? undefined : `manage-${page}`}
      onClick={() => {
        if (page === 'notes') { close(); navigate('notes') }
        else open(page)
      }}>
      <Ripple />
      <span className={badge ? `m-acc-app-badge ${page}` : 'm-acc-seg-ico'}><Icon name={icon} /></span>
      <div className="m-acc-seg-body"><div className="m-acc-seg-title">{title}</div>
        {typeof description === 'string' ? <div className="m-acc-seg-val muted">{description}</div> : description}
      </div>
      <span className="m-acc-seg-trail"><Icon name="open_in_new" /></span>
    </button>
  }
  const matches = (text: string) => searchText(query, text)
  const people = items.filter(item => searchText(query, item.name, item.email, item.role, '成员')).sort(byMemberRole)
  const invite = matches('创建 邀请 新成员')
  const manageWg = matches('工作组 管理 分组 重命名')
  const quota = matches('集群可见主机配额 权限 节点')
  const matrix = matches('主机权限矩阵与角色细粒度管理 RBAC')
  const share = owner && matches('停止共享 恢复共享')
  const automation = token && matches('API Token 令牌 自动化凭证')
  const activity = audit && matches('审计 日志 集群变更与运维活动')
  const checklist = can(user, 'notes:read') && matches('主机备忘录 运维清单 记事')
  const disband = owner && matches('删除 解散 团队群组')
  const roles = { Owner: '团队群组管理员', Admin: '运维管理员', Member: '成员', Viewer: '只读成员' }
  return <>
    <div className="m-acc-page-head">
      <div className="m-acc-page-h1">辰林团队群组</div>
      <div className="m-acc-page-desc">借助团队群组，您可与成员按需共享服务器节点、Docker 运维权限与密钥档案。{helpButton('团队群组权限')}</div>
    </div>
    {!(people.length || invite || manageWg || quota || matrix || share || automation || activity || checklist || disband) &&
      <div role="status">未找到匹配的成员或设置</div>}
    {(!!people.length || invite || manageWg) && <div className="m-acc-seg-group">
      {people.map(item => <button className="m-acc-seg-item" key={item.id} data-action="m-acc-open-member"
        data-user={item.id} onClick={() => select(item.id)}>
        <Ripple />
        <span className="m-acc-member-avatar" data-role={item.role}><AccountAvatar user={item} /></span>
        <div className="m-acc-seg-body">
          <div className="m-acc-seg-title">{item.name}</div>
          <div className="m-acc-seg-val muted">{roles[item.role]}{item.status === 'paused' && ' · 已暂停'}</div>
        </div>
        {item.id === user.id && <span className="status-pill primary">当前</span>}
      </button>)}
      {invite && <button className="m-acc-seg-item" data-action="open-invite-member" onClick={() => select('new')}>
        <Ripple />
        <span className="m-acc-member-avatar"><Icon name="person_add" /></span>
        <div className="m-acc-seg-body"><div className="m-acc-seg-title">邀请或创建新成员</div>
          <div className="m-acc-seg-val muted">分配工作组、角色与可见服务器节点</div></div>
      </button>}
      {manageWg && <button className="m-acc-seg-item" data-action="open-workgroups" onClick={() => setManageGroups(true)}>
        <Ripple />
        <span className="m-acc-member-avatar"><Icon name="workspaces" /></span>
        <div className="m-acc-seg-body"><div className="m-acc-seg-title">工作组管理</div>
          <div className="m-acc-seg-val muted">共 {groups.data.length} 个工作组 · 新建、重命名与成员归属</div></div>
        <span className="m-acc-seg-trail"><Icon name="chevron_right" /></span>
      </button>}
    </div>}
    {(quota || matrix || share) && <>
      <Section title="ChenVPSUnion 集群资源池">{sharing ? '您正在与团队成员共享此集群节点配额' : '已暂停向其他成员共享集群节点配额'}</Section>
      <div className="m-acc-seg-group">
        {quota && link('team', 'cloud_queue', '集群可见主机配额', <Quota total={totalHosts} />)}
        {matrix && link('team', 'auto_awesome', '主机权限矩阵与角色细粒度管理')}
        {share && <button className="m-acc-seg-item" data-action="m-acc-toggle-team-share"
          onClick={() => ask(sharing ? 'stop' : 'resume')}>
          <Ripple /><span className="m-acc-seg-title">{sharing ? '停止共享' : '恢复向团队共享集群'}</span>
        </button>}
      </div>
    </>}
    {automation && <>
      <Section title="运维协同">与团队共享节点运维能力、容器编排与自动化令牌</Section>
      <div className="m-acc-seg-group">{link('tokens', 'vpn_key', 'API Token 与自动化凭证', `${tokenText} · 支持按主机范围隔离`)}</div>
    </>}
    {(activity || checklist) && <>
      <Section title="组织">确保变更记录井井有条，且每位成员都及时知晓</Section>
      <div className="m-acc-seg-group">
        {activity && link('logs', 'event_note', '集群变更与运维活动', logText)}
        {checklist && link('notes', 'lightbulb', '主机备忘与运维清单', notes.data
          ? `您可与成员共享 ${notes.data.length} 条节点维护记事` : notes.error || '正在读取备忘')}
      </div>
    </>}
    {disband && <>
      <Section title="解散或重置您的团队群组">停用共享后，除 Owner 外的成员都将无法访问共享主机。{helpButton('解散团队说明')}</Section>
      <div className="m-acc-seg-group">
        <button className="m-acc-seg-item" data-action="m-acc-confirm-disband-team" onClick={() => ask('disband')}>
          <Ripple /><span className="m-acc-seg-ico"><Icon name="delete_outline" /></span>
          <span className="m-acc-seg-title">删除团队群组</span>
        </button>
      </div>
    </>}
    {member && <MemberDetail member={member} {...detailProps} />}
    {selected === 'new' && <MemberForm {...detailProps} />}
    {manageGroups && (
      <WorkgroupsPanel
        groups={groups.data}
        members={items}
        onClose={() => setManageGroups(false)}
        onChanged={() => {
          groups.reload()
          members.reload()
        }}
        onViewMember={(uid) => {
          setManageGroups(false)
          select(uid)
        }}
      />
    )}
    {help && <Panel title={help} kind="dialog" onClose={() => explain('')}>
      <div className="panel-body stack">{help === '团队群组权限'
        ? '在成员详情中查看已授权的主机和权限，或选择分配权限来更新工作组、主机范围和允许的操作。'
        : '此操作仅停用集群共享，不删除成员账号、主机或授权记录。Owner 可在资源池中恢复共享。'}
        <Button onClick={() => explain('')}>知道了</Button>
      </div>
    </Panel>}
    {confirm && <Confirm title={confirm === 'disband' ? '确认解散团队群组？' : confirm === 'resume' ? '恢复向团队共享集群？' : '确认停止共享？'}
      confirm={confirm === 'resume' ? '确认恢复共享' : '确认停用共享'} danger={confirm !== 'resume'}
      onClose={() => ask(null)} onConfirm={async () => {
        const result = await send<{ sharing: boolean }>('/team/sharing', { sharing: confirm === 'resume' }, 'PATCH')
        ask(null)
        members.reload()
        notify(result.sharing ? '已恢复向团队成员共享集群' : '已暂停团队集群共享')
      }}>
      {confirm === 'resume' ? '其他成员将按原有授权重新获得主机访问权限。'
        : '除 Owner 外的成员将失去共享主机访问权限。此操作仅停用共享，不删除账号、主机或原有授权。'}
    </Confirm>}
  </>
}
