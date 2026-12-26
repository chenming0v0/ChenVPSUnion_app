import { useContext } from 'react'
import { AccessNavigation } from './AccessNavigation'
import { useMobile } from '../../api/hooks'
import { can, permissions } from '../../api/permissions'
import type { User } from '../../api/types'
import { Button, Icon } from '../../components/md'
import { navigate, useProfile, useServers } from '../../stores/app'
import { serverStatus } from '../servers/Telemetry'
import { AccountAvatar } from '../account/AccountAvatar'
import { roleInfo } from './MemberForm'
import './member-detail.css'

// Labels describe granted codes only; role presets must not supply missing grants.
const details: Record<string, [string, string]> = {
  'server:read': ['主机只读查看', '查看已分配主机的监控指标、状态与基础信息'],
  'server:all': ['主机全量管理', '管理授权范围内的主机节点、探针与生命周期'],
  'docker:all': ['Docker 全量管理', '启停、重启、删除容器、拉取镜像、Exec 终端与网络/卷管理'],
  'docker:read': ['Docker 只读查看', '查看容器状态、端口映射与实时日志（无变更操作）'],
  'docker:restart': ['重启 Docker 容器', '对已分配主机上的容器执行重启操作（含写操作）'],
  'docker:pull': ['拉取更新镜像', '拉取 Docker 镜像（含写操作）'],
  'bash:exec': ['SSH / Bash 终端执行', '连接主机交互式 Bash 终端执行 Shell 命令（高危写操作）'],
  'notes:all': ['全部备忘录管理', '查看、新增、编辑与删除授权主机的备忘'],
  'notes:read': ['查看主机备忘录', '只读查看已分配主机的运维备忘与配置记录'],
  'token:manage': ['API Token 管理', '签发、暂停、恢复及永久吊销 API 访问令牌'],
  'team:admin': ['团队与成员权限管理', '创建成员账号、调整工作组/角色、分配主机与暂停/移除成员'],
  'audit:read': ['查看操作日志', '查看操作记录与执行结果'],
}

function MemberHosts({ member, total }: { member: User; total: number }) {
  const servers = useServers()
  const byId = new Map(servers.map((host) => [host.id, host]))
  const all = member.role === 'Owner' || member.includeFutureHosts
  // Use the console's host order, not the random identifier order of the grant table.
  const grants = new Set(member.serverIds)
  const ids = servers.filter((host) => all || grants.has(host.id)).map((host) => host.id)
  if (!all) ids.push(...[...grants].filter((id) => !byId.has(id)))
  return (
    <section className="member-section">
      <div className="spread">
        <h3>已分配主机 <span className="mono">{member.hostCount} / {total}</span> 台</h3>
        <small className={all ? 'accent' : member.hostCount ? '' : 'critical'}>
          {all ? '含今后新增主机' : member.hostCount ? '仅限指定名单' : '无主机访问权限'}
        </small>
      </div>
      {ids.length ? (
        <ul>
          {ids.map((id) => {
            const host = byId.get(id)
            const [label, tone] = host ? serverStatus[host.mode === 'ssh' ? 'ssh-only' : host.status] : ['未知', 'neutral']
            return (
              <li key={id}>
                <span className={`member-host-dot ${tone}`} aria-hidden="true" />
                <div className="grow">
                  {host?.name ?? id}
                  <p className="mono">{host ? [host.ip, host.region].filter(Boolean).join(' · ') : '当前不可见'}</p>
                </div>
                <span className={`status-pill ${tone}`}>{label}</span>
              </li>
            )
          })}
        </ul>
      ) : <p className="muted">暂无主机</p>}
    </section>
  )
}

export function MemberReadout({ member, group, total }: { member: User; group: string; total: number }) {
  const { user } = useProfile()
  const open = useContext(AccessNavigation)
  const owner = member.role === 'Owner'
  const paused = member.status === 'paused'
  const role = roleInfo[member.role]
  const mobile = useMobile()
  const codes = owner ? Object.keys(permissions) : member.permissions ?? []
  const tokens = member.automations ?? []
  return (
    <div className="panel-body stack">
      <div className="inline member-identity">
        <span className="member-portrait" data-role={member.role} aria-hidden="true">
          <span className="g-avatar-inner">
            {mobile ? (
              owner ? <img className="avatar-img" src="/assets/avatar-owner.png" alt="" /> : Array.from(member.name)[0]
            ) : <AccountAvatar user={member} />}
          </span>
        </span>
        <div className="grow">
          <div className="row">
            <h3>{member.name}</h3>
            <span className={`status-pill ${owner ? 'primary' : member.role === 'Admin' ? 'ok' : 'neutral'}`}>{mobile ? member.role : role.label}</span>
            <span className={`status-pill ${paused ? 'err' : 'ok'}`}>{paused ? '已暂停' : '正常'}</span>
            {member.id === user.id && <small className="accent">当前登录</small>}
          </div>
          <p className="mono">{member.email}</p>
        </div>
      </div>
      {paused && (
        <p className="member-paused" role="status">
          <Icon name="pause_circle" />该成员账号已暂停访问，目前无法登录或操作任何已授权主机。
        </p>
      )}
      <dl>
        <dt>所属工作组</dt><dd>{group}</dd>
        <dt>团队角色</dt><dd>{mobile && `${member.role} · `}{role.label}</dd>
        <dt>两步验证</dt><dd>{member.twoFactorEnabled ? '已启用' : '未启用'}</dd>
      </dl>
      <hr />
      <MemberHosts member={member} total={total} />
      <hr />
      <section className="member-section">
        <h3>操作权限 · {codes.length} 项</h3>
        {codes.length ? (
          <ul>
            {codes.map((code) => {
              const [label, description] = details[code] ?? [permissions[code] || code, '自定义或历史权限']
              return (
                <li key={code}>
                  <Icon name={code.endsWith(':read') ? 'visibility' : 'tune'} />
                  <div className="grow">
                    {label}
                    <p>{description}{!role.codes.includes(code) && ' · 附加授权'}</p>
                  </div>
                  <code>{code}</code>
                </li>
              )
            })}
          </ul>
        ) : <p className="muted">当前没有任何操作权限</p>}
      </section>
      {tokens.length > 0 && (
        <>
          <hr />
          <section className="member-section">
            <div className="spread">
              <h3>关联 Token · {tokens.length} 枚</h3>
              {can(user, 'token:manage') && <Button variant="text" onClick={() => open ? open('tokens') : navigate('tokens')}>前往管理</Button>}
            </div>
            <ul>
              {tokens.map((token) => (
                <li key={token.id}>
                  <Icon name="key" />
                  <div className="grow">
                    <span>{token.name}</span>
                    <p>{token.task || '未填写关联任务'}</p>
                  </div>
                  <span className="status-pill neutral">{token.issued ? '由该成员签发' : '该成员负责'}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  )
}
