import { useState } from 'react'
import { segment, send } from '../../api/client'
import { canGrant, permissions } from '../../api/permissions'
import type { Group, Role, User } from '../../api/types'
import { Tag, Confirm, Panel } from '../../components/Common'
import { Button, Field, Icon, Password, Select, Submit } from '../../components/md'
import { notify, useProfile, useServers } from '../../stores/app'
import { HostList, HostPicker, hostName, PermissionList, PermissionPicker } from './Scope'

export const roleInfo = {
  Owner: { label: '所有者', description: '拥有全部主机与团队管理权限。', codes: Object.keys(permissions) },
  Admin: {
    label: '运维管理员',
    description: '建议管理 Docker、终端和团队，并查看主机与备忘。',
    codes: ['server:read', 'docker:all', 'bash:exec', 'notes:read', 'team:admin'],
  },
  Member: {
    label: '普通成员',
    description: '建议查看主机、备忘与容器，并允许重启容器。',
    codes: ['server:read', 'docker:read', 'docker:restart', 'notes:read'],
  },
  Viewer: { label: '只读访客', description: '建议只查看分配主机的状态和指标。', codes: ['server:read'] },
}
export const groupName = (groups: Group[], id: string) => groups.find((group) => group.id === id)?.name || '未分组'

interface MemberFormProps {
  member?: User
  groups: Group[]
  total: number
  onClose: () => void
  saved: () => void
}
export function MemberForm({ member: initialMember, groups, total, onClose, saved }: MemberFormProps) {
  const { user } = useProfile()
  const preset = (role: Role) => roleInfo[role].codes.filter((code) => canGrant(user, code))
  // 编辑期间的成员列表刷新不能把其他管理员的新改动误判为本次编辑。
  const [member] = useState(initialMember)
  const [name, setName] = useState(member?.name ?? '')
  const [email, setEmail] = useState(member?.email ?? '')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>(member?.role ?? 'Viewer')
  const [group, setGroup] = useState(member?.groupId ?? user.groupId ?? groups[0]?.id ?? '')
  const [all, setAll] = useState(member?.includeFutureHosts ?? false)
  const [ids, setIds] = useState(member?.serverIds ?? [])
  const [codes, setCodes] = useState(member?.permissions ?? preset('Viewer'))
  const [preview, setPreview] = useState(false)
  const hosts = useServers()
  const selected = all ? [] : ids
  const count = all ? total : selected.length
  const patch: Partial<User> = {}
  const changes: string[] = []
  function compare(title: string, before: string[], after: string[], label: (id: string) => string) {
    const added = after.filter((id) => !before.includes(id))
    const removed = before.filter((id) => !after.includes(id))
    if (added.length) changes.push(`新增${title} · ${added.map(label).join('、')}`)
    if (removed.length) changes.push(`收回${title} · ${removed.map(label).join('、')}`)
    return added.length > 0 || removed.length > 0
  }
  if (member) {
    if (member.name !== name.trim()) {
      patch.name = name.trim()
      changes.push(`昵称 · ${member.name} → ${patch.name}`)
    }
    if (member.groupId !== group) {
      patch.groupId = group
      changes.push(`工作组 · ${groupName(groups, member.groupId)} → ${groupName(groups, group)}`)
    }
    if (member.role !== role) {
      patch.role = role
      changes.push(`角色 · ${member.role} → ${role}`)
    }
    if (member.includeFutureHosts !== all) {
      patch.includeFutureHosts = all
      patch.serverIds = selected
      changes.push(all ? '指定主机 → 全部主机（含今后新增）' : '全部主机 → 指定主机（不含今后新增）')
    }
    const known = hosts.map((host) => host.id)
    const before = member.includeFutureHosts ? known : (member.serverIds ?? [])
    if (compare('主机', before, all ? known : ids, (id) => hostName(hosts, id))) patch.serverIds = selected
    if (compare('权限', member.permissions ?? [], codes, (code) => permissions[code] ?? code))
      patch.permissions = codes
  }
  async function save() {
    if (member) await send(`/members/${segment(member.id)}`, patch, 'PATCH')
    else
      await send('/members', {
        name: name.trim(),
        email: email.trim(),
        password,
        role,
        groupId: group,
        includeFutureHosts: all,
        serverIds: selected,
        permissions: codes,
      })
    saved()
    notify(member ? '已更新成员权限' : '已创建成员账号')
  }
  return (
    <Panel
      icon={member ? 'manage_accounts' : 'person_add'}
      title={member ? '编辑成员权限' : '创建成员账号'}
      subtitle={member ? `${member.name} · 仅提交修改项` : '创建后立即生效，初始主机默认为空'}
      onClose={onClose}
    >
      <form
        className="panel-form"
        onSubmit={(event) => {
          event.preventDefault()
          setPreview(true)
        }}
      >
        <div className="panel-body stack">
          <section className="cf-section">
            <div className="cf-section-head">
              <Icon name="badge" />
              1. 成员信息、工作组与角色
            </div>
            <div className="fields">
              <Field data-focus="" label="昵称" required pattern=".*\S.*" value={name} onValue={setName} />
              <Field
                label="邮箱"
                type="email"
                required
                value={email}
                readOnly={!!member}
                onValue={setEmail}
                autoComplete="off"
              />
              {!member && (
                <div className="span">
                  <Password
                    label="初始密码"
                    required
                    minLength={12}
                    value={password}
                    onValue={setPassword}
                    hint="至少 12 个字符"
                    autoComplete="new-password"
                  />
                </div>
              )}
              <Select label="工作组" required value={group} onValue={setGroup}>
                <option value="" disabled>
                  选择工作组
                </option>
                {groups.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
              <Select
                label="团队角色"
                value={role}
                onValue={(value) => {
                  setRole(value as Role)
                  if (!member) setCodes(preset(value as Role))
                }}
              >
                {(['Viewer', 'Member', 'Admin'] as const).map((key) => (
                  <option key={key} value={key}>
                    {key} · {roleInfo[key].label}
                  </option>
                ))}
              </Select>
            </div>
            <p className="cf-hint">{roleInfo[role].description} 实际权限以下方勾选为准。</p>
          </section>
          <section className="cf-section">
            <div className="cf-section-head">
              <Icon name="dns" />
              2. 主机范围 · {count} / {total} 台
            </div>
            <div className="pills">
              <Tag active={!all} onClick={() => setAll(false)}>
                指定主机
              </Tag>
              <Tag
                active={all}
                disabled={user.role !== 'Owner' && !user.includeFutureHosts}
                onClick={() => setAll(true)}
              >
                全部主机（含今后新增）
              </Tag>
            </div>
            {all ? (
              <p className="notice">当前全部 {total} 台及今后新增主机均自动授权。</p>
            ) : (
              <>
                <HostPicker selected={ids} onChange={setIds} />
                <p className={ids.length ? 'cf-hint' : 'warning'}>
                  {ids.length ? '仅限指定名单，不含今后新增主机。' : '当前未选择主机，保存后无主机访问权限（0 台）。'}
                </p>
              </>
            )}
          </section>
          <section className="cf-section">
            <PermissionPicker selected={codes} onChange={setCodes} />
          </section>
        </div>
        <footer className="actions">
          <Button variant="text" onClick={onClose}>
            取消
          </Button>
          <Submit disabled={!!member && !changes.length}>{member ? '预览变更' : '预览成员账号'}</Submit>
        </footer>
      </form>
      {preview && (
        <Confirm
          title={member ? '确认权限变更' : '确认创建成员账号'}
          onClose={() => setPreview(false)}
          confirm={member ? '确认保存' : '确认创建'}
          onConfirm={save}
          danger={!!member && !count}
        >
          <div>
            <h3>
              {name} · {role}
            </h3>
            <p className="muted">
              {email} · {groupName(groups, group)}
            </p>
          </div>
          {!member && <p className="muted">创建后立即生效，成员可使用邮箱和初始密码登录本站。</p>}
          {changes.map((change) => (
            <p key={change} className="notice">
              {change}
            </p>
          ))}
          <p className={count ? 'muted' : 'warning'}>
            生效范围 · {count} / {total} 台 · {all ? '含今后新增主机' : count ? '仅限指定主机' : '无主机访问权限'}
          </p>
          <HostList ids={selected} all={all} />
          <h3>生效权限 · {codes.length} 项</h3>
          <PermissionList codes={codes} />
        </Confirm>
      )}
    </Panel>
  )
}
